# 流与插件间调用

除了单次请求和响应，插件还可以声明流方法，承接节点上的 gRPC 流式服务；也可以通过桥接调用同一节点上的其他插件。

## 流

用 `serve_with_streams` 注册动作、异步动作和流方法，并提供流处理器。

```rust
pub async fn serve_with_streams<F, Fut, S, SFut>(
    plugin_id: &str,
    version: &str,
    actions: Vec<Action>,
    async_actions: Vec<String>,
    streaming_methods: Vec<StreamMethod>,
    handler: F,
    on_stream: S,
    hooks: Hooks,
) -> Result<()>
```

流处理器签名是 `Fn(StreamMethod, Vec<u8>, StreamPeer)`。`payload` 是打开流时的首帧，`peer` 是这一条流的两端。

### 三种流方法

| `StreamMethod`   | 对应的节点服务                                | 用途                                           |
| ---------------- | -------------------------------------- | -------------------------------------------- |
| `TerminalAttach` | `/gsm.agent.v1.TerminalService/Attach` | 双向流：向指定运行代次发送输入和窗口尺寸，返回带序号的输出、resize 结果和退出事件 |
| `FileTransfer`   | `/gsm.agent.v1.FileTransferService`    | 文件传输的控制帧；正文按票据由浏览器经 HTTP(S) 直连节点，不经过面板       |
| `ResourceWatch`  | `/gsm.agent.v1.ResourceService/Watch`  | 服务端流：推送绑定同一运行代次的资源读数                         |

声明了非空的流方法，就要求宿主支持流协议；方法重复也会让 Worker 启动失败。`plugins/process-native` 声明了 `TerminalAttach` 和 `ResourceWatch`。

### 收发规则

* `peer.split()` 把流拆成输入队列和输出端。
* **输出靠额度驱动。** 初始没有额度，宿主每次 `Poll` 只允许发一个事件。`StreamOutput::send(payload)` 会先等额度再写出；放弃等待不会撤销已排队的帧。
* 单帧载荷不超过 64 KiB，一个 Worker 最多 16 条并发流，输入队列最多 16 帧。
* 输入队列满时只关闭这一条流；处理器也可以主动丢掉输入端，只订阅输出。
* 处理器返回 `Ok(())` 表示流正常结束，返回 `Err(StreamError)` 时错误随关闭帧送出。被取消时处理器会被中止。
* 不要把订阅移进脱离处理器的后台任务。正常退出和 IPC 错误都会回收 SDK 管理的流处理器。

`StreamError` 的 `code` 有 `InvalidArgument`、`NotFound`、`Unavailable`、`ResourceExhausted`、`Internal` 五种。

### 配套的数据结构

* **资源**：`gsm_plugin_sdk::resource` 定义 `ResourceQuery`、`ResourceSample`、`ResourceLimits`，以及短查询动作名 `instance.resources.get`。字节数和计数用十进制字符串，缺省表示不可用，不等于零。
* **文件传输**：`gsm_plugin_sdk::file_transfer` 定义 `Create`、`Status`、`Begin` 三种控制请求和票据、快照结构。

## 插件间桥接

同一节点上的插件通过宿主互相调用。调用方声明导入，提供方声明导出并给出处理器。

```rust
// 调用方
Hooks::default().with_bridge_imports(vec![gsm_network_sdk::import()])

// 提供方
Hooks::default().with_bridge_exports(
    vec![BridgeCapability {
        provider_id: "process.native".into(),
        contract: "gsm.jdk-guard".into(),
        version: 1,
        operations: vec!["jdkProbe".into(), "jdkRemove".into()],
    }],
    |operation, params, stream| async move { /* 处理并通过 stream 回执 */ Ok(()) },
)
```

* `BridgeCapability` 由 `provider_id`、`contract`、`version`、`operations` 组成。宿主只转发声明过的操作。
* 调用方用 `context.bridge.open(provider_id, contract, version, operation, params)` 打开一条桥接流。成功只表示本地已入队；远端拒绝以终态错误送达，不能据此自动重试。
* `BridgeStream` 提供 `send_data`、`send_event`、`send_eof`、`close` 和 `recv`。收到的消息是 `Data`、`Event` 或 `Eof`。
* `context.bridge` 只在本次调用内有效。调用结束后，它打开的流会被关闭，回执的错误码是 `cancelled`。
* 宿主没有协商桥接协议时，桥接不可用，`open` 直接返回不可用错误。

| 上限      | 值              |
| ------- | -------------- |
| 并发桥接流   | 16             |
| 输出信用    | 4              |
| 单帧数据或事件 | 64 KiB，且数据不能为空 |
| 错误码长度   | 64 字符          |
| 错误信息长度  | 2048 字符        |

### 现成的 SDK

| SDK               | 提供方              | 能力                                                         | 用法                                                                   |
| ----------------- | ---------------- | ---------------------------------------------------------- | -------------------------------------------------------------------- |
| `gsm-network-sdk` | `network.egress` | `gsm.network` v1：`request`、`download`、`upload`、`websocket` | `NetworkClient::new(&context)`                                       |
| `gsm-file-sdk`    | `file.manager`   | `file.manager.fs` v1：列目录、改名、复制、删除、读写等 10 个操作               | 短操作用 `FileClient::new(bridge)`，长操作用 `FileClient::for_task(&context)` |

两者的长操作都只能在宿主正在执行的任务里发起。

出站联网的例子，节选自 GSM-agent 使用文档：

```rust
use gsm_network_sdk::{DownloadOptions, NetworkClient, RequestOptions, UploadOptions};
use std::num::NonZeroU64;

// 在框架已领取的任务处理器中；URL、源文件和目标由具体业务生成。
let network = NetworkClient::new(&context);
let request = RequestOptions::new(download_url, "example-plugin/1.0");
let mut download = DownloadOptions::new(request, destination);
download.max_bytes_per_second = NonZeroU64::new(1_048_576); // 本次下载 1 MiB/s
let downloaded = network.download(download, |_| {}).await?;
```

* 短请求最长 5 秒，请求和响应缓冲各最多 1 MiB；大正文用流式收发。
* 默认不限速；限速只作用于本次文件正文。
* 下载默认不覆盖目标，设置 `overwrite` 才替换，也可以用 `sha256` 比对。
* 节点令牌、服务凭据、签名 URL 和原始正文不要写进任务输入、回执、日志或调试历史。
* 普通 HTTP 请求自动协商 HTTP/1.1 或 HTTPS 上的 HTTP/2，也可显式选择 HTTP/2、明文 h2c 或 HTTP/3；不会关闭 TLS 校验或把失败静默降级为明文。`ws`/`wss` 是独立的 RFC 6455 握手，SSE 是单向 HTTP 流，不等同于 HTTP/2 或 HTTP/3 扩展 CONNECT。上传默认以原始 `PUT` 发送，也支持 `POST` 和 multipart；创建下载文件通常以 `0600` 发布，不复制旧 inode、属主或 ACL，Windows 覆盖前核对原所有者和 DACL，最后一次核对与提交不是文件系统的条件原子写。
* 流式接口包括 `request_stream`、`connect_ws`、`subscribe_sse` 等，调用方必须显式完成请求正文；提前丢弃未完成的流表示取消。回调中的进度样本会尽量同时报告给当前已领取任务；实际 HTTP 错误状态应交给业务作为普通响应处理，不因收到响应就当作业务成功。每次传输中断先查原任务或实际目标，不能自动重发。

### 依赖声明

* 只有整个插件确实离不开提供方时，才在构建清单的 `dependencies` 里声明硬依赖。
* 否则要自己处理未安装、已禁用、未就绪或不兼容的报错，不能悄悄直连。
* 桥接 SDK 是插件之间的本机通道，不是远程可调用的通用代理。授权由消费插件的业务定义。

---

> 原文路径：/GSM-Docs/docs/agent-dev/streams-and-bridge/（本文由 GSManager 文档站自动生成，供大模型阅读）
