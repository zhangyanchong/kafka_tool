#!/bin/sh
set -eu

PROJECT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
usage() {
  echo 'Usage: sh scripts/build-web.sh [linux|arm|mac|window|native|all]'
  echo '  linux   Linux x64 (default)'
  echo '  arm     Linux ARM64'
  echo '  mac     macOS ARM64'
  echo '  window  Windows x64'
  echo '  native  Current OS and architecture'
  echo '  all     All four target platforms'
}
[ "$#" -le 1 ] || { usage >&2; exit 1; }
TARGET=${1:-linux}
case "$TARGET" in
  -h|--help) usage; exit 0 ;;
  linux|arm|mac|window|windows|native|all) ;;
  *) echo "Unknown target: $TARGET" >&2; usage >&2; exit 1 ;;
esac
command -v go >/dev/null 2>&1 || { echo 'Go is required' >&2; exit 1; }
command -v npm >/dev/null 2>&1 || { echo 'Node.js and npm are required' >&2; exit 1; }

cd "$PROJECT_DIR/frontend"
if [ ! -d node_modules ]; then npm ci; fi
# Invoke the tools directly to avoid the desktop resource-sync build hook.
./node_modules/.bin/vue-tsc -b
./node_modules/.bin/vite build --outDir ../backend/cmd/web/dist --emptyOutDir

mkdir -p "$PROJECT_DIR/release"
cd "$PROJECT_DIR/backend"
build_target() {
  WEB_OS=$1
  WEB_ARCH=$2
  WEB_NAME="kafka-tool-web-$WEB_OS-$WEB_ARCH"
  if [ "$WEB_OS" = windows ]; then WEB_NAME="$WEB_NAME.exe"; fi
  CGO_ENABLED=0 GOOS="$WEB_OS" GOARCH="$WEB_ARCH" go build \
    -tags web -trimpath -ldflags='-s -w' \
    -o "$PROJECT_DIR/release/$WEB_NAME" ./cmd/web
  echo "Build complete: $PROJECT_DIR/release/$WEB_NAME"
  if [ "$WEB_OS" = linux ]; then
    RESTART_SCRIPT="$PROJECT_DIR/release/restart-web-linux-$WEB_ARCH.sh"
    sed "s/^TARGET_ARCH=auto$/TARGET_ARCH=$WEB_ARCH/" \
      "$PROJECT_DIR/scripts/restart-web.sh" > "$RESTART_SCRIPT"
    chmod +x "$RESTART_SCRIPT"
    echo "Restart script: $RESTART_SCRIPT"
  fi
}
case "$TARGET" in
  linux) build_target linux amd64 ;;
  arm) build_target linux arm64 ;;
  mac) build_target darwin arm64 ;;
  window|windows) build_target windows amd64 ;;
  native) build_target "$(go env GOHOSTOS)" "$(go env GOHOSTARCH)" ;;
  all)
    build_target linux amd64
    build_target linux arm64
    build_target darwin arm64
    build_target windows amd64
    ;;
esac
