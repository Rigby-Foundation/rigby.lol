package text

import (
	"strings"
	"unicode"
)

var stopWords = map[string]struct{}{
	"a": {}, "an": {}, "and": {}, "are": {}, "as": {}, "at": {}, "be": {}, "but": {},
	"by": {}, "for": {}, "from": {}, "has": {}, "have": {}, "he": {}, "in": {}, "is": {},
	"it": {}, "its": {}, "of": {}, "on": {}, "or": {}, "that": {}, "the": {}, "to": {},
	"was": {}, "were": {}, "will": {}, "with": {}, "this": {}, "they": {}, "their": {},
	"you": {}, "your": {}, "we": {}, "our": {}, "not": {}, "can": {}, "all": {}, "one": {},
	"about": {}, "into": {}, "more": {}, "also": {}, "than": {}, "then": {}, "been": {},
	// Common Russian stopwords
	"и": {}, "в": {}, "во": {}, "не": {}, "что": {}, "он": {}, "на": {}, "я": {}, "с": {},
	"со": {}, "как": {}, "а": {}, "то": {}, "все": {}, "она": {}, "так": {}, "его": {},
	"но": {}, "да": {}, "ты": {}, "к": {}, "у": {}, "же": {}, "вы": {}, "за": {}, "бы": {},
	"по": {}, "только": {}, "ее": {}, "мне": {}, "было": {}, "вот": {}, "от": {}, "меня": {},
	"еще": {}, "нет": {}, "о": {}, "из": {}, "ему": {}, "для": {}, "при": {}, "или": {},
}

// Stem applies a lightweight suffix stemmer for English terms while preserving Cyrillic/tech terms cleanly.
func Stem(word string) string {
	if len(word) <= 3 {
		return word
	}
	// Preserve purely ASCII tech terms with numbers or short roots
	isASCII := true
	for i := 0; i < len(word); i++ {
		if word[i] > 127 {
			isASCII = false
			break
		}
	}
	if !isASCII {
		return word
	}

	switch {
	case strings.HasSuffix(word, "ational") && len(word) > 9:
		return word[:len(word)-5] + "e"
	case strings.HasSuffix(word, "ization") && len(word) > 9:
		return word[:len(word)-5] + "e"
	case strings.HasSuffix(word, "iveness") && len(word) > 9:
		return word[:len(word)-4]
	case strings.HasSuffix(word, "fulness") && len(word) > 9:
		return word[:len(word)-4]
	case strings.HasSuffix(word, "ement") && len(word) > 7:
		return word[:len(word)-5]
	case strings.HasSuffix(word, "ments") && len(word) > 7:
		return word[:len(word)-5]
	case strings.HasSuffix(word, "ment") && len(word) > 6:
		return word[:len(word)-4]
	case strings.HasSuffix(word, "ness") && len(word) > 6:
		return word[:len(word)-4]
	case strings.HasSuffix(word, "ings") && len(word) > 6:
		return word[:len(word)-4]
	case strings.HasSuffix(word, "ing") && len(word) > 5:
		base := word[:len(word)-3]
		if len(base) >= 2 && base[len(base)-1] == base[len(base)-2] {
			return base[:len(base)-1]
		}
		return base
	case strings.HasSuffix(word, "ies") && len(word) > 4:
		return word[:len(word)-3] + "y"
	case strings.HasSuffix(word, "ied") && len(word) > 4:
		return word[:len(word)-3] + "y"
	case strings.HasSuffix(word, "es") && len(word) > 4:
		if strings.HasSuffix(word, "sses") || strings.HasSuffix(word, "ches") || strings.HasSuffix(word, "shes") || strings.HasSuffix(word, "xes") {
			return word[:len(word)-2]
		}
		return word[:len(word)-1]
	case strings.HasSuffix(word, "ed") && len(word) > 4:
		base := word[:len(word)-2]
		if len(base) >= 2 && base[len(base)-1] == base[len(base)-2] {
			return base[:len(base)-1]
		}
		return base
	case strings.HasSuffix(word, "ly") && len(word) > 5:
		return word[:len(word)-2]
	case strings.HasSuffix(word, "s") && !strings.HasSuffix(word, "ss") && !strings.HasSuffix(word, "us") && !strings.HasSuffix(word, "is") && len(word) > 3:
		return word[:len(word)-1]
	}
	return word
}

// Tokenize extracts normalized, stemmed search tokens (filtering stopwords and overly long junk).
func Tokenize(input string, keepStopWords bool) []string {
	var tokens []string
	var buf strings.Builder

	flush := func() {
		if buf.Len() == 0 {
			return
		}
		raw := strings.ToLower(buf.String())
		buf.Reset()
		if len(raw) < 2 || len(raw) > 42 {
			return
		}
		if !keepStopWords {
			if _, isStop := stopWords[raw]; isStop {
				return
			}
		}
		tokens = append(tokens, Stem(raw))
	}

	for _, r := range input {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			buf.WriteRune(unicode.ToLower(r))
		} else {
			flush()
		}
	}
	flush()
	return tokens
}

// TermFrequencies counts stemmed term occurrences in input.
func TermFrequencies(input string) (map[string]int, int) {
	toks := Tokenize(input, false)
	tf := make(map[string]int, len(toks)/2+1)
	for _, t := range toks {
		tf[t]++
	}
	return tf, len(toks)
}

// BuildSnippet prefers the page's <meta name="description"> (or og:description),
// falling back to the best matching body excerpt only when no meta description exists.
func BuildSnippet(body, metaDesc string, rawTerms []string, maxLen int) string {
	if maxLen <= 0 {
		maxLen = 240
	}
	cleanMeta := strings.Join(strings.Fields(metaDesc), " ")
	if len(cleanMeta) >= 12 {
		return truncateRunes(cleanMeta, maxLen)
	}
	cleanBody := strings.Join(strings.Fields(body), " ")
	if cleanBody == "" {
		return truncateRunes(cleanMeta, maxLen)
	}
	if len(rawTerms) == 0 {
		return truncateRunes(cleanBody, maxLen)
	}

	lower := strings.ToLower(cleanBody)
	bestIdx := -1
	bestHits := 0
	for _, term := range rawTerms {
		t := strings.ToLower(strings.TrimSpace(term))
		if len(t) < 2 {
			continue
		}
		idx := strings.Index(lower, t)
		if idx == -1 {
			continue
		}
		start := idx - 60
		if start < 0 {
			start = 0
		}
		end := start + maxLen
		if end > len(lower) {
			end = len(lower)
		}
		win := lower[start:end]
		hits := 0
		for _, other := range rawTerms {
			ot := strings.ToLower(strings.TrimSpace(other))
			if len(ot) >= 2 && strings.Contains(win, ot) {
				hits++
			}
		}
		if hits > bestHits || bestIdx == -1 {
			bestHits = hits
			bestIdx = start
		}
	}

	if bestIdx == -1 {
		if len(cleanMeta) >= 40 {
			return truncateRunes(cleanMeta, maxLen)
		}
		return truncateRunes(cleanBody, maxLen)
	}

	// Snap bestIdx forward to next word boundary if mid-sentence
	if bestIdx > 0 {
		if sp := strings.IndexByte(cleanBody[bestIdx:], ' '); sp > 0 && sp < 24 {
			bestIdx += sp + 1
		}
	}
	// Ensure valid UTF-8 boundary
	for bestIdx > 0 && bestIdx < len(cleanBody) && (cleanBody[bestIdx]&0xC0) == 0x80 {
		bestIdx--
	}

	slice := cleanBody[bestIdx:]
	out := truncateRunes(slice, maxLen)
	if bestIdx > 0 {
		out = "..." + out
	}
	return out
}

func truncateRunes(s string, maxRunes int) string {
	r := []rune(s)
	if len(r) <= maxRunes {
		return s
	}
	cut := string(r[:maxRunes])
	if sp := strings.LastIndexByte(cut, ' '); sp > maxRunes/2 {
		cut = cut[:sp]
	}
	return strings.TrimRight(cut, ".,;:- ") + "..."
}
