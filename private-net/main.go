package main

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"tailscale.com/tsnet"
)

type config struct {
	Port int
	Key  string
	Dir  string
}
type state struct {
	Phase   string
	Address string
	Login   string
}

var domainPattern = regexp.MustCompile("^[a-z0-9-]+[.][a-z0-9-]+[.]ts[.]net$")
var keyPattern = regexp.MustCompile("^[a-zA-Z0-9_-]{43}$")

func approvedURL(raw string) bool {
	u, e := url.Parse(raw)
	return e == nil && u.Scheme == "https" && u.User == nil && (u.Host == "login.tailscale.com" || u.Host == "controlplane.tailscale.com") && strings.HasPrefix(u.Path, "/")
}

type identity func(context.Context, string) (string, bool)

func handler(host string, c config, identify identity, apk string) http.Handler {
	backend := &url.URL{Scheme: "http", Host: fmt.Sprintf("127.0.0.1:%d", c.Port)}
	proxy := &httputil.ReverseProxy{
		Rewrite: func(r *httputil.ProxyRequest) {
			r.SetURL(backend)
			r.Out.Host = backend.Host
			r.Out.Header = make(http.Header)
			for _, key := range []string{"Authorization", "Content-Type"} {
				if v := r.In.Header.Get(key); v != "" {
					r.Out.Header.Set(key, v)
				}
			}
			r.Out.Header.Set("X-Suixing-Link", c.Key)
			r.Out.Header.Set("X-Suixing-Peer", r.In.Header.Get("X-Suixing-Peer"))
		},
		Transport:    &http.Transport{Proxy: nil, IdleConnTimeout: 15 * time.Second, ResponseHeaderTimeout: 55 * time.Second, MaxConnsPerHost: 12},
		ErrorLog:     log.New(io.Discard, "", 0),
		ErrorHandler: func(w http.ResponseWriter, _ *http.Request, _ error) { http.Error(w, "Bridge unavailable", 502) },
	}
	slots := make(chan struct{}, 12)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Cache-Control", "no-store")
		if r.Host != host && r.Host != host+":443" {
			http.Error(w, "Wrong destination", 421)
			return
		}
		if r.Method != "GET" && r.Method != "POST" && r.Method != "HEAD" {
			http.Error(w, "Method", 405)
			return
		}
		if r.URL.IsAbs() || r.URL.RawPath != "" || strings.Contains(r.URL.Path, "..") || strings.Contains(r.URL.Path, "//") || strings.Contains(r.URL.Path, "\\") {
			http.Error(w, "Bad request", 400)
			return
		}
		select {
		case slots <- struct{}{}:
			defer func() { <-slots }()
		default:
			http.Error(w, "Busy", 429)
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), 4*time.Second)
		peer, ok := identify(ctx, r.RemoteAddr)
		cancel()
		if !ok || peer == "" {
			http.Error(w, "Private device only", 403)
			return
		}
		if r.URL.Path == "/install" && (r.Method == "GET" || r.Method == "HEAD") {
			w.Header().Set("Content-Type", "application/vnd.android.package-archive")
			w.Header().Set("Content-Disposition", "attachment; filename=Suixing.apk")
			w.Header().Set("Content-Security-Policy", "default-src 'none'")
			http.ServeFile(w, r, apk)
			return
		}
		if !strings.HasPrefix(r.URL.Path, "/v1/") || r.Method == "HEAD" || r.Header.Get("Origin") != "" || r.Header.Get("Sec-Fetch-Site") != "" || r.Header.Get("Upgrade") != "" {
			http.Error(w, "App only", 403)
			return
		}
		r.Header.Set("X-Suixing-Peer", peer)
		r.Body = http.MaxBytesReader(w, r.Body, 12<<20)
		proxy.ServeHTTP(w, r)
	})
}

func main() {
	log.SetOutput(io.Discard)
	enc := json.NewEncoder(os.Stdout)
	var last state
	report := func(s state) {
		if last != s {
			_ = enc.Encode(s)
			last = s
		}
	}
	in := bufio.NewReader(os.Stdin)
	var c config
	line, err := in.ReadBytes('\n')
	if err != nil || json.Unmarshal(line, &c) != nil || c.Port < 1024 || c.Port > 65535 || !keyPattern.MatchString(c.Key) || !filepath.IsAbs(c.Dir) {
		report(state{Phase: "error"})
		return
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	power := newSleepGuard()
	go func() {
		sc := bufio.NewScanner(in)
		for sc.Scan() {
			power.enable.Store(sc.Text() == "stay-on")
		}
		cancel()
	}()
	quiet := func(string, ...any) {}
	s := &tsnet.Server{Dir: c.Dir, Hostname: "suixing-home", UserLogf: quiet, Logf: quiet}
	report(state{Phase: "starting"})
	lc, err := s.LocalClient()
	if err != nil {
		report(state{Phase: "unavailable"})
		return
	}
	defer s.Close()
	var web *http.Server
	var addr string
	var nextCert time.Time
	stop := func() {
		if web != nil {
			web.Close()
			web = nil
		}
		addr = ""
	}
	defer stop()
	ticker := time.NewTicker(3 * time.Second)
	defer ticker.Stop()
	for {
		power.tick(addr != "")
		current, done := context.WithTimeout(ctx, 6*time.Second)
		st, e := lc.StatusWithoutPeers(current)
		done()
		switch {
		case e != nil || st == nil:
			stop()
			report(state{Phase: "offline"})
		case st.BackendState == "NeedsLogin" || st.BackendState == "NoState":
			stop()
			if approvedURL(st.AuthURL) {
				report(state{Phase: "login", Login: st.AuthURL})
			} else {
				report(state{Phase: "connecting"})
			}
		case st.BackendState == "NeedsMachineAuth":
			stop()
			report(state{Phase: "approve"})
		case st.BackendState != "Running" || st.Self == nil || st.Self.UserID == 0:
			stop()
			report(state{Phase: "connecting"})
		case st.CurrentTailnet == nil || !st.CurrentTailnet.MagicDNSEnabled || len(st.CertDomains) == 0:
			stop()
			report(state{Phase: "dns"})
		default:
			name := strings.TrimSuffix(st.Self.DNSName, ".")
			if !domainPattern.MatchString(name) || name != st.CertDomains[0] {
				stop()
				report(state{Phase: "dns"})
			} else if name != addr || web == nil {
				stop()
				if time.Now().After(nextCert) {
					report(state{Phase: "certificate"})
					acme, finish := context.WithTimeout(ctx, 75*time.Second)
					_, _, err := lc.CertPair(acme, name)
					finish()
					if err != nil {
						nextCert = time.Now().Add(90 * time.Second)
						report(state{Phase: "certwait"})
					} else {
						ln, e := s.ListenTLS("tcp", ":443")
						if e != nil {
							report(state{Phase: "error"})
							return
						}
						owner := st.Self.UserID
						identify := func(cx context.Context, remote string) (string, bool) {
							p, e := lc.WhoIs(cx, remote)
							if e != nil || p == nil || p.Node == nil || p.UserProfile == nil || p.Node.User != owner || p.UserProfile.ID != owner || len(p.Node.Tags) > 0 {
								return "", false
							}
							return string(p.Node.StableID), true
						}
						exe, _ := os.Executable()
						apk := filepath.Join(filepath.Dir(exe), "随行助手.apk")
						web = &http.Server{Handler: handler(name, c, identify, apk), ReadHeaderTimeout: 8 * time.Second, ReadTimeout: 65 * time.Second, WriteTimeout: 110 * time.Second, IdleTimeout: 35 * time.Second, MaxHeaderBytes: 16384, ErrorLog: log.New(io.Discard, "", 0)}
						go func(h *http.Server, l net.Listener) {
							if err := h.Serve(l); err != nil && err != http.ErrServerClosed {
								cancel()
							}
						}(web, ln)
						addr = name
						report(state{Phase: "ready", Address: "https://" + name})
					}
				}
			}
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}
