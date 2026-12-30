package crawler

import (
	"crypto/sha256"
	"encoding/hex"
	"io"
	"net"
	"net/url"
	"path"
	"strconv"
	"strings"

	"golang.org/x/net/html"
)

var skipExtensions = map[string]struct{}{
	".jpg": {}, ".jpeg": {}, ".png": {}, ".gif": {}, ".webp": {}, ".svg": {}, ".ico": {}, ".bmp": {},
	".mp4": {}, ".webm": {}, ".mkv": {}, ".avi": {}, ".mov": {}, ".mp3": {}, ".wav": {}, ".ogg": {}, ".flac": {},
	".pdf": {}, ".zip": {}, ".tar": {}, ".gz": {}, ".tgz": {}, ".bz2": {}, ".xz": {}, ".7z": {}, ".rar": {},
	".exe": {}, ".dmg": {}, ".pkg": {}, ".deb": {}, ".rpm": {}, ".apk": {}, ".iso": {}, ".wasm": {},
	".css": {}, ".js": {}, ".mjs": {}, ".map": {}, ".woff": {}, ".woff2": {}, ".ttf": {}, ".otf": {}, ".eot": {},
	".xml": {}, ".rss": {}, ".atom": {}, ".json": {}, ".yaml": {}, ".yml": {}, ".csv": {}, ".bin": {},
}

var trackingParams = []string{
	"utm_", "fbclid", "gclid", "mc_cid", "mc_eid", "ref_src", "igshid", "si", "yclid", "_ga",
}

// IsSafePublicHost blocks loopback, private LAN, link-local, and cloud metadata IPs to prevent SSRF.
func IsSafePublicHost(host string) bool {
	h := strings.ToLower(strings.TrimSpace(host))
	if h == "" || h == "localhost" || strings.HasSuffix(h, ".local") || strings.HasSuffix(h, ".internal") {
		return false
	}
	if ip := net.ParseIP(h); ip != nil {
		return isPublicIP(ip)
	}
	ips, err := net.LookupIP(h)
	if err != nil || len(ips) == 0 {
		return false
	}
	for _, ip := range ips {
		if !isPublicIP(ip) {
			return false
		}
	}
	return true
}

func isPublicIP(ip net.IP) bool {
	if ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() ||
		ip.IsMulticast() || ip.IsUnspecified() {
		return false
	}
	// Block CGNAT 100.64.0.0/10 (Tailscale etc.)
	if ip4 := ip.To4(); ip4 != nil {
		if ip4[0] == 100 && ip4[1] >= 64 && ip4[1] <= 127 {
			return false
		}
	}
	return true
}

// NormalizeURL resolves relative links, strips fragments & tracking params, and filters non-HTML URLs.
func NormalizeURL(base *url.URL, raw string) (string, string, bool) {
	raw = strings.TrimSpace(raw)
	if raw == "" || strings.HasPrefix(raw, "#") || strings.HasPrefix(raw, "mailto:") ||
		strings.HasPrefix(raw, "javascript:") || strings.HasPrefix(raw, "tel:") || strings.HasPrefix(raw, "data:") {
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
	if host == "" || !strings.Contains(host, ".") {
		return "", "", false
	}
	if len(parsed.String()) > 320 {
		return "", "", false
	}

	ext := strings.ToLower(path.Ext(parsed.Path))
	if _, skip := skipExtensions[ext]; skip {
		return "", "", false
	}

	parsed.Fragment = ""
	parsed.User = nil
	parsed.Host = strings.ToLower(parsed.Host)
	if (parsed.Scheme == "https" && parsed.Port() == "443") || (parsed.Scheme == "http" && parsed.Port() == "80") {
		parsed.Host = host
	}

	if parsed.RawQuery != "" {
		q := parsed.Query()
		for k := range q {
			lk := strings.ToLower(k)
			for _, tp := range trackingParams {
				if lk == tp || strings.HasPrefix(lk, tp) {
					q.Del(k)
					break
				}
			}
		}
		parsed.RawQuery = q.Encode()
	}
	if parsed.Path == "" {
		parsed.Path = "/"
	}
	if parsed.Path != "/" && strings.HasSuffix(parsed.Path, "/") {
		parsed.Path = strings.TrimRight(parsed.Path, "/")
	}

	return parsed.String(), host, true
}

// ParseRobotsRules checks robots.txt for RigbyBot / * disallow paths and Crawl-delay.
func ParseRobotsRules(robotsTxt, targetPath string) (allowed bool, crawlDelayMs int) {
	crawlDelayMs = 1500
	if strings.TrimSpace(robotsTxt) == "" {
		return true, crawlDelayMs
	}
	if targetPath == "" {
		targetPath = "/"
	}

	var disallows []string
	var allows []string
	inMatchingSection := false

	for _, line := range strings.Split(robotsTxt, "\n") {
		if idx := strings.IndexByte(line, '#'); idx != -1 {
			line = line[:idx]
		}
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		parts := strings.SplitN(line, ":", 2)
		if len(parts) != 2 {
			continue
		}
		key := strings.ToLower(strings.TrimSpace(parts[0]))
		val := strings.TrimSpace(parts[1])

		switch key {
		case "user-agent":
			ua := strings.ToLower(val)
			inMatchingSection = ua == "*" || strings.Contains(ua, "rigbybot")
		case "disallow":
			if inMatchingSection && val != "" {
				disallows = append(disallows, val)
			}
		case "allow":
			if inMatchingSection && val != "" {
				allows = append(allows, val)
			}
		case "crawl-delay":
			if inMatchingSection {
				if sec, err := strconv.ParseFloat(val, 64); err == nil && sec > 0 {
					ms := int(sec * 1000)
					if ms > crawlDelayMs {
						crawlDelayMs = ms
					}
				}
			}
		}
	}

	// Longest matching rule wins
	longestAllow := -1
	for _, a := range allows {
		if strings.HasPrefix(targetPath, a) && len(a) > longestAllow {
			longestAllow = len(a)
		}
	}
	longestDisallow := -1
	for _, d := range disallows {
		if strings.HasPrefix(targetPath, d) && len(d) > longestDisallow {
			longestDisallow = len(d)
		}
	}
	if longestDisallow > longestAllow {
		return false, crawlDelayMs
	}
	return true, crawlDelayMs
}

type ExtractedPage struct {
	Title       string
	MetaDesc    string
	Canonical   string
	Headings    string
	Body        string
	Links       []string
	NoIndex     bool
	ContentHash string
}

// ExtractHTML cleanly parses title, description, headings, readable body text, and outbound links.
func ExtractHTML(r io.Reader, pageURL *url.URL) (*ExtractedPage, error) {
	doc, err := html.Parse(r)
	if err != nil {
		return nil, err
	}

	out := &ExtractedPage{}
	var titleBuf strings.Builder
	var headBuf strings.Builder
	var bodyBuf strings.Builder
	seenLinks := make(map[string]struct{})

	var walk func(n *html.Node, skipDepth int, inTitle, inHeading bool)
	walk = func(n *html.Node, skipDepth int, inTitle, inHeading bool) {
		if n.Type == html.ElementNode {
			tag := strings.ToLower(n.Data)
			if tag == "script" || tag == "style" || tag == "noscript" || tag == "svg" ||
				tag == "iframe" || tag == "template" || tag == "canvas" {
				return
			}

			if tag == "meta" {
				var name, content string
				for _, a := range n.Attr {
					k := strings.ToLower(a.Key)
					if k == "name" || k == "property" {
						name = strings.ToLower(strings.TrimSpace(a.Val))
					} else if k == "content" {
						content = strings.TrimSpace(a.Val)
					}
				}
				if (name == "description" || name == "og:description") && out.MetaDesc == "" && content != "" {
					out.MetaDesc = content
				}
				if name == "robots" && strings.Contains(strings.ToLower(content), "noindex") {
					out.NoIndex = true
				}
			}

			if tag == "link" {
				var rel, href string
				for _, a := range n.Attr {
					k := strings.ToLower(a.Key)
					if k == "rel" {
						rel = strings.ToLower(strings.TrimSpace(a.Val))
					} else if k == "href" {
						href = strings.TrimSpace(a.Val)
					}
				}
				if rel == "canonical" && href != "" && out.Canonical == "" {
					if norm, _, ok := NormalizeURL(pageURL, href); ok {
						out.Canonical = norm
					}
				}
			}

			if tag == "a" {
				for _, a := range n.Attr {
					if strings.ToLower(a.Key) == "href" {
						if norm, _, ok := NormalizeURL(pageURL, a.Val); ok {
							if _, dup := seenLinks[norm]; !dup && len(out.Links) < 120 {
								seenLinks[norm] = struct{}{}
								out.Links = append(out.Links, norm)
							}
						}
						break
					}
				}
			}

			nextSkip := skipDepth
			if tag == "nav" || tag == "footer" || tag == "aside" {
				nextSkip++
			}
			nextTitle := inTitle || tag == "title"
			nextHead := inHeading || tag == "h1" || tag == "h2" || tag == "h3"

			for c := n.FirstChild; c != nil; c = c.NextSibling {
				walk(c, nextSkip, nextTitle, nextHead)
			}
			if tag == "p" || tag == "div" || tag == "li" || tag == "br" || tag == "section" || tag == "article" || nextHead {
				bodyBuf.WriteByte(' ')
			}
			return
		}

		if n.Type == html.TextNode {
			txt := strings.TrimSpace(n.Data)
			if txt == "" {
				return
			}
			if inTitle {
				if titleBuf.Len() > 0 {
					titleBuf.WriteByte(' ')
				}
				titleBuf.WriteString(txt)
			} else if inHeading {
				if headBuf.Len() < 4000 {
					headBuf.WriteString(txt)
					headBuf.WriteByte(' ')
				}
				if bodyBuf.Len() < 120000 {
					bodyBuf.WriteString(txt)
					bodyBuf.WriteByte(' ')
				}
			} else if skipDepth == 0 {
				if bodyBuf.Len() < 120000 {
					bodyBuf.WriteString(txt)
					bodyBuf.WriteByte(' ')
				}
			}
			return
		}

		for c := n.FirstChild; c != nil; c = c.NextSibling {
			walk(c, skipDepth, inTitle, inHeading)
		}
	}

	walk(doc, 0, false, false)

	out.Title = strings.Join(strings.Fields(titleBuf.String()), " ")
	if len(out.Title) > 180 {
		out.Title = out.Title[:180]
	}
	out.MetaDesc = strings.Join(strings.Fields(out.MetaDesc), " ")
	if len(out.MetaDesc) > 400 {
		out.MetaDesc = out.MetaDesc[:400]
	}
	out.Headings = strings.Join(strings.Fields(headBuf.String()), " ")
	out.Body = strings.Join(strings.Fields(bodyBuf.String()), " ")

	sum := sha256.Sum256([]byte(out.Title + "\n" + out.Body))
	out.ContentHash = hex.EncodeToString(sum[:16])
	return out, nil
}
