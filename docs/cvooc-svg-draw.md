# 首页头像：零依赖通用 SVG 描线填色模块

> 日期：2026-12-16　范围：`assets/js/cvooc-svg-draw.js` 及其首页接入。本文记录实现语义、可保证的边界与实测结果。

## 1. 做到了什么，没做什么

`cvooc-svg-draw.js` 是一个可独立使用的经典脚本：输入一个**已经内联到 DOM 的 `<svg>`**，不需要头像的 id、path、图层命名或手工描边，运行后按下面的顺序显示：

1. 对带原生描边的图元，用 `stroke-dasharray` / `stroke-dashoffset` 沿自身几何描出笔迹。
2. 对只有填充、没有描边的可见图元，在**原元素**上临时补一条同几何的轮廓描边；这不是新画的语义线稿，描完会退场。
3. 线稿阶段结束后，逐个把原有填充或额外内容的透明度恢复到原值；结束、取消或异常时逐元素恢复原始 `style`，终态是原图，不保留临时轮廓。

它是**行为级通用近似**，不是插画语义理解：哪些叫头发、脸、衣服，哪些线算轮廓、从哪里起笔，都不会被推断。填充顺序来自 DOM 顺序和各元素的等权进度，不是设计好的上色脚本。若要求“先只描脸、再只填帽衫”这类语义编排，仍应为对应头像写显式分层；普通替换 SVG 则无需这样做。

设计参考了 `@penwell/draw-on` 1.0.0 的公开行为（识别图元、纯填充补轮廓、描线后淡入填充），**未安装、导入或拷贝该包**；仓库没有新增依赖，运行时代码全部在本模块内。模块只操作调用时传入的 SVG，不自动扫描页面。

## 2. 公共 API

脚本执行后只暴露一个冻结的全局对象：`globalThis.CvoocSvgDraw = { draw, version: "1.0.0" }`。

```js
const handle = globalThis.CvoocSvgDraw?.draw(svgElement, {
  duration: 4200,
  // 其余选项见下表
});
// handle === null 表示没有启动，SVG 保持静态。
handle?.finish(); // 需要立即收尾/清理时调用。
```

`draw(svg, options?)` 只接受 `SVGSVGElement`。以下情况返回 `null` 且不启动：传入非 SVG 元素、初始媒体查询命中 `prefers-reduced-motion: reduce`（且保留默认限制）、计划阶段没有可描线图元或计算几何失败。若渲染第 0 帧就抛错，也会恢复已写的样式并返回 `null`。同一 SVG 再次 `draw` 会先对旧实例 `finish()`。

| 选项 | 默认值 | 含义 |
| --- | --- | --- |
| `duration` | `4200` | 一次完整描线、填色、轮廓退场的毫秒数；必须是有限正数，否则用默认值。 |
| `outlineRatio` | `0.6` | 有填色/内容淡入阶段时，描线阶段占 `duration` 的比例，实施时限制在 `0.1–0.95`；没有后续揭示阶段时描线占满全程。 |
| `outlineColor` | `"auto"` | 只影响合成轮廓的描边色，原生描边保留原色。`auto` 取 SVG 原有描边中最常见的计算颜色；一个原描边都没有时用 `#27241a`。当前头像是黑色。可传任意 CSS 颜色字符串。 |
| `outlineWidth` | `null` | 合成轮廓的线宽，原生描边保留原宽。`auto`：有原生描边时取原计算宽度的中位数，再夹在“最短描边图元测量长度的 `0.4%–2.5%`”；无原生描边时取最短长度的 `1%` 并夹在 `0.75–16`。显式数值（包括 `0`）覆盖自动值；非法或负数回到自动值。 |
| `autoplay` | `true` | `true` 立即进入 `playing`；`false` 停在 `ready`，但第 0 帧已经渲染（填充等处于隐藏起点），仍需 `play()` 或 `finish()/cancel()` 收尾。 |
| `respectReducedMotion` | `true` | 初始命中减少动效则直接返回 `null`。运行中媒体偏好变为 `reduce` 会立即 `finish()` 并解绑；设为 `false` 才跳过这一行为。 |
| `onComplete` | 未设置 | 进入 `done` 后调用一次 `onComplete(handle)`；异常、`cancel()`、`destroy()` 不调用。回调抛错只发 warning。 |

返回的 `handle`（启动成功时）同时是状态对象和控制器。方法都返回自身：

| 成员 | 行为 |
| --- | --- |
| `state` | 只读：`ready` → `playing` ⇄ `paused` → `done`，或 `cancelled`。 |
| `elapsed` / `duration` | 当前进度毫秒数（限制在 `0–duration`）与总时长。 |
| `summary` | 只读快照：`elements`、`traced`、`syntheticOutlines`、`fills`、`otherFades`、`outlineColor`、`outlineWidth`。 |
| `play()` | 从当前进度开始 `requestAnimationFrame`；只对 `ready` / `paused` 有效。 |
| `pause()` | 取消当前帧，保留进度与已渲染的中间态；仅 `playing` 时有效。 |
| `seek(ms)` | 取消帧，设为 `paused`，把毫秒夹到范围内后按该绝对进度重绘；只能用于活动实例。到末尾会进入 `done` 并还原。 |
| `finish()` | 同步进入 `done`、恢复原图，触发一次完成回调；是正常收尾和中断的入口。 |
| `cancel()` / `destroy()` | 同一个操作：立即取消帧、解绑并恢复原图，状态为 `cancelled`，不触发完成回调。之后不能通过旧 handle 重播；对同一节点再次 `draw()` 即可。 |

时间线由不可变的计划生成，`seek()` 与每帧共用纯渲染函数，所以拖动进度不会累积旧样式。`finish()`、`cancel()` 是幂等的。渲染只需 `requestAnimationFrame`、`matchMedia`、SVG 几何 API（`getTotalLength`、`getComputedStyle`、`getBoundingClientRect`）与 `WeakMap`，没有定时器、轮询或常驻监听。

## 3. 如何决定描什么、填什么

计划阶段按文档顺序遍历以下后代，不读取业务类名或 id：

- **几何图元**：`path`、`rect`、`circle`、`ellipse`、`line`、`polyline`、`polygon`。
- **可整体淡入的内容**：`text`、`image`、`use`、`foreignObject`；需要正宽高，仅做 `opacity` 淡入，不描内部内容。至少存在一个可描的几何图元时才会启动；只有文字等而无几何时返回 `null`。
- **明确排除**：非 SVG 命名空间节点；位于 `defs`、`symbol`、`clipPath`、`mask`、`pattern`、`marker`、渐变、`filter`、`style`、`script`、`metadata`、`title`、`desc` 内的节点；带 `data-cvooc-svg-skip` 的节点及其后代；`display:none`、任一祖先计算 `opacity:0` 或自身 `visibility:hidden/collapse` 的图元。

颜色与可见性来自 `getComputedStyle`，因此继承自 `<g>` 或根 `<svg>` 的 `fill` / `stroke`、CSS 变量计算后的值也能读到；不直接假设属性一定写在图元上。对每个有正有限线长的几何图元：

- 有可见 `stroke`、`stroke-opacity>0` 且计算 `stroke-width>0`：这是**原生笔迹**，主导自己几何的描线。`line` 只可能走这一类。
- 有可见 `fill` 且 `fill-opacity>0`（`line` 除外）：记入**延迟上色**，目标为它原来的计算 `fill-opacity`。原生笔迹同时带填充时，描线期间先隐藏该填充，等轮廓阶段结束后再显现。
- 有描边或填充但拿不到可用线长：降级为整项 `opacity` 淡入，不写 dash；完全不参与绘制的图元忽略。
- 仅填充、无可见描边：标记为合成轮廓，测量它自己的 `getTotalLength()`，临时写入内联 `!important` 的 `stroke`、`stroke-width`、圆头/圆角、`vector-effect:none`，用原元素轮廓描出；这就是它唯一的“线稿来源”。

**当前头像的实测计划**：可动画元素 21 个；21 个可描几何中 10 个用原生描边，11 个纯填充元素被自动补轮廓；13 个填色元素参与延迟上色，额外淡入 0 个。自动轮廓色黑色、宽 4（SVG 用户单位）。原头像的 mask、evenodd、组继承和背景渐变都保留在浏览器原生渲染中，模块只禁用计划中图元的填充并临时描边。

## 4. 时间线

全部单位为 `duration` 的比例；描线阶段对所有可描项统一排序（原生笔迹和合成轮廓一起排队），填充阶段再统一排序。

| 阶段 | 区间（当前 `duration=4200`） | 节奏 |
| --- | --- | --- |
| 描线 | `0 → duration × outlineRatio`（`0–2520ms`） | 按测量长度的平方根作权重，长图元略占更多时间；相邻项有 8% 重叠，缓入缓出。每个图元用 `units gap` 的虚线数组和偏移逐步揭开。 |
| 上色与额外淡入 | `duration × outlineRatio → duration − outro`（`2520–3920ms`） | 所有 `fills` 和 `otherFades` 各权重 1，相邻项 22% 重叠；每个元素独立从目标值的 0 三次缓出到目标值，按 DOM 顺序错峰。 |
| 临时轮廓退场 | 最后 `outro = min(280, duration × 0.08)` 毫秒（`3920–4200ms`） | 仅当同时存在合成轮廓和后续填充/淡入时。合成轮廓的 `stroke-opacity` 缓入缓出到 0；原生描边保持。 |
| 结束 | `duration` 或调用 `finish()` | 计算末态后逐元素还原原始 `style`；不把 `stroke-opacity:0` 或虚线属性留在 DOM。 |

只有原生描边、没有任何填充/额外淡入的 SVG 不设上色阶段，描线占满全程；因此不会先隐藏颜色、也不会凭空补轮廓。有填充但没有原生描边时，整个轮廓阶段都来自临时描边，最后自行淡出，原图不需要带一条永久黑线。

`getTotalLength()` 的几何测量用于计时；若原元素有合法正数 `pathLength`，它只作为虚线数组的单位，权重仍取真实测量长度，避免绘画节奏被标注单位扭曲。一个 `<path>` 内的多条子路径是一个计划项：浏览器按 SVG 规范对每个子路径分别应用 dash，因此这些子路径会**同时**描出，不是逐条重发动画。

## 5. 现网站的接入

### 5.1 构建期内联，仍只维护一张 SVG

`layouts/home.html` 在拿到 `.Content` 后、按标题切段前检查首页 Markdown。它查找 class 中含 `avatar` 的本地 `<img>`，解析 `src`（去查询串/锚点，拒绝带协议、`//`、`data:`，防止路径穿越，要求存在且后缀为 `.svg`），构建期读取 `static/…` 文件。若内容包含 `<svg` 且未命中 `<script>`、`<foreignObject>`、`on*=` 事件属性或 `javascript:` 启发式检查，就用以下结构替换渲染结果中的这张 `<img>`：

```html
<figure class="avatar" role="img" aria-label="avatar">
  <!-- 原始 SVG 的根属性、style、图元原样保留 -->
</figure>
```

因此 `content/_index.md` 仍保留原来的 `<img class="avatar" …>` 引用，来源文件仍是 `static/static/assets/avatar.svg` 一个来源。**以后正常换头像是直接替换该 SVG 文件，再构建；无需改模板或 JS。** 替换成其他有效本地 SVG 的实测见第 7 节。构建生成的页面仍是纯静态 HTML、CSS、JS；没有运行时 `fetch`，不要求把 SVG 原文写进 JS。

注：若 Markdown 中的 `<img>` 的 class 不叫 `avatar`、src 不是本地 SVG、文件缺失、读取不到 `<svg`、或命中危险内容，替换不会发生，原 `<img>` 保留；不执行额外修补。若日后首页标题也被改导致分段失败，原本的单栏分支直接输出 `.Content`，此时不会得到已内联的 `figure`。安全判断只是对本地自有资源的输入防线，**不是通用 SVG 清洗器**；不要把不可信的上传 SVG 直接内联。`data:` 资源、远程地址和位图不会进入描线流程。

样式：`assets/css/styles.css` 给 `.hero .avatar` 增加 `overflow:hidden; line-height:0;`，新增 `.hero .avatar > svg { display:block; width:100%; height:100% }`。外层保留 `avatar` 类、圆形裁切、阴影、hover 与响应式网格位置；`role="img"` 与 `aria-label="avatar"` 接续原 `alt` 的语义。没有脚本时，内联 SVG 从首屏就按原样显示。

### 5.2 只对首页加载模块，并受既有 Reveal 生命周期管理

`layouts/_partials/head.html` 仅在 `.IsHome` 时通过与 `cvooc-reveal.js` 相同的 Hugo `js.Build`（ES2022、压缩、fingerprint、SRI）引入新脚本；它排在 Reveal 前面，非首页不引用。生产构建的压缩模块约 7.6 KB（未 gzip），零运行时依赖。

新模块自身**不会**自动执行；由 `assets/js/cvooc-reveal.js` 显式调用。适配后的 Reveal 是 20 个并发 worker 的任务模型，没有 hero job 或旧的 `showJob`/`closeJob`。接入点是该文件的 `revealUnit(unit)`：某个 section 首次从隐藏缓冲态 `.cv-rv-wait` 中被释放时，它调用 `startAvatar(unit)`，在 `unit.el` 内查找 `.avatar svg`，调用 `engine.draw(svg, { duration: 4200 })` 并把 handle 存到模块级 `avatar`。头像排在模块自己的独立 rAF 中，不进入 Reveal 的任务队列、不 `await`、不延长任何任务，也不新增可见性观察器。

当前首页 hero 含待绘文字，正常路径是文字任务实际开始后被 `revealUnit(hero)` 释放并启动头像。这里不保证任意外部布局的离屏语义：新 Reveal 的 `beginObservation()` 会对 `remaining === 0` 的 unit 直接 `revealUnit(unit)`，不再检查这个 unit 是否进入视口；如果日后把一个只有头像等非任务的 section 放在首屏外，它可能在页面初始化时就开始画。当前首页不属于这种情况，实测见第 7 节。

自然完成（4200ms）由模块自己的帧循环进入 `done`、恢复原样式，不经过 Reveal。需要提前收尾时，Reveal 的 `stop()` 在设 `stopped` 后立即调用 `finishAvatar()`：它把持有的 handle 置空并执行幂等的 `finish()`。这覆盖宽度变化的窗口缩放（`onResize` 在宽度变化后做 160ms 尾随去抖）、运行中切换到减少动效，以及 Reveal 自己的初始化或帧循环致命异常。新版 `onScroll` 只同步覆盖层与辅助线，不再中断 Reveal，也不会取消头像。单个文字/卡片任务抛错由上游 `runWorker` 捕获、warning 后结算该任务，不会调用 `stop()`；独立头像仍会自行播完并恢复，若模块自身渲染异常则由模块恢复并取消。若要求“任何单个任务报错都立刻中断头像”，需要在 `runWorker` 的错误处理中额外调用 `finishAvatar()`，目前没有这样做。模块本身也监听减少动效的变化并会 `finish()`，两层都是幂等的。若脚本不存在或没有 SVG，`startAvatar` 直接返回；若 `draw()` 抛错，Reveal 的 `try/catch` 会吞掉并只打一条 warning，同时把 `avatar` 置空；文字揭示与页面布局不受影响。

直接复用模块（不在首页）时，最小用法：

```js
const svg = document.querySelector('#my-inline-svg');
const drawing = globalThis.CvoocSvgDraw?.draw(svg, { autoplay: false });
drawing?.play();
// 在路由切换、关闭弹窗或停止使用时：drawing?.finish() 或 drawing?.cancel()。
```

## 6. 边界与限制

- **只看矢量图元，不做像素分析。** 位图、`<img>`、Canvas、只含 `<use>`/`<text>` 而无几何的可视项不会变成描线动画。用 `<use>` 引用的图形不会被展开细描，只有整体淡入资格；没有可见的几何可描时整张 SVG 保持静态。
- **自动轮廓是原几何描边，不是手绘级线稿。** 对复杂 fill-rule、镂空、大量子路径、重叠透明形状，线稿只是同形状的外形/边界；填充阶段可能短暂出现半透明重影、提前露出的内轮廓或不是美术所预期的绘制次序。这是自动路线的固有折中。可给不想被自动重排的装饰节点/分组加 `data-cvooc-svg-skip`，让它保持静态（模块不改变它）；全被跳过则没有可描图元，直接静态降级。没有按语义自定义顺序的选项。
- **浏览器的几何与绘制规则优先。** 渐变、pattern、mask、clipPath、evenodd、继承、CSS 变量、各类 transform 仍由浏览器渲染；模块只从计算样式决定原笔迹与填充并操作描边/透明度。它不会为遮罩后的可见轮廓重建几何，也不保证各种非均匀 transform 下临时描边的宽度/位置符合视觉预期。画面到底多像手绘仍取决于新 SVG 自身的几何。
- **一个 `<path>` 的多子路径并行。** 不会为了“一笔一笔”而拆原路径；长复合路径的绘制跨度由整条长度决定。
- **只测了当前环境。** 2026-12-16 使用无头 Chrome 158、临时静态站点、Hugo 0.150.1+extended。未验证 Safari、Firefox、真实触屏硬件或线上部署；没有为旧浏览器加 polyfill（构建目标 ES2022）。CSS 动画或其它脚本同时写同一 SVG 的描边/透明度不在此模块协调范围。
- **不保证语义效果，但保证可逆性。** 对任意合法内联矢量 SVG，能保证的是只改列入计划的可视图元、可取消、可恢复原 `style`；是否能得到令人满意的线稿/填色节奏取决于图本身。

## 7. 验收记录

以下均在临时目录生成副本、用本地 Chrome 与静态构建实测；仓库中的头像文件没有为测试改动。`no-script` 表示在 CDP 禁用脚本的同一构建页，用作完整静态外观对照。

| 场景 | 结果 |
| --- | --- |
| 生产构建（`hugo --minify --environment=production`） | 成功，Hugo 0.150.1+extended；首页含压缩、指纹、SRI 的模块脚本，其他页面不引用。 |
| 原头像正常揭示 | 渐变的空底 → 头/脸/眼镜和头发线稿 → 完整线稿 → 肤色脸颈 → 黑发眼睛、耳饰 → 紫色连帽衫 → 完整原图。最终 SVG 的 `outerHTML` 与 `no-script` 逐字节相同；没有残留 dash、fill-opacity 或新增节点，保留的 2 个带原始 `style` 子元素是原有 mask/mix-blend。框大小与静态一致。 |
| 首屏时序 | 合并上游新版 Reveal 后，在同机无头 Chrome 的未缓存本地生产副本上，`html.cv-rv-ready` 且 hero 解除 `.cv-rv-wait` 的标记约在 0.37–0.47 秒（数次单独加载的波动），头像在同一个 5ms 轮询周期内开始；这是观测记录，不是正式性能基准。配置的 4200ms 结束后，从观测到启动到观测到临时样式清空约 4.18 秒；此时 Reveal 仍可保持 `hero cv-rv-unit` 与 `html.cv-rv-live cv-rv-ready`，再等约 0.75 秒 hero 的 `cv-rv-unit` 已清空、页面类仍在。头像不占任务池，也不拖住 Reveal 的结束。 |
| 滚动（新版 Reveal 不中断） | 动画进行中（21 条 dash、13 条 fill-opacity 均处于活动）滚到 600px；约 0.85 秒后两类临时样式仍在、描边偏移继续变化。随后头像在自身约 4.2 秒计时结束时停止（另一次单独运行为 4198ms），SVG/figure 与静态逐字节相同，无异常/警告。上游新版 Reveal 的滚动只同步覆盖层，不再停止页面动画或要求头像提前收尾。 |
| 宽度缩放中断 | 动画中从 1280×900 视口切到 1100×820；从发送切换命令到 Reveal 清掉样式与类、头像恢复规范 DOM 约 190ms（包含 160ms 去抖窗口）；随后再等 0.9 秒仍稳定，没有迟到帧或重播，无异常/警告。 |
| 运行中减少动效 | 在活动步骤切到 `prefers-reduced-motion: reduce`；约 55ms 内清 Reveal 样式与类、头像恢复规范 DOM；等待后不会重播，开关改回并再等 0.5 秒也不重播，无异常/警告。 |
| 缺少引擎脚本 | CDP 拦截新模块请求后，Reveal 仍正常释放 hero 并完成页面清理，头像从头到尾保持规范静态 DOM，没有 dash 或填充淡入；无异常/警告。 |
| 390×844 移动视口 | 合并后重测：头像与静态均为 `x=20, y=109, 128×128`，`svg` 填满容器、圆形裁切，`grid-column:1`，滚动宽度 390 无横向溢出；中途帧可见，结束 SVG 与静态逐字节相同、hero 类已清空，无异常/警告。仅视口仿真，不是实体触屏测试。 |

**替换 SVG 的通用性验证**（临时目录分别替换头像文件后重建，不改 JS/CSS；四张样例均非现头像）：

| 替换样例 | 表现 |
| --- | --- |
| 仅填充的矢量图（5 个几何/其中 4 个纯填充） | 作为 `figure` 内联；先出现自动轮廓并延时上色，阶段采样确认描线未结束时 fill-opacity 仍为 0，之后逐个从 0 增到 1；末段合成描边淡出，结束后与替换前 SVG 逐字节一致。截图确认终帧是原纯色图，没有额外的永久深色轮廓。 |
| 只有原生描边的线稿（6 个带 stroke 的图元） | 只沿原生描边逐笔显示，自动轮廓 0、填色步骤 0；结束后完整恢复，无多余着色。 |
| 只有 `<text>`、没有可描几何 | 仍会内联并加载模块，但 `draw()` 返回 `null`；SVG 从头到尾不改，Reveal 仍完成首屏。 |
| 含有 `<script>` 的 SVG 副本 | 模板拒绝内联，保留原 `<img>`；图像正常加载、Reveal 完成；脚本在 `img` 上下文没有执行（探针未定义），无警告/异常。 |

通用性验证与中断/移动端均为一次性临时验收脚本，未把浏览器或测试工具写入项目依赖；本仓库仍没有测试套件。合并上游新版 Reveal 后，用同一组临时样例源重新构建四张替换图并重跑（模块与 Reveal 的指纹哈希与主构建一致），12 项断言通过。这组改动共 6 个文件：新增模块与本篇文档，加上首页模板、样式、head 和 Reveal 的接入。
