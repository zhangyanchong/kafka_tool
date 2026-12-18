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

下面以 Linux ARM64 为例，在程序所在目录执行。

启动（后台运行）：

```bash
chmod +x kafka-tool-web-linux-arm64
nohup ./kafka-tool-web-linux-arm64 --port 1111 --data-dir ./data > /dev/null 2>&1 < /dev/null &
echo $! > kafka-tool-web.pid
```

打开 `http://服务器IP:1111`。

停止（在同一目录执行）：

```bash
kill "$(cat kafka-tool-web.pid)"
```

重启：先停止，再执行启动命令。不要在已有服务运行时重复启动。

其他平台使用对应程序名；Windows 可在终端执行 `kafka-tool-web-windows-amd64.exe --port 1111 --data-dir ./data`，macOS 执行 `./kafka-tool-web-darwin-arm64 --port 1111 --data-dir ./data`，前台运行按 Ctrl+C 停止。

迁移时带上对应平台程序和整个 `data` 文件夹。里面保存连接配置、密码密钥、监控设置及记录，请一起备份并妥善保管。
