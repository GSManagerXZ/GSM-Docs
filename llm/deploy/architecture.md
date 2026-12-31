# 架构预览

**GSManager 4.0 把管理决策、节点执行和游戏运行分开。** 浏览器只访问面板 Panel；面板管理用户、权限和业务流程，节点上的 Agent 负责连接、运行插件和调度任务。具体业务由插件实现，正在游戏服务器上运行的实例则交给独立的 Runner 或 Docker Engine 持有。

## 整体架构

```mermaid
flowchart TB
    accTitle: GSManager 4.0 整体分层架构

    browser["浏览器<br/>管理网页<br/>控制台<br/>文件传输"]
    clients["REST API / MCP 客户端"]

    subgraph panelBox["管理平面 · 面板 Panel"]
        access["登录、角色<br/>与实例权限"]
        business["业务编排与回执<br/>实例 · 部署<br/>升级 · 自动化"]
        proxy["文件代理<br/>按节点启用"]
        access --> business
    end

    subgraph nodeBox["执行平面 · 每台游戏服务器一个节点"]
        ingress["节点接入<br/>gRPC 鉴权<br/>文件票据"]
        agent["Agent 核心<br/>插件宿主<br/>能力路由<br/>持久任务调度"]
        workers["插件 Worker<br/>每个插件<br/>独立进程"]
        bridge["宿主桥接<br/>插件间能力调用"]
        runtime["独立 Runner<br/>Docker Engine<br/>持有游戏进程<br/>容器与终端会话"]
        ingress --> agent
        agent -->|"本机 IPC"| workers
        workers <-->|"经宿主调用或提供能力"| bridge
        workers -->|"启动与管理实例"| runtime
    end

    browser -->|"HTTP(S) · WebSocket"| access
    clients -->|"REST / MCP"| access
    business -->|"gRPC over HTTP/2 + TLS"| ingress
    browser -.->|"可选：HTTPS 文件直传"| ingress
    browser -.->|"或：文件经面板代理"| proxy
    proxy -.->|"转发文件正文"| ingress
```

可以从四层来理解这套系统：

| 层次    | 主要组成                     | 负责什么                                                    |
| ----- | ------------------------ | ------------------------------------------------------- |
| 管理平面  | 浏览器、API/MCP 客户端、面板 Panel | 登录与权限校验、业务编排、展示进度和结果；把节点上的实际工作交给 Agent。                 |
| 节点控制面 | 节点 Agent                 | 接住面板请求，发现并管理插件能力，把同步调用、任务和流路由给对应的插件 Worker。             |
| 插件执行面 | 各插件的 Worker 进程           | 真正实现业务：原生进程、Docker 容器、终端、文件、出站联网、Steam 与 Minecraft 部署等。 |
| 实例运行面 | 独立 Runner、Docker Engine  | 持有长期存在的游戏进程、容器和终端会话，不随 Agent 或插件换代而退出。                  |

同一台机器可以同时安装面板和本机 Agent，也可以让一台面板通过内网连接多台节点。面板与节点之间走 gRPC 控制通道，文件正文另走 HTTP(S)；具体安装方式见[宿主机安装（推荐）](/docs/deploy/)。

## Agent 如何运行与调度插件

Agent 核心不包含某个游戏的玩法或部署逻辑，只提供通用的宿主能力。每个启用的插件都由 Agent 作为**独立 Worker 进程**启动，再通过本机 IPC 通信。插件启动时必须先完成握手，声明自己的动作、异步动作、流和桥接能力；只有进入「就绪」状态的 Worker，才会收到业务请求。

```mermaid
flowchart TB
    accTitle: Agent 内部结构、插件运行与任务调度

    panel["面板 Panel<br/>按节点实际能力<br/>提交动作"]

    subgraph pluginProcess["插件 Worker 进程 · 每个插件独立"]
        worker["业务 Worker<br/>进程 · Docker<br/>终端 · 文件<br/>联网 · 游戏部署"]
    end

    subgraph hostProcess["Agent 宿主进程"]
        ingress["节点接入<br/>鉴权 · 解码<br/>请求校验"]
        route["能力路由<br/>核对就绪能力<br/>与 Worker 代次"]
        registry["插件生命周期<br/>验包 · 启停<br/>就绪登记 · 换代"]
        store[("任务存储 SQLite<br/>持久队列<br/>任务状态")]
        scheduler["任务调度器<br/>按空槽领取任务"]
        bridge["宿主桥接<br/>按声明转发"]

        ingress -->|"同步动作"| route
        ingress -->|"异步动作：先持久入队"| store
        store -->|"等待领取的任务"| scheduler
        scheduler -->|"按配额领取"| route
        route -->|"本机 IPC 调用 / 流"| worker
        worker -->|"任务回执与进度"| scheduler
        scheduler -->|"写入结果与终态"| store
        registry -.->|"仅就绪 Worker 进入路由"| route
        registry -.->|"启动、停用、切换代次"| worker
        worker <-->|"声明式桥接"| bridge
    end

    subgraph runtimeBox["实例运行层"]
        runner["独立 Runner<br/>原生游戏进程<br/>终端会话"]
        engine["Docker Engine<br/>容器实例"]
    end

    panel -->|"gRPC 请求"| ingress
    ingress -->|"同步结果 / 任务编号"| panel
    worker -->|"进程管理"| runner
    worker -->|"容器管理"| engine
```

围绕这张图，有四件事值得先记住：

* **插件是一个独立进程，不是 Agent 里的一个函数。** 启用插件时 Agent 启动对应的 Worker；停用或卸载时先让 Worker 正常退出。安装和更新会核对包签名、平台架构、Agent 版本与依赖，失败时给出具体原因，不把请求转发给不兼容或未就绪的插件。
* **同步动作直接返回，耗时操作交给持久任务。** 查询状态之类的短动作走同步调用。插件把部署、安装、批量文件操作等耗时动作声明为「异步动作」；Agent 先写入 SQLite 任务队列并立即返回任务编号，随后由调度器按空槽领取、派发给 Worker。调度器默认最多同时执行 8 个任务，同一插件同时只执行 1 个。
* **任务的生命周期由 Agent 记录，不靠浏览器记住。** 刷新页面或断开连接不会取消已经受理的任务。再次查询时使用原任务编号；如果节点重启或 Worker 未返回确定回执，任务会标为结果未知，不会自动重跑，先核对任务和实际节点状态再决定下一步。
* **插件之间通过宿主桥接协作。** 例如部署插件需要下载文件或写节点文件时，经宿主调用提供该能力的 `network.egress` 或 `file.manager`，不各自重复实现一套联网和文件访问。只有提供方声明且已就绪的能力才能被调用。

### 一次请求怎样执行

```mermaid
sequenceDiagram
    accTitle: 一次请求从面板到插件和实例的时序
    autonumber
    participant P as 面板
    participant A as Agent 宿主
    participant D as 任务调度器
    participant W as 插件 Worker
    participant R as Runner / Docker

    Note over P,W: 同步动作
    P->>A: gRPC 调用
    A->>W: 按就绪能力经 IPC 派发
    W-->>A: 结果或明确错误
    A-->>P: 同步响应

    Note over P,D: 异步动作
    P->>A: 调用已声明的异步动作
    A->>D: 持久化 queued 任务
    A-->>P: 返回任务编号
    D->>A: 有空执行槽时领取
    A->>W: 核对代次后派发
    W-->>A: 进度、确定回执或错误
    A->>D: 记录回执与终态
    P->>A: 按原编号查询
    A->>D: 读取任务快照
    D-->>A: 状态、进度或结果
    A-->>P: 返回任务状态

    Note over W,R: 插件操作实例
    W->>R: 启动、停止或查询
    R-->>W: 操作回执
```

异步任务会按 `queued` → `running` → 终态流转；终态包括成功、失败、已取消和结果未知。排队中的任务可以取消；正在运行的任务只有声明了协作取消的动作才能请求取消，而且「已请求取消」不等于 Worker 已经停止或清除了产物。任务卡上的状态、节点任务和业务最终结果分别核对，详见[任务中心与操作查证](./usage/tasks.mdx)。

### 插件如何安装与更新

插件包安装、启用、停用、重载和卸载都经过 Agent 的插件生命周期管理，不需要重编 Agent。更新一个插件时，Agent 先验证新包，再启动新代次的 Worker；新 Worker 通过就绪检查后才会切换请求路由，旧代次按排空流程退出。支持原位重载的插件可以在同一个 Worker 里应用新配置，不更换代次。

因此，更新插件通常只会短暂影响该插件自身的调用。`process.native`、`process.docker`、`terminal.pty` 等插件对应的实例或会话，仍由独立 Runner、PTY Runner 或 Docker Engine 持有，不会因为 Worker 换代而被一并停止。

## 管理请求与文件正文分开走

文件相关操作分成两层：

* **控制走 gRPC。** 创建文件任务、查询进度、列目录等仍由面板授权，经 Agent 路由到 `file.manager` 插件处理。
* **正文走 HTTP(S)。** 上传、下载的文件字节使用短期票据，满足条件时由浏览器直接连接节点的文件接口；节点的地址或证书不适合浏览器直连时，可以按节点改用面板代理。代理只改变正文经过哪里，不改变面板对用户的权限校验。

这与节点管理不是同一条通道。无论文件直传还是经面板代理，节点上的业务能力都只由 Agent 和插件执行；文件正文不会进入任务队列，也不经过 gRPC 字节流。操作方式和限制见[实例文件管理](./usage/instance-files.mdx)。

## 为什么管理组件重启不会带走游戏

游戏实例的生命周期独立于管理进程。原生游戏进程由独立的 Runner 持有，终端会话由 PTY Runner 持有，容器实例由 Docker Engine 持有；Agent 和插件 Worker 只负责发出启动、停止、查询等指令。

所以，面板重启、Agent 重启或兼容的插件热重载，都不会因此主动停止正在运行的游戏。管理连接恢复后，可以继续按原实例编号和运行代次管理这些实例。这里说的是管理组件重启的默认行为；升级前仍应按[更新](./update/index.mdx)核对在途任务，并区分「重启管理组件」和「重启或停止某个游戏实例」。

## 继续阅读

* [宿主机安装（推荐）](/docs/deploy/)：安装面板和 Agent，选择单机或多节点模式。
* [添加节点](./usage/add-node.mdx)：把更多游戏服务器接入同一面板。
* [创建与管理实例](./usage/manage-instances.mdx)：运行方式、实例状态和电源操作。
* [更新](./update/index.mdx)：更新面板、Agent 和插件，以及回退方式。

***

技术方案与核对（供开发，默认收起）

### 协议与数据边界

* 浏览器、REST 客户端和 MCP 客户端只进入面板；网页与实时界面使用 HTTP(S) 和 WebSocket。面板负责用户会话、角色和实例权限，节点接入验证节点凭据，不在 Agent 内重复实现面板的用户授权体系。
* 面板到 Agent 的正式接口是 gRPC `gsm.agent.v1`，使用 Protobuf 定义和 HTTP/2 传输。节点默认 HTTPS/TLS，只有两端显式配置时才允许明文 HTTP/2，不自动降级。单机首装的本机 Agent 只监听 `127.0.0.1:4941` 的明文 HTTP/2 回环。
* 插件管理、业务调用、任务和流分别由 `PluginManagementService`、`PackageService`、`PluginService`、`TaskService`、`ResourceService`、`TerminalService` 和 `FileTransferService` 等节点 gRPC 服务承接；旧节点缺少的方法返回 `UNIMPLEMENTED`。面板不直接连接 Worker，Worker 业务调用由 Agent 接收并经本机 IPC 派发。
* `file.manager` 的文件控制走 gRPC；正文使用标准 HTTP(S) GET/PUT 和短期票据，可由浏览器直连节点的文件入口，也可按节点配置经面板代理。目录授权、归档路径、冲突和下载限速的完整边界以[实例文件管理](./usage/instance-files.mdx)及其技术方案为准。

### 插件 Worker 与生命周期

* Worker 是 Agent 启动的独立子进程，stdin/stdout 是版本化 IPC 通道；日志写 stderr，由 Agent 转存到节点日志。启动先握手 `Hello`，再加载配置、运行 `on_start`，最后发 `Ready` 发布插件 ID、版本、动作、流和桥接能力。Agent 在 5 秒内未收到 `Ready` 视为启动失败，未就绪的能力不进入路由。
* 插件安装、签名校验、平台/架构与 Agent 兼容性核对、依赖校验、启停、更新、回退和卸载由生命周期事务处理。新 Worker 就绪后才切换到新代次；旧代次排空退出，不能确认退出时不会误删其仍在使用的文件。原位配置重载保持 Worker 代次，普通更新会启动新代次。签名例外、部署锁和回退步骤以[更新](./update/index.mdx)为准。
* Agent 宿主独占插件任务 SQLite 存储。Worker 只能经 SDK 提交、查询、取消本插件任务和汇报进度，不能直连任务库；业务插件不自建脱离框架追踪的后台队列。
* 插件间通过宿主桥接调用提供方声明的能力，例如 `network.egress` 提供 `gsm.network`，`file.manager` 提供 `file.manager.fs`。桥接是同一节点内的插件协作，不是对外暴露的网络 RPC；提供方未就绪、未安装或未声明操作时调用明确失败。

### 持久任务调度语义

* 异步动作在提交时先持久化为 `queued` 并立即返回任务快照。调度器在有执行空槽时从队列领取；领取前和派发前都核对插件、就绪状态、版本、载荷摘要、Worker 代次和动作声明。节点最多同时执行 8 个任务，同一插件同时最多 1 个。
* 任务状态为 `queued`、`running`、`succeeded`、`failed`、`cancelled` 或 `outcomeUnknown`。同一个 `(插件, 动作, request_id)` 提交相同输入返回原任务，输入不同则以 `ALREADY_EXISTS` 拒绝。
* 排队任务与领取操作在存储层原子互斥，取消成功后未领取的任务不会再执行。运行中的取消只适用于声明的协作取消动作；只有 Worker 确认停止且没有发布产物才进入 `cancelled`，无法确认时返回 `outcomeUnknown`，先核对实际结果。
* 节点重启后，没有确定回执的运行中任务转为 `outcomeUnknown`，不会自动重跑；先按原任务编号查询节点任务、回执和实际业务状态。进度汇报是尽力而为，不作为终态依据。
* 业务调用、任务载荷与流有独立上限：单个 Worker 最多同时处理 64 个调用，单 IPC 帧 4 MiB；单个任务输入或输出 256 KiB，未完成任务最多 1024 条，单 Worker 最多 16 条并发流。完整约束见[动作与异步任务](/docs/agent-dev/actions-and-tasks/)和[流与插件间调用](/docs/agent-dev/streams-and-bridge/)。

### 实例生命周期

* 原生游戏由独立 Runner 持有，容器由 Docker Engine 持有，终端会话由独立 PTY Runner 持有；游戏、容器与终端不属于 Agent 进程或插件 Worker 的生命周期。面板或 Agent 重启、兼容的插件换代或重载，不主动停止这些已运行的实例。
* 插件回归路由时核对 Worker 代次和包摘要，不把旧代码的任务或流转给新代次。实例的停止、重启、立即终止和删除语义见[创建与管理实例](./usage/manage-instances.mdx)；升级前的在途任务核对和回退边界见[更新](./update/index.mdx)。

---

> 原文路径：/GSM-Docs/docs/deploy/architecture/（本文由 GSManager 文档站自动生成，供大模型阅读）
