# GSM-Docs 文档站规则

本仓是 GSManager 的文档站，使用 Docusaurus 构建，内容分为三部分：

- `docs-deploy/`：部署及使用（路由 `/docs/deploy/`）
- `docs-wiki/`：游戏百科（路由 `/docs/wiki/`）
- `docs-agent/`：Agent 插件开发（路由 `/docs/agent-dev/`）

写文档前，先到对应组件仓阅读源码和现有开发/使用文档收集信息再写：面板见 `GSM-panel`，节点与插件见 `GSM-agent`，镜像见 `Game_container`。文档只写已核实的行为，不写未实现功能的使用步骤。

1. 使用 pnpm 安装依赖。
2. 图标请勿使用 emoji，使用 SVG；SVG 目录下创建一个 md 说明如何使用以及每个 SVG 的含义。
3. Docusaurus 3.10+ 推荐使用方括号语法 `[title]`。
4. 涉及架构图的请使用 mermaid 语法。
5. 中文撰写文档与界面文字；文件名和代码标识用英文。
6. 不提交令牌、私钥、真实节点地址和测试生成物。
7. 部署由 GitHub Actions 完成：推送到 `main` 后自动构建并发布到 `gh-pages` 分支，不要手工修改 `gh-pages`。
