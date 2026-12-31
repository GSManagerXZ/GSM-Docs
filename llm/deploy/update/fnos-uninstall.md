# 飞牛版彻底卸载

彻底卸载分两步：先在飞牛应用中心卸载 GSManager，再用 Docker 命令删除本机的三个 GSManager 数据卷。**不要在飞牛文件管理中直接删除卷目录。**

> **删除数据卷不可恢复** 删除卷会永久移除其中的面板账号与配置、本机节点身份与任务记录、游戏服务端和存档。外部节点上的数据不在本次清理范围内。

## 卸载应用

1. 等在途任务结束，停止本机游戏和其他写入操作。
2. 在飞牛应用中心卸载 GSManager。如果飞牛询问是否同时删除 Docker 数据，先选择保留，按下一节用 Docker 命令单独清理三个卷。
3. 确认 GSManager 已不在应用中心的「已安装」列表中。

## 手动删除数据卷

用有 `sudo` 权限的账号 SSH 登录飞牛。先查看这三个卷的登记信息，这一步不删除任何数据：

```bash
sudo docker volume inspect gsmanager-panel gsmanager-node gsmanager-games
```

核对卷名后，逐个删除这三个卷。如果某个卷已明确提示 `no such volume`，跳过该卷：

```bash
sudo docker volume rm gsmanager-panel
sudo docker volume rm gsmanager-node
sudo docker volume rm gsmanager-games
```

执行后再次运行上面的 `inspect`。三个卷分别提示 `no such volume`，才说明 Docker 中已没有这三个卷。若出现 `volume is in use`，先核对引用它的容器，即使容器已停止也可能仍在引用卷。例如：

```bash
sudo docker ps -a --filter volume=gsmanager-games
```

如果应用中心仍列出 GSManager，先完成卸载；如果另有容器引用该卷，停止清理并核对该容器的用途。**不要强制删除，也不要用 `docker volume prune` 批量清理。** 本流程不删除 Docker 镜像。

## 三个卷分别保存什么

| 卷名                | 保存的内容                     |
| ----------------- | ------------------------- |
| `gsmanager-panel` | 面板数据库、管理员和用户账号、面板设置、审计记录等 |
| `gsmanager-node`  | 本机节点身份、任务记录、插件状态和运行数据等    |
| `gsmanager-games` | 游戏服务端文件、Steam 数据和游戏存档等    |

技术方案与核对（供开发，默认收起）

* FPK 的 Compose 显式声明三个命名卷：`gsmanager-panel` 挂载到 `/var/lib/gsm-panel`，`gsmanager-node` 挂载到 `/var/lib/gsm-node`，`gsmanager-games` 挂载到 `/data`。卷名由 Compose 的 `name` 指定，不随 Compose 项目名或飞牛应用卸载而改变。
* 飞牛包的卸载钩子不调用 Docker 删除卷或改写这些目录；应用中心默认卸载只移除应用和容器。卸载向导同时提示保留这三个卷，若飞牛另外询问是否删除 Docker 数据，不要选择删除。
* 命名卷由 Docker 管理，目录位于 `<Docker 数据根目录>/volumes/<卷名>/_data`。数据根目录由 Docker 配置决定，可通过 `docker info --format '{{.DockerRootDir}}'` 或卷的 `Mountpoint` 核对；`/vol1/docker` 是飞牛常见配置之一，不是可写死的路径。
* 卷的登记信息在 Docker 数据目录的 `metadata.db` 中。直接删除卷目录可能只删掉文件，却留下卷登记。即使 `_data` 已不存在，只要 Docker 还登记该卷，仍按上面的 `docker volume rm` 清理。不要手动建空目录，也不要修改 `metadata.db` 或 `backingFsBlockDev`。[`docker volume rm`](https://docs.docker.com/reference/cli/docker/volume/rm/) 只作用于明确点名的卷，并拒绝删除仍被容器引用的卷。

---

> 原文路径：/GSM-Docs/docs/deploy/update/fnos-uninstall/（本文由 GSManager 文档站自动生成，供大模型阅读）
