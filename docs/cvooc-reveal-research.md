# cvooc 博客首屏 Reveal 动画：调研与实现

日期：2026-12-15　范围：<https://winc.si/zh-cn/> 的首屏／滚动揭示体验，以及 cvooc 博客中的轻量复现。

## 结论摘要

原站的 Reveal 不是普通的“给区块加淡入类名”，而是把整个页面当成一张正在被协作编辑的画布：初始内容不可见，字体就绪后，测量框、参考线、彩色光标与文本逐字揭示由同一条 rAF 时间线驱动；滚动到的新区块再次进入流程，最后所有光标退场，只留下正常页面。

复现采用行为级 clean-room 实现：不加载原站脚本、不引用任何第三方运行时代码。唯一运行时代码是 [`assets/js/cvooc-reveal.js`](../assets/js/cvooc-reveal.js) 一个文件，CSS 也由它注入。它按通用 DOM 语义自动找区块，不要求逐篇文章添加类名、`data-*` 或包装元素。

与原站一样保留的主要体验：先隐藏后揭示、字体就绪流程、CSS Highlight 文本遮蔽、逐字打字、亮蓝测量框和尺寸徽标、参考线、多色光标／文字光标／测量工具、头像环绕 splash、鼠标移动时的跟随光标群、懒揭示，以及**完成后光标真正离开视口并从 DOM 移除**。

为了适合博客而不是演示站，它不是原站的逐像素克隆：原站会同时框选导航等细小元素，画面非常忙碌；本实现把测量聚焦在每个区块内至多两个语义目标，保留正文可读性，并省去 HUD、音效、粒子、复制粘贴、反向拆建、配置面板等与本任务无关的通用能力。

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

## 2. 实现设计

### 2.1 运行数据流

```text
head 中同步加载唯一脚本 cvooc-reveal.js
  │  不满足 reduced-motion 时才注入 cv-rv-* 样式、给 html 加 cv-rv-live
  │
  ├─ DOMContentLoaded：在 main .content（退路 main）发现 section 等可见区块
  │     └─ 标记 cv-rv-unit + cv-rv-wait；html.cv-rv-ready
  │
  ├─ Promise.race(document.fonts.ready, 1000ms)
  │
  ├─ IntersectionObserver：rootMargin 0 0 -12% 0，threshold 0
  │     └─ 相交项批处理 160ms → pump()
  │           ├─ 最多 3 个并发 job；首页保证 hero 先完成到首字可读再放行其它区块
  │           ├─ splash：头像周围多光标入场与环绕（若有 .home-main .hero 的 .avatar）
  │           ├─ frameTargets：当前视口内至多 2 个头标题／图片等；画参考线、蓝框和尺寸
  │           ├─ collectTextTasks：至多 6 个可见、可安全遮蔽的文本块（≤180 个字素）
  │           ├─ addMask：每个块占一个 CSS Highlight 槽位；先整块遮蔽
  │           ├─ 至多 2 个打字 worker；首块第一个字素真正出现时 showJob()
  │           │     └─ 解除 wait，区块可见；后续字素继续揭示；sweepElements() 轻量揭示图片列表项
  │           └─ finally closeJob()：停动画、移框、删 Highlight、退场光标
  │
  ├─ pointermove（仅真实 mouse 指针）：在仍有活动 job 时生成 4–7 个弹簧跟随光标
  │     └─ 指针静止 1.4s 或会话满 6s 即朝边缘退出；完成后不再生成
  │
  ├─ scroll / resize 去抖 140/120ms：interrupt() 立即结束活动 job（已显示内容保持可见），再 pump()
  └─ 全部完成：overlay 自动变空并移除，html 上只剩无视觉副作用的 live/ready 状态类
```

### 2.2 文本揭示：为什么用 CSS Custom Highlight API

[CSS Custom Highlight API](https://developer.mozilla.org/en-US/docs/Web/API/CSS_Custom_Highlight_API) 能在**不改写文本节点**的前提下给 Range 上色。引擎给每个任务分配至多 18 个槽位，动态注入 `::highlight(cv-rv-tN) { color: transparent }`，再按原生 [Intl.Segmenter](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/Segmenter) 的字素簇边界一段段扩大 Range。这样：

- 不 `innerHTML` 拆分字符，不破坏链接、加粗、表情、组合字和搜索 / 翻译文本；
- 标题、链接、`<br>` 组合文本可以整块逐步揭示；
- 每块结束立即释放槽位，块之间可以并发；
- 对 `pre/code/kbd/samp`、按钮、表单、`hidden`、`aria-hidden`、`.copy`、`#comments` 与 `[data-cv-reveal="off"]` 等路径跳过遮蔽。

可用性降级是显式设计：不支持 `CSS.highlights` / `Highlight` 的浏览器不会进入逐字打字路径，仍会走测量、揭示与最终清理；`prefers-reduced-motion: reduce` 在脚本开头直接 return，不注入样式、不添加隐藏类、不创建 overlay；脚本早退/抛错时 `stop()` 清掉所有状态，内容恢复可见。脚本未执行时页面本来就是普通可见内容，仍是渐进增强。

### 2.3 光标群不是简单 CSS 动画

所有 overlay 都在一个 `position: fixed; pointer-events: none` 的 `.cv-rv-layer` 内，SVG 箭头／I-beam／测量工具混用，颜色与名字来自固定小数组。位置由引擎自己的 rAF 时钟与 token 驱动：

- **脚本 worker**：从区块距离最近的视口边缘外进入，移动到目标，逐字揭示；完成后 `retireActor(a, 2.4)` 等待一段随机 idle，再朝最近边缘飞出并被 `remove()`。
- **头像 splash**：围绕圆形头像排列 5–8 个光标，入场后以相反方向小幅环绕约 0.9s，最后逐个离场；头像只作为允许被停靠的锚点（`visibility: visible`），原文布局不变。
- **鼠标跟随群**：只用鼠标 `pointerType`，触屏不会凭空生成；在动画仍工作时跟随进入的光标做带阻尼的弹簧轨道。每个 actor 有角度、方向、半径、刚度、相位扰动，箭头按速度方向转向。会话超时后全部朝边缘离开；任务队列空闲时 `endPointer(true)` 立即收尾；reveal 结束后 `pointermove` 不会生成第二批。
- **滚动 / 缩放中断**：正在活动的 job 被直接结束并保持可见，槽位与临时框先清，余下离场 actor 自行飞出；指针与打字共用同一 token/取消机制，避免两份代码同时操作一个节点。

这里的“离场”不是 `opacity: 0` 留在屏幕里：最终 `.cv-rv-hand`、`.cv-rv-box`、`.cv-rv-guide`、`.cv-rv-caret`、`.cv-rv-anchor` 均为 0，`.cv-rv-layer` 被移除，新滚入的区块才开始下一份任务。

### 2.4 为什么说它是非侵入式的

- 唯一接入点是 [`layouts/_partials/head.html`](../layouts/_partials/head.html) 的两行资源管道与同步 `<script>`；没有给 Markdown 正文、首页模板、文章模板或标题添加 Reveal 标记。
-  Discovering 顺序是：`main .content` 下的非嵌套 `section`（可见且有面积）→ 若无则 `main .content`／`main` 的可见直接子元素；opt-out 仅是一个可选属性。文章只有一个语义 section 也正常；首页的 hero、contact、about、latest 自动被识别。
- 文本目标用通用的 `h1..h4, p, li, figcaption` 等语义标签，不依赖文章标题、文章顺序或 DOM 深度。测量目标也是通用标题／图片，不要求作者预埋坐标。
- 所有新增类名和 CSS 藏在 `cv-rv-*` 命名空间并由脚本注入，不改原字体、网格或正常布局；未读文本用 Range／highlight 遮蔽，不动实际文本；样式全部卸载在单文件里。
- 首页有特殊节奏，但只在 `.home-main .hero` 和其 `.avatar` 存在时生效；换成普通列表页或没有头像的首页也能正常降级。
- 如果以后改版把 `main .content` 去掉，仍回退到 `main`；如果连可识别区块都没有，脚本停止且不隐藏内容。

### 2.5 为 Hugo 做的裁剪

在 [`layouts/_partials/head.html`](../layouts/_partials/head.html) 中通过 Hugo 自带资源管道输出：

```go-html-template
{{ $reveal := resources.Get "js/cvooc-reveal.js" | js.Build (dict "targetPath" "js/cvooc-reveal.min.js" "target" "es2022" "minify" true) | fingerprint }}
<script src="{{ $reveal.RelPermalink }}" integrity="{{ $reveal.Data.Integrity }}"></script>
```

- **一个源 JS 文件；一个发布的 minified JS 文件**。CSS 字符串、SVG 路径、样式规则都在里面；运行时没有 npm 包、CDN、字体或网络请求。Hugo 的 `js.Build` 使用 Hugo 自带 esbuild 做打包压缩，不向访问者发送依赖，也不是手写的第二份库。
- 同步加载是有意的：脚本只有约二十 KB，在 `<head>` 早期记录 live 状态能避免大块正文先闪现再隐藏；构建后带内容指纹与 SRI，可放心长期缓存文件名。
- 裁剪掉参考库的 UI/HUD、自定义事件总线、公开配置 API、复制粘贴／归位、反向拆建、媒体库、打字机字体选择、固定帧率参数等本博客不需要的能力；保留的固定常量是：最多 3 个并发任务、每区块 2 个文本 worker、最多 6 个文本块、每块最多 180 个字素、字体等待上限 1000ms、18 个 Highlight 槽位、指针静止 1.4s / 最长 6s、普通 worker idle 2.4s。
- 原始来源经 Hugo 构建后的代表值：源文件 35,347 B（gzip level 9 为 10,208 B），最终 `cvooc-reveal.min.<hash>.js` 20,936 B（gzip 8,270 B）。对比 cursor-swarm.js 的 min 文件 41,319 B、swarm-site 的演示 bundle 184,683 B，知道差别主要来自“首屏／区块用得到的部分”而不是依赖换皮。
- 兼容基线是当前现代浏览器：Hugo `target: es2022`，使用原生 `Intl.Segmenter`、可选的 CSS Highlight、IntersectionObserver、Web Animations（仅用于图片／列表项的轻量 sweep，缺失也会跳过），并有早退/降级。没有 Babel、polyfill 或框架。

## 3. 与参考行为的对照

| 能力 | 原站 | cursor-swarm.js 默认 | 本实现 |
| --- | --- | --- | --- |
| 初始隐藏、字体等待 | 有 | 有（通用建页） | 有，等待最多 1s；无 Highlight／reduced-motion 不隐藏 |
| rAF 自定义时间线 | 有 | 有 | 有，token 可取消 |
| 文本逐字揭示 | 有（内部 `rv-untyped`） | 有 | 有（自建 `cv-rv-tN`） |
| 多色光标／工具／名字 | 有 | 有 | 有 |
| 测量框／参考线／尺寸标签 | 更密集，连导航项也框 | 有 frames/guides | 聚焦可见内容，至多每块两目标 |
| 头像 splash | 有 | 通用 spawn，不是头像编排 | 有，博客首页专属 |
| 鼠标跟随 swarm | 有，约 6s 会话并离场 | 有 idle 视觉；默认留在屏幕 | 4–7 个弹簧轨道，仅活动期间，超时离场 |
| 滚动懒揭示 | 有，向下随滚动进入 | 有；可向上 deconstruct | 有；中断直接结束当前任务，不反向重建 |
| 完成后光标离开 | 是 | 默认否，需 `exitAfterBuild: true` / `'edge'`；`'home'` 回起点 | 是，节点删除、overlay 移除、Highlights 清空 |
| 依赖／形态 | 原站 bundle，无明确许可 | MIT，单文件通用库 | 原创，单文件，零运行时依赖 |

这张表中“原站”列来自观测，不意味着拿过它的源代码或取得其许可。

## 4. 浏览器验收

实际 Hugo 生产构建（`hugo --gc --cleanDestinationDir`，v0.150.1 extended，191 pages）后，用临时本地静态服务加载带内容哈希的最终产物，在 headless Chromium 1187 / Playwright 1.55 的隔离网络中运行（非本站的外部请求返回 204，不参与验证）。共 8 个独立上下文，全部通过；没有 pageerror，也没有脚本 console warning/error。

| 场景 | 观察到的结果 |
| --- | --- |
| 首页桌面 1280×900，含真实鼠标移动 | DOMContentLoaded 后约 164ms：四个区块全为 wait/hidden；约 988ms 已出现 15 个光标（头像 splash + 鼠标群）；首字约 2.48s 时 hero 才解除 wait，3.65s 才轮到其它区块。鼠标群最多 17 个 overlay hand；首屏三个区块结束时手型/光标/框/参考线都为 0，overlay 和 Highlights 均已被删；latest 在视口外保持懒等待。滚到底后它也能完成，所有最终正常可见、无横向溢出。此后移动鼠标不再生成光标，滚回顶部不会把已完成内容再隐藏。 |
| 滚动中断 | hero 正在打字时跳到最底：已显示的 hero 保持 visible，不是卡在半遮蔽；底部 latest 能进入，滚回顶部后全部收尾，最终 hand/box/caret/highlight 都 0。 |
| 缩放中断 | 1280×900 正在打字时改为 1000×700：活动任务安全收尾，内容可见；滚到底完成后所有区块正常、无残留、无横向溢出。 |
| 移动端 390×844，触屏 | 初始仍先隐藏，hero 约 2.3s 可见；触摸不会成为鼠标群；逐段滚动到后续区块再到底，全部完成并清场，横向不溢出。 |
| `prefers-reduced-motion: reduce` | 约 0.37s 检查：html 没有 live/ready、没有注入 `#cv-rv-style`、四个区块本来全部可见；移动鼠标与滚动不触发任何 actor 或隐藏。 |
| 最长文章 `/posts/前端/vue3全家桶指北/` | 生产页约 87KB HTML、51 个段落、6 个 h2；约 2.3s 首字可见，约 9.2s 所有 actor 收完、无残留、正文尾部仍 visible、不溢出。长文不会把上限外的段落永久遮住。 |
| 文章列表 `/posts/` | 56 个链接正常，单 section 约 0.74s 已开始可见，约 8.45s 全部收完，最终无 overlay/highlight。 |
| 移除 Highlight API 的降级 | 通过 `addInitScript` 把 `CSS.highlights` 和 `Highlight` 临时置空；仍能走测量与揭示，最终首屏与全页全部可读、无异常。 |

验收还包括视觉复核：原站和当前实现都在 500ms、2s 左右截图比对过；本实现的测量框用清晰的亮蓝、白色尺寸字，首字出现前整块不提前移除 wait，hero 不被侧栏抢先，避免早期版本中“只有透明字框的空白标题”。最终正常页面的布局与动画前相同，没有额外滚动条。

### 尚未验证或不应过度声明的部分

- 只实测了 Chromium（桌面 1280×900、1000×700 和触屏 390×844），没有把 Firefox、Safari 或旧浏览器说成已验证；兼容性结论来自标准 API 和分支检查。
- 未做低端手机帧率／内存基准；体积是确定的字节数，流畅度是行为测试期间的观察，不是跨设备保证。
- 原站的随机路径与内部实现没有逐帧等价；本实现是保留关键体验的轻量变体，不是原站录屏的逐像素复刻。
- 没有测试阅读器、强制颜色模式或浏览器隐私设置拦截元素动画的所有组合；代码中保留了 reduced-motion、无 Highlight、异常 `stop()` 的恢复路径。

## 5. 交付文件与后续维护

| 文件 | 作用 |
| --- | --- |
| [`assets/js/cvooc-reveal.js`](../assets/js/cvooc-reveal.js) | 唯一源脚本：注入 CSS、发现区块、rAF 引擎、光标、文字揭示、滚动与降级 |
| [`layouts/_partials/head.html`](../layouts/_partials/head.html) | 用 Hugo `js.Build` 压缩、加指纹与 SRI 并加载；同步移除旧的 IntersectionObserver `data-reveal` 逻辑 |
| `docs/cvooc-reveal-research.md` | 本调研、设计说明与验收记录 |

日后调整节奏，优先改脚本顶部的常量（`CONCURRENCY`、`MAX_BLOCKS`、`MAX_CHARS`、`IDLE`、`FONT_WAIT`、`SLOT_COUNT`）；要关掉某一区域的动画，只需给它的容器加 `data-cv-reveal="off"`，不需要改变结构。正常构建后 Hugo 自动生成新的 minified 指纹文件名，无需手工维护 `public/` 或版本查询参数。
