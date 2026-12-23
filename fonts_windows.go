//go:build windows

package main

import (
	"sort"
	"strings"

	"golang.org/x/sys/windows/registry"
)

var windowsFontTypeSuffixes = []string{
	" (TrueType Collection)",
	" (TrueType)",
	" (OpenType)",
	" (All res)",
	" (Type 1)",
	" (8514a res)",
	" (VGA res)",
}

var windowsFontStyleSuffixes = []string{
	" Bold Italic",
	" Light Italic",
	" Semilight Italic",
	" Semibold Italic",
	" Medium Italic",
	" Thin Italic",
	" Black Italic",
	" Bold Oblique",
	" Bold",
	" Italic",
	" Regular",
	" Oblique",
}

func detectSystemFonts() []string {
	seen := make(map[string]struct{})
	out := make([]string, 0, 128)

	addFromKey := func(root registry.Key, subkey string) {
		k, err := registry.OpenKey(root, subkey, registry.QUERY_VALUE)
		if err != nil {
			return
		}
		defer k.Close()

		names, err := k.ReadValueNames(-1)
		if err != nil {
			return
		}
		for _, raw := range names {
			for _, family := range parseWindowsFontFamilies(raw) {
				key := strings.ToLower(family)
				if _, exists := seen[key]; exists {
					continue
				}
				seen[key] = struct{}{}
				out = append(out, family)
			}
		}
	}

	const fontsRegPath = `SOFTWARE\Microsoft\Windows NT\CurrentVersion\Fonts`
	addFromKey(registry.LOCAL_MACHINE, fontsRegPath)
	addFromKey(registry.CURRENT_USER, fontsRegPath)

	sort.Slice(out, func(i, j int) bool {
		li, lj := strings.ToLower(out[i]), strings.ToLower(out[j])
		if li != lj {
			return li < lj
		}
		return out[i] < out[j]
	})
	return out
}

func parseWindowsFontFamilies(raw string) []string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return nil
	}
	lower := strings.ToLower(s)
	for _, suf := range windowsFontTypeSuffixes {
		if strings.HasSuffix(lower, strings.ToLower(suf)) {
			s = strings.TrimSpace(s[:len(s)-len(suf)])
			break
		}
	}
	parts := strings.Split(s, " & ")
	families := make([]string, 0, len(parts))
	for _, part := range parts {
		name := cleanWindowsFontStyle(part)
		if name == "" || strings.HasPrefix(name, "@") {
			continue
		}
		families = append(families, name)
	}
	return families
}

func cleanWindowsFontStyle(name string) string {
	s := strings.TrimSpace(name)
	for {
		trimmed := false
		lower := strings.ToLower(s)
		for _, suf := range windowsFontStyleSuffixes {
			if strings.HasSuffix(lower, strings.ToLower(suf)) && len(s) > len(suf) {
				s = strings.TrimSpace(s[:len(s)-len(suf)])
				trimmed = true
				break
			}
		}
		if !trimmed {
			break
		}
	}
	return s
}
