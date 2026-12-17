# cvooc 博客 Reveal 动画：调研、高保真编排与验收

日期：2026-12-17　范围：<https://winc.si/zh-cn/> 的 Reveal 体验、califa/swarm-site 的高保真参考，以及 cvooc 博客中的单体实现。

## 结论摘要

原站的 Reveal 不是普通的“给区块加淡入类名”，而是把整个页面当成一张正在被协作编辑的画布：初始内容不可见，字体就绪后，测量框、参考线、彩色光标与文本逐字揭示由 rAF 时间线驱动；滚动到的新区块再次进入流程，最后光标退场，只留下正常页面。

复现采用行为级 clean-room 实现：不加载原站脚本、不引用任何第三方运行时代码，也不搬用无许可证的参考仓库产物。唯一运行时代码是 `assets/js/cvooc-reveal.js` 一个文件，CSS 与光标 SVG 都由它注入。它按通用 DOM 语义自动发现单位、任务和有文字的可视表面，不要求逐篇文章加类名、`data-*` 或包装元素。

当前版本在并行 Reveal 基线上保留四类高保真动作：**导航重绘并逐字输入**、**标题画框→输入→连续放大→拖动归位**、**卡片先画框再打字**、**活动区块的红色范围线**。导航是独立于正文 worker 的 chrome actor；标题和卡片仍是真实 DOM 任务；范围线跟随当前可见且未完成的 unit。20 并发正文池、CSS Highlight 遮蔽、真 DOM 文字、文档坐标平面与滚动懒揭示全部保留。随后一轮按反馈补上三项：标题临时放大使文档流移动时，蓝框与 caret 每帧从实时几何同步；动画覆盖 `h1–h4` 四个级别，草稿字号按终字号自适应；文章 `pre` 代码块整块作为一个任务，只用一个框、一个光标与一条 Highlight 输入全部文本（含换行与缩进）。标签云中的每张 `a.tag-card` 也接入为普通文本任务：标签名与计数共享一个框、一个光标与一条逐字流，同时保持原有链接、尺寸与换行。上一轮把异步内容纳入同一调度：`/memos/` 的脚本在 Reveal 初始化后获取并插入 38 张卡片，引擎通过内容根的 MutationObserver 把新增语义任务按原规则注册，元数据 `.memo-meta` 走普通逐字任务，整张 `article.memo` 是先画框、恢复背景再解锁文字的卡面；加载失败时注入的 `.memos-empty` 也按普通段落揭示。卡片蓝框 ghost 与绘图光标在每个 rAF 从卡片的实时矩形更新，因此标题放大重排推动卡片时不会留在旧坐标。正常完成后临时节点、内容类、inline 样式、CSS Highlights 和范围线归零，只留下无视觉副作用的样式与 html 状态类。**最新一轮为动画加入随机节奏与轨迹**：每个 actor 有独立的快慢系数和随机入场边，入队／表面解锁批次用 Fisher–Yates 洗牌，逐字、画框、卡片、导航、标题、范围线与停顿都在各自有界区间内变化，因此每次刷新的启动顺序、光标入窗时刻、路径弯曲、移动时长和打字完成时刻不同。阶段依赖与最终清理没有被随机化破坏。

这不是原站的逐像素克隆。对 winc.si 的公开页面观测中，导航主要是 I-beam 逐字打在真实 header 上，大标题以缩放与逐字组合；用户要求的“画导航、标题分阶段变框变形”更接近 swarm-site 打包演示里的画布编排。本实现只借用可观察的阶段和节奏，把它重新表达在真 DOM 上用可取消的 actor 实现。没有引入演示包的 canvas、React、场景描述、HUD、头像 splash、音效或指针跟随。
其中标题在 H1–H4 全部级别的放大拖动、字体重排时覆盖层随流移动、`pre` 代码块整块逐字输入，以及 `/tags/` 标签云的逐字兼容，是按用户后续反馈对博客做的增量；不对原站或参考包的对应实现作额外声明。

Memos 兼容是对站点异步数据流的工程适配，随机节奏与轨迹则是响应“每次刷新都像机械同步”的反馈而做的本地编排调整；两者都不是来自原站的新观察或第三方代码，仍只使用本站模板、样式和原生浏览器 API。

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
  │    ├─ discoverTasks(root)：普通文本／代码块／独立图片任务，以及符合条件的 display heading 任务
  │    ├─ 收集静态可见表面 → 子任务记录最近 surface blocker；startSurfaces 只保留有 blocker 的表面
  │    ├─ 加 cv-rv-unit + cv-rv-wait，任务加 cv-rv-pending；surface 加 cv-rv-surface-pending
  │    ├─ html 加 cv-rv-ready；监听 resize、scroll、visibilitychange、reduced-motion change
  │    ├─ 有候选任务时，MutationObserver 观察 contentRoot 的 childList+subtree，等待新增 Element
  │    └─ Promise.race(document.fonts.ready, FONT_WAIT=1000ms) → beginObservation()
  │         ├─ beginChrome()：可选 header 独立绘制／逐字演出，不阻塞正文
  │         ├─ refreshGuides()：为当前可见且未完成的 unit 排范围线
  │         └─ IntersectionObserver 观察 pending 任务
  │
  ├─ MutationObserver 收到新增元素（如 /memos/ 获知数据后 replaceChildren）
  │    ├─ ingestContent(node)：discoverTasks(node) 支持 root 自身匹配；已有候选由 WeakMap 去重
  │    ├─ registerTask：任务加 cv-rv-pending、加入 unit 的 remaining、按语义注册 heading/text 角色
  │    ├─ findOrCreateSurface：向上找首个含文字且满足视觉条件的表面（如 article.memo）
  │    │    ├─ 有表面：任务成为 held blocker，表面加 cv-rv-surface-pending；io.observe 等待入场
  │    │    └─ 无表面（如失败文案 p.memos-empty）：直接按普通文本任务观察、入场、逐字
  │    └─ refreshGuides()；之后新增任务沿用同一 IO、queue、20-worker 池与结算清理
  │
  ├─ IntersectionObserver（rootMargin:0，threshold:0）
  │    ├─ blocker 未 done → held，ensureSurface(surface) 启动画框；表面完成才releaseSurface()入正文 queue
  │    ├─ 无 blocker → queued，unobserve；本批结束 shuffleQueue() 后 ensureSwarm() 补员至 POOL_SIZE=20
  │    ├─ releaseSurface() 解锁子任务同样 shuffleQueue() 再补员
  │    └─ refreshGuides()：当前活动 unit 改变时淡出旧线、重画新线
  │
  ├─ runWorker：while queue.length 取下一项（待办按洗牌后的顺序，不再固定文档序）
  │    ├─ !onScreen(el)：退回 pending 并重新 observe，不启动动画
  │    ├─ heading（先在 paintTask 随机停顿）→ paintHeading：蓝框→小字号逐字→放大→drag/回位→还原原 style
  │    ├─ 普通文本 → paintTask：随机停顿→以独立 tempo 从随机边入场→按压→遮蔽→框、caret 与逐字揭示并发
  │    └─ 图片：可选 WAAPI 淡入→解除隐藏→框增长与计时并发
  │    ├─ finally settleTask：释放槽位与任务节点、还原临时 style/表面，remaining--，刷新 surface/guide
  │    └─ 队列空 → worker 异步飞离，actor 删除
  │
  ├─ scroll：syncPlane() + refreshGuides()，overlay 平面随 -scrollX/-scrollY 平移
  ├─ 视口宽度变化（160ms 防抖，innerWidth !== lastWidth）→ stop()
  ├─ prefers-reduced-motion 切换为 reduce → stop()；仅高度变化会刷新 guides，不整场中止
  └─ stop()：断开 contentObserver，取消 tokens/tweens/actors，恢复所有暂改样式，移除节点、Highlight、样式、类名和监听
```

核心区别是**没有按 section 的 job 队列，也没有 hero 优先或每区限流**：同一时刻最多 `POOL_SIZE = 20` 个正文任务正在演出，任务是否入场由视口可见性、队列长度、blocker 是否完成和 worker 空位决定。已有池尚未满员时，新入队的任务立刻补充 actor；已满则等待 worker 的 while 循环取走。一个 worker 可连续处理多项，直到队列暂时为空才离场。**同一批可见任务不再按文档顺序起跑**：onIntersect 收齐完整 entries 批次后洗牌，releaseSurface 解锁的子任务也重新洗牌；paintTask 入场前还有独立随机停顿。这样同一批待办的处理次序、光标入窗时刻和起跑间隔都会随刷新变化，而任务内阶段顺序、20 并发上限与最终清场不变。具体参数见 2.6。

“完成”分两种。正常完成不会调用 `stop()`：任务逐项结算，最后一个 actor 飞离后空的 layer 会自动删除，但 `#cv-rv-style` 与 `html.cv-rv-live.cv-rv-ready` 保留，作为不产生视觉副作用的会话状态；此时不应期待下次滚动重新隐藏已完成内容。异常或重置路径才调用 `stop()`，它会一并移除样式、状态类与所有监听。初始化找不到 root／unit／任务，或 init、观察启动、rAF 回调抛错时，会 console.warn 后走这条恢复路径。

`document.hidden` 时取消 rAF，重新可见时按现有 timer／tween 恢复；不改变 DOM 隐藏状态。宽度变化才中止整场演出；中止后不自动重启，而是呈现完整静态内容。reduce 在运行中变为 true 同样立即 `stop()`。

内容观察器只在有初始候选任务时安装，所以 `/memos/` 的静态 H3 让会话可以接收异步内容；即使 fetch 在首屏动画全部结算、rAF 已停后才写回 38 张卡片，`ingestContent()` 也会重新登记 pending 任务并启动 surface，timer／tween 随即唤醒循环。进入 `stop()` 时先 `disconnect()` 并清空 `contentRoot`；此后才到达的异步 DOM 不会被加类、隐藏或启动。

### 2.2 文本遮蔽、发现规则与表面 blocker

文本揭示仍用 [CSS Custom Highlight API](https://developer.mozilla.org/en-US/docs/Web/API/CSS_Custom_Highlight_API) 给 Range 着色，不拆分或改写文本节点。脚本注入 20 条 `::highlight(cv-rv-tN) { color: transparent }`，`SLOT_COUNT = POOL_SIZE = 20`，更准确地说每个正文 worker 同时最多占一个槽；`settleTask()` 释放槽并删除同名 Highlight。`rangesFor(pieces,count)` 从第 count 个字素之后建到各文本节点末尾，`applyMask()` 只遮蔽尚未显示的后缀；显示完整后 `CSS.highlights.delete(task.name)`，不保留原站历史遗留的 `rv-untyped`。若暂无可占槽位，直接揭示该任务而不是永久藏字。

分字使用 `Intl.Segmenter(undefined,{granularity:"grapheme"})`，没有该 API 时退到 `Array.from()`。普通文本的 TreeWalker 遍历 `SHOW_TEXT`，跳过只含空白的节点和 `SKIP_SELECTOR` 祖先；Range 仍能覆盖标题里的链接、加粗、`<br>`、emoji 和组合字。`SKIP_SELECTOR` 包括 `pre, code, kbd, samp, script, style, noscript, textarea, select, button, [hidden], [aria-hidden="true"], .copy, #comments` 及 `[data-cv-reveal="off"]`，所以普通文本分片不会把代码 token 当成独立任务，输入框、评论和显式关闭区也保持原样。

内容发现以通用语义元素和本站已存在的标签云标记为入口：

- 文本目标是 `h1,h2,h3,h4,p,li,figcaption` 以及标签云 `a.tag-card` 中的叶子块，有面积、含可分段文字才入列。没有直接文本的 `li`（例如文章列表里只有链接和日期的行）会把各非空子元素分别当任务，所以 `/posts/` 的 56 行是 56 个链接加 56 个日期，共 112 项。 `/tags/` 的 62 张标签卡各自是一个 `a.tag-card`，不是 `li`、标题或段落；把 `.tag-card` 加入 `BLOCK_SELECTOR` 后，TreeWalker 按 DOM 顺序取 `.tag-card-name` 与 `.tag-card-count` 两段文字，合成一个 `kind: "text"` 任务。每个胶囊只占一个 worker、一个框、一个 caret 与一条 Highlight；不改模板里的链接、`href`、`title`、inline `--size`、圆角、背景或点击语义。未出现这种元素时规则无作用；它不是首页的卡片表面 blocker，而是标签页的普通文本路径。`.memo-meta` 同样加入 `BLOCK_SELECTOR`：它是卡片内一个 `display:flex` 的元数据容器，本身不形成额外 unit，时间与标签文字按一个普通任务揭示；整张 `article.memo` 仍是它的表面 blocker。
 - `pre` 是独立的高保真任务类别。`discoverTasks` 遍历 root 内可见的 `pre`（跳过 `#comments`、外层 opt-out／隐藏／交互控件，以及不应再嵌套的 `code`/`kbd`/`samp` 等祖先）；`codePieces` 取其中全部非空文本节点，包括语法高亮 token、缩进、换行与空白。每个 `pre` 只有一个 `kind: "code"` 任务、一个框、一个 caret 与一条 Highlight 名；它按字素沿同一内部流逐字推进到末尾，不按 token 拆给多个 worker，也不改写代码 DOM 或字符。复制按钮、脚本样式、表单控件与显式关闭节点被排除。
 - 文本目标中，符合叶子块、可见且含可分文字条件的 `h1,h2,h3,h4` 一律获得 display heading 角色并走下面的高保真路径，不再按 computed fontSize 或 display 类型筛选；`p`、`li`、`figcaption` 等文本任务仍走普通逐字路径。实测文章里的 H1×4、H2×6、H3×3、H4×2 均走完全部标题阶段。
- 独立 `img` 也可是任务；已有文本任务自身或后代包含的图片不重复记账，因此 `p` 内的文章配图不会从段落中单独拆出。图片由可选 WAAPI 淡入加向外增长的蓝框呈现，没有 Highlight 与 caret。任务只归属最近的 unit；容器外或没有可见 unit 的内容不会被隐藏。
- `collectSurfaces` 从 `div, article, aside, ul, ol, li, dl, blockquote` 中选 computed radius ≥ 8px、宽 ≥ 140、高 ≥ 56、有非透明背景／背景图／阴影、且包含候选文字任务的语义容器；不含 unit 或 opt-out。每个文本任务取最近包含它的表面作为 blocker。没有硬编码首页的 `.features` 类名，其他符合语义与视觉条件的表面也会参与。
- **异步 Memos 发现。** 模板的静态短代码只留下 `#memo-list` 与内联加载脚本；init 先发现静态 H3，因此页面保持活动。初始化时设置的 MutationObserver 观察内容根新增的 Element；fetch 成功时 `replaceChildren` 38 个 `article.memo`，每张卡是 `p` 与 `.memo-meta` 两个任务，失败 catch 则插入 `p.memos-empty`。`ingestContent()` 对每个已连接的新增节点调用原发现规则（`inScope` 兼容节点自身命中 selector），用候选 WeakMap 去重，登记所属 unit、pending、blocker 和 IO；`findOrCreateSurface()` 从任务祖先向上找已有或首个满足 `describeSurface()` 的 `SURFACE_SELECTOR` 元素并复用 surface。实际的 `article.memo` 由原 computed radius 16px、尺寸和白背景条件选中，没有 `.memo` 专用表面判断；无表面资格的失败文案直接走普通文本逐字。动态插入不会重播已结算任务。

遮蔽是暂时且可逆的。正常路径每项都在 `finally settleTask()` 中清掉 `cv-rv-pending`、释放槽、移除临时节点并还原任务 style；unit 的 `cv-rv-wait` 在该 unit 第一个任务真正开始绘制时解除，`remaining` 归零才清 `cv-rv-unit`。若在任务开始前把它滚出视口，worker 退回 `pending` 并重新观察，文本继续保持隐藏等待下次可见；已经开始的任务按文档坐标继续到结算。`data-cv-reveal="off"` 放在 section／fallback 直属容器上会排除整块；放在任务内部则由 `SKIP_SELECTOR` 跳过。

**降级是内容优先，不做“无 Highlight 仍继续量框”的次级动画。** reduced-motion 命中、缺少 `CSS.highlights`／`Highlight` 或缺少 `IntersectionObserver` 时，脚本在注入任何节点前直接返回；普通 HTML 原样可读。运行中切到 reduce 或出现异常则走 `stop()`：settle 所有候选、释放槽位、移除 actor／layer／style／内容类／监听，并恢复所有暂改的内联样式，页面回到初始布局。

### 2.3 四类高保真动作

这些动作都是**暂时改写真 DOM 的可视状态 + 文档坐标 overlay**，不是截图、不是 canvas 文字，也不会改变最终排版或 DOM 文本。任务和 actor 都受 token 取消，任何中途 `stop()` 都恢复原样式并删掉 helper。

**导航：独立 chrome actor。** beginObservation 与正文并发启动 beginChrome。它只读站点现有 header（`header.site-header` 否则 `header`，`.header-inner`）中的可见品牌、桌面菜单文字及带非透明背景的 active 项；移动端隐藏的导航文字不参与。原标签先用 visibility 暂隐，同时暂隐 active pill 的背景；专用 cross actor 先绘 header 底分隔线与圆角 active pill 的 ghost。之后每个可见 label 由一个专用 I-beam actor 在真实位置逐前缀键入（临时 `.cv-rv-chrome-text` 节点按 computed style 摆放，Range 测 caret），完成一项即恢复对应原元素的完整显示；全部完成后移除 chrome helper、actor 和原元素的临时内联样式。QA 抽样到 8 个桌面标签、34 个不同前缀。选择器缺失、显示隐藏或没有菜单时只跳过相应的可选动作，不影响正文。画分隔线与 pill 的时长分别用 `pace(.48,.2)`／`pace(.44,.2)` 除以 actor tempo，label 起笔先停 `.03–.46s`；键入总时长受 `between(.8,1.22)` 与 tempo 扰动且夹在 `.5–1.8s`，各步之间另有随机停顿，所以菜单项不再同刻打成相同前缀。

**标题（H1–H4）：画框→输入→连续放大→拖动归位。** `paintHeading` 先保存标题的原 `font-size / line-height / min-height / transform` 等内联状态，把尚未揭示的字用 Highlight 遮住，设 `draftSize = Math.min(HEADING_START, final × HEADING_DRAFT_RATIO)`，其中 `HEADING_START = 18`、`HEADING_DRAFT_RATIO = .72`；draft 行高为 `draftSize × 1.25`，min-height 保留占位，最后还原原内联状态。实测 H1/H2 从 18px、H3 从 13.248px、H4 从 11.52px 起笔（对应终字号 40、25.6、18.4、16px）。随后 cross 沿 draft 的实时字形边界拖出蓝框；框与 caret 随逐字前缀和重排后的实测位置更新。字全部出现后 caret 消失、mask 满，measure 按真实字形边界把字号连续 tween 到 `final × 1.055` 再回 final，再以 arrow 拖动右下 handle、用 transform 偏移 (32px, 9px) 后精确归零，框淡出并恢复原 style。原版顺序、几何边界与 overshoot 不变，但各段节奏不再固定：画框为 `pace(.28,.2)/√tempo`，起笔到放大之间有 `.07–.19 / .05–.14 / .055–.16 / .045–.125 / .11–.25s` 的独立停顿，连续放大、回弹、拖动、归位分别用 `pace(.62/.28/.3/.26, .22/.22/.2/.22)/√tempo`，淡框 `.13–.24s`。实测每个标题仍经过 127–160 个不同字号，并非固定离散档位或固定总秒数。临时字号是标题自己的可逆样式；它把后续段落向下推时，引擎不重播那些段落的打字，只把尚未结算任务的蓝框和 caret 同步到新文档流位置（见 2.4）。

**卡片表面：先画框，再解锁子文本。** startSurfaces 给有文字任务的候选表面加 `cv-rv-surface-pending`（只把背景材质暂空，不动文字颜色）。IntersectionObserver 看到任务的 blocker 未完成时把任务置为 `held`，只启动一次 surface：drawSurface 先等待 `.04–.6s` 的随机停顿，再让 cross 光标从零拖出 `.cv-rv-card` ghost 到真实 docRect，圆角与尺寸跟随，再由 ghost 材质过渡到原元素的 computed backgroundColor／borderRadius／boxShadow，同时移除 pending 类并恢复原生表面；随后淡出 ghost，guard 后从 DOM 移除，**之后**才置 `surface.done = true` 并调用 `releaseSurface` 把 held 子任务送入正文队列、补 worker。这是严格顺序：H3/H4 改为 heading 后启动更早，旧回归暴露出 ghost 淡出前过早 release 的竞态；最终版始终把释放后置，并提供取消路径清理，使子文字开字晚于 ghost 消失与原生材质恢复。增长时长用 `clamp(.36+√(w×h)×.0015, .44, .72) × between(.82,1.2)/√tempo`，材质前后的停留分别为 `.13–.29s` 与 `.18–.32s`，淡出 `.17–.27s`。QA 里的首页 `.features` 是通用条件自然选中的代言者（实测 x=598 y=737 w=523 h=288，radius=22px，原生背景 `rgb(242,240,236)`）；没有特判这个类，也没有改首页模板。

卡面 ghost 不是固定在初始坐标的贴图。`drawSurface()` 先记录 `surface.ghostP` 和专用 actor；增长 tween 每帧推进该比例并调用 `syncSurfaceGhost()`，按卡片**当前** `getBoundingClientRect()` 的文档矩形乘比例更新 ghost 的 `translate3d`、宽高与 `.cv-rv-dim` 文字，并把 actor 移到右下角。随后材质过渡、停留与随机淡出每帧继续跟随实时矩形，不再使用启动时冻结的 `r`；tween 完成后仍要等 ghost 完全淡出并从 DOM 移除，才执行 `surface.done = true`、`releaseSurface()` 与 actor 离场。Memos 首卡曾被上方标题增长向下推动约 10px，这一同步让蓝框及画笔始终贴着移动后的卡面。

**红色范围线：只描当前活动 unit。** guideState = {active, want, busy}。refreshGuides 按 DOM 顺序扫描 candidates，取首个未 settled 且在视口内的 task.unit 作为 want；pumpGuides 保证同一时刻只有一个建线循环。want 与 active.unit 不相同时先把旧线用 `.2–.3s` 淡到 0 并完全销毁，再为 want 画三条 `#F24822` 细线：以 unit 的 docRect 做左、右两条竖线（从 top 向下）与一条 top 横线（从 right 向左）；宽度 1px，三个独立光标与节点位于相同文档坐标平面。围绕矩形而非无限延伸的十字线。每根线的起笔有 `0–.16s` 停顿，线长 tween 为 `clamp(.3+√dist×.012,.34,.82) × between(.8,1.25)/√tempo`，线间及收尾另有随机停顿。任务逐个结算时 refreshGuides 重新选 want，因此当前可见任务全完成就淡出；**视口外的 pending 不再阻止线退场**。切换时若建线中 want 改变，会等旧组淡完再继续，而不是把仍在淡出的组瞬移。之后滚入新的可见 unit 时重画对应矩形。没有额外的发光或脉冲效果。这一状态机修掉了早期版本“about 区域三条线长期 opacity 1”的缺陷。

### 2.4 光标、坐标与并发池

所有临时视觉节点都在 `.cv-rv-layer` 内：`position: fixed; inset: 0; z-index: 80; overflow: clip; pointer-events: none; user-select: none; aria-hidden="true"`。其子 `.cv-rv-plane` 是原点在文档左上角的坐标平面，`syncPlane()` 把它设为 `translate3d(-scrollX,-scrollY,0)`；光标、蓝框、尺寸标签、caret、guide 和卡面 ghost 全存文档坐标。scroll 监听是 passive 且直接同步平面，`edgeStart()`、`exitActor()`、`placeCaret()`、`makeDocBox()`、`paintTask()` 都显式换算滚动偏移，所以即使站点的 `scroll-behavior: smooth` 让视口连续滑行，框也会贴着原文字移动。
**覆盖层必须跟文档流，而不是只跟滚动。** 普通文字任务的坐标不能在建任务时冻结。每帧 `frame()` 在推进 tween 和 actor 后调用 `syncTaskLayouts()`，遍历尚未结算的任务：heading 的蓝框取自其 live glyph range，普通任务取元素当前矩形；随后用当前已显示字素的 `rectOfUnit()` 重放 caret。标题改字号引起后续文本下移时，未结算的框和光标在同一帧移到新位置；滚动偏移由文档坐标平面另行抵消。任务最终仍恢复原标题 inline style，因此不会留下布局改动。

表面也遵循同一规则：`frame()` 在 `syncTaskLayouts()` 后遍历仍有 ghost 的 surfaces，逐个调用 `syncSurfaceGhost()`。它重读 live 矩形；`ghostP > 0` 时同步 ghost 和右下角 actor 并重绘。取消 surface 动画或停止时恢复所有暂改样式并移除 ghost，因此不会留下漂移的框或旧背景。

这是重写修正的核心：只把 fixed overlay 直接放在视口坐标会在平滑滚动时迅速错位；而首个 intersection 到达时只按当时 queue.length 建 1 个 actor、之后不再补员，则会把 20 并发退化为一个 worker 串行。现在的实现同时做了文档坐标对齐，以及每次相交／入队都按剩余空位补齐。

每个 actor 有独立 owner、颜色、名字、工具形状、位置、旋转目标和按压状态。六类光标工具来自内联 SVG：`arrow`、`ibeam`、`measure`、`cross`、`ew`、`ns`，颜色来自 11 色数组，名字来自固定短名；落压时显示名字并稍微缩小。所有入场、按压、逐字推进、框增长、标题变形和退场由自有的 rAF 时钟、timer、tween 和 token 驱动，`cancelToken()` 会结清所有等待 Promise 并由 `guard()` 退出异步流程。这里没有任何 `pointermove`／鼠标跟随、头像 splash、HUD 或音效。

`ensureSwarm()` 在每次 IntersectionObserver 回调新增 queued 任务时执行；池为空或 workers 归零则新建 `{actors,workers,token}`，随后以 `min(POOL_SIZE - workers, queue.length)` 补员。worker 与 actor 一一对应，每个 worker 顺序处理任务，但最多 20 个 worker 并行，所以文本框、caret、打字和 Highlight 可同时在 20 项上推进；worker token 和 actor 独立退场 token 分离，`stop()` 则以 `removeActor()` 即时清场。同一任务只可能被一个 worker shift 取走；`settleTask` 幂等，`stop()` 对其余候选再结算不会重复扣 `remaining`。

**计数口径要注意**：`.cv-rv-hand` 不只来自正文 worker；导航的 chrome actors、画卡片的 helper、三个 guide 光标以及已释放 worker 仍在退场中的 actor 都是 hand 节点。worker 还给 workers 计数之后才 await 退场动画，所以画面上的手形总数会在短时间内超过 20（高保真场景实测峰值 32），这并不代表正文并发超限。20 的上限断言应针对每个正文任务持有的框和 Highlight 槽（实测 `peak.boxes = 20`、`peak.hl = 20`），而不是对全局手形数量。

### 2.5 为什么它是非侵入式的

- 唯一接入点是 `layouts/_partials/head.html` 的资源管道与同步 script；没有给 Markdown 正文、首页模板、文章模板、标题或头像添加 Reveal 标记。header 的 chrome 动作只读现有 `site-header/header-inner/brand/nav-menu` 等可选钩子，缺了就退化为普通正文 Reveal；不把这些类名加到文章或作为任务发现条件。
- 发现顺序是 `main .content` 内可见且不嵌套在其它 section 中的最外层 section → 无 section 时取 `main .content`／`main` 的可见直属子元素。opt-out 只是可选属性，不需要任何业务类名。首页的 hero、contact、about、latest 和文章、列表走同一套池，没有专用节奏或 DOM 假设。表面、display heading、guides 也全按语义、计算样式、可见性与文档几何决定。
- 新增类与 CSS 全在 `cv-rv-*` 命名空间，由脚本注入；图稿只以 SVG 字符串存在。未读文本靠 Range／Highlight 遮蔽，不改字符、不让文字从 DOM 消失；SVG、box、caret 与 guide 都是额外 overlay 节点，不改变正文网格。
- 为高保真阶段做的改写都是临时的且由 `saveTaskStyle/restoreTaskStyle`、chrome/surface 保存的记录恢复：包括 visibility、backgroundColor、fontSize、lineHeight、minHeight、transform 等。`stop()` 也会恢复尚未完成的任务，而非只移除 overlay 后留下缩小标题或被隐藏的原导航。正常最终态应无任何 cv-rv-内容内联 style。全部临时节点共用一个按需创建的 `.cv-rv-layer`／`.cv-rv-plane`；直接移除 chrome 文字、表面 ghost 或 guide 线组后也立即 `dropOverlay()`，即使最后消失的是辅助线而非任务框，也不会留下空的覆盖层壳。
- 若以后改版删去 `main .content`，会回退到 `main`；若既没有 section 也没有可用直属子元素或任务，初始化收尾为静态页面，不留下隐藏态。没有任务会被永久留在隐藏或透明状态：正常完成的 settle 与异常的 stop 都移除 pending，并释放所有自己创建的 Range。

### 2.6 随机节奏、入场边与洗牌

用户反馈“每次刷新播放顺序相同、多个光标同时飞向不同行并同时画框打字，机械感重”。最终实现把随机性放在**调度与节奏**，没有破坏阶段依赖、几何目标、正文池上限或清理不变量。普通页面不暴露种子、配置或外部随机源，所有值由浏览器原生 `Math.random()` 产生；验收脚本临时覆写它以便用四种固定种子重放，对产品行为没有影响。

- **有界取值。** `between(min,max)` 是连续均匀取值；`pace(seconds, spread=.18)` 返回该值上下浮动的时长。每个 actor 在 `createActor` 时取得 `tempo = between(.74,1.34)`，所有移动和所在动作以它或其平方根调节；任何时长都会夹回到所属动作的有限区间，不会生成永久等待。
- **入场边与轨迹。** `edgeStart()` 计算到四边缘的距离，用 softmax（温度 `max(180, min(W,H)×.48)`）按距离随机选一边，入场点从该边外 22–64px 处来，沿边随机散布 `±.18W / ±.2H`；`moveActor` 的时长先由距离夹在 .20–.70s 再除 tempo，二次贝塞尔弯曲幅值取随机符号及 `.045–.175×min(dist,650)`。离场仍去最近边，但速度与曲线也不再固定。
- **任务顺序与起笔错峰。** `shuffleQueue()` 用 Fisher–Yates 打乱整个待办数组；IntersectionObserver 收齐本次 entries 批次后洗一次，releaseSurface 解锁后也重洗。`paintTask` 对所有正文和标题任务先等 `between(.02,.58)/tempo` 再开始入场，所以即使同一帧全部相交，也不会同一帧起飞、画框和开字。
- **动作时长与停顿。** 逐字时长为 `clamp((.9+total×.028) × between(.78,1.24)/√tempo, .72, 3.05)s`，不同长度、tempo 与抽样自然不同；普通框增长用 `pace(.34,.2)/√tempo`，普通框淡出 `pace(.16,.22)`，图片等待 `pace(.68,.22)/√tempo`。导航、标题、卡片表面与范围线的特化公式分别见 2.3。
- **未改变的行为。** 蓝框仍先于字、文本按 grapheme 单调揭示，标题仍草稿→逐字→放大→拖动→回位，ghost 仍先完全移除再释放子任务，guide 仍只描当前可见 unit；z-index、坐标平面、几何误差、可读性、取消 token、防抖清场与完成后清场都不依赖随机取值。随机性只改变“谁先、谁快、从哪来、弯多少、停多久”，不改变“做什么”和最后留下什么。

### 2.7 为 Hugo 做的裁剪与体积

在 `layouts/_partials/head.html` 中通过 Hugo 自带资源管道输出：

```go-html-template
{{ $reveal := resources.Get "js/cvooc-reveal.js" | js.Build (dict "targetPath" "js/cvooc-reveal.min.js" "target" "es2022" "minify" true) | fingerprint }}
<script src="{{ $reveal.RelPermalink }}" integrity="{{ $reveal.Data.Integrity }}"></script>
```

- **一个源 JS 文件、一个发布的 minified JS 文件**。CSS 字符串、SVG 路径与样式都在源文件里；运行时没有 npm 包、CDN、字体或 Reveal 自己的网络请求。Hugo 的 `js.Build` 用内置 esbuild 打包压缩，不会把开发依赖发给访问者。
- 同步载入是有意的：在 head 阶段就注入防闪现规则，避免大块正文闪现后才隐藏。构建后文件名带内容指纹，标签带 SRI。
- 本地最终生产构建实测（2026-12-17，Hugo 0.150.1+extended）：源文件 65,141 B；生成的 `cvooc-reveal.min.d22c33accd290d73792a9873ecfe3784b2dba8eaca89815a810bb7e8aa86b028.js` 为 35,154 B（Node zlib gzip level 9 为 12,172 B）。CI 的 Hugo 版本或压缩器版本不同可改变字节数与哈希，应重新以构建产物为准。作为对照，参考库的 min 文件约 41,319 B，swarm-site 的演示 bundle 约 184,683 B。
 - 裁掉参考库的 HUD、自定义事件总线、配置 API、复制粘贴、反向拆建等整站功能，也裁掉头像 splash、鼠标群、音效和配置面板。顶部命名的节奏常量是 `POOL_SIZE = 20`、`SLOT_COUNT = POOL_SIZE = 20`、`FONT_WAIT = 1000`、`HEADING_START = 18`、`HEADING_DRAFT_RATIO = .72`；具体 tween 时长与随机取值写在相关函数内，guide 的 `#F24822` 写在它的 CSS 中。
- 现代浏览器基线：Hugo `target: es2022`，原生 `Intl.Segmenter`、可选 WAAPI、CSS Highlight、IntersectionObserver。没有 Babel、polyfill 或框架；无 `Intl.Segmenter` 时仍能按 `Array.from` 逐码点揭示，无 Highlight 时直接呈现原文。

## 3. 与参考行为的对照

| 能力 | winc.si 原站 | cursor-swarm.js 默认 | 本实现 |
| --- | --- | --- | --- |
| 初始隐藏、字体等待 | 有 | 有（通用建页） | 有；等 `fonts.ready` 或 1000ms，能力缺失或 reduce 不隐藏 |
| rAF 自定义时间线 | 有 | 有 | 有；自建 timer/tween/actor token，可取消 |
| 节奏与轨迹随机性 | 公开观察可见同时推进的光标数与位置会变化；未对刷新间顺序做外部测量 | 多个 actor 各有自驱 tween，受交互影响 | 每次刷新使用独立随机：actor tempo、入场边与曲线、批次洗牌、各动作停顿和时长；阶段依赖仍固定 |
| 文本逐字揭示 | 有（内部 `rv-untyped`） | 有 | 有（自建 20 个 `cv-rv-tN`，字素级 Range） |
| 文章代码块 | 本轮未另行观测 | 非专用路径 | 每个 `pre` 一个任务：一个框／光标／Highlight，整块含换行与缩进逐字揭示 |
| 标签云 | 未另行观测 | 通用自动分派 | `/tags/` 每张 `a.tag-card` 为一个普通文本目标；名称与计数共用一个框／光标／Highlight 逐字揭示，原链接与样式保留 |
| 多色光标／工具／名字 | 有 | 有 | 有；六类工具、11 色与固定短名，受池与 helper 管理 |
| 导航 | 真实 header 上逐字输入 | 通用任务自动分派 | 独立 chrome actor：画线／active pill ghost→逐前缀输入→恢复原标签；各 label 有独立起始停顿与节奏 |
| 标题 | 逐字与 transform 缩放组合 | 通用 draw/grow/move 状态 | H1–H4：蓝框→自适应草稿字号打字→连续放大≤5.5%→拖动归位→还原 style；框／caret 跟随文档重排 |
| 卡片／有文字的表面 | 表面与子文本分阶段 | 有 frames/guides | cross 随机停顿后拖 ghost→增长／停留／材质／淡出时长扰动→ghost 全消失后解锁子文本；ghost／画笔按实时矩形逐帧跟流；按通用条件选表面 |
| 异步 Memos 卡片 | 未观察此异步路径 | 未验证该站动态接入 | `/memos/` 的 MutationObserver 发现 38 张新增卡；表面 blocker、`.memo-meta` 普通文本任务与失败文案都沿用同一池和清理 |
| 参考线 | 有，随 section／heading 淡出 | 有红色 guide 与 selection 逻辑 | 只描当前可见未完成 unit 的左右竖线与顶横线 `#F24822`，淡出切组 |
| 鼠标跟随 swarm | 有，约 6s 会话并离场 | 有 idle 视觉；默认留在屏幕 | 不包含；不监听指针，移动鼠标不生成 actor |
| 滚动懒揭示 | 有，向下随滚动进入 | 有；可向上 deconstruct | 有；任意方向进入视口即入队，未开始的离屏项退回 pending，不反向拆建 |
| 完成后光标离开 | 是 | 默认否，需 `exitAfterBuild`；`home` 回起点 | 是；queue 空后 worker 送 actor 出视口再删除，helpers 各自清理；正常完成不需要 stop |
| 依赖／形态 | 原站 bundle，无明确许可 | MIT，通用单文件库 | 原创，单文件，零运行时依赖 |

这张表中“原站”列来自公开页面观测，不意味着拿过它的源代码或取得其许可；`cursor-swarm.js` 的来源是 MIT 源码，`swarm-site` 仅是无许可证的观察对象。本实现是保留主要行为与视觉语言的 clean-room 复现，不是逐帧/逐像素克隆。

## 4. 浏览器验收

 最终源码通过 `./hugo.exe --minify --environment=production --destination <临时目录>` 实际构建（本地 v0.150.1+extended，191 pages、114 static files、0 errors；源 65,141 B、产物 35,154 B、gzip-9 12,172 B）。用临时 HTTP 服务加载生产构建产物中带内容指纹的最终 JS，在无头 Chromium（Playwright，隔离上下文）运行；非本站请求返回 204，不参与验证。当前随机最终构建上，旧八场景全量回归、四 seed 的首页／列表随机专项、标签页七场景和 Memos 九场景均通过，所有捕获的 `pageerror` 与脚本 console warning/error 为空。旧回归仍覆盖首页高保真、`/posts/` 回访、宽度中断、reduced 初始／动态、无 Highlight、375 触屏与文章页；当前样本的绝对时间、帧数、随机轨迹不应当作固定预期。4.1–4.5 保留此前确定性构建的逐阶段历史记录，用来解释动作和兼容性证据，不用其中的旧耗时或旧体积描述当前产物；4.6 是随机专项对当前最终构建的实测。4.6 的 Memos 复验还发现并修复了一处终态壳残留：随机速度下若 guide 线比其光标更晚移除，空 layer/plane 未获回收；直接节点移除路径补齐 `dropOverlay()` 后，最终 `cvNodes` 只含带 live/ready 的 html 元素，临时覆盖层归零。

### 4.1 首页高保真逐帧断言（较早构建的历史时间线，1280×900）

验证脚本 `installHfTrace` 在页面加载前挂 MutationObserver 与 rAF，直接读 DOM 类型、位置、计算样式和范围，不靠截图猜阶段；对首屏最终轮 7757ms、970 帧的时间线逐项断言，最终稳定态再查全量清理。一次实测的阶段时间线（相对加载的毫秒）：

| 动作 | 观察到的阶段与依据 |
| --- | --- |
| 导航 | 387ms 原标签暂隐；711ms 已有 header 分隔线与 chrome helper，720ms 起 chrome 文字出现前缀；1386ms 出现 active pill ghost；1847ms 原标签恢复。抽样到 34 个不同前缀，分隔线最大宽 736px。终态 hiddenNav、chrome 文本、pill、规则节点全 0。 |
| 首屏标题（h2.hero） | 425ms 起始 draft（18px）；1147ms 蓝框就绪，1167ms 正在逐字，2136ms 全部字已开；2674→5003ms 连续放大并回到终值，实测峰值 64.14px（58 个不同字号，原字号 60.8px）；3991ms 起拖动，4280ms 实测 transform 位移 (32,9)，5003ms 恢复原 style。随后没有 residual transform。H1–H4 全级与重排跟随的独立证据见 4.2。 |
| 卡片表面 | 425ms 出现 ghost；1573ms 到完整矩形；2030ms 材质成为原生背景，2066ms surface 标志恢复；2284ms ghost 已消失，2365ms 起其子文字才逐字（严格晚于 ghost 清除和原生材质恢复）。终态 `.features` 原背景 `rgb(242,240,236)`、radius 22px 原样，无 surface-pending。 |
| 红线 | 425ms 开始画 hero；1536ms 三条达到完整 hero 矩形（docRect x=160 y≈111.64 w=960 h≈211.19，r=1120）；首帧从零／单边增长，达到后一度 opacity≈1；5246ms hero 淡出结束。5256ms 起下一组 about（x=568.5 y≈322.83 w=551.5 h≈784.47，r=1120，b≈1107.3），6118ms 达完整，7141ms 淡出结束。切换时旧线已移除再画新线，终态 guide 节点、opacity 与 actor 全 0。 |
| 光标与清理 | 实际出现工具交集 arrow/cross/ns/ibeam/measure（`ew` 是可能使用的水平缩放形状，这次首页没有需要它的阶段）；`peak.boxes = 20`、`peak.hl = 19`、`peak.carets = 19`，正文并发不超 20。全局 hand 峰值 32 的构成见 2.4。首屏稳定后（t≈7759ms）started=29、可见 pending=0、wait=1、units=2；下方仍有 24 个视口外 lazy pending 保持有意隐藏的元数据，视口内可见文字 29/29 全显、hiddenVisible=0、overflow=0；hand、box、caret、layer、guide、Highlight 均 0，只留无视觉副作用的 `#cv-rv-style` 与 `html.cv-rv-live.cv-rv-ready`。 |

### 4.2 标题流式重排、H1–H4 与代码块定向验证（同一引擎路径）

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

### 4.3 回归矩阵（标签轮构建的详细记录）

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

### 4.4 标签云与单标签页兼容（较早构建的历史详细记录）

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


--- 当前随机构建复验：在上表七场景所用规则上重新播放，四种随机节奏下捕获错误仍全空。桌面 1280×900 的 62 张卡／347 字素全程跟踪，单轮约 8438ms／1485 帧，每卡 active 162–281 帧，首卡 668ms、末卡 7391ms 开始；观察峰值 boxes／carets／Highlight 为 20／20／19、全局 hand 31、pending 62，终态全部可见、临时节点暂态归零且无横向溢出。375×812 触屏按 y=0→440→636 回访到 y=636，约 11489ms／2017 帧，每卡 active 138–308 帧，首卡 410ms、末卡 10408ms；终态 62 张卡全部可读、区间外不残留 pending／wait。reduced 初始、运行动态切 reduce、无 Highlight 仍零注入；运行中缩宽 1280→900 后样式、状态类、临时节点和 Highlight 清 0，62 张卡及原链接／`--size` 保留，后续滚动或移动鼠标不重启。`/tags/ai/` 的 term 列表仍 started=2，终态 live/ready/style 在、临时节点归零、无错误。逐卡单框／单光标的相位约束和样式几何保留沿用上表，对应种子由临时 QA 控制，不是产品固定排序。

### 4.5 Memos 异步兼容（较早构建的历史详细记录）

`/memos/` 由 `content/pages/memos.md` 的静态 H3 与 `layouts/_shortcodes/memos.html` 的加载脚本组成：脚本 fetch `https://foo.run/memos-proxy/` 取得 38 条数据后一次性 `replaceChildren` 38 个 `article.memo`，每张卡是 `p` 内容与 `.memo-meta` 时间／标签；解析或请求失败走 catch 插入 `p.memos-empty`。模板和 CSS 均未为本轮修改，源码只改 Reveal 引擎。专项 Playwright 探针在 document-start 安装 MutationObserver／rAF，离线路由提供取自真实接口形状的 38 条固定响应（非本站请求 204）；它不依赖外部网络的响应时点，逐帧直接读取真实 DOM 的任务类与 style、box/caret ID、CSS Highlight 的范围、卡片与 ghost 几何及计算样式，再据实测值断言。最终九场景全部通过，所有页面的错误数组为空。

| 场景 | 最终轮观察到的结果 |
| --- | --- |
| 桌面延迟响应（850ms，1280×900） | HTML 在 t=91ms 已 `live/ready`，此时卡片 0；t=1022ms 首卡插入，t=1031ms 出现关联 ghost，t=2443ms surface-pending 清除并恢复原生背景时 ghost 仍淡出，t=2658ms 是最后 ghost 采样，t=2665ms ghost 消失，t=3230ms 才出现首个子任务活动（子任务滞后 277–572ms）。38 卡／76 任务／38 个 ghost 全被跟踪；同一 ghost 的采样帧 288–304、其中淡出 34–36 帧，活动任务 228–493 帧。任务观察峰值 boxes／carets／Highlight 为 9／9／9，未超过池上限 20；峰值全局 hand 16（含 helpers 与淡出中的 actor）。最终 14 步滚到 y=6100 后临时节点、框、光标、Highlight、guide 全 0，全局 hand 0，38 卡可读，HTML 仅保留 `cv-rv-live cv-rv-ready` 与 `#cv-rv-style`。 |
| API 晚到（静态动画全部结束后才释放） | 先以延迟 Promise 卡住接口响应，等待静态 H3 结算至无 pending／框／光标／guide，且 cards=0、仍保留 live/ready/style；此时才释放。首卡 t=5412ms 插入、t=5420ms ghost 出现，t=6833ms surface 清除、t=7050ms 最后 ghost 采样、t=7056ms ghost 消失、t=7623ms 子任务才开始（滞后 289–573ms）。晚到卡片同样完成 38 卡／76 任务／38 个 ghost；ghost 295–304 帧、淡出约 36 帧，任务活动 210–502 帧；rAF 曾空闲也不妨碍新增任务重新唤起循环，终态全清。 |
| 桌面即时响应（delay=0） | DCL 时卡片仍为 0，t=169ms 首卡插入、t=188ms ghost 出现、t=1651ms surface 清除、t=1868ms 最后 ghost 采样、t=1873ms ghost 消失、t=2446ms 子任务开始（滞后 283–578ms）；38 卡／76 任务全完成，ghost 298–304 帧、淡出约 36 帧，任务活动 222–482 帧；终态可读且全清。 |
| 移动端 375×812、DPR 2、触屏，即时响应 | 18 步滚动到 y=7589，38 卡／76 任务全播放；首卡 rect 为 x=20、y=217.5、w=335、h=2230.17，t=170ms 插入、t=180ms ghost 出现、t=1593ms surface 清除、t=1809ms 最后 ghost 采样、t=1815ms 消失、t=2373ms 子任务开始（滞后 294–564ms）；ghost 286–304 帧、淡出 35–36 帧，任务 229–450 帧。正文观察峰值 boxes／carets／Highlight 为 9／9／8；终态无临时节点、全局 hand 与 guide 均为 0、38 卡全显、无横向溢出。 |
| 接口失败 fallback | 响应收到截断 JSON，模板 catch 动态插入 `.memos-empty`。该段文字被作为普通文本任务发现：t=97ms 插入，pending 清于 532ms，活动到 2077ms（278 帧），单框／单光标／单 Highlight，遮罩覆盖 19 个字并逐帧递减到 0；框与 caret 的采样帧均为 278。终态保留原文「暂时没取到 memos，稍后再来看看吧。」、文本／style／可见性均与原 DOM 一致，无表面类、临时节点、Highlight 或错误。 |
| 动画中缩窄视口 1280→900 | 等 38 卡已插入且 ghost 与 `.cv-rv-surface-pending` 同时活跃时改宽，防抖后立即清场：样式节点、live／ready 类、cv-rv 节点、Highlight 与 actor 全 0；38 卡回到原生 class、无内联 style、白色背景、圆角 16px，正文和元数据可见。 |
| 运行中切 reduced-motion（接口尚未返回） | 静态 H3 动画结束后仍为 live/ready；卡住接口，切到 reduce 后样式、状态类、Hidden/Highlight 和所有节点清 0；再释放接口，后到达的 38 卡直接原生可见，等待 550ms 没有样式或动画类再次注入，证明 `stop()` 已断开内容观察器。 |
| 初始 reduced-motion／无 CSS Highlight | 两场景都等异步 38 卡到达；无 `#cv-rv-style`、无 html 状态类、无任何 cv-rv 节点，卡片 className 仍为 `memo`、style 为 null、背景白色、p 与元数据都是 visible，静态 H3 也可见。reduced 时 CSS.highlights.size=0；禁用 Highlight API 场景中其值为不可用（探针记 -1），页面无错误。 |

卡片级断言不只统计节点数量。所有 38 个 ghost 的归属都在真实卡片的 live top-left ±1px 内，经历宽／高增长、过渡到原生白底和 16px 圆角并淡出至近 0；原生材质移除前，子任务信号始终为 0。每张卡原生材质被暂空后恢复，最终背景、圆角、文本、inline style 与初始一致；所有子任务的 pending 清除和 active 开始时刻都晚于所属卡的 ghost 消失，且没有任何任务重激活或在 pending 时产生信号。

76 个正文／元数据任务都实际经历 pending→活动→结算：每项都有同一框 ID 和同一 caret ID，框从明显小于目标增长到完整矩形，活动区间内的框采样帧与 active 帧相等；Highlight 的未显示后缀从初始大范围单调降至移除（允许最后采样余下约 2% 尾随字符，随后删除，不残留空 Highlight），已显示计数到任务全文长度。caret 按任务目标矩形过滤时允许少数尾部帧落在框外，最终验收要求同一 caret 观测覆盖至少 95% 的活动帧（此前定向样本中，一项尾随空白的 `p` 活动 443 帧、框 443 帧、框内 caret 436 帧，缺失帧仍可读到同一 caret id，中心比段落矩形右缘多 5.375px，属最后字形测量范围的正常横向溢出，并非光标消失或重复）。最终正文、style、visibility 全恢复，峰值 box／caret／Highlight 从未超过正文池 20；全局 hand 数含导航／guide 等 helper，不能作正文并发上限。

这组验收覆盖接口即时／延迟、首屏 rAF 已空闲后的晚到、失败 fallback、移动触屏、动画中缩宽、动态 reduce 与两种零注入降级；它们验证的是实际生成的 `/memos/` 页面与现有模板数据流，不依赖截图猜阶段，也没有为 Memos 添加框架、API 字段或样式依赖。

### 4.6 随机节奏与轨迹复验（当前随机最终构建）

随机版在最终生产构建上运行两组独立验收。旧的八场景回归（首页高保真、posts 全量回访、resize、reduced 初始／动态、无 Highlight、移动端、文章）全部通过，捕获错误均为空；这里的时间会随抽样变化，所以回归只要求可读性、顺序依赖、并发上限与清场成立。下面是专门检验“每次刷新是否真的不同、是否错开”的实验。

随机专项用四种固定种子 `[4013, 8821, 557, 1201]` 临时覆写 `Math.random`，使轨迹可复现比较；它们不是产品配置。页面加载前给语义目标编号，逐帧记录：任务首次失去 `.cv-rv-pending` 的激活时刻、首个 Highlight 到删除的逐字时长、actor 从四条边哪条入场及其中心第一次进入视口的时刻；`waitSettled` 后检查可见文本、残留节点和 console 错误。两种页面 × 四种种子共 8 次运行，全部 `errors=[]`；每次用户可见首屏稳定时 hand／box／caret／guide／Highlight 均为 0，`.features` 等恢复原样，只保留离屏懒任务与正常的 live/ready/style。首页跟踪 65 个语义目标（每轮 35–39 个 actor 真正入场，视口内 31 个可见目标稳定），列表页跟踪 168 个候选／112 个正文任务（31 个 actor）。

| 页面 | 观察项 | 四个种子的实测（4013 / 8821 / 557 / 1201） |
| --- | --- | --- |
| 首页 | 首批 14 个任务激活跨度 | 379–3901.1 / 253.1–3579.3 / 322.8–3126.6 / 295.9–3002.3 ms |
| 首页 | 前 10 个任务开始时刻差 | 2898.6 / 2623.2 / 2318.1 / 2474.2 ms，不是同一轮内的同步起跑 |
| 首页 | 每个有 Highlight 的正文任务逐字时长（n=31） | 564.1–2258.1 / 534.1–1968.3 / 691.1–2104.9 / 583.2–2885.7 ms，四种子的 31 项均各不相同 |
| 首页 | actor 首次中心入窗区间；入窗跨度（前 10 个） | 401.4–6451.2 / 308.8–5019.8 / 268.9–5807.8 / 279.1–7701.3 ms；跨度 518.3 / 138.7 / 144.2 / 144.4 ms |
| 首页 | 看到屏外 actor 到中心入窗的滞后 | 61.3–1164.5 / 66.7–781.3 / 44.5–779.5 / 77.8–900.6 ms，印证有的先到、有的在外游移后才进 |
| 首页 | 首次激活顺序（前 14 项编号） | 20,0,2,21,23,25,22,26,29,27,24,1,30,28 / 2,0,26,21,1,23,24,20,22,25,27,30,29,28 / 0,2,21,20,1,22,25,24,29,23,27,26,30,28 / 20,26,2,23,25,22,24,1,0,21,29,30,28,27 |
| 首页 | 入场边分布 L/R/T/B | 13/7/11/4、11/2/13/13、13/8/7/7、10/7/12/6 |
| `/posts/` | 首批 30 个正文任务激活区间 | 641.1–3107.5 / 445.4–3395.6 / 584.9–3451.7 / 397.9–2875.8 ms |
| `/posts/` | 前 10 个任务开始时刻差 | 294.2 / 372.4 / 227.9 / 261.1 ms |
| `/posts/` | 30 个正文任务逐字时长（每轮 distinct 29–30） | 839.2–1848.8 / 766.4–1888.9 / 810.8–2122.3 / 783.6–1872 ms，同一轮内也明显快慢不一 |
| `/posts/` | 31 个 actor 首次中心入窗区间；前 10 个入窗跨度 | 220.2–891 / 239.9–906.8 / 223.7–918.4 / 170.2–753.5 ms；220.6 / 172.2 / 117.4 / 138.9 ms |
| `/posts/` | 屏外到中心入窗滞后；入场边 L/R/T/B | 55.5–741.2 / 61.2–813.1 / 112.9–823.2 / 44.4–656.7 ms；6/4/15/6、2/7/10/12、6/7/12/6、8/6/4/13 |
| `/posts/` | 首次激活顺序（前 15 项编号） | 20,43,8,25,41,44,4,16,32,34,29,35,37,26,11 / 43,31,29,2,40,1,19,34,23,22,44,8,28,11,17 / 13,34,1,43,5,14,41,40,25,32,2,4,23,19,35 / 44,38,40,35,4,1,19,43,5,8,29,22,14,16,41 |

两个页面在四种种子下分别得到 4 种不同的激活顺序、actor 位置布局、带入场点的完整 tuple 与入场边分布，无一次出现“所有 actor 已定位在屏内后才开始”的情形（`inside=0`）。首页每次运行的正文框／光标／Highlight 峰值不超过 20，终态可见文本 31、剩余 24 个离屏 pending 与 1 个 wait 属懒加载预期；列表页峰值 boxes／carets／Highlight 到 20，终态可见文本 45、剩余 82 个离屏 pending，错误均为空。旧八场景的逐步滚动回访另证明这些 pending 最终完成并全部清理。随机性不是用固定排序表冒充：四种种子实际得到不同轨迹，且同一轮内任务起跑、入窗和打字时长都有宽分布；由于动作是有界扰动，阶段顺序、坐标跟随、正文并发 ≤20 与清场都可重复验收。

### 4.7 尚未验证或不应过度声明的部分

- 只实测了 Chromium（1280×900、900×900、375×812 触屏上下文）；没有把 Firefox、Safari、旧浏览器或真实手机 GPU 说成已验证，兼容性结论来自标准 API 与降级检查。
- 未做低端设备帧率／内存基准；体积是可复算的字节数，并发、可读性与清理有断言，但流畅度不是跨设备保证。
- 没有测试阅读器、强制颜色模式、隐私设置拦截全部脚本，或后台标签页暂停后恢复的时序；visibilitychange 的恢复仅有代码路径，不在本轮自动断言内。单独改视口高度不触发清理（只比较宽度），加载后从 reduce 切回非 reduce 也不会自动启动，均属明确的实现边界。
- Memos 专项用离线接口夹具和本地生产构建验证，不声称已实时访问生产 Memos API、验证账户鉴权、跨域策略或未来数据格式；夹具取自已观察的 38 条响应结构，失败分支用截断 JSON 触发。脚本只监听新增 Element 的 childList，不会重新测量已存在元素内部的纯文本修改、删改或尺寸变化；整批插入卡片和 fallback 替换已实测，向既有节点再补嵌套 Element 只有代码路径、未单独注入验证。无初始候选且整页完全空白的动态页不启动（避免在未知页误注入）。
- 本轮 /memos/ 的四个实时加载轨迹里 DOMContentLoaded 时卡片数都是 0，故异步卡片均经观察器进入；初始化前就已预置的异步卡片未在浏览器中额外人工抢先插入，该布局沿用已有的静态发现／表面路径并通过旧回归，不能当作独立的 Memos 预置卡验收。
- H1–H4 全级和逐 pre 的单光标统计来自同一篇内容丰富的文章（4 个 H1、6 个 H2、3 个 H3、2 个 H4、9 个 pre）；其他文章的泛化另有含 4 个 pre 的回归场景，不声称逐页人工验证全站所有代码块。原站与 swarm-site 都有未公开实现，本实现不声称逐帧等价；四类动作是行为级真 DOM 改编，阶段时长与几何参数不与演示包的内部数据一一相同。头像 splash、鼠标跟随群、音效等未复刻；光标群、框体数量与时长也不保证与原站或演示相同。

## 5. 交付文件与后续维护

| 文件 | 作用 |
| --- | --- |
| `assets/js/cvooc-reveal.js` | 唯一源脚本：注入 CSS、发现单位／任务／表面、MutationObserver 异步内容接入（新增元素／`.memo-meta`／fallback）、IntersectionObserver 入队、20-worker rAF 引擎、坐标平面、Highlight 揭示、chrome／display heading／surface／guide 高保真编排（卡面 ghost 与画笔逐帧跟流）、有界随机 tempo／入场边／洗牌、清理与降级 |
| `layouts/_partials/head.html` | 用 Hugo `js.Build` 压缩、加指纹与 SRI 并同步加载；不承载 Reveal 业务逻辑 |
| `docs/cvooc-reveal-research.md` | 本调研、最终架构、对照与验收记录 |

日后要调节奏，优先改脚本顶部仍有名字的 `POOL_SIZE`（同时决定 Highlight 槽位数）、`FONT_WAIT`、`HEADING_START` 和 `HEADING_DRAFT_RATIO`；高保真 helper 的时长写在 beginChrome／paintHeading／drawSurface／guide 函数里。随机调度集中在 `between()`／`pace()`、createActor 的 `tempo`、`moveActor()` 的曲率扰动、`edgeStart()`、`shuffleQueue()`、`typeTask()` 的时长、paintTask 的停顿，以及 chrome／画框／材质／拖动／guide 各阶段的局部扰动；改这些边界要保留 clamp 和取消 token，别把阶段依赖改成并行竞争。批次洗牌只改变入队／解锁顺序，宽度优先级与防抖不变；guide 换组要先淡出并销毁旧组再创建下一组（`pumpGuides()` 的 await 屏障），ghost 必须在淡出移除后才 done＋解锁子任务，避免随机节奏放大竞态。所有新加的临时节点移除路径都要调用 `dropOverlay()`（`settleTask`、`removeActor` 已调用；直接移除 chrome／surface／guide 节点时也要调用），否则辅助动画最后离场会留下空壳。改标题流程要同时回归 `syncTaskLayouts()` 的每帧框／caret 重放，改代码块发现要回归 `codePieces()` 的单流与空白换行；改 `BLOCK_SELECTOR`、标签云或 Memos 模板要回归每张 `.tag-card` 的单任务、名称→计数顺序、原节点／链接属性与几何保留，以及异步 `.memo-meta`、`article.memo` 表面样式还原、ghost 跟流与 fallback。`stop()` 必须继续断开 `contentObserver`；调整 `drawSurface` 的 ghost 生命周期时应回归 ghost 全消失前不释放子任务，并保持 `syncSurfaceGhost()` 对实时矩形的同步。改后应重新生产构建（更新指纹与 SRI）并重跑高保真顺序、终态清理、并发上限、重排、单光标与标签页探针及旧回归矩阵。要关闭某块动画，在其容器加 `data-cv-reveal="off"`；要全局停用只需去掉 head 中的接入和资源。正常构建后 Hugo 会自动生成新的 minified 指纹文件，无需手工维护 `public/` 或版本查询参数。
