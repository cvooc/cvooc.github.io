# cvooc 博客首屏 Reveal 动画：调研与实现

日期：2026-12-15　范围：<https://winc.si/zh-cn/> 的首屏／滚动揭示体验，以及 cvooc 博客中的轻量复现。

## 结论摘要

原站的 Reveal 不是普通的“给区块加淡入类名”，而是把整个页面当成一张正在被协作编辑的画布：初始内容不可见，字体就绪后，测量框、参考线、彩色光标与文本逐字揭示由同一条 rAF 时间线驱动；滚动到的新区块再次进入流程，最后所有光标退场，只留下正常页面。

复现采用行为级 clean-room 实现：不加载原站脚本、不引用任何第三方运行时代码。唯一运行时代码是 [`assets/js/cvooc-reveal.js`](../assets/js/cvooc-reveal.js) 一个文件，CSS 也由它注入。它按通用 DOM 语义自动找区块，不要求逐篇文章添加类名、`data-*` 或包装元素。

本次实际保留：CSS Highlight 文字遮蔽、字素级逐字揭示、亮蓝测量框与真实尺寸标签、箭头／I-beam／测量三类多色光标、字体就绪等待，以及随滚动懒揭示。与首版不同，所有进入视口的任务共享一个最多 20 个 worker 的池，不再按 section 串行排队；动画元素位于文档坐标平面，并随滚动同步。正常完成后，光标、测量框、caret、Range、临时节点和内容类都会清理，只留下无视觉副作用的样式与 html 状态类。

为了适合博客而不是演示站，它不是原站的逐像素克隆：原站会同时框选导航等细小元素，也展示参考线、头像环绕、鼠标跟随等更密集的演出；本实现聚焦 `main` 内可见语义文字的并行揭示与测量框，省略参考线、头像 splash、鼠标跟随群，以及 HUD、音效、粒子、复制粘贴、反向拆建和配置面板，也不监听指针移动。

## 1. 原站：从实际页面能得到什么

### 1.1 观测方式与限制

原站没有可引用的公开行为规格。本次在 1280×900 的 headless Chromium 中，用 Playwright 仅放行 winc.si 域请求，于 `domcontentloaded` 后不同时刻读取 DOM、计算样式并截图。以下数量是某次观测值，动画带随机性，不能当成固定帧数。

| DOC 后时刻 | `.rv-hands`（光标类节点） | 观测到的帧／测量元素 | CSS Highlights |
| --- | ---: | ---: | ---: |
| ≈100 ms | 15 | frames 26，guides 5 | 1（`rv-untyped`） |
| ≈3.5 s | — | guides 4，frames 17 | 1 |
| ≈5 s | 12 | frames 17 | 1 |
| ≈7 s | 4 | frames 2 | 1 |
| ≈10 s | 0 | frames 0 | 1 |

原站初始由 `<html data-reveal class="is-preparing">` 标示，正文段落先隐藏。字体加载结束或等待上限到达后，`is-preparing` 被移除，再由自定义 rAF 循环逐步揭示。画面中最先出现的不是正文，而是亮蓝框、框角控制点、`32 × 16` 等小尺寸标签、贯穿页面的细参考线和散开的 I-beam／箭头／测量光标。越靠后，框逐渐退去，页面中心的大标题和正文才被“打出来”；约 10 秒时只剩完整页面。

两个不能从直觉推断的事实：

1. 原站的 `.rv-hands`、frame、guide 都是动画期间的临时 overlay，完成时会删除；因此“完成后满屏光标不消失”确实是缺陷，不是选项差异。
2. 原站结束时 `CSS.highlights` 中仍保留一个名字为 `rv-untyped` 的条目，即使其中没有有效文本；验收不能以 `CSS.highlights.size === 0` 作为原站标准。本实现没有沿用这个历史残留，会把自己分配的所有 highlight 槽位删干净。

证据仅为公开页面的可见输出，没有复制原站脚本。原站也未提供允许复用的开源许可证，因此不能把它的 minified bundle 当作库拷进博客。

### 1.2 califa 的 swarm-site 与 cursor-swarm.js

#### [ZhengLinLei/cursor-swarm.js](https://github.com/ZhengLinLei/cursor-swarm.js)

- 仓库为 MIT 许可，版权行是 `© 2026 ZhengLinLei <zheng9112003@icloud.com>`；许可允许复用，但复制仍需保留版权与许可声明。本次把它当作行为参考，没有复制任何代码。
- 仓库根目录的 `cursor-swarm.js` 约 74 KB，`cursor-swarm.min.js` 约 41 KB，另有很大的示例与 README。它是一套通用库：自动把正文、标题、单词、媒体和框架分派给多个 agent，带滚动触发的拆建、自适应速度、HUD、sparks、复制粘贴、归位、回调等选项。对只做首屏 Reveal 的 Hugo 站来说，大部分代码不会用到。
- **关键行为差异**在源码的 `DEFAULTS` 与 `_pump`：`exitAfterBuild` 默认是 `false`，`idle` 默认是 `'dim'`。任务做完后只调用 `_idleLook(..., true)`，光标能源源不断地处理后续元素；因此默认“完成后还在屏幕里变暗”，并非离开。只有显式设置 `exitAfterBuild: true`（或 `'edge'`）才会在队列空闲后等约 0.6 秒、再用约 0.7 秒把光标送到左右视口外；`'home'` 是回起点。另有 `deconstruct: true`：向上滚回已构建区块会拆掉重建，这与首屏一次性揭示后保持稳定的目标也不同。

因此即使用对选项，它仍会在滚动、尺寸和生命周期语义上给博客带来原站没有的负担；直接引入又违反单体、少依赖、按 Hugo 裁剪的要求。

#### [califa/swarm-site](https://github.com/califa/swarm-site)

- 仓库主体只有 `.nojekyll`、719 B 的 `index.html`、约 184,683 B 的 `assets/index-BcWSe1v5.js` 和约 2,331 B 的 CSS；主分支没有 README、没有库入口、没有源码映射，也没有 LICENSE 文件（GitHub license 字段为 null）。
- 那个大 bundle 是构建后的 React 演示站，包含 React 生产代码和该页自己的声明式场景／逐字符打字逻辑，不是 cursor-swarm.js 的一个依赖分发文件，也不是可 `import` 的实现。不能因为浏览器里能运行就把它视为开源可复制资产。用户观察到它的演示最接近是有可能的；本次没有把它作为代码来源，也不据此断言它的内部退场机制。

结论：两个参考都不适合直接内嵌。原站也没有可复用许可证。因此只能重新实现；保留可观察行为，不复刻专有代码、React 场景或通用库的全套功能。

## 2. 最终实现

### 2.1 启动与运行数据流

```text
head 中同步加载 cvooc-reveal.js
  ├─ 能力检查：reduced-motion、CSS.highlights/Highlight、IntersectionObserver 任一不可用 → 立即 return
  │    （不注入样式、不添加隐藏类、不创建 overlay；页面保持普通可见）
  ├─ 注入 #cv-rv-style 与 html.cv-rv-live；ready 前先隐藏 main 的直属子元素，防正文闪现
  │
  ├─ DOMContentLoaded（或脚本执行时文档已就绪）→ init()
  │    ├─ root = main .content，否则 main
  │    ├─ units：root 内可见的最外层 section；没有时用 root 的可见直属子元素（排除脚本等）
  │    ├─ 加 cv-rv-unit + cv-rv-wait → discoverTasks(root) 生成文本／独立图片任务
  │    ├─ 任务归到最近的 unit，unit.remaining++；元素加 cv-rv-pending
  │    ├─ html 加 cv-rv-ready；监听 resize、scroll、visibilitychange、reduced-motion change
  │    └─ Promise.race(document.fonts.ready, FONT_WAIT=1000ms) → beginObservation()
  │
  ├─ IntersectionObserver（rootMargin:0，threshold:0）报告任务相交
  │    └─ pending → queued，unobserve；ensureSwarm() 立即补到 worker 上限 20
  │         └─ count = min(20 - workers, queue.length)，创建等量光标并启动 runWorker
  │
  ├─ runWorker：while queue.length 取下一项
  │    ├─ !onScreen(el)：退回 pending 并重新 observe，不启动动画
  │    ├─ paintTask：从最近视口边缘入场 → 落点按压 → 切到测量工具
  │    │    ├─ 文本：占用 Highlight 槽 → 整块遮蔽 → 解除 wait/pending → 框、caret 与打字并发
  │    │    └─ 图片：可选 WAAPI 淡入 → 解除隐藏 → 框增长与计时并发
  │    ├─ finally settleTask：释放槽位、取消 WAAPI、移除本任务的框/caret、清任务类与 pending、remaining--
  │    └─ 队列空 → worker 退出循环；每个 actor 变为箭头朝最近边缘离场并删除
  │
  ├─ scroll：syncPlane()，overlay 平面按 -scrollX/-scrollY 平移，不中断正在执行的任务
  ├─ 视口宽度变化（160ms 防抖，innerWidth !== lastWidth）→ stop()
  ├─ prefers-reduced-motion 切换为 reduce → stop()
  └─ stop()：恢复纯静态页面，删除所有临时节点、Highlight、样式、类名和监听
```

核心区别是**没有按 section 的 job 队列，也没有 hero 优先或每区限流**：同一时刻最多 `POOL_SIZE = 20` 个任务正在演出，任务是否入场只由视口可见性、队列长度和 worker 空位决定。首次相交就立即入队，不会积攒一批再处理；已有池尚未满员时，新入队的任务立刻补充 actor，已满则等待 worker 的 `while (queue.length)` 循环取走。一个 worker 可连续处理多项，直到队列暂时为空才离场。

“完成”分两种。正常完成不会调用 `stop()`：任务逐项结算，最后一个 actor 飞离后空的 layer 会自动删除，但 `#cv-rv-style` 与 `html.cv-rv-live.cv-rv-ready` 保留，作为不产生视觉副作用的会话状态；此时不应再期待下次滚动重新隐藏已完成内容。异常或重置路径才调用 `stop()`，它会一并移除样式、状态类与所有监听。初始化找不到 root／unit／任务，或 `init`、观察启动、rAF 回调抛错时，会 `console.warn` 后走这条恢复路径。

`document.hidden` 时取消 rAF，重新可见时按现有 timer／tween 恢复；这不会改变 DOM 的隐藏状态。resize 只在**宽度**变化时中止整场演出（高度单变不触发）；中止后不自动重启，而是呈现完整静态内容。`reduce` 在运行中变为 true 同样立即 `stop()`。

### 2.2 文本遮蔽与发现规则

文本揭示仍用 [CSS Custom Highlight API](https://developer.mozilla.org/en-US/docs/Web/API/CSS_Custom_Highlight_API) 给 Range 着色，不拆分或改写文本节点。脚本注入 20 条 `::highlight(cv-rv-tN) { color: transparent }`，`SLOT_COUNT = POOL_SIZE = 20`；任务开始绘制时占一个槽，`settleTask()` 释放槽并删除同名 Highlight。`rangesFor(pieces,count)` 从第 `count` 个字素之后建到各文本节点末尾，`applyMask()` 只遮蔽尚未显示的后缀；显示完整后 `CSS.highlights.delete(task.name)`，不保留原站历史遗留的 `rv-untyped`。若暂无可占槽位，代码直接揭示该任务而不是永久藏字。

分字使用 `Intl.Segmenter(undefined,{granularity:'grapheme'})`，没有该 API 时退到 `Array.from()`。TreeWalker 遍历 `SHOW_TEXT`，跳过只含空白的节点和 `SKIP_SELECTOR` 祖先；Range 仍能覆盖标题里的链接、加粗、`<br>`、emoji 和组合字。跳过遮蔽的子树包括 `pre, code, kbd, samp, script, style, noscript, textarea, select, button, hidden, aria-hidden='true', .copy, #comments` 及 `[data-cv-reveal='off']`，因此代码块、输入框、评论和显式关闭区始终正常可读。

内容发现只依赖通用语义元素：

- 文本目标是 `h1,h2,h3,h4,p,li,figcaption` 中的叶子块（自身内部不再含这些块），有面积、含可分段文字才入列。没有直接文本的 `li`（例如文章列表里只有链接和日期的行）会把各非空子元素分别当任务，所以 `/posts/` 的 56 行是 56 个链接加 56 个日期，共 112 项。
- 独立 `img` 也可是任务；已有文本任务自身或后代包含的图片不重复记账，因此 `p` 内的 2 张文章配图不会从段落中单独拆出，段落仍是完整任务。
- 任务只归属最近的 `.cv-rv-unit`；容器外或没有可见 unit 的内容不会被隐藏。图片由可选 WAAPI 淡入加向外增长的蓝框呈现，没有 Highlight 与 caret。

遮蔽是暂时且可逆的。正常路径每项都在 `finally settleTask()` 中清掉 `cv-rv-pending`、释放槽、移除临时节点；unit 的 `cv-rv-wait` 在该 unit 第一个任务真正开始绘制时解除，`remaining` 归零才清 `cv-rv-unit`。若在任务开始前把它滚出视口，worker 退回 `pending` 并重新观察，文本继续保持隐藏等待下次可见；已经开始的任务按文档坐标继续到结算。`data-cv-reveal="off"` 放在 section／fallback 直属容器上会排除整块；放在任务内部则由 `SKIP_SELECTOR` 跳过。

**降级是内容优先，不做“无 Highlight 仍继续量框”的次级动画。** reduced-motion 命中、缺少 `CSS.highlights`／`Highlight` 或缺少 `IntersectionObserver` 时，脚本在注入任何节点前直接返回；普通 HTML 原样可读。运行中切到 reduce 或出现异常则走 `stop()`：settle 所有候选、释放 20 个槽位、移除 actor／layer／style／内容类／监听，页面恢复初始布局。

### 2.3 光标、坐标与并发池

所有临时视觉节点都在 `.cv-rv-layer` 内：`position: fixed; inset: 0; z-index: 80; overflow: clip; pointer-events: none; user-select: none; aria-hidden="true"`。其子 `.cv-rv-plane` 是原点在文档左上角的坐标平面，`syncPlane()` 把它设为 `translate3d(-scrollX,-scrollY,0)`；光标、蓝框、尺寸标签和 caret 全存文档坐标。`scroll` 监听是 passive 且直接同步平面，`edgeStart()`、`exitActor()`、`placeCaret()`、`makeBox()`、`paintTask()` 都显式换算滚动偏移，所以即使站点的 `scroll-behavior: smooth` 让视口连续滑行，框也会贴着原文字移动。

这是重写修正的核心：只把 fixed overlay 直接放在视口坐标会在平滑滚动时迅速错位；而首个 intersection 到达时只按当时 `queue.length` 建 1 个 actor、之后不再补员，则会把 20 并发退化为 1 个 worker 串行 20 多项。现在的实现同时做了文档坐标对齐，以及每次相交／入队都按剩余空位补齐，验收专门用平滑滚动与逐站回滚覆盖这两种回归。

每个 actor 有独立 owner、颜色、名字、指针形状、位置、旋转目标和按压状态。工具来自三套内联 SVG 箭头：`arrow`、`ibeam`、`measure`，颜色来自 11 色数组，名字来自 20 个固定短名；按落时显示名字并稍微缩小。所有入场、按压、逐字推进、框增长和退场由自有的 rAF 时钟、timer、tween 和 token 驱动，`cancelToken()` 会结清所有等待 Promise 并由 `guard()` 退出异步流程。这里没有任何 `pointermove`／鼠标跟随、头像 splash、参考线或 HUD。

`ensureSwarm()` 在每次 IntersectionObserver 回调新增 queued 任务时执行；池为空或 workers 归零则新建 `{actors,workers,token}`，随后以 `min(20-workers, queue.length)` 补员。worker 与 actor 一一对应，每个 worker 顺序处理任务，但最多 20 个 worker 并行，所以文本框、caret、打字和 Highlight 可同时在 20 项上推进；worker 的 token 和 actor 的独立退场 token 分离，池归零取消 worker token 后仍能先飞离再删除，`stop()` 则以 `removeActor()` 直接即时清场。同一任务只可能被一个 worker `shift()` 取走；`settleTask` 幂等，`stop()` 对其余候选再结算也不会重复扣 `remaining`。

### 2.4 为什么它是非侵入式的

- 唯一接入点是 [`layouts/_partials/head.html`](../layouts/_partials/head.html) 的两行资源管道与同步 `<script>`；没有给 Markdown 正文、首页模板、文章模板、标题或头像添加 Reveal 标记。
- 发现顺序是 `main .content` 内可见且不嵌套在其它 section 中的最外层 `section` → 无 section 时取 `main .content`／`main` 的可见直属子元素。opt-out 只是可选属性，不需要任何业务类名。首页的 hero、contact、about、latest 和文章、列表走同一套池，没有专用节奏或 DOM 假设。
- 新增类与 CSS 全在 `cv-rv-*` 命名空间，由脚本注入。未读文本靠 Range／Highlight 遮蔽，不改字符、不让文字从 DOM 消失；SVG、box、caret 都是额外 overlay 节点，不改变正文网格。
- 若以后改版删去 `main .content`，会回退到 `main`；若既没有 section 也没有可用直属子元素或任务，初始化收尾为静态页面，不留下隐藏态。没有任务会被永久留在隐藏或透明状态：正常完成的 `settleTask` 与异常的 `stop` 都移除 pending，并释放所有自己创建的 Range。

### 2.5 为 Hugo 做的裁剪与体积

在 [`layouts/_partials/head.html`](../layouts/_partials/head.html) 中通过 Hugo 自带资源管道输出：

```go-html-template
{{ $reveal := resources.Get "js/cvooc-reveal.js" | js.Build (dict "targetPath" "js/cvooc-reveal.min.js" "target" "es2022" "minify" true) | fingerprint }}
<script src="{{ $reveal.RelPermalink }}" integrity="{{ $reveal.Data.Integrity }}"></script>
```

- **一个源 JS 文件、一个发布的 minified JS 文件**。CSS 字符串、SVG 路径和样式都在源文件里；运行时没有 npm 包、CDN、字体或 Reveal 自己的网络请求。Hugo 的 `js.Build` 用内置 esbuild 打包压缩，不会把开发依赖发给访问者。
- 同步载入是有意的：在 head 阶段就注入防闪现规则，避免大块正文闪现后才隐藏。构建后文件名带内容指纹，标签带 SRI。
- 本地最终生产构建实测：源文件 27,768 B；生成的 `cvooc-reveal.min.30b04f3b88fc2dbbcd552e9d0da06ef198991e3ad105799977edf35c5bddee4a.js` 为 16,548 B（gzip level 9 为 6,650 B）。CI 的 Hugo 版本或压缩器版本不同可改变字节数与哈希，应重新以构建产物为准。作为对照，参考库的 min 文件 41,319 B，swarm-site 的演示 bundle 184,683 B。
- 裁掉参考库的 HUD、自定义事件总线、配置 API、复制粘贴、反向拆建等整站功能，也裁掉原站中的参考线、头像 splash 与鼠标群。顶部命名的节奏常量只剩 `POOL_SIZE = 20`（`SLOT_COUNT` 随它定义）、`FONT_WAIT = 1000`；具体 tween 时长写在相关函数内。
- 现代浏览器基线：Hugo `target: es2022`，原生 `Intl.Segmenter`、可选 WAAPI、CSS Highlight、IntersectionObserver。没有 Babel、polyfill 或框架；无 `Intl.Segmenter` 时仍能按 `Array.from` 逐码点揭示，无 Highlight 时直接呈现原文。

## 3. 与参考行为的对照

| 能力 | 原站 | cursor-swarm.js 默认 | 本实现 |
| --- | --- | --- | --- |
| 初始隐藏、字体等待 | 有 | 有（通用建页） | 有；等 `fonts.ready` 或 1000ms，能力缺失或 reduce 不隐藏 |
| rAF 自定义时间线 | 有 | 有 | 有；自建 timer/tween/actor token，可取消 |
| 文本逐字揭示 | 有（内部 `rv-untyped`） | 有 | 有（自建 20 个 `cv-rv-tN`，字素级 Range） |
| 多色光标／工具／名字 | 有 | 有 | 有；箭头、I-beam、测量工具与 20 个短名 |
| 测量框／尺寸标签 | 更密集，连导航也框 | 有 frames/guides | 有；聚焦可见文本与独立图片，框增长并显示实测尺寸 |
| 参考线／头像 splash | 有 | 通用 spawn，不是头像编排 | 不包含；不增加这类密集装饰 |
| 鼠标跟随 swarm | 有，约 6s 会话并离场 | 有 idle 视觉；默认留在屏幕 | 不包含；不监听指针，移动鼠标不生成 actor |
| 滚动懒揭示 | 有，向下随滚动进入 | 有；可向上 deconstruct | 有；任意方向进入视口即入队，未开始的离屏项退回 pending，不反向拆建 |
| 完成后光标离开 | 是 | 默认否，需 `exitAfterBuild: true` / `'edge'`；`'home'` 回起点 | 是；队列空后 worker 亲自送 actor 出视口再删除，正常完成不需要 `stop()` |
| 依赖／形态 | 原站 bundle，无明确许可 | MIT，通用单文件库 | 原创，单文件，零运行时依赖 |

这张表中“原站”列来自公开页面观测，不意味着拿过它的源代码或取得其许可；本实现是保留主要机器行为和视觉语言的行为级 clean-room 复现，不是逐像素克隆。

## 4. 浏览器验收

最终源码通过 `./hugo.exe --minify --environment=production --destination <临时目录>` 实际构建（本地 v0.150.1+extended，191 pages、114 static files、0 errors）。用临时 HTTP 服务加载构建产物中带内容指纹的最终 JS，在无头 Chromium（Playwright，隔离上下文）运行；非本站请求返回 204，不参与验证。以下是最终脚本一次的实测值，动画带随机性，不将这些时刻当作固定帧数。全部场景断言通过，`pageerror` 与脚本 console warning/error 均为空。

| 场景 | 观察到的结果 |
| --- | --- |
| 首页 1280×900 首屏 | DOMContentLoaded 约 293ms 时 4 个区块仍隐藏、53 项待揭示；464ms 已有 20 个光标，795ms 首批框与 caret 出现，1225ms 框/caret/Highlight 都到 20，峰值 hands/boxes/carets/highlight 为 20/20/20/20。首屏稳定后已完成 29 项、24 项仍是视口外的 lazy pending；所有当时可见文字都可见。底部约 1033px，平滑滚到底后 53 项全部完成；之后鼠标移动不生成游标，滚回顶部不重播。最终临时节点/类/highlight/overlay 皆清空，只余 inert 的样式与 html live+ready，无横向溢出。 |
| `/posts/` 列表与滚回重访 | 56 个链接 + 56 个时间共 112 项；初始只启动可见的 30 项，其余 82 项在下方保持 pending，峰值仍到 20 并发。平滑滚到底（y=2227）时启动 82 项，剩余 30 项位于上方视口外且没有可见项被藏。瞬时逐站向上：y=1877 时开始 96 项（余16）、y=1527 时 108（余4）、y=1177 时 112（余0），回到 y=0 清场，全部 112 项完成且未重复隐藏已读内容。 |
| 宽度中断与鼠标移动 | 1280×900 活跃时约 643ms 有 hands 20、box/caret/layer/highlight；宽度改为 900×900 后先等 160ms 防抖，再清理到 live/style false、overlay/actor/框/highlight/pending 全 0，所有 20 个可见文字目标不再被藏，页面没有横向溢出。随后移动鼠标仍无 actor。 |
| reduced-motion | 从加载起就 `reduce`：没有 style／任何 cv-rv 节点或类，started=0，隐藏可见文字=0，29 个文本目标均正常呈现。另一种情况是运行到 hands20、框8、highlight8 时动态切 `reduce`：不用等动画收尾，全部即时清场，style/live/ready 移除，29/29 可读。 |
| 不支持 CSS Highlight | init 脚本把 `window.Highlight` 与 `CSS.highlights` 设为 undefined：不注入样式、不藏文字、不起动画，overlay/style/cvNodes 为 0，29/29 文本目标可见，无异常。 |
| 移动端 375×812，触屏，dpr 2 | 共 53 项，初始启动视口内 16 项并达峰值 16，37 项在下方 pending，可见区隐藏文字为 0。平滑滚到底后 53 项全部完成、峰值 20、可读文字全显；再滚回顶部所有临时状态为 0，顶部 16/16 可见，无横向溢出。 |
| 文章页（标题、段落、代码、图片） | 21 项文本任务（2 个 H1、13 个 P、6 个 H2）；初始 7 项/峰值 7，随后以约 495px 步进到 y=3286，启动数 7→11→17→18→18→18→21→21，最终全完成并清场。固定内容中 pre=4、code=4、img=2、heading=8；被打断标记的跳区元素前后都 0 个，代码文本长度 2475 保持不变，正文末尾仍可读。 |

验收也逐张查看了最终截图：移动端首屏与滚到底的列表、文章首部、900×900 中断后的静态页、reduce 页面，文本和布局都正常，没有光标、蓝框或空白标题残留。判定可读性时直接取 `getComputedStyle(...).visibility` 与真实几何位置，而不是只看类名；视口外尚未轮到的 hidden 是懒揭示的预期状态，所以分两套断言：演出中只要求“当前可见的文字没有一项被隐藏”，完成并滚动遍历全页后再要求 pending／wait／unit／actor／框／caret／highlight 全归零。

### 尚未验证或不应过度声明的部分

- 只实测了 Chromium（1280×900、900×900、375×812 触屏上下文）；没有把 Firefox、Safari、旧浏览器或真实手机 GPU 说成已验证，兼容性结论来自标准 API 与降级检查。
- 未做低端设备帧率／内存基准；体积是可复算的字节数，并发与可读性有断言，但流畅度不是跨设备保证。
- 没有测试阅读器、强制颜色模式、隐私设置拦截全部脚本，或后台标签页暂停后恢复的时序；`visibilitychange` 的恢复仅有代码路径，不在本轮自动断言内。单独改视口高度不触发清理（只比较宽度），加载后从 reduce 切回非 reduce 也不会自动启动，均属明确的实现边界。
- 原站有随机路径和未公开实现，不声称逐帧等价。参考线、头像 splash、鼠标跟随群等原站演出是本次主动裁掉的范围，不是已复刻功能；光标群、框体数量和动画时长也不保证与原站相同。

## 5. 交付文件与后续维护

| 文件 | 作用 |
| --- | --- |
| [`assets/js/cvooc-reveal.js`](../assets/js/cvooc-reveal.js) | 唯一源脚本：注入 CSS、发现单位和任务、IntersectionObserver 入队、20-worker rAF 引擎、坐标平面、Highlight 揭示、清理与降级 |
| [`layouts/_partials/head.html`](../layouts/_partials/head.html) | 用 Hugo `js.Build` 压缩、加指纹与 SRI 并同步加载；不承载 Reveal 业务逻辑 |
| `docs/cvooc-reveal-research.md` | 本调研、最终架构、对照与验收记录 |

日后要调节奏，优先改脚本顶部仍有名字的 `POOL_SIZE`（同时决定 Highlight 槽位数）和 `FONT_WAIT`；各类小动画时长直接写在 `moveActor`、`growBox`、`typeTask` 等函数里，改滑块前应重新跑并发与无残留断言。要关闭某块动画，在其容器加 `data-cv-reveal="off"` 即可，无需改文章结构；要全局停用只需去掉 head 中的两行接入和资源。正常构建后 Hugo 会自动生成新的 minified 指纹文件，无需手工维护 `public/` 或版本查询参数。