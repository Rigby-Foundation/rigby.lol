package rank

import (
	"net/url"
	"strings"
	"unicode"
)

var multiPartSuffixes = map[string]struct{}{
	"co.uk": {}, "org.uk": {}, "gov.uk": {}, "ac.uk": {}, "net.uk": {},
	"com.au": {}, "net.au": {}, "org.au": {},
	"co.jp": {}, "ne.jp": {}, "or.jp": {},
	"com.br": {}, "org.br": {}, "net.br": {},
	"com.ua": {}, "org.ua": {}, "net.ua": {}, "gov.ua": {}, "in.ua": {}, "kiev.ua": {}, "kyiv.ua": {},
	"co.in": {}, "org.in": {}, "co.nz": {}, "co.za": {}, "com.cn": {}, "com.tw": {},
	"com.mx": {}, "com.tr": {}, "com.pl": {}, "co.kr": {}, "com.sg": {},
}

type DomainParts struct {
	Host       string // e.g. "bbs.archlinux.org"
	RootDomain string // e.g. "archlinux.org"
	Stem       string // e.g. "archlinux"
	Subdomain  string // e.g. "bbs" ("" if apex or www)
	IsApex     bool   // true if "" or "www"
	TLD        string // e.g. "org"
}

// ParseDomain splits a hostname into its registrable eTLD+1 root domain, brand stem, and subdomain.
func ParseDomain(host string) DomainParts {
	h := strings.ToLower(strings.TrimSpace(host))
	h = strings.TrimSuffix(h, ".")
	parts := strings.Split(h, ".")
	if len(parts) < 2 {
		return DomainParts{Host: h, RootDomain: h, Stem: h, IsApex: true}
	}

	tldParts := 1
	if len(parts) >= 3 {
		lastTwo := parts[len(parts)-2] + "." + parts[len(parts)-1]
		if _, ok := multiPartSuffixes[lastTwo]; ok {
			tldParts = 2
		}
	}

	rootStart := len(parts) - tldParts - 1
	if rootStart < 0 {
		rootStart = 0
	}

	rootDomain := strings.Join(parts[rootStart:], ".")
	stem := parts[rootStart]
	tld := strings.Join(parts[rootStart+1:], ".")
	rawSub := strings.Join(parts[:rootStart], ".")
	isApex := rawSub == "" || rawSub == "www"
	sub := rawSub
	if sub == "www" {
		sub = ""
	}
	return DomainParts{
		Host:       h,
		RootDomain: rootDomain,
		Stem:       stem,
		Subdomain:  sub,
		IsApex:     isApex,
		TLD:        tld,
	}
}

// CompactAlphaNum strips everything except lowercase letters/digits ("arch linux" -> "archlinux").
func CompactAlphaNum(s string) string {
	var b strings.Builder
	for _, r := range strings.ToLower(s) {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			b.WriteRune(r)
		}
	}
	return b.String()
}

func HasCyrillic(s string) bool {
	for _, r := range s {
		if unicode.In(r, unicode.Cyrillic) {
			return true
		}
	}
	return false
}

var boilerplateSubdomains = []string{
	"terms", "policies", "policy", "legal", "privacy", "shop", "store", "careers", "jobs",
	"status", "support", "help", "ads", "billing", "account", "accounts", "login", "auth",
	"mirror", "mirrors", "lists", "mail", "bugs", "bugzilla", "security",
}

var boilerplatePathTokens = []string{
	"/privacy", "/terms", "/legal", "/trademark", "/code-of-conduct", "/conduct",
	"/cookie", "/cookies", "/contact", "/kontakt", "/kontak", "/imprint", "/impressum",
	"/dmca", "/copyright", "/license", "/licensing", "/eula", "/tos", "/disclaimer",
	"/policies/", "/policy/", "/t/contact", "/showcase/", "/index.php",
	"wikipedia:contact", "wikipedia:kontakt", "wikipedia:kontak", "wikipedia:current_events",
	"wikipedia:porched", "wikipedia:man_contact", "wikipedia:community",
	"special:", "talk:", "user:", "template:", "category:", "portal:", "help:",
}

var boilerplateQueryWords = []string{
	"term", "terms", "policy", "policies", "privacy", "legal", "trademark", "conduct",
	"contact", "support", "help", "mirror", "mirrors", "forum", "forums", "bbs",
	"download", "shop", "store", "career", "jobs", "license", "licensing", "login",
	"docs", "doc", "documentation", "wiki", "blog", "news", "security", "bug", "bugs",
}

var globalTLDBoost = map[string]float64{
	"org": 1.08, "com": 1.08, "dev": 1.06, "io": 1.04, "net": 1.03,
	"lol": 1.06, "edu": 1.08, "gov": 1.06, "rs": 1.04, "sh": 1.04,
}

// ComputeSignals computes a comprehensive relevancy multiplier combining:
// - Navigational root-domain & brand match
// - Subdomain intent matching (e.g. "rigby chess" -> chess.rigby.lol; "arch linux" -> archlinux.org NOT bbs./terms.)
// - Exact / prefix title match
// - URL path depth & homepage authority
// - Boilerplate / legal / contact / mirror / app-store / foreign-wiki demotion
// - Language alignment (Latin vs Cyrillic)
func ComputeSignals(rawURL, title, rawQuery string, rawTerms []string, siteFilter string) float64 {
	u, err := url.Parse(rawURL)
	if err != nil {
		return 1.0
	}
	dp := ParseDomain(u.Hostname())
	normQuery := strings.ToLower(strings.Join(strings.Fields(rawQuery), " "))
	compactQuery := CompactAlphaNum(normQuery)
	cleanTitle := strings.ToLower(strings.Join(strings.Fields(title), " "))
	compactTitle := CompactAlphaNum(cleanTitle)
	lowerPath := strings.ToLower(u.Path)
	lowerURL := strings.ToLower(rawURL)

	// Path depth & homepage detection
	trimmedPath := strings.Trim(lowerPath, "/")
	pathSegments := 0
	if trimmedPath != "" {
		pathSegments = len(strings.Split(trimmedPath, "/"))
	}
	isRootHome := trimmedPath == "" ||
		trimmedPath == "index.html" ||
		trimmedPath == "index.htm" ||
		trimmedPath == "en" ||
		trimmedPath == "en-us" ||
		trimmedPath == "home" ||
		trimmedPath == "wiki/main_page" ||
		trimmedPath == "title/main_page"

	mult := 1.0

	// 1. Navigational Brand / Domain Stem Matching
	stemNoHyphen := strings.ReplaceAll(dp.Stem, "-", "")
	exactBrandMatch := compactQuery != "" && (dp.Stem == compactQuery || stemNoHyphen == compactQuery)
	canonicalSuffixMatch := !exactBrandMatch && compactQuery != "" && len(rawTerms) == 1 && len(compactQuery) >= 3 &&
		(dp.Stem == compactQuery+"-lang" || dp.Stem == compactQuery+"-project" || dp.Stem == compactQuery+"-os")

	// Check if user explicitly requested a specific subdomain (e.g. "rigby chess", "arch wiki", "github docs")
	subMatchesQuery := false
	if dp.Subdomain != "" {
		subParts := strings.Split(dp.Subdomain, ".")
		for _, sp := range subParts {
			if len(sp) < 2 {
				continue
			}
			for _, qt := range rawTerms {
				if qt == sp || strings.HasPrefix(qt, sp) && len(sp) >= 3 {
					subMatchesQuery = true
					break
				}
			}
		}
	}

	// Combined subdomain + root match (e.g. "rigby chess" -> chess.rigby.lol, "arch wiki" -> wiki.archlinux.org)
	subPlusRootMatch := false
	if dp.Subdomain != "" && subMatchesQuery {
		for _, qt := range rawTerms {
			if qt == dp.Stem || strings.HasPrefix(dp.Stem, qt) && len(qt) >= 4 {
				subPlusRootMatch = true
				break
			}
		}
	}

	if exactBrandMatch {
		if dp.IsApex && isRootHome && u.RawQuery == "" {
			mult *= 6.5 // Strong navigational homepage boost (archlinux.org, google.com, github.com, rigby.lol, python.org)
		} else if dp.IsApex && pathSegments <= 1 && u.RawQuery == "" {
			mult *= 1.85
		} else if dp.IsApex {
			mult *= 1.25
		} else if dp.Stem == "wikipedia" && dp.Subdomain == "en" && isRootHome {
			mult *= 4.8 // en.wikipedia.org/wiki/Main_Page for "wikipedia"
		} else if subMatchesQuery {
			mult *= 2.2
		} else {
			// Unrequested subdomain on matching brand (bbs.archlinux.org, terms.archlinux.org, developers.google.com)
			mult *= 0.55
		}
	} else if canonicalSuffixMatch {
		if dp.IsApex && isRootHome && u.RawQuery == "" {
			mult *= 5.2
		} else if dp.IsApex {
			mult *= 1.5
		}
	} else if siteFilter != "" && (dp.Host == siteFilter || dp.Host == "www."+siteFilter) && isRootHome {
		mult *= 3.5
	} else if subPlusRootMatch {
		if isRootHome && u.RawQuery == "" {
			mult *= 4.8
		} else {
			mult *= 1.8
		}
	} else if dp.Subdomain != "" && !subMatchesQuery && siteFilter == "" {
		// Mild preference for apex/www over deep/random subdomains (like in.arch.niranjan.co)
		subDepth := len(strings.Split(dp.Subdomain, "."))
		if subDepth >= 2 {
			mult *= 0.62
		} else if dp.Subdomain != "en" && dp.Subdomain != "docs" && dp.Subdomain != "wiki" && dp.Subdomain != "developer" {
			mult *= 0.84
		}
	}

	// 2. Exact / Prefix Title Match
	if compactQuery != "" && compactTitle == compactQuery {
		mult *= 2.2
	} else if normQuery != "" && (strings.HasPrefix(cleanTitle, normQuery+" ") ||
		strings.HasPrefix(cleanTitle, normQuery+":") ||
		strings.HasPrefix(cleanTitle, normQuery+" -") ||
		strings.HasPrefix(cleanTitle, normQuery+" —") ||
		strings.HasPrefix(cleanTitle, normQuery+" |") ||
		strings.HasPrefix(cleanTitle, normQuery+" ·")) {
		mult *= 1.45
	} else if normQuery != "" && strings.Contains(cleanTitle, normQuery) {
		mult *= 1.15
	}

	// 3. URL Path Depth & Cleanliness
	if isRootHome && u.RawQuery == "" {
		mult *= 1.45
	} else if pathSegments == 1 && u.RawQuery == "" {
		mult *= 1.08
	} else if pathSegments >= 4 {
		mult *= 0.76
	}
	if u.RawQuery != "" {
		mult *= 0.78
	}

	// 4. Global TLD preference for non-localized brand queries
	if b, ok := globalTLDBoost[dp.TLD]; ok && !HasCyrillic(normQuery) {
		mult *= b
	}

	// 5. Boilerplate / Legal / Contact / Mirror / App Store Demotion (unless user asked for them!)
	userWantsBoilerplate := false
	for _, bw := range boilerplateQueryWords {
		for _, qt := range rawTerms {
			if qt == bw {
				userWantsBoilerplate = true
				break
			}
		}
		if userWantsBoilerplate {
			break
		}
	}

	if !userWantsBoilerplate && siteFilter == "" {
		isBoilerplate := false
		if dp.Subdomain != "" {
			firstSub := strings.Split(dp.Subdomain, ".")[0]
			for _, bs := range boilerplateSubdomains {
				if firstSub == bs {
					isBoilerplate = true
					break
				}
			}
		}
		if !isBoilerplate {
			for _, bp := range boilerplatePathTokens {
				if strings.Contains(lowerPath, bp) || strings.Contains(lowerURL, bp) {
					isBoilerplate = true
					break
				}
			}
		}
		// Demote mirror sites and app-store listings on general queries
		if !isBoilerplate && (strings.Contains(cleanTitle, "mirror") ||
			strings.Contains(cleanTitle, "trademark") ||
			strings.Contains(cleanTitle, "code of conduct") ||
			strings.Contains(cleanTitle, "privacy policy") ||
			strings.Contains(cleanTitle, "terms of service") ||
			dp.Host == "apps.apple.com" || dp.Host == "play.google.com") {
			isBoilerplate = true
		}
		if isBoilerplate {
			mult *= 0.34
		}
	}

	// 6. Language Alignment (prevent obscure-language Wikipedia subdomains flooding Latin queries)
	queryCyrillic := HasCyrillic(normQuery)
	if !queryCyrillic {
		if dp.RootDomain == "wikipedia.org" && dp.Subdomain != "" && dp.Subdomain != "en" && dp.Subdomain != "simple" {
			mult *= 0.32
		}
		if HasCyrillic(title) {
			mult *= 0.65
		}
	} else {
		if HasCyrillic(title) || dp.Subdomain == "uk" || dp.Subdomain == "ru" || dp.TLD == "ua" {
			mult *= 1.55
		}
	}

	// 7. Demote garbled mojibake titles (non-UTF-8 pages decoded with U+FFFD replacement chars)
	if strings.ContainsRune(title, '\uFFFD') {
		mult *= 0.25
	}

	// 8. HTTPS preference
	if u.Scheme == "https" {
		mult *= 1.05
	}

	return mult
}

// ComputeSEOBoost applies explicit technical SEO signals parsed from <html lang>,
// Schema.org JSON-LD, and <meta name="description"> to gently reward well-structured,
// language-matched pages without overriding core relevance.
func ComputeSEOBoost(lang, schemaType, metaDesc, rawQuery string) float64 {
	mult := 1.0
	queryCyrillic := HasCyrillic(rawQuery)
	l := strings.ToLower(strings.TrimSpace(lang))

	if l != "" {
		if queryCyrillic {
			switch l {
			case "uk", "ru", "be", "bg", "sr":
				mult *= 1.20
			case "en":
				mult *= 0.80
			}
		} else {
			switch l {
			case "en":
				mult *= 1.04
			case "ru", "uk", "zh", "ja", "ko", "ar", "he", "fa", "th", "hi":
				mult *= 0.72
			}
		}
	}

	if len(strings.TrimSpace(metaDesc)) >= 30 {
		mult *= 1.03
	}
	if schemaType != "" {
		mult *= 1.04
	}
	return mult
}
