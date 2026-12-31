package storage

import (
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	_ "modernc.org/sqlite"

	"github.com/Rigby-Foundation/rigby.lol/services/searchd/internal/query"
	"github.com/Rigby-Foundation/rigby.lol/services/searchd/internal/rank"
	"github.com/Rigby-Foundation/rigby.lol/services/searchd/internal/text"
)

// Store coordinates all 3 storage tiers:
// - Tier 1: RAM L1 query cache + L1 hot postings cache
// - Tier 2: SSD hot.db (metadata, hot-topics inverted index, link graph, PageRank, frontier) + L2 warm query cache
// - Tier 3: HDD cold document packs + 256-shard cold inverted index
const (
	maxSSDHotDocs      = 20000
	maxSSDHotPostings  = 8000000
	maxSSDHotTerms     = 250000
	maxFrontierPending = 300000
)

type Store struct {
	db     *sql.DB
	ssdDir string
	HDD    *HDDStore
	Cache  *TieredCache

	writeMu sync.Mutex
	seenMu  sync.RWMutex
	seen    map[string]struct{} // fast RAM URL dedup filter

	pendingApprox      atomic.Int64
	ssdEvictedPostings atomic.Int64
	frontierPruned     atomic.Int64
}

type OutLinkInput struct {
	URL    string
	Anchor string
}

type IndexedDocInput struct {
	URL         string
	Host        string
	Title       string
	MetaDesc    string
	SiteName    string
	Favicon     string
	Lang        string
	PublishedAt string
	NoSnippet   bool
	SchemaType  string
	RichJSON    string
	Headings    string
	Body        string
	OutLinks    []OutLinkInput
	ContentHash string
	IsHotSeed   bool
}

type FrontierItem struct {
	URLHash  string
	URL      string
	Host     string
	Depth    int
	Priority float64
}

func HashURL(raw string) string {
	sum := sha256.Sum256([]byte(raw))
	return hex.EncodeToString(sum[:16])
}

func NewStore(ssdDir, hddDir string, ramCacheMB, ssdCacheMB int) (*Store, error) {
	if err := os.MkdirAll(ssdDir, 0o755); err != nil {
		return nil, err
	}
	hdd, err := NewHDDStore(hddDir)
	if err != nil {
		return nil, fmt.Errorf("init hdd store: %w", err)
	}
	cache, err := NewTieredCache(filepath.Join(ssdDir, "cache"), ramCacheMB, ssdCacheMB, 10*time.Minute)
	if err != nil {
		hdd.Close()
		return nil, fmt.Errorf("init tiered cache: %w", err)
	}

	dbPath := filepath.Join(ssdDir, "hot.db")
	db, err := sql.Open("sqlite", dbPath+"?_pragma=journal_mode(WAL)&_pragma=synchronous(NORMAL)&_pragma=busy_timeout(8000)&_pragma=cache_size(-64000)&_pragma=temp_store(MEMORY)")
	if err != nil {
		hdd.Close()
		return nil, err
	}
	db.SetMaxOpenConns(4)
	db.SetMaxIdleConns(4)

	s := &Store{
		db:     db,
		ssdDir: ssdDir,
		HDD:    hdd,
		Cache:  cache,
		seen:   make(map[string]struct{}, 65536),
	}
	if err := s.initSchema(); err != nil {
		_ = db.Close()
		hdd.Close()
		return nil, err
	}
	s.preloadSeen()
	return s, nil
}

func (s *Store) initSchema() error {
	// Enable incremental auto_vacuum for new DBs so evicted SSD pages return to the OS
	_, _ = s.db.Exec(`PRAGMA auto_vacuum = INCREMENTAL`)
	schema := `
	CREATE TABLE IF NOT EXISTS docs (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		url TEXT NOT NULL UNIQUE,
		url_hash TEXT NOT NULL UNIQUE,
		host TEXT NOT NULL,
		title TEXT NOT NULL,
		meta_desc TEXT NOT NULL DEFAULT '',
		preview_text TEXT NOT NULL DEFAULT '',
		word_count INTEGER NOT NULL DEFAULT 0,
		content_hash TEXT NOT NULL DEFAULT '',
		pagerank REAL NOT NULL DEFAULT 0.15,
		hot_score REAL NOT NULL DEFAULT 0,
		is_hot INTEGER NOT NULL DEFAULT 0,
		cold_pack_id INTEGER NOT NULL DEFAULT 0,
		cold_offset INTEGER NOT NULL DEFAULT 0,
		cold_len INTEGER NOT NULL DEFAULT 0,
		crawled_at INTEGER NOT NULL
	);
	CREATE INDEX IF NOT EXISTS idx_docs_host ON docs(host);
	CREATE INDEX IF NOT EXISTS idx_docs_pr ON docs(pagerank DESC);
	CREATE INDEX IF NOT EXISTS idx_docs_hot ON docs(is_hot, hot_score DESC);
	CREATE INDEX IF NOT EXISTS idx_docs_content_hash ON docs(content_hash);

	CREATE TABLE IF NOT EXISTS hot_postings (
		term TEXT NOT NULL,
		doc_id INTEGER NOT NULL,
		title_tf INTEGER NOT NULL DEFAULT 0,
		url_tf INTEGER NOT NULL DEFAULT 0,
		heading_tf INTEGER NOT NULL DEFAULT 0,
		body_tf INTEGER NOT NULL DEFAULT 0,
		doc_len INTEGER NOT NULL DEFAULT 1,
		PRIMARY KEY (term, doc_id)
	) WITHOUT ROWID;

	CREATE TABLE IF NOT EXISTS hot_terms (
		term TEXT PRIMARY KEY,
		doc_freq INTEGER NOT NULL DEFAULT 0,
		query_hits INTEGER NOT NULL DEFAULT 0,
		last_queried_at INTEGER NOT NULL DEFAULT 0,
		promoted_at INTEGER NOT NULL DEFAULT 0
	);
	CREATE INDEX IF NOT EXISTS idx_hot_terms_hits ON hot_terms(query_hits DESC);

	CREATE TABLE IF NOT EXISTS frontier (
		url_hash TEXT PRIMARY KEY,
		url TEXT NOT NULL,
		host TEXT NOT NULL,
		depth INTEGER NOT NULL DEFAULT 0,
		priority REAL NOT NULL DEFAULT 1.0,
		status TEXT NOT NULL DEFAULT 'pending',
		discovered_at INTEGER NOT NULL,
		updated_at INTEGER NOT NULL
	);
	CREATE INDEX IF NOT EXISTS idx_frontier_pick ON frontier(status, priority DESC, discovered_at ASC);
	CREATE INDEX IF NOT EXISTS idx_frontier_host ON frontier(host, status);

	CREATE TABLE IF NOT EXISTS links (
		from_doc_id INTEGER NOT NULL,
		to_url_hash TEXT NOT NULL,
		PRIMARY KEY (from_doc_id, to_url_hash)
	) WITHOUT ROWID;
	CREATE INDEX IF NOT EXISTS idx_links_to ON links(to_url_hash);

	CREATE TABLE IF NOT EXISTS domains (
		host TEXT PRIMARY KEY,
		doc_count INTEGER NOT NULL DEFAULT 0,
		authority REAL NOT NULL DEFAULT 1.0,
		blocked INTEGER NOT NULL DEFAULT 0,
		robots_txt TEXT NOT NULL DEFAULT '',
		crawl_delay_ms INTEGER NOT NULL DEFAULT 1500,
		robots_fetched_at INTEGER NOT NULL DEFAULT 0
	);

	CREATE TABLE IF NOT EXISTS query_stats (
		query_norm TEXT PRIMARY KEY,
		hits INTEGER NOT NULL DEFAULT 0,
		last_queried_at INTEGER NOT NULL
	);
	CREATE INDEX IF NOT EXISTS idx_query_stats_hits ON query_stats(hits DESC);

	CREATE TABLE IF NOT EXISTS anchors (
		to_url_hash TEXT NOT NULL,
		from_host TEXT NOT NULL,
		anchor_text TEXT NOT NULL,
		PRIMARY KEY (to_url_hash, from_host)
	) WITHOUT ROWID;
	`
	_, err := s.db.Exec(schema)
	if err != nil {
		return err
	}

	// Non-destructive online migrations for technical SEO columns on existing hot.db files
	migrations := []string{
		`ALTER TABLE docs ADD COLUMN site_name TEXT NOT NULL DEFAULT ''`,
		`ALTER TABLE docs ADD COLUMN favicon TEXT NOT NULL DEFAULT ''`,
		`ALTER TABLE docs ADD COLUMN lang TEXT NOT NULL DEFAULT ''`,
		`ALTER TABLE docs ADD COLUMN published_at TEXT NOT NULL DEFAULT ''`,
		`ALTER TABLE docs ADD COLUMN nosnippet INTEGER NOT NULL DEFAULT 0`,
		`ALTER TABLE docs ADD COLUMN schema_type TEXT NOT NULL DEFAULT ''`,
		`ALTER TABLE docs ADD COLUMN rich_json TEXT NOT NULL DEFAULT ''`,
		`ALTER TABLE domains ADD COLUMN sitemap_fetched_at INTEGER NOT NULL DEFAULT 0`,
	}
	for _, stmt := range migrations {
		_, _ = s.db.Exec(stmt)
	}

	// Reset any in-flight 'crawling' rows left from an abrupt shutdown
	_, _ = s.db.Exec(`UPDATE frontier SET status = 'pending' WHERE status = 'crawling'`)
	return nil
}

func (s *Store) preloadSeen() {
	s.seenMu.Lock()
	// Always preload already-indexed docs so pruned frontier rows are never re-crawled
	if dRows, err := s.db.Query(`SELECT url_hash FROM docs LIMIT 500000`); err == nil {
		for dRows.Next() {
			var h string
			if dRows.Scan(&h) == nil {
				s.seen[h] = struct{}{}
			}
		}
		dRows.Close()
	}
	if rows, err := s.db.Query(`SELECT url_hash FROM frontier WHERE status = 'pending' ORDER BY priority DESC LIMIT 400000`); err == nil {
		for rows.Next() {
			var h string
			if rows.Scan(&h) == nil {
				s.seen[h] = struct{}{}
			}
		}
		rows.Close()
	}
	s.seenMu.Unlock()

	var pending int64
	if s.db.QueryRow(`SELECT COUNT(*) FROM frontier WHERE status = 'pending'`).Scan(&pending) == nil {
		s.pendingApprox.Store(pending)
	}
}

func (s *Store) IsSeen(urlHash string) bool {
	s.seenMu.RLock()
	_, ok := s.seen[urlHash]
	s.seenMu.RUnlock()
	return ok
}

// EnqueueURLs inserts newly discovered URLs into the frontier cleanly (deduplicated & bounded).
func (s *Store) EnqueueURLs(urls []string, depth int, priority float64) int {
	if len(urls) == 0 {
		return 0
	}
	// Backpressure: when frontier is already full, only accept high-priority URLs (seeds, sitemaps, clean roots)
	if s.pendingApprox.Load() >= maxFrontierPending && priority < 5.0 {
		return 0
	}
	now := time.Now().Unix()

	type item struct {
		hash string
		url  string
		host string
	}
	var batch []item
	for _, raw := range urls {
		u, err := url.Parse(raw)
		if err != nil || u.Host == "" {
			continue
		}
		host := strings.ToLower(u.Hostname())
		h := HashURL(raw)
		if s.IsSeen(h) {
			continue
		}
		batch = append(batch, item{hash: h, url: raw, host: host})
	}
	if len(batch) == 0 {
		return 0
	}

	s.writeMu.Lock()
	defer s.writeMu.Unlock()

	tx, err := s.db.Begin()
	if err != nil {
		return 0
	}
	stmt, err := tx.Prepare(`INSERT OR IGNORE INTO frontier (url_hash, url, host, depth, priority, status, discovered_at, updated_at) VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)`)
	if err != nil {
		_ = tx.Rollback()
		return 0
	}
	added := 0
	for _, it := range batch {
		res, err := stmt.Exec(it.hash, it.url, it.host, depth, priority, now, now)
		if err == nil {
			if n, _ := res.RowsAffected(); n > 0 {
				added++
			}
		}
	}
	_ = stmt.Close()
	if err := tx.Commit(); err != nil {
		return 0
	}

	s.seenMu.Lock()
	for _, it := range batch {
		if len(s.seen) < 1_000_000 {
			s.seen[it.hash] = struct{}{}
		}
	}
	s.seenMu.Unlock()
	if added > 0 {
		s.pendingApprox.Add(int64(added))
	}
	return added
}

// ForceEnqueueURL inserts or resets a user/admin-submitted URL with high priority.
func (s *Store) ForceEnqueueURL(rawURL string, priority float64) error {
	u, err := url.Parse(rawURL)
	if err != nil || u.Host == "" {
		return fmt.Errorf("invalid url")
	}
	host := strings.ToLower(u.Hostname())
	h := HashURL(rawURL)
	now := time.Now().Unix()

	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	_, err = s.db.Exec(
		`INSERT INTO frontier (url_hash, url, host, depth, priority, status, discovered_at, updated_at)
		 VALUES (?, ?, ?, 0, ?, 'pending', ?, ?)
		 ON CONFLICT(url_hash) DO UPDATE SET status = 'pending', priority = MAX(priority, excluded.priority), updated_at = excluded.updated_at`,
		h, rawURL, host, priority, now, now,
	)
	if err == nil {
		s.seenMu.Lock()
		s.seen[h] = struct{}{}
		s.seenMu.Unlock()
	}
	return err
}

// PopFrontierBatch pulls a batch of high-priority pending URLs across distinct hosts.
func (s *Store) PopFrontierBatch(limit int) []FrontierItem {
	s.writeMu.Lock()
	defer s.writeMu.Unlock()

	rows, err := s.db.Query(
		`SELECT f.url_hash, f.url, f.host, f.depth, f.priority
		 FROM frontier f
		 LEFT JOIN domains d ON d.host = f.host
		 WHERE f.status = 'pending' AND COALESCE(d.blocked, 0) = 0
		 ORDER BY f.priority DESC, f.discovered_at ASC
		 LIMIT ?`,
		limit*4,
	)
	if err != nil {
		return nil
	}
	defer rows.Close()

	var picked []FrontierItem
	seenHost := make(map[string]int)
	for rows.Next() && len(picked) < limit {
		var it FrontierItem
		if rows.Scan(&it.URLHash, &it.URL, &it.Host, &it.Depth, &it.Priority) != nil {
			continue
		}
		// Spread concurrency across hosts for politeness
		if seenHost[it.Host] >= 1 {
			continue
		}
		seenHost[it.Host]++
		picked = append(picked, it)
	}
	rows.Close()

	if len(picked) == 0 {
		return nil
	}
	now := time.Now().Unix()
	tx, err := s.db.Begin()
	if err != nil {
		return picked
	}
	for _, it := range picked {
		_, _ = tx.Exec(`UPDATE frontier SET status = 'crawling', updated_at = ? WHERE url_hash = ?`, now, it.URLHash)
	}
	_ = tx.Commit()
	s.pendingApprox.Add(-int64(len(picked)))
	return picked
}

func (s *Store) MarkFrontierStatus(urlHash, status string) {
	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	_, _ = s.db.Exec(`UPDATE frontier SET status = ?, updated_at = ? WHERE url_hash = ?`, status, time.Now().Unix(), urlHash)
}

// GetDomainRobots returns cached robots.txt and crawl delay for a host.
func (s *Store) GetDomainRobots(host string) (robotsTxt string, delayMs int, fetchedAt int64, blocked bool) {
	var blk int
	err := s.db.QueryRow(
		`SELECT robots_txt, crawl_delay_ms, robots_fetched_at, blocked FROM domains WHERE host = ?`,
		host,
	).Scan(&robotsTxt, &delayMs, &fetchedAt, &blk)
	if err != nil {
		return "", 1500, 0, false
	}
	return robotsTxt, delayMs, fetchedAt, blk != 0
}

func (s *Store) SaveDomainRobots(host, robotsTxt string, delayMs int) {
	if delayMs < 1000 {
		delayMs = 1000
	}
	if delayMs > 15000 {
		delayMs = 15000
	}
	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	_, _ = s.db.Exec(
		`INSERT INTO domains (host, robots_txt, crawl_delay_ms, robots_fetched_at)
		 VALUES (?, ?, ?, ?)
		 ON CONFLICT(host) DO UPDATE SET robots_txt = excluded.robots_txt, crawl_delay_ms = excluded.crawl_delay_ms, robots_fetched_at = excluded.robots_fetched_at`,
		host, robotsTxt, delayMs, time.Now().Unix(),
	)
}

func (s *Store) ShouldFetchSitemap(host string) bool {
	var fetchedAt int64
	err := s.db.QueryRow(`SELECT sitemap_fetched_at FROM domains WHERE host = ?`, host).Scan(&fetchedAt)
	if err != nil {
		return true
	}
	return time.Now().Unix()-fetchedAt >= 86400
}

func (s *Store) MarkSitemapFetched(host string) {
	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	_, _ = s.db.Exec(
		`INSERT INTO domains (host, sitemap_fetched_at) VALUES (?, ?)
		 ON CONFLICT(host) DO UPDATE SET sitemap_fetched_at = excluded.sitemap_fetched_at`,
		host, time.Now().Unix(),
	)
}

func (s *Store) SetDomainBlocked(host string, blocked bool) error {
	host = strings.ToLower(strings.TrimSpace(host))
	if host == "" {
		return fmt.Errorf("empty host")
	}
	blk := 0
	if blocked {
		blk = 1
	}
	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	_, err := s.db.Exec(
		`INSERT INTO domains (host, blocked) VALUES (?, ?)
		 ON CONFLICT(host) DO UPDATE SET blocked = excluded.blocked`,
		host, blk,
	)
	if err == nil && blocked {
		_, _ = s.db.Exec(`DELETE FROM hot_postings WHERE doc_id IN (SELECT id FROM docs WHERE host = ?)`, host)
		_, _ = s.db.Exec(`DELETE FROM docs WHERE host = ?`, host)
		_, _ = s.db.Exec(`UPDATE frontier SET status = 'blocked' WHERE host = ?`, host)
		s.Cache.Clear()
	}
	return err
}

// IndexDocument stores full document text on HDD (Tier 3), writes all postings to HDD Cold Shards (Tier 3),
// and indexes metadata + hot-topic postings directly on SSD (Tier 2).
func (s *Store) IndexDocument(in IndexedDocInput) (int64, error) {
	urlHash := HashURL(in.URL)
	now := time.Now().Unix()

	// Pull any known inbound cross-domain anchor text pointing to this URL (SEO anchor-text signal!)
	var anchorTexts []string
	if aRows, err := s.db.Query(`SELECT anchor_text FROM anchors WHERE to_url_hash = ? LIMIT 12`, urlHash); err == nil {
		for aRows.Next() {
			var at string
			if aRows.Scan(&at) == nil && at != "" {
				anchorTexts = append(anchorTexts, at)
			}
		}
		aRows.Close()
	}

	// Tokenize fields for BM25F
	titleInput := in.Title
	if in.SiteName != "" && !strings.Contains(strings.ToLower(in.Title), strings.ToLower(in.SiteName)) {
		titleInput += " " + in.SiteName
	}
	headingsInput := in.Headings
	if len(anchorTexts) > 0 {
		headingsInput += " " + strings.Join(anchorTexts, " ")
	}
	titleTF, _ := text.TermFrequencies(titleInput)
	urlTF, _ := text.TermFrequencies(in.Host + " " + in.URL)
	headTF, _ := text.TermFrequencies(headingsInput)
	bodyTF, bodyLen := text.TermFrequencies(in.Body)

	if bodyLen == 0 && len(titleTF) == 0 {
		return 0, fmt.Errorf("empty document")
	}

	// Merge term counts: [title, url, headings, body]
	merged := make(map[string][4]uint16, len(bodyTF)+len(titleTF))
	clamp16 := func(v int) uint16 {
		if v > 65535 {
			return 65535
		}
		return uint16(v)
	}
	for t, c := range titleTF {
		arr := merged[t]
		arr[0] = clamp16(c)
		merged[t] = arr
	}
	for t, c := range urlTF {
		arr := merged[t]
		arr[1] = clamp16(c)
		merged[t] = arr
	}
	for t, c := range headTF {
		arr := merged[t]
		arr[2] = clamp16(c)
		merged[t] = arr
	}
	for t, c := range bodyTF {
		arr := merged[t]
		arr[3] = clamp16(c)
		merged[t] = arr
	}

	// Cap unique terms per doc to avoid spam bombs
	if len(merged) > 2500 {
		type kv struct {
			t string
			w int
		}
		arr := make([]kv, 0, len(merged))
		for t, f := range merged {
			arr = append(arr, kv{t: t, w: int(f[0])*5 + int(f[1])*3 + int(f[2])*2 + int(f[3])})
		}
		sort.Slice(arr, func(i, j int) bool { return arr[i].w > arr[j].w })
		trimmed := make(map[string][4]uint16, 2500)
		for _, item := range arr[:2500] {
			trimmed[item.t] = merged[item.t]
		}
		merged = trimmed
	}

	// 1. Archive full document sequentially on Tier 3 HDD
	rawLinkURLs := make([]string, 0, len(in.OutLinks))
	for _, lk := range in.OutLinks {
		rawLinkURLs = append(rawLinkURLs, lk.URL)
	}
	packID, offset, length, err := s.HDD.AppendDocument(&ColdDocument{
		URL:      in.URL,
		Host:     in.Host,
		Title:    in.Title,
		MetaDesc: in.MetaDesc,
		Headings: in.Headings,
		Body:     in.Body,
		Links:    rawLinkURLs,
	})
	if err != nil {
		return 0, fmt.Errorf("hdd append doc: %w", err)
	}

	preview := ""
	if !in.NoSnippet {
		preview = text.BuildSnippet(in.Body, in.MetaDesc, nil, 320)
	}
	noSnipInt := 0
	if in.NoSnippet {
		noSnipInt = 1
	}

	// 2. Upsert metadata on Tier 2 SSD
	s.writeMu.Lock()
	var docID int64
	err = s.db.QueryRow(`SELECT id FROM docs WHERE url_hash = ?`, urlHash).Scan(&docID)
	isHot := 0
	hotScore := 0.0
	if in.IsHotSeed {
		isHot = 1
		hotScore = 10.0
	}

	if err == sql.ErrNoRows {
		res, execErr := s.db.Exec(
			`INSERT INTO docs (url, url_hash, host, title, meta_desc, preview_text, word_count, content_hash, pagerank, hot_score, is_hot, cold_pack_id, cold_offset, cold_len, crawled_at, site_name, favicon, lang, published_at, nosnippet, schema_type, rich_json)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0.25, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			in.URL, urlHash, in.Host, in.Title, in.MetaDesc, preview, bodyLen, in.ContentHash,
			hotScore, isHot, packID, offset, length, now,
			in.SiteName, in.Favicon, in.Lang, in.PublishedAt, noSnipInt, in.SchemaType, in.RichJSON,
		)
		if execErr != nil {
			s.writeMu.Unlock()
			return 0, execErr
		}
		docID, _ = res.LastInsertId()
	} else if err == nil {
		_, execErr := s.db.Exec(
			`UPDATE docs SET title=?, meta_desc=?, preview_text=?, word_count=?, content_hash=?,
			 cold_pack_id=?, cold_offset=?, cold_len=?, crawled_at=?, is_hot=MAX(is_hot, ?),
			 site_name=?, favicon=?, lang=?, published_at=?, nosnippet=?, schema_type=?, rich_json=?
			 WHERE id=?`,
			in.Title, in.MetaDesc, preview, bodyLen, in.ContentHash,
			packID, offset, length, now, isHot,
			in.SiteName, in.Favicon, in.Lang, in.PublishedAt, noSnipInt, in.SchemaType, in.RichJSON,
			docID,
		)
		if execErr != nil {
			s.writeMu.Unlock()
			return 0, execErr
		}
	} else {
		s.writeMu.Unlock()
		return 0, err
	}

	// Update domain doc count
	_, _ = s.db.Exec(
		`INSERT INTO domains (host, doc_count) VALUES (?, 1)
		 ON CONFLICT(host) DO UPDATE SET doc_count = doc_count + 1`,
		in.Host,
	)

	// Record followable outbound links in link graph + cross-domain anchor text (cap 40 links per page)
	if len(in.OutLinks) > 0 {
		srcRoot := rank.ParseDomain(in.Host).RootDomain
		tx, txErr := s.db.Begin()
		if txErr == nil {
			stmt, _ := tx.Prepare(`INSERT OR IGNORE INTO links (from_doc_id, to_url_hash) VALUES (?, ?)`)
			anchorStmt, _ := tx.Prepare(`INSERT OR IGNORE INTO anchors (to_url_hash, from_host, anchor_text) VALUES (?, ?, ?)`)
			limit := len(in.OutLinks)
			if limit > 40 {
				limit = 40
			}
			for _, target := range in.OutLinks[:limit] {
				tHash := HashURL(target.URL)
				if stmt != nil {
					_, _ = stmt.Exec(docID, tHash)
				}
				if anchorStmt != nil && target.Anchor != "" {
					if tu, err := url.Parse(target.URL); err == nil {
						if rank.ParseDomain(tu.Hostname()).RootDomain != srcRoot {
							_, _ = anchorStmt.Exec(tHash, in.Host, target.Anchor)
						}
					}
				}
			}
			if stmt != nil {
				_ = stmt.Close()
			}
			if anchorStmt != nil {
				_ = anchorStmt.Close()
			}
			_ = tx.Commit()
		}
	}

	// Decide whether to immediately index into Tier 2 SSD hot_postings:
	// - Full body postings on SSD ONLY for hot docs (top 20k) or while corpus <= 20k!
	// - For cold docs (> 20k), keep ONLY lightweight title & URL postings on SSD;
	//   all body & heading postings live permanently on the 1.1 TB HDD cold shards
	//   and auto-promote to SSD + RAM when queried!
	var docCount int64
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM docs`).Scan(&docCount)
	putAllInHotSSD := isHot == 1 || docCount <= maxSSDHotDocs

	tx, txErr := s.db.Begin()
	if txErr == nil {
		stmt, _ := tx.Prepare(
			`INSERT OR REPLACE INTO hot_postings (term, doc_id, title_tf, url_tf, heading_tf, body_tf, doc_len)
			 VALUES (?, ?, ?, ?, ?, ?, ?)`,
		)
		termStmt, _ := tx.Prepare(
			`INSERT INTO hot_terms (term, doc_freq, promoted_at) VALUES (?, 1, ?)
			 ON CONFLICT(term) DO UPDATE SET doc_freq = doc_freq + 1`,
		)
		if stmt != nil {
			docLenU32 := uint32(bodyLen)
			if docLenU32 == 0 {
				docLenU32 = 1
			}
			for t, f := range merged {
				if putAllInHotSSD || f[0] > 0 || f[1] > 0 {
					_, _ = stmt.Exec(t, docID, f[0], f[1], f[2], f[3], docLenU32)
					if termStmt != nil {
						_, _ = termStmt.Exec(t, now)
					}
					s.Cache.InvalidateHotTerm(t)
				}
			}
			_ = stmt.Close()
		}
		if termStmt != nil {
			_ = termStmt.Close()
		}
		_ = tx.Commit()
	}
	s.writeMu.Unlock()

	// 3. Always append ALL postings to Tier 3 HDD Cold Index Shards (permanent 1.1 TB archive)
	docLenU32 := uint32(bodyLen)
	if docLenU32 == 0 {
		docLenU32 = 1
	}
	if err := s.HDD.AppendPostings(docID, docLenU32, merged); err != nil {
		return docID, fmt.Errorf("hdd append postings: %w", err)
	}

	return docID, nil
}

// Search executes a full 3-tier BM25F + PageRank search:
// L1 RAM Query Cache -> L2 SSD Warm Cache -> L1 RAM Hot Postings -> L2 SSD Hot Index -> L3 HDD Cold Shards.
func (s *Store) Search(rawQuery string, page, perPage int) (*SearchResponse, error) {
	start := time.Now()
	if page < 1 {
		page = 1
	}
	if perPage < 1 || perPage > 50 {
		perPage = 15
	}

	pq := query.Parse(rawQuery)
	if pq.Normalized == "" {
		return &SearchResponse{
			Query:     rawQuery,
			Page:      page,
			PerPage:   perPage,
			CacheTier: "L1-RAM",
			Results:   []SearchHit{},
		}, nil
	}

	cacheKey := fmt.Sprintf("v6:q=%s&p=%d&n=%d", pq.Normalized, page, perPage)

	// Record query popularity asynchronously for hot-topic promotion
	go s.recordQueryHit(pq.Normalized, pq.Terms)

	// 1. Check Tier 1 RAM Cache & Tier 2 SSD Warm Cache
	if cached, tier, ok := s.Cache.Get(cacheKey); ok {
		out := *cached
		out.CacheTier = tier
		out.ElapsedMs = math.Round(float64(time.Since(start).Microseconds())/10.0) / 100.0
		return &out, nil
	}

	// 2. Gather postings per query term across RAM -> SSD -> HDD
	var totalDocs int64
	var avgDocLen float64
	_ = s.db.QueryRow(`SELECT COUNT(*), COALESCE(AVG(NULLIF(word_count, 0)), 350.0) FROM docs`).Scan(&totalDocs, &avgDocLen)
	if totalDocs == 0 {
		return &SearchResponse{
			Query:       rawQuery,
			Normalized:  pq.Normalized,
			Page:        page,
			PerPage:     perPage,
			TotalHits:   0,
			ElapsedMs:   float64(time.Since(start).Milliseconds()),
			CacheTier:   "L2-SSD-INDEX",
			Results:     []SearchHit{},
			Highlight:   pq.RawTerms,
			GeneratedAt: time.Now().Unix(),
		}, nil
	}
	if avgDocLen < 50 {
		avgDocLen = 250
	}

	usedHDD := false
	usedRAMPostings := true

	fetchPostings := func(term string) []Posting {
		if p, ok := s.Cache.GetHotPostings(term); ok {
			return p
		}
		usedRAMPostings = false

		// Check Tier 2 SSD hot_postings first
		rows, err := s.db.Query(
			`SELECT doc_id, title_tf, url_tf, heading_tf, body_tf, doc_len FROM hot_postings WHERE term = ? LIMIT 8000`,
			term,
		)
		var ssdList []Posting
		if err == nil {
			for rows.Next() {
				var p Posting
				if rows.Scan(&p.DocID, &p.TitleTF, &p.URLTF, &p.HeadingTF, &p.BodyTF, &p.DocLen) == nil {
					ssdList = append(ssdList, p)
				}
			}
			rows.Close()
		}

		// If term is missing or sparse on SSD, read full cold shard from Tier 3 HDD!
		if len(ssdList) < 25 {
			coldList, err := s.HDD.ReadColdPostings(term)
			if err == nil && len(coldList) > len(ssdList) {
				usedHDD = true
				// Merge SSD + HDD (dedup by DocID)
				merged := make(map[int64]Posting, len(coldList)+len(ssdList))
				for _, p := range coldList {
					merged[p.DocID] = p
				}
				for _, p := range ssdList {
					merged[p.DocID] = p
				}
				out := make([]Posting, 0, len(merged))
				for _, p := range merged {
					out = append(out, p)
				}
				// Promote this hot term asynchronously to SSD + L1 RAM!
				go s.promoteTermToSSD(term, out)
				s.Cache.SetHotPostings(term, out)
				return out
			}
		}

		s.Cache.SetHotPostings(term, ssdList)
		return ssdList
	}

	// Build excluded doc set (-term)
	excludedDocs := make(map[int64]struct{})
	for _, ex := range pq.Exclude {
		for _, p := range fetchPostings(ex) {
			excludedDocs[p.DocID] = struct{}{}
		}
	}

	// Site-only query (e.g. `site:rigby.lol` with no extra terms)
	type docAccum struct {
		score        float64
		matchedTerms int
		altMatched   int
		titleMatched int
	}
	scores := make(map[int64]*docAccum)

	if len(pq.Terms) == 0 && pq.SiteFilter != "" {
		rows, err := s.db.Query(
			`SELECT id, pagerank FROM docs WHERE host = ? OR host LIKE ? ORDER BY pagerank DESC, crawled_at DESC LIMIT 200`,
			pq.SiteFilter, "%."+pq.SiteFilter,
		)
		if err == nil {
			for rows.Next() {
				var id int64
				var pr float64
				if rows.Scan(&id, &pr) == nil {
					if _, ex := excludedDocs[id]; !ex {
						scores[id] = &docAccum{score: 1.0 + pr*5.0, matchedTerms: 1}
					}
				}
			}
			rows.Close()
		}
	} else {
		// BM25F scoring across primary query terms AND cross-script Latin aliases/transliterations
		const (
			k1     = 1.35
			b      = 0.65
			wTitle = 4.2
			wURL   = 2.6
			wHead  = 1.8
			wBody  = 1.0
		)
		titleReq := make(map[string]struct{}, len(pq.TitleTerms))
		for _, tt := range pq.TitleTerms {
			titleReq[tt] = struct{}{}
		}

		scoreTermList := func(terms []string, weight float64, isAlt bool) {
			for _, term := range terms {
				postings := fetchPostings(term)
				df := float64(len(postings))
				if df == 0 {
					continue
				}
				idf := math.Log(1.0 + (float64(totalDocs)-df+0.5)/(df+0.5))
				_, mustBeInTitle := titleReq[term]

				for _, p := range postings {
					if _, ex := excludedDocs[p.DocID]; ex {
						continue
					}
					if mustBeInTitle && p.TitleTF == 0 {
						continue
					}
					tTF := math.Min(float64(p.TitleTF), 2.0)
					uTF := math.Min(float64(p.URLTF), 2.0)
					hTF := math.Min(float64(p.HeadingTF), 4.0)
					bTF := float64(p.BodyTF)

					dl := float64(p.DocLen)
					if dl < 30 {
						dl = 30
					}
					bodyNorm := 1.0 - b + b*(dl/avgDocLen)
					titleUrlScore := idf * ((tTF*wTitle + uTF*wURL) * (k1 + 1.0)) / ((tTF*wTitle + uTF*wURL) + k1)
					bodyPart := hTF*wHead + bTF*wBody
					bodyScore := 0.0
					if bodyPart > 0 {
						bodyScore = idf * ((bodyPart * (k1 + 1.0)) / (bodyPart + k1*bodyNorm))
					}
					bm25 := (titleUrlScore + bodyScore) * weight
					if bm25 <= 0 {
						continue
					}

					acc := scores[p.DocID]
					if acc == nil {
						acc = &docAccum{}
						scores[p.DocID] = acc
					}
					acc.score += bm25
					if isAlt {
						acc.altMatched++
					} else {
						acc.matchedTerms++
					}
					if p.TitleTF > 0 {
						acc.titleMatched++
					}
				}
			}
		}

		scoreTermList(pq.Terms, 1.0, false)
		if len(pq.AltTerms) > 0 {
			altWeight := 0.65
			if pq.AltIsExactAlias {
				altWeight = 0.92
			}
			// Skip terms already scored in pq.Terms
			primSet := make(map[string]struct{}, len(pq.Terms))
			for _, t := range pq.Terms {
				primSet[t] = struct{}{}
			}
			var dedupAlt []string
			for _, at := range pq.AltTerms {
				if _, dup := primSet[at]; !dup {
					dedupAlt = append(dedupAlt, at)
				}
			}
			scoreTermList(dedupAlt, altWeight, true)
		}

		// Navigational candidate injection for BOTH primary query AND cross-script Latin alias!
		// Ensures "ютуб" -> youtube.com, "гугл" -> google.com, "википедия" -> ru.wikipedia.org / wikipedia.org, etc.
		injectNavCandidates := func(nq string, termCount int) {
			cq := rank.CompactAlphaNum(nq)
			if len(cq) < 2 || pq.SiteFilter != "" {
				return
			}
			navRows, err := s.db.Query(
				`SELECT id, pagerank FROM docs
				 WHERE host LIKE ? OR host LIKE ? OR host LIKE ? OR host LIKE ? OR host LIKE ? OR host LIKE ? OR LOWER(title) = ?
				 ORDER BY LENGTH(url) ASC, pagerank DESC
				 LIMIT 60`,
				cq+".%", "www."+cq+".%", cq+"-%", "en."+cq+".%", "ru."+cq+".%", "uk."+cq+".%", nq,
			)
			if err == nil {
				for navRows.Next() {
					var id int64
					var pr float64
					if navRows.Scan(&id, &pr) == nil {
						if _, ex := excludedDocs[id]; ex {
							continue
						}
						acc := scores[id]
						if acc == nil {
							scores[id] = &docAccum{
								score:        4.2 + math.Log1p(pr)*0.55,
								matchedTerms: termCount,
								titleMatched: 1,
							}
						} else if acc.matchedTerms < termCount {
							acc.matchedTerms = termCount
						}
					}
				}
				navRows.Close()
			}
		}

		injectNavCandidates(pq.Normalized, len(pq.Terms))
		if pq.AltNormalized != "" {
			altCnt := len(pq.AltTerms)
			if altCnt == 0 {
				altCnt = len(pq.Terms)
			}
			injectNavCandidates(pq.AltNormalized, altCnt)
		}
	}

	// Rank top candidates before fetching metadata
	type cand struct {
		docID int64
		score float64
		hits  int
	}
	cands := make([]cand, 0, len(scores))
	numTerms := len(pq.Terms)
	numAltTerms := len(pq.AltTerms)
	for id, acc := range scores {
		bestHits := acc.matchedTerms
		denom := numTerms
		if acc.altMatched > bestHits && numAltTerms > 0 {
			bestHits = acc.altMatched
			denom = numAltTerms
		}
		if bestHits > denom && denom > 0 {
			bestHits = denom
		}
		// Strong coverage bonus when a document matches ALL query terms (in either script!)
		coverageBoost := 1.0
		if denom > 1 {
			ratio := float64(bestHits) / float64(denom)
			coverageBoost = 0.40 + 0.90*ratio*ratio
			if bestHits == denom {
				coverageBoost *= 1.40
			}
		}
		if acc.titleMatched > 0 {
			coverageBoost *= 1.15
		}
		cands = append(cands, cand{docID: id, score: acc.score * coverageBoost, hits: bestHits})
	}
	sort.Slice(cands, func(i, j int) bool { return cands[i].score > cands[j].score })

	// Inspect up to top 800 candidates for full navigational, PageRank, boilerplate & domain-diversity ranking
	if len(cands) > 800 {
		cands = cands[:800]
	}

	type docMeta struct {
		id          int64
		url         string
		host        string
		title       string
		metaDesc    string
		preview     string
		wordCount   int
		contentHash string
		pagerank    float64
		isHot       int
		coldPackID  int
		coldOffset  int64
		coldLen     int
		crawledAt   int64
		siteName    string
		favicon     string
		lang        string
		publishedAt string
		noSnippet   int
		schemaType  string
		richJSON    string
	}

	type preRanked struct {
		hit         SearchHit
		rootDomain  string
		normTitle   string
		contentHash string
	}

	var preList []preRanked

	for _, c := range cands {
		var m docMeta
		err := s.db.QueryRow(
			`SELECT id, url, host, title, meta_desc, preview_text, word_count, content_hash, pagerank, is_hot, cold_pack_id, cold_offset, cold_len, crawled_at,
			        site_name, favicon, lang, published_at, nosnippet, schema_type, rich_json
			 FROM docs WHERE id = ?`,
			c.docID,
		).Scan(&m.id, &m.url, &m.host, &m.title, &m.metaDesc, &m.preview, &m.wordCount, &m.contentHash, &m.pagerank, &m.isHot, &m.coldPackID, &m.coldOffset, &m.coldLen, &m.crawledAt,
			&m.siteName, &m.favicon, &m.lang, &m.publishedAt, &m.noSnippet, &m.schemaType, &m.richJSON)
		if err != nil {
			continue
		}

		// Site filter
		if pq.SiteFilter != "" && m.host != pq.SiteFilter && !strings.HasSuffix(m.host, "."+pq.SiteFilter) {
			continue
		}

		// Load full body from HDD only when needed for exact phrase verification
		bodyForSnippet := m.preview
		if len(pq.Phrases) > 0 {
			lowerJoined := strings.ToLower(m.title + " " + m.metaDesc + " " + m.preview)
			phraseMissing := false
			for _, ph := range pq.Phrases {
				if !strings.Contains(lowerJoined, ph) {
					phraseMissing = true
					break
				}
			}
			if phraseMissing && m.coldPackID > 0 {
				if coldDoc, err := s.HDD.ReadDocument(m.coldPackID, m.coldOffset, m.coldLen); err == nil {
					usedHDD = true
					bodyForSnippet = coldDoc.Body
					lowerFull := strings.ToLower(coldDoc.Title + " " + coldDoc.MetaDesc + " " + coldDoc.Body)
					phraseMissing = false
					for _, ph := range pq.Phrases {
						if !strings.Contains(lowerFull, ph) {
							phraseMissing = true
							break
						}
					}
				}
			}
			if phraseMissing {
				continue
			}
		}

		signalMult := rank.ComputeSignals(m.url, m.title, pq.Normalized, pq.RawTerms, pq.AltNormalized, pq.AltRawTerms, pq.SiteFilter)
		seoMult := rank.ComputeSEOBoost(m.lang, m.schemaType, m.metaDesc, pq.Normalized, pq.AltNormalized)
		prBoost := 1.0 + math.Log1p(m.pagerank*2.5)*0.75
		finalScore := c.score * prBoost * signalMult * seoMult

		tierLabel := "HDD-COLD"
		if m.isHot == 1 {
			tierLabel = "SSD-HOT"
		}

		snippet := ""
		if m.noSnippet == 0 {
			snippet = text.BuildSnippet(bodyForSnippet, m.metaDesc, pq.RawTerms, 240)
		}
		var richRaw json.RawMessage
		if len(m.richJSON) > 2 {
			richRaw = json.RawMessage(m.richJSON)
		}

		dp := rank.ParseDomain(m.host)
		preList = append(preList, preRanked{
			rootDomain:  dp.RootDomain,
			normTitle:   strings.ToLower(strings.TrimSpace(m.title)),
			contentHash: m.contentHash,
			hit: SearchHit{
				DocID:       m.id,
				URL:         m.url,
				Host:        m.host,
				Title:       m.title,
				Snippet:     snippet,
				SiteName:    m.siteName,
				Favicon:     m.favicon,
				Lang:        m.lang,
				PublishedAt: m.publishedAt,
				NoSnippet:   m.noSnippet != 0,
				SchemaType:  m.schemaType,
				Rich:        richRaw,
				Score:       math.Round(finalScore*100) / 100,
				PageRank:    math.Round(m.pagerank*1000) / 1000,
				WordCount:   m.wordCount,
				CrawledAt:   m.crawledAt,
				StorageTier: tierLabel,
			},
		})
	}

	// Sort by true relevance BEFORE deduplication & registrable-domain diversity dampening!
	sort.Slice(preList, func(i, j int) bool { return preList[i].hit.Score > preList[j].hit.Score })

	// Deduplicate identical titles on same host & duplicate content hashes, then apply eTLD+1 domain diversity
	seenHostTitle := make(map[string]struct{}, len(preList))
	seenContent := make(map[string]struct{}, len(preList))
	rootCounts := make(map[string]int)
	var ranked []SearchHit

	for _, item := range preList {
		htKey := item.hit.Host + "|" + item.normTitle
		if _, dup := seenHostTitle[htKey]; dup {
			continue
		}
		if item.contentHash != "" {
			if _, dup := seenContent[item.contentHash]; dup {
				continue
			}
			seenContent[item.contentHash] = struct{}{}
		}
		seenHostTitle[htKey] = struct{}{}

		hit := item.hit
		if pq.SiteFilter == "" {
			cnt := rootCounts[item.rootDomain]
			if cnt == 1 {
				hit.Score = math.Round(hit.Score*0.62*100) / 100
			} else if cnt == 2 {
				hit.Score = math.Round(hit.Score*0.35*100) / 100
			} else if cnt >= 3 {
				hit.Score = math.Round(hit.Score*0.18*100) / 100
			}
		}
		rootCounts[item.rootDomain]++
		ranked = append(ranked, hit)
	}

	sort.Slice(ranked, func(i, j int) bool { return ranked[i].Score > ranked[j].Score })

	totalHits := len(ranked)
	startIdx := (page - 1) * perPage
	endIdx := startIdx + perPage
	if startIdx > totalHits {
		startIdx = totalHits
	}
	if endIdx > totalHits {
		endIdx = totalHits
	}
	pageHits := ranked[startIdx:endIdx]
	if pageHits == nil {
		pageHits = []SearchHit{}
	}

	// Only fall back to HDD body excerpt when a page allows snippets and has no meta description at all
	for i := range pageHits {
		if pageHits[i].NoSnippet {
			continue
		}
		var metaDesc string
		var packID, coldLen int
		var coldOff int64
		if s.db.QueryRow(`SELECT meta_desc, cold_pack_id, cold_offset, cold_len FROM docs WHERE id = ?`, pageHits[i].DocID).Scan(&metaDesc, &packID, &coldOff, &coldLen) == nil {
			if len(strings.TrimSpace(metaDesc)) >= 12 {
				continue
			}
			lowerSnip := strings.ToLower(pageHits[i].Snippet)
			hasTerm := false
			for _, rt := range pq.RawTerms {
				if len(rt) >= 2 && strings.Contains(lowerSnip, rt) {
					hasTerm = true
					break
				}
			}
			if !hasTerm && len(pq.RawTerms) > 0 && packID > 0 {
				if coldDoc, err := s.HDD.ReadDocument(packID, coldOff, coldLen); err == nil {
					pageHits[i].Snippet = text.BuildSnippet(coldDoc.Body, coldDoc.MetaDesc, pq.RawTerms, 240)
				}
			}
		}
	}

	tierUsed := "L2-SSD-INDEX"
	if usedHDD {
		tierUsed = "L3-HDD-INDEX"
	} else if usedRAMPostings && len(pq.Terms) > 0 {
		tierUsed = "L1-RAM-INDEX"
	}

	highlightTerms := append([]string{}, pq.RawTerms...)
	for _, at := range pq.AltRawTerms {
		dup := false
		for _, ht := range highlightTerms {
			if ht == at {
				dup = true
				break
			}
		}
		if !dup {
			highlightTerms = append(highlightTerms, at)
		}
	}

	resp := &SearchResponse{
		Query:       rawQuery,
		Normalized:  pq.Normalized,
		Page:        page,
		PerPage:     perPage,
		TotalHits:   totalHits,
		ElapsedMs:   math.Round(float64(time.Since(start).Microseconds())/10.0) / 100.0,
		CacheTier:   tierUsed,
		Results:     pageHits,
		Highlight:   highlightTerms,
		GeneratedAt: time.Now().Unix(),
	}

	// Cache in Tier 1 RAM (evicted older items automatically spill to Tier 2 SSD warm cache!)
	s.Cache.Set(cacheKey, resp)
	return resp, nil
}

func (s *Store) recordQueryHit(norm string, terms []string) {
	now := time.Now().Unix()
	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	_, _ = s.db.Exec(
		`INSERT INTO query_stats (query_norm, hits, last_queried_at) VALUES (?, 1, ?)
		 ON CONFLICT(query_norm) DO UPDATE SET hits = hits + 1, last_queried_at = excluded.last_queried_at`,
		norm, now,
	)
	for _, t := range terms {
		_, _ = s.db.Exec(
			`INSERT INTO hot_terms (term, query_hits, last_queried_at) VALUES (?, 1, ?)
			 ON CONFLICT(term) DO UPDATE SET query_hits = query_hits + 1, last_queried_at = excluded.last_queried_at`,
			t, now,
		)
	}
}

func (s *Store) promoteTermToSSD(term string, postings []Posting) {
	if len(postings) == 0 {
		return
	}
	now := time.Now().Unix()
	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	tx, err := s.db.Begin()
	if err != nil {
		return
	}
	stmt, err := tx.Prepare(
		`INSERT OR REPLACE INTO hot_postings (term, doc_id, title_tf, url_tf, heading_tf, body_tf, doc_len)
		 VALUES (?, ?, ?, ?, ?, ?, ?)`,
	)
	if err != nil {
		_ = tx.Rollback()
		return
	}
	limit := len(postings)
	if limit > 5000 {
		limit = 5000
	}
	for _, p := range postings[:limit] {
		_, _ = stmt.Exec(term, p.DocID, p.TitleTF, p.URLTF, p.HeadingTF, p.BodyTF, p.DocLen)
	}
	_ = stmt.Close()
	_, _ = tx.Exec(
		`INSERT INTO hot_terms (term, doc_freq, promoted_at) VALUES (?, ?, ?)
		 ON CONFLICT(term) DO UPDATE SET doc_freq = excluded.doc_freq, promoted_at = excluded.promoted_at`,
		term, len(postings), now,
	)
	_ = tx.Commit()
}

// RecomputePageRankAndHotTier computes iterative PageRank across the crawled link graph
// and marks the top hot documents & topics on the SSD hot tier.
func (s *Store) RecomputePageRankAndHotTier() (int, error) {
	// Load doc ID -> url_hash mapping
	rows, err := s.db.Query(`SELECT id, url_hash FROM docs`)
	if err != nil {
		return 0, err
	}
	hashToID := make(map[string]int64)
	var docIDs []int64
	for rows.Next() {
		var id int64
		var h string
		if rows.Scan(&id, &h) == nil {
			hashToID[h] = id
			docIDs = append(docIDs, id)
		}
	}
	rows.Close()

	n := len(docIDs)
	if n == 0 {
		return 0, nil
	}

	// Load internal graph edges
	outLinks := make(map[int64][]int64, n)
	lRows, err := s.db.Query(`SELECT from_doc_id, to_url_hash FROM links`)
	if err == nil {
		for lRows.Next() {
			var from int64
			var toHash string
			if lRows.Scan(&from, &toHash) == nil {
				if toID, ok := hashToID[toHash]; ok && toID != from {
					outLinks[from] = append(outLinks[from], toID)
				}
			}
		}
		lRows.Close()
	}

	pr := make(map[int64]float64, n)
	initVal := 1.0 / float64(n)
	for _, id := range docIDs {
		pr[id] = initVal
	}

	const damping = 0.85
	for iter := 0; iter < 12; iter++ {
		next := make(map[int64]float64, n)
		base := (1.0 - damping) / float64(n)
		for _, id := range docIDs {
			next[id] = base
		}
		var sinkSum float64
		for _, id := range docIDs {
			targets := outLinks[id]
			if len(targets) == 0 {
				sinkSum += pr[id]
				continue
			}
			share := damping * pr[id] / float64(len(targets))
			for _, t := range targets {
				next[t] += share
			}
		}
		sinkShare := damping * sinkSum / float64(n)
		for _, id := range docIDs {
			next[id] += sinkShare
		}
		pr = next
	}

	// Scale PageRank into human-readable 0.1..10.0 range
	scale := float64(n)
	s.writeMu.Lock()
	tx, err := s.db.Begin()
	if err != nil {
		s.writeMu.Unlock()
		return 0, err
	}
	stmt, _ := tx.Prepare(`UPDATE docs SET pagerank = ?, hot_score = ? WHERE id = ?`)
	for _, id := range docIDs {
		val := pr[id] * scale
		if val < 0.05 {
			val = 0.05
		}
		_, _ = stmt.Exec(val, val, id)
	}
	_ = stmt.Close()
	// Mark top maxSSDHotDocs (20,000) docs by PageRank/hot_score as SSD-HOT
	_, _ = tx.Exec(`UPDATE docs SET is_hot = 0`)
	_, _ = tx.Exec(`UPDATE docs SET is_hot = 1 WHERE id IN (SELECT id FROM docs ORDER BY hot_score DESC LIMIT ?)`, maxSSDHotDocs)
	_ = tx.Commit()
	s.writeMu.Unlock()

	return n, nil
}

// EvictColdSSDTier enforces strict Tier 2 SSD storage budgets so hot.db stays bounded (~1-2 GB)
// forever while the 1.1 TB HDD cold archive absorbs unlimited corpus growth:
// 1. Prunes frontier pending queue back to maxFrontierPending (300k) and removes stale done/error rows.
// 2. Evicts cold, unqueried postings from SSD hot_postings (already safely archived on HDD cold shards!).
// 3. Reclaims freed SQLite pages back to the OS via incremental_vacuum + WAL truncate checkpoint.
func (s *Store) EvictColdSSDTier() (evictedPostings int64, prunedFrontier int64) {
	now := time.Now().Unix()

	// 1. Prune frontier (keep top maxFrontierPending pending URLs + drop stale completed/error entries)
	var pending int64
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM frontier WHERE status = 'pending'`).Scan(&pending)
	s.pendingApprox.Store(pending)

	s.writeMu.Lock()
	if res, err := s.db.Exec(
		`DELETE FROM frontier WHERE status IN ('error', 'disallowed') AND updated_at < ?`,
		now-6*3600,
	); err == nil {
		if n, _ := res.RowsAffected(); n > 0 {
			prunedFrontier += n
		}
	}
	if res, err := s.db.Exec(
		`DELETE FROM frontier WHERE status = 'done' AND updated_at < ?`,
		now-24*3600,
	); err == nil {
		if n, _ := res.RowsAffected(); n > 0 {
			prunedFrontier += n
		}
	}
	if pending > maxFrontierPending {
		excess := pending - maxFrontierPending
		if excess > 150000 {
			excess = 150000 // bounded batch per cycle so locks stay short
		}
		if res, err := s.db.Exec(
			`DELETE FROM frontier WHERE url_hash IN (
				SELECT url_hash FROM frontier WHERE status = 'pending'
				ORDER BY priority ASC, discovered_at DESC
				LIMIT ?
			)`,
			excess,
		); err == nil {
			if n, _ := res.RowsAffected(); n > 0 {
				prunedFrontier += n
				s.pendingApprox.Add(-n)
			}
		}
	}
	s.writeMu.Unlock()

	// 2. Evict cold SSD hot_postings & hot_terms when over budget (100% lossless: HDD shards hold everything!)
	var totalPostings, totalTerms int64
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM hot_postings`).Scan(&totalPostings)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM hot_terms`).Scan(&totalTerms)

	if totalPostings > maxSSDHotPostings || totalTerms > maxSSDHotTerms {
		// Pick coldest, never-queried terms (starting with low-df hapax/junk terms, then oldest promoted)
		var coldTerms []string
		rows, err := s.db.Query(
			`SELECT term FROM hot_terms
			 WHERE query_hits = 0
			 ORDER BY doc_freq ASC, promoted_at ASC
			 LIMIT 40000`,
		)
		if err == nil {
			for rows.Next() {
				var t string
				if rows.Scan(&t) == nil {
					coldTerms = append(coldTerms, t)
				}
			}
			rows.Close()
		}

		if len(coldTerms) > 0 {
			s.writeMu.Lock()
			tx, err := s.db.Begin()
			if err == nil {
				delPost, _ := tx.Prepare(`DELETE FROM hot_postings WHERE term = ? AND title_tf = 0 AND url_tf = 0`)
				delAllPost, _ := tx.Prepare(`DELETE FROM hot_postings WHERE term = ?`)
				delTerm, _ := tx.Prepare(`DELETE FROM hot_terms WHERE term = ? AND query_hits = 0`)
				overTerms := totalTerms > maxSSDHotTerms
				for _, t := range coldTerms {
					// If we're way over term budget, evict the entire cold term from SSD (HDD still serves it!);
					// otherwise keep tiny title/url hits and only evict heavy body-only postings.
					if overTerms && delAllPost != nil {
						if res, err := delAllPost.Exec(t); err == nil {
							if n, _ := res.RowsAffected(); n > 0 {
								evictedPostings += n
							}
						}
						if delTerm != nil {
							_, _ = delTerm.Exec(t)
						}
					} else if delPost != nil {
						if res, err := delPost.Exec(t); err == nil {
							if n, _ := res.RowsAffected(); n > 0 {
								evictedPostings += n
							}
						}
					}
					s.Cache.InvalidateHotTerm(t)
				}
				if delPost != nil {
					_ = delPost.Close()
				}
				if delAllPost != nil {
					_ = delAllPost.Close()
				}
				if delTerm != nil {
					_ = delTerm.Close()
				}
				_ = tx.Commit()
			}
			s.writeMu.Unlock()
		}
	}

	// 3. Reclaim freed SQLite pages back to the SSD & truncate WAL
	if evictedPostings > 0 || prunedFrontier > 0 {
		s.ssdEvictedPostings.Add(evictedPostings)
		s.frontierPruned.Add(prunedFrontier)
		s.writeMu.Lock()
		_, _ = s.db.Exec(`PRAGMA incremental_vacuum(20000)`)
		_, _ = s.db.Exec(`PRAGMA wal_checkpoint(TRUNCATE)`)
		s.writeMu.Unlock()
	}

	return evictedPostings, prunedFrontier
}

type HotTopic struct {
	Query string `json:"query"`
	Hits  int64  `json:"hits"`
}

type DomainStat struct {
	Host     string `json:"host"`
	DocCount int64  `json:"docCount"`
	Blocked  bool   `json:"blocked"`
}

type EngineStats struct {
	IndexedDocs        int64        `json:"indexedDocs"`
	HotSSDDocs         int64        `json:"hotSsdDocs"`
	HotSSDPostings     int64        `json:"hotSsdPostings"`
	HotTerms           int64        `json:"hotTerms"`
	SSDEvictedPostings int64        `json:"ssdEvictedPostings"`
	FrontierPruned     int64        `json:"frontierPruned"`
	FrontierPending    int64        `json:"frontierPending"`
	FrontierDone    int64        `json:"frontierDone"`
	FrontierErrors  int64        `json:"frontierErrors"`
	UniqueDomains   int64        `json:"uniqueDomains"`
	LinkEdges       int64        `json:"linkEdges"`
	SSDDBBytes      int64        `json:"ssdDbBytes"`
	Cache           CacheStats   `json:"cache"`
	HDD             HDDStats     `json:"hdd"`
	TopQueries      []HotTopic   `json:"topQueries"`
	TopDomains      []DomainStat `json:"topDomains"`
}

func (s *Store) Stats() EngineStats {
	var st EngineStats
	_ = s.db.QueryRow(`SELECT COUNT(*), COALESCE(SUM(CASE WHEN is_hot=1 THEN 1 ELSE 0 END), 0) FROM docs`).Scan(&st.IndexedDocs, &st.HotSSDDocs)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM hot_postings`).Scan(&st.HotSSDPostings)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM hot_terms`).Scan(&st.HotTerms)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM frontier WHERE status='pending'`).Scan(&st.FrontierPending)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM frontier WHERE status='done'`).Scan(&st.FrontierDone)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM frontier WHERE status='error'`).Scan(&st.FrontierErrors)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM domains WHERE doc_count > 0`).Scan(&st.UniqueDomains)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM links`).Scan(&st.LinkEdges)

	if info, err := os.Stat(filepath.Join(s.ssdDir, "hot.db")); err == nil {
		st.SSDDBBytes += info.Size()
	}
	if info, err := os.Stat(filepath.Join(s.ssdDir, "hot.db-wal")); err == nil {
		st.SSDDBBytes += info.Size()
	}

	if rows, err := s.db.Query(`SELECT query_norm, hits FROM query_stats ORDER BY hits DESC LIMIT 12`); err == nil {
		for rows.Next() {
			var ht HotTopic
			if rows.Scan(&ht.Query, &ht.Hits) == nil {
				st.TopQueries = append(st.TopQueries, ht)
			}
		}
		rows.Close()
	}

	if rows, err := s.db.Query(`SELECT host, doc_count, blocked FROM domains WHERE doc_count > 0 OR blocked = 1 ORDER BY doc_count DESC LIMIT 15`); err == nil {
		for rows.Next() {
			var ds DomainStat
			var blk int
			if rows.Scan(&ds.Host, &ds.DocCount, &blk) == nil {
				ds.Blocked = blk != 0
				st.TopDomains = append(st.TopDomains, ds)
			}
		}
		rows.Close()
	}

	st.Cache = s.Cache.Stats()
	st.HDD = s.HDD.Stats()
	st.SSDEvictedPostings = s.ssdEvictedPostings.Load()
	st.FrontierPruned = s.frontierPruned.Load()
	return st
}

func (s *Store) Close() {
	s.HDD.Close()
	_ = s.db.Close()
}
