# 插件开发概览

**Agent 只做连接、能力发现、插件管理和任务调度，业务都由插件实现。** 插件是一个独立进程，可以单独安装、更新、禁用和重载，不要求重编或重启 Agent。

```mermaid
flowchart LR
    accTitle: 面板、Agent 与插件 Worker 的关系
    panel["面板 Panel"] -->|"gRPC · gsm.agent.v1"| agent["节点 Agent · 连接、插件、任务调度"]
    agent -->|"本机 IPC（stdin / stdout）"| worker["插件 Worker · 你写的业务"]
    worker -->|"任务、配置、桥接请求"| agent
```

## 插件能用什么

| 来源                | 内容                                           |
| ----------------- | -------------------------------------------- |
| `gsm-plugin-sdk`  | 动作声明与调用、生命周期钩子、配置、持久任务、流、插件间桥接               |
| Agent 宿主          | 任务持久化与调度、配置文件读写与重载、插件安装与热更新、节点状态目录           |
| `gsm-network-sdk` | 经 `network.egress` 插件出站联网：请求、下载、上传、WebSocket |
| `gsm-file-sdk`    | 经 `file.manager` 插件读写节点文件                    |

插件不直接访问任务数据库，也不自己起后台队列；耗时操作交给 Agent 的持久任务框架。

## 文档顺序

| 页面                                       | 内容                              |
| ---------------------------------------- | ------------------------------- |
| [快速开始](./quick-start.mdx)                | 写一个最小插件，在开发环境里构建、启用、调用和测试       |
| [动作与异步任务](./actions-and-tasks.mdx)       | 动作契约、错误码、同步调用、持久任务、进度与取消        |
| [配置与生命周期](./config-and-lifecycle.mdx)    | 启动与退出钩子、配置文件、原位重载、Worker 运行环境   |
| [流与插件间调用](./streams-and-bridge.mdx)      | 终端、文件传输、资源订阅三种流，以及插件之间的桥接       |
| [打包、安装与签名](./packaging-and-release.mdx)  | `plugin.json`、构建清单、离线包、签名、安装与回退 |
| [约束与交付](./constraints.mdx)               | 项目规则对插件的要求、验证和交付方式              |
| [命令行、调试与开发构建](./cli-and-diagnostics.mdx) | 开发菜单、手工 CLI、日志参数、构建缓存、自动签名和开发排查 |

## 开始之前

* 检出 [GSM-agent](https://github.com/GSManagerXZ/GSM-agent) 仓库，准备 Rust/Cargo 和对应平台的链接器。工具链版本以仓库根目录的 `Cargo.toml` 为准（`rust-version = "1.94"`，edition 2024）。
* 建议按这个顺序读现有插件：
  1. `plugins/demo-echo`：动作、输入校验和异步任务提交。
  2. `plugins/demo-identity`：配置、校验和原位重载。
  3. `plugins/node-monitor`：一个完整的最小插件，以及不启动 Agent 的 Worker 级测试。
  4. `plugins/process-native`：流、桥接、协作取消和独立 Runner 的完整例子。
* 面板如何发现和调用插件，由仓库里的 `proto/gsm/agent/v1/agent.proto` 和 `docs/constraints/node-protocol.md` 规定。本栏目只讲插件一侧。

> **以仓库当前版本为准** 本栏目依据 GSM-agent 的源码和开发文档编写。SDK 的接口和行为可能随版本变化，动手前请对照仓库里对应版本的 `crates/plugin-sdk`。

---

> 原文路径：/GSM-Docs/docs/agent-dev/（本文由 GSManager 文档站自动生成，供大模型阅读）
