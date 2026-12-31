# 快速开始

本页带你在 GSM-agent 仓库里写一个 `example.hello` 插件：调用它的 `hello` 动作，返回一句问候。

## 一、写最小插件

在 `plugins/hello/` 下建两个文件。

**`Cargo.toml`**

```toml
[package]
name = "gsm-plugin-hello"
version = "0.1.0"
edition.workspace = true
rust-version.workspace = true

[dependencies]
anyhow.workspace = true
gsm-plugin-sdk = { path = "../../crates/plugin-sdk" }
serde_json.workspace = true
tokio.workspace = true
```

**`src/main.rs`**

```rust
use gsm_plugin_sdk::{Action, Call, CallError, serve};
use serde_json::{Value, json};

fn action() -> Action {
    Action {
        name: "hello".into(),
        input_schema: json!({
            "type": "object",
            "required": ["name"],
            "properties": { "name": { "type": "string", "title": "名称" } }
        })
        .as_object()
        .unwrap()
        .clone(),
        output_schema: json!({
            "type": "object",
            "properties": { "message": { "type": "string" } }
        })
        .as_object()
        .unwrap()
        .clone(),
    }
}

#[tokio::main(flavor = "current_thread")]
async fn main() -> anyhow::Result<()> {
    serve("example.hello", env!("CARGO_PKG_VERSION"), vec![action()], |call: Call| async move {
        if call.action != "hello" {
            return Err(CallError::unknown_action());
        }
        let Some(Value::String(name)) = call.input.get("name") else {
            return Err(CallError::invalid("name must be a string"));
        };
        Ok(json!({ "message": format!("hello, {name}") })
            .as_object()
            .unwrap()
            .clone())
    })
    .await
}
```

`serve` 是 SDK 里最简单的入口：注册插件 ID、版本和动作列表，并提供一个处理器。处理器收到一次调用，返回一个 JSON 对象或一个错误。

> **不要向 stdout 输出日志** 插件的 stdin 和 stdout 是它和 Agent 之间的 IPC 通道。日志写到 stderr，Agent 会把它转存到节点日志里。

## 二、登记到工作区

在仓库根目录的 `Cargo.toml` 里，把 `"plugins/hello"` 加进 `members` 数组，现有的成员保持不变。

再在 `plugins/build-manifest.json` 的 `plugins` 数组里加一项。构建工具只打包这里登记的插件。

```json
{
  "id": "example.hello",
  "package": "gsm-plugin-hello",
  "binary": "gsm-plugin-hello",
  "version": "0.1.0",
  "name": "示例：问候",
  "description": "返回一句问候，用于验证插件链路。",
  "defaultSelected": false,
  "defaultEnabled": false,
  "supportedTargets": [
    {"os": "windows", "arch": "x86_64"},
    {"os": "linux", "arch": "x86_64"}
  ],
  "probe": {"action": "hello", "input": {"name": "health"}}
}
```

`package` 是 Cargo 包名，`binary` 是构建产物的文件名，两者可以相同。字段说明见[打包、安装与签名](./packaging-and-release.mdx)。

## 三、构建、启用并调用

在仓库根目录运行开发入口：Windows 用 `pwsh -File .\dev.ps1`，Linux 用 `sh ./dev.sh`。它使用工作区里的独立开发状态 `.gsm-dev`，不碰正式安装。

1. 菜单 **2**，选择「指定插件」，勾选 `example.hello` 并构建。
2. 询问是否应用到当前开发环境时选是。新补装的插件保持禁用。
3. 菜单 **3 → 4 启用已安装的插件**，启用 `example.hello`。
4. 菜单 **1** 启动 Agent 和调试客户端，在客户端刷新能力后调用 `hello`。

调试客户端会按动作的输入结构生成表单。高级模式可以直接发送 `PluginService/Invoke`：

```json
{"requestId":"hello-01","pluginId":"example.hello","action":"hello","input":{"name":"GSManager"}}
```

只构建、不应用时，在第 2 步选否即可。

## 四、插件是怎样被启动和调用的

```mermaid
flowchart TD
    accTitle: 插件 Worker 的启动与调用顺序
    hello["Agent 发 Hello：IPC 主版本和已支持的协议"] --> start["装载配置，运行 on_start"]
    start --> ready["Worker 回 Ready：插件 ID、版本、动作、异步动作"]
    ready --> call["Agent 发 Call：requestId、action、input"]
    call --> reply["Worker 回 Result 或 Error"]
    reply --> shutdown["Agent 发 Shutdown，运行 on_stop 后退出"]
```

Agent 启动 Worker 后，5 秒内收不到 `Ready` 就视为启动失败。`on_start` 返回错误时不会发布能力，Worker 直接退出。

## 五、不启动 Agent 的 Worker 级测试

插件的 stdin 和 stdout 是长度前缀的 JSON 帧，SDK 导出了读写函数。集成测试可以自己启动 Worker，按帧对话。`plugins/node-monitor/tests/worker.rs` 就是这种写法。

**`tests/worker.rs`**

```rust
use gsm_plugin_sdk::{WorkerFrame, read_frame, write_frame};
use serde_json::json;
use std::process::Stdio;
use tokio::process::Command;

#[tokio::test]
async fn hello_round_trip() -> anyhow::Result<()> {
    let mut child = Command::new(env!("CARGO_BIN_EXE_gsm-plugin-hello"))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .kill_on_drop(true)
        .spawn()?;
    let mut input = child.stdin.take().expect("stdin");
    let mut output = child.stdout.take().expect("stdout");

    write_frame(&mut input, &json!({"type": "hello", "ipcMajor": 1})).await?;
    let Some(WorkerFrame::Ready { plugin_id, actions, .. }) = read_frame(&mut output).await? else {
        anyhow::bail!("Worker 未就绪");
    };
    assert_eq!(plugin_id, "example.hello");
    assert_eq!(actions.len(), 1);

    let request = json!({
        "type": "call",
        "sequence": 1,
        "requestId": "test-1",
        "action": "hello",
        "input": {"name": "GSManager"}
    });
    write_frame(&mut input, &request).await?;
    let Some(WorkerFrame::Result { output, .. }) = read_frame(&mut output).await? else {
        anyhow::bail!("没有收到结果");
    };
    assert_eq!(output["message"], "hello, GSManager");

    write_frame(&mut input, &json!({"type": "shutdown"})).await?;
    drop(input);
    assert!(child.wait().await?.success());
    Ok(())
}
```

只用 `serve` 或 `serve_with_hooks` 的插件，Hello 里带 `ipcMajor` 就能启动。用 `serve_with_tasks` 的插件还要求 Hello 声明 `taskProtocol: 1`，否则 Worker 启动失败。

业务逻辑尽量写成不依赖网络、数据库和 Worker 的函数，单元测试直接测它；`demo-echo` 的 `src/action.rs` 是这种写法。

---

> 原文路径：/GSM-Docs/docs/agent-dev/quick-start/（本文由 GSManager 文档站自动生成，供大模型阅读）
