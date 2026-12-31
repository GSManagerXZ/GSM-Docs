# 命令行、调试与开发构建

本页面向在 `GSM-agent` 仓库里开发、调试插件的人。正常用户安装节点、管理插件和排查正式节点见[节点与面板维护](/docs/deploy/usage/node-maintenance)。

## 从源码运行

准备仓库锁定的 Rust/Cargo 工具链和对应平台链接器；涉及面板或完整发行包时还需 Node.js、npm 和 Go。在主仓或 Agent 仓运行：

```powershell
pwsh -File .\dev.ps1
```

```sh
sh ./dev.sh
```

开发入口使用工作区自己的 `.gsm-dev` 状态，不操作正式安装，也不启动正式面板。菜单的主要路径：

* **1**：启动本开发工作区的 Agent，节点就绪后启动或更新调试客户端、跟随日志。客户端按当前源码增量构建，未变化时复用，变化只换客户端并保留本机网页端口，不自动升级 Agent 或插件。
* **2**：构建全部、指定插件或仅框架。成功会输出当前平台离线包和同目录安装入口；不应用时选 `N`。也可明确应用为当前开发环境，已启用插件的选择保留。
* **3**：查看实际状态、附着日志、启停本工作区会话或管理插件；在高级设置中可切换明文 HTTP 直连进行调试，切回时浏览器需要重新连接。
* **4**：停止当前工作区的开发 Agent、插件 Worker、空闲 Runner、调试客户端和 Linux 文件执行器；不会影响其他工作区或正式安装。有活动实例或独立终端会话时先显式停止，菜单不会强杀游戏。
* **6**：分别跟随 Agent 和面板日志，旧记录不再重复打印；按 Ctrl+C 只退出日志视图。
* **7 → 2**：停止当前工作区的 Go 和 Vite 进程。升级源码后先这样停旧开发面板，再重启，数据目录保留。

`./dev.ps1 --package-only <绝对输出目录> panel|agent|both`（Linux 对应 `./dev.sh --package-only`）只打包指定范围，不自动应用。`agent` 是省略时的默认值；包含面板时要求完整的前端和 Go 环境。源码很深的路径遇到 MSVC `LNK1181` 时，改用较短的独立源码路径重试；正式离线包使用者不需要装 MSVC。

## 调试客户端和手工 CLI

通常优先用开发菜单 **1** 自动启动；只有在排查发行方式或明确需要独立程序时，才直接运行 CLI。`--state` 必须指向当前账户能保护的专用目录，不能和正式服务共用一个状态目录。

```text
./bin/gsm-agent --state ./node serve --listen 127.0.0.1:0
./bin/gsm-agent --state ./node health
./bin/gsm-agent --state ./node plugin status
./bin/gsm-agent --state ./node plugin apply --package ./plugins/demo.echo
./bin/gsm-agent --state ./node plugin reload --id demo.echo
./bin/gsm-agent --state ./node plugin rollback --id demo.echo
./bin/gsm-agent --state ./node plugin uninstall --id demo.echo
./bin/gsm-dev-client --state ./node
./bin/gsm-agent --state ./node stop
```

* `serve` 前台运行，在另一终端操作；`--listen` 与 `--advertise` 分别控制监听和公布地址，`--tls-cert`、`--tls-key` 指定自管证书。确需明文时加 `--plaintext` 并公布 `http://`，不与证书参数混用，也不自动降级。
* `plugin apply --package <目录>` 接受已经含 `plugin.json` 和 Worker 可执行文件的解包目录。候选通过兼容性和就绪核对后才原子切换，不覆盖运行中的可执行文件；旧版仍在运行时由旧 Runner 继续持有实例，排空后再重载。停机状态下应用只改变下次启动选择。
* `gsm-dev-client --state <节点状态目录>` 读取同一开发状态，网页只监听回环；也可用 `--connection-info <受保护文件>` 直接加载接入信息，或用 `--listen-port` 改变调试网页端口。它不安装 Node.js，也不需要把页面公开给网络。
* 插件可执行文件位置应从实际可执行文件路径推导，不依赖进程初始工作目录。宿主在被托管的 Worker 环境中提供 `GSM_NODE_STATE_DIRECTORY`、`GSM_PLUGIN_CONFIG_PATH`、`GSM_AGENT_BOOT_ID` 等路径变量，长路径或 Windows 目录名可从宿主注入的环境取得，不要写死开发机目录。

## 日志和调试接口

* Agent 运行日志按节点本地日期归档，默认级别 `INFO`、保留 30 个日历日；可用 `--log-dir`、`--log-level`、`--log-retention-days` 调整。终端彩色输出可用 `NO_COLOR=1` 关闭，归档和重定向保持纯文本。
* 调试客户端标准模式按动作的 JSON Schema 生成输入，适合验证插件已公开的动作；高级模式直接调用 gRPC 服务，适合看协议 JSON 和 metadata。高级描述符里列出方法不等于目标节点已安装或启用对应插件，先看实际能力表和代次。
* 对异步动作，`Invoke` 收到 `taskId` 或宿主任务编号只代表已持久入队，需继续用 `TaskService/GetTask` 查询；提交回执丢失时用 `submissionKey`（插件、动作、原请求号）查原任务。断线、Worker 重载或结果未知不能靠再次 `Invoke` 确认，先按原编号核对。
* 每次查询或开发工具操作关联目标节点启动标识和插件代次；切换节点、插件重载或源码重新构建都会改变代次。不要把一个节点的回执套到同名节点或新代次上。

## 开发构建、缓存和自动签名

* 构建缓存默认使用 Cargo 工作区 `target`（受 `CARGO_TARGET_DIR` 控制），`--package-only` 的输出目录不另建 Cargo 缓存。不要在菜单打包时对同一目标并行启动另一个手工发布构建或清缓存；不同 target、profile、feature 组合可能分别产生产物。
* 日常 `cargo build/test` 默认不保存增量状态；需要完整调试信息和增量时可在当前终端临时设置 `CARGO_PROFILE_DEV_DEBUG=2`、`CARGO_INCREMENTAL=1`。不要随意删除 `.gsm-dev`，它保存开发节点身份、配置、插件和选择关系；只误删某个载荷可从开发菜单重新构建应用。
* 开发菜单打包和本机更新会自动签名：已有所有者密钥优先复用，没有时生成开发 Ed25519 私钥保存到用户数据目录（Windows `%LOCALAPPDATA%`，Linux `$XDG_DATA_HOME` 或 `$HOME/.local/share` 下的 `GSManager-Dev-Signing` / `GSManager-Owner-Signing`），不进入仓库或安装包。开发密钥不会被已有不同公钥的节点自动信任，不能用于正式部署升级。
* 若显式设置 `GSM_RELEASE_PUBLIC_KEY_HEX` 却找不到对应且匹配的 `GSM_RELEASE_SIGNING_KEY` 私钥，构建直接报错，不换钥。正式发布由受保护环境提供公钥、私钥路径或离线签名流程，不能把私钥写进命令行明文、日志或聊天。需要独立离线签名时，用同批签名工具核对原归档的 SHA-256、签名和载荷，拒绝覆盖或为已有签名包重签。
* 源码和发布构建统一使用锁文件：发布构建为 `cargo build --locked --release --target <host triple>`，Go 插件按仓库的模块和构建说明编译。修改源码后先跑受影响插件或工具局部测试，最终交付按项目规则给出实际编译文件、平台、摘要和验证边界，不把开发模式或单测当正式节点验收。

***

构建、状态和签名约束核对（供开发，默认收起）

### 开发入口和状态归属

* 开发启动器使用工作区 `.gsm-dev` 作为状态根；Agent、Runner、插件 Worker 和调试客户端的路径都由开发入口传递，不读取或改写正式安装的服务配置。Linux 正式节点才把 Runner/文件执行器登记为独立 systemd 单元；开发模式直接启动同级低权限进程仅用于开发调试，不等同正式运行验收。
* 开发菜单会按源码和构建输入判断是否需要重编，相同摘要的发行目录可复用，不同内容另存而旧目录不自动清理；损坏或摘要不符的复用目录拒绝覆盖/应用。面板支持 Vite 热更新，但后端和嵌入的 Remote 仍由 Go 提供，改后端或发布嵌入资源必须重启/重编；直接对正式受管服务替换二进制不被开发入口支持。
* 停止本工作区只管理由该工作区启动并核实的进程。正式游戏独立性由独立 Runner、Docker Engine 和进程归属校验保证；Agent/Worker 正常重启不终止原游戏，崩溃或系统重启后是否还能接回取决于对应 Runner 和 Engine 的存活证明，不保证恢复已消失的进程。

### 插件和配置的 CLI 语义

* `plugin apply/reload/rollback/uninstall` 对应插件管理事务，状态变更要写回节点插件选择/代次记录。启用和禁用保存在节点，配置文件位于 `<节点状态目录>/plugin-config/<插件 ID 的 SHA-256>.json`；应用新包和重载不会强制覆盖已有文件，停用/卸载也保留配置和文件。
* 支持原位重载的 Worker 在同一个进程内验证并发布新配置，Worker 代次不变；无原位钩子时正常停旧 Worker 再启同包新代次。配置校验或应用失败时恢复最后一份有效快照并保留恢复诊断；下一次读取/保存要按插件配置修订比对，回执丢失不重发写请求。
* 运行中的 Worker 二进制或载荷不能原地覆盖，必须在隔离目录先验证候选签名、平台、依赖、IPC 与就绪状态，再切换新代次。Worker 启动后须在约定握手时限内声明 Ready，握手或动作声明不匹配会拒绝启动；日志写 stderr，stdout/stdin 只作 IPC。
* 手工 CLI 是本地管理接口，不提供网络授权或绕过签名/节点策略。它不会把未签名候选偷偷应用为正式包，也不替代安装入口注册服务、写系统权限或管理运行中游戏。

### 签名与发布边界

* 自动签名只发生在开发菜单的打包/本地构建路径；显式 `--package-only`、`--require-signature`、`--sign-package` 和正式发布不因缺私钥而悄悄生成密钥。`GSM_RELEASE_PUBLIC_KEY_HEX` 在编译时把信任根注入 Panel、Agent、安装器和执行器，必须与计划发行私钥匹配；私钥文件路径只传给签名工具，编译阶段不加载私钥。
* Ed25519 所有者公钥指纹为原始 32 字节公钥的 SHA-256；私钥可移植为 PKCS#8 DER。丢失后无法用新密钥冒充原发行者，需通过可信渠道更新节点和面板的信任根；疑似泄露时停止使用旧钥。不得保存或上传私钥到仓库、构建日志或公共制品。
* 离线签名要先在无私钥构建机产出可复现的待签归档及构建摘要，在受保护所有者环境用 `gsm-dev-run --sign-package <输入> <输出> <原归档 SHA-256>` 签名并核对全部载荷与清单；签名工具拒绝覆盖已有签名或摘要不符的包。签名归档可与同批安装入口一起交付，开发密钥和不匹配密钥签出的包只能测试，不能当正式发行。
* 开发/发布的区分、插件 Worker 协议版本和 manifest 校验属于插件契约一部分，详细字段见[打包、安装与签名](./packaging-and-release.mdx)。实际发布还须遵从项目规则里的最终产物、SHA-256、签名和构建验证要求；纯文档或规则修改不重新编译。

---

> 原文路径：/GSM-Docs/docs/agent-dev/cli-and-diagnostics/（本文由 GSManager 文档站自动生成，供大模型阅读）
