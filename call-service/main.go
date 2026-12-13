package main

import (
	"bytes"
	"context"
	"crypto/subtle"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"image/png"
	"io"
	"math"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"

	meowcaller "github.com/purpshell/meowcaller"
	"github.com/rs/zerolog"
	qrcode "github.com/skip2/go-qrcode"
	"go.mau.fi/whatsmeow"
	"go.mau.fi/whatsmeow/proto/waCompanionReg"
	"go.mau.fi/whatsmeow/store"
	"go.mau.fi/whatsmeow/store/sqlstore"
	"go.mau.fi/whatsmeow/types"
	"go.mau.fi/whatsmeow/types/events"
	waLog "go.mau.fi/whatsmeow/util/log"
	"google.golang.org/protobuf/proto"

	_ "modernc.org/sqlite"
)

const (
	sampleRate        = 16000
	maxRequestBytes   = 8 << 20
	defaultListenAddr = "127.0.0.1:8787"
	defaultBridgeURL  = "http://127.0.0.1:8788/turn"
)

type config struct {
	listenAddr   string
	bridgeURL    string
	secret       string
	databasePath string
	pairMethod   string
	pairPhone    string
	pairDisplay  string
	ytdlpPath    string
	ytdlpCookies string
	ffmpegPath   string
	musicMaxMB   int
	musicMaxDur  time.Duration
	musicCallMax time.Duration
	turnSilence  time.Duration
	minSpeech    time.Duration
	maxTurn      time.Duration
	maxCall      time.Duration
}

type server struct {
	cfg    config
	ctx    context.Context
	wa     *whatsmeow.Client
	caller *meowcaller.Client
	log    zerolog.Logger

	mu           sync.Mutex
	active       *meowcaller.Call
	state        string
	peer         string
	startedAt    time.Time
	endReason    string
	ready        bool
	processing   bool
	musicOnly    bool
	pcm          []int16
	musicPlayer  *meowcaller.Player
	musicQueue   []musicItem
	pendingCalls []pendingMusicCall
	speechStart  int
	lastVoice    int
}

type statusResponse struct {
	Connected bool   `json:"connected"`
	LoggedIn  bool   `json:"loggedIn"`
	State     string `json:"state"`
	Peer      string `json:"peer,omitempty"`
}

type turnResponse struct {
	Transcript string `json:"transcript"`
	Reply      string `json:"reply"`
	Audio      string `json:"audio"`
	Format     string `json:"format"`
}

type musicItem struct {
	source meowcaller.AudioSource
	path   string
	format string
	url    string
}

type pendingMusicCall struct {
	target string
	item   musicItem
}

func main() {
	loadDotEnv()
	cfg, err := loadConfig()
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(2)
	}
	level := zerolog.WarnLevel
	if configured := strings.TrimSpace(os.Getenv("MEOW_LOG_LEVEL")); configured != "" {
		if parsed, parseErr := zerolog.ParseLevel(configured); parseErr == nil {
			level = parsed
		}
	}
	console := zerolog.ConsoleWriter{Out: os.Stderr, NoColor: true, TimeFormat: "15:04:05"}
	logger := zerolog.New(console).Level(level).With().Timestamp().Logger()
	ctx, stop := signal.NotifyContext(logger.WithContext(context.Background()), os.Interrupt, syscall.SIGTERM)
	defer stop()

	wa, caller, err := connect(ctx, cfg, logger)
	if err != nil {
		logger.Fatal().Err(err).Msg("WhatsApp call client gagal dimulai")
	}
	defer wa.Disconnect()

	s := &server{cfg: cfg, ctx: ctx, wa: wa, caller: caller, log: logger, state: "idle"}
	caller.OnIncomingCall(s.handleIncoming)

	httpServer := &http.Server{Addr: cfg.listenAddr, Handler: s.routes(), ReadHeaderTimeout: 5 * time.Second}
	go func() {
		logger.Info().Str("addr", cfg.listenAddr).Msg("call service API aktif")
		if err := httpServer.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			logger.Fatal().Err(err).Msg("call service API berhenti")
		}
	}()
	<-ctx.Done()
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = httpServer.Shutdown(shutdownCtx)
}

func defaultSessionPath() string {
	if executable, err := os.Executable(); err == nil {
		return filepath.Join(filepath.Dir(executable), "wa-voip.db")
	}
	return "wa-voip.db"
}

func loadConfig() (config, error) {
	secret := strings.TrimSpace(os.Getenv("CALL_SERVICE_SECRET"))
	if secret == "" {
		return config{}, errors.New("CALL_SERVICE_SECRET wajib diisi dan harus sama dengan service Node")
	}
	return config{
		listenAddr:   env("CALL_SERVICE_ADDR", defaultListenAddr),
		bridgeURL:    env("CALL_AI_BRIDGE_URL", defaultBridgeURL),
		secret:       secret,
		databasePath: env("CALL_SESSION_DB", defaultSessionPath()),
		pairMethod:   strings.ToLower(env("CALL_PAIRING_METHOD", "code")),
		pairPhone:    digits(env("CALL_PAIRING_PHONE", os.Getenv("WA_PHONE_NUMBER"))),
		pairDisplay:  env("CALL_PAIRING_DISPLAY_NAME", "Chrome (Linux)"),
		ytdlpPath:    env("CALL_YTDLP_PATH", "yt-dlp"),
		ytdlpCookies: env("CALL_YTDLP_COOKIES", ""),
		ffmpegPath:   env("CALL_FFMPEG_PATH", "ffmpeg"),
		musicMaxMB:   intEnv("CALL_MUSIC_MAX_MB", 32),
		musicMaxDur:  durationEnv("CALL_MUSIC_MAX_DURATION", 15*time.Minute),
		musicCallMax: durationEnv("CALL_MUSIC_MAX_CALL_DURATION", time.Hour),
		turnSilence:  durationEnv("CALL_TURN_SILENCE", 1200*time.Millisecond),
		minSpeech:    durationEnv("CALL_MIN_SPEECH", 700*time.Millisecond),
		maxTurn:      durationEnv("CALL_MAX_TURN", 15*time.Second),
		maxCall:      durationEnv("CALL_MAX_DURATION", 5*time.Minute),
	}, nil
}

func connect(ctx context.Context, cfg config, log zerolog.Logger) (*whatsmeow.Client, *meowcaller.Client, error) {
	store.DeviceProps.Os = proto.String("Shiroko AI Call")
	store.DeviceProps.PlatformType = waCompanionReg.DeviceProps_CHROME.Enum()
	dbPath, err := filepath.Abs(cfg.databasePath)
	if err != nil {
		return nil, nil, err
	}
	container, err := sqlstore.New(ctx, "sqlite", "file:"+dbPath+"?_pragma=foreign_keys(1)&_pragma=busy_timeout(5000)", waLog.Zerolog(log).Sub("db"))
	if err != nil {
		return nil, nil, fmt.Errorf("buka session DB: %w", err)
	}
	device, err := container.GetFirstDevice(ctx)
	if err != nil {
		return nil, nil, fmt.Errorf("baca session DB: %w", err)
	}
	wa := whatsmeow.NewClient(device, waLog.Zerolog(log).Sub("wa"))
	caller := meowcaller.NewClient(wa, meowcaller.WithLogger(log))
	needsPairing := wa.Store.ID == nil
	if needsPairing {
		qr, err := wa.GetQRChannel(ctx)
		if err != nil {
			return nil, nil, err
		}
		if err := wa.Connect(); err != nil {
			return nil, nil, err
		}
		if cfg.pairMethod == "code" {
			if cfg.pairPhone == "" {
				return nil, nil, errors.New("CALL_PAIRING_PHONE atau WA_PHONE_NUMBER wajib diisi untuk pairing code")
			}
			select {
			case event := <-qr:
				log.Info().Str("event", event.Event).Msg("pairing channel siap; QR diabaikan")
			case <-time.After(10 * time.Second):
				return nil, nil, errors.New("timeout menunggu pairing channel WhatsApp")
			case <-ctx.Done():
				return nil, nil, ctx.Err()
			}
			code, err := wa.PairPhone(ctx, cfg.pairPhone, false, whatsmeow.PairClientChrome, cfg.pairDisplay)
			if err != nil {
				return nil, nil, fmt.Errorf("buat pairing code: %w", err)
			}
			fmt.Fprintf(os.Stderr, "\nKODE PAIRING: %s\n\nCara pairing:\nWhatsApp -> Perangkat tertaut -> Tautkan perangkat\n-> Tautkan dengan nomor telepon\n-> Masukkan kode di atas\n\n", code)
		} else {
			for event := range qr {
				if event.Event == "code" {
					path := env("CALL_QR_PATH", "pairing-qr.png")
					if err := writeQR(event.Code, path); err != nil {
						log.Error().Err(err).Msg("gagal menulis QR")
					} else {
						log.Warn().Str("path", path).Msg("scan QR ini dari WhatsApp > Perangkat tertaut")
					}
				} else {
					log.Info().Str("event", event.Event).Msg("pairing event")
				}
			}
		}
	} else if err := wa.Connect(); err != nil {
		return nil, nil, err
	}
	if err := waitReady(ctx, wa, 60*time.Second); err != nil {
		return nil, nil, err
	}
	if wa.Store.PushName == "" {
		wa.Store.PushName = "Shiroko AI Call"
	}
	if err := wa.SendPresence(ctx, types.PresenceAvailable); err != nil {
		log.Warn().Err(err).Msg("presence gagal")
	}
	_ = os.Remove(env("CALL_QR_PATH", "pairing-qr.png"))
	if needsPairing {
		log.Warn().Msg("PAIRING BERHASIL - call service siap digunakan")
	} else {
		log.Warn().Msg("CALL SERVICE SIAP DIGUNAKAN")
	}
	return wa, caller, nil
}

func waitReady(ctx context.Context, wa *whatsmeow.Client, timeout time.Duration) error {
	ready := make(chan struct{}, 2)
	id := wa.AddEventHandler(func(evt any) {
		if _, ok := evt.(*events.Connected); ok {
			select {
			case ready <- struct{}{}:
			default:
			}
		}
	})
	defer wa.RemoveEventHandler(id)
	timer := time.NewTimer(timeout)
	defer timer.Stop()
	for !(wa.IsConnected() && wa.IsLoggedIn()) {
		select {
		case <-ready:
		case <-timer.C:
			return errors.New("timeout menunggu koneksi WhatsApp")
		case <-ctx.Done():
			return ctx.Err()
		}
	}
	return nil
}

func writeQR(code, path string) error {
	if parent := filepath.Dir(path); parent != "." {
		if err := os.MkdirAll(parent, 0700); err != nil {
			return err
		}
	}
	pngBytes, err := qrcode.Encode(code, qrcode.Medium, 512)
	if err != nil {
		return err
	}
	if _, err := png.Decode(bytes.NewReader(pngBytes)); err != nil {
		return err
	}
	return os.WriteFile(path, pngBytes, 0600)
}

func (s *server) routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /health", s.auth(func(w http.ResponseWriter, _ *http.Request) { writeJSON(w, http.StatusOK, map[string]bool{"ok": true}) }))
	mux.HandleFunc("GET /status", s.auth(s.statusHandler))
	mux.HandleFunc("POST /call", s.auth(s.callHandler))
	mux.HandleFunc("POST /call/music", s.auth(s.musicCallHandler))
	mux.HandleFunc("POST /hangup", s.auth(s.hangupHandler))
	mux.HandleFunc("POST /music/play", s.auth(s.musicPlayHandler))
	mux.HandleFunc("POST /music/pause", s.auth(s.musicPauseHandler))
	mux.HandleFunc("POST /music/resume", s.auth(s.musicResumeHandler))
	mux.HandleFunc("POST /music/skip", s.auth(s.musicSkipHandler))
	mux.HandleFunc("POST /music/stop", s.auth(s.musicStopHandler))
	mux.HandleFunc("GET /music/queue", s.auth(s.musicQueueHandler))
	return http.MaxBytesHandler(mux, maxRequestBytes)
}

func (s *server) auth(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		given := r.Header.Get("x-call-secret")
		if len(given) != len(s.cfg.secret) || subtle.ConstantTimeCompare([]byte(given), []byte(s.cfg.secret)) != 1 {
			writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
			return
		}
		next(w, r)
	}
}

func (s *server) statusHandler(w http.ResponseWriter, _ *http.Request) {
	s.mu.Lock()
	state, peer := s.state, s.peer
	s.mu.Unlock()
	writeJSON(w, http.StatusOK, statusResponse{Connected: s.wa.IsConnected(), LoggedIn: s.wa.IsLoggedIn(), State: state, Peer: peer})
}

func (s *server) callHandler(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Target string `json:"target"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "JSON tidak valid"})
		return
	}
	target := digits(req.Target)
	if target == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "target tidak valid"})
		return
	}
	s.mu.Lock()
	busy := s.active != nil
	s.mu.Unlock()
	if busy {
		writeJSON(w, http.StatusConflict, map[string]string{"error": "masih ada panggilan aktif"})
		return
	}
	call, err := s.caller.Call(r.Context(), "+"+target)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": err.Error()})
		return
	}
	s.attach(call, target, "ringing")
	writeJSON(w, http.StatusAccepted, map[string]string{"state": "ringing", "peer": target})
}

func (s *server) hangupHandler(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Peer string `json:"peer"`
	}
	if r.Body != nil {
		_ = json.NewDecoder(r.Body).Decode(&req)
	}
	reqPeer := digits(req.Peer)
	s.mu.Lock()
	call := s.active
	if call != nil && reqPeer != "" && s.peer != "" && s.peer != reqPeer {
		s.mu.Unlock()
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "kamu tidak sedang dalam panggilan aktif ini"})
		return
	}
	if call != nil {
		s.endReason = "local_hangup"
	}
	s.mu.Unlock()
	if call != nil {
		_ = call.Hangup()
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *server) musicCallHandler(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Target string `json:"target"`
		URL    string `json:"url"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "JSON tidak valid"})
		return
	}
	target := digits(req.Target)
	if target == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "target tidak valid"})
		return
	}
	item, err := s.downloadMusic(r.Context(), req.URL)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}
	s.mu.Lock()
	if s.active != nil {
		if s.peer != target {
			s.pendingCalls = append(s.pendingCalls, pendingMusicCall{target: target, item: item})
			position := len(s.pendingCalls)
			s.mu.Unlock()
			writeJSON(w, http.StatusAccepted, map[string]any{"state": "queued_call", "position": position})
			return
		}
		s.musicOnly = true
		s.musicQueue = append(s.musicQueue, item)
		position := len(s.musicQueue)
		if s.musicPlayer == nil && s.ready {
			s.startNextMusicLocked()
			position = 0
		}
		s.mu.Unlock()
		writeJSON(w, http.StatusAccepted, map[string]any{"state": "active", "position": position})
		return
	}
	s.mu.Unlock()
	call, err := s.caller.Call(r.Context(), "+"+target)
	if err != nil {
		_ = item.source.Close()
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": err.Error()})
		return
	}
	s.mu.Lock()
	s.musicOnly = true
	s.musicQueue = append(s.musicQueue, item)
	s.mu.Unlock()
	s.attach(call, target, "ringing")
	writeJSON(w, http.StatusAccepted, map[string]any{"state": "ringing", "position": 0})
}

func (s *server) startPendingMusicCall() {
	s.mu.Lock()
	if s.active != nil || len(s.pendingCalls) == 0 {
		s.mu.Unlock()
		return
	}
	next := s.pendingCalls[0]
	s.pendingCalls = s.pendingCalls[1:]
	s.mu.Unlock()
	call, err := s.caller.Call(s.ctx, "+"+next.target)
	if err != nil {
		_ = next.item.source.Close()
		s.log.Warn().Err(err).Str("peer", next.target).Msg("queued music call failed")
		go s.startPendingMusicCall()
		return
	}
	s.mu.Lock()
	s.musicOnly = true
	s.musicQueue = append(s.musicQueue, next.item)
	s.mu.Unlock()
	s.attach(call, next.target, "ringing")
}

func (s *server) musicPlayHandler(w http.ResponseWriter, r *http.Request) {
	var req struct {
		URL string `json:"url"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "JSON tidak valid"})
		return
	}
	item, err := s.downloadMusic(r.Context(), req.URL)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}
	s.mu.Lock()
	if s.active == nil || !s.ready {
		s.mu.Unlock()
		_ = item.source.Close()
		writeJSON(w, http.StatusConflict, map[string]string{"error": "tidak ada call aktif"})
		return
	}
	s.musicQueue = append(s.musicQueue, item)
	position := len(s.musicQueue)
	if s.musicPlayer == nil {
		s.startNextMusicLocked()
		position = 0
	}
	s.mu.Unlock()
	writeJSON(w, http.StatusAccepted, map[string]any{"ok": true, "position": position, "url": req.URL})
}

func (s *server) musicPauseHandler(w http.ResponseWriter, _ *http.Request) {
	// Music control is routed through the local secret and the active call owner is
	// checked by the Node command layer.
	s.mu.Lock()
	player := s.musicPlayer
	s.mu.Unlock()
	if player == nil {
		writeJSON(w, http.StatusConflict, map[string]string{"error": "tidak ada musik yang sedang diputar"})
		return
	}
	player.Pause()
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *server) musicResumeHandler(w http.ResponseWriter, _ *http.Request) {
	s.mu.Lock()
	player := s.musicPlayer
	s.mu.Unlock()
	if player == nil {
		writeJSON(w, http.StatusConflict, map[string]string{"error": "tidak ada musik yang sedang diputar"})
		return
	}
	player.Resume()
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *server) musicSkipHandler(w http.ResponseWriter, _ *http.Request) {
	s.mu.Lock()
	player := s.musicPlayer
	if player == nil {
		s.mu.Unlock()
		writeJSON(w, http.StatusConflict, map[string]string{"error": "tidak ada musik yang sedang diputar"})
		return
	}
	s.musicPlayer = nil
	player.Stop()
	s.startNextMusicLocked()
	s.mu.Unlock()
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *server) musicStopHandler(w http.ResponseWriter, _ *http.Request) {
	s.mu.Lock()
	player := s.musicPlayer
	queued := s.musicQueue
	s.musicQueue = nil
	s.mu.Unlock()
	if player != nil {
		player.Stop()
	}
	for _, item := range queued {
		_ = item.source.Close()
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *server) musicQueueHandler(w http.ResponseWriter, _ *http.Request) {
	s.mu.Lock()
	playing := s.musicPlayer != nil
	count := len(s.musicQueue)
	s.mu.Unlock()
	writeJSON(w, http.StatusOK, map[string]any{"playing": playing, "queued": count})
}

func (s *server) downloadMusic(ctx context.Context, rawURL string) (musicItem, error) {
	parsed, err := url.Parse(strings.TrimSpace(rawURL))
	if err != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") || parsed.Host == "" {
		return musicItem{}, errors.New("URL musik harus berupa http/https yang valid")
	}
	// Musik tetap boleh berasal dari URL publik mana pun, tetapi service tidak
	// boleh dipakai sebagai proxy menuju localhost/private network/metadata API.
	if err := rejectPrivateURL(ctx, parsed); err != nil {
		return musicItem{}, err
	}
	if isYouTubeHost(parsed.Hostname()) {
		return s.downloadYouTube(ctx, parsed.String())
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, parsed.String(), nil)
	if err != nil {
		return musicItem{}, err
	}
	request.Header.Set("User-Agent", "ShirokoCall/1.0")
	client := &http.Client{
		Timeout: 60 * time.Second,
		CheckRedirect: func(req *http.Request, _ []*http.Request) error {
			if err := rejectPrivateURL(req.Context(), req.URL); err != nil {
				return err
			}
			if len(req.URL.String()) > 2048 {
				return errors.New("redirect URL terlalu panjang")
			}
			return nil
		},
	}
	response, err := client.Do(request)
	if err != nil {
		return musicItem{}, fmt.Errorf("download musik gagal: %w", err)
	}
	defer response.Body.Close()
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return musicItem{}, fmt.Errorf("download musik HTTP %d", response.StatusCode)
	}
	maxBytes := int64(s.cfg.musicMaxMB) << 20
	if response.ContentLength > maxBytes {
		return musicItem{}, fmt.Errorf("file musik terlalu besar; batas %d MB", s.cfg.musicMaxMB)
	}
	data, err := io.ReadAll(io.LimitReader(response.Body, maxBytes+1))
	if err != nil {
		return musicItem{}, err
	}
	if int64(len(data)) > maxBytes {
		return musicItem{}, fmt.Errorf("file musik terlalu besar; batas %d MB", s.cfg.musicMaxMB)
	}
	ext := strings.ToLower(filepath.Ext(parsed.Path))
	if ext != ".mp3" && ext != ".wav" && ext != ".opus" {
		return musicItem{}, errors.New("URL harus berakhiran .mp3, .wav, atau .opus")
	}
	path := filepath.Join(os.TempDir(), fmt.Sprintf("shiroko-music-%d%s", time.Now().UnixNano(), ext))
	if err := os.WriteFile(path, data, 0600); err != nil {
		return musicItem{}, err
	}
	var source meowcaller.AudioSource
	switch ext {
	case ".mp3":
		source, err = meowcaller.MP3File(path)
	case ".wav":
		source, err = meowcaller.WAVFile(path)
	case ".opus":
		source, err = meowcaller.OpusFile(path)
	}
	if err != nil {
		_ = os.Remove(path)
		return musicItem{}, fmt.Errorf("decode musik gagal: %w", err)
	}
	return musicItem{source: &removeOnCloseSource{AudioSource: source, path: path}, path: path, format: strings.TrimPrefix(ext, "."), url: parsed.String()}, nil
}

func rejectPrivateURL(ctx context.Context, parsed *url.URL) error {
	host := strings.TrimSpace(parsed.Hostname())
	if host == "" {
		return errors.New("host URL tidak valid")
	}
	if strings.EqualFold(host, "localhost") || strings.HasSuffix(strings.ToLower(host), ".localhost") ||
		strings.EqualFold(host, "metadata.google.internal") || strings.EqualFold(host, "metadata") {
		return errors.New("URL menuju host internal tidak diizinkan")
	}
	ips, err := net.DefaultResolver.LookupIP(ctx, "ip", host)
	if err != nil || len(ips) == 0 {
		return errors.New("host URL tidak dapat di-resolve")
	}
	for _, ip := range ips {
		if ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() || ip.IsUnspecified() || ip.IsMulticast() {
			return errors.New("URL menuju jaringan internal tidak diizinkan")
		}
	}
	return nil
}

func isYouTubeHost(host string) bool {
	host = strings.ToLower(strings.TrimPrefix(host, "www."))
	return host == "youtu.be" || host == "youtube.com" || strings.HasSuffix(host, ".youtube.com") || host == "music.youtube.com"
}

func normalizeYouTubeURL(rawURL string) (string, error) {
	parsed, err := url.Parse(strings.TrimSpace(rawURL))
	if err != nil || !isYouTubeHost(parsed.Hostname()) {
		return "", errors.New("URL bukan YouTube yang valid")
	}
	host := strings.ToLower(parsed.Hostname())
	pathParts := strings.Split(strings.Trim(parsed.Path, "/"), "/")
	videoID := parsed.Query().Get("v")
	if host == "youtu.be" && len(pathParts) > 0 {
		videoID = pathParts[0]
	}
	if videoID == "" && len(pathParts) >= 2 && (pathParts[0] == "shorts" || pathParts[0] == "live" || pathParts[0] == "embed" || pathParts[0] == "share") {
		videoID = pathParts[1]
	}
	videoID = strings.TrimSpace(videoID)
	if videoID == "" || !regexp.MustCompile(`^[A-Za-z0-9_-]{6,20}$`).MatchString(videoID) {
		return "", errors.New("video ID YouTube tidak ditemukan dari link shared")
	}
	return "https://www.youtube.com/watch?v=" + url.QueryEscape(videoID), nil
}

func (s *server) downloadYouTube(ctx context.Context, rawURL string) (musicItem, error) {
	canonicalURL, err := normalizeYouTubeURL(rawURL)
	if err != nil {
		return musicItem{}, err
	}
	item, ytErr := s.downloadYouTubeWithYtDlp(ctx, canonicalURL)
	if ytErr == nil {
		return item, nil
	}
	s.log.Warn().Err(ytErr).Msg("yt-dlp gagal; mencoba fallback API YouTube")
	item, apiErr := s.downloadYouTubeViaAPI(ctx, canonicalURL)
	if apiErr == nil {
		return item, nil
	}
	return musicItem{}, fmt.Errorf("%v; fallback API: %v", ytErr, apiErr)
}

func (s *server) downloadYouTubeWithYtDlp(ctx context.Context, canonicalURL string) (musicItem, error) {
	if _, err := exec.LookPath(s.cfg.ytdlpPath); err != nil {
		return musicItem{}, fmt.Errorf("yt-dlp tidak ditemukan di %q; install dengan: pip install -U yt-dlp", s.cfg.ytdlpPath)
	}
	dir, err := youtubeTempDir(s.cfg.ytdlpPath)
	if err != nil {
		return musicItem{}, err
	}
	defer os.RemoveAll(dir)
	output := filepath.Join(dir, "audio.%(ext)s")
	commandCtx, cancel := context.WithTimeout(ctx, 45*time.Second)
	defer cancel()
	args := []string{
		"--no-playlist", "--no-warnings", "--no-progress", "--restrict-filenames",
		"--format", "bestaudio/best", "--extract-audio", "--audio-format", "wav", "--audio-quality", "0",
		"--ffmpeg-location", s.cfg.ffmpegPath,
		"--match-filter", fmt.Sprintf("duration <= %d", int(s.cfg.musicMaxDur.Seconds())),
		"--max-filesize", fmt.Sprintf("%dM", s.cfg.musicMaxMB),
		"--print", "after_move:filepath",
	}
	if nodePath, lookErr := exec.LookPath("node"); lookErr == nil {
		args = append(args, "--js-runtimes", "node:"+nodePath)
	}
	if s.cfg.ytdlpCookies != "" && fileExists(s.cfg.ytdlpCookies) {
		args = append(args, "--cookies", s.cfg.ytdlpCookies)
	}
	args = append(args, "--output", output, canonicalURL)
	result := exec.CommandContext(commandCtx, s.cfg.ytdlpPath, args...)
	result.Dir = dir
	var stdout, stderr bytes.Buffer
	result.Stdout = &stdout
	result.Stderr = &stderr
	err = result.Run()
	if err != nil {
		if errors.Is(commandCtx.Err(), context.DeadlineExceeded) {
			return musicItem{}, errors.New("download YouTube timeout")
		}
		message := strings.TrimSpace(stderr.String())
		if len(message) > 300 {
			message = message[len(message)-300:]
		}
		return musicItem{}, fmt.Errorf("download YouTube gagal: %s", message)
	}
	var downloaded string
	for _, line := range strings.Split(stdout.String(), "\n") {
		line = strings.TrimSpace(line)
		if line != "" && filepath.IsAbs(line) && fileExists(line) {
			downloaded = line
		}
	}
	if downloaded == "" {
		entries, readErr := os.ReadDir(dir)
		if readErr != nil {
			return musicItem{}, readErr
		}
		for _, entry := range entries {
			ext := strings.ToLower(filepath.Ext(entry.Name()))
			if ext == ".mp3" || ext == ".wav" || ext == ".opus" || ext == ".webm" || ext == ".m4a" {
				downloaded = filepath.Join(dir, entry.Name())
				break
			}
		}
	}
	if downloaded == "" {
		if strings.Contains(strings.ToLower(stderr.String()), "duration") || strings.Contains(strings.ToLower(stderr.String()), "match filter") {
			return musicItem{}, fmt.Errorf("video ditolak karena durasi melebihi batas %s", s.cfg.musicMaxDur)
		}
		return musicItem{}, fmt.Errorf("yt-dlp tidak menghasilkan file audio (stdout=%q)", strings.TrimSpace(stdout.String()))
	}
	path := filepath.Join(os.TempDir(), fmt.Sprintf("shiroko-youtube-%d.wav", time.Now().UnixNano()))
	convertCtx, cancelConvert := context.WithTimeout(ctx, 90*time.Second)
	defer cancelConvert()
	if err := convertAudioFile(convertCtx, s.cfg.ffmpegPath, downloaded, path); err != nil {
		return musicItem{}, fmt.Errorf("konversi audio YouTube gagal: %w", err)
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return musicItem{}, err
	}
	if int64(len(data)) > int64(s.cfg.musicMaxMB)<<20 {
		return musicItem{}, fmt.Errorf("hasil YouTube terlalu besar; batas %d MB", s.cfg.musicMaxMB)
	}
	if err := os.WriteFile(path, data, 0600); err != nil {
		return musicItem{}, err
	}
	source, err := meowcaller.WAVFile(path)
	if err != nil {
		_ = os.Remove(path)
		return musicItem{}, fmt.Errorf("decode YouTube gagal: %w", err)
	}
	return musicItem{source: &removeOnCloseSource{AudioSource: source, path: path}, path: path, format: "wav", url: canonicalURL}, nil
}

// downloadYouTubeViaAPI dipakai sebagai fallback saat yt-dlp diblokir YouTube
// (mis. "Sign in to confirm you're not a bot" dari IP server).
func (s *server) downloadYouTubeViaAPI(ctx context.Context, canonicalURL string) (musicItem, error) {
	apiCtx, cancelAPI := context.WithTimeout(ctx, 45*time.Second)
	defer cancelAPI()
	apiURL := "https://my.izuka-api.xyz/api/downloader/ytmp4?url=" + url.QueryEscape(canonicalURL)
	req, err := http.NewRequestWithContext(apiCtx, http.MethodGet, apiURL, nil)
	if err != nil {
		return musicItem{}, err
	}
	req.Header.Set("User-Agent", "ShirokoCall/1.0")
	response, err := (&http.Client{Timeout: 45 * time.Second}).Do(req)
	if err != nil {
		return musicItem{}, fmt.Errorf("API YouTube tidak dapat dihubungi: %w", err)
	}
	defer response.Body.Close()
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return musicItem{}, fmt.Errorf("API YouTube HTTP %d", response.StatusCode)
	}
	var payload struct {
		Status bool `json:"status"`
		Result struct {
			Data struct {
				Duration string `json:"duration"`
				Medias   []struct {
					Format string `json:"format"`
					Locked bool   `json:"locked"`
					URL    string `json:"url"`
				} `json:"medias"`
			} `json:"data"`
		} `json:"result"`
	}
	if err := json.NewDecoder(io.LimitReader(response.Body, 4<<20)).Decode(&payload); err != nil {
		return musicItem{}, fmt.Errorf("respons API YouTube tidak valid: %w", err)
	}
	if !payload.Status {
		return musicItem{}, errors.New("API YouTube menolak permintaan")
	}
	if seconds, err := strconv.Atoi(strings.TrimSpace(payload.Result.Data.Duration)); err == nil && seconds > int(s.cfg.musicMaxDur.Seconds()) {
		return musicItem{}, fmt.Errorf("video ditolak karena durasi melebihi batas %s", s.cfg.musicMaxDur)
	}
	audioURL := ""
	audioExt := ".m4a"
	for _, ext := range []string{".m4a", ".weba", ".opus", ".mp3"} {
		for _, media := range payload.Result.Data.Medias {
			if media.Locked || media.URL == "" {
				continue
			}
			if strings.Contains(strings.ToLower(media.Format), ext) {
				audioURL = media.URL
				audioExt = ext
				break
			}
		}
		if audioURL != "" {
			break
		}
	}
	if audioURL == "" {
		return musicItem{}, errors.New("API YouTube tidak menyediakan audio")
	}
	maxBytes := int64(s.cfg.musicMaxMB) << 20
	downloadCtx, cancelDownload := context.WithTimeout(ctx, 90*time.Second)
	defer cancelDownload()
	data, err := s.downloadBytesRange(downloadCtx, audioURL, maxBytes)
	if err != nil {
		return musicItem{}, err
	}
	inputPath := filepath.Join(os.TempDir(), fmt.Sprintf("shiroko-youtube-api-%d%s", time.Now().UnixNano(), audioExt))
	if err := os.WriteFile(inputPath, data, 0600); err != nil {
		return musicItem{}, err
	}
	defer os.Remove(inputPath)
	outputPath := filepath.Join(os.TempDir(), fmt.Sprintf("shiroko-youtube-api-%d.wav", time.Now().UnixNano()))
	convertCtx, cancelConvert := context.WithTimeout(ctx, 90*time.Second)
	defer cancelConvert()
	if err := convertAudioFile(convertCtx, s.cfg.ffmpegPath, inputPath, outputPath); err != nil {
		_ = os.Remove(outputPath)
		return musicItem{}, fmt.Errorf("konversi audio YouTube gagal: %w", err)
	}
	source, err := meowcaller.WAVFile(outputPath)
	if err != nil {
		_ = os.Remove(outputPath)
		return musicItem{}, fmt.Errorf("decode YouTube gagal: %w", err)
	}
	return musicItem{source: &removeOnCloseSource{AudioSource: source, path: outputPath}, path: outputPath, format: "wav", url: canonicalURL}, nil
}

// downloadBytesRange mengunduh audio secara bertahap dengan header Range per 1 MiB
// untuk menghindari throttling bandwidth (~32 KB/s) dari server googlevideo.
func (s *server) downloadBytesRange(ctx context.Context, rawURL string, maxBytes int64) ([]byte, error) {
	return downloadBytesRangeWithOptions(ctx, rawURL, maxBytes, s.cfg.musicMaxMB, false)
}

func downloadBytesRangeWithOptions(ctx context.Context, rawURL string, maxBytes int64, maxMB int, skipPrivateCheck bool) ([]byte, error) {
	parsed, err := url.Parse(rawURL)
	if err != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") || parsed.Host == "" {
		return nil, errors.New("URL audio YouTube tidak valid")
	}
	if !skipPrivateCheck {
		if err := rejectPrivateURL(ctx, parsed); err != nil {
			return nil, err
		}
	}
	client := &http.Client{
		Timeout: 30 * time.Second,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) >= 10 {
				return errors.New("terlalu banyak redirect")
			}
			if !skipPrivateCheck {
				if err := rejectPrivateURL(req.Context(), req.URL); err != nil {
					return err
				}
			}
			if len(req.URL.String()) > 2048 {
				return errors.New("redirect URL terlalu panjang")
			}
			return nil
		},
	}
	const chunkSize int64 = 1 << 20
	var buf bytes.Buffer
	var offset int64
	var totalSize int64
	for {
		end := offset + chunkSize - 1
		if totalSize > 0 && end >= totalSize {
			end = totalSize - 1
		}
		if maxBytes > 0 && offset+chunkSize > maxBytes {
			// Tetap minta hingga maxBytes agar tidak memicu false limit jika ternyata file pas di batas
			if end >= maxBytes {
				end = maxBytes
			}
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
		if err != nil {
			return nil, err
		}
		req.Header.Set("User-Agent", "ShirokoCall/1.0")
		req.Header.Set("Range", fmt.Sprintf("bytes=%d-%d", offset, end))
		resp, err := client.Do(req)
		if err != nil {
			return nil, fmt.Errorf("download audio YouTube gagal: %w", err)
		}
		if resp.StatusCode == http.StatusPartialContent {
			if total, ok := parseContentRangeTotal(resp.Header.Get("Content-Range")); ok && total > 0 {
				totalSize = total
				if totalSize > maxBytes {
					resp.Body.Close()
					return nil, fmt.Errorf("file musik terlalu besar; batas %d MB", maxMB)
				}
			}
			remaining := maxBytes - int64(buf.Len())
			chunk, readErr := io.ReadAll(io.LimitReader(resp.Body, remaining+1))
			resp.Body.Close()
			if readErr != nil {
				return nil, fmt.Errorf("download audio YouTube gagal: %w", readErr)
			}
			if int64(len(chunk)) > remaining {
				return nil, fmt.Errorf("file musik terlalu besar; batas %d MB", maxMB)
			}
			buf.Write(chunk)
			offset += int64(len(chunk))
			if (totalSize > 0 && offset >= totalSize) || len(chunk) == 0 || (totalSize == 0 && int64(len(chunk)) < chunkSize) {
				break
			}
			continue
		}
		if resp.StatusCode == http.StatusOK && offset == 0 {
			if resp.ContentLength > maxBytes {
				resp.Body.Close()
				return nil, fmt.Errorf("file musik terlalu besar; batas %d MB", maxMB)
			}
			data, readErr := io.ReadAll(io.LimitReader(resp.Body, maxBytes+1))
			resp.Body.Close()
			if readErr != nil {
				return nil, fmt.Errorf("download audio YouTube gagal: %w", readErr)
			}
			if int64(len(data)) > maxBytes {
				return nil, fmt.Errorf("file musik terlalu besar; batas %d MB", maxMB)
			}
			buf.Write(data)
			break
		}
		if resp.StatusCode == http.StatusRequestedRangeNotSatisfiable && offset > 0 {
			resp.Body.Close()
			break
		}
		resp.Body.Close()
		return nil, fmt.Errorf("download audio YouTube HTTP %d", resp.StatusCode)
	}
	if buf.Len() == 0 {
		return nil, errors.New("audio YouTube kosong")
	}
	return buf.Bytes(), nil
}

func parseContentRangeTotal(header string) (int64, bool) {
	_, rest, ok := strings.Cut(strings.TrimSpace(header), "/")
	if !ok {
		return 0, false
	}
	rest = strings.TrimSpace(rest)
	if rest == "" || rest == "*" {
		return 0, false
	}
	total, err := strconv.ParseInt(rest, 10, 64)
	if err != nil || total <= 0 {
		return 0, false
	}
	return total, true
}

func youtubeTempDir(ytdlpPath string) (string, error) {
	// Snap applications have a private /tmp. Use its shared home directory so
	// yt-dlp and the Go process can access the same downloaded file.
	if strings.HasPrefix(filepath.Clean(ytdlpPath), "/snap/bin/") {
		home, err := os.UserHomeDir()
		if err != nil {
			return "", err
		}
		// /snap/bin/yt-dlp is a launcher; the snap name is yt-dlp.
		sharedDir := filepath.Join(home, "snap", "yt-dlp", "common")
		if err := os.MkdirAll(sharedDir, 0700); err != nil {
			return "", err
		}
		return os.MkdirTemp(sharedDir, "shiroko-youtube-")
	}
	return os.MkdirTemp("", "shiroko-youtube-")
}

func fileExists(path string) bool {
	info, err := os.Stat(path)
	return err == nil && !info.IsDir()
}

func convertAudioFile(ctx context.Context, ffmpegPath, input, output string) error {
	if _, err := exec.LookPath(ffmpegPath); err != nil {
		return fmt.Errorf("ffmpeg tidak ditemukan di %q", ffmpegPath)
	}
	command := exec.CommandContext(ctx, ffmpegPath,
		"-y", "-i", input,
		"-af", "loudnorm=I=-16:TP=-1.5:LRA=11,alimiter=limit=0.95:attack=5:release=50",
		"-ac", "1", "-ar", "16000", "-sample_fmt", "s16", "-f", "wav", output,
	)
	log, err := command.CombinedOutput()
	if err != nil {
		if ctxErr := ctx.Err(); ctxErr != nil {
			return fmt.Errorf("ffmpeg dihentikan: %w", ctxErr)
		}
		message := strings.TrimSpace(string(log))
		if len(message) > 600 {
			message = message[len(message)-600:]
		}
		if message == "" {
			return err
		}
		return fmt.Errorf("%v: %s", err, message)
	}
	return nil
}

func (s *server) startNextMusicLocked() {
	if len(s.musicQueue) == 0 || s.active == nil {
		s.musicPlayer = nil
		return
	}
	item := s.musicQueue[0]
	s.musicQueue = s.musicQueue[1:]
	player := meowcaller.NewPlayer()
	s.musicPlayer = player
	player.OnFinish(func() {
		s.mu.Lock()
		if s.musicPlayer == player {
			s.musicPlayer = nil
			s.startNextMusicLocked()
		}
		s.mu.Unlock()
	})
	player.Play(item.source)
	call := s.active
	call.Subscribe(player)
}

func (s *server) handleIncoming(call *meowcaller.Call) {
	peerJID := call.Peer()
	if peerJID.Server == types.GroupServer {
		s.log.Warn().Str("peer", peerJID.String()).Msg("incoming call ditolak: panggilan grup tidak didukung")
		_ = call.Reject()
		return
	}
	peer := s.peerNumber(peerJID)
	if peer == "" {
		s.log.Warn().Str("peer", peerJID.String()).Msg("incoming call ditolak: nomor peer tidak valid")
		_ = call.Reject()
		return
	}
	s.mu.Lock()
	busy := s.active != nil
	s.mu.Unlock()
	if busy {
		_ = call.Reject()
		return
	}
	if err := call.Answer(); err != nil {
		s.log.Error().Err(err).Msg("gagal menjawab panggilan")
		return
	}
	s.attach(call, peer, "active")
}

func (s *server) attach(call *meowcaller.Call, peer, state string) {
	s.mu.Lock()
	s.active, s.peer, s.state, s.startedAt = call, peer, state, time.Now()
	s.endReason = ""
	s.ready, s.processing, s.pcm = false, false, nil
	s.speechStart, s.lastVoice = -1, -1
	s.mu.Unlock()

	call.Receive(meowcaller.SinkFunc(func(frame []float32) { s.receiveFrame(call, frame) }))
	call.OnReady(func() {
		s.mu.Lock()
		if s.active == call {
			s.ready, s.state = true, "active"
			if s.musicOnly && s.musicPlayer == nil {
				s.startNextMusicLocked()
			}
		}
		s.mu.Unlock()
	})
	call.OnEnd(func(reason string) { s.finish(call, reason) })
	call.OnStateChange(func(phase meowcaller.CallPhase) {
		s.log.Info().Int("phase", int(phase)).Str("peer", peer).Msg("call state")
	})
	go func() {
		s.mu.Lock()
		callDuration := s.cfg.maxCall
		if s.musicOnly {
			callDuration = s.cfg.musicCallMax
		}
		s.mu.Unlock()
		timer := time.NewTimer(callDuration)
		defer timer.Stop()
		select {
		case <-timer.C:
			s.mu.Lock()
			active := s.active == call
			if active {
				s.endReason = "timeout"
			}
			s.mu.Unlock()
			if active {
				_ = call.Hangup()
			}
		case <-s.ctx.Done():
		}
	}()
}

func (s *server) receiveFrame(call *meowcaller.Call, frame []float32) {
	s.mu.Lock()
	if s.active != call || !s.ready || s.processing || s.musicOnly {
		s.mu.Unlock()
		return
	}
	voice := frameRMS(frame) >= 0.012
	if s.speechStart < 0 && !voice {
		s.mu.Unlock()
		return
	}
	if s.speechStart < 0 {
		s.speechStart = len(s.pcm)
	}
	for _, sample := range frame {
		value := sample * 32768
		if value > 32767 {
			value = 32767
		}
		if value < -32768 {
			value = -32768
		}
		s.pcm = append(s.pcm, int16(value))
	}
	if voice {
		s.lastVoice = len(s.pcm)
	}
	speechSamples := len(s.pcm) - s.speechStart
	silenceSamples := len(s.pcm) - s.lastVoice
	shouldFlush := (time.Duration(silenceSamples)*time.Second/time.Duration(sampleRate) >= s.cfg.turnSilence && time.Duration(speechSamples)*time.Second/time.Duration(sampleRate) >= s.cfg.minSpeech) || time.Duration(speechSamples)*time.Second/time.Duration(sampleRate) >= s.cfg.maxTurn
	if shouldFlush {
		pcm := append([]int16(nil), s.pcm[s.speechStart:]...)
		s.processing, s.state = true, "processing"
		s.pcm, s.speechStart, s.lastVoice = nil, -1, -1
		s.mu.Unlock()
		go s.processTurn(call, pcm)
		return
	}
	s.mu.Unlock()
}

func (s *server) processTurn(call *meowcaller.Call, pcm []int16) {
	wav := wavBytes(pcm)
	payload, _ := json.Marshal(map[string]string{"peer": s.currentPeer(call), "audio": base64.StdEncoding.EncodeToString(wav)})
	req, err := http.NewRequestWithContext(s.ctx, http.MethodPost, s.cfg.bridgeURL, bytes.NewReader(payload))
	if err == nil {
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("x-call-secret", s.cfg.secret)
		client := &http.Client{Timeout: 95 * time.Second}
		var response *http.Response
		response, err = client.Do(req)
		if err == nil {
			defer response.Body.Close()
			body, readErr := io.ReadAll(io.LimitReader(response.Body, maxRequestBytes))
			if readErr != nil {
				err = readErr
			} else if response.StatusCode != http.StatusOK {
				err = fmt.Errorf("AI bridge HTTP %d: %s", response.StatusCode, strings.TrimSpace(string(body)))
			} else {
				var turn turnResponse
				if decodeErr := json.Unmarshal(body, &turn); decodeErr != nil {
					err = decodeErr
				} else {
					err = s.playTurn(call, turn)
				}
			}
		}
	}
	if err != nil {
		s.log.Error().Err(err).Msg("gagal memproses giliran call")
	}
	s.mu.Lock()
	if s.active == call {
		s.processing, s.state = false, "active"
	}
	s.mu.Unlock()
}

func (s *server) playTurn(call *meowcaller.Call, turn turnResponse) error {
	audio, err := base64.StdEncoding.DecodeString(turn.Audio)
	if err != nil {
		return err
	}
	var source meowcaller.AudioSource
	switch strings.ToLower(turn.Format) {
	case "wav", "mp3", "":
		ext := strings.ToLower(turn.Format)
		if ext == "" {
			ext = "mp3"
		}
		path := filepath.Join(os.TempDir(), fmt.Sprintf("shiroko-call-%d.%s", time.Now().UnixNano(), ext))
		if err := os.WriteFile(path, audio, 0600); err != nil {
			return err
		}
		if ext == "wav" {
			source, err = meowcaller.WAVFile(path)
		} else {
			source, err = meowcaller.MP3File(path)
		}
		if err != nil {
			_ = os.Remove(path)
			return err
		}
		player := meowcaller.NewPlayer()
		call.Subscribe(player)
		done := make(chan struct{}, 1)
		player.OnFinish(func() {
			select {
			case done <- struct{}{}:
			default:
			}
		})
		player.Play(&removeOnCloseSource{AudioSource: source, path: path})
		select {
		case <-done:
			return nil
		case <-time.After(60 * time.Second):
			player.Stop()
			return errors.New("timeout playback TTS")
		case <-s.ctx.Done():
			return s.ctx.Err()
		}
	default:
		return fmt.Errorf("format TTS tidak didukung sidecar: %s", turn.Format)
	}
}

type removeOnCloseSource struct {
	meowcaller.AudioSource
	path string
}

func (s *removeOnCloseSource) Close() error {
	err := s.AudioSource.Close()
	_ = os.Remove(s.path)
	return err
}

func (s *server) finish(call *meowcaller.Call, reason string) {
	s.mu.Lock()
	if s.active == call {
		if s.endReason != "" {
			reason = s.endReason
		}
		if reason == "" || reason == "context canceled" {
			reason = "media_context_canceled"
		}
		elapsed := time.Since(s.startedAt).Round(time.Second)
		s.log.Warn().Str("reason", reason).Str("peer", s.peer).Dur("duration", elapsed).Msg("call ended")
	}
	if s.active == call {
		player := s.musicPlayer
		queued := s.musicQueue
		s.musicPlayer = nil
		s.musicQueue = nil
		s.active, s.peer, s.state = nil, "", "idle"
		s.ready, s.processing, s.pcm = false, false, nil
		s.musicOnly = false
		s.endReason = ""
		if player != nil {
			player.Stop()
		}
		for _, item := range queued {
			_ = item.source.Close()
		}
	}
	s.mu.Unlock()
	go s.startPendingMusicCall()
	if reason != "media_context_canceled" {
		s.log.Info().Str("reason", reason).Msg("panggilan selesai")
	}
}

func (s *server) currentPeer(call *meowcaller.Call) string {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.active != call {
		return ""
	}
	return s.peer
}

func (s *server) peerNumber(jid types.JID) string {
	if jid.Server == types.HiddenUserServer {
		if pn, err := s.wa.Store.LIDs.GetPNForLID(s.ctx, jid); err == nil && !pn.IsEmpty() {
			return digits(pn.User)
		}
	}
	return digits(jid.User)
}

func frameRMS(frame []float32) float64 {
	if len(frame) == 0 {
		return 0
	}
	var sum float64
	for _, sample := range frame {
		sum += float64(sample * sample)
	}
	return math.Sqrt(sum / float64(len(frame)))
}

func wavBytes(samples []int16) []byte {
	buf := bytes.NewBuffer(make([]byte, 0, 44+len(samples)*2))
	buf.WriteString("RIFF")
	_ = binary.Write(buf, binary.LittleEndian, uint32(36+len(samples)*2))
	buf.WriteString("WAVEfmt ")
	_ = binary.Write(buf, binary.LittleEndian, uint32(16))
	_ = binary.Write(buf, binary.LittleEndian, uint16(1))
	_ = binary.Write(buf, binary.LittleEndian, uint16(1))
	_ = binary.Write(buf, binary.LittleEndian, uint32(sampleRate))
	_ = binary.Write(buf, binary.LittleEndian, uint32(sampleRate*2))
	_ = binary.Write(buf, binary.LittleEndian, uint16(2))
	_ = binary.Write(buf, binary.LittleEndian, uint16(16))
	buf.WriteString("data")
	_ = binary.Write(buf, binary.LittleEndian, uint32(len(samples)*2))
	_ = binary.Write(buf, binary.LittleEndian, samples)
	return buf.Bytes()
}

func loadDotEnv() {
	candidates := []string{".env", "../.env"}
	if executable, err := os.Executable(); err == nil {
		dir := filepath.Dir(executable)
		candidates = append(candidates, filepath.Join(dir, ".env"), filepath.Join(dir, "..", ".env"))
	}
	for _, candidate := range candidates {
		data, err := os.ReadFile(candidate)
		if err != nil {
			continue
		}
		for _, line := range strings.Split(string(data), "\n") {
			line = strings.TrimSpace(line)
			if line == "" || strings.HasPrefix(line, "#") {
				continue
			}
			key, value, ok := strings.Cut(line, "=")
			if !ok {
				continue
			}
			key, value = strings.TrimSpace(key), strings.TrimSpace(value)
			if key == "" {
				continue
			}
			if len(value) >= 2 && ((value[0] == '"' && value[len(value)-1] == '"') || (value[0] == '\'' && value[len(value)-1] == '\'')) {
				value = value[1 : len(value)-1]
			}
			if _, exists := os.LookupEnv(key); !exists {
				_ = os.Setenv(key, value)
			}
		}
		return
	}
}

func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}
func digits(value string) string {
	var b strings.Builder
	for _, r := range value {
		if r >= '0' && r <= '9' {
			b.WriteRune(r)
		}
	}
	return b.String()
}
func env(key, fallback string) string {
	if value := strings.TrimSpace(os.Getenv(key)); value != "" {
		return value
	}
	return fallback
}
func durationEnv(key string, fallback time.Duration) time.Duration {
	if value := strings.TrimSpace(os.Getenv(key)); value != "" {
		if parsed, err := time.ParseDuration(value); err == nil {
			return parsed
		}
	}
	return fallback
}

func intEnv(key string, fallback int) int {
	value := strings.TrimSpace(os.Getenv(key))
	if parsed, err := strconv.Atoi(value); err == nil && parsed > 0 {
		return parsed
	}
	return fallback
}
