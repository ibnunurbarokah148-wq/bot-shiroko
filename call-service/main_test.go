package main

import (
	"bytes"
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
)

func TestDownloadBytesRangeMultiChunk(t *testing.T) {
	const totalLen = (2 << 20) + 12345 // ~2.01 MiB -> 3 chunk requests
	payload := make([]byte, totalLen)
	for i := range payload {
		payload[i] = byte(i % 251)
	}

	var reqCount atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		reqCount.Add(1)
		rangeHdr := r.Header.Get("Range")
		if !strings.HasPrefix(rangeHdr, "bytes=") {
			t.Fatalf("expected Range header, got %q", rangeHdr)
		}
		parts := strings.Split(strings.TrimPrefix(rangeHdr, "bytes="), "-")
		if len(parts) != 2 {
			t.Fatalf("invalid Range header: %q", rangeHdr)
		}
		start, err := strconv.Atoi(parts[0])
		if err != nil {
			t.Fatalf("invalid start in Range: %v", err)
		}
		end, err := strconv.Atoi(parts[1])
		if err != nil {
			t.Fatalf("invalid end in Range: %v", err)
		}
		if end >= len(payload) {
			end = len(payload) - 1
		}
		w.Header().Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", start, end, len(payload)))
		w.Header().Set("Content-Length", strconv.Itoa(end-start+1))
		w.WriteHeader(http.StatusPartialContent)
		_, _ = w.Write(payload[start : end+1])
	}))
	defer srv.Close()

	got, err := downloadBytesRangeWithOptions(context.Background(), srv.URL+"/audio.m4a", 32<<20, 32, true)
	if err != nil {
		t.Fatalf("downloadBytesRangeWithOptions failed: %v", err)
	}
	if !bytes.Equal(got, payload) {
		t.Fatalf("payload mismatch: got %d bytes, want %d bytes", len(got), len(payload))
	}
	if reqCount.Load() != 3 {
		t.Fatalf("expected 3 chunk requests, got %d", reqCount.Load())
	}
}

func TestDownloadBytesRangeExceedsMaxBytes(t *testing.T) {
	const totalLen = 3 << 20
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Range", fmt.Sprintf("bytes 0-1048575/%d", totalLen))
		w.WriteHeader(http.StatusPartialContent)
		_, _ = w.Write(make([]byte, 1<<20))
	}))
	defer srv.Close()

	_, err := downloadBytesRangeWithOptions(context.Background(), srv.URL+"/big.m4a", 2<<20, 2, true)
	if err == nil {
		t.Fatal("expected size limit error, got nil")
	}
	if !strings.Contains(err.Error(), "batas 2 MB") {
		t.Fatalf("unexpected error: %v", err)
	}
}

func TestDownloadBytesRangeFallback200(t *testing.T) {
	payload := []byte("full-200-ok-audio-stream")
	var reqCount atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		reqCount.Add(1)
		w.Header().Set("Content-Length", strconv.Itoa(len(payload)))
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(payload)
	}))
	defer srv.Close()

	got, err := downloadBytesRangeWithOptions(context.Background(), srv.URL+"/audio.m4a", 1<<20, 1, true)
	if err != nil {
		t.Fatalf("downloadBytesRangeWithOptions failed: %v", err)
	}
	if !bytes.Equal(got, payload) {
		t.Fatalf("payload mismatch: got %q, want %q", got, payload)
	}
	if reqCount.Load() != 1 {
		t.Fatalf("expected 1 request for 200 OK fallback, got %d", reqCount.Load())
	}
}
