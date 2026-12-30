package crawler

import (
	"encoding/json"
	"net/http"
	"sort"
	"strconv"
	"strings"
)

// RobotsDirectives captures standard robots directives from <meta name="robots">,
// <meta name="rigbybot">, and X-Robots-Tag HTTP headers.
type RobotsDirectives struct {
	NoIndex   bool
	NoFollow  bool
	NoSnippet bool
}

// ParseRobotsDirectives parses a comma/space-separated robots directive string
// such as "noindex, nofollow" or "index, nosnippet".
func ParseRobotsDirectives(content string) RobotsDirectives {
	var d RobotsDirectives
	for _, raw := range strings.FieldsFunc(strings.ToLower(content), func(r rune) bool {
		return r == ',' || r == ';' || r == ' ' || r == '\t'
	}) {
		switch strings.TrimSpace(raw) {
		case "noindex":
			d.NoIndex = true
		case "nofollow":
			d.NoFollow = true
		case "nosnippet":
			d.NoSnippet = true
		case "none":
			d.NoIndex = true
			d.NoFollow = true
		}
	}
	return d
}

// ParseXRobotsHeaders inspects all X-Robots-Tag response headers (both generic
// and RigbyBot-targeted values like "RigbyBot: noindex").
func ParseXRobotsHeaders(h http.Header) RobotsDirectives {
	var generic, specific RobotsDirectives
	hasSpecific := false
	for _, raw := range h.Values("X-Robots-Tag") {
		for _, part := range strings.Split(raw, ",") {
			p := strings.TrimSpace(part)
			if p == "" {
				continue
			}
			// Check for bot-prefixed directive like "googlebot: noindex" or "rigbybot: nosnippet"
			if idx := strings.IndexByte(p, ':'); idx > 0 {
				bot := strings.ToLower(strings.TrimSpace(p[:idx]))
				rest := strings.TrimSpace(p[idx+1:])
				if strings.Contains(bot, "rigbybot") {
					hasSpecific = true
					d := ParseRobotsDirectives(rest)
					specific.NoIndex = specific.NoIndex || d.NoIndex
					specific.NoFollow = specific.NoFollow || d.NoFollow
					specific.NoSnippet = specific.NoSnippet || d.NoSnippet
				}
				// Ignore directives meant exclusively for other bots (e.g. "googlebot: noindex")
				continue
			}
			d := ParseRobotsDirectives(p)
			generic.NoIndex = generic.NoIndex || d.NoIndex
			generic.NoFollow = generic.NoFollow || d.NoFollow
			generic.NoSnippet = generic.NoSnippet || d.NoSnippet
		}
	}
	if hasSpecific {
		return specific
	}
	return generic
}

// FAQItem represents a single Question/Answer from Schema.org FAQPage JSON-LD.
type FAQItem struct {
	Question string `json:"q"`
	Answer   string `json:"a"`
}

// RichSnippet holds structured Schema.org JSON-LD & OpenGraph metadata for rich search cards.
type RichSnippet struct {
	SchemaType  string    `json:"schemaType,omitempty"`
	Author      string    `json:"author,omitempty"`
	PublishedAt string    `json:"publishedAt,omitempty"`
	ModifiedAt  string    `json:"modifiedAt,omitempty"`
	Breadcrumbs []string  `json:"breadcrumbs,omitempty"`
	RatingValue float64   `json:"ratingValue,omitempty"`
	RatingCount int       `json:"ratingCount,omitempty"`
	Price       string    `json:"price,omitempty"`
	Currency    string    `json:"currency,omitempty"`
	OGImage     string    `json:"ogImage,omitempty"`
	FAQ         []FAQItem `json:"faq,omitempty"`
}

func (r *RichSnippet) IsEmpty() bool {
	return r.SchemaType == "" && r.Author == "" && r.PublishedAt == "" &&
		len(r.Breadcrumbs) == 0 && r.RatingValue == 0 && r.Price == "" && len(r.FAQ) == 0 && r.OGImage == ""
}

// ParsedJSONLD aggregates SEO fields parsed from one or more <script type="application/ld+json"> blocks.
type ParsedJSONLD struct {
	SiteName    string
	Description string
	Rich        RichSnippet
}

// ExtractJSONLD parses a single JSON-LD script block and merges useful Schema.org metadata into dst.
func ExtractJSONLD(raw string, dst *ParsedJSONLD) {
	raw = strings.TrimSpace(raw)
	if raw == "" || len(raw) > 256*1024 {
		return
	}
	var root any
	if err := json.Unmarshal([]byte(raw), &root); err != nil {
		return
	}
	walkJSONLDNode(root, dst, 0)
}

func walkJSONLDNode(node any, dst *ParsedJSONLD, depth int) {
	if depth > 6 || node == nil {
		return
	}
	switch v := node.(type) {
	case []any:
		for _, item := range v {
			walkJSONLDNode(item, dst, depth+1)
		}
	case map[string]any:
		if graph, ok := v["@graph"]; ok {
			walkJSONLDNode(graph, dst, depth+1)
		}
		types := extractSchemaTypes(v["@type"])
		for _, t := range types {
			applySchemaObject(t, v, dst)
		}
	}
}

func extractSchemaTypes(raw any) []string {
	switch t := raw.(type) {
	case string:
		return []string{cleanSchemaType(t)}
	case []any:
		var out []string
		for _, item := range t {
			if s, ok := item.(string); ok {
				out = append(out, cleanSchemaType(s))
			}
		}
		return out
	}
	return nil
}

func cleanSchemaType(s string) string {
	s = strings.TrimSpace(s)
	if idx := strings.LastIndexByte(s, '/'); idx >= 0 && idx+1 < len(s) {
		s = s[idx+1:]
	}
	return s
}

func applySchemaObject(schemaType string, obj map[string]any, dst *ParsedJSONLD) {
	if schemaType == "" {
		return
	}

	// Description fallback
	if dst.Description == "" {
		if desc := cleanShortText(jsonString(obj["description"]), 320); len(desc) >= 20 {
			dst.Description = desc
		}
	}

	switch schemaType {
	case "WebSite", "Organization", "Corporation", "NGO", "EducationalOrganization":
		if dst.SiteName == "" {
			if name := cleanShortText(jsonString(obj["name"]), 80); name != "" {
				dst.SiteName = name
			}
		}
		if dst.Rich.SchemaType == "" && schemaType == "Organization" {
			dst.Rich.SchemaType = schemaType
		}

	case "BreadcrumbList":
		if len(dst.Rich.Breadcrumbs) == 0 {
			dst.Rich.Breadcrumbs = extractBreadcrumbs(obj["itemListElement"])
		}

	case "FAQPage":
		if dst.Rich.SchemaType == "" {
			dst.Rich.SchemaType = "FAQPage"
		}
		if len(dst.Rich.FAQ) == 0 {
			dst.Rich.FAQ = extractFAQ(obj["mainEntity"])
		}

	case "Article", "NewsArticle", "BlogPosting", "TechArticle", "ScholarlyArticle", "Report":
		dst.Rich.SchemaType = schemaType
		if dst.Rich.Author == "" {
			dst.Rich.Author = extractAuthor(obj["author"])
		}
		if dst.Rich.PublishedAt == "" {
			dst.Rich.PublishedAt = cleanDateISO(jsonString(obj["datePublished"]))
		}
		if dst.Rich.ModifiedAt == "" {
			dst.Rich.ModifiedAt = cleanDateISO(jsonString(obj["dateModified"]))
		}
		if dst.SiteName == "" {
			if pub, ok := obj["publisher"].(map[string]any); ok {
				if name := cleanShortText(jsonString(pub["name"]), 80); name != "" {
					dst.SiteName = name
				}
			}
		}

	case "SoftwareApplication", "WebApplication", "MobileApplication", "Product", "Book", "Course", "Recipe", "VideoGame", "Dataset", "HowTo":
		dst.Rich.SchemaType = schemaType
		if dst.Rich.Author == "" {
			dst.Rich.Author = extractAuthor(obj["author"])
		}
		if dst.Rich.PublishedAt == "" {
			dst.Rich.PublishedAt = cleanDateISO(jsonString(obj["datePublished"]))
		}
		if dst.Rich.RatingValue == 0 {
			extractRating(obj["aggregateRating"], &dst.Rich)
		}
		if dst.Rich.Price == "" {
			extractOffer(obj["offers"], &dst.Rich)
		}
	}
}

func extractBreadcrumbs(raw any) []string {
	arr, ok := raw.([]any)
	if !ok || len(arr) == 0 {
		return nil
	}
	type crumb struct {
		pos  int
		name string
	}
	var items []crumb
	for i, el := range arr {
		m, ok := el.(map[string]any)
		if !ok {
			continue
		}
		pos := i + 1
		if p := jsonFloat(m["position"]); p > 0 {
			pos = int(p)
		}
		name := cleanShortText(jsonString(m["name"]), 48)
		if name == "" {
			if itemObj, ok := m["item"].(map[string]any); ok {
				name = cleanShortText(jsonString(itemObj["name"]), 48)
			}
		}
		if name != "" {
			items = append(items, crumb{pos: pos, name: name})
		}
	}
	sort.Slice(items, func(i, j int) bool { return items[i].pos < items[j].pos })
	if len(items) > 4 {
		items = items[:4]
	}
	out := make([]string, 0, len(items))
	for _, it := range items {
		out = append(out, it.name)
	}
	return out
}

func extractFAQ(raw any) []FAQItem {
	arr, ok := raw.([]any)
	if !ok {
		return nil
	}
	var out []FAQItem
	for _, el := range arr {
		if len(out) >= 3 {
			break
		}
		m, ok := el.(map[string]any)
		if !ok {
			continue
		}
		q := cleanShortText(jsonString(m["name"]), 120)
		var a string
		if acc, ok := m["acceptedAnswer"].(map[string]any); ok {
			a = cleanShortText(stripSimpleHTML(jsonString(acc["text"])), 200)
		}
		if q != "" && a != "" {
			out = append(out, FAQItem{Question: q, Answer: a})
		}
	}
	return out
}

func extractAuthor(raw any) string {
	switch v := raw.(type) {
	case string:
		return cleanShortText(v, 64)
	case map[string]any:
		return cleanShortText(jsonString(v["name"]), 64)
	case []any:
		for _, el := range v {
			if a := extractAuthor(el); a != "" {
				return a
			}
		}
	}
	return ""
}

func extractRating(raw any, dst *RichSnippet) {
	m, ok := raw.(map[string]any)
	if !ok {
		return
	}
	val := jsonFloat(m["ratingValue"])
	if val <= 0 || val > 5.0 {
		return
	}
	cnt := int(jsonFloat(m["ratingCount"]))
	if cnt == 0 {
		cnt = int(jsonFloat(m["reviewCount"]))
	}
	dst.RatingValue = val
	dst.RatingCount = cnt
}

func extractOffer(raw any, dst *RichSnippet) {
	switch v := raw.(type) {
	case map[string]any:
		price := strings.TrimSpace(jsonString(v["price"]))
		if price == "" {
			if p := jsonFloat(v["price"]); p > 0 {
				price = strconv.FormatFloat(p, 'f', -1, 64)
			}
		}
		curr := strings.ToUpper(strings.TrimSpace(jsonString(v["priceCurrency"])))
		if price == "0" || price == "0.00" {
			dst.Price = "Free"
		} else if price != "" {
			dst.Price = price
			dst.Currency = curr
		}
	case []any:
		for _, el := range v {
			extractOffer(el, dst)
			if dst.Price != "" {
				return
			}
		}
	}
}

func jsonString(v any) string {
	switch x := v.(type) {
	case string:
		return x
	case float64:
		return strconv.FormatFloat(x, 'f', -1, 64)
	}
	return ""
}

func jsonFloat(v any) float64 {
	switch x := v.(type) {
	case float64:
		return x
	case string:
		f, _ := strconv.ParseFloat(strings.TrimSpace(x), 64)
		return f
	}
	return 0
}

func cleanShortText(s string, maxRunes int) string {
	s = strings.Join(strings.Fields(strings.TrimSpace(s)), " ")
	if s == "" {
		return ""
	}
	r := []rune(s)
	if len(r) > maxRunes {
		return strings.TrimRight(string(r[:maxRunes]), " .,;:-") + "…"
	}
	return s
}

func cleanDateISO(raw string) string {
	raw = strings.TrimSpace(raw)
	if len(raw) < 10 {
		return ""
	}
	// Extract YYYY-MM-DD prefix if valid
	datePart := raw[:10]
	if datePart[4] == '-' && datePart[7] == '-' {
		y, err1 := strconv.Atoi(datePart[0:4])
		m, err2 := strconv.Atoi(datePart[5:7])
		d, err3 := strconv.Atoi(datePart[8:10])
		if err1 == nil && err2 == nil && err3 == nil && y >= 1995 && y <= 2035 && m >= 1 && m <= 12 && d >= 1 && d <= 31 {
			return datePart
		}
	}
	return ""
}

func stripSimpleHTML(s string) string {
	var b strings.Builder
	inTag := false
	for _, r := range s {
		if r == '<' {
			inTag = true
			continue
		}
		if r == '>' {
			inTag = false
			b.WriteByte(' ')
			continue
		}
		if !inTag {
			b.WriteRune(r)
		}
	}
	return b.String()
}

// NormalizeLangCode reduces BCP-47 tags like "en-US" or "uk_UA" to a clean lowercase primary language ("en", "uk", "ru").
func NormalizeLangCode(raw string) string {
	raw = strings.ToLower(strings.TrimSpace(raw))
	if raw == "" {
		return ""
	}
	for i, r := range raw {
		if r == '-' || r == '_' || r == ',' || r == ' ' {
			raw = raw[:i]
			break
		}
	}
	if len(raw) < 2 || len(raw) > 3 {
		return ""
	}
	for _, r := range raw {
		if r < 'a' || r > 'z' {
			return ""
		}
	}
	return raw
}
