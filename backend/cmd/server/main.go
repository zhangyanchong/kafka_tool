package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"

	"kafka-tool/backend/server"
)

func main() {
	dataDir := os.Getenv("KAFKA_TOOL_DATA_DIR")
	if dataDir == "" {
		base, err := os.UserConfigDir()
		if err != nil {
			log.Fatalf("无法确定集群配置目录: %v", err)
		}
		dataDir = filepath.Join(base, "kafka-tool")
	}
	handler, err := server.NewPersistentHandler(dataDir)
	if err != nil {
		log.Fatalf("初始化集群配置存储失败: %v", err)
	}
	if closer, ok := handler.(interface{ Close() error }); ok {
		defer closer.Close()
	}
	log.Printf("集群配置在服务端加密保存，数据目录: %s", dataDir)
	httpServer := &http.Server{
		Addr:              env("KAFKA_TOOL_ADDR", "127.0.0.1:18080"),
		Handler:           handler,
		ReadHeaderTimeout: 5 * time.Second,
	}

	go func() {
		log.Printf("Kafka Tool API listening on http://%s", httpServer.Addr)
		if err := httpServer.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatal(err)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	<-stop
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = httpServer.Shutdown(ctx)
}

func env(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}
