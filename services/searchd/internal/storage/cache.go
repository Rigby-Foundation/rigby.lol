package storage

import (
	"bytes"
	"compress/gzip"
	"container/list"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"sort"
	"sync"
	"sync/atomic"
	"time"
)

// Posting represents a single term's weighted occurrence in a document.
type Posting struct {
	DocID     int64  `json:"d"`
	TitleTF   uint16 `json:"t"`
	URLTF     uint16 `json:"u"`
	HeadingTF uint16 `json:"h"`
	BodyTF    uint16 `json:"b"`
	DocLen    uint32 `json:"l"`
}

// SearchHit is one ranked search result returned to the frontend.
type SearchHit struct {
	DocID       int64           `json:"id"`
	URL         string          `json:"url"`
	Host        string          `json:"host"`
	Title       string          `json:"title"`
	Snippet     string          `json:"snippet"`
	SiteName    string          `json:"siteName,omitempty"`
	Favicon     string          `json:"favicon,omitempty"`
	Lang        string          `json:"lang,omitempty"`
	PublishedAt string          `json:"publishedAt,omitempty"`
	NoSnippet   bool            `json:"noSnippet,omitempty"`
	SchemaType  string          `json:"schemaType,omitempty"`
	Rich        json.RawMessage `json:"rich,omitempty"`
	Score       float64         `json:"score"`
	PageRank    float64         `json:"pagerank"`
	WordCount   int             `json:"wordCount"`
	CrawledAt   int64           `json:"crawledAt"`
	StorageTier string          `json:"storageTier"` // "SSD-HOT" or "HDD-COLD"
}

// SearchResponse is the JSON response for /api/search (and what gets cached in RAM / SSD).
type SearchResponse struct {
	Query       string      `json:"query"`
	Normalized  string      `json:"normalized"`
	Page        int         `json:"page"`
	PerPage     int         `json:"perPage"`
	TotalHits   int         `json:"totalHits"`
	ElapsedMs   float64     `json:"elapsedMs"`
	CacheTier   string      `json:"cacheTier"` // "L1-RAM", "L2-SSD-CACHE", "L2-SSD-INDEX", "L3-HDD-INDEX"
	Results     []SearchHit `json:"results"`
	Highlight   []string    `json:"highlight"`
	GeneratedAt int64       `json:"generatedAt"`
}

type ramEntry struct {
	key       string
	value     []byte // gzip-compressed JSON
	sizeBytes int64
	expiresAt time.Time
}

// TieredCache implements L1 RAM LRU cache with automatic spillover to L2 SSD warm cache.
type TieredCache struct {
	mu           sync.Mutex
	maxRAMBytes  int64
	usedRAMBytes int64
	maxSSDBytes  int64
	ttl          time.Duration
	ssdDir       string

	lru      *list.List
	entries  map[string]*list.Element

	// L1 RAM hot postings cache (term -> []Posting)
	postMu       sync.RWMutex
	hotPostings  map[string][]Posting
	hotOrder     []string
	maxHotTerms  int

	// Metrics
	RAMHits     atomic.Int64
	SSDHits     atomic.Int64
	Misses      atomic.Int64
	SpillsToSSD atomic.Int64
	Promotions  atomic.Int64
}

func NewTieredCache(ssdCacheDir string, maxRAMMB, maxSSDMB int, ttl time.Duration) (*TieredCache, error) {
	if err := os.MkdirAll(ssdCacheDir, 0o755); err != nil {
		return nil, err
	}
	if maxRAMMB <= 0 {
		maxRAMMB = 128
	}
	if maxSSDMB <= 0 {
		maxSSDMB = 1024
	}
	if ttl <= 0 {
		ttl = 10 * time.Minute
	}
	return &TieredCache{
		maxRAMBytes: int64(maxRAMMB) * 1024 * 1024,
		maxSSDBytes: int64(maxSSDMB) * 1024 * 1024,
		ttl:         ttl,
		ssdDir:      ssdCacheDir,
		lru:         list.New(),
		entries:     make(map[string]*list.Element),
		hotPostings: make(map[string][]Posting),
		maxHotTerms: 8000,
	}, nil
}

func cacheHashKey(key string) string {
	sum := sha256.Sum256([]byte(key))
	return hex.EncodeToString(sum[:16])
}

func gzipEncode(raw []byte) ([]byte, error) {
	var buf bytes.Buffer
	gw, err := gzip.NewWriterLevel(&buf, gzip.BestSpeed)
	if err != nil {
		return nil, err
	}
	if _, err := gw.Write(raw); err != nil {
		_ = gw.Close()
		return nil, err
	}
	if err := gw.Close(); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

func gzipDecode(gz []byte) ([]byte, error) {
	gr, err := gzip.NewReader(bytes.NewReader(gz))
	if err != nil {
		return nil, err
	}
	defer gr.Close()
	return io.ReadAll(gr)
}

// Get checks L1 RAM first, then L2 SSD warm cache (promoting SSD hits back into L1 RAM).
func (c *TieredCache) Get(key string) (*SearchResponse, string, bool) {
	now := time.Now()
	c.mu.Lock()
	if elem, ok := c.entries[key]; ok {
		ent := elem.Value.(*ramEntry)
		if now.Before(ent.expiresAt) {
			c.lru.MoveToFront(elem)
			gz := ent.value
			c.mu.Unlock()
			raw, err := gzipDecode(gz)
			if err == nil {
				var resp SearchResponse
				if json.Unmarshal(raw, &resp) == nil {
					c.RAMHits.Add(1)
					return &resp, "L1-RAM", true
				}
			}
		} else {
			c.removeLocked(elem)
		}
	}
	c.mu.Unlock()

	// Check L2 SSD warm cache
	ssdPath := filepath.Join(c.ssdDir, cacheHashKey(key)+".json.gz")
	info, err := os.Stat(ssdPath)
	if err == nil {
		// Older SSD warm cache lives longer than RAM (6x TTL)
		if now.Sub(info.ModTime()) <= c.ttl*6 {
			gz, err := os.ReadFile(ssdPath)
			if err == nil {
				raw, err := gzipDecode(gz)
				if err == nil {
					var resp SearchResponse
					if json.Unmarshal(raw, &resp) == nil {
						c.SSDHits.Add(1)
						c.Promotions.Add(1)
						_ = os.Chtimes(ssdPath, now, now)
						// Promote back into L1 RAM
						c.putCompressed(key, gz)
						return &resp, "L2-SSD-CACHE", true
					}
				}
			}
		} else {
			_ = os.Remove(ssdPath)
		}
	}

	c.Misses.Add(1)
	return nil, "", false
}

// Set stores a SearchResponse in L1 RAM; older evicted entries automatically spill to L2 SSD.
func (c *TieredCache) Set(key string, resp *SearchResponse) {
	raw, err := json.Marshal(resp)
	if err != nil {
		return
	}
	gz, err := gzipEncode(raw)
	if err != nil {
		return
	}
	c.putCompressed(key, gz)
}

func (c *TieredCache) putCompressed(key string, gz []byte) {
	c.mu.Lock()
	var evicted []*ramEntry

	if elem, ok := c.entries[key]; ok {
		ent := elem.Value.(*ramEntry)
		c.usedRAMBytes -= ent.sizeBytes
		ent.value = gz
		ent.sizeBytes = int64(len(gz)) + 128
		ent.expiresAt = time.Now().Add(c.ttl)
		c.usedRAMBytes += ent.sizeBytes
		c.lru.MoveToFront(elem)
	} else {
		ent := &ramEntry{
			key:       key,
			value:     gz,
			sizeBytes: int64(len(gz)) + 128,
			expiresAt: time.Now().Add(c.ttl),
		}
		elem := c.lru.PushFront(ent)
		c.entries[key] = elem
		c.usedRAMBytes += ent.sizeBytes
	}

	// Evict oldest L1 RAM entries -> spill to L2 SSD warm cache
	for c.usedRAMBytes > c.maxRAMBytes && c.lru.Len() > 1 {
		back := c.lru.Back()
		if back == nil {
			break
		}
		ent := back.Value.(*ramEntry)
		c.removeLocked(back)
		evicted = append(evicted, ent)
	}
	c.mu.Unlock()

	// Spill evicted entries to L2 SSD outside the RAM mutex
	for _, ent := range evicted {
		ssdPath := filepath.Join(c.ssdDir, cacheHashKey(ent.key)+".json.gz")
		tmpPath := ssdPath + ".tmp"
		if os.WriteFile(tmpPath, ent.value, 0o644) == nil {
			if os.Rename(tmpPath, ssdPath) == nil {
				c.SpillsToSSD.Add(1)
			}
		}
	}
	if len(evicted) > 0 {
		go c.pruneSSDCache()
	}
}

func (c *TieredCache) removeLocked(elem *list.Element) {
	ent := elem.Value.(*ramEntry)
	delete(c.entries, ent.key)
	c.lru.Remove(elem)
	c.usedRAMBytes -= ent.sizeBytes
	if c.usedRAMBytes < 0 {
		c.usedRAMBytes = 0
	}
}

func (c *TieredCache) pruneSSDCache() {
	entries, err := os.ReadDir(c.ssdDir)
	if err != nil {
		return
	}
	type fileMeta struct {
		path    string
		size    int64
		modTime time.Time
	}
	var files []fileMeta
	var total int64
	for _, de := range entries {
		if de.IsDir() {
			continue
		}
		info, err := de.Info()
		if err != nil {
			continue
		}
		total += info.Size()
		files = append(files, fileMeta{
			path:    filepath.Join(c.ssdDir, de.Name()),
			size:    info.Size(),
			modTime: info.ModTime(),
		})
	}
	if total <= c.maxSSDBytes {
		return
	}
	sort.Slice(files, func(i, j int) bool {
		return files[i].modTime.Before(files[j].modTime)
	})
	for _, f := range files {
		if total <= c.maxSSDBytes*8/10 {
			break
		}
		if os.Remove(f.path) == nil {
			total -= f.size
		}
	}
}

// Clear wipes L1 RAM + L2 SSD query caches (e.g. after major index update or admin action).
func (c *TieredCache) Clear() {
	c.mu.Lock()
	c.lru.Init()
	c.entries = make(map[string]*list.Element)
	c.usedRAMBytes = 0
	c.mu.Unlock()

	if entries, err := os.ReadDir(c.ssdDir); err == nil {
		for _, de := range entries {
			if !de.IsDir() {
				_ = os.Remove(filepath.Join(c.ssdDir, de.Name()))
			}
		}
	}

	c.postMu.Lock()
	c.hotPostings = make(map[string][]Posting)
	c.hotOrder = nil
	c.postMu.Unlock()
}

// Hot Postings L1 RAM Cache
func (c *TieredCache) GetHotPostings(term string) ([]Posting, bool) {
	c.postMu.RLock()
	p, ok := c.hotPostings[term]
	c.postMu.RUnlock()
	return p, ok
}

func (c *TieredCache) SetHotPostings(term string, postings []Posting) {
	c.postMu.Lock()
	defer c.postMu.Unlock()
	if _, exists := c.hotPostings[term]; !exists {
		if len(c.hotOrder) >= c.maxHotTerms {
			oldest := c.hotOrder[0]
			c.hotOrder = c.hotOrder[1:]
			delete(c.hotPostings, oldest)
		}
		c.hotOrder = append(c.hotOrder, term)
	}
	c.hotPostings[term] = postings
}

func (c *TieredCache) InvalidateHotTerm(term string) {
	c.postMu.Lock()
	delete(c.hotPostings, term)
	c.postMu.Unlock()
}

type CacheStats struct {
	RAMEntries     int   `json:"ramEntries"`
	RAMBytes       int64 `json:"ramBytes"`
	RAMMaxBytes    int64 `json:"ramMaxBytes"`
	RAMHotTerms    int   `json:"ramHotTerms"`
	SSDCacheFiles  int   `json:"ssdCacheFiles"`
	SSDCacheBytes  int64 `json:"ssdCacheBytes"`
	SSDCacheMax    int64 `json:"ssdCacheMaxBytes"`
	RAMHits        int64 `json:"ramHits"`
	SSDHits        int64 `json:"ssdHits"`
	Misses         int64 `json:"misses"`
	SpillsToSSD    int64 `json:"spillsToSsd"`
	Promotions     int64 `json:"promotions"`
}

func (c *TieredCache) Stats() CacheStats {
	c.mu.Lock()
	ramEntries := len(c.entries)
	ramBytes := c.usedRAMBytes
	c.mu.Unlock()

	c.postMu.RLock()
	hotTerms := len(c.hotPostings)
	c.postMu.RUnlock()

	var ssdFiles int
	var ssdBytes int64
	if entries, err := os.ReadDir(c.ssdDir); err == nil {
		for _, de := range entries {
			if de.IsDir() {
				continue
			}
			if info, err := de.Info(); err == nil {
				ssdFiles++
				ssdBytes += info.Size()
			}
		}
	}

	return CacheStats{
		RAMEntries:    ramEntries,
		RAMBytes:      ramBytes,
		RAMMaxBytes:   c.maxRAMBytes,
		RAMHotTerms:   hotTerms,
		SSDCacheFiles: ssdFiles,
		SSDCacheBytes: ssdBytes,
		SSDCacheMax:   c.maxSSDBytes,
		RAMHits:       c.RAMHits.Load(),
		SSDHits:       c.SSDHits.Load(),
		Misses:        c.Misses.Load(),
		SpillsToSSD:   c.SpillsToSSD.Load(),
		Promotions:    c.Promotions.Load(),
	}
}
