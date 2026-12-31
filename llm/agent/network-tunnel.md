# 内网穿透插件

`network.tunnel` 是独立节点插件，`frp` 是内置驱动。以下是 **Agent 调用方**的操作顺序，不是面板页面说明。节点支持 Windows、Linux x86_64。使用[签名插件安装或更新入口](./packaging-and-release.mdx)，先确认 Agent ≥ 0.8.0、`network.egress` ≥ 0.1.1 已就绪。安装插件并不会同时安装 `frpc`。

1. 在选定节点读取能力和 `tunnel.client.get`。未安装时调用 `tunnel.client.install`。首次安装解析 [FRP 官方最新稳定版](https://github.com/fatedier/frp/releases/latest)，已有可用版本时不下载、不升级。官方 API 限流、缺少 SHA-256 或系统禁止执行时，先核对错误和安装状态，不要改用来历不明的客户端。
2. 用 `tunnel.target.save` 保存自备 `frps` 的连接信息，再用返回的修订调用 `tunnel.target.verify`。优先选系统信任或指定 CA。`encryptionOnly` 表示**仅加密、未验证服务端身份**，只能主动指定；验证失败不会自动切换到该模式。没有启用的代理时，验证结束即退出，列表显示最近验证结果，不维持空连接。
3. 每条映射单独调用 `tunnel.create`，按 `tunnelId` 查 `tunnel.list`。`online` 只说明上游已注册。公网可达性、游戏监听和防火墙须分别核对。开关用 `tunnel.setEnabled` 指明目标值；`tunnel.delete` 撤销后只留下删除回执。多节点分别调用实例所属节点，不能借用另一节点的回环地址。
4. 手动调用 `tunnel.client.checkUpdate`。先列出正在使用这个驱动的隧道，确认可短暂中断后，使用候选编号和当前版本调用 `tunnel.client.update`。候选变化须重新查新。没有后台升级；更新验证失败会尝试恢复原版本及运行状态。若恢复未确认，先查原任务和客户端、隧道列表，不要直接再发一次更新。
5. 卸载前关闭该节点全部 FRP 隧道并确认 `disabled`，再调用 `tunnel.client.uninstall`。只移除受管客户端及其缓存，不移除插件、服务端配置、隧道绑定或历史。重新安装不会打开已关闭的隧道。更新插件本身另走签名插件入口，先备份节点私有数据；回退使用兼容旧签名包及对应备份。

技术方案与核对（供开发，默认收起）

先查 `NodeService/ListCapabilities`，核对 `network.tunnel` 的动作、输入和输出 Schema。下面每行是一次 `PluginService/Invoke` 的 `action` 与 `input`；外层另传 `pluginId: network.tunnel` 和唯一稳定的 `requestId`。示例的修订、版本、候选和地址都要换成对应节点的实际值。第一行之外均指定 `providerId`。

```jsonl
{"action":"tunnel.providers.list","input":{}}
{"action":"tunnel.client.get","input":{"providerId":"frp"}}
{"action":"tunnel.client.install","input":{"providerId":"frp"}}
{"action":"tunnel.target.save","input":{"providerId":"frp","targetId":"edge","name":"游戏入口","serverAddress":"edge.example.org","serverPort":7000,"tlsMode":"system"}}
{"action":"tunnel.targets.list","input":{"providerId":"frp"}}
{"action":"tunnel.target.verify","input":{"providerId":"frp","targetId":"edge","targetRevision":"保存返回的 revision"}}
{"action":"tunnel.create","input":{"providerId":"frp","targetId":"edge","targetRevision":"保存返回的 revision","tunnelId":"world-tcp","protocol":"tcp","localAddress":"127.0.0.1","localPort":25565,"publicPort":31000}}
{"action":"tunnel.list","input":{"providerId":"frp","tunnelId":"world-tcp"}}
{"action":"tunnel.client.checkUpdate","input":{"providerId":"frp"}}
{"action":"tunnel.client.update","input":{"providerId":"frp","expectedVersion":"当前 version","candidateId":"lastCheck.candidateId"}}
{"action":"tunnel.setEnabled","input":{"providerId":"frp","tunnelId":"world-tcp","expectedRevision":"最新隧道 revision","enabled":false}}
{"action":"tunnel.client.uninstall","input":{"providerId":"frp","expectedVersion":"当前 version"}}
{"action":"tunnel.delete","input":{"providerId":"frp","tunnelId":"world-tcp","expectedRevision":"关闭后的 revision"}}
```

* **短调用**：驱动列表、客户端状态、服务端列表、隧道列表及保存配置。保存为全量替换；新建省略 `expectedRevision`，修改需带原修订且没有隧道引用。可选 `token` 只经受保护的短调用传入；省略表示空令牌。`tlsMode` 取 `system`、`customCa`（带 `caPem`）或 `encryptionOnly`，可指定 `serverName`。不要把凭据放入异步任务、调试记录、URL 或请求号。相同保存请求号与相同输入可查回原结果，换参数会冲突。
* **客户端可用性**：`tunnel.client.get` 的 `installed` 表示存在受管安装记录，`available` 表示记录对应的程序可用。正常首次安装前两个字段都为 `false`，不是平台不受支持。若 `installed=true`、`available=false`，先核对并关闭该节点的隧道，再卸载重装；安装不会覆盖异常版本。
* **持久任务**：客户端安装、查新、更新、卸载，服务端验证及单条创建、开关、删除。客户端四个动作支持协作取消，提交后以实际结果为准。下载限定官方发行平台资产，校验长度和 SHA-256，再核实程序版本、配置及切换后的原在线代理。状态的 `sha256` 为程序摘要，`release.archiveSha256` 为官方归档摘要。`lastCheck` 是历史快照，用 `checkedAt` 判断时间；`updateAvailable` 为真才可提交更新。`cleanupPending` 为真时仍有待清理项，不能仅根据 `installed` 判断卸载完成。
* **回执丢失**：断线不等于取消。先按[任务协议](./actions-and-tasks.mdx)调用 `TaskService/GetTask`，已有编号传 `{"taskId":"原任务号"}`，否则传 `{"submissionKey":{"pluginId":"network.tunnel","action":"tunnel.create","requestId":"原请求号"}}`。再按原对象查询，不生成新号自动重发。相同提交键不同参数由宿主判冲突。更新后检查实际版本和每条原在线隧道；卸载后核对 `installed=false`、`cleanupPending=false` 和关闭状态。
* **状态核对**：`revision` 是持久意图修订，`generation` 是进程代次，均按字符串处理。任务结束不等于映射成功，须读 `state`、`reason` 和 `observedAt`。`pending` 等待回执，`offline` 没有连接，`error` 表示认证、注册等失败，`unknown` 表示证据不足；`enabled` 是期望值，启用中的客户端可能自行重连。`tunnel.list` 可按 `targetId`、`tunnelId` 过滤，按隧道号还会返回 `deleted` 数组。撤销只确认本地代理已移除，删除回执为 `localRevoked=true`、`upstreamConfirmed=false`，不保证公网端口已释放或已建立的游戏连接立即结束。
* **运行归属**：同一服务端配置共用一个受管客户端，代理名含节点私有随机标识和隧道标识摘要。Worker 交接时通过独占锁重读意图；进程由 Windows 作业或 Linux 父进程死亡信号回收，重新启动前核对租约。只读查询不触发恢复。升级时先旁路校验，原在线代理核对成功后才提交新版本；切换前异常退出仍以原版本为准。运行配置和令牌属于节点私有目录，备份须同等保护。插件不安装 `frps`，不修改游戏、Docker、端口开放规则或节点信任。

---

> 原文路径：/GSM-Docs/docs/agent-dev/network-tunnel/（本文由 GSManager 文档站自动生成，供大模型阅读）
