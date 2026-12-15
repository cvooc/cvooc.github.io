# cvooc.com 项目指南

此文件面向 AI 编码助手，帮助快速理解本项目的结构、技术栈与开发流程。本项目是 [cvooc.com](https://cvooc.com) 的个人博客源码，使用 Hugo 静态网站生成器构建。

## 项目概述

- **站点名称**: cvooc
- **站点地址**: https://cvooc.com
- **语言**: 中文（`zh-cn`）
- **构建工具**: [Hugo](https://gohugo.io/) 静态网站生成器
- **主题**: 完全自定义主题，未使用外部 Hugo 主题包
- **本地 Hugo 版本**: `v0.150.1+extended`
- **CI 使用 Hugo 版本**: `0.151.2`

项目根目录包含一个 `hugo.exe`，在 Windows 上可直接使用；macOS/Linux 需自行安装对应版本的 Hugo Extended。

## 技术栈

- **模板引擎**: Hugo Go 模板（`layouts/` 目录）
- **样式**: SCSS，通过 Hugo 资源管道编译（`assets/scss/styles.scss`）
- **评论系统**: [Utterances](https://utteranc.es/)，基于 GitHub Issues
- **网站分析**: [Umami](https://umami.is/)（`umami.foo.run`）
- **订阅源**: RSS/Atom（`atom.xml`）与 JSON Feed（`feed.json`）
- **Memos 集成**: 通过 `memos.foo.run` API 在独立页面拉取动态内容

## 项目结构

```
.
├── archetypes/
│   └── default.md              # hugo new 命令使用的内容原型
├── assets/
│   └── scss/
│       └── styles.scss         # 主样式文件（Gruvbox 暗色主题）
├── content/
│   ├── _index.md               # 首页 Markdown 内容
│   ├── pages/                  # 独立页面（about、memos）
│   └── posts/                  # 博客文章，按分类子目录组织
│       ├── Cocos/
│       ├── java/
│       ├── 前端/
│       ├── 技巧/
│       ├── 杂记/
│       ├── 花活/
│       └── 踩坑/
├── layouts/                    # 自定义 HTML 模板
│   ├── _markup/
│   │   └── render-image.html   # 图片渲染钩子
│   ├── _partials/              # 可复用组件
│   │   ├── comments.html       # Utterances 评论组件
│   │   ├── footer.html
│   │   ├── head.html           # HTML 头部、SEO、分析脚本
│   │   ├── header.html         # 导航菜单与汉堡按钮
│   │   ├── post-date.html
│   │   ├── social-icons.html
│   │   ├── svg.html
│   │   └── tags.html
│   ├── _shortcodes/            # 自定义短代码
│   │   ├── memos.html          # 嵌入 Memos 动态
│   │   └── tag_links.html      # 按标签列出文章
│   ├── 404.html
│   ├── all.html                # 兜底模板
│   ├── home.html               # 首页模板
│   ├── home.json               # JSON Feed 输出模板
│   ├── home.xml                # RSS/Atom 输出模板
│   ├── list.html               # 通用列表页模板
│   ├── page.html               # 独立页面模板
│   ├── section.html            # 分类（如 posts/java）列表模板
│   ├── single.html             # 单篇文章模板
│   ├── taxonomy.html           # 标签云页面
│   └── term.html               # 单个标签下的文章列表
├── static/                     # 静态资源，原样复制到 public/
│   ├── static/assets/          # 头像、站点图标等
│   └── static/img/             # 文章配图
├── .github/workflows/
│   └── hugo.yml                # GitHub Pages 自动部署工作流
├── config.toml                 # Hugo 主配置文件（项目实际使用此文件）
├── hugo.exe                    # Windows 本地 Hugo 可执行文件
└── sitemap.xml                 # 自定义站点地图模板
```

**注意**：仓库中的 `README.md` 提到了 `hugo.toml`、`go.mod`、`go.sum`、以及 `config/`、`data/`、`themes/` 等目录，但当前项目实际并不存在这些文件或目录。请以本文件描述和 `config.toml` 为准。

## 核心配置说明（config.toml）

- **主配置**: `config.toml`（不是 `hugo.toml`）
- **站点标题**: `cvooc`
- **基础 URL**: `https://cvooc.com`
- **语言代码**: `zh-cn`
- **构建未来日期文章**: `buildFuture = true`，因此 `date` 晚于当前日期的文章也会被渲染
- **永久链接**: `pages` 类型使用 `/:slug`
- **分类法**: 仅启用 `tags`
- **输出格式**:
  - 首页：`HTML`、`RSS`、`JSON`
  - 章节页面：`HTML`
- **RSS 基础名**: `atom.xml`
- **JSON Feed 基础名**: `feed.json`
- **Goldmark**: 设置 `unsafe = true`，允许 Markdown 中直接渲染原始 HTML
- **代码高亮**: 启用 `codeFences`，风格为 `gruvbox`，无行号

### 菜单结构

主菜单包含以下条目：

- Home（`/`）
- Posts（`/posts/`）
- Tags（`/tags/`）
- About（`/about/`）
- Memos（`/memos/`）
- Github（外部链接 `https://github.com/cvooc`）

### 评论配置

```toml
[params.comments]
  enabled = true
  githubRepo = 'cvooc/cvooc.github.io'
  theme = 'gruvbox-dark'
```

评论组件位于 `layouts/_partials/comments.html`，使用 Utterances，按文章标题创建/关联 GitHub Issue。

## 构建与开发命令

项目使用 Hugo 标准命令。在 Windows 上可直接使用根目录的 `hugo.exe`；其他系统请先安装 Hugo Extended。

```bash
# 启动开发服务器（含草稿与未来日期文章，支持热重载）
./hugo.exe server -D --buildDrafts

# 构建生产环境网站（输出到 public/ 目录）
./hugo.exe --minify --environment=production

# 清理构建缓存并重新构建
./hugo.exe --gc --cleanDestinationDir

# 创建新文章（推荐按分类子目录组织）
./hugo.exe new posts/分类名/文章标题.md
```

### 本地开发验证

执行 `./hugo.exe server -D --buildDrafts` 后，默认监听 `http://localhost:1313`。如果构建成功，终端会输出页面数量与静态文件数量。当前项目约有 190+ 页面和 114 个静态文件。

## 内容创建规范

### 文章位置

博客文章统一放在 `content/posts/{分类}/` 下。当前分类目录包括：

- `Cocos/`: Cocos 游戏开发
- `java/`: Java 与后端相关
- `前端/`: 前端开发相关
- `技巧/`: 工具、IDE、环境配置等技巧
- `杂记/`: 随笔与生活记录
- `花活/`: 创意项目、AI 体验等
- `踩坑/`: 问题排查与踩坑记录

### Frontmatter 格式

文章使用 TOML 风格的 frontmatter，以 `+++` 分隔。典型结构如下：

```toml
+++
author = "cvooc"
title = "文章标题"
date = "2025-10-16 10:35:49"
description = "文章描述"
tags = [
    "分类名",
    "标签1",
    "标签2",
]
+++
```

- `date` 格式通常为 `YYYY-MM-DD HH:MM:SS`
- `tags` 第一个元素通常为文章所属分类名（与目录名一致），后续为具体标签
- `draft = true` 可标记为草稿，需配合 `--buildDrafts` 才会渲染
- 由于 `buildFuture = true`，未来日期的文章会正常发布

### 创建新文章

推荐使用 Hugo 命令：

```bash
./hugo.exe new posts/技巧/新文章标题.md
```

Hugo 会根据 `archetypes/default.md` 生成默认 frontmatter：

```toml
+++
date = '{{ .Date }}'
draft = true
title = '{{ replace .File.ContentBaseName "-" " " | title }}'
+++
```

### 页面

- `content/pages/about.md`: 关于页面
- `content/pages/memos.md`: 发癫/随想页面，使用 `{{< memos >}}` 短代码嵌入 Memos 动态

### 图片

文章图片存放在 `static/static/img/文章标题/` 目录下。项目中已存在大量中文路径的图片目录，引用时保持路径一致即可。`layouts/_markup/render-image.html` 为图片添加了 `loading="lazy"` 与 `decoding="async"`。

## 模板系统说明

### 模板文件职责

| 模板 | 用途 |
| --- | --- |
| `home.html` | 首页，显示 `_index.md` 内容与最新文章列表 |
| `single.html` | 单篇文章 |
| `page.html` | 独立页面（与 `single.html` 当前逻辑一致） |
| `list.html` | 通用列表（按标题排序） |
| `section.html` | 分类列表（如 `/posts/java/`），按日期倒序 |
| `taxonomy.html` | 标签云页面（`/tags/`） |
| `term.html` | 单个标签下的文章列表 |
| `404.html` | 404 页面 |
| `all.html` | 兜底模板 |

### 首页逻辑

首页从 `.Site.RegularPages` 中筛选 `Section == "posts"` 的文章，按日期倒序展示最近 `.Site.Params.items`（当前为 10）篇。

### 评论显示

仅在 `Section == "posts"` 且 `params.comments.enabled == true` 时加载 `comments.html`。`pages` 与 `memos` 页面不显示评论。

### 短代码

- `{{< memos >}}`: 在 `memos.html` 页面拉取并展示 Memos 中 tag 为 `随想` 的内容
- `{{< tag_links tag="标签名" >}}`: 列出指定标签下的文章

### 自定义图片渲染

`layouts/_markup/render-image.html` 将 Markdown 图片包装为带懒加载属性的 `<img>`。

## 样式系统

- **主样式文件**: `assets/scss/styles.scss`
- **主题**: 基于 Gruvbox 暗色配色
- **字体**: 优先使用 `"Bricolage Grotesque"` 与系统无衬线字体栈（当前未引入 Google Fonts，已注释）
- **响应式断点**: 移动端断点为 `768px`，汉堡菜单在窄屏下启用
- **内容最大宽度**: `90ch`
- **文章区块**: 使用 `#3c3836` 背景与 `#928374` 边框，形成卡片效果

SCSS 通过 Hugo 资源管道在 `head.html` 中内联压缩：

```go-template
{{ $styles := resources.Get "scss/styles.scss" | toCSS (dict "outputStyle" "compressed") | minify }}
<style>{{ $styles.Content | safeCSS }}</style>
```

## 部署流程

项目使用 GitHub Actions 自动部署到 GitHub Pages。

- **触发条件**: `push` 到 `main` 分支，或手动触发 `workflow_dispatch`
- **工作流文件**: `.github/workflows/hugo.yml`
- **构建环境**: `ubuntu-latest`
- **Hugo 版本**: `0.151.2`（Extended）
- **Sass 编译器**: 通过 `snap install dart-sass` 安装
- **构建命令**: `hugo --minify --baseURL "$BASE_URL/"`
- **部署产物**: `./public` 目录上传为 GitHub Pages artifact
- **部署目标**: GitHub Pages（环境 `github-pages`）

本地开发完成后，只需推送 `main` 分支即可触发自动构建与部署。

## 测试策略

本项目为静态博客，没有单元测试或集成测试套件。验证方式主要为：

1. 本地执行 `./hugo.exe server -D --buildDrafts` 预览
2. 本地执行 `./hugo.exe --minify --environment=production` 检查生产构建是否成功
3. 检查终端输出中页面数量、静态文件数量是否符合预期
4. 部署后访问线上站点确认渲染正常

## 代码风格与开发约定

- **模板语言**: Hugo Go 模板，保持缩进清晰
- **样式**: SCSS，允许嵌套，注释掉的代码段较多，修改时注意不要误删除有用的备用样式
- **内容**: Markdown + TOML frontmatter，中文内容为主
- **目录与文件命名**: 文章目录与文件名使用中文，配图目录与文章标题一致
- **标签约定**: 文章 `tags` 首项通常为所属分类目录名
- **路径引用**: 静态资源统一从 `/static/...` 引用，例如首页头像使用 `./static/assets/avatar.svg`

## 安全与隐私注意事项

- **Goldmark `unsafe = true`**: 允许 Markdown 中直接嵌入 HTML，编辑内容时注意不要引入不可信脚本。
- **第三方脚本**: 站点加载以下外部资源，修改相关模板时请确认来源可信：
  - Utterances 评论脚本（`utteranc.es`）
  - Umami 分析脚本（`umami.foo.run`）
  - Memos API（`memos.foo.run`）
- **GitHub Token**: GitHub Actions 使用默认 `GITHUB_TOKEN` 部署 Pages，无需额外 secrets。
- **忽略文件**: `.gitignore` 排除了 `/resources`、`/public`、`/.hugo_build.lock`，这些都是构建产物，不应提交。

## 常见问题

### 本地构建与 CI 版本不一致

本地 `hugo.exe` 为 `0.150.1`，CI 使用 `0.151.2`。如遇到构建行为差异，优先以 CI 版本为准，可在本地安装相同版本验证。

### 新增分类

新增分类时：

1. 在 `content/posts/` 下新建对应子目录
2. 在模板或 `tags` 中保持一致引用
3. 注意 `section.html` 会按日期倒序列出该分类下文章

### 修改菜单

菜单条目在 `config.toml` 的 `[menu]` 区块定义。`weight` 越小排序越靠前。注意当前 `about` 与 `memos` 的 `weight` 均为 `4`。
