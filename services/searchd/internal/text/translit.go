package text

import (
	"strings"
	"unicode"
)

// cyrillicAliases maps common Russian & Ukrainian spellings/inflections of global brands,
// software, and ecosystem services to their canonical Latin query form.
var cyrillicAliases = map[string]string{
	// Video, Search & Social
	"ютуб": "youtube", "ютуба": "youtube", "ютубе": "youtube", "ютубу": "youtube", "ютьюб": "youtube", "ютюб": "youtube",
	"гугл": "google", "гугла": "google", "гугле": "google", "гуглу": "google", "гугль": "google",
	"википедия": "wikipedia", "википедии": "wikipedia", "википедию": "wikipedia", "вікіпедія": "wikipedia", "вікіпедії": "wikipedia", "вікіпедію": "wikipedia",
	"вики": "wiki", "вікі": "wiki",
	"телеграм": "telegram", "телеграмма": "telegram", "телеграмм": "telegram", "телеграме": "telegram", "телеграма": "telegram", "тг": "telegram",
	"дискорд": "discord", "дискорда": "discord", "дискорде": "discord", "діскорд": "discord",
	"реддит": "reddit", "реддита": "reddit", "реддите": "reddit", "реддіт": "reddit",
	"твиттер": "twitter", "твіттер": "twitter",
	"твич": "twitch", "твіч": "twitch",
	"тикток": "tiktok", "тікток": "tiktok",
	"инстаграм": "instagram", "інстаграм": "instagram", "инста": "instagram",
	"фейсбук": "facebook", "фб": "facebook",
	"спотифай": "spotify", "спотіфай": "spotify",
	"нетфликс": "netflix", "нетфлікс": "netflix",
	"стим": "steam", "стима": "steam", "стиме": "steam", "стім": "steam",

	// Rigby Ecosystem
	"ригби": "rigby", "рігбі": "rigby", "ригбихост": "rigbyhost", "рігбіхост": "rigbyhost",
	"шахматы": "chess", "шахмат": "chess", "шахи": "chess", "шахів": "chess",
	"почта": "mail", "почту": "mail", "пошта": "mail",
	"карты": "maps", "карта": "maps", "мапи": "maps", "мапа": "maps",
	"поиск": "search", "пошук": "search",
	"дроп": "drop",
	"личесс": "lichess", "лічесс": "lichess", "личес": "lichess",
	"стокфиш": "stockfish", "стокфіш": "stockfish",

	// OS, Dev & Tech
	"гитхаб": "github", "гитхаба": "github", "гитхабе": "github", "гітхаб": "github",
	"гитлаб": "gitlab", "гітлаб": "gitlab",
	"гит": "git", "гіт": "git",
	"линукс": "linux", "линукса": "linux", "линуксе": "linux", "лінукс": "linux",
	"арч": "arch", "арчлинукс": "archlinux", "арчлінукс": "archlinux",
	"убунту": "ubuntu",
	"дебиан": "debian", "дебіан": "debian",
	"федора": "fedora",
	"никсос": "nixos", "нікс": "nix",
	"виндовс": "windows", "віндовс": "windows", "винда": "windows", "вінда": "windows",
	"макос": "macos",
	"андроид": "android", "андроїд": "android",
	"мозилла": "mozilla", "мозілла": "mozilla", "мозила": "mozilla",
	"фаерфокс": "firefox", "файрфокс": "firefox", "файерфокс": "firefox",
	"хром": "chrome", "хрома": "chrome",
	"питон": "python", "питона": "python", "питоне": "python", "пайтон": "python", "пітон": "python",
	"раст": "rust", "раста": "rust",
	"голанг": "golang",
	"зиг": "zig", "зіг": "zig",
	"нода": "nodejs", "нодджс": "nodejs",
	"некстджс": "nextjs", "некст": "nextjs",
	"постгрес": "postgresql", "постгрескл": "postgresql", "постгре": "postgresql",
	"скулайт": "sqlite", "эскьюлайт": "sqlite",
	"клаудфлер": "cloudflare", "клаудфлеер": "cloudflare", "клаудфлейр": "cloudflare",
	"докер": "docker", "докера": "docker", "докере": "docker",
	"кубернетес": "kubernetes", "кубер": "kubernetes",
	"стаковерфлоу": "stackoverflow",
	"эппл": "apple", "епл": "apple", "эпл": "apple",
	"майкрософт": "microsoft", "мікрософт": "microsoft",
	"амазон": "amazon",
	"нвидиа": "nvidia", "нвідіа": "nvidia",
	"интел": "intel", "інтел": "intel",
	"амд": "amd",
	"вскод": "vscode",
	"тейлскейл": "tailscale",
	"кадди": "caddy", "кедди": "caddy",
	"чатгпт": "chatgpt", "опенаи": "openai", "клод": "claude", "джемини": "gemini", "геміні": "gemini",
	"майнкрафт": "minecraft", "роблокс": "roblox",
	"впн": "vpn", "днс": "dns",
}

var cyrToLatRune = map[rune]string{
	'а': "a", 'б': "b", 'в': "v", 'г': "g", 'ґ': "g", 'д': "d",
	'е': "e", 'ё': "e", 'є': "ye", 'ж': "zh", 'з': "z", 'и': "i",
	'і': "i", 'ї': "yi", 'й': "y", 'к': "k", 'л': "l", 'м': "m",
	'н': "n", 'о': "o", 'п': "p", 'р': "r", 'с': "s", 'т': "t",
	'у': "u", 'ф': "f", 'х': "h", 'ц': "ts", 'ч': "ch", 'ш': "sh",
	'щ': "shch", 'ъ': "", 'ы': "y", 'ь': "", 'э': "e", 'ю': "yu", 'я': "ya",
}

// HasCyrillic reports whether s contains at least one Cyrillic character.
func HasCyrillic(s string) bool {
	for _, r := range s {
		if unicode.In(r, unicode.Cyrillic) {
			return true
		}
	}
	return false
}

// HasUkrainianChars reports whether s contains letters unique to Ukrainian (і, ї, є, ґ).
func HasUkrainianChars(s string) bool {
	for _, r := range strings.ToLower(s) {
		if r == 'і' || r == 'ї' || r == 'є' || r == 'ґ' {
			return true
		}
	}
	return false
}

// CyrillicToLatin transliterates Cyrillic words to Latin phonetics.
func CyrillicToLatin(s string) string {
	var b strings.Builder
	for _, r := range strings.ToLower(s) {
		if lat, ok := cyrToLatRune[r]; ok {
			b.WriteString(lat)
		} else {
			b.WriteRune(r)
		}
	}
	return b.String()
}

// ExpandCrossScriptTerm maps a Cyrillic word to its canonical Latin equivalent (alias first,
// falling back to clean phonetic transliteration). Returns (latinWord, isExactAlias).
func ExpandCrossScriptTerm(word string) (string, bool) {
	w := strings.ToLower(strings.TrimSpace(word))
	if w == "" || !HasCyrillic(w) {
		return "", false
	}
	if alias, ok := cyrillicAliases[w]; ok {
		return alias, true
	}
	// Try stripping 1-letter common Russian/Ukrainian case endings (а/у/е/и/і/о) against aliases
	runes := []rune(w)
	if len(runes) >= 5 {
		last := runes[len(runes)-1]
		if last == 'а' || last == 'у' || last == 'е' || last == 'и' || last == 'і' || last == 'ю' || last == 'я' {
			if alias, ok := cyrillicAliases[string(runes[:len(runes)-1])]; ok {
				return alias, true
			}
		}
		if len(runes) >= 6 {
			tail2 := string(runes[len(runes)-2:])
			if tail2 == "ом" || tail2 == "ем" || tail2 == "ов" || tail2 == "ам" || tail2 == "ах" || tail2 == "ій" || tail2 == "ої" {
				if alias, ok := cyrillicAliases[string(runes[:len(runes)-2])]; ok {
					return alias, true
				}
			}
		}
	}

	trans := CyrillicToLatin(w)
	if len(trans) >= 3 {
		return trans, false
	}
	return "", false
}
