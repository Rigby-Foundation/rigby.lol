package crawler

import (
	"context"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unicode"

	"github.com/Rigby-Foundation/rigby.lol/services/searchd/internal/rank"
	"github.com/Rigby-Foundation/rigby.lol/services/searchd/internal/storage"
)

const UserAgent = "RigbyBot/1.0 (+https://search.rigby.lol/bot)"

// High-signal starter seeds so the search engine becomes genuinely useful within minutes of booting.
var StarterSeeds = []string{
	// Rigby Ecosystem
	"https://rigby.lol/",
	"https://id.rigby.lol/",
	"https://chess.rigby.lol/",
	"https://drop.rigby.lol/",
	"https://mail.rigby.lol/",
	"https://maps.rigby.lol/",
	"https://search.rigby.lol/",
	"https://notes.rigby.lol/",
	"https://meet.rigby.lol/",
	"https://rigbyhost.com/",
	"https://github.com/Rigby-Foundation",

	// Major Root Homepages (so navigational queries always resolve to canonical roots!)
	"https://www.google.com/",
	"https://www.youtube.com/",
	"https://github.com/",
	"https://www.wikipedia.org/",
	"https://en.wikipedia.org/wiki/Main_Page",
	"https://archlinux.org/",
	"https://www.mozilla.org/",
	"https://www.python.org/",
	"https://www.rust-lang.org/",
	"https://go.dev/",
	"https://ziglang.org/",
	"https://nodejs.org/",
	"https://bun.sh/",
	"https://nextjs.org/",
	"https://www.postgresql.org/",
	"https://www.sqlite.org/",
	"https://www.kernel.org/",
	"https://www.debian.org/",
	"https://ubuntu.com/",
	"https://fedoraproject.org/",
	"https://nixos.org/",
	"https://www.cloudflare.com/",
	"https://stackoverflow.com/",
	"https://reddit.com/",
	"https://discord.com/",
	"https://telegram.org/",
	"https://store.steampowered.com/",
	"https://lichess.org/",
	"https://www.chess.com/",

	// Knowledge & Reference
	"https://en.wikipedia.org/wiki/Computer_science",
	"https://en.wikipedia.org/wiki/Linux",
	"https://en.wikipedia.org/wiki/Chess",
	"https://en.wikipedia.org/wiki/Ukraine",
	"https://en.wikipedia.org/wiki/Cryptography",
	"https://en.wikipedia.org/wiki/Operating_system",
	"https://en.wikipedia.org/wiki/Search_engine",
	"https://ru.wikipedia.org/wiki/%D0%97%D0%B0%D0%B3%D0%BB%D0%B0%D0%B2%D0%BD%D0%B0%D1%8F_%D1%81%D1%82%D1%80%D0%B0%D0%BD%D0%B8%D1%86%D0%B0",
	"https://uk.wikipedia.org/wiki/%D0%93%D0%BE%D0%BB%D0%BE%D0%B2%D0%BD%D0%B0_%D1%81%D1%82%D0%BE%D1%80%D1%96%D0%BD%D0%BA%D0%B0",

	// Developer Docs & Open Web
	"https://developer.mozilla.org/en-US/docs/Web",
	"https://wiki.archlinux.org/title/Main_page",
	"https://go.dev/doc/",
	"https://doc.rust-lang.org/book/",
	"https://ziglang.org/documentation/master/",
	"https://docs.python.org/3/",
	"https://nodejs.org/en/learn/getting-started/introduction-to-nodejs",
	"https://bun.sh/docs",
	"https://nextjs.org/docs",
	"https://www.postgresql.org/docs/current/",
	"https://sqlite.org/docs.html",
	"https://www.kernel.org/doc/html/latest/",
	"https://caddyserver.com/docs/",
	"https://tailscale.com/kb",
	"https://www.rfc-editor.org/",

	// Tech Communities, Security & Indie Web
	"https://news.ycombinator.com/",
	"https://lobste.rs/",
	"https://lwn.net/",
	"https://www.gnu.org/licenses/agpl-3.0.en.html",
	"https://www.fsf.org/",
	"https://www.eff.org/",
	"https://owasp.org/www-project-top-ten/",
	"https://arxiv.org/list/cs/recent",
	"https://www.chessprogramming.org/Main_Page",
	"https://stockfishchess.org/",
	"https://leafletjs.com/reference.html",
	"https://www.openstreetmap.org/about",
	"https://www.bbc.com/news",
	"https://www.reuters.com/",
	"https://www.ukrinform.net/",
}

type RecentCrawl struct {
	URL       string `json:"url"`
	Title     string `json:"title"`
	Host      string `json:"host"`
	Words     int    `json:"words"`
	CrawledAt int64  `json:"crawledAt"`
}

type Crawler struct {
	store      *storage.Store
	httpClient *http.Client
	workers    int
	maxDepth   int

	paused     atomic.Bool
	activeJobs atomic.Int32
	fetched    atomic.Int64
	indexed    atomic.Int64
	errors     atomic.Int64
	startedAt  time.Time

	hostMu     sync.Mutex
	hostNextAt map[string]time.Time

	recentMu sync.RWMutex
	recent   []RecentCrawl
}

func New(store *storage.Store, workers int) *Crawler {
	if workers < 1 {
		workers = 8
	}
	if workers > 32 {
		workers = 32
	}
	return &Crawler{
		store: store,
		httpClient: &http.Client{
			Timeout: 12 * time.Second,
			CheckRedirect: func(req *http.Request, via []*http.Request) error {
				if len(via) >= 5 {
					return http.ErrUseLastResponse
				}
				return nil
			},
		},
		workers:    workers,
		maxDepth:   4,
		startedAt:  time.Now(),
		hostNextAt: make(map[string]time.Time),
	}
}

func (c *Crawler) SeedStarterURLs() int {
	var normalized []string
	for _, raw := range StarterSeeds {
		if norm, _, ok := NormalizeURL(nil, raw); ok {
			normalized = append(normalized, norm)
		}
	}
	return c.store.EnqueueURLs(normalized, 0, 10.0)
}

func (c *Crawler) Start(ctx context.Context) {
	// Always ensure any newly added canonical root starter seeds are queued (deduplicated)
	if added := c.SeedStarterURLs(); added > 0 {
		log.Printf("[crawler] seeded %d new starter root URLs into frontier", added)
	}

	// Periodic PageRank + Hot Tier promotion + Automatic SSD -> HDD eviction worker
	go func() {
		ticker := time.NewTicker(4 * time.Minute)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				if n, err := c.store.RecomputePageRankAndHotTier(); err == nil && n > 0 {
					log.Printf("[tier-mgr] recomputed PageRank & SSD hot tier across %d docs", n)
				}
				evicted, pruned := c.store.EvictColdSSDTier()
				if evicted > 0 || pruned > 0 {
					log.Printf("[tier-mgr] evicted %d cold SSD postings (-> HDD only) & pruned %d frontier rows", evicted, pruned)
				}
			}
		}
	}()

	// Work dispatcher + worker pool
	jobs := make(chan storage.FrontierItem, c.workers*2)
	for i := 0; i < c.workers; i++ {
		go func() {
			for {
				select {
				case <-ctx.Done():
					return
				case item := <-jobs:
					c.activeJobs.Add(1)
					c.processItem(ctx, item)
					c.activeJobs.Add(-1)
				}
			}
		}()
	}

	go func() {
		for {
			select {
			case <-ctx.Done():
				return
			default:
			}
			if c.paused.Load() {
				time.Sleep(1 * time.Second)
				continue
			}
			batch := c.store.PopFrontierBatch(c.workers * 2)
			if len(batch) == 0 {
				time.Sleep(2 * time.Second)
				continue
			}
			for _, it := range batch {
				select {
				case <-ctx.Done():
					return
				case jobs <- it:
				}
			}
			time.Sleep(350 * time.Millisecond)
		}
	}()
}

func (c *Crawler) waitPoliteness(ctx context.Context, host string, delayMs int) bool {
	if delayMs < 1000 {
		delayMs = 1000
	}
	c.hostMu.Lock()
	nextAt := c.hostNextAt[host]
	now := time.Now()
	var wait time.Duration
	if nextAt.After(now) {
		wait = nextAt.Sub(now)
		c.hostNextAt[host] = nextAt.Add(time.Duration(delayMs) * time.Millisecond)
	} else {
		c.hostNextAt[host] = now.Add(time.Duration(delayMs) * time.Millisecond)
	}
	c.hostMu.Unlock()

	if wait > 0 {
		if wait > 8*time.Second {
			wait = 8 * time.Second
		}
		select {
		case <-ctx.Done():
			return false
		case <-time.After(wait):
		}
	}
	return true
}

func (c *Crawler) getRobots(ctx context.Context, scheme, host string) (string, int, bool) {
	robotsTxt, delayMs, fetchedAt, blocked := c.store.GetDomainRobots(host)
	if blocked {
		return "", delayMs, true
	}
	// Refresh robots.txt every 24h
	if fetchedAt > 0 && time.Now().Unix()-fetchedAt < 86400 {
		return robotsTxt, delayMs, false
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, scheme+"://"+host+"/robots.txt", nil)
	if err != nil {
		c.store.SaveDomainRobots(host, "", 1500)
		return "", 1500, false
	}
	req.Header.Set("User-Agent", UserAgent)
	resp, err := c.httpClient.Do(req)
	if err != nil {
		c.store.SaveDomainRobots(host, "", 1500)
		return "", 1500, false
	}
	defer resp.Body.Close()
	if resp.StatusCode == 200 {
		b, _ := io.ReadAll(io.LimitReader(resp.Body, 128*1024))
		robotsTxt = string(b)
		_, parsedDelay := ParseRobotsRules(robotsTxt, "/")
		delayMs = parsedDelay
	} else {
		robotsTxt = ""
		delayMs = 1500
	}
	c.store.SaveDomainRobots(host, robotsTxt, delayMs)

	// Auto-discover XML sitemaps advertised in robots.txt (once per domain per 24h, async so crawling never blocks)
	if sitemaps := ParseRobotsSitemaps(robotsTxt); len(sitemaps) > 0 && c.store.ShouldFetchSitemap(host) {
		c.store.MarkSitemapFetched(host)
		go func(maps []string) {
			sCtx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
			defer cancel()
			for i, sm := range maps {
				if i >= 2 {
					break
				}
				_, _ = c.FetchAndIngestSitemap(sCtx, sm, 120, false)
			}
		}(sitemaps)
	}

	return robotsTxt, delayMs, false
}

func (c *Crawler) processItem(ctx context.Context, item storage.FrontierItem) {
	parsedURL, err := url.Parse(item.URL)
	if err != nil || !IsSafePublicHost(item.Host) {
		c.store.MarkFrontierStatus(item.URLHash, "error")
		return
	}

	robotsTxt, delayMs, blocked := c.getRobots(ctx, parsedURL.Scheme, item.Host)
	if blocked {
		c.store.MarkFrontierStatus(item.URLHash, "blocked")
		return
	}
	allowed, ruleDelay := ParseRobotsRules(robotsTxt, parsedURL.Path)
	if !allowed {
		c.store.MarkFrontierStatus(item.URLHash, "disallowed")
		return
	}
	if ruleDelay > delayMs {
		delayMs = ruleDelay
	}

	if !c.waitPoliteness(ctx, item.Host, delayMs) {
		c.store.MarkFrontierStatus(item.URLHash, "pending")
		return
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, item.URL, nil)
	if err != nil {
		c.store.MarkFrontierStatus(item.URLHash, "error")
		c.errors.Add(1)
		return
	}
	req.Header.Set("User-Agent", UserAgent)
	req.Header.Set("Accept", "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1")
	req.Header.Set("Accept-Language", "en-US,en;q=0.9,uk;q=0.7,ru;q=0.6")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		c.store.MarkFrontierStatus(item.URLHash, "error")
		c.errors.Add(1)
		return
	}
	defer resp.Body.Close()
	c.fetched.Add(1)

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		c.store.MarkFrontierStatus(item.URLHash, "error")
		c.errors.Add(1)
		return
	}

	ct := strings.ToLower(resp.Header.Get("Content-Type"))
	if ct != "" && !strings.Contains(ct, "text/html") && !strings.Contains(ct, "application/xhtml") {
		c.store.MarkFrontierStatus(item.URLHash, "done")
		return
	}

	// Honor HTTP X-Robots-Tag header (noindex, nofollow, nosnippet)
	httpRobots := ParseXRobotsHeaders(resp.Header)
	if httpRobots.NoIndex {
		c.store.MarkFrontierStatus(item.URLHash, "done")
		return
	}

	finalURL := resp.Request.URL
	if finalURL == nil {
		finalURL = parsedURL
	}
	extracted, err := ExtractHTML(io.LimitReader(resp.Body, 2*1024*1024), finalURL)
	if err != nil {
		c.store.MarkFrontierStatus(item.URLHash, "done")
		return
	}

	noIndex := httpRobots.NoIndex || extracted.Robots.NoIndex
	noFollow := httpRobots.NoFollow || extracted.Robots.NoFollow
	noSnippet := httpRobots.NoSnippet || extracted.Robots.NoSnippet
	if noIndex {
		c.store.MarkFrontierStatus(item.URLHash, "done")
		return
	}

	title := extracted.Title
	if title == "" {
		title = item.Host
	}

	finalStr := finalURL.String()
	finalHost := strings.ToLower(finalURL.Hostname())
	// Allow cross-subdomain rel="canonical" within the same registrable root domain (e.g. www.example.com <-> example.com)
	if extracted.Canonical != "" {
		if cu, err := url.Parse(extracted.Canonical); err == nil {
			canonHost := strings.ToLower(cu.Hostname())
			if canonHost == finalHost || rank.ParseDomain(canonHost).RootDomain == rank.ParseDomain(finalHost).RootDomain {
				finalStr = extracted.Canonical
				finalHost = canonHost
			}
		}
	}

	// Filter outbound links: respect page-level nofollow AND per-link rel="nofollow/ugc/sponsored"
	var followLinks []storage.OutLinkInput
	if !noFollow {
		for _, lk := range extracted.Links {
			if lk.NoFollow {
				continue
			}
			followLinks = append(followLinks, storage.OutLinkInput{
				URL:    lk.URL,
				Anchor: lk.Anchor,
			})
		}
	}

	var richJSON string
	if !extracted.Rich.IsEmpty() {
		if b, err := json.Marshal(extracted.Rich); err == nil {
			richJSON = string(b)
		}
	}

	// Detect link-farm / heavy CJK-spam directories so they cannot hijack the crawl frontier or PageRank graph
	wordCount := len(strings.Fields(extracted.Body))
	isLinkFarm := false
	if len(followLinks) > 25 {
		uniqueOutDomains := make(map[string]struct{}, 32)
		for _, lk := range followLinks {
			if lu, err := url.Parse(lk.URL); err == nil {
				uniqueOutDomains[rank.ParseDomain(lu.Hostname()).RootDomain] = struct{}{}
			}
		}
		if len(uniqueOutDomains) >= 25 && wordCount < 350 {
			isLinkFarm = true
		}
	}
	isHeavyCJK := cjkRatio(title+" "+extracted.Body) > 0.35

	linksForGraph := followLinks
	if isLinkFarm {
		linksForGraph = nil // don't let link-farm directories pollute PageRank
	}

	_, err = c.store.IndexDocument(storage.IndexedDocInput{
		URL:         finalStr,
		Host:        finalHost,
		Title:       title,
		MetaDesc:    extracted.MetaDesc,
		SiteName:    extracted.SiteName,
		Favicon:     extracted.Favicon,
		Lang:        extracted.Lang,
		PublishedAt: extracted.Rich.PublishedAt,
		NoSnippet:   noSnippet,
		SchemaType:  extracted.Rich.SchemaType,
		RichJSON:    richJSON,
		Headings:    extracted.Headings,
		Body:        extracted.Body,
		OutLinks:    linksForGraph,
		ContentHash: extracted.ContentHash,
		IsHotSeed:   item.Depth <= 1 && !isLinkFarm && !isHeavyCJK,
	})
	if err != nil {
		c.store.MarkFrontierStatus(item.URLHash, "error")
		c.errors.Add(1)
		return
	}

	c.store.MarkFrontierStatus(item.URLHash, "done")
	c.indexed.Add(1)

	c.recentMu.Lock()
	c.recent = append([]RecentCrawl{{
		URL:       finalStr,
		Title:     title,
		Host:      finalHost,
		Words:     wordCount,
		CrawledAt: time.Now().Unix(),
	}}, c.recent...)
	if len(c.recent) > 25 {
		c.recent = c.recent[:25]
	}
	c.recentMu.Unlock()

	// Enqueue discovered followable links + hreflang alternates + bounded apex root homepages
	if !noFollow && !isLinkFarm && item.Depth < c.maxDepth && (len(followLinks) > 0 || len(extracted.HrefLangURLs) > 0) {
		var sameDomain []string
		var crossDomain []string
		var rootHomepages []string
		seenRoots := make(map[string]struct{})
		maxSame, maxCross, maxRoots := 12, 15, 5
		if isHeavyCJK {
			maxSame, maxCross, maxRoots = 3, 3, 0
		}
		for _, lk := range followLinks {
			if lu, err := url.Parse(lk.URL); err == nil {
				lh := strings.ToLower(lu.Hostname())
				dp := rank.ParseDomain(lh)
				if maxRoots > 0 && item.Depth <= 2 && item.Priority >= 3.0 && dp.RootDomain != "" {
					if _, ok := seenRoots[dp.RootDomain]; !ok && len(rootHomepages) < maxRoots {
						seenRoots[dp.RootDomain] = struct{}{}
						rootHomepages = append(rootHomepages, "https://"+dp.RootDomain+"/")
					}
				}
				if lh == finalHost {
					if len(sameDomain) < maxSame {
						sameDomain = append(sameDomain, lk.URL)
					}
				} else {
					if len(crossDomain) < maxCross {
						crossDomain = append(crossDomain, lk.URL)
					}
				}
			}
		}
		nextPriority := item.Priority * 0.72
		if isHeavyCJK {
			nextPriority *= 0.25
		}
		if nextPriority < 0.2 {
			nextPriority = 0.2
		}
		if len(rootHomepages) > 0 {
			rootPrio := item.Priority * 0.80
			if rootPrio > 5.5 {
				rootPrio = 5.5
			}
			c.store.EnqueueURLs(rootHomepages, 1, rootPrio)
		}
		if len(extracted.HrefLangURLs) > 0 && !isHeavyCJK {
			c.store.EnqueueURLs(extracted.HrefLangURLs, item.Depth+1, nextPriority*1.05)
		}
		c.store.EnqueueURLs(crossDomain, item.Depth+1, nextPriority*1.05)
		c.store.EnqueueURLs(sameDomain, item.Depth+1, nextPriority*0.85)
	}
}

func cjkRatio(s string) float64 {
	var total, cjk int
	for _, r := range s {
		if total >= 600 {
			break
		}
		if unicode.IsLetter(r) {
			total++
			if unicode.In(r, unicode.Han) {
				cjk++
			}
		}
	}
	if total < 12 {
		return 0
	}
	return float64(cjk) / float64(total)
}

func (c *Crawler) SetPaused(p bool) { c.paused.Store(p) }
func (c *Crawler) IsPaused() bool   { return c.paused.Load() }

type CrawlerStatus struct {
	Paused        bool          `json:"paused"`
	Workers       int           `json:"workers"`
	ActiveWorkers int32         `json:"activeWorkers"`
	Fetched       int64         `json:"fetched"`
	Indexed       int64         `json:"indexed"`
	Errors        int64         `json:"errors"`
	UptimeSec     int64         `json:"uptimeSec"`
	Recent        []RecentCrawl `json:"recent"`
}

func (c *Crawler) Status() CrawlerStatus {
	c.recentMu.RLock()
	rec := make([]RecentCrawl, len(c.recent))
	copy(rec, c.recent)
	c.recentMu.RUnlock()
	return CrawlerStatus{
		Paused:        c.paused.Load(),
		Workers:       c.workers,
		ActiveWorkers: c.activeJobs.Load(),
		Fetched:       c.fetched.Load(),
		Indexed:       c.indexed.Load(),
		Errors:        c.errors.Load(),
		UptimeSec:     int64(time.Since(c.startedAt).Seconds()),
		Recent:        rec,
	}
}
