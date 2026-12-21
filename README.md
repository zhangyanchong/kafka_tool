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

### 消费组积压后台监控

“消费组监控”每张图独立设置名称、消费组、采样间隔和显示范围，独立保存、启动和停止。默认每 10 秒只读采样；关闭网页不停止，服务重启后恢复。所有浏览器共享服务端配置。旧版全局设置自动迁移到各图表。相同集群和消费组按正在运行图表中的最短间隔采一份数据，停止一张图后自动降为其他图需要的间隔；所有引用它的图停止后不再采样。

设置保存在数据目录的 `consumer-lag.json`，积压历史按 UTC 日期追加到 `consumer-lag-YYYY-MM-DD.jsonl`，文件权限为 0600。查询和内存保留最近 24 小时；按天轮转会在磁盘上保留覆盖此窗口的最多两个日期文件。请将数据目录挂载到持久磁盘，并随集群配置一起备份。长期查询按时间桶保留最大积压，桶内采样失败时保留缺口。

采样按集群合并、复用 Kafka 连接，最多同时采集两个集群，不消费消息、不加入消费组、不提交位点。修改某张图后点击该图“保存设置”，只提交这张图，不提交其他图的草稿。关闭页面不会自动保存未提交的修改。此功能需要支持服务端保存连接的版本。
