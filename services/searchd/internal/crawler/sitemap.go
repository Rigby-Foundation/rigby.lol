package crawler

import (
	"bytes"
	"compress/gzip"
	"context"
	"encoding/xml"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
)

type sitemapURLSet struct {
	URLs []sitemapURLEntry `xml:"url"`
}

type sitemapURLEntry struct {
	Loc        string `xml:"loc"`
	LastMod    string `xml:"lastmod"`
	ChangeFreq string `xml:"changefreq"`
	Priority   string `xml:"priority"`
}

type sitemapIndexDoc struct {
	Sitemaps []struct {
		Loc     string `xml:"loc"`
		LastMod string `xml:"lastmod"`
	} `xml:"sitemap"`
}

// SitemapResult reports how many URLs were discovered and queued from a sitemap.
type SitemapResult struct {
	SitemapURL   string   `json:"sitemapUrl"`
	ChildMaps    int      `json:"childSitemaps"`
	Discovered   int      `json:"discovered"`
	Queued       int      `json:"queued"`
	SampleURLs   []string `json:"sampleUrls,omitempty"`
}

// IsLikelySitemapURL detects whether a user-submitted URL points to an XML sitemap.
func IsLikelySitemapURL(raw string) bool {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil {
		return false
	}
	lp := strings.ToLower(u.Path)
	return strings.HasSuffix(lp, ".xml") ||
		strings.HasSuffix(lp, ".xml.gz") ||
		strings.Contains(lp, "sitemap")
}

// NormalizeSitemapURL validates a sitemap URL without rejecting .xml / .gz extensions.
func NormalizeSitemapURL(base *url.URL, raw string) (string, string, bool) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return "", "", false
	}
	parsed, err := url.Parse(raw)
	if err != nil {
		return "", "", false
	}
	if base != nil {
		parsed = base.ResolveReference(parsed)
	}
	if parsed.Scheme != "http" && parsed.Scheme != "https" {
		return "", "", false
	}
	host := strings.ToLower(parsed.Hostname())
	if host == "" || !strings.Contains(host, ".") || len(parsed.String()) > 512 {
		return "", "", false
	}
	parsed.Fragment = ""
	parsed.User = nil
	parsed.Host = strings.ToLower(parsed.Host)
	return parsed.String(), host, true
}

// FetchAndIngestSitemap fetches an XML sitemap (plain or .xml.gz, urlset or sitemapindex)
// and enqueues valid, robots-allowed URLs into the crawler frontier.
func (c *Crawler) FetchAndIngestSitemap(ctx context.Context, rawURL string, maxURLs int, forceHighPriority bool) (*SitemapResult, error) {
	norm, host, ok := NormalizeSitemapURL(nil, rawURL)
	if !ok || !IsSafePublicHost(host) {
		return nil, fmt.Errorf("invalid or non-public sitemap URL")
	}
	if maxURLs <= 0 {
		maxURLs = 250
	}
	if maxURLs > 1000 {
		maxURLs = 1000
	}

	res := &SitemapResult{SitemapURL: norm}
	seenMaps := map[string]struct{}{norm: {}}
	c.ingestSitemapRecursive(ctx, norm, 0, maxURLs, forceHighPriority, seenMaps, res)
	if res.Discovered == 0 && res.ChildMaps == 0 {
		return res, fmt.Errorf("no valid sitemap URLs found at %s", norm)
	}
	return res, nil
}

func (c *Crawler) ingestSitemapRecursive(
	ctx context.Context,
	sitemapURL string,
	depth int,
	maxURLs int,
	forceHighPriority bool,
	seenMaps map[string]struct{},
	res *SitemapResult,
) {
	if depth > 1 || res.Discovered >= maxURLs {
		return
	}

	parsed, err := url.Parse(sitemapURL)
	if err != nil {
		return
	}
	host := strings.ToLower(parsed.Hostname())
	if !IsSafePublicHost(host) {
		return
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, sitemapURL, nil)
	if err != nil {
		return
	}
	req.Header.Set("User-Agent", UserAgent)
	req.Header.Set("Accept", "application/xml,text/xml,application/gzip,*/*;q=0.1")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return
	}

	rawBytes, err := io.ReadAll(io.LimitReader(resp.Body, 4*1024*1024))
	if err != nil || len(rawBytes) == 0 {
		return
	}

	// Decompress gzipped sitemaps (.xml.gz or gzip magic header 0x1f 0x8b)
	if len(rawBytes) >= 2 && rawBytes[0] == 0x1f && rawBytes[1] == 0x8b {
		gz, err := gzip.NewReader(bytes.NewReader(rawBytes))
		if err != nil {
			return
		}
		decompressed, err := io.ReadAll(io.LimitReader(gz, 8*1024*1024))
		_ = gz.Close()
		if err != nil || len(decompressed) == 0 {
			return
		}
		rawBytes = decompressed
	}

	// Detect sitemapindex vs urlset
	lowerHead := strings.ToLower(string(rawBytes[:minInt(len(rawBytes), 1024)]))
	if strings.Contains(lowerHead, "<sitemapindex") {
		var idx sitemapIndexDoc
		if err := xml.Unmarshal(rawBytes, &idx); err != nil {
			return
		}
		childCount := 0
		for _, sm := range idx.Sitemaps {
			if childCount >= 5 || res.Discovered >= maxURLs {
				break
			}
			childNorm, childHost, ok := NormalizeSitemapURL(parsed, sm.Loc)
			if !ok || !IsSafePublicHost(childHost) {
				continue
			}
			if _, seen := seenMaps[childNorm]; seen {
				continue
			}
			seenMaps[childNorm] = struct{}{}
			childCount++
			res.ChildMaps++
			c.ingestSitemapRecursive(ctx, childNorm, depth+1, maxURLs, forceHighPriority, seenMaps, res)
		}
		return
	}

	var urlset sitemapURLSet
	if err := xml.Unmarshal(rawBytes, &urlset); err != nil {
		return
	}
	if len(urlset.URLs) == 0 {
		return
	}

	// Check robots.txt once for this host
	robotsTxt, _, blocked := c.getRobots(ctx, parsed.Scheme, host)
	if blocked {
		return
	}

	// Bucket URLs by priority tier so <priority> from sitemap actually influences crawl order!
	var highPrio []string
	var midPrio []string
	var lowPrio []string

	for _, entry := range urlset.URLs {
		if res.Discovered >= maxURLs {
			break
		}
		norm, uHost, ok := NormalizeURL(parsed, entry.Loc)
		if !ok {
			continue
		}
		uParsed, err := url.Parse(norm)
		if err != nil {
			continue
		}
		// Only honor robots rules on same host (cross-host URLs will be checked when popped)
		if uHost == host {
			if allowed, _ := ParseRobotsRules(robotsTxt, uParsed.Path); !allowed {
				continue
			}
		}

		res.Discovered++
		if len(res.SampleURLs) < 8 {
			res.SampleURLs = append(res.SampleURLs, norm)
		}

		prio := 0.5
		if entry.Priority != "" {
			if p, err := strconv.ParseFloat(strings.TrimSpace(entry.Priority), 64); err == nil && p >= 0 && p <= 1 {
				prio = p
			}
		}
		switch {
		case prio >= 0.8 || uParsed.Path == "/":
			highPrio = append(highPrio, norm)
		case prio >= 0.45:
			midPrio = append(midPrio, norm)
		default:
			lowPrio = append(lowPrio, norm)
		}
	}

	boost := 0.0
	if forceHighPriority {
		boost = 2.5
	}
	if len(highPrio) > 0 {
		res.Queued += c.store.EnqueueURLs(highPrio, 1, 7.5+boost)
	}
	if len(midPrio) > 0 {
		res.Queued += c.store.EnqueueURLs(midPrio, 1, 5.2+boost)
	}
	if len(lowPrio) > 0 {
		res.Queued += c.store.EnqueueURLs(lowPrio, 2, 3.2+boost)
	}
}

func minInt(a, b int) int {
	if a < b {
		return a
	}
	return b
}
