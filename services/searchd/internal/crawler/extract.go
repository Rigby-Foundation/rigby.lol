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

// ParseRobotsRules checks robots.txt per RFC 9309:
// - Specific RigbyBot section overrides generic "*" section
// - Supports "*" wildcard and "$" end-of-path anchor in Allow/Disallow rules
// - Longest matching rule wins (Allow beats Disallow on equal length)
func ParseRobotsRules(robotsTxt, targetPath string) (allowed bool, crawlDelayMs int) {
	crawlDelayMs = 1500
	if strings.TrimSpace(robotsTxt) == "" {
		return true, crawlDelayMs
	}
	if targetPath == "" {
		targetPath = "/"
	}

	type ruleSet struct {
		allows    []string
		disallows []string
		delayMs   int
		present   bool
	}
	var generic, specific ruleSet
	currentMode := 0 // 0=none, 1=generic (*), 2=specific (RigbyBot)
	seenDirective := false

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
			if seenDirective {
				currentMode = 0
				seenDirective = false
			}
			ua := strings.ToLower(val)
			if strings.Contains(ua, "rigbybot") {
				currentMode = 2
				specific.present = true
			} else if ua == "*" && currentMode != 2 {
				currentMode = 1
				generic.present = true
			}
		case "disallow":
			seenDirective = true
			if val == "" {
				continue
			}
			if currentMode == 2 {
				specific.disallows = append(specific.disallows, val)
			} else if currentMode == 1 {
				generic.disallows = append(generic.disallows, val)
			}
		case "allow":
			seenDirective = true
			if val == "" {
				continue
			}
			if currentMode == 2 {
				specific.allows = append(specific.allows, val)
			} else if currentMode == 1 {
				generic.allows = append(generic.allows, val)
			}
		case "crawl-delay":
			seenDirective = true
			if sec, err := strconv.ParseFloat(val, 64); err == nil && sec > 0 {
				ms := int(sec * 1000)
				if currentMode == 2 && ms > specific.delayMs {
					specific.delayMs = ms
				} else if currentMode == 1 && ms > generic.delayMs {
					generic.delayMs = ms
				}
			}
		}
	}

	active := generic
	if specific.present {
		active = specific
	}
	if active.delayMs > crawlDelayMs {
		crawlDelayMs = active.delayMs
	}

	longestAllow := -1
	for _, a := range active.allows {
		if matchRobotsPattern(targetPath, a) && len(a) > longestAllow {
			longestAllow = len(a)
		}
	}
	longestDisallow := -1
	for _, d := range active.disallows {
		if matchRobotsPattern(targetPath, d) && len(d) > longestDisallow {
			longestDisallow = len(d)
		}
	}
	if longestDisallow > longestAllow {
		return false, crawlDelayMs
	}
	return true, crawlDelayMs
}

// matchRobotsPattern matches robots.txt paths supporting '*' wildcards and trailing '$'.
func matchRobotsPattern(targetPath, pattern string) bool {
	if pattern == "" {
		return false
	}
	anchoredEnd := strings.HasSuffix(pattern, "$")
	if anchoredEnd {
		pattern = pattern[:len(pattern)-1]
	}
	if !strings.Contains(pattern, "*") {
		if anchoredEnd {
			return targetPath == pattern
		}
		return strings.HasPrefix(targetPath, pattern)
	}
	parts := strings.Split(pattern, "*")
	pos := 0
	for i, part := range parts {
		if part == "" {
			continue
		}
		idx := strings.Index(targetPath[pos:], part)
		if idx < 0 {
			return false
		}
		if i == 0 && idx != 0 {
			return false
		}
		pos += idx + len(part)
	}
	if anchoredEnd {
		last := parts[len(parts)-1]
		if last != "" && !strings.HasSuffix(targetPath, last) {
			return false
		}
	}
	return true
}

// ParseRobotsSitemaps extracts up to 4 unique Sitemap: URLs declared in robots.txt.
func ParseRobotsSitemaps(robotsTxt string) []string {
	if strings.TrimSpace(robotsTxt) == "" {
		return nil
	}
	seen := make(map[string]struct{})
	var out []string
	for _, line := range strings.Split(robotsTxt, "\n") {
		if idx := strings.IndexByte(line, '#'); idx != -1 {
			line = line[:idx]
		}
		line = strings.TrimSpace(line)
		parts := strings.SplitN(line, ":", 2)
		if len(parts) != 2 {
			continue
		}
		if strings.ToLower(strings.TrimSpace(parts[0])) == "sitemap" {
			raw := strings.TrimSpace(parts[1])
			if norm, _, ok := NormalizeSitemapURL(nil, raw); ok {
				if _, dup := seen[norm]; !dup {
					seen[norm] = struct{}{}
					out = append(out, norm)
					if len(out) >= 4 {
						break
					}
				}
			}
		}
	}
	return out
}

type ExtractedLink struct {
	URL      string
	Anchor   string
	NoFollow bool
}

type ExtractedPage struct {
	Title        string
	MetaDesc     string
	SiteName     string
	Favicon      string
	Lang         string
	Canonical    string
	Headings     string
	Body         string
	Links        []ExtractedLink
	HrefLangURLs []string
	Robots       RobotsDirectives
	Rich         RichSnippet
	ContentHash  string
}

var genericAnchorNoise = map[string]struct{}{
	"click here": {}, "here": {}, "read more": {}, "more": {}, "link": {}, "this": {},
	"learn more": {}, "view": {}, "details": {}, "next": {}, "previous": {}, "prev": {},
	"back": {}, "home": {}, "menu": {}, "skip": {}, "skip to content": {}, "continue": {},
	"sign in": {}, "log in": {}, "login": {}, "register": {}, "sign up": {},
}

func cleanAnchorText(raw string) string {
	s := strings.Join(strings.Fields(strings.TrimSpace(raw)), " ")
	if len(s) < 2 || len(s) > 80 {
		return ""
	}
	ls := strings.ToLower(s)
	if strings.HasPrefix(ls, "http://") || strings.HasPrefix(ls, "https://") {
		return ""
	}
	if _, noisy := genericAnchorNoise[ls]; noisy {
		return ""
	}
	return s
}

func resolveAssetURL(base *url.URL, raw string) string {
	raw = strings.TrimSpace(raw)
	if raw == "" || strings.HasPrefix(raw, "data:") || strings.HasPrefix(raw, "javascript:") {
		return ""
	}
	u, err := url.Parse(raw)
	if err != nil {
		return ""
	}
	if base != nil {
		u = base.ResolveReference(u)
	}
	if u.Scheme != "http" && u.Scheme != "https" || u.Hostname() == "" || len(u.String()) > 320 {
		return ""
	}
	return u.String()
}

// ExtractHTML parses full technical SEO signals: title, meta/OG/Twitter descriptions,
// canonical URL, robots directives, JSON-LD Schema.org structured data, favicons,
// language & hreflang alternates, headings, readable body text, and link rel/anchor text.
func ExtractHTML(r io.Reader, pageURL *url.URL) (*ExtractedPage, error) {
	doc, err := html.Parse(r)
	if err != nil {
		return nil, err
	}

	out := &ExtractedPage{}
	var titleBuf strings.Builder
	var headBuf strings.Builder
	var bodyBuf strings.Builder

	var metaDesc, ogDesc, twDesc string
	var ogTitle, twTitle string
	var ogSiteName, appName, metaAuthor, ogImage, twImage string
	var pubTime, modTime string
	var genericRobots, rigbyRobots RobotsDirectives
	hasRigbyRobots := false
	var jsonLD ParsedJSONLD
	var faviconIcon, faviconApple string

	seenLinks := make(map[string]int) // URL -> index in out.Links
	seenHrefLang := make(map[string]struct{})

	var collectText func(n *html.Node, b *strings.Builder, limit int)
	collectText = func(n *html.Node, b *strings.Builder, limit int) {
		if b.Len() >= limit {
			return
		}
		if n.Type == html.TextNode {
			t := strings.TrimSpace(n.Data)
			if t != "" {
				if b.Len() > 0 {
					b.WriteByte(' ')
				}
				b.WriteString(t)
			}
			return
		}
		for c := n.FirstChild; c != nil; c = c.NextSibling {
			collectText(c, b, limit)
		}
	}

	var walk func(n *html.Node, skipDepth int, inTitle, inHeading bool)
	walk = func(n *html.Node, skipDepth int, inTitle, inHeading bool) {
		if n.Type == html.ElementNode {
			tag := strings.ToLower(n.Data)

			// Parse <script type="application/ld+json"> before skipping scripts!
			if tag == "script" {
				isJSONLD := false
				for _, a := range n.Attr {
					if strings.ToLower(a.Key) == "type" && strings.Contains(strings.ToLower(a.Val), "ld+json") {
						isJSONLD = true
						break
					}
				}
				if isJSONLD {
					var sb strings.Builder
					for c := n.FirstChild; c != nil; c = c.NextSibling {
						if c.Type == html.TextNode {
							sb.WriteString(c.Data)
						}
					}
					ExtractJSONLD(sb.String(), &jsonLD)
				}
				return
			}

			if tag == "style" || tag == "noscript" || tag == "svg" ||
				tag == "iframe" || tag == "template" || tag == "canvas" {
				return
			}

			if tag == "html" && out.Lang == "" {
				for _, a := range n.Attr {
					k := strings.ToLower(a.Key)
					if k == "lang" || k == "xml:lang" {
						if code := NormalizeLangCode(a.Val); code != "" {
							out.Lang = code
							break
						}
					}
				}
			}

			if tag == "meta" {
				var name, httpEquiv, content string
				for _, a := range n.Attr {
					k := strings.ToLower(a.Key)
					switch k {
					case "name", "property":
						name = strings.ToLower(strings.TrimSpace(a.Val))
					case "http-equiv":
						httpEquiv = strings.ToLower(strings.TrimSpace(a.Val))
					case "content":
						content = strings.TrimSpace(a.Val)
					}
				}
				if content != "" {
					switch name {
					case "description":
						if metaDesc == "" {
							metaDesc = content
						}
					case "og:description":
						if ogDesc == "" {
							ogDesc = content
						}
					case "twitter:description":
						if twDesc == "" {
							twDesc = content
						}
					case "og:title":
						if ogTitle == "" {
							ogTitle = content
						}
					case "twitter:title":
						if twTitle == "" {
							twTitle = content
						}
					case "og:site_name":
						if ogSiteName == "" {
							ogSiteName = content
						}
					case "application-name":
						if appName == "" {
							appName = content
						}
					case "author":
						if metaAuthor == "" {
							metaAuthor = content
						}
					case "og:image", "og:image:secure_url":
						if ogImage == "" {
							ogImage = resolveAssetURL(pageURL, content)
						}
					case "twitter:image":
						if twImage == "" {
							twImage = resolveAssetURL(pageURL, content)
						}
					case "article:published_time", "pubdate", "publish-date", "date":
						if pubTime == "" {
							pubTime = cleanDateISO(content)
						}
					case "article:modified_time", "og:updated_time":
						if modTime == "" {
							modTime = cleanDateISO(content)
						}
					case "robots":
						d := ParseRobotsDirectives(content)
						genericRobots.NoIndex = genericRobots.NoIndex || d.NoIndex
						genericRobots.NoFollow = genericRobots.NoFollow || d.NoFollow
						genericRobots.NoSnippet = genericRobots.NoSnippet || d.NoSnippet
					case "rigbybot":
						hasRigbyRobots = true
						d := ParseRobotsDirectives(content)
						rigbyRobots.NoIndex = rigbyRobots.NoIndex || d.NoIndex
						rigbyRobots.NoFollow = rigbyRobots.NoFollow || d.NoFollow
						rigbyRobots.NoSnippet = rigbyRobots.NoSnippet || d.NoSnippet
					}
					if httpEquiv == "content-language" && out.Lang == "" {
						out.Lang = NormalizeLangCode(content)
					}
				}
			}

			if tag == "link" {
				var rel, href, hreflang string
				for _, a := range n.Attr {
					k := strings.ToLower(a.Key)
					switch k {
					case "rel":
						rel = strings.ToLower(strings.TrimSpace(a.Val))
					case "href":
						href = strings.TrimSpace(a.Val)
					case "hreflang":
						hreflang = strings.ToLower(strings.TrimSpace(a.Val))
					}
				}
				if href != "" {
					relTokens := strings.Fields(rel)
					hasRel := func(target string) bool {
						for _, rt := range relTokens {
							if rt == target {
								return true
							}
						}
						return false
					}
					if hasRel("canonical") && out.Canonical == "" {
						if norm, _, ok := NormalizeURL(pageURL, href); ok {
							out.Canonical = norm
						}
					} else if hasRel("icon") && faviconIcon == "" {
						faviconIcon = resolveAssetURL(pageURL, href)
					} else if hasRel("apple-touch-icon") && faviconApple == "" {
						faviconApple = resolveAssetURL(pageURL, href)
					} else if hasRel("alternate") && hreflang != "" {
						hl := NormalizeLangCode(hreflang)
						if hreflang == "x-default" || hl == "en" || hl == "uk" || hl == "ru" {
							if norm, _, ok := NormalizeURL(pageURL, href); ok {
								if _, dup := seenHrefLang[norm]; !dup && len(out.HrefLangURLs) < 8 {
									seenHrefLang[norm] = struct{}{}
									out.HrefLangURLs = append(out.HrefLangURLs, norm)
								}
							}
						}
					}
				}
			}

			if tag == "a" {
				var href, rel string
				for _, a := range n.Attr {
					k := strings.ToLower(a.Key)
					if k == "href" {
						href = a.Val
					} else if k == "rel" {
						rel = strings.ToLower(a.Val)
					}
				}
				if href != "" {
					if norm, _, ok := NormalizeURL(pageURL, href); ok {
						noFollow := false
						for _, rt := range strings.Fields(rel) {
							if rt == "nofollow" || rt == "ugc" || rt == "sponsored" {
								noFollow = true
								break
							}
						}
						var ab strings.Builder
						collectText(n, &ab, 100)
						anchor := cleanAnchorText(ab.String())

						if existingIdx, dup := seenLinks[norm]; dup {
							// Upgrade existing link if this occurrence is followable or has better anchor text
							if out.Links[existingIdx].NoFollow && !noFollow {
								out.Links[existingIdx].NoFollow = false
							}
							if out.Links[existingIdx].Anchor == "" && anchor != "" {
								out.Links[existingIdx].Anchor = anchor
							}
						} else if len(out.Links) < 120 {
							seenLinks[norm] = len(out.Links)
							out.Links = append(out.Links, ExtractedLink{
								URL:      norm,
								Anchor:   anchor,
								NoFollow: noFollow,
							})
						}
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

	// Merge Robots directives (RigbyBot-specific takes precedence over generic)
	if hasRigbyRobots {
		out.Robots = rigbyRobots
	} else {
		out.Robots = genericRobots
	}

	// Title priority: <title> > og:title > twitter:title
	out.Title = strings.Join(strings.Fields(titleBuf.String()), " ")
	if out.Title == "" {
		out.Title = strings.Join(strings.Fields(ogTitle), " ")
	}
	if out.Title == "" {
		out.Title = strings.Join(strings.Fields(twTitle), " ")
	}
	if len(out.Title) > 180 {
		out.Title = out.Title[:180]
	}

	// Description priority: <meta name="description"> > og:description > twitter:description > JSON-LD description
	for _, cand := range []string{metaDesc, ogDesc, twDesc, jsonLD.Description} {
		if clean := strings.Join(strings.Fields(cand), " "); clean != "" {
			out.MetaDesc = clean
			break
		}
	}
	if len(out.MetaDesc) > 400 {
		out.MetaDesc = out.MetaDesc[:400]
	}

	// Site name priority: og:site_name > JSON-LD WebSite/Organization/Publisher name > application-name
	for _, cand := range []string{ogSiteName, jsonLD.SiteName, appName} {
		if clean := cleanShortText(cand, 64); clean != "" {
			out.SiteName = clean
			break
		}
	}

	// Favicon priority: <link rel="icon"> > <link rel="apple-touch-icon">
	if faviconIcon != "" {
		out.Favicon = faviconIcon
	} else if faviconApple != "" {
		out.Favicon = faviconApple
	}

	// Merge JSON-LD + OpenGraph rich metadata
	out.Rich = jsonLD.Rich
	if out.Rich.Author == "" && metaAuthor != "" {
		out.Rich.Author = cleanShortText(metaAuthor, 64)
	}
	if out.Rich.PublishedAt == "" && pubTime != "" {
		out.Rich.PublishedAt = pubTime
	}
	if out.Rich.ModifiedAt == "" && modTime != "" {
		out.Rich.ModifiedAt = modTime
	}
	if out.Rich.OGImage == "" {
		if ogImage != "" {
			out.Rich.OGImage = ogImage
		} else if twImage != "" {
			out.Rich.OGImage = twImage
		}
	}

	out.Headings = strings.Join(strings.Fields(headBuf.String()), " ")
	out.Body = strings.Join(strings.Fields(bodyBuf.String()), " ")

	sum := sha256.Sum256([]byte(out.Title + "\n" + out.Body))
	out.ContentHash = hex.EncodeToString(sum[:16])
	return out, nil
}
