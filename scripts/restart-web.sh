#!/bin/sh
# Run beside the matching Linux binary; optional first argument is the port.
set -eu
cd "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
PORT=${1:-1111}
case "$PORT" in ''|*[!0-9]*) echo "端口必须是数字"; exit 1;; esac
if [ "$PORT" -lt 1 ] || [ "$PORT" -gt 65535 ]; then echo "端口必须在 1–65535 之间"; exit 1; fi
TARGET_ARCH=auto
[ "$(uname -s)" = Linux ] || { echo "此脚本仅支持 Linux"; exit 1; }
case "$(uname -m)" in
  aarch64|arm64) HOST_ARCH=arm64 ;;
  x86_64|amd64) HOST_ARCH=amd64 ;;
  *) echo "不支持的架构：$(uname -m)"; exit 1 ;;
esac
if [ "$TARGET_ARCH" = auto ]; then TARGET_ARCH=$HOST_ARCH; fi
[ "$TARGET_ARCH" = "$HOST_ARCH" ] || { echo "架构不匹配：脚本为 $TARGET_ARCH，服务器为 $HOST_ARCH"; exit 1; }
BIN=./kafka-tool-web-linux-$TARGET_ARCH
LOG=./kafka-tool-web.log
DATA_DIR=${KAFKA_TOOL_DATA_DIR:-"$(pwd)/data"}
[ -f "$BIN" ] || { echo "请把脚本和 $BIN 放在同一目录"; exit 1; }
command -v ss >/dev/null 2>&1 || { echo "缺少 ss 命令，请安装 iproute"; exit 1; }
mkdir -p "$DATA_DIR"
chmod +x "$BIN"
listeners() { ss -H -lntp "sport = :$PORT"; }
PIDS=$(listeners | sed -n 's/.*pid=\([0-9][0-9]*\).*/\1/p' | sort -u)
# Validate every owner before stopping anything.
for PID in $PIDS; do
  EXE=$(readlink "/proc/$PID/exe" || true)
  case "$EXE" in *kafka-tool-web*) ;; *) echo "端口 $PORT 被其他程序占用（PID $PID），未停止它"; exit 1;; esac
done
for PID in $PIDS; do
  echo "停止旧服务 PID $PID"
  kill "$PID" 2>/dev/null || true
  N=0
  while kill -0 "$PID" 2>/dev/null && [ "$N" -lt 10 ]; do sleep 1; N=$((N+1)); done
  if kill -0 "$PID" 2>/dev/null; then kill -9 "$PID" 2>/dev/null || true; fi
done
if [ -n "$(listeners)" ]; then echo "端口 $PORT 尚未释放，请使用有权限的账号运行"; exit 1; fi
nohup "$BIN" --port "$PORT" --data-dir "$DATA_DIR" >> "$LOG" 2>&1 < /dev/null &
NEW_PID=$!
N=0
while [ "$N" -lt 10 ]; do
  sleep 1
  if ! kill -0 "$NEW_PID" 2>/dev/null; then echo "启动失败："; tail -n 20 "$LOG"; exit 1; fi
  if listeners | grep -q "pid=$NEW_PID,"; then
    echo "启动成功！端口 $PORT，PID $NEW_PID"
    echo "浏览器访问：http://服务器IP:$PORT"
    echo "日志：$(pwd)/kafka-tool-web.log"
    echo "数据目录：$DATA_DIR"
    exit 0
  fi
  N=$((N+1))
done
echo "未确认服务监听，请查看日志："
tail -n 20 "$LOG"
exit 1
