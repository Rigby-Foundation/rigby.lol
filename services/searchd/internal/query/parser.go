package query

import (
	"strings"

	"github.com/Rigby-Foundation/rigby.lol/services/searchd/internal/text"
)

type ParsedQuery struct {
	Raw             string
	Terms           []string // stemmed positive query terms
	RawTerms        []string // original lowercase terms for snippet highlighting
	AltTerms        []string // cross-script expanded Latin terms (e.g. "ютуб" -> "youtube")
	AltRawTerms     []string // unstemmed cross-script Latin terms for navigational/signal matching
	AltNormalized   string   // full Latin-expanded query (e.g. "арч линукс" -> "arch linux")
	AltIsExactAlias bool     // true when every Cyrillic term resolved via canonical brand/tech alias
	Phrases         []string // exact quoted phrases (lowercase)
	Exclude         []string // stemmed excluded terms (-word)
	SiteFilter      string   // site:example.com
	TitleTerms      []string // intitle:foo (stemmed)
	Normalized      string   // canonical cache key
}

func Parse(raw string) ParsedQuery {
	pq := ParsedQuery{Raw: strings.TrimSpace(raw)}
	s := pq.Raw
	if s == "" {
		return pq
	}

	// Extract quoted phrases first
	var rest strings.Builder
	inQuote := false
	var phrase strings.Builder
	for i := 0; i < len(s); i++ {
		ch := s[i]
		if ch == '"' {
			if inQuote {
				p := strings.TrimSpace(strings.ToLower(phrase.String()))
				if p != "" {
					pq.Phrases = append(pq.Phrases, p)
					for _, t := range text.Tokenize(p, false) {
						pq.Terms = appendUnique(pq.Terms, t)
					}
					for _, w := range strings.Fields(p) {
						pq.RawTerms = appendUnique(pq.RawTerms, w)
					}
				}
				phrase.Reset()
				inQuote = false
			} else {
				inQuote = true
			}
			continue
		}
		if inQuote {
			phrase.WriteByte(ch)
		} else {
			rest.WriteByte(ch)
		}
	}
	if inQuote && phrase.Len() > 0 {
		rest.WriteString(phrase.String())
	}

	for _, part := range strings.Fields(rest.String()) {
		lower := strings.ToLower(part)
		switch {
		case strings.HasPrefix(lower, "site:") && len(lower) > 5:
			host := strings.TrimPrefix(lower, "site:")
			host = strings.TrimPrefix(host, "https://")
			host = strings.TrimPrefix(host, "http://")
			host = strings.TrimPrefix(host, "www.")
			host = strings.Trim(host, "/")
			pq.SiteFilter = host

		case strings.HasPrefix(lower, "intitle:") && len(lower) > 8:
			val := strings.TrimPrefix(lower, "intitle:")
			for _, t := range text.Tokenize(val, false) {
				pq.TitleTerms = appendUnique(pq.TitleTerms, t)
				pq.Terms = appendUnique(pq.Terms, t)
			}
			pq.RawTerms = appendUnique(pq.RawTerms, val)

		case strings.HasPrefix(lower, "-") && len(lower) > 2:
			val := strings.TrimPrefix(lower, "-")
			for _, t := range text.Tokenize(val, false) {
				pq.Exclude = appendUnique(pq.Exclude, t)
			}

		default:
			toks := text.Tokenize(part, false)
			if len(toks) == 0 {
				// Fallback if user searched solely stopwords like "to be"
				toks = text.Tokenize(part, true)
			}
			for _, t := range toks {
				pq.Terms = appendUnique(pq.Terms, t)
			}
			clean := strings.Trim(lower, ".,!?;:()[]{}")
			if len(clean) >= 2 {
				pq.RawTerms = appendUnique(pq.RawTerms, clean)
			}
		}
	}

	pq.Normalized = strings.ToLower(strings.Join(strings.Fields(pq.Raw), " "))

	// Cross-script Cyrillic -> Latin query expansion (e.g. "ютуб" -> "youtube", "арч линукс" -> "arch linux")
	if text.HasCyrillic(pq.Normalized) && len(pq.RawTerms) > 0 {
		var altWords []string
		anyExpanded := false
		allExact := true
		for _, rw := range pq.RawTerms {
			if text.HasCyrillic(rw) {
				if lat, exact := text.ExpandCrossScriptTerm(rw); lat != "" {
					anyExpanded = true
					if !exact {
						allExact = false
					}
					altWords = append(altWords, lat)
					pq.AltRawTerms = appendUnique(pq.AltRawTerms, lat)
					for _, st := range text.Tokenize(lat, false) {
						pq.AltTerms = appendUnique(pq.AltTerms, st)
					}
				} else {
					allExact = false
					altWords = append(altWords, rw)
				}
			} else {
				altWords = append(altWords, rw)
				pq.AltRawTerms = appendUnique(pq.AltRawTerms, rw)
				for _, st := range text.Tokenize(rw, false) {
					pq.AltTerms = appendUnique(pq.AltTerms, st)
				}
			}
		}
		if anyExpanded {
			pq.AltNormalized = strings.Join(altWords, " ")
			pq.AltIsExactAlias = allExact
		}
	}

	return pq
}

func appendUnique(slice []string, item string) []string {
	for _, s := range slice {
		if s == item {
			return slice
		}
	}
	return append(slice, item)
}
