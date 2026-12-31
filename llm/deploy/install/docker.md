# Docker 部署

Docker 版支持 **Linux x86_64（amd64）**。先选镜像，再用 Docker Compose 启动：

| 你的用途                             | 镜像标签                                        | Compose 文件                                                                                                 |
| -------------------------------- | ------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| 面板与 Agent 同一容器，在本机运行 Linux 游戏服务器 | `xiaozhu674/gameservermanager:latest`       | [compose.yaml](https://github.com/GSManagerXZ/GameServerManager/blob/main/docker/compose.yaml)             |
| 只运行面板，管理其他机器上的 Agent             | `xiaozhu674/gameservermanager:panel-latest` | [compose.panel.yaml](https://github.com/GSManagerXZ/GameServerManager/blob/main/docker/compose.panel.yaml) |

没有独立 Agent 镜像。其他机器需要 Agent 时，按[宿主机安装](./host.mdx)部署，再向面板登记。

## 第一次启动

1. 把选中的 Compose 文件下载到一个固定目录。一体版在该目录先拉取镜像，再初始化并启动：

   ```bash
   docker pull xiaozhu674/gameservermanager:latest
   docker compose -f compose.yaml run --rm gsmanager init-admin --if-needed
   docker compose -f compose.yaml up -d
   docker compose -f compose.yaml ps
   ```

   纯面板版把 `compose.yaml` 换成 `compose.panel.yaml`，在初始化命令末尾加 `--multi-node`。它不使用一体版的 `latest` 镜像：把上面第一行换成 `docker compose -f compose.panel.yaml pull`，按 Compose 中的镜像引用拉取 `panel-latest`。

   如果拿到的是镜像离线归档，先用 `docker load -i <镜像归档>` 导入，跳过 `pull`，并在 `run` 和 `up` 命令中加 `--pull never`。

2. 初始化命令会交互式询问用户名和密码。完成后打开 `http://服务器地址:2080` 登录。可在同目录的 `.env` 用 `GSM_PANEL_PORT` 改宿主端口；公网使用时优先通过 HTTPS 反向代理，并限制面板端口直接访问。

3. 一体版会自动登记「本机节点」，不用手工复制节点密钥。纯面板版在「设置 → 运维与资源 → 节点管理」登记可达的外部节点。一体版也能添加外部节点；多节点操作须选中正确目标。

4. 把本机游戏安装在 `/data` 下的独立子目录。一体版内置 SteamCMD，不预装 Java 或游戏。要运行 Minecraft Java 等原生实例，先在「本机节点」的[环境管理](../usage/node-environment.mdx#安装受管-java-jdk)安装匹配的 JDK，再在部署或实例设置里选择该版本。受管 JDK 随节点卷保留，不必进入容器安装系统包。本机节点不需要 Docker 实例插件或宿主 Docker socket；面板仍可管理已启用 Docker 的外部节点。

5. Compose 默认只映射面板端口；开服前按游戏要求映射所需 TCP/UDP 端口。修改端口映射会重建容器，已有游戏应先正常停服。

Docker Compose 的持久卷保存面板数据、节点身份和游戏文件。不要用 `docker compose down -v` 更新或重启。若启动失败，用 `docker compose -f compose.yaml logs --tail=100 gsmanager` 核对具体步骤；不要通过开启特权容器、挂 Docker socket 或递归改权限来解决。

## 日常维护

Docker 版不用宿主机的 `gsm-setup.sh`。在部署时用的同一个目录里运行下面的命令；纯面板版把 `compose.yaml` 换成 `compose.panel.yaml`。如果部署时用了自定义项目名（`-p`），这里也用原来的项目名。

| 要做的事      | 命令                                                                                                   |
| --------- | ---------------------------------------------------------------------------------------------------- |
| 查看容器状态    | `docker compose -f compose.yaml ps -a`                                                               |
| 查看最近日志    | `docker compose -f compose.yaml logs --tail=100 gsmanager`                                           |
| 启动现有容器    | `docker compose -f compose.yaml start gsmanager`                                                     |
| 停止或重启容器   | `docker compose -f compose.yaml stop gsmanager` 或 `docker compose -f compose.yaml restart gsmanager` |
| 重置面板管理员密码 | `docker compose -f compose.yaml exec gsmanager /usr/local/bin/gsm-container reset-admin-password`    |

**重置密码不需要停止面板。** 在有交互终端的情况下执行命令，不要加 `-T`；从列表选中要重置的超级管理账号，再输两遍新密码。密码不要写进命令、Compose 或 `.env`。重置后该账号原有浏览器会话失效，其他账号和已有 API Key 不受影响。未启动过面板的新部署应走上面的首次初始化，不用重置命令。

**使用反代域名：** 在原 Compose 文件的 `services.gsmanager` 下添加或合并下列 `environment` 项。地址填浏览器实际访问的来源，不带路径、查询参数或结尾斜杠；代理对浏览器提供 HTTPS、对容器使用 HTTP 时将 `GSM_PANEL_EXTERNAL_HTTPS` 设为 `"true"`。只改 `GSM_PANEL_PORT` 不会设置外部 HTTPS。

```yaml
environment:
  GSM_PANEL_PUBLIC_ORIGIN: "https://panel.example.com"
  GSM_PANEL_EXTERNAL_HTTPS: "true"
```

配置好反代，停止一体版中正在运行的游戏并确认存档后，执行 `docker compose -f compose.yaml up -d --pull never gsmanager` 应用配置，保留原镜像和数据卷；`restart` 不会应用 Compose 环境变量的修改。再从外部地址重新登录验证；若地址配置错误，撤销上述两项后用同一命令重建。启停或重建整个一体容器会中断本机游戏，安排维护窗口操作。反代配置细节见[面板设置与安全访问](../usage/panel-settings.mdx#让-https-正常工作)。

## 更新和回退

镜像里的 Panel 和 Agent 本体不能从网页替换。更新前备份各持久卷、核对任务，并记录当前镜像摘要；一体版先从面板正常停服并核对存档。保留同一个 Compose 项目和各卷，再执行：

```bash
docker pull xiaozhu674/gameservermanager:latest
docker compose -f compose.yaml up -d
docker compose -f compose.yaml ps
```

纯面板版把 `compose.yaml` 换成 `compose.panel.yaml`，并把第一行换成 `docker compose -f compose.panel.yaml pull`；它按 Compose 中 `panel-latest` 的引用拉取，不使用一体版镜像。

如果新镜像已导入本机 Docker，跳过 `pull`，用 `docker compose -f compose.yaml up -d --pull never --force-recreate gsmanager` 重建。不要删除卷。

从带内置 JDK 的旧一体版更新前，记下各实例要求的 Java 主版本，暂停这些实例的自启。旧 JDK 21、25 位于旧镜像中，不随节点卷迁移；新版就绪后在「环境管理」装好所需 JDK，编辑原有实例重新绑定并核对启动，再按需恢复自启。不必重新部署或删除实例及存档。若启动命令写死了旧 JDK 的绝对路径，也要改用新绑定的 `java`。

新镜像未就绪时先看启动日志。回退时改用上一个已保留的兼容镜像摘要，使用原卷重建；跨数据库或状态版本时按发行说明恢复匹配的备份。更换镜像不会撤销已经写入的文件或执行的任务。

单独更新节点插件仍用「设置 → 升级/安装插件」。同一镜像重启或重建保留网页更新；换不同镜像时，镜像清单内同 ID 插件以新镜像为准，已有启停、配置及清单外插件保留。需要查询断线期间的结果时，按[更新说明](../update/index.mdx)查原确认编号，不重复上传。

技术方案与核对（供开发，默认收起）

* 一体版直接继承 `xiaozhu674/game_container:steam-games-latest`，使用其中的 SteamCMD 与系统库。Compose 可用 `GSM_IMAGE` 指定镜像引用，包括自选仓库或摘要；不改写仓库前缀。只有容器入口用初始 root 身份，面板、Agent、游戏和文件执行器实际 UID 分别为 `18600`、`18601`、`18602`、`18603`；后三者共用数据 GID `18610`。面板数据独立，Agent 不对宿主公布管理端口，本机节点走 HTTPS 指纹校验及面板文件代理。
* 推荐 Docker 命名卷；默认卷首次启动按镜像目录权限初始化。自定义绑定挂载时，三处路径必须互相独立：`/var/lib/gsm-panel` 需归面板 UID、权限 `0700`；`/var/lib/gsm-node` 根需受 root 保护；`/data` 需允许 Agent 与游戏身份创建、替换和删除文件，推荐组 `18610`、目录模式 `2770`。启用用户命名空间时按实际映射后的 UID/GID 和文件系统权限核对。文件执行器可管理授权根内的存量文件，但不会递归改权，文件管理可读写也不代表游戏 UID 能直接写入同一存量目录。备份和恢复时勿把新建数据目录当成原挂载直接替换，节点会核对原卷的绑定对象及授权代次。
* 一体版首装不登记 `process.docker`，也不挂宿主 Docker socket。升级时只退出可核实为旧镜像默认安装、未使用的 Docker 插件登记，保留原数据；无法确认的登记及外部节点的 Docker 能力不受影响。彻底删除原生实例时仍核对同节点的实例引用，不能确认共享范围就不删除目录。其他插件遵循原有发行验签。Web 文件管理更新必须使用签名的 `file.manager` 与 `gsm-file-executor` 组合，并由节点认可其精确归档 SHA-256。镜像默认认可随镜像打包的组合；管理员若需提前验证另外一批正式组合，可在停机后以只读绑定文件 `/run/gsm-file-bundle-digests` 配置认可摘要，文件须由容器视角的 root 持有且不可被其他身份改写。未核实的组合随镜像更新，不单独替换执行器。
* 一体版停机预留至少 75 秒（示例为 90 秒）。换整个容器会停本机游戏；仅重启面板或 Agent 管理进程不等于停服。游戏需要专用退出文本时，在容器停机前从面板按该游戏的正常方式停止。完整运行和故障恢复契约见[容器 Agent 入口](./host.mdx#container-agent)。

---

> 原文路径：/GSM-Docs/docs/deploy/install/docker/（本文由 GSManager 文档站自动生成，供大模型阅读）
