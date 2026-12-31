# 动作与异步任务

面板通过 `PluginService/Invoke` 调用插件动作。每个动作有名字、输入结构和输出结构，都是 JSON Schema。耗时操作声明为异步动作，由 Agent 的持久任务框架排队和执行。

需要对照完整业务流程时，可参考[内网穿透插件：客户端维护与隧道对账](./network-tunnel.mdx)。

## 动作契约

```rust
pub struct Action {
    pub name: String,
    pub input_schema: Object,
    pub output_schema: Object,
}
```

* 动作出现在节点的能力表里，客户端按输入结构生成表单。参数和返回值在网络上用 `google.protobuf.Struct` 传递。
* 需要保留精度的 64 位整数或业务标识，在动态字段里用十进制字符串，不要用浮点数。
* 处理器收到的 `Call` 只有三项：`request_id`、`action`、`input`。返回 `Ok(Object)` 或 `Err(CallError)`。
* `request_id` 标识一次调用，不是「恰好执行一次」的保证。同步调用没有去重。

### 错误码

`CallError` 由 `code` 和 `message` 组成。`CallError::invalid(msg)` 和 `CallError::unknown_action()` 是两个常用构造。

| `CallCode`          | 含义                  | Agent 转成的 gRPC 状态    |
| ------------------- | ------------------- | -------------------- |
| `InvalidArgument`   | 参数或消息无效             | `INVALID_ARGUMENT`   |
| `NotFound`          | 插件或动作不存在            | `NOT_FOUND`          |
| `ResourceExhausted` | 资源或容量用尽             | `RESOURCE_EXHAUSTED` |
| `Unavailable`       | 执行方暂不可用，不能据此推断目标不存在 | `UNAVAILABLE`        |
| `OutcomeUnknown`    | 有副作用的操作已派发，但结果未确认   | `ABORTED`            |
| `Internal`          | 其他内部错误              | `INTERNAL`           |
| `Cancelled`         | 只用于协作取消的收尾回执        | 见下文                  |

错误信息要写清哪一步失败、实际原因、能否重试。操作系统报错保留真实原因，不要静默跳过或伪报成功。

### 单次调用的上限

| 上限                | 值     | 超出时                                   |
| ----------------- | ----- | ------------------------------------- |
| 一个 Worker 同时处理的调用 | 64    | 返回 `ResourceExhausted`                |
| 单个 IPC 帧          | 4 MiB | 结果帧过大时返回 `ResourceExhausted`，并说明动作已派发 |

结果超限时，调用方看到的是「已派发但没有结果」。这类情况按结果未知处理，不要重发。

## 异步任务

用 `serve_with_tasks` 注册全部动作，并列出其中必须由宿主任务执行的动作名。

```rust
pub async fn serve_with_tasks<F, Fut>(
    plugin_id: &str,
    version: &str,
    actions: Vec<Action>,
    async_actions: Vec<String>,
    handler: F,
    hooks: Hooks,
) -> Result<()>
```

* `async_actions` 必须是已注册动作的子集，且不能重复，否则 Worker 启动失败。
* 同步动作和异步动作共用一个处理器，签名是 `Fn(Call, TaskContext)`。`context.task_id` 有值表示这是宿主领取任务后的派发，普通调用为 `None`。
* 宿主会核对动作声明和派发方式，不一致时直接返回「动作声明与宿主任务派发不匹配」。

下面是 `plugins/demo-echo/src/main.rs` 的节选：`echo.submit` 把任务持久入队后立即返回，`echo.delayed` 在被宿主领取后真正执行。

```rust
action::SUBMIT => {
    action::echo(call.input.clone())?;
    let task = context
        .tasks
        .submit(action::DELAYED, call.request_id, call.input)
        .await
        .map_err(|error| CallError {
            code: gsm_plugin_sdk::CallCode::Internal,
            message: error.message,
        })?;
    let snapshot = serde_json::to_value(task)
        .map_err(|_| CallError::invalid("invalid task status"))?;
    let Value::Object(mut receipt) =
        json!({"taskId": snapshot["taskId"], "state": snapshot["state"]})
    else {
        unreachable!();
    };
    Ok(std::mem::take(&mut receipt))
}
action::DELAYED if context.task_id.is_some() => {
    let (output, delay) = action::echo(call.input)?;
    tokio::time::sleep(Duration::from_millis(delay)).await;
    Ok(output)
}
```

### 任务客户端

`TaskContext` 提供 `tasks`（`TaskClient`）、`task_id`、`bridge`，以及 `is_running_task()`。`TaskClient` 的四个方法都是异步的，只操作本插件的任务。

| 方法                                   | 作用                     |
| ------------------------------------ | ---------------------- |
| `submit(action, request_id, input)`  | 持久入队，返回任务快照，不等待执行完成    |
| `get(task_id)`                       | 查询任务快照                 |
| `cancel(task_id)`                    | 请求取消排队任务，或支持协作取消的运行中任务 |
| `report_progress(task_id, progress)` | 汇报非持久进度                |

### 任务状态

| 状态               | 含义                 |
| ---------------- | ------------------ |
| `queued`         | 已持久入队，尚未领取         |
| `running`        | 已被领取，正在执行          |
| `succeeded`      | 执行完成并返回输出          |
| `failed`         | 确定的失败              |
| `cancelled`      | 未派发，或执行方确认未提交并已清理  |
| `outcomeUnknown` | 结果未知，先核对实际情况，不自动重做 |

几条语义：

* **去重**：同一个 `(插件, 动作, request_id)` 提交相同输入，返回原任务；输入不同则报 `ALREADY_EXISTS`。
* **取消**：排队中的任务可以取消，取消和领取在宿主数据库里原子互斥。运行中的任务只有声明了协作取消的动作才能请求取消。
* **断线与重启**：调用方断线不会取消已受理的任务。节点重启后，没有确定回执的运行中任务记为结果未知，不会自动重跑。

### 进度

```rust
context.tasks.report_progress(
    task_id,
    TaskProgress {
        phase: "download".into(),
        bytes_transferred: done,
        total_bytes: Some(total),
        bytes_per_second: None,
    },
).await
```

* 只能在宿主派发的任务里汇报，`task_id` 必须是当前任务的编号，否则返回 `FailedPrecondition`。
* `phase` 不能为空、不超过 96 字节、不含控制字符；`total_bytes` 不能小于已传字节数。
* 进度是尽力而为：队列繁忙时丢弃本次样本，不阻塞业务。总量未知时不要编造百分比。

### 协作取消

用 `Hooks::with_cooperative_task_cancellation` 声明支持运行中取消的异步动作。`plugins/process-native` 为 `instance.sendCommand` 声明了它。

```rust
Hooks::default().with_cooperative_task_cancellation(["instance.sendCommand"])
```

声明的动作必须是不重复的异步动作。宿主没有协商取消协议时，动作照常执行，只是不能请求运行中取消。

处理器里用 `context.is_cancellation_requested()` 在安全点检查，或用 `context.cancelled()` 等待取消请求。写法示意：

```rust
tokio::select! {
    _ = context.cancelled() => {
        cleanup().await;
        return Err(context.complete_cancelled());
    }
    result = work() => result,
}
```

* 取消是一个请求，不代表产物已清除或业务尚未提交。
* 只有确认没有发布任何产物并完成清理后，才返回 `complete_cancelled()`。不能确认时返回 `OutcomeUnknown`，不要用它代替核对。
* 普通调用返回 `Cancelled` 会被 SDK 改成 `OutcomeUnknown`，因为没有收到有效的取消请求。

### 限制和规则

| 项           | 限制      |
| ----------- | ------- |
| 单份任务输入或输出   | 256 KiB |
| 未完成任务总数     | 1024    |
| 同一插件同时执行的任务 | 1       |
| 全节点同时执行的任务  | 8       |

* 不要在执行槽里等待本插件刚排队的子任务。
* 任务输入和输出不放凭据、大文件。
* 不直接读写任务数据库，不自建后台队列，不起脱离框架追踪的后台工作。
* 长期存续的游戏进程、容器和终端不属于任务生命周期，也不随 Worker 重启而停止。
* 依赖任务协议的插件，在构建清单里把 `agentVersionRequirement` 声明为至少 `>=0.3.0`。

---

> 原文路径：/GSM-Docs/docs/agent-dev/actions-and-tasks/（本文由 GSManager 文档站自动生成，供大模型阅读）
