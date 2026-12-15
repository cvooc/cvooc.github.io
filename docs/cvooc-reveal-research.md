# cvooc 博客 Reveal 动画：调研、高保真编排与验收

日期：2026-12-16　范围：<https://winc.si/zh-cn/> 的 Reveal 体验、califa/swarm-site 的高保真参考，以及 cvooc 博客中的单体实现。

## 结论摘要

原站的 Reveal 不是普通的“给区块加淡入类名”，而是把整个页面当成一张正在被协作编辑的画布：初始内容不可见，字体就绪后，测量框、参考线、彩色光标与文本逐字揭示由 rAF 时间线驱动；滚动到的新区块再次进入流程，最后光标退场，只留下正常页面。

复现采用行为级 clean-room 实现：不加载原站脚本、不引用任何第三方运行时代码，也不搬用无许可证的参考仓库产物。唯一运行时代码是 `assets/js/cvooc-reveal.js` 一个文件，CSS 与光标 SVG 都由它注入。它按通用 DOM 语义自动发现单位、任务和有文字的可视表面，不要求逐篇文章加类名、`data-*` 或包装元素。

当前版本在并行 Reveal 基线上保留四类高保真动作：**导航重绘并逐字输入**、**标题画框→输入→连续放大→拖动归位**、**卡片先画框再打字**、**活动区块的红色范围线**。导航是独立于正文 worker 的 chrome actor；标题和卡片仍是真实 DOM 任务；范围线跟随当前可见且未完成的 unit。20 并发正文池、CSS Highlight 遮蔽、真 DOM 文字、文档坐标平面与滚动懒揭示全部保留。随后一轮按反馈补上三项：标题临时放大使文档流移动时，蓝框与 caret 每帧从实时几何同步；动画覆盖 `h1–h4` 四个级别，草稿字号按终字号自适应；文章 `pre` 代码块整块作为一个任务，只用一个框、一个光标与一条 Highlight 输入全部文本（含换行与缩进）。标签云中的每张 `a.tag-card` 也接入为普通文本任务：标签名与计数共享一个框、一个光标与一条逐字流，同时保持原有链接、尺寸与换行。正常完成后临时节点、内容类、inline 样式、CSS Highlights 和范围线归零，只留下无视觉副作用的样式与 html 状态类。

这不是原站的逐像素克隆。对 winc.si 的公开页面观测中，导航主要是 I-beam 逐字打在真实 header 上，大标题以缩放与逐字组合；用户要求的“画导航、标题分阶段变框变形”更接近 swarm-site 打包演示里的画布编排。本实现只借用可观察的阶段和节奏，把它重新表达在真 DOM 上用可取消的 actor 实现。没有引入演示包的 canvas、React、场景描述、HUD、头像 splash、音效或指针跟随。
其中标题在 H1–H4 全部级别的放大拖动、字体重排时覆盖层随流移动、`pre` 代码块整块逐字输入，以及 `/tags/` 标签云的逐字兼容，是按用户后续反馈对博客做的增量；不对原站或参考包的对应实现作额外声明。

## 1. 参考资料：哪些是直接观察，哪些是许可约束

### 1.1 winc.si 的公开页面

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
2. 原站结束时 `CSS.highlights` 中仍保留一个名字为 `rv-untyped` 的条目，即使其中没有有效文本；验收不能以原站该值作为本实现的目标。本实现会把自己分配的所有 highlight 槽位删干净。

补充观察用于区分“原站已有”与“本次新增”：原站导航是真实菜单文本上的逐字输入，未看到独立绘制整条导航栏的阶段；大标题用 transform 缩放配合揭示；卡片表面与子文本分阶段出现；页面还有随 section 和 heading 出现的细参考线。对原站脚本的证据仅为公开页面输出，没有复制它的无许可 bundle。

### 1.2 cursor-swarm.js 与 swarm-site 的形态、许可和约束

#### [ZhengLinLei/cursor-swarm.js](https://github.com/ZhengLinLei/cursor-swarm.js)

- 仓库为 MIT 许可，版权行是 `© 2026 ZhengLinLei <zheng9112003@icloud.com>`；许可允许复用，但复制仍需保留版权与许可声明。本次把它当作行为参考，没有复制任何代码。
- 仓库根目录的 `cursor-swarm.js` 约 74 KB，`cursor-swarm.min.js` 约 41 KB，另有很大的示例与 README。它是一套通用库：自动把正文、标题、单词、媒体和框架分派给多个 agent，带滚动触发的拆建、自适应速度、HUD、sparks、复制粘贴、归位、回调等选项。对只做 Reveal 的 Hugo 站来说，大部分代码不会用到。
- 关键行为差异在 `DEFAULTS` 与 `_pump`：`exitAfterBuild` 默认是 `false`，`idle` 默认是 `"dim"`。任务做完后只调用 `_idleLook(..., true)`，光标会继续处理后续元素；因此默认“完成后还在屏幕里变暗”，并非离开。只有显式设 `exitAfterBuild: true`／`"edge"` 才会在队列空闲后延迟离场。另有 `deconstruct: true` 的向上滚回拆建，这与一次性揭示后保持稳定的目标不同。
- 即使选对选项，它仍会在滚动、尺寸和生命周期语义上给博客带来原站没有的负担；直接引入又违反单体、少依赖、按 Hugo 裁剪的要求。

#### [califa/swarm-site](https://github.com/califa/swarm-site)

- 仓库主体只有 `.nojekyll`、719 B 的 `index.html`、约 184,683 B 的 `assets/index-BcWSe1v5.js` 和约 2,331 B 的 CSS；主分支没有 README、没有库入口、没有源码映射，也没有 LICENSE 文件（GitHub license 字段为 null）。
- 那个大 bundle 是构建后的 React 演示站，包含 React 生产代码和该页自己的声明式场景／逐字符逻辑，不是 cursor-swarm.js 的依赖分发文件，也不是可 import 的库。它没有可复用许可证，不能因为浏览器里能运行就把它视为开源资产。本次只在临时的干净室研究副本里观察、记录行为，没有把它的代码、产物、样式、数据或场景表复制进博客。
- 描摹到的可观察阶段如下，用来约束本实现的节奏感，不当作原站规格，也不复制其中的状态机：画框时用 cross 光标拖出蓝框，完成后短暂停留，再圆角填色并退去框；文本等所属框完成后才开始；大标题的放大经过多档字号，向红色参考线靠近时有磁吸阈值，最终布局不变；红色参考线沿文档方向延伸，相关文本完成后延迟淡出；选中框带角手柄和尺寸 badge。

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
  │    ├─ root = main .content，否则 main；筛选可见最外层 section（无则取直属子元素）为 unit
  │    ├─ discoverTasks(root)：普通文本／独立图片任务，以及符合条件的 display heading 任务
  │    ├─ 收集可见表面 → 子任务记录最近 surface blocker；startSurfaces 只保留有 blocker 的表面
  │    ├─ 加 cv-rv-unit + cv-rv-wait，任务加 cv-rv-pending；surface 加 cv-rv-surface-pending
  │    ├─ html 加 cv-rv-ready；监听 resize、scroll、visibilitychange、reduced-motion change
  │    └─ Promise.race(document.fonts.ready, FONT_WAIT=1000ms) → beginObservation()
  │         ├─ beginChrome()：可选 header 独立绘制／逐字演出，不阻塞正文
  │         ├─ refreshGuides()：为当前可见且未完成的 unit 排范围线
  │         └─ IntersectionObserver 观察 pending 任务
  │
  ├─ IntersectionObserver（rootMargin:0，threshold:0）
  │    ├─ blocker 未 done → held，ensureSurface(surface) 启动画框；表面完成才releaseSurface()入正文 queue
  │    ├─ 无 blocker → queued，unobserve；ensureSwarm() 补员至 POOL_SIZE=20
  │    └─ refreshGuides()：当前活动 unit 改变时淡出旧线、重画新线
  │
  ├─ runWorker：while queue.length 取下一项
  │    ├─ !onScreen(el)：退回 pending 并重新 observe，不启动动画
  │    ├─ display heading → paintHeading：蓝框→小字号逐字→放大→drag/回位→还原原 style
  │    ├─ 普通文本 → paintTask：入场→按压→遮蔽→框、caret 与逐字揭示并发
  │    └─ 图片：可选 WAAPI 淡入→解除隐藏→框增长与计时并发
  │    ├─ finally settleTask：释放槽位与任务节点、还原临时 style/表面，remaining--，刷新 surface/guide
  │    └─ 队列空 → worker 异步飞离，actor 删除
  │
  ├─ scroll：syncPlane() + refreshGuides()，overlay 平面随 -scrollX/-scrollY 平移
  ├─ 视口宽度变化（160ms 防抖，innerWidth !== lastWidth）→ stop()
  ├─ prefers-reduced-motion 切换为 reduce → stop()；仅高度变化会刷新 guides，不整场中止
  └─ stop()：取消 tokens/tweens/actors，恢复所有暂改样式，移除节点、Highlight、样式、类名和监听
```

核心区别是**没有按 section 的 job 队列，也没有 hero 优先或每区限流**：同一时刻最多 `POOL_SIZE = 20` 个正文任务正在演出，任务是否入场由视口可见性、队列长度、blocker 是否完成和 worker 空位决定。已有池尚未满员时，新入队的任务立刻补充 actor；已满则等待 worker 的 while 循环取走。一个 worker 可连续处理多项，直到队列暂时为空才离场。

“完成”分两种。正常完成不会调用 `stop()`：任务逐项结算，最后一个 actor 飞离后空的 layer 会自动删除，但 `#cv-rv-style` 与 `html.cv-rv-live.cv-rv-ready` 保留，作为不产生视觉副作用的会话状态；此时不应期待下次滚动重新隐藏已完成内容。异常或重置路径才调用 `stop()`，它会一并移除样式、状态类与所有监听。初始化找不到 root／unit／任务，或 init、观察启动、rAF 回调抛错时，会 console.warn 后走这条恢复路径。

`document.hidden` 时取消 rAF，重新可见时按现有 timer／tween 恢复；不改变 DOM 隐藏状态。宽度变化才中止整场演出；中止后不自动重启，而是呈现完整静态内容。reduce 在运行中变为 true 同样立即 `stop()`。

### 2.2 文本遮蔽、发现规则与表面 blocker

文本揭示仍用 [CSS Custom Highlight API](https://developer.mozilla.org/en-US/docs/Web/API/CSS_Custom_Highlight_API) 给 Range 着色，不拆分或改写文本节点。脚本注入 20 条 `::highlight(cv-rv-tN) { color: transparent }`，`SLOT_COUNT = POOL_SIZE = 20`，更准确地说每个正文 worker 同时最多占一个槽；`settleTask()` 释放槽并删除同名 Highlight。`rangesFor(pieces,count)` 从第 count 个字素之后建到各文本节点末尾，`applyMask()` 只遮蔽尚未显示的后缀；显示完整后 `CSS.highlights.delete(task.name)`，不保留原站历史遗留的 `rv-untyped`。若暂无可占槽位，直接揭示该任务而不是永久藏字。

分字使用 `Intl.Segmenter(undefined,{granularity:"grapheme"})`，没有该 API 时退到 `Array.from()`。普通文本的 TreeWalker 遍历 `SHOW_TEXT`，跳过只含空白的节点和 `SKIP_SELECTOR` 祖先；Range 仍能覆盖标题里的链接、加粗、`<br>`、emoji 和组合字。`SKIP_SELECTOR` 包括 `pre, code, kbd, samp, script, style, noscript, textarea, select, button, [hidden], [aria-hidden="true"], .copy, #comments` 及 `[data-cv-reveal="off"]`，所以普通文本分片不会把代码 token 当成独立任务，输入框、评论和显式关闭区也保持原样。

内容发现以通用语义元素和本站已存在的标签云标记为入口：

- 文本目标是 `h1,h2,h3,h4,p,li,figcaption` 以及标签云 `a.tag-card` 中的叶子块，有面积、含可分段文字才入列。没有直接文本的 `li`（例如文章列表里只有链接和日期的行）会把各非空子元素分别当任务，所以 `/posts/` 的 56 行是 56 个链接加 56 个日期，共 112 项。 `/tags/` 的 62 张标签卡各自是一个 `a.tag-card`，不是 `li`、标题或段落；把 `.tag-card` 加入 `BLOCK_SELECTOR` 后，TreeWalker 按 DOM 顺序取 `.tag-card-name` 与 `.tag-card-count` 两段文字，合成一个 `kind: "text"` 任务。每个胶囊只占一个 worker、一个框、一个 caret 与一条 Highlight；不改模板里的链接、`href`、`title`、inline `--size`、圆角、背景或点击语义。未出现这种元素时规则无作用；它不是首页的卡片表面 blocker，而是标签页的普通文本路径。
 - `pre` 是独立的高保真任务类别。`discoverTasks` 遍历 root 内可见的 `pre`（跳过 `#comments`、外层 opt-out／隐藏／交互控件，以及不应再嵌套的 `code`/`kbd`/`samp` 等祖先）；`codePieces` 取其中全部非空文本节点，包括语法高亮 token、缩进、换行与空白。每个 `pre` 只有一个 `kind: "code"` 任务、一个框、一个 caret 与一条 Highlight 名；它按字素沿同一内部流逐字推进到末尾，不按 token 拆给多个 worker，也不改写代码 DOM 或字符。复制按钮、脚本样式、表单控件与显式关闭节点被排除。
 - 文本目标中，符合叶子块、可见且含可分文字条件的 `h1,h2,h3,h4` 一律获得 display heading 角色并走下面的高保真路径，不再按 computed fontSize 或 display 类型筛选；`p`、`li`、`figcaption` 等文本任务仍走普通逐字路径。实测文章里的 H1×4、H2×6、H3×3、H4×2 均走完全部标题阶段。
- 独立 `img` 也可是任务；已有文本任务自身或后代包含的图片不重复记账，因此 `p` 内的文章配图不会从段落中单独拆出。图片由可选 WAAPI 淡入加向外增长的蓝框呈现，没有 Highlight 与 caret。任务只归属最近的 unit；容器外或没有可见 unit 的内容不会被隐藏。
- `collectSurfaces` 从 `div, article, aside, ul, ol, li, dl, blockquote` 中选 computed radius ≥ 8px、宽 ≥ 140、高 ≥ 56、有非透明背景／背景图／阴影、且包含候选文字任务的语义容器；不含 unit 或 opt-out。每个文本任务取最近包含它的表面作为 blocker。没有硬编码首页的 `.features` 类名，其他符合语义与视觉条件的表面也会参与。

遮蔽是暂时且可逆的。正常路径每项都在 `finally settleTask()` 中清掉 `cv-rv-pending`、释放槽、移除临时节点并还原任务 style；unit 的 `cv-rv-wait` 在该 unit 第一个任务真正开始绘制时解除，`remaining` 归零才清 `cv-rv-unit`。若在任务开始前把它滚出视口，worker 退回 `pending` 并重新观察，文本继续保持隐藏等待下次可见；已经开始的任务按文档坐标继续到结算。`data-cv-reveal="off"` 放在 section／fallback 直属容器上会排除整块；放在任务内部则由 `SKIP_SELECTOR` 跳过。

**降级是内容优先，不做“无 Highlight 仍继续量框”的次级动画。** reduced-motion 命中、缺少 `CSS.highlights`／`Highlight` 或缺少 `IntersectionObserver` 时，脚本在注入任何节点前直接返回；普通 HTML 原样可读。运行中切到 reduce 或出现异常则走 `stop()`：settle 所有候选、释放槽位、移除 actor／layer／style／内容类／监听，并恢复所有暂改的内联样式，页面回到初始布局。

### 2.3 四类高保真动作

这些动作都是**暂时改写真 DOM 的可视状态 + 文档坐标 overlay**，不是截图、不是 canvas 文字，也不会改变最终排版或 DOM 文本。任务和 actor 都受 token 取消，任何中途 `stop()` 都恢复原样式并删掉 helper。

**导航：独立 chrome actor。** beginObservation 与正文并发启动 beginChrome。它只读站点现有 header（`header.site-header` 否则 `header`，`.header-inner`）中的可见品牌、桌面菜单文字及带非透明背景的 active 项；移动端隐藏的导航文字不参与。原标签先用 visibility 暂隐，同时暂隐 active pill 的背景；专用 cross actor 先绘 header 底分隔线与圆角 active pill 的 ghost。之后每个可见 label 由一个专用 I-beam actor 在真实位置逐前缀键入（临时 `.cv-rv-chrome-text` 节点按 computed style 摆放，Range 测 caret），完成一项即恢复对应原元素的完整显示；全部完成后移除 chrome helper、actor 和原元素的临时内联样式。QA 抽样到 8 个桌面标签、34 个不同前缀。选择器缺失、显示隐藏或没有菜单时只跳过相应的可选动作，不影响正文。

**标题（H1–H4）：画框→输入→连续放大→拖动归位。** `paintHeading` 先保存标题的原 `font-size / line-height / min-height / transform` 等内联状态，把尚未揭示的字用 Highlight 遮住，设 `draftSize = Math.min(HEADING_START, final × HEADING_DRAFT_RATIO)`，其中 `HEADING_START = 18`、`HEADING_DRAFT_RATIO = .72`；draft 行高为 `draftSize × 1.25`，min-height 保留占位，最后还原原内联状态。实测 H1/H2 从 18px、H3 从 13.248px、H4 从 11.52px 起笔（对应终字号 40、25.6、18.4、16px）。随后 cross 沿 draft 的实时字形边界拖出蓝框（约 0.28s）；框与 caret 随逐字前缀和重排后的实测位置更新。字全部出现后 caret 消失、mask 满，measure 按真实字形边界把字号连续 tween 到 `final × 1.055` 再回 final（约 0.62s + 0.28s；最终实测每个标题经过 127–160 个不同字号，并非固定离散档位），再以 arrow 拖动右下 handle、用 transform 偏移 (32px, 9px) 后缓慢精确回零，框淡出并恢复原 style。临时字号是标题自己的可逆样式；它把后续段落向下推时，引擎不重播那些段落的打字，只把尚未结算任务的蓝框和 caret 同步到新文档流位置（见 2.4）。

**卡片表面：先画框，再解锁子文本。** startSurfaces 给有文字任务的候选表面加 `cv-rv-surface-pending`（只把背景材质暂清空，不动文字颜色）。IntersectionObserver 看到任务的 blocker 未完成时把任务置为 `held`，只启动一次 surface：cross 光标拖一个 `.cv-rv-card` ghost 从零到真实 docRect，圆角与尺寸跟随，再由 ghost 材质过渡到原元素的 computed backgroundColor／borderRadius／boxShadow，同时移除 pending 类并恢复原生表面；随后约 0.22s 淡出 ghost，guard 后从 DOM 移除，**之后**才置 `surface.done = true` 并调用 `releaseSurface` 把 held 子任务送入正文队列、补 worker。这是严格顺序：H3/H4 改为 heading 后启动更早，旧回归暴露出 ghost 淡出前过早 release 的竞态；最终版把释放后置，并提供取消路径清理，使子文字开字晚于 ghost 消失与原生材质恢复。QA 里的首页 `.features` 是通用条件自然选中的代言者（实测 x=598 y=737 w=523 h=288，radius=22px，原生背景 `rgb(242,240,236)`）；没有特判这个类，也没有改首页模板。

**红色范围线：只描当前活动 unit。** guideState = {active, want, busy}。refreshGuides 按 DOM 顺序扫描 candidates，取首个未 settled 且在视口内的 task.unit 作为 want；pumpGuides 保证同一时刻只有一个建线循环。want 与 active.unit 不相同时先把旧线在约 0.24s 内淡到 0 并销毁，再为 want 画三条 `#F24822` 细线：以 unit 的 docRect 做左、右两条竖线（从 top 向下）与一条 top 横线（从 right 向左）；宽度 1px，三个独立光标与节点位于相同文档坐标平面。围绕矩形而非无限延伸的十字线。任务逐个结算时 refreshGuides 重新选 want，因此当前可见任务全完成就淡出；**视口外的 pending 不再阻止线退场**。之后滚入新的可见 unit 时重画对应矩形。没有额外的发光或脉冲效果。这一状态机修掉了早期版本“about 区域三条线长期 opacity 1”的缺陷。

### 2.4 光标、坐标与并发池

所有临时视觉节点都在 `.cv-rv-layer` 内：`position: fixed; inset: 0; z-index: 80; overflow: clip; pointer-events: none; user-select: none; aria-hidden="true"`。其子 `.cv-rv-plane` 是原点在文档左上角的坐标平面，`syncPlane()` 把它设为 `translate3d(-scrollX,-scrollY,0)`；光标、蓝框、尺寸标签、caret、guide 和卡面 ghost 全存文档坐标。scroll 监听是 passive 且直接同步平面，`edgeStart()`、`exitActor()`、`placeCaret()`、`makeDocBox()`、`paintTask()` 都显式换算滚动偏移，所以即使站点的 `scroll-behavior: smooth` 让视口连续滑行，框也会贴着原文字移动。
**覆盖层必须跟文档流，而不是只跟滚动。** 普通文字任务的坐标不能在建任务时冻结。每帧 `frame()` 在推进 tween 和 actor 后调用 `syncTaskLayouts()`，遍历尚未结算的任务：heading 的蓝框取自其 live glyph range，普通任务取元素当前矩形；随后用当前已显示字素的 `rectOfUnit()` 重放 caret。标题改字号引起后续文本下移时，未结算的框和光标在同一帧移到新位置；滚动偏移由文档坐标平面另行抵消。任务最终仍恢复原标题 inline style，因此不会留下布局改动。

这是重写修正的核心：只把 fixed overlay 直接放在视口坐标会在平滑滚动时迅速错位；而首个 intersection 到达时只按当时 queue.length 建 1 个 actor、之后不再补员，则会把 20 并发退化为一个 worker 串行。现在的实现同时做了文档坐标对齐，以及每次相交／入队都按剩余空位补齐。

每个 actor 有独立 owner、颜色、名字、工具形状、位置、旋转目标和按压状态。六类光标工具来自内联 SVG：`arrow`、`ibeam`、`measure`、`cross`、`ew`、`ns`，颜色来自 11 色数组，名字来自固定短名；落压时显示名字并稍微缩小。所有入场、按压、逐字推进、框增长、标题变形和退场由自有的 rAF 时钟、timer、tween 和 token 驱动，`cancelToken()` 会结清所有等待 Promise 并由 `guard()` 退出异步流程。这里没有任何 `pointermove`／鼠标跟随、头像 splash、HUD 或音效。

`ensureSwarm()` 在每次 IntersectionObserver 回调新增 queued 任务时执行；池为空或 workers 归零则新建 `{actors,workers,token}`，随后以 `min(POOL_SIZE - workers, queue.length)` 补员。worker 与 actor 一一对应，每个 worker 顺序处理任务，但最多 20 个 worker 并行，所以文本框、caret、打字和 Highlight 可同时在 20 项上推进；worker token 和 actor 独立退场 token 分离，`stop()` 则以 `removeActor()` 即时清场。同一任务只可能被一个 worker shift 取走；`settleTask` 幂等，`stop()` 对其余候选再结算不会重复扣 `remaining`。

**计数口径要注意**：`.cv-rv-hand` 不只来自正文 worker；导航的 chrome actors、画卡片的 helper、三个 guide 光标以及已释放 worker 仍在退场中的 actor 都是 hand 节点。worker 还给 workers 计数之后才 await 退场动画，所以画面上的手形总数会在短时间内超过 20（高保真场景实测峰值 32），这并不代表正文并发超限。20 的上限断言应针对每个正文任务持有的框和 Highlight 槽（实测 `peak.boxes = 20`、`peak.hl = 20`），而不是对全局手形数量。

### 2.5 为什么它是非侵入式的

- 唯一接入点是 `layouts/_partials/head.html` 的资源管道与同步 script；没有给 Markdown 正文、首页模板、文章模板、标题或头像添加 Reveal 标记。header 的 chrome 动作只读现有 `site-header/header-inner/brand/nav-menu` 等可选钩子，缺了就退化为普通正文 Reveal；不把这些类名加到文章或作为任务发现条件。
- 发现顺序是 `main .content` 内可见且不嵌套在其它 section 中的最外层 section → 无 section 时取 `main .content`／`main` 的可见直属子元素。opt-out 只是可选属性，不需要任何业务类名。首页的 hero、contact、about、latest 和文章、列表走同一套池，没有专用节奏或 DOM 假设。表面、display heading、guides 也全按语义、计算样式、可见性与文档几何决定。
- 新增类与 CSS 全在 `cv-rv-*` 命名空间，由脚本注入；图稿只以 SVG 字符串存在。未读文本靠 Range／Highlight 遮蔽，不改字符、不让文字从 DOM 消失；SVG、box、caret 与 guide 都是额外 overlay 节点，不改变正文网格。
- 为高保真阶段做的改写都是临时的且由 `saveTaskStyle/restoreTaskStyle`、chrome/surface 保存的记录恢复：包括 visibility、backgroundColor、fontSize、lineHeight、minHeight、transform 等。`stop()` 也会恢复尚未完成的任务，而非只移除 overlay 后留下缩小标题或被隐藏的原导航。正常最终态应无任何 cv-rv-内容内联 style。
- 若以后改版删去 `main .content`，会回退到 `main`；若既没有 section 也没有可用直属子元素或任务，初始化收尾为静态页面，不留下隐藏态。没有任务会被永久留在隐藏或透明状态：正常完成的 settle 与异常的 stop 都移除 pending，并释放所有自己创建的 Range。

### 2.6 为 Hugo 做的裁剪与体积

在 `layouts/_partials/head.html` 中通过 Hugo 自带资源管道输出：

```go-html-template
{{ $reveal := resources.Get "js/cvooc-reveal.js" | js.Build (dict "targetPath" "js/cvooc-reveal.min.js" "target" "es2022" "minify" true) | fingerprint }}
<script src="{{ $reveal.RelPermalink }}" integrity="{{ $reveal.Data.Integrity }}"></script>
```

- **一个源 JS 文件、一个发布的 minified JS 文件**。CSS 字符串、SVG 路径与样式都在源文件里；运行时没有 npm 包、CDN、字体或 Reveal 自己的网络请求。Hugo 的 `js.Build` 用内置 esbuild 打包压缩，不会把开发依赖发给访问者。
- 同步载入是有意的：在 head 阶段就注入防闪现规则，避免大块正文闪现后才隐藏。构建后文件名带内容指纹，标签带 SRI。
 - 本地最终生产构建实测（2026-12-16，Hugo 0.150.1+extended）：源文件 56,454 B；生成的 `cvooc-reveal.min.b98a53640a24a4377f2dffde6a9f2725159ebfcf5257c7bde136c795bdf8c8dd.js` 为 32,291 B（gzip level 9 为 11,173 B）。CI 的 Hugo 版本或压缩器版本不同可改变字节数与哈希，应重新以构建产物为准。作为对照，参考库的 min 文件约 41,319 B，swarm-site 的演示 bundle 约 184,683 B。
 - 裁掉参考库的 HUD、自定义事件总线、配置 API、复制粘贴、反向拆建等整站功能，也裁掉头像 splash、鼠标群、音效和配置面板。顶部命名的节奏常量是 `POOL_SIZE = 20`、`SLOT_COUNT = POOL_SIZE = 20`、`FONT_WAIT = 1000`、`HEADING_START = 18`、`HEADING_DRAFT_RATIO = .72`；具体 tween 时长写在相关函数内，guide 的 `#F24822` 写在它的 CSS 中。
- 现代浏览器基线：Hugo `target: es2022`，原生 `Intl.Segmenter`、可选 WAAPI、CSS Highlight、IntersectionObserver。没有 Babel、polyfill 或框架；无 `Intl.Segmenter` 时仍能按 `Array.from` 逐码点揭示，无 Highlight 时直接呈现原文。

## 3. 与参考行为的对照

| 能力 | winc.si 原站 | cursor-swarm.js 默认 | 本实现 |
| --- | --- | --- | --- |
| 初始隐藏、字体等待 | 有 | 有（通用建页） | 有；等 `fonts.ready` 或 1000ms，能力缺失或 reduce 不隐藏 |
| rAF 自定义时间线 | 有 | 有 | 有；自建 timer/tween/actor token，可取消 |
| 文本逐字揭示 | 有（内部 `rv-untyped`） | 有 | 有（自建 20 个 `cv-rv-tN`，字素级 Range） |
| 文章代码块 | 本轮未另行观测 | 非专用路径 | 每个 `pre` 一个任务：一个框／光标／Highlight，整块含换行与缩进逐字揭示 |
| 标签云 | 未另行观测 | 通用自动分派 | `/tags/` 每张 `a.tag-card` 为一个普通文本目标；名称与计数共用一个框／光标／Highlight 逐字揭示，原链接与样式保留 |
| 多色光标／工具／名字 | 有 | 有 | 有；六类工具、11 色与固定短名，受池与 helper 管理 |
| 导航 | 真实 header 上逐字输入 | 通用任务自动分派 | 独立 chrome actor：画线／active pill ghost→逐前缀输入→恢复原标签 |
| 标题 | 逐字与 transform 缩放组合 | 通用 draw/grow/move 状态 | H1–H4：蓝框→自适应草稿字号打字→连续放大≤5.5%→拖动归位→还原 style；框／caret 跟随文档重排 |
| 卡片／有文字的表面 | 表面与子文本分阶段 | 有 frames/guides | cross 拖 ghost→过渡并恢复原背景→ghost 淡出移除后解锁子文本；按通用条件选表面 |
| 参考线 | 有，随 section／heading 淡出 | 有红色 guide 与 selection 逻辑 | 只描当前可见未完成 unit 的左右竖线与顶横线 `#F24822`，淡出切组 |
| 鼠标跟随 swarm | 有，约 6s 会话并离场 | 有 idle 视觉；默认留在屏幕 | 不包含；不监听指针，移动鼠标不生成 actor |
| 滚动懒揭示 | 有，向下随滚动进入 | 有；可向上 deconstruct | 有；任意方向进入视口即入队，未开始的离屏项退回 pending，不反向拆建 |
| 完成后光标离开 | 是 | 默认否，需 `exitAfterBuild`；`home` 回起点 | 是；queue 空后 worker 送 actor 出视口再删除，helpers 各自清理；正常完成不需要 stop |
| 依赖／形态 | 原站 bundle，无明确许可 | MIT，通用单文件库 | 原创，单文件，零运行时依赖 |

这张表中“原站”列来自公开页面观测，不意味着拿过它的源代码或取得其许可；`cursor-swarm.js` 的来源是 MIT 源码，`swarm-site` 仅是无许可证的观察对象。本实现是保留主要行为与视觉语言的 clean-room 复现，不是逐帧/逐像素克隆。

## 4. 浏览器验收

最终源码通过 `./hugo.exe --minify --environment=production --destination <临时目录>` 实际构建（本地 v0.150.1+extended，191 pages、114 static files、0 errors）。用临时 HTTP 服务加载生产构建产物中带内容指纹的最终 JS，在无头 Chromium（Playwright，隔离上下文）运行；非本站请求返回 204，不参与验证。新增标签云规则后的最终构建上，八个原场景与七个标签页场景全部通过，`pageerror` 与脚本 console warning/error 均为空。4.1–4.2 的详细时间线来自紧邻的上一版构建（标签规则不参与首页与文章路径，引擎相同）；最终构建复跑八个原场景仍全部通过，其中首页高保真样本为 971 帧、约 7638ms。动画带随机性，不将这些时刻或帧数当作固定断言值。另有首页滚动复验与标题／代码块定向逐帧探针通过。

### 4.1 首页高保真逐帧断言（1280×900）

验证脚本 `installHfTrace` 在页面加载前挂 MutationObserver 与 rAF，直接读 DOM 类型、位置、计算样式和范围，不靠截图猜阶段；对首屏最终轮 7757ms、970 帧的时间线逐项断言，最终稳定态再查全量清理。一次实测的阶段时间线（相对加载的毫秒）：

| 动作 | 观察到的阶段与依据 |
| --- | --- |
| 导航 | 387ms 原标签暂隐；711ms 已有 header 分隔线与 chrome helper，720ms 起 chrome 文字出现前缀；1386ms 出现 active pill ghost；1847ms 原标签恢复。抽样到 34 个不同前缀，分隔线最大宽 736px。终态 hiddenNav、chrome 文本、pill、规则节点全 0。 |
| 首屏标题（h2.hero） | 425ms 起始 draft（18px）；1147ms 蓝框就绪，1167ms 正在逐字，2136ms 全部字已开；2674→5003ms 连续放大并回到终值，实测峰值 64.14px（58 个不同字号，原字号 60.8px）；3991ms 起拖动，4280ms 实测 transform 位移 (32,9)，5003ms 恢复原 style。随后没有 residual transform。H1–H4 全级与重排跟随的独立证据见 4.2。 |
| 卡片表面 | 425ms 出现 ghost；1573ms 到完整矩形；2030ms 材质成为原生背景，2066ms surface 标志恢复；2284ms ghost 已消失，2365ms 起其子文字才逐字（严格晚于 ghost 清除和原生材质恢复）。终态 `.features` 原背景 `rgb(242,240,236)`、radius 22px 原样，无 surface-pending。 |
| 红线 | 425ms 开始画 hero；1536ms 三条达到完整 hero 矩形（docRect x=160 y≈111.64 w=960 h≈211.19，r=1120）；首帧从零／单边增长，达到后一度 opacity≈1；5246ms hero 淡出结束。5256ms 起下一组 about（x=568.5 y≈322.83 w=551.5 h≈784.47，r=1120，b≈1107.3），6118ms 达完整，7141ms 淡出结束。切换时旧线已移除再画新线，终态 guide 节点、opacity 与 actor 全 0。 |
| 光标与清理 | 实际出现工具交集 arrow/cross/ns/ibeam/measure（`ew` 是可能使用的水平缩放形状，这次首页没有需要它的阶段）；`peak.boxes = 20`、`peak.hl = 19`、`peak.carets = 19`，正文并发不超 20。全局 hand 峰值 32 的构成见 2.4。首屏稳定后（t≈7759ms）started=29、可见 pending=0、wait=1、units=2；下方仍有 24 个视口外 lazy pending 保持有意隐藏的元数据，视口内可见文字 29/29 全显、hiddenVisible=0、overflow=0；hand、box、caret、layer、guide、Highlight 均 0，只留无视觉副作用的 `#cv-rv-style` 与 `html.cv-rv-live.cv-rv-ready`。 |

### 4.2 标题流式重排、H1–H4 与代码块定向验证

另用独立定向探针在同一个生产构建的 `/posts/技巧/windowsterminal配置/` 上按 `y += 480` 逐段滚完整页，从加载前起用 rAF 记录主区 H1–H4 的实时字号、inline style、蓝框与 caret 位置，以及每个 `pre` 活动时的框／光标 ID、Highlight 名称与已显示字符数；最终 raw 共 9221 帧、覆盖约 52s。该文章发现 49 个任务，其中 15 个标题（H1×4、H2×6、H3×3、H4×2）和 9 个 `pre`，其余为 P／LI 等。探针只用于验收，不在产品内，也不把时刻当作固定行为。

| 级别（数量） | 终字号 px | 草稿字号 px | 实测峰值 px |
| --- | ---: | ---: | ---: |
| H1（4） | 40 | 18 | 42.2 |
| H2（6） | 25.6 | 18 | 27.008 |
| H3（3） | 18.4 | 13.248 | 19.412 |
| H4（2） | 16 | 11.52 | 16.88 |

15 个标题全部走完草稿→逐字→连续增长与回落→拖动归位→恢复原 style。每个标题都跨越大量不同计算字号（从最终 raw 复算为 127–160 个），同一蓝框 ID 从形成到结算保持，框位置与实时字形边界的全程误差小于约 0.1px，每项都实际到达 `translate3d(32px, 9px)` 再精确归零。结束后 15 项的临时 style 全为 null，字号、行高、文字和布局恢复；全页完成后无 Highlight、临时框、光标、guide、actor 或内容类残留。

专门检查临时字体推挤的独立 rAF 探针也在该文章采 920 帧、约 5422ms，逐帧对照蓝框左上角与当前标题字形范围、caret 与前一已显示字素的实时右缘／顶／高。最大位置误差 0.02px，badFrames=0，未发现错位；有 5 个 caret 帧处于输入完成后的 0.16s 淡出，仍精确落在本任务最后字形上，属于正常收尾，looseBad=0。后续段落与标题被临时放大向下推时，尚未结算的覆盖层随新文档流位置更新，不重播已完成的打字。

9 个 `pre` 代码块按出现顺序为 1394、60、206、159、250、380、45、279、1789 个字符。每块在活动期间始终只有同一个 caret actor，并出现在其全部 active 帧（各块 484、478、465、475、495、416、414、463、502 帧）；全程同一蓝框 ID、唯一 Highlight 名，每帧该块名下恰好 1 条 Highlight；已显示字符数从 1 单调增长到该块 total，结束后全文可读、`textSame=true`、style 为 null、pending/unit 类清除。缩进、空白与换行也计入同一输入流，未被拆成逐 token 的多个 worker。索引 6 的批处理块含很长的行，caret 中心可横向超出 pre 外框最多 390.3px，但同一 actor 在全部 416 个 active 帧均在；其它 8 块的光标位于外框内，这是长行的正常横向溢出而非光标缺失。

### 4.3 回归矩阵

| 场景 | 最终轮观察到的结果 |
| --- | --- |
| 首页 lazy 与滚动清场 | 独立最终构建探针从 1280×900 的 y=0 分三段到 max=1033 再回顶。53 项中初始启动 29、pending 24、wait 1、units 2、视口内 pending 0；峰值 boxes 20、hl 19。到底后 pending／wait／units 全为 0；约 22.3s 回到顶部稳定后 pending、wait、actor、box、caret、guide、临时节点、Highlight、角色文字全 0，hiddenNav=0，仅留 live/ready/style。 |
| `/posts/` 列表与滚回重访 | 56 个链接 + 56 个时间共 112 项；初始启动 30，余 82 为视口外 pending，峰值 boxes/carets/hl 为 20/20/20（全局 hand 峰值 31，构成见 2.4）。平滑滚到底启动到 82、pending 30；瞬时向上 y=1877→96、1527→108、1177→112，待办归零。最终 112 全完成、可读、无重复隐藏已读内容，pending／wait／unit／actor／框／caret／highlight／guide 全 0，只留 html 状态与样式。 |
| 宽度中断与移动指针 | 1280×900 活跃时（t≈446ms：hands32、boxes3、guides3、started3、pending50、视口内 pending26、wait1、units4、hl3，live/style true，hiddenVisible19、可见文字10/29）把宽度改为 900×900，等 160ms 防抖后清场：live/ready/style false，hands/boxes/carets/layers/guides/hl/pending/wait/units 与 cvNodes 全 0，hiddenVisible=0，可见文字 20/20 且无溢出。之后发鼠标移动仍不重启，数量保持 0。 |
| reduced-motion 初始 | 从加载起 reduce：style、任何 cv-rv 节点和 class 都不存在，started=0、live=false、hiddenVisible=0、可见文字 29/29。 |
| reduced-motion 动态 | 运行到 active 状态（t≈444ms：hands32、boxes3、guides3、pending50、wait1、units4、hl3、live/style true，hiddenVisible19、可见文字10/29）后动态切换：立即 stop，hands/boxes/carets/layers/guides/hl/pending/wait/units/cvNodes 全 0，hiddenVisible=0、可见文字 29/29，style/live/ready 移除。 |
| 不支持 CSS Highlight | init 前使 `window.Highlight` 和 `CSS.highlights` 缺失：不注入样式、不藏文字、不起动画，started=0、overlay/style/cvNodes=0、hiddenVisible=0、29/29 目标文字正常可读。 |
| 移动端 375×812 触屏 | 53 项，初始启动 16、pending 37、wait2、units3，峰值 boxes/hl 20/20、全局 hand 峰值 24，hiddenVisible=0；平滑滚到底启动到 47、pending6；瞬时滚回 y1573→50、y1133→53，最终 pending／wait／units／临时节点全清，可见文字全显、无横向溢出。 |
| 文章页（标题、段落、代码、图片） | `/posts/技巧/使用php为docsify添加阅读密码支持/` 共 25 项：H1×2、H2×6、P×13、PRE×4。初始启动 7、pending18、峰值 boxes/carets/hl 均 7；约 495px 步进到 y=3286，启动数 7→11→18→21→21→21→25→25，最终全完成并清场，pending／wait／unit/hl／guide／临时节点皆 0。固定 DOM 的 pre4／code4／img2／heading8 保留，跳过区标记元素始终 0，代码文本长度 2475 和布局前后一致；最终只留 html 状态类与样式。 |

判定可读性时直接取 `getComputedStyle(...).visibility`、文字节点与真实几何，而不是只看类名；视口外尚未轮到的 hidden 是懒揭示预期，所以分两套断言：演出中只要求“当前可见的文字没有一项被隐藏”，完成并滚动遍历全页后再要求 pending／wait／unit／actor／框／caret／highlight／guide 全归零，并单独核对标题字号、transform、导航 style、表面材质这些临时改写都已还原。最终截图也逐张核对移动端、文章、中断与 reduced-motion 页面，没有光标、蓝框或空白标题残留。

### 4.4 标签云与单标签页兼容（最终构建）

最终构建的 `/tags/` 包含 62 张 `a.tag-card`，标签名加数字共 347 个字素。独立逐帧探针每帧按真实几何把蓝框与 caret 归到卡片，并读取 CSS Highlight 覆盖的卡内字符；它不按类名猜阶段。下表均为这一最终构建的实测，各场景的 `pageerror` 与脚本 console warning/error 为空。

| 场景 | 最终轮观察到的结果 |
| --- | --- |
| `/tags/` 桌面 1280×900 | 62/62 张卡全部播放；每卡同一框 ID、同一 caret actor、唯一 Highlight 名贯穿，显示数从 1 单调增加到该卡 total，必先名称后计数。各卡 active 159–240 帧，首卡约 629ms、末卡约 6584ms 开始；全局抽样 1266 帧、约 7527ms。峰值 boxes／carets／Highlight 各 20、pending 62。最终名字与计数全显、临时节点与内容类全 0，保留 live/ready 与无视觉副作用样式。 |
| `/tags/` 移动 375×812 触屏 | 62/62 张卡、347 字素，按 y=0→440→636 滚动遍历；各卡 active 161–257 帧，约 395–8777ms 开始，全局 1701 帧、约 9811ms；峰值 boxes／carets／Highlight 各 20、pending 62。终态全部可读、无横向溢出，pending／wait／unit／actor／框／caret／Highlight 全 0，只留 live/ready 与样式。 |
| 初始 reduced-motion | 不注入样式、不增加任何 `cv-rv` 节点或类、无 Highlight、started=0；62 张卡全部立即可见。 |
| 运行动态切 reduced-motion | 切前处于活跃揭示（7 个 Highlight、7 个框、pending 55）；切换后立即清场，62 张卡可见、临时节点与类全 0；继续滚动不再启动。 |
| 无 CSS Highlight | 页面加载前移除 `Highlight` 与 `CSS.highlights`：零注入、62 张卡全可读、无溢出。 |
| 宽度收缩 1280→900 | 活跃揭示中收缩视口，防抖结束后停止并清场；62 张卡全部可读，链接 anchor 的 `href`、`title`、`--size` 与原样式保留。之后继续滚动或移动鼠标均不重启。 |
| 单标签页 `/tags/ai/` | 仍由原有 `term.html` 列表驱动，实测 started=2 且 live/ready/style 为真，原列表链接和文字正常，无错误；标签云规则没有改变该页结构。 |

桌面终态复算：62 张卡仍是原先同一批节点，类名、name/count 文本、`href`、`title`、`--size`、原背景与圆角全部保持，卡片几何与加载初值各方向差小于 0.02px；全部 computed `visibility: visible`。全部 62 张卡均满足单框／单光标／单 Highlight，无重复激活，名称与计数之间没有倒序、提前出现或淡出时数量错配。7 个场景捕获的脚本错误数组均为空。这里验证的是 DOM、样式与动画行为，没有逐个用真实指针打开 62 个链接。

### 4.5 尚未验证或不应过度声明的部分

- 只实测了 Chromium（1280×900、900×900、375×812 触屏上下文）；没有把 Firefox、Safari、旧浏览器或真实手机 GPU 说成已验证，兼容性结论来自标准 API 与降级检查。
- 未做低端设备帧率／内存基准；体积是可复算的字节数，并发、可读性与清理有断言，但流畅度不是跨设备保证。
- 没有测试阅读器、强制颜色模式、隐私设置拦截全部脚本，或后台标签页暂停后恢复的时序；visibilitychange 的恢复仅有代码路径，不在本轮自动断言内。单独改视口高度不触发清理（只比较宽度），加载后从 reduce 切回非 reduce 也不会自动启动，均属明确的实现边界。
- H1–H4 全级和逐 pre 的单光标统计来自同一篇内容丰富的文章（4 个 H1、6 个 H2、3 个 H3、2 个 H4、9 个 pre）；其他文章的泛化另有含 4 个 pre 的回归场景，不声称逐页人工验证全站所有代码块。原站与 swarm-site 都有未公开实现，本实现不声称逐帧等价；四类动作是行为级真 DOM 改编，阶段时长与几何参数不与演示包的内部数据一一相同。头像 splash、鼠标跟随群、音效等未复刻；光标群、框体数量与时长也不保证与原站或演示相同。

## 5. 交付文件与后续维护

| 文件 | 作用 |
| --- | --- |
| `assets/js/cvooc-reveal.js` | 唯一源脚本：注入 CSS、发现单位／任务／表面、IntersectionObserver 入队、20-worker rAF 引擎、坐标平面、Highlight 揭示、chrome／display heading／surface／guide 高保真编排、清理与降级 |
| `layouts/_partials/head.html` | 用 Hugo `js.Build` 压缩、加指纹与 SRI 并同步加载；不承载 Reveal 业务逻辑 |
| `docs/cvooc-reveal-research.md` | 本调研、最终架构、对照与验收记录 |

日后要调节奏，优先改脚本顶部仍有名字的 `POOL_SIZE`（同时决定 Highlight 槽位数）、`FONT_WAIT`、`HEADING_START` 和 `HEADING_DRAFT_RATIO`；高保真 helper 的时长写在 beginChrome／paintHeading／drawSurface／guide 函数里。改标题流程要同时回归 `syncTaskLayouts()` 的每帧框／caret 重放，改代码块发现要回归 `codePieces()` 的单流与空白换行；改 `BLOCK_SELECTOR` 或标签云模板要回归每张 `.tag-card` 的单任务、名称→计数顺序、原节点／链接属性与几何保留。改后应重新生产构建（更新指纹与 SRI）并重跑高保真顺序、终态清理、并发上限、重排、单光标与标签页探针及旧回归矩阵。要关闭某块动画，在其容器加 `data-cv-reveal="off"`；要全局停用只需去掉 head 中的接入和资源。正常构建后 Hugo 会自动生成新的 minified 指纹文件，无需手工维护 `public/` 或版本查询参数。
