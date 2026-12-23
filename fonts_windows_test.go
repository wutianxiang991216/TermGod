//go:build windows

package main

import (
	"reflect"
	"testing"
)

func TestParseWindowsFontFamilies(t *testing.T) {
	cases := []struct {
		raw  string
		want []string
	}{
		{
			raw:  "Microsoft YaHei & Microsoft YaHei UI (TrueType)",
			want: []string{"Microsoft YaHei", "Microsoft YaHei UI"},
		},
		{
			raw:  "Consolas Bold Italic (TrueType)",
			want: []string{"Consolas"},
		},
		{
			raw:  "Segoe UI Semibold (TrueType)",
			want: []string{"Segoe UI Semibold"},
		},
		{
			raw:  "@SimSun (TrueType)",
			want: []string{},
		},
	}

	for _, tc := range cases {
		got := parseWindowsFontFamilies(tc.raw)
		if !reflect.DeepEqual(got, tc.want) {
			t.Fatalf("parseWindowsFontFamilies(%q) = %#v, want %#v", tc.raw, got, tc.want)
		}
	}
}
