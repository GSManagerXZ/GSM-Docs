# 配置与生命周期

## 启动顺序

1. Agent 启动 Worker 进程，工作目录设为插件所在目录。
2. Agent 发 `Hello`，声明 IPC 主版本和它支持的协议。
3. SDK 装载插件配置（注册了配置才有这一步）。
4. SDK 运行 `on_start` 钩子。
5. SDK 发 `Ready`，发布插件 ID、版本、动作和各项能力。

`on_start` 返回错误时，SDK 发 `StartupFailed` 后退出，能力不会发布。已经做了一半的初始化由插件自己回滚。Agent 在 5 秒内收不到 `Ready` 就视为启动失败。

## 生命周期钩子

`Hooks` 是可选的，按需用建造者方式叠加。

| 钩子          | 何时运行                       | 要求                             |
| ----------- | -------------------------- | ------------------------------ |
| `on_start`  | `Hello` 之后、`Ready` 之前，运行一次 | 返回错误则不发布能力                     |
| `on_stop`   | 收到正常 `Shutdown` 后，运行一次     | IPC 突然断开或被强停时不保证运行             |
| `on_reload` | 协商成功后可多次串行运行               | 3 秒内完成；异步让出执行权、可取消；不脱离框架启动后台工作 |

`on_reload` 里先把外部资源准备好，成功时再切换，避免在成功前改动资源。

## 配置

用 `PluginConfig<T>` 定义一份可序列化的配置。动作和钩子共享同一份配置，`current()` 返回当前快照的 `Arc<T>`；已经取得的快照不受后续发布影响。

| 注册方式                                                 | 重载行为                     |
| ---------------------------------------------------- | ------------------------ |
| `Hooks::with_config(config, validate)`               | 宿主正常停启：旧 Worker 退出后启动新代次 |
| `Hooks::with_config_reload(config, validate, apply)` | 原位重载：同一 Worker 内应用，代次不变  |

* 配置文件路径由 Agent 通过环境变量 `GSM_PLUGIN_CONFIG_PATH` 传入，位置是 `<节点状态目录>/plugin-config/<插件 ID 的 SHA-256>.json`。
* 首次启动没有文件时，SDK 写入默认值；路径上已有文件时不覆盖。
* 文件必须是常规文件、UTF-8 的 JSON，不超过 256 KiB。
* 校验失败不会覆盖磁盘文件。校验错误只返回固定诊断，插件自定义的错误正文不会转发给宿主。
* `apply(old, new)` 成功之后 SDK 才发布新快照；回调失败时保留旧值。
* 每个 Worker 只能用一种重载钩子：`on_reload` 和配置重载不能同时注册。

`plugins/demo-identity` 的写法：

```rust
let config = PluginConfig::new(IdentityConfig {
    label: "default".into(),
});
let hooks =
    Hooks::default().with_config_reload(config.clone(), validate, |old, new| async move {
        if old.label != new.label {
            eprintln!("INFO identity label changed");
        }
        Ok(())
    });
```

动作处理器里用 `config.current()` 取快照。

## 修改配置的方式

| 方式   | 入口                                                                                 |
| ---- | ---------------------------------------------------------------------------------- |
| 节点本机 | 编辑配置文件，再从安装入口「5 管理插件 → 2 重载一个插件」，或在调试客户端点「重载」                                      |
| 远程   | 调试客户端的「编辑配置」，对应 `PluginManagementService` 的 `GetPluginConfig` 和 `SavePluginConfig` |

* 远程保存要带读取时的 `expectedRevision` 和完整 `jsonText`。
* 保存回执要看 `outcome`：`RELOADED` 是已重载，`SAVED` 是只保存，`UNCHANGED` 是无需修改，`RESTORED` 是失败后已恢复，`NEEDS_REVIEW` 需要人工核查。
* 重载请求只带请求号和插件 ID，不传配置路径或内容。
* 回执丢失时先读实际配置和插件状态，不自动重发。

远程编辑界面会按配置结构生成字段表单，也可切到「原始 JSON」修改嵌套值或修复语法。普通配置文件必须能无损表示为 UTF-8 JSON 且不超过 256 KiB；更大的文件、非 UTF-8 文件或无法无损表示的内容需要在节点本机处理。已禁用插件可以保存配置但不会被因此启用，下次启动仍由插件自己校验字段。保存失败时页面保留草稿，可重新读取节点当前值对照；文件或插件代次在编辑期间变化后，旧草稿不能覆盖新值。

如果中断后节点留下未解决的恢复记录，先在节点本机备份当前配置和同名 `.pending-config` 中保存的原值，确认要保留哪份并另存后，再按错误原因处理恢复记录或手动重载。不要通过日志、聊天或审计公开配置文件内容；远程编辑器不跟随配置路径中的符号链接或重解析点，外链式配置继续在节点本机维护。明文连接没有传输加密，不应在不可信网络使用。

## 代次与长期存续的资源

* Worker 每次启动换一个新代次；原位重载不改变代次。代次没变不能说明操作没执行，代次变了也不能说明原操作没生效。
* **游戏进程、容器和终端会话不属于 Agent 或插件的生命周期。** 插件重启、换代或 Agent 重启都不应主动停止正在运行的游戏，恢复连接后要能接回原实例。
* 需要长期持有运行时，参考 `plugins/process-native` 和 `plugins/terminal.pty`：把运行交给独立的 Runner 进程，Worker 只做代理和调度。

## Worker 运行环境

Agent 启动 Worker 时先清空环境变量，再只传入下面这些。

| 变量                         | 用途                                                  |
| -------------------------- | --------------------------------------------------- |
| `GSM_NODE_STATE_DIRECTORY` | 节点状态目录                                              |
| `GSM_PLUGIN_CONFIG_PATH`   | 插件配置文件的绝对路径                                         |
| `GSM_AGENT_BOOT_ID`        | 本次 Agent 启动标识                                       |
| `GSM_TERMINAL_ACTIVATION`  | 独立 Runner 的激活方式。Linux 正式节点由安装入口设为 `systemd`，开发环境不设置 |

另外，宿主存在时会传 `SystemRoot`、`WINDIR`、`TEMP`、`TMP`、`TMPDIR`、`PATH`、`LANG`、`LC_ALL`、`TZ`。其余环境变量不继承，需要的路径和配置请从上面这些变量或配置文件读取，不要依赖自己机器上的环境。

* stdin 和 stdout 是 IPC 通道，日志写 stderr，由 Agent 转存到节点日志。
* Windows 下 Worker 不弹控制台窗口。
* 当前的 IPC 主版本是 `gsm_plugin_sdk::IPC_MAJOR`（值为 1）。插件清单里的 `ipcMajor` 必须和它一致。

---

> 原文路径：/GSM-Docs/docs/agent-dev/config-and-lifecycle/（本文由 GSManager 文档站自动生成，供大模型阅读）
