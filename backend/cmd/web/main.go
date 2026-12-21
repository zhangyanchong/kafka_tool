//go:build web

// The web build tag keeps generated frontend assets out of normal API/desktop builds.
package main

import (
	"context"
	"embed"
	"errors"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strconv"
	"syscall"
	"time"

	"kafka-tool/backend/server"
)

//go:embed all:dist
var assets embed.FS

type config struct {
	host    string
	port    int
	dataDir string
}

func parseConfig(args []string, output io.Writer) (config, error) {
	c := config{}
	flags := flag.NewFlagSet("kafka-tool-web", flag.ContinueOnError)
	flags.SetOutput(output)
	defaultDir := os.Getenv("KAFKA_TOOL_DATA_DIR")
	if defaultDir == "" {
		base, err := os.UserConfigDir()
		if err != nil {
			return c, err
		}
		defaultDir = filepath.Join(base, "kafka-tool")
	}
	flags.StringVar(&c.dataDir, "data-dir", defaultDir, "集群配置与加密密钥保存目录")
	flags.StringVar(&c.host, "host", "0.0.0.0", "监听地址，默认允许其他电脑访问")
	flags.IntVar(&c.port, "port", 8080, "HTTP 端口（1–65535）")
	if err := flags.Parse(args); err != nil {
		return c, err
	}
	if flags.NArg() != 0 {
		return c, fmt.Errorf("不支持的位置参数: %v", flags.Args())
	}
	if c.port < 1 || c.port > 65535 {
		return c, fmt.Errorf("端口必须在 1–65535 之间")
	}
	if c.host == "" {
		return c, fmt.Errorf("监听地址不能为空")
	}
	return c, nil
}

func newWebHandler(frontend fs.FS, api http.Handler) http.Handler {
	mux := http.NewServeMux()
	// Keep unknown API routes in the API router; never return HTML for them.
	mux.Handle("/api/", api)
	mux.Handle("/api", api)
	mux.Handle("/", http.FileServer(http.FS(frontend)))
	return mux
}

func run(c config) error {
	frontend, err := fs.Sub(assets, "dist")
	if err != nil {
		return err
	}
	if _, err := fs.Stat(frontend, "index.html"); err != nil {
		return fmt.Errorf("网页资源不完整，请使用 scripts/build-web.sh 重新打包: %w", err)
	}
	api, err := server.NewPersistentHandler(c.dataDir)
	if err != nil {
		return fmt.Errorf("初始化集群配置存储失败: %w", err)
	}
	if closer, ok := api.(interface{ Close() error }); ok {
		defer closer.Close()
	}
	address := net.JoinHostPort(c.host, strconv.Itoa(c.port))
	listener, err := net.Listen("tcp", address)
	if err != nil {
		return fmt.Errorf("无法监听 %s: %w", address, err)
	}
	defer listener.Close()
	srv := &http.Server{
		Handler:           newWebHandler(frontend, api),
		ReadHeaderTimeout: 5 * time.Second,
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	done := make(chan error, 1)
	go func() { done <- srv.Serve(listener) }()
	log.Printf("Kafka Tool 网页版已启动，监听 %s", address)
	if c.host == "0.0.0.0" || c.host == "::" {
		log.Printf("本机访问 http://localhost:%d；其他电脑访问 http://<服务器IP>:%d", c.port, c.port)
	} else {
		log.Printf("访问 http://%s", address)
	}
	select {
	case err := <-done:
		if errors.Is(err, http.ErrServerClosed) {
			return nil
		}
		return err
	case <-ctx.Done():
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if err := srv.Shutdown(shutdownCtx); err != nil {
			_ = srv.Close()
			return err
		}
		return nil
	}
}

func main() {
	c, err := parseConfig(os.Args[1:], os.Stderr)
	if errors.Is(err, flag.ErrHelp) {
		return
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(2)
	}
	if err := run(c); err != nil {
		log.Print(err)
		os.Exit(1)
	}
}
