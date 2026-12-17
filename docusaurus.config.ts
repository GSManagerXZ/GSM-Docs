import {themes as prismThemes} from 'prism-react-renderer';
import type {Config} from '@docusaurus/types';
import type * as Preset from '@docusaurus/preset-classic';

// This runs in Node.js - Don't use client-side code here (browser APIs, JSX...)

// 站点地址按部署环境配置：GitHub Actions 构建时由工作流注入；变量未设置时在 Actions 中为空字符串，故用 || 回落到默认值。
const SITE_URL = process.env.DOCS_SITE_URL || 'https://gsmanagerxz.github.io';
const BASE_URL = process.env.DOCS_BASE_URL || '/GSM-Docs/';

const config: Config = {
  title: 'GSManager',
  tagline: '以节点为单位管理游戏服务器的面板与 Agent',
  favicon: 'img/gsmanager-logo.png',

  url: SITE_URL,
  baseUrl: BASE_URL,

  // 静态托管对「以 / 结尾」的地址补 index.html，显式声明可避免直接访问或刷新文档页失败。
  trailingSlash: true,

  organizationName: 'GSManagerXZ',
  projectName: 'GSM-Docs',

  onBrokenLinks: 'throw',

  i18n: {
    defaultLocale: 'zh-Hans',
    locales: ['zh-Hans'],
  },

  themes: ['@docusaurus/theme-mermaid'],

  markdown: {
    mermaid: true,
  },

  presets: [
    [
      'classic',
      {
        docs: false,
        blog: false,
        theme: {
          customCss: './src/css/custom.css',
        },
      } satisfies Preset.Options,
    ],
  ],

  plugins: [
    function mermaidD3Transitions() {
      return {
        name: 'mermaid-d3-transitions',
        configureWebpack(_config, isServer) {
          if (isServer) return {};
          return {
            module: {
              rules: [
                // d3 的入口标为无副作用，但 Mermaid 依赖它加载 d3-transition 来注册 selection.transition。
                // 上游修复后可移除：https://github.com/meta/docusaurus/issues/12938
                {test: /[\\/]d3[\\/]dist[\\/]d3\.mjs$/, sideEffects: true},
              ],
            },
          };
        },
      };
    },
    [
      '@docusaurus/plugin-content-docs',
      {
        id: 'deploy',
        path: 'docs-deploy',
        routeBasePath: 'docs/deploy',
        sidebarPath: './sidebars-deploy.ts',
      },
    ],
    [
      '@docusaurus/plugin-content-docs',
      {
        id: 'wiki',
        path: 'docs-wiki',
        routeBasePath: 'docs/wiki',
        sidebarPath: './sidebars.ts',
      },
    ],
    [
      '@docusaurus/plugin-content-docs',
      {
        id: 'agent',
        path: 'docs-agent',
        routeBasePath: 'docs/agent-dev',
        sidebarPath: './sidebars-agent.ts',
      },
    ],
    [
      '@easyops-cn/docusaurus-search-local',
      {
        hashed: true,
        language: ['zh', 'en'],
        highlightSearchTermsOnTargetPage: true,
        explicitSearchResultPath: true,
        docsPluginIdForPreferredVersion: 'deploy',
        indexDocs: true,
        indexBlog: false,
        indexPages: true,
        docsDir: ['docs-deploy', 'docs-wiki', 'docs-agent'],
        docsRouteBasePath: ['docs/deploy', 'docs/wiki', 'docs/agent-dev'],
        searchResultLimits: 10,
        searchResultContextMaxLength: 50,
      },
    ],
    // 大模型阅读通道：构建/预览时自动生成 llms.txt 与 llm/*.md
    [
      require.resolve('./plugins/llm-channel'),
      {
        instanceLabels: {
          deploy: '部署及使用',
          wiki: '游戏百科',
          agent: 'Agent插件开发',
        },
        includeHeadings: true,
        maxHeadingsPerDoc: 20,
        articleFooter: true,
        // 站点根地址（含 baseUrl），可用环境变量 LLM_DOCS_SITE_URL 覆盖
        siteUrl: process.env.LLM_DOCS_SITE_URL || `${SITE_URL}${BASE_URL.replace(/\/$/, '')}`,
      },
    ],
  ],

  themeConfig: {
    colorMode: {
      respectPrefersColorScheme: true,
    },
    navbar: {
      title: 'GSManager',
      logo: {
        alt: '',
        src: 'img/gsmanager-logo.png',
      },
      items: [
        {
          to: 'docs/deploy/',
          label: '部署及使用',
          position: 'left',
        },
        {
          to: 'docs/agent-dev/',
          label: 'Agent插件开发',
          position: 'left',
        },
        {
          to: 'docs/wiki/',
          label: '游戏百科',
          position: 'left',
        },
        {
          to: 'user-agreement/',
          label: '用户使用协议',
          position: 'left',
        },
        {
          type: 'custom-LLMDocsButton',
          position: 'right',
        },
      ],
    },
    footer: undefined,
    prism: {
      theme: prismThemes.github,
      darkTheme: prismThemes.dracula,
      additionalLanguages: ['bash', 'powershell', 'toml', 'json'],
    },
    mermaid: {
      theme: {
        light: 'default',
        dark: 'dark',
      },
    },
  } satisfies Preset.ThemeConfig,
};

export default config;
