# GSM-Docs

GSManager 文档站，基于 [Docusaurus](https://docusaurus.io/) 构建。

| 栏目 | 目录 | 路由 |
|------|------|------|
| 部署及使用 | `docs-deploy/` | `/docs/deploy/` |
| 游戏百科 | `docs-wiki/` | `/docs/wiki/` |
| Agent插件开发 | `docs-agent/` | `/docs/agent-dev/` |

## 本地开发

```bash
pnpm install
pnpm start
```

保存文档即热更新。

## 构建

```bash
pnpm build
```

静态文件输出到 `build/`。也可运行 `.\build.ps1`（Windows PowerShell）按提示生成 `dist/`，并可选择手动推送到 `gh-pages`。

## PR 检查

向 `main` 提交或更新 PR 时，[文档站拉取请求检查](.github/workflows/pr-checks.yml)使用 Node.js 24 和 `package.json` 锁定的 pnpm 版本安装依赖，测试文档生成插件，再构建站点并检查断链。检查沿用部署工作流的站点变量和默认值，但不写入 `gh-pages`、不部署。

审查时在 PR 的 **Checks** 查看 `文档测试与构建`；首次确认运行成功后，可将该项加入 `main` 的必需状态检查。

## 部署

推送到 `main` 分支会触发 `.github/workflows/deploy.yml`：安装依赖、运行测试、构建，并把静态文件发布到 `gh-pages` 分支。随后在仓库 **Settings → Pages** 中把发布源设为 `gh-pages` 分支的根目录。

站点地址和基础路径由环境变量控制，默认值适用于 `https://gsmanagerxz.github.io/GSM-Docs/`：

| 变量 | 默认值 | 用途 |
|------|--------|------|
| `DOCS_SITE_URL` | `https://gsmanagerxz.github.io` | 站点域名 |
| `DOCS_BASE_URL` | `/GSM-Docs/` | 站点基础路径；使用自定义域名时设为 `/` |
| `LLM_DOCS_SITE_URL` | 由上两项推导 | 大模型阅读通道（`llms.txt`）使用的站点根地址 |

在仓库 **Settings → Secrets and variables → Actions → Variables** 中创建同名变量即可在工作流中覆盖默认值；未创建时使用默认值。

## 大模型阅读通道

构建时自动生成 `/llms.txt` 全站目录与 `/llm/<栏目>/<文档id>.md` 纯净 Markdown 文章，由本地插件 `plugins/llm-channel/` 实现，生成物不入库。测试：`pnpm run test:llm`。

## 编写规则

见 [AGENTS.md](AGENTS.md)。
