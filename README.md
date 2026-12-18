# Kafka Tool

跨平台 Kafka 只读桌面监控工具，前端使用 Vue，后端使用 Go，桌面外壳使用 Wails。

## 本地运行

```bash
cd backend
go run ./cmd/server
```

另开一个终端：

```bash
cd frontend
npm install
npm run dev
```

访问 `http://localhost:5173`。

也可以在项目根目录使用开发管理脚本，一键启动或重启前后端：

```bash
./scripts/dev.sh restart
```

其他命令：

```bash
./scripts/dev.sh start
./scripts/dev.sh stop
./scripts/dev.sh status
./scripts/dev.sh logs
```

支持单 Broker、多 Broker、PLAINTEXT、SSL、SASL/PLAIN、SCRAM-SHA-256 和 SCRAM-SHA-512。
密码仅用于连接请求，不保存到浏览器本地存储。

## 生成桌面应用

在 macOS 上安装 Go、Node.js 和 Wails v2 后，在项目根目录运行：

```bash
sh scripts/build-apps.sh mac     # 只生成 macOS ARM64
sh scripts/build-apps.sh window  # 只生成 Windows x64
sh scripts/build-apps.sh arm     # 只生成 Linux ARM64（需要启动 Docker）
sh scripts/build-apps.sh         # 依次生成上述三个版本
sh scripts/build-apps.sh --help  # 查看用法
```

日常打包统一使用 `scripts/build-apps.sh`；参数 `mac`、`window`、`arm` 分别只生成对应平台，`all` 或不带参数生成全部。Mac 为 Apple 芯片版本，Windows 为 x64，`arm` 指 Linux ARM64。Windows 首次需下载 WebView2，安装包压缩也会耗时；只验证 Mac 改动时使用 `mac` 即可。

打包依赖：Mac 需要 Go、Node.js、Wails v2 和 macOS 自带打包工具；Windows 还需 Python 3.11+、curl、NSIS；Linux ARM64 通过 Docker 构建，需要启动 Docker Desktop。

脚本会先构建 Vue 前端，再把前端和 Go 后端一起封装到应用中。成品位于：

- `release/KafkaTool-macOS-arm64.dmg`：Apple 芯片 Mac 安装磁盘映像
- `release/KafkaTool-Windows-x64-Setup.exe`：单文件离线安装包，Windows 10 / 11 x64，附带 WebView2 固定版本运行环境
- `release/KafkaTool-Linux-arm64.tar.gz`：Linux ARM64（麒麟）压缩包

三个版本都不需要单独启动 Go 服务。不带参数或使用 `all` 时构建全部版本，需具备三个平台的打包依赖并启动 Docker；任一构建失败会停止。指定平台时只构建该平台，不运行其他平台的打包步骤。Windows 跨平台构建使用
`-skipbindings`，因为本项目通过同源 HTTP Handler 调用 Go 后端，没有使用 Wails JS 绑定。
应用未使用开发者证书或商店签名，只适合本地使用；首次打开时，系统可能显示安全确认。
Mac 用户双击打开 DMG 后，把 `KafkaTool.app` 拖到 `Applications` 文件夹即可。

## 麒麟 Linux ARM64 打包

1. 在 Mac 上启动 Docker Desktop，在项目根目录执行：

   ```bash
   sh scripts/build-apps.sh arm
   ```

   首次需要下载依赖，耗时较长；后续会复用缓存。无需 UTM。

2. 将 `release/KafkaTool-Linux-arm64.tar.gz` 复制到 ARM64 麒麟机器上解压。
   同名 `.sha256` 是可选校验文件，不是程序。

3. 打开解压后的 `bin` 文件夹，双击 `KafkaTool` 启动（需文件管理器支持）。
   若提示没有执行权限，在文件属性中勾选“允许作为程序执行”。
   如果双击打不开，在解压后的文件夹打开终端运行，查看错误提示：

   ```bash
   bash launch.sh
   ```

目标系统需具备兼容的 GTK3 和 WebKit2GTK 4.0，详细说明见包内 `README.txt`。

## Kafka 操作范围

本工具支持查询、展示、搜索、创建 Topic、向指定 Topic 添加单条消息，以及显式确认后的 Topic 删除、按原分区和副本数重建、Consumer Group 删除。
删除 Topic 时，会一并删除只消费该 Topic 的消费组；同时消费其他 Topic 的组会保留并在确认前提示。

工具不支持提交或重置 Consumer Offset、创建 Consumer Group，也不支持修改 Topic、Broker、ACL 或分区配置。

## Windows 自带运行环境打包

仅构建 Windows 版本：

```bash
sh scripts/build-apps.sh window
```

需要 Go、Node.js、Wails v2、Python 3.11+、curl、NSIS（macOS：`brew install nsis`）和支持 CAB 的 tar（macOS 自带，Linux 安装 libarchive-tools）。首次打包从微软下载 x64 Fixed Version Runtime 156.0.4314.58，缓存到 `.cache/webview2/`，之后复用。更新版本时同时修改脚本中的 VERSION、官方 URL 和 SHA-256 校验值，重新打包并在 Windows 验证。

推荐交付 `release/KafkaTool-Windows-x64-Setup.exe` 和可选的 `.exe.sha256`。安装包包含程序和完整 WebView2，默认安装到当前用户的本地应用目录，创建桌面、开始菜单快捷方式，并支持卸载；现场无需联网或另外安装 WebView2。


固定版本不会自动更新，应定期随软件升级。打包脚本校验两个 exe 都为 x64，并生成安装包 SHA-256 校验文件；正式交付前需在未安装 WebView2 的 Windows 10 / 11 x64 上验证启动和 Kafka 连接。

## 按行导入消息

在 Topic 的“添加数据”中，将输入方式改为“文件导入（每行一条）”，选择 UTF-8 文本或 JSONL 文件，点击“导入并发送”并确认。每个非空白行按原文发送一条消息，支持 Windows CRLF 换行及最后一行无换行；单行最多 20 MiB。多行排版 JSON 应先转成一行一条。Key 对文件中所有消息生效，留空则发送无 Key 消息。

界面显示发送行号和成功条数，可以停止导入（等待当前请求结束）。遇到读取或发送错误会停止，不自动重试；已成功的消息不会回滚，失败请求可能已被 Kafka 接收，重试前应核实，避免重复导入。Kafka 服务端也必须允许对应大小的消息。

## 脚本说明

- `scripts/build-apps.sh`：统一打包入口，包含 Mac 打包逻辑。
- `scripts/build-windows.sh`、`scripts/windows/`：主入口使用的 Windows 构建、校验和安装包文件。
- `scripts/build-linux-arm64-docker.sh`、`scripts/build-linux-arm64.sh`、`scripts/linux/`：主入口使用的 ARM64 容器构建和运行检查文件。
- `scripts/dev.sh`：本地开发启停。
- `scripts/kafka-check-scripts/`：Kafka 生产和消费排查工具，使用前修改脚本中的连接配置。
- `desktop/scripts/sync-frontend.mjs`：前端构建时自动同步桌面资源。

上述辅助脚本仍由构建流程使用或提供独立开发、排查功能，应保留。

## 单文件网页版部署（独立于桌面打包）

在项目根目录一键打包，默认生成 Linux x64 程序：

```bash
sh scripts/build-web.sh
```

其他目标：`sh scripts/build-web.sh arm`（Linux ARM64）、`mac`（macOS ARM64）、
`window`（Windows x64）、`native`（当前系统架构）、`all`（上述四个平台）。
构建机器需要 Go 1.23.8 或更高版本、Node.js 和 npm；首次构建需要下载依赖。
网页构建直接调用前端构建工具，不触发桌面资源同步，不修改现有桌面打包流程。

将 `release/kafka-tool-web-linux-amd64` 单独复制到 Linux x64 服务器：

```bash
chmod +x kafka-tool-web-linux-amd64
./kafka-tool-web-linux-amd64 --port 8080
```

默认监听 `0.0.0.0:8080`，其他电脑访问 `http://服务器IP:8080`；需放通对应端口，
部署服务器需能连接 Kafka 的所有 Broker（包括 advertised.listeners 中返回的地址），
使用 SSH 跳板时需能访问跳板机。启动参数：

```bash
./kafka-tool-web-linux-amd64 --host 0.0.0.0 --port 9090
./kafka-tool-web-linux-amd64 --help
```

前端页面已嵌入程序，不需要单独复制网页目录，也不需要在部署机器安装 Go、Node.js、
Nginx 或桌面运行环境。程序在前台运行，Ctrl+C 停止；长期部署可由系统服务管理。
这是 HTTP 服务，未新增登录认证；对有网络访问权限的用户开放现有 Kafka 操作能力，
包括发送消息和确认后的删除操作。公网使用应通过访问控制和 HTTPS 保护。

### Linux 后台运行（ARM64 / ARM 麒麟示例）

进入程序所在目录，执行：

```bash
chmod +x kafka-tool-web-linux-arm64
nohup ./kafka-tool-web-linux-arm64 --port 1111 > /dev/null 2>&1 < /dev/null &
```

浏览器访问 `http://服务器IP:1111`。端口可自行修改，需放通服务器对应端口。
Linux x64 请将文件名中的 `arm64` 换成 `amd64`，必须与实际文件名一致。
关闭终端后仍会运行；不保存日志，不会产生不断增长的日志文件；服务器重启后需重新启动。

检查是否启动（有输出表示端口正在监听）：

```bash
ss -lntp | grep ':1111'
```

如果没有输出，先前台运行查看错误：

```bash
./kafka-tool-web-linux-arm64 --port 1111
```

需要方便停止时，在后台启动命令后立即执行以下命令保存进程 ID（可选）：

```bash
echo $! > kafka-tool-web.pid
```

以后在同一目录停止：

```bash
kill "$(cat kafka-tool-web.pid)"
```

新增入口为 `backend/cmd/web`，通过 `web` 构建标签启用；`backend/cmd/server` 也支持服务端加密保存；
`server.NewHandler()` 和桌面入口保持原有行为。需要先运行网页版打包脚本生成资源，再执行
`cd backend && go test -tags web ./...` 验证网页入口和后端。

### Web 版共享集群配置

Web 单文件程序现在将集群配置保存在服务器，使用 AES-256-GCM 加密整个配置文件，Kafka 和 SSH 密码不会通过列表接口返回浏览器。换浏览器、换电脑访问同一个服务实例后，选择集群即可使用。编辑时密码留空表示保留原值；删除配置对所有访问者生效，不删除 Kafka 数据。桌面版仍采用原有本地配置方式。

默认数据目录为运行账号的系统配置目录下 `kafka-tool`（Linux 通常为 `~/.config/kafka-tool`）。可用 `--data-dir /path/to/private-data` 或环境变量 `KAFKA_TOOL_DATA_DIR` 固定目录；容器部署须挂载持久卷。配置文件 `connections.enc` 和密钥 `connections.key` 必须一起备份，并限制运行账号之外的访问。丢失密钥后无法恢复密码，程序会拒绝覆盖已有加密文件。不要将密钥提交到代码仓库或放入静态资源目录。该文件存储适合单实例运行，同一目录不可由多个进程同时写入。

这是共享管理服务，目前没有应用内用户隔离：能访问该服务的人可以使用、编辑或删除共享集群。跨机器部署请通过带身份认证的 HTTPS 反向代理提供访问，并限制直接访问后端端口；磁盘加密不替代传输加密和访问控制。

升级后首页会显示当前浏览器的旧配置导入入口，测试并保存后写入服务端。旧版没有保存 Kafka 密码，需要在首次导入时补填一次。旧 SSH 密码只在首次加载时用于迁移，随后清除浏览器持久存储中的明文密码。


### 开发环境测试服务端保存

运行 `sh ./scripts/dev.sh restart`，访问 http://127.0.0.1:5173 添加并保存集群，然后用无痕窗口访问相同地址，集群可直接使用。再次 restart 后配置仍会保留。

开发脚本默认将加密配置和密钥保存在项目的 `.dev/data`，与独立 Web 程序的数据目录分开，避免两个进程同时写同一份文件。不要删除此目录；它已由 `.dev/` 忽略规则排除在 Git 之外。需要指定其他位置时可运行 `KAFKA_TOOL_DATA_DIR=/absolute/private/path sh ./scripts/dev.sh restart`。直接运行 `backend/cmd/server` 时，也支持此环境变量；未设置则使用系统配置目录下的 `kafka-tool`。


### 集群健康监控（新增）

侧边栏“集群健康”独立于现有 Topic 监控。使用 Web 服务端保存的集群连接，已保存集群默认开启，可手动停止；开启后，后台每 60 秒串行读取元数据和关注消费组的 Offset。连续失败时重试间隔逐步延长，最长 5 分钟。不读取消息内容、不提交消费进度、不修改 Kafka 配置。

可配置预期 Broker 数、关注消费组（最多 50 个）和 Lag 阈值；查看分区 Leader / ISR 异常、消费组成员、Lag 和最近采样历史。检查失败显示未知，连续失败显示异常；显示正常仅代表本次检查覆盖的项目正常，不代表服务器资源或业务处理正常。

监控设置和历史存放在服务端数据目录的 `monitor.json`，浏览器仅读取数据；更换浏览器或重启服务不会丢失记录。采样历史保留 3 天（每集群最多 4320 次），页面仅显示当前 Kafka 状态与异常 Topic。迁移服务器或容器时须保留整个数据目录；连接的 `connections.enc` 与 `connections.key` 需一起备份。未使用持久化连接的桌面模式暂不支持后台集群健康监控，原有功能不受影响。
