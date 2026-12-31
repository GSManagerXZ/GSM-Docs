# 部署 Minecraft 基岩版服务端

用超级管理员打开「游戏部署 → Minecraft Bedrock」，可以把 Minecraft 基岩版专用服务器安装到目标节点。部署只创建一个**已停止的实例**，不会自动开服。要部署 Java 版，请看[部署 Minecraft Java 服务端](./minecraft-deploy.mdx)。

也可以选 Minecraft Bedrock 后点「交给 AI 部署」，由[内置 AI 助手](./ai-assistant.mdx)核对目标节点和当前官方稳定版。Windows 保持原生 PTY；Linux 单节点优先 PTY，多节点默认 Docker。仍需本人同意 EULA 和批准实际部署；默认使用节点建议的独立工作目录，受理后自动等待原部署回执。

## 部署步骤

1. 按[添加节点](./add-node.mdx)登记 Windows 或 Linux x86_64 节点。节点需要支持基岩版的 Minecraft 部署插件及出站联网。默认的「通用控制台（PTY）」还需要原生进程插件，不需要 JDK 或 Docker。
2. 单节点模式自动使用已登记的唯一节点；多节点模式先明确选择目标。等待环境检查并确认该节点查到的 **Mojang 当前稳定版**。不能选历史版或预览版。如果检查不通过，按提示检查节点连接、联网或[更新节点插件](../update/index.mdx)，再重新检测。切换节点后重新确认版本、目录和运行方式。
3. 保留默认的「通用控制台（PTY）」，或在 Linux x86_64 节点改选「Docker」。在同一节点的[环境管理](./node-environment.mdx#安装更新或卸载项目镜像)可以安装「Minecraft Bedrock（Ubuntu 22.04 LTS）」，也可以复用已安装的「Steam Games」。只有一个镜像通过检查时直接使用该镜像；两个都可用时，须选择其中一个。没有可用镜像时，先去环境管理处理，再回来重新检测。部署不会代你拉取或切换镜像。
4. 填写面板里的实例名称，选择节点上的独立部署目录。可以用新的目录或已有空目录；请勿选择卷根、其他实例工作目录或现有世界目录。Windows 使用节点宿主绝对路径；Linux 可使用宿主绝对路径，或节点提供的已授权目录视图。
5. 核对服务器名、世界名、游戏模式、难度、最大人数、IPv4/IPv6 端口、NetherNet 或 RakNet，以及在线验证、作弊、玩家白名单、局域网可见性等选项。启用玩家白名单不会自动添加玩家。Docker 使用桥接及端口映射，请使用节点地址及映射端口连接，不依赖局域网自动发现。打开 [Minecraft EULA](https://www.minecraft.net/eula) 阅读后，主动勾选同意，再提交部署。
6. 在部署页或任务中心按原操作编号查看。下载完成不等于登记完成；拿到成功回执后到实例详情查看。确认节点上的端口和网络设置后，按需手动启动，并在实例日志核对开服结果。

## 失败或结果未知时

* **版本变化、镜像变化或环境不满足：** 重新检查目标节点和当前稳定版；使用 Docker 时重新核对镜像。确认原操作已终结后再提交，不会自动改选版本或镜像。
* **归档下载或解包失败：** 先看任务详情。下载失败时，检查目标节点到 Mojang 的网络及磁盘；解包失败时，检查节点暂存目录和 Minecraft 部署插件。如果提示 Linux 服务端缺少可执行权限，通过[正常升级入口](../update/index.mdx)更新目标节点的 **Minecraft 部署插件**；切换 PTY 或 Docker 镜像不能修复解包。确认原操作已失败且未发布文件，再提交新的部署。
* **目录已有内容：** 安装不会覆盖已有世界或配置。保留原文件，先核对任务，或在确认原任务失败后改用其他空目录。
* **网络中断或关键结果待核查：** 短时断线会等待节点恢复，不会重新部署。保存原操作编号，从原任务回执核对。关闭页面不会取消任务；在目录、端口或保存结果仍不明时，不换编号再次部署，也不手工清理目录。

***

技术方案与核对（供开发，默认收起）

* 面板 REST 环境与版本查询为 `GET /api/v1/game-deployments/minecraft/bedrock/environment` 和 `GET /api/v1/game-deployments/minecraft/bedrock/catalog`，两者都传目标 `nodeId`；使用 `POST /api/v1/game-deployments/minecraft/bedrock` 受理。另可经 [MCP](../mcp-server.mdx) 用 `getMinecraftBedrockEnvironment`、`getMinecraftBedrockCatalog`、`deployMinecraftBedrockServer` 使用同一业务流程，仅超级管理可用。
* `requestId` 是面板原操作编号，也是节点查证键。面板通过 `bedrock.submit` 受理持久异步 `bedrock.deploy`；返回 `202` 不代表部署成功。连接中断后用 `getMinecraftOperation` 或 `GET /api/v1/game-deployments/minecraft/operations/{operationId}` 查原号；`needsReview` 时保留原目录占用，不重发。读取环境、版本与状态不产生业务操作审计。
* 部署接口 `mode` 省略时为 `pty`。Docker 调用须同时提交环境回执所选镜像的 `id`（请求的 `imageId`）和它的完整 `imageId`（请求的 `expectedImageId`）；面板核对目标节点本地的准确标签、平台及镜像 ID，节点在创建时再次核对 Engine 和镜像 ID。保存后仍按正常镜像标签规则启动新容器；更新镜像不会改变已运行容器。
* 核对节点回执的版本、平台、EULA、路径、端口、传输协议及安装模板，并读回登记的停止态实例后，才会返回 `succeeded` 和 `instanceId`。Windows PTY 直接启动 `bedrock_server.exe`，Linux PTY 用 `/usr/bin/env LD_LIBRARY_PATH=.`。Docker 将宿主实例目录绑定到 `/data`，以容器所见的目录非 root 属主运行，不递归修改权限；配置的两个端口映射 UDP，NetherNet 额外映射 IPv4 端口的 TCP。IPv6 主机可达性取决于节点 Docker 网络配置。两种实例的正常停机都发送 `stop` 后回车。
* 更新或回退沿用[正常组件升级流程](../update/index.mdx)。先核对在途任务并备份面板数据和游戏目录；旧面板或缺少基岩版能力的节点插件不能提供此入口的完整流程，切换版本前应确认兼容性。

---

> 原文路径：/GSM-Docs/docs/deploy/usage/minecraft-bedrock-deploy/（本文由 GSManager 文档站自动生成，供大模型阅读）
