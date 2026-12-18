# Kafka Tool

## 本地启动 / 停止

在项目根目录执行：

```bash
sh scripts/dev.sh start     # 启动
sh scripts/dev.sh restart   # 重启
sh scripts/dev.sh stop      # 停止
```

打开 http://127.0.0.1:5173 。首次运行需要 Go、Node.js，并先执行 `npm --prefix frontend ci`。

## 打包 App

在项目根目录执行，产物在 `release/`：

```bash
sh scripts/build-apps.sh mac      # macOS ARM64
sh scripts/build-apps.sh window   # Windows x64
sh scripts/build-apps.sh arm      # Linux ARM64（先启动 Docker）
sh scripts/build-apps.sh all      # 全部平台
```

打包需要 Go、Node.js、Wails；Windows 安装包还需要 Python 3.11+、curl、NSIS。Mac 包需在 macOS 上构建。

## 打包 Web

```bash
sh scripts/build-web.sh linux    # Linux x64
sh scripts/build-web.sh arm      # Linux ARM64
sh scripts/build-web.sh mac      # macOS ARM64
sh scripts/build-web.sh window   # Windows x64
sh scripts/build-web.sh all      # 全部平台
```

需要 Go、Node.js，产物在 `release/`。

## Web 部署启动 / 停止

把程序和对应脚本放在同一目录，在该目录执行。以下命令均为后台启动；已运行时会先停止旧服务再启动。

```bash
sh restart-web-linux-arm64.sh 1111   # Linux ARM64
sh restart-web-linux-amd64.sh 1111   # Linux x64
```

按机器架构选一条即可，省略端口默认也是 `1111`。打开 `http://服务器IP:1111`。日志在程序旁的 `kafka-tool-web.log`，脚本需要系统有 `ss` 命令。

停止：先查端口对应的进程，再用显示的 PID 停止。

```bash
ss -lntp 'sport = :1111'
# 假如输出 pid=12345，则执行：
kill 12345
```

数据默认保存在程序旁的 `data/`，备份迁移时带上整个目录（包括 `connections.enc`、`connections.key`、`monitor.json`）。启动成功后会打印数据目录。

如需自定义目录：

```bash
KAFKA_TOOL_DATA_DIR=/your/path/data sh restart-web-linux-arm64.sh 1111
```

旧版本的数据不会自动迁移；首次使用新脚本前，先停止旧服务，将原数据目录里的文件完整复制到程序旁的 `data/`，再启动。

macOS / Windows 前台启动，按 Ctrl+C 停止：

```bash
./kafka-tool-web-darwin-arm64 --port 1111 --data-dir ./data
```

```powershell
.\kafka-tool-web-windows-amd64.exe --port 1111 --data-dir ./data
```
