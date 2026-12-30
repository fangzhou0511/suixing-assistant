package main

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
)

const example = "suixing-home.example.ts.net"

func TestPrivateGateway(t *testing.T) {
	key := strings.Repeat("T", 43)
	count := 0
	bridge := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		count++
		if r.Header.Get("X-Suixing-Peer") != "node-sample" || r.Header.Get("X-Suixing-Link") != key || r.Header.Get("Authorization") != "Bearer sample" || r.Header.Get("Cookie") != "" || r.Header.Get("X-Forwarded-For") != "" {
			t.Error("incorrect trusted metadata")
		}
		if r.Method == "POST" {
			b, _ := io.ReadAll(r.Body)
			if string(b) != "中文样例" {
				t.Error("lost body")
			}
		}
		_, _ = io.WriteString(w, r.URL.RequestURI())
	}))
	defer bridge.Close()
	u, _ := url.Parse(bridge.URL)
	port, _ := strconv.Atoi(u.Port())
	apk := filepath.Join(t.TempDir(), "package.apk")
	os.WriteFile(apk, []byte("mock apk"), 0600)
	test := httptest.NewTLSServer(handler(example, config{Port: port, Key: key}, func(ctx context.Context, _ string) (string, bool) {
		return "node-sample", true
	}, apk))
	defer test.Close()
	cli := test.Client()
	prepare := func(method, path string) *http.Request {
		r, _ := http.NewRequest(method, test.URL+path, strings.NewReader("中文样例"))
		r.Host = example
		r.Header.Set("X-Suixing-Peer", "spoof")
		r.Header.Set("X-Suixing-Link", "spoof")
		r.Header.Set("X-Forwarded-For", "bad")
		r.Header.Set("Cookie", "private")
		r.Header.Set("Authorization", "Bearer sample")
		return r
	}
	run := func(r *http.Request, code int, want string) {
		t.Helper()
		resp, e := cli.Do(r)
		if e != nil {
			t.Fatal(e)
		}
		defer resp.Body.Close()
		b, _ := io.ReadAll(resp.Body)
		if resp.StatusCode != code || (want != "" && string(b) != want) {
			t.Fatalf("unexpected response %d %q", resp.StatusCode, b)
		}
	}
	run(prepare("GET", "/install"), 200, "mock apk")
	run(prepare("GET", "/control"), 403, "")
	run(prepare("GET", "/v1/tasks?summary=1"), 200, "/v1/tasks?summary=1")
	run(prepare("POST", "/v1/tasks"), 200, "/v1/tasks")
	run(prepare("PUT", "/v1/tasks"), 405, "")
	run(prepare("GET", "/v1/../control"), 400, "")
	r := prepare("GET", "/v1/tasks")
	r.Host = "not-home.example"
	run(r, 421, "")
	r = prepare("POST", "/v1/pair/claim")
	r.Header.Set("Origin", "https://example.org")
	run(r, 403, "")
	if count != 2 {
		t.Error("route escaped allowlist")
	}
}
func TestDeniedIdentity(t *testing.T) {
	gateway := handler(example, config{}, func(context.Context, string) (string, bool) { return "", false }, "")
	for _, name := range []string{"/install", "/v1/status", "/v1/pair/claim"} {
		r := httptest.NewRequest("GET", name, nil)
		r.Host = example
		w := httptest.NewRecorder()
		gateway.ServeHTTP(w, r)
		if w.Code != 403 {
			t.Error("missing peer denial")
		}
	}
}
func TestAuthURL(t *testing.T) {
	if !approvedURL("https://login.tailscale.com/a/test") {
		t.Error("official URL rejected")
	}
	for _, x := range []string{"https://login.tailscale.com.bad.example/a", "http://login.tailscale.com/a", "https://fake@login.tailscale.com/a", "https://example.org"} {
		if approvedURL(x) {
			t.Error("auth origin should not be accepted")
		}
	}
}
