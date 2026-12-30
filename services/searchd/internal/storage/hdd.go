package storage

import (
	"bytes"
	"compress/gzip"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"hash/fnv"
	"io"
	"os"
	"path/filepath"
	"sync"
	"sync/atomic"
)

const (
	numColdShards  = 256
	maxPackBytes   = 256 * 1024 * 1024 // rotate cold doc pack at 256 MB
)

// ColdDocument is the full archived document stored sequentially on the HDD.
type ColdDocument struct {
	DocID    int64    `json:"id"`
	URL      string   `json:"url"`
	Host     string   `json:"host"`
	Title    string   `json:"title"`
	MetaDesc string   `json:"metaDesc"`
	Headings string   `json:"headings"`
	Body     string   `json:"body"`
	Links    []string `json:"links,omitempty"`
}

// HDDStore manages Tier 3 cold storage on the spinning HDD (/data/hdd -> /mnt/d/rigby-search):
// 1. Append-only gzip-compressed document packs (zero random write / zero SQLite lock on 9P)
// 2. 256 hash-sharded append-only binary inverted index files for the full cold corpus
type HDDStore struct {
	rootDir  string
	docsDir  string
	indexDir string

	docMu         sync.Mutex
	activePackID  int
	activePackFd  *os.File
	activePackOff int64

	shardMu [numColdShards]sync.Mutex

	DocsWrites  atomic.Int64
	DocsReads   atomic.Int64
	IndexWrites atomic.Int64
	IndexReads  atomic.Int64
}

func NewHDDStore(rootDir string) (*HDDStore, error) {
	docsDir := filepath.Join(rootDir, "docs")
	indexDir := filepath.Join(rootDir, "index")
	if err := os.MkdirAll(docsDir, 0o755); err != nil {
		return nil, err
	}
	if err := os.MkdirAll(indexDir, 0o755); err != nil {
		return nil, err
	}

	h := &HDDStore{
		rootDir:  rootDir,
		docsDir:  docsDir,
		indexDir: indexDir,
	}
	if err := h.openLatestPack(); err != nil {
		return nil, err
	}
	return h, nil
}

func (h *HDDStore) packPath(packID int) string {
	return filepath.Join(h.docsDir, fmt.Sprintf("pack-%04d.rgz", packID))
}

func (h *HDDStore) openLatestPack() error {
	h.docMu.Lock()
	defer h.docMu.Unlock()

	latestID := 1
	if entries, err := os.ReadDir(h.docsDir); err == nil {
		for _, e := range entries {
			var id int
			if _, err := fmt.Sscanf(e.Name(), "pack-%04d.rgz", &id); err == nil && id > latestID {
				latestID = id
			}
		}
	}

	path := h.packPath(latestID)
	f, err := os.OpenFile(path, os.O_CREATE|os.O_RDWR|os.O_APPEND, 0o644)
	if err != nil {
		return err
	}
	info, err := f.Stat()
	if err != nil {
		_ = f.Close()
		return err
	}
	h.activePackID = latestID
	h.activePackFd = f
	h.activePackOff = info.Size()
	return nil
}

// AppendDocument compresses and appends a ColdDocument sequentially to the HDD pack.
func (h *HDDStore) AppendDocument(doc *ColdDocument) (packID int, offset int64, length int, err error) {
	raw, err := json.Marshal(doc)
	if err != nil {
		return 0, 0, 0, err
	}
	var buf bytes.Buffer
	gw, err := gzip.NewWriterLevel(&buf, gzip.BestSpeed)
	if err != nil {
		return 0, 0, 0, err
	}
	if _, err := gw.Write(raw); err != nil {
		_ = gw.Close()
		return 0, 0, 0, err
	}
	if err := gw.Close(); err != nil {
		return 0, 0, 0, err
	}
	gz := buf.Bytes()

	h.docMu.Lock()
	defer h.docMu.Unlock()

	if h.activePackOff+int64(len(gz)) > maxPackBytes {
		_ = h.activePackFd.Close()
		h.activePackID++
		f, err := os.OpenFile(h.packPath(h.activePackID), os.O_CREATE|os.O_RDWR|os.O_APPEND, 0o644)
		if err != nil {
			return 0, 0, 0, err
		}
		h.activePackFd = f
		h.activePackOff = 0
	}

	offset = h.activePackOff
	n, err := h.activePackFd.Write(gz)
	if err != nil {
		return 0, 0, 0, err
	}
	h.activePackOff += int64(n)
	h.DocsWrites.Add(1)
	return h.activePackID, offset, n, nil
}

// ReadDocument performs a single pread seek on the HDD pack to fetch full document text.
func (h *HDDStore) ReadDocument(packID int, offset int64, length int) (*ColdDocument, error) {
	if packID <= 0 || length <= 0 || length > 16*1024*1024 {
		return nil, fmt.Errorf("invalid cold doc pointer")
	}
	f, err := os.Open(h.packPath(packID))
	if err != nil {
		return nil, err
	}
	defer f.Close()

	gz := make([]byte, length)
	if _, err := f.ReadAt(gz, offset); err != nil {
		return nil, err
	}
	gr, err := gzip.NewReader(bytes.NewReader(gz))
	if err != nil {
		return nil, err
	}
	defer gr.Close()

	raw, err := io.ReadAll(gr)
	if err != nil {
		return nil, err
	}
	var doc ColdDocument
	if err := json.Unmarshal(raw, &doc); err != nil {
		return nil, err
	}
	h.DocsReads.Add(1)
	return &doc, nil
}

func termShard(term string) int {
	hasher := fnv.New32a()
	_, _ = hasher.Write([]byte(term))
	return int(hasher.Sum32() % numColdShards)
}

func (h *HDDStore) shardPath(shard int) string {
	return filepath.Join(h.indexDir, fmt.Sprintf("shard-%02x.bin", shard))
}

// AppendPostings appends term postings to their respective HDD cold index shards in batched writes.
func (h *HDDStore) AppendPostings(docID int64, docLen uint32, termCounts map[string][4]uint16) error {
	// Group records by shard so each shard file is opened/appended at most once per doc
	byShard := make(map[int][]byte)

	for term, fields := range termCounts {
		tb := []byte(term)
		if len(tb) == 0 || len(tb) > 255 {
			continue
		}
		shard := termShard(term)
		// Record format: [termLen:u16][term][docID:u64][titleTF:u16][urlTF:u16][hTF:u16][bodyTF:u16][docLen:u32]
		recLen := 2 + len(tb) + 8 + 2 + 2 + 2 + 2 + 4
		rec := make([]byte, recLen)
		binary.LittleEndian.PutUint16(rec[0:2], uint16(len(tb)))
		copy(rec[2:2+len(tb)], tb)
		off := 2 + len(tb)
		binary.LittleEndian.PutUint64(rec[off:off+8], uint64(docID))
		binary.LittleEndian.PutUint16(rec[off+8:off+10], fields[0])
		binary.LittleEndian.PutUint16(rec[off+10:off+12], fields[1])
		binary.LittleEndian.PutUint16(rec[off+12:off+14], fields[2])
		binary.LittleEndian.PutUint16(rec[off+14:off+16], fields[3])
		binary.LittleEndian.PutUint32(rec[off+16:off+20], docLen)
		byShard[shard] = append(byShard[shard], rec...)
	}

	for shard, payload := range byShard {
		h.shardMu[shard].Lock()
		f, err := os.OpenFile(h.shardPath(shard), os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o644)
		if err == nil {
			_, err = f.Write(payload)
			_ = f.Close()
		}
		h.shardMu[shard].Unlock()
		if err != nil {
			return err
		}
		h.IndexWrites.Add(1)
	}
	return nil
}

// ReadColdPostings scans only the single 1/256th HDD shard for the requested term.
func (h *HDDStore) ReadColdPostings(term string) ([]Posting, error) {
	shard := termShard(term)
	h.shardMu[shard].Lock()
	data, err := os.ReadFile(h.shardPath(shard))
	h.shardMu[shard].Unlock()
	if err != nil {
		if os.IsNotExist(err) {
			return nil, nil
		}
		return nil, err
	}
	h.IndexReads.Add(1)

	target := []byte(term)
	dedup := make(map[int64]Posting)
	pos := 0
	for pos+2 <= len(data) {
		tLen := int(binary.LittleEndian.Uint16(data[pos : pos+2]))
		recEnd := pos + 2 + tLen + 20
		if recEnd > len(data) {
			break
		}
		if tLen == len(target) && bytes.Equal(data[pos+2:pos+2+tLen], target) {
			off := pos + 2 + tLen
			docID := int64(binary.LittleEndian.Uint64(data[off : off+8]))
			dedup[docID] = Posting{
				DocID:     docID,
				TitleTF:   binary.LittleEndian.Uint16(data[off+8 : off+10]),
				URLTF:     binary.LittleEndian.Uint16(data[off+10 : off+12]),
				HeadingTF: binary.LittleEndian.Uint16(data[off+12 : off+14]),
				BodyTF:    binary.LittleEndian.Uint16(data[off+14 : off+16]),
				DocLen:    binary.LittleEndian.Uint32(data[off+16 : off+20]),
			}
		}
		pos = recEnd
	}

	out := make([]Posting, 0, len(dedup))
	for _, p := range dedup {
		out = append(out, p)
	}
	return out, nil
}

type HDDStats struct {
	DocsBytes   int64 `json:"docsBytes"`
	PackFiles   int   `json:"packFiles"`
	IndexBytes  int64 `json:"indexBytes"`
	ShardFiles  int   `json:"shardFiles"`
	DocsWrites  int64 `json:"docsWrites"`
	DocsReads   int64 `json:"docsReads"`
	IndexWrites int64 `json:"indexWrites"`
	IndexReads  int64 `json:"indexReads"`
}

func (h *HDDStore) Stats() HDDStats {
	var st HDDStats
	if entries, err := os.ReadDir(h.docsDir); err == nil {
		for _, e := range entries {
			if !e.IsDir() {
				if info, err := e.Info(); err == nil {
					st.PackFiles++
					st.DocsBytes += info.Size()
				}
			}
		}
	}
	if entries, err := os.ReadDir(h.indexDir); err == nil {
		for _, e := range entries {
			if !e.IsDir() {
				if info, err := e.Info(); err == nil {
					st.ShardFiles++
					st.IndexBytes += info.Size()
				}
			}
		}
	}
	st.DocsWrites = h.DocsWrites.Load()
	st.DocsReads = h.DocsReads.Load()
	st.IndexWrites = h.IndexWrites.Load()
	st.IndexReads = h.IndexReads.Load()
	return st
}

func (h *HDDStore) Close() {
	h.docMu.Lock()
	if h.activePackFd != nil {
		_ = h.activePackFd.Close()
		h.activePackFd = nil
	}
	h.docMu.Unlock()
}
