package main

import (
	"context"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/Rigby-Foundation/rigby.lol/services/searchd/internal/crawler"
	"github.com/Rigby-Foundation/rigby.lol/services/searchd/internal/storage"
)

func envStr(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}

func envInt(key string, fallback int) int {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		if n, err := strconv.Atoi(v); err == nil {
			return n
		}
	}
	return fallback
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func main() {
	listenAddr := envStr("LISTEN_ADDR", ":8094")
	ssdDir := envStr("SSD_DIR", "./data/ssd")
	hddDir := envStr("HDD_DIR", "./data/hdd")
	ramMB := envInt("RAM_CACHE_MAX_MB", 256)
	ssdMB := envInt("SSD_CACHE_MAX_MB", 2048)
	workers := envInt("CRAWL_WORKERS", 10)
	adminSecret := envStr("ADMIN_SECRET", "")

	log.Printf("[searchd] starting RigbySearch 3-tier engine (RAM=%dMB, SSD=%s [%dMB cache], HDD=%s, workers=%d)",
		ramMB, ssdDir, ssdMB, hddDir, workers)

	store, err := storage.NewStore(ssdDir, hddDir, ramMB, ssdMB)
	if err != nil {
		log.Fatalf("[searchd] failed to init 3-tier store: %v", err)
	}
	defer store.Close()

	cr := crawler.New(store, workers)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	cr.Start(ctx)

	checkAdmin := func(r *http.Request) bool {
		if adminSecret == "" {
			return true
		}
		return r.Header.Get("X-Admin-Secret") == adminSecret
	}

	mux := http.NewServeMux()

	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, r *http.Request) {
		st := store.Stats()
		writeJSON(w, 200, map[string]any{
			"ok":          true,
			"engine":      "rigby-searchd",
			"indexedDocs": st.IndexedDocs,
			"hotSsdDocs":  st.HotSSDDocs,
			"paused":      cr.IsPaused(),
		})
	})

	mux.HandleFunc("GET /api/search", func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query().Get("q")
		page, _ := strconv.Atoi(r.URL.Query().Get("page"))
		perPage, _ := strconv.Atoi(r.URL.Query().Get("perPage"))
		resp, err := store.Search(q, page, perPage)
		if err != nil {
			writeJSON(w, 500, map[string]string{"error": err.Error()})
			return
		}
		writeJSON(w, 200, resp)
	})

	mux.HandleFunc("GET /api/stats", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, 200, map[string]any{
			"storage": store.Stats(),
			"crawler": cr.Status(),
		})
	})

	mux.HandleFunc("POST /api/submit", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			URL  string `json:"url"`
			Type string `json:"type"` // optional: "url" or "sitemap"
		}
		if err := json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&body); err != nil {
			writeJSON(w, 400, map[string]string{"error": "Invalid JSON body."})
			return
		}
		raw := strings.TrimSpace(body.URL)
		if raw != "" && !strings.HasPrefix(raw, "http://") && !strings.HasPrefix(raw, "https://") {
			raw = "https://" + raw
		}

		isSitemap := strings.EqualFold(strings.TrimSpace(body.Type), "sitemap") || crawler.IsLikelySitemapURL(raw)
		if isSitemap {
			sCtx, sCancel := context.WithTimeout(r.Context(), 20*time.Second)
			defer sCancel()
			res, err := cr.FetchAndIngestSitemap(sCtx, raw, 350, true)
			if err != nil {
				writeJSON(w, 400, map[string]string{"error": err.Error()})
				return
			}
			writeJSON(w, 200, map[string]any{
				"ok":            true,
				"kind":          "sitemap",
				"url":           res.SitemapURL,
				"childSitemaps": res.ChildMaps,
				"discovered":    res.Discovered,
				"queued":        res.Queued,
				"sampleUrls":    res.SampleURLs,
			})
			return
		}

		norm, host, ok := crawler.NormalizeURL(nil, raw)
		if !ok || !crawler.IsSafePublicHost(host) {
			writeJSON(w, 400, map[string]string{"error": "Enter a valid public http(s) URL or XML sitemap."})
			return
		}
		if err := store.ForceEnqueueURL(norm, 12.0); err != nil {
			writeJSON(w, 500, map[string]string{"error": err.Error()})
			return
		}
		writeJSON(w, 200, map[string]any{"ok": true, "kind": "url", "url": norm, "host": host})
	})

	mux.HandleFunc("POST /api/admin/crawler", func(w http.ResponseWriter, r *http.Request) {
		if !checkAdmin(r) {
			writeJSON(w, 401, map[string]string{"error": "Unauthorized"})
			return
		}
		var body struct {
			Action string   `json:"action"`
			URLs   []string `json:"urls"`
		}
		if err := json.NewDecoder(io.LimitReader(r.Body, 64*1024)).Decode(&body); err != nil {
			writeJSON(w, 400, map[string]string{"error": "Invalid JSON"})
			return
		}
		switch body.Action {
		case "pause":
			cr.SetPaused(true)
			writeJSON(w, 200, map[string]any{"ok": true, "paused": true})
		case "resume":
			cr.SetPaused(false)
			writeJSON(w, 200, map[string]any{"ok": true, "paused": false})
		case "rebalance":
			n, err := store.RecomputePageRankAndHotTier()
			if err != nil {
				writeJSON(w, 500, map[string]string{"error": err.Error()})
				return
			}
			evicted, pruned := store.EvictColdSSDTier()
			store.Cache.Clear()
			writeJSON(w, 200, map[string]any{
				"ok":              true,
				"recomputedDocs":  n,
				"evictedPostings": evicted,
				"prunedFrontier":  pruned,
			})
		case "clear-cache":
			store.Cache.Clear()
			writeJSON(w, 200, map[string]any{"ok": true})
		case "seed":
			added := 0
			if len(body.URLs) == 0 {
				added = cr.SeedStarterURLs()
			} else {
				for _, u := range body.URLs {
					raw := strings.TrimSpace(u)
					if raw != "" && !strings.HasPrefix(raw, "http://") && !strings.HasPrefix(raw, "https://") {
						raw = "https://" + raw
					}
					if norm, host, ok := crawler.NormalizeURL(nil, raw); ok && crawler.IsSafePublicHost(host) {
						if store.ForceEnqueueURL(norm, 12.0) == nil {
							added++
						}
					}
				}
			}
			writeJSON(w, 200, map[string]any{"ok": true, "added": added})
		default:
			writeJSON(w, 400, map[string]string{"error": "Unknown action"})
		}
	})

	mux.HandleFunc("POST /api/admin/domain", func(w http.ResponseWriter, r *http.Request) {
		if !checkAdmin(r) {
			writeJSON(w, 401, map[string]string{"error": "Unauthorized"})
			return
		}
		var body struct {
			Host    string `json:"host"`
			Blocked bool   `json:"blocked"`
		}
		if err := json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&body); err != nil {
			writeJSON(w, 400, map[string]string{"error": "Invalid JSON"})
			return
		}
		if err := store.SetDomainBlocked(body.Host, body.Blocked); err != nil {
			writeJSON(w, 400, map[string]string{"error": err.Error()})
			return
		}
		writeJSON(w, 200, map[string]any{"ok": true, "host": body.Host, "blocked": body.Blocked})
	})

	srv := &http.Server{
		Addr:         listenAddr,
		Handler:      mux,
		ReadTimeout:  15 * time.Second,
		WriteTimeout: 30 * time.Second,
	}

	go func() {
		log.Printf("[searchd] listening on %s", listenAddr)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("[searchd] http error: %v", err)
		}
	}()

	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)
	<-sigCh
	log.Printf("[searchd] shutting down gracefully...")
	cancel()
	shutCtx, shutCancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer shutCancel()
	_ = srv.Shutdown(shutCtx)
}
