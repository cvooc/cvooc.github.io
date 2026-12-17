/*!
 * cvooc-reveal.js — a zero-dependency, single-file reveal choreography.
 * Behavioural clean-room implementation. The stylesheet is injected below.
 */
(() => {
  "use strict";

  const doc = document;
  const html = doc.documentElement;
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const HAS_HIGHLIGHT = typeof CSS !== "undefined" && !!CSS.highlights && typeof Highlight === "function";
  if (motion.matches || !HAS_HIGHLIGHT || typeof IntersectionObserver !== "function") return;

  const POOL_SIZE = 20;
  // A body worker owns at most one Highlight slot while its task is painting.
  const SLOT_COUNT = POOL_SIZE;
  const FONT_WAIT = 1000;
  const HEADING_START = 18;
  const HEADING_DRAFT_RATIO = .72;
  const CANCEL = Symbol("cancel");
  const AVATAR_DRAW_MS = 4200;

  const PALETTE = [
    "#3b6fd4", "#d34f4b", "#2b9468", "#c28a22", "#7757d6", "#c85da1",
    "#bd6337", "#2b7d78", "#4355b8", "#7a862c", "#9c4961"
  ];
  const NAMES = ["lin", "mio", "kai", "sol", "yun", "ada", "ren", "leo", "ivo", "nia", "ray", "bo", "zhi", "ani", "dee", "emi", "gus", "ida", "jon", "kai"];
  const ICONS = {
    arrow: '<path d="M9 1.6 15.2 14.7 9.7 11.8 6.1 16.4Z" fill="var(--c)" stroke="#17171a" stroke-width="1.15" stroke-linejoin="round"/>',
    ibeam: '<path d="M5 2.5h8M9 2.5v13M5 15.5h8" fill="none" stroke="var(--c)" stroke-width="1.7" stroke-linecap="round"/>',
    measure: '<path d="M4 14 14 4M4 14h4M4 14v-4M14 4h-4M14 4v4" fill="none" stroke="var(--c)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
    cross: '<path d="M9 2v14M2 9h14" fill="none" stroke="var(--c)" stroke-width="1.7" stroke-linecap="round"/>',
    ew: '<path d="M2 9h14M2 9l3-3M2 9l3 3M16 9l-3-3M16 9l-3 3" fill="none" stroke="var(--c)" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
    ns: '<path d="M9 2v14M9 2l-3 3M9 2l3 3M9 16l-3-3M9 16l3-3" fill="none" stroke="var(--c)" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>'
  };
  const TOOL = { arrow: [9, 2.4], ibeam: [9, 9], measure: [9, 9], cross: [9, 9], ew: [9, 9], ns: [9, 9] };
  const HIGHLIGHT_RULE = Array.from({ length: SLOT_COUNT }, (_, i) => "::highlight(cv-rv-t" + i + ")").join(",") + " { color: transparent; }";

  const CSS_TEXT = [
    "@media screen {",
    "  html.cv-rv-live:not(.cv-rv-ready) main > * { visibility: hidden !important; }",
    "  html.cv-rv-live .cv-rv-wait,",
    "  html.cv-rv-live .cv-rv-pending { visibility: hidden !important; }",
    "  html.cv-rv-live .cv-rv-surface-pending { background-color: transparent !important; background-image: none !important; border-color: transparent !important; box-shadow: none !important; }",
    "}",
    HIGHLIGHT_RULE,
    ".cv-rv-layer { position: fixed; inset: 0; z-index: 80; overflow: hidden; overflow: clip; pointer-events: none; user-select: none; -webkit-user-select: none; }",
    ".cv-rv-plane { position: absolute; left: 0; top: 0; width: 0; height: 0; will-change: transform; }",
    ".cv-rv-hand, .cv-rv-box, .cv-rv-dim, .cv-rv-caret, .cv-rv-rule, .cv-rv-card, .cv-rv-guide, .cv-rv-nav-pill, .cv-rv-chrome-text { position: absolute; left: 0; top: 0; }",
    ".cv-rv-hand { z-index: 2; width: 18px; height: 18px; will-change: transform; }",
    ".cv-rv-hand svg { display: block; width: 18px; height: 18px; overflow: visible; filter: drop-shadow(0 2px 2px rgb(0 0 0 / .28)); }",
    ".cv-rv-tag { position: absolute; left: 15px; top: 12px; padding: 2px 5px; border-radius: 4px; background: var(--c); color: #fff; font: 600 9px/1.2 ui-monospace, Consolas, monospace; letter-spacing: .02em; white-space: nowrap; opacity: 0; will-change: opacity; }",
    ".cv-rv-box { --c: #1686e8; z-index: 1; border: 1.4px solid var(--c); background: color-mix(in srgb, var(--c) 6%, transparent); box-sizing: border-box; }",
    ".cv-rv-box > i { position: absolute; width: 6px; height: 6px; background: var(--bg, #faf9f7); border: 1.4px solid var(--c); box-sizing: border-box; }",
    ".cv-rv-box > i:nth-child(1) { left: -4px; top: -4px; } .cv-rv-box > i:nth-child(2) { right: -4px; top: -4px; }",
    ".cv-rv-box > i:nth-child(3) { left: -4px; bottom: -4px; } .cv-rv-box > i:nth-child(4) { right: -4px; bottom: -4px; }",
    ".cv-rv-dim { left: 50%; top: calc(100% + 6px); transform: translateX(-50%); display: block; padding: 2px 6px; border-radius: 4px; background: var(--c); color: #fff; font: 600 10px/1.2 ui-monospace, Consolas, monospace; white-space: nowrap; }",
    ".cv-rv-caret { z-index: 1; width: 2px; border-radius: 2px; background: var(--c); will-change: transform; }",
    ".cv-rv-rule { z-index: 0; height: 2px; border-radius: 2px; background: var(--accent, #e56b31); will-change: width; }",
    ".cv-rv-card { z-index: 0; box-sizing: border-box; will-change: transform, width, height, opacity; }",
    ".cv-rv-nav-pill { z-index: 0; box-sizing: border-box; will-change: width, height; }",
    ".cv-rv-chrome-text { z-index: 1; display: block; margin: 0; padding: 0; white-space: pre; }",
    ".cv-rv-guide { z-index: 0; background: #f24822; opacity: 0; will-change: transform, opacity; }",
    ".cv-rv-guide-v { width: 1px; height: 20000px; }",
    ".cv-rv-guide-h { width: 20000px; height: 1px; }",
    ".cv-rv-guide-v::before { content: ''; position: absolute; left: -3px; top: 0; width: 7px; height: 1px; background: #f24822; box-shadow: 0 8px 0 #f24822, 0 16px 0 #f24822; }",
    ".cv-rv-guide-h::before { content: ''; position: absolute; left: 0; top: -3px; width: 1px; height: 7px; background: #f24822; box-shadow: 8px 0 0 #f24822, 16px 0 0 #f24822; }"
  ].join("\n");

  const style = doc.createElement("style");
  style.id = "cv-rv-style";
  style.textContent = CSS_TEXT;
  (doc.head || html).append(style);
  html.classList.add("cv-rv-live");

  let stopped = false, initialized = false, running = false;
  let rafId = 0, prevNow = 0, clock = 0;
  let layer = null, overlay = null, io = null, fontTimer = 0, resizeTimer = 0, serial = 0, lastWidth = innerWidth;
  let chrome = null, guideState = null, surfaces = [];
  let contentRoot = null, contentObserver = null;
  let units = [], candidates = [], queue = [], swarm = null;
  let avatar = null;
  const timers = new Set(), tweens = new Set(), actors = new Set(), tokens = new Set();
  const slots = new Array(SLOT_COUNT).fill(false);
  const unitByEl = new WeakMap();
  const candidateByEl = new WeakMap();
  const surfaceByEl = new WeakMap();

  const linear = p => p;
  const easeOut = p => 1 - Math.pow(1 - p, 3);
  const easeInOut = p => p < .5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  // Per-load variation keeps workers from moving in lockstep. Keep ranges
  // bounded so a slow pass still settles promptly and pool limits hold.
  const between = (min, max) => min + Math.random() * (max - min);
  const pace = (seconds, spread = .18) => seconds * between(1 - spread, 1 + spread);
  const guard = token => { if (stopped || token.dead) throw CANCEL; };

  function makeToken() {
    const token = { dead: false, timers: new Set(), tweens: new Set() };
    tokens.add(token);
    return token;
  }

  function cancelToken(token) {
    if (!token || token.dead) return;
    token.dead = true;
    tokens.delete(token);
    for (const timer of [...token.timers]) timer.resolve();
    token.timers.clear();
    for (const tw of [...token.tweens]) {
      if (tw.dead) continue;
      tw.dead = true;
      tweens.delete(tw);
      tw.resolve();
    }
    token.tweens.clear();
  }

  function sleep(seconds, token) {
    return new Promise(resolve => {
      if (stopped || (token && token.dead)) return resolve();
      const timer = {
        at: clock + Math.max(0, seconds),
        resolve: () => { timers.delete(timer); if (token) token.timers.delete(timer); resolve(); }
      };
      timers.add(timer);
      if (token) token.timers.add(timer);
      ensureLoop();
    });
  }

  function tween(seconds, fn, token, easing = linear) {
    return new Promise(resolve => {
      if (stopped || (token && token.dead)) return resolve();
      const tw = {
        start: clock, dur: Math.max(.001, seconds), fn, easing, dead: false,
        resolve: () => { tweens.delete(tw); if (token) token.tweens.delete(tw); resolve(); }
      };
      tweens.add(tw);
      if (token) token.tweens.add(tw);
      ensureLoop();
    });
  }

  function ensureLoop() {
    if (stopped || running || doc.hidden || !(timers.size || tweens.size)) return;
    running = true;
    prevNow = performance.now();
    rafId = requestAnimationFrame(frame);
  }

  function frame(now) {
    rafId = 0;
    try {
      if (stopped) { running = false; return; }
      if (doc.hidden) { running = false; return; }
      const dt = Math.min(.05, Math.max(0, (now - prevNow) / 1000));
      prevNow = now;
      clock += dt;
      if (timers.size) {
        for (const timer of [...timers]) if (timer.at <= clock) timer.resolve();
      }
      if (tweens.size) {
        for (const tw of [...tweens]) {
          if (tw.dead) continue;
          const raw = Math.min(1, (clock - tw.start) / tw.dur);
          tw.fn(tw.easing(raw), raw);
          if (raw >= 1) { tw.dead = true; tw.resolve(); }
        }
      }
      for (const a of actors) tickActor(a, dt);
      // A heading changing its font-size or line-height can reflow every block
      // on the page. Re-read the live boxes and caret anchors after every frame's
      // tweens so none of the overlays is left at a pre-reflow position.
      syncTaskLayouts();
      for (const surface of surfaces) if (surface.ghost) syncSurfaceGhost(surface);
      if (!stopped && (timers.size || tweens.size)) {
        rafId = requestAnimationFrame(frame);
      } else running = false;
    } catch (error) {
      console.warn("[cvooc-reveal]", error);
      stop();
    }
  }

  function acquireSlot() {
    for (let i = 0; i < SLOT_COUNT; i++) if (!slots[i]) { slots[i] = true; return i; }
    return -1;
  }

  function releaseSlot(slot) {
    if (slot < 0) return;
    slots[slot] = false;
    CSS.highlights.delete("cv-rv-t" + slot);
  }

  function overlayNode(node) {
    if (!overlay || !overlay.isConnected) {
      layer = doc.createElement("div");
      layer.className = "cv-rv-layer";
      layer.setAttribute("aria-hidden", "true");
      overlay = doc.createElement("div");
      overlay.className = "cv-rv-plane";
      layer.append(overlay);
      doc.body.append(layer);
      syncPlane();
    }
    overlay.append(node);
    return node;
  }

  function dropOverlay() {
    if (overlay && !overlay.childElementCount) { layer.remove(); layer = null; overlay = null; }
  }

  function syncPlane() {
    if (overlay) overlay.style.transform = "translate3d(" + (-scrollX) + "px," + (-scrollY) + "px,0)";
  }

  function tickActor(a, dt) {
    let changed = false;
    if (a.press > 0) { a.press = Math.max(0, a.press - dt * 8); changed = true; }
    if (a.shape === "arrow" && !a.removed) {
      const diff = ((a.targetAngle - a.angle + 540) % 360) - 180;
      if (Math.abs(diff) > .15) { a.angle += diff * Math.min(1, dt * 12); changed = true; }
    }
    if (changed) drawActor(a);
  }

  function drawActor(a) {
    if (!a || a.removed) return;
    a.el.style.transform = "translate3d(" + (a.x - a.ox) + "px," + (a.y - a.oy) + "px,0)";
    a.art.style.transform = "rotate(" + (a.shape === "arrow" ? a.angle : 0) + "deg) scale(" + (1 - a.press * .12) + ")";
    a.tag.style.opacity = a.press > .12 ? "1" : "0";
  }

  function setTool(a, shape) {
    if (!ICONS[shape] || a.shape === shape) return;
    a.shape = shape;
    a.ox = TOOL[shape][0]; a.oy = TOOL[shape][1];
    a.art.innerHTML = ICONS[shape];
    a.art.style.transformOrigin = a.ox + "px " + a.oy + "px";
    drawActor(a);
  }

  function createActor(owner, x, y, shape = "arrow") {
    const n = serial++;
    const a = {
      owner, x, y, shape, ox: 9, oy: 9, angle: 0, targetAngle: 0, press: 0,
      tempo: between(.74, 1.34),
      phase: "", exitTok: null, removed: false,
      color: PALETTE[n % PALETTE.length], name: NAMES[n % NAMES.length]
    };
    const el = doc.createElement("div");
    el.className = "cv-rv-hand";
    el.style.setProperty("--c", a.color);
    el.innerHTML = '<svg viewBox="0 0 18 18" aria-hidden="true"></svg><span class="cv-rv-tag"></span>';
    a.el = el; a.art = el.firstChild; a.tag = el.lastChild;
    a.tag.textContent = a.name;
    actors.add(a); owner.actors.add(a);
    overlayNode(el);
    a.shape = "";
    setTool(a, shape);
    drawActor(a);
    return a;
  }

  function removeActor(a) {
    if (!a || a.removed) return;
    a.removed = true;
    a.el.remove();
    actors.delete(a);
    if (a.owner) a.owner.actors.delete(a);
    dropOverlay();
  }

  async function moveActor(token, a, x, y, duration, bend) {
    guard(token);
    const sx = a.x, sy = a.y, dx = x - sx, dy = y - sy, dist = Math.hypot(dx, dy);
    if (dist < .5) { a.x = x; a.y = y; drawActor(a); return; }
    if (duration == null) duration = clamp(.16 + Math.sqrt(dist) * .016, .2, .7);
    if (bend == null) bend = (Math.random() < .5 ? -1 : 1) * (.045 + Math.random() * .13) * Math.min(dist, 650);
    const nx = -dy / dist, ny = dx / dist;
    const cx = (sx + x) / 2 + nx * bend, cy = (sy + y) / 2 + ny * bend;
    if (a.shape === "arrow") a.targetAngle = Math.atan2(dy, dx) * 180 / Math.PI + 90;
    await tween(Math.max(.055, duration / (a.tempo || 1)), p => {
      const q = 1 - p;
      a.x = q * q * sx + 2 * q * p * cx + p * p * x;
      a.y = q * q * sy + 2 * q * p * cy + p * p * y;
      drawActor(a);
    }, token, easeInOut);
    guard(token);
    a.x = x; a.y = y; drawActor(a);
  }

  async function exitActor(a, token) {
    const W = innerWidth, H = innerHeight, sx = scrollX, sy = scrollY;
    const vx = a.x - sx, vy = a.y - sy;
    const exits = [
      { d: vx, x: sx - 46, y: a.y }, { d: W - vx, x: sx + W + 46, y: a.y },
      { d: vy, x: a.x, y: sy - 46 }, { d: H - vy, x: a.x, y: sy + H + 46 }
    ].sort((p, q) => p.d - q.d);
    const e = exits[0];
    const dist = Math.hypot(e.x - a.x, e.y - a.y);
    await moveActor(token, a, e.x, e.y, clamp(.18 + Math.sqrt(dist) * .012, .22, .6));
  }

  async function leaveAsync(a) {
    if (a.phase === "leaving" || a.phase === "dead" || a.removed) return;
    a.phase = "leaving";
    const token = makeToken();
    a.exitTok = token;
    try { setTool(a, "arrow"); await exitActor(a, token); }
    catch (error) { if (error !== CANCEL && !stopped) console.warn("[cvooc-reveal]", error); }
    finally {
      if (a.exitTok === token) a.exitTok = null;
      if (!token.dead) cancelToken(token);
      if (!stopped && actors.has(a)) removeActor(a);
      a.phase = "dead";
    }
  }

  function edgeStart(tx, ty) {
    const W = innerWidth, H = innerHeight, ox = scrollX, oy = scrollY;
    const x = tx - ox, y = ty - oy;
    const d = [Math.max(0, x), Math.max(0, W - x), Math.max(0, y), Math.max(0, H - y)];
    // Prefer the nearest edge but let neighbouring approaches compete, so
    // equally positioned rows do not always receive cursors from one side.
    const weights = d.map(v => Math.exp(-v / Math.max(180, Math.min(W, H) * .48)));
    let pick = Math.random() * weights.reduce((sum, v) => sum + v, 0), side = 0;
    while (side < 3 && pick > weights[side]) { pick -= weights[side]; side++; }
    const inset = between(22, 64), sx = between(-.18, .18) * W, sy = between(-.2, .2) * H;
    if (side === 0) return [ox - inset, oy + clamp(y + sy, 16, H - 16)];
    if (side === 1) return [ox + W + inset, oy + clamp(y + sy, 16, H - 16)];
    if (side === 2) return [ox + clamp(x + sx, 16, W - 16), oy - inset];
    return [ox + clamp(x + sx, 16, W - 16), oy + H + inset];
  }

  let segmenter = null;
  try { if (typeof Intl !== "undefined" && Intl.Segmenter) segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" }); } catch (_) {}

  const SKIP_SELECTOR = "pre,code,kbd,samp,script,style,noscript,textarea,select,button,[hidden],[aria-hidden='true'],.copy,#comments,[data-cv-reveal='off']";
  // Tag clouds are direct anchors in a flex container rather than semantic
  // list items. Each pill reveals as one task so its name and count share a
  // box and typing stream without changing the markup or click behaviour.
  // Memo metadata joins the same text stream while its article stays a card.
  const BLOCK_SELECTOR = "h1,h2,h3,h4,p,li,figcaption,.tag-card,.memo-meta";
  const SURFACE_SELECTOR = "div,article,aside,ul,ol,li,dl,blockquote";

  function addTextPiece(node, pieces, units) {
    const text = node.nodeValue, gs = [];
    if (segmenter) {
      for (const s of segmenter.segment(text)) gs.push([s.index, s.segment.length, s.segment]);
    } else {
      let i = 0;
      for (const ch of Array.from(text)) { gs.push([i, ch.length, ch]); i += ch.length; }
    }
    if (!gs.length) return;
    pieces.push({ node, gs });
    for (const g of gs) units.push({ node, start: g[0], len: g[1], ch: g[2] });
  }

  function textPieces(el) {
    const walker = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        const parent = node.parentElement;
        if (!parent || parent.closest(SKIP_SELECTOR)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    const pieces = [], units = [];
    let node;
    while ((node = walker.nextNode())) addTextPiece(node, pieces, units);
    return { pieces, units };
  }

  // Syntax highlighting splits a code block into hundreds of text nodes. Treat
  // all of them, including indentation and newlines, as one typing stream so
  // the reveal does not wait for (or fight with) a cursor per token.
  function codePieces(el) {
    const walker = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const parent = node.parentElement;
        if (!node.nodeValue || !parent) return NodeFilter.FILTER_REJECT;
        if (parent.closest(".copy,button,script,style,noscript,textarea,select,[hidden],[aria-hidden='true'],[data-cv-reveal='off']")) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    const pieces = [], units = [];
    let node;
    while ((node = walker.nextNode())) addTextPiece(node, pieces, units);
    return { pieces, units };
  }

  function rangesFor(pieces, count) {
    const ranges = [];
    let left = count;
    for (const piece of pieces) {
      const len = piece.gs.length;
      if (left >= len) { left -= len; continue; }
      const range = doc.createRange();
      range.setStart(piece.node, piece.gs[left][0]);
      range.setEnd(piece.node, piece.node.length);
      ranges.push(range);
      left = 0;
    }
    return ranges;
  }

  function isLaidOut(el) {
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1;
  }

  function discoverTasks(root) {
    const found = [];
    const inScope = selector => {
      const list = [...root.querySelectorAll(selector)];
      if (root.nodeType === 1 && root.matches(selector)) list.unshift(root);
      return list;
    };
    for (const el of inScope(BLOCK_SELECTOR)) {
      if (el.closest(SKIP_SELECTOR) || el.querySelector(BLOCK_SELECTOR)) continue;
      let targets = [el];
      if (el.tagName === "LI") {
        const directText = [...el.childNodes].some(n => n.nodeType === 3 && n.nodeValue.trim());
        if (!directText) {
          const kids = [...el.children].filter(k => !k.matches(SKIP_SELECTOR) && k.textContent.trim());
          if (kids.length) targets = kids;
        }
      }
      for (const target of targets) {
        if (target.closest(SKIP_SELECTOR) || !isLaidOut(target)) continue;
        const data = textPieces(target);
        if (!data.units.length) continue;
        found.push({ el: target, kind: "text", pieces: data.pieces, units: data.units, total: data.units.length });
      }
    }
    for (const el of inScope("pre")) {
      if (el.closest("[data-cv-reveal='off'],#comments,[hidden],[aria-hidden='true'],button,script,style,noscript,textarea,select,kbd,samp,code")) continue;
      if (!isLaidOut(el)) continue;
      const data = codePieces(el);
      if (!data.units.length) continue;
      found.push({ el, kind: "code", pieces: data.pieces, units: data.units, total: data.units.length });
    }
    const textEls = found.map(t => t.el);
    for (const el of inScope("img")) {
      if (el.closest(SKIP_SELECTOR) || !isLaidOut(el)) continue;
      if (textEls.some(t => t === el || t.contains(el))) continue;
      found.push({ el, kind: "image", pieces: [], units: [], total: 0 });
    }
    found.sort((a, b) => a.el === b.el ? 0 : (a.el.compareDocumentPosition(b.el) & 4 ? -1 : 1));
    return found;
  }

  function rectOfUnit(u) {
    const range = doc.createRange();
    range.setStart(u.node, u.start);
    range.setEnd(u.node, u.start + u.len);
    return range.getBoundingClientRect();
  }

  function isDisplayHeading(el) {
    return el.matches("h1,h2,h3,h4");
  }

  // All special paint routines work in document coordinates. The overlay plane
  // is translated by scroll, so a drag and later scrolling cannot pull the
  // frame away from the glyphs it belongs to.
  function docRect(r) {
    return { left: r.left + scrollX, top: r.top + scrollY, right: r.right + scrollX, bottom: r.bottom + scrollY, width: r.width, height: r.height };
  }

  function glyphRect(task) {
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (const u of task.units) {
      const r = rectOfUnit(u);
      if (!r.width && !r.height) continue;
      left = Math.min(left, r.left); top = Math.min(top, r.top);
      right = Math.max(right, r.right); bottom = Math.max(bottom, r.bottom);
    }
    if (!isFinite(left)) return docRect(task.el.getBoundingClientRect());
    return docRect({ left, top, right, bottom, width: right - left, height: bottom - top });
  }

  function putBox(parts, r, visible) {
    parts.box.style.transform = "translate3d(" + r.left + "px," + r.top + "px,0)";
    parts.box.style.width = Math.max(0, r.width) + "px";
    parts.box.style.height = Math.max(0, r.height) + "px";
    if (visible !== false) parts.dim.textContent = Math.round(r.width) + " × " + Math.round(r.height);
  }

  function taskRect(task) {
    // Headings measure their glyphs because a drag is a transform on the text;
    // every other box follows its element's border box in document coordinates.
    return task.role === "heading" ? glyphRect(task) : docRect(task.el.getBoundingClientRect());
  }

  function drawTaskBox(task) {
    const parts = task.box;
    if (!parts) return null;
    const r = taskRect(task), p = task.boxP;
    const shown = p >= 1 ? r : { left: r.left, top: r.top, width: r.width * p, height: r.height * p };
    putBox(parts, shown);
    return shown;
  }

  function syncTaskLayouts() {
    for (const task of candidates) {
      if (task.settled) continue;
      if (task.box) drawTaskBox(task);
      if (task.caret && task.typeActor && task.total > 0) {
        const shown = Math.max(1, Math.min(task.total, task.shown));
        placeCaret(task.typeActor, task.caret, rectOfUnit(task.units[shown - 1]));
      }
    }
  }

  // A card can be pushed down while a heading above it grows. Keep both the
  // ghost outline and the pen attached to the card's live document rectangle.
  function syncSurfaceGhost(surface) {
    if (!surface.ghost) return null;
    const r = docRect(surface.el.getBoundingClientRect());
    const p = surface.ghostP;
    const w = r.width * p, h = r.height * p;
    surface.ghost.style.transform = "translate3d(" + r.left + "px," + r.top + "px,0)";
    surface.ghost.style.width = w + "px"; surface.ghost.style.height = h + "px";
    const dim = surface.ghost.firstChild;
    if (dim) dim.textContent = Math.round(w) + " \u00d7 " + Math.round(h);
    if (surface.actor && p > 0) {
      surface.actor.x = r.left + w; surface.actor.y = r.top + h;
      drawActor(surface.actor);
    }
    return r;
  }

  function restoreTaskStyle(task) {
    if (!task.styleDirty) return;
    if (task.origStyle == null) task.el.removeAttribute("style");
    else task.el.setAttribute("style", task.origStyle);
    task.styleDirty = false;
  }

  function saveTaskStyle(task) {
    if (task.styleDirty || task.styleSaved) return;
    task.origStyle = task.el.getAttribute("style");
    task.styleSaved = true;
    task.styleDirty = true;
  }

  // The avatar is an optional enhancement: no module or traceable SVG keeps the original picture.
  function startAvatar(unit) {
    if (stopped || avatar) return;
    const engine = globalThis.CvoocSvgDraw;
    if (!engine || typeof engine.draw !== "function") return;
    const svg = unit.el.querySelector(".avatar svg");
    if (!svg) return;
    try {
      avatar = engine.draw(svg, { duration: AVATAR_DRAW_MS });
    } catch (error) {
      avatar = null;
      console.warn("[cvooc-reveal]", error);
    }
  }

  function finishAvatar() {
    if (!avatar) return;
    const drawing = avatar;
    avatar = null;
    try { drawing.finish(); }
    catch (error) { console.warn("[cvooc-reveal]", error); }
  }

  function revealUnit(unit) {
    if (!unit || unit.revealed) return;
    unit.revealed = true;
    unit.el.classList.remove("cv-rv-wait");
    startAvatar(unit);
  }

  function taskNode(task, cls) {
    const node = doc.createElement("div");
    node.className = cls;
    overlayNode(node);
    task.nodes.add(node);
    return node;
  }

  function settleTask(task) {
    if (task.settled) return;
    task.settled = true;
    if (task.slot >= 0) { releaseSlot(task.slot); task.slot = -1; }
    task.box = null; task.boxP = 0; task.caret = null; task.typeActor = null; task.shown = 0;
    for (const node of task.nodes) node.remove();
    task.nodes.clear();
    for (const animation of task.animations) { try { animation.cancel(); } catch (_) {} }
    task.animations.clear();
    restoreTaskStyle(task);
    task.el.classList.remove("cv-rv-pending");
    revealUnit(task.unit);
    task.state = "done";
    if (task.unit) {
      task.unit.remaining--;
      if (task.unit.remaining <= 0) task.unit.el.classList.remove("cv-rv-unit", "cv-rv-wait");
      refreshGuides();
    }
    dropOverlay();
  }

  function applyMask(task, count) {
    if (count >= task.total) CSS.highlights.delete(task.name);
    else CSS.highlights.set(task.name, new Highlight(...rangesFor(task.pieces, count)));
  }

  function placeCaret(actor, caret, rect) {
    if (!rect || (!rect.width && !rect.height)) return;
    const x = rect.right + scrollX, y = rect.top + scrollY;
    actor.x = x + 1; actor.y = y + rect.height * .55;
    caret.style.transform = "translate3d(" + x + "px," + y + "px,0)";
    caret.style.height = Math.max(1, rect.height) + "px";
    drawActor(actor);
  }

  function typeTask(token, actor, task, caret) {
    task.caret = caret; task.typeActor = actor; task.shown = 1;
    applyMask(task, 1);
    placeCaret(actor, caret, rectOfUnit(task.units[0]));
    const duration = clamp((.9 + task.total * .028) * between(.78, 1.24) / Math.sqrt(actor.tempo || 1), .72, 3.05);
    return tween(duration, p => {
      const count = Math.min(task.total, Math.max(1, Math.ceil(p * task.total)));
      if (count === task.shown) return;
      task.shown = count;
      applyMask(task, count);
      placeCaret(actor, caret, rectOfUnit(task.units[count - 1]));
    }, token);
  }

  function makeBox(task) {
    const box = taskNode(task, "cv-rv-box");
    box.innerHTML = '<i></i><i></i><i></i><i></i><b class="cv-rv-dim"></b>';
    const dim = box.lastChild;
    const r = taskRect(task);
    if (r.top + r.height > scrollY + innerHeight - 40) { dim.style.top = "auto"; dim.style.bottom = "calc(100% + 6px)"; }
    const parts = { box, dim };
    task.box = parts; task.boxP = 0;
    drawTaskBox(task);
    return parts;
  }

  function growBox(token, task, actor) {
    return tween(pace(.34, .2) / Math.sqrt(actor?.tempo || 1), p => {
      task.boxP = p; drawTaskBox(task);
    }, token, easeOut).then(() => {
      if (!task.box) return;
      task.boxP = 1; drawTaskBox(task);
    });
  }

  async function paintTask(token, actor, task) {
    guard(token);
    // Workers pause for different amounts before taking their next box. The
    // actor is already off-screen for its first task, so this also staggers
    // first entries instead of releasing every cursor at once.
    await sleep(between(.02, .58) / (actor.tempo || 1), token); guard(token);
    if (task.role === "heading") return paintHeading(token, actor, task);
    const el = task.el;
    const textual = task.kind !== "image";
    const first = textual ? rectOfUnit(task.units[0]) : null;
    const er = el.getBoundingClientRect();
    const tx = (textual ? first.left + 1 : er.left + er.width * .5) + scrollX;
    const ty = (textual ? first.top + first.height * .55 : er.top + er.height * .5) + scrollY;
    await moveActor(token, actor, tx, ty);
    guard(token);
    actor.press = 1; drawActor(actor);
    setTool(actor, textual ? "ibeam" : "measure");
    const slot = acquireSlot();
    if (slot < 0) { revealUnit(task.unit); el.classList.remove("cv-rv-pending"); return; }
    task.slot = slot; task.name = "cv-rv-t" + slot;
    if (textual) {
      CSS.highlights.set(task.name, new Highlight(...rangesFor(task.pieces, 0)));
      revealUnit(task.unit);
      el.classList.remove("cv-rv-pending");
      const caret = taskNode(task, "cv-rv-caret");
      caret.style.setProperty("--c", actor.color);
      const parts = makeBox(task);
      const growth = growBox(token, task, actor);
      const typing = typeTask(token, actor, task, caret);
      await Promise.all([growth, typing]);
      guard(token);
      applyMask(task, task.total);
      await tween(pace(.16, .22), p => { parts.box.style.opacity = String(1 - p); }, token);
    } else {
      if (el.animate) {
        try {
          const animation = el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 520, easing: "cubic-bezier(.2,.7,.2,1)" });
          task.animations.add(animation);
        } catch (_) {}
      }
      revealUnit(task.unit);
      el.classList.remove("cv-rv-pending");
      const parts = makeBox(task);
      await Promise.all([growBox(token, task, actor), tween(pace(.68, .22) / Math.sqrt(actor.tempo || 1), () => {}, token)]);
      guard(token);
      await tween(pace(.16, .22), p => { parts.box.style.opacity = String(1 - p); }, token);
    }
  }

  function chromeTextNode() {
    const node = doc.createElement("div");
    node.className = "cv-rv-chrome-text";
    return node;
  }

  function unionRects(rects) {
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (const r of rects) {
      if (r.width < 1 || r.height < 1) continue;
      left = Math.min(left, r.left); top = Math.min(top, r.top);
      right = Math.max(right, r.right); bottom = Math.max(bottom, r.bottom);
    }
    return isFinite(left) ? { left, top, right, bottom, width: right - left, height: bottom - top } : null;
  }

  function rememberChromeStyle(ch, el) {
    if (!ch.restores.has(el)) ch.restores.set(el, el.getAttribute("style"));
  }

  function restoreChromeElement(ch, el) {
    if (!ch.restores.has(el)) return;
    const original = ch.restores.get(el);
    if (original == null) el.removeAttribute("style");
    else el.setAttribute("style", original);
    ch.restores.delete(el);
  }

  function cleanupChrome(ch) {
    if (!ch) return;
    for (const [el, original] of ch.restores) {
      if (original == null) el.removeAttribute("style"); else el.setAttribute("style", original);
    }
    ch.restores.clear();
    for (const n of ch.nodes) n.remove();
    ch.nodes.clear();
    dropOverlay();
    cancelToken(ch.token);
    for (const a of [...ch.actors]) removeActor(a);
    if (chrome === ch) chrome = null;
  }

  async function drawChromeFrame(ch, actor) {
    const token = ch.token;
    guard(token);
    const hr = docRect(ch.header.getBoundingClientRect());
    const inner = doc.querySelector(".header-inner") || ch.header;
    const ir = docRect(inner.getBoundingClientRect());
    const rule = doc.createElement("div");
    rule.className = "cv-rv-rule";
    rule.style.background = "color-mix(in srgb, var(--ink, #2b2722) 26%, transparent)";
    rule.style.height = "1.5px"; rule.style.borderRadius = "0";
    rule.style.transform = "translate3d(" + ir.left + "px," + (hr.top + hr.height - 1.5) + "px,0)";
    rule.style.width = "0px";
    overlayNode(rule); ch.nodes.add(rule);
    await moveActor(token, actor, ir.left, hr.top + hr.height - 1.5, .22);
    guard(token);
    actor.press = 1; drawActor(actor); actor.press = 0;
    await tween(pace(.48, .2) / Math.sqrt(actor.tempo || 1), p => {
      const w = ir.width * p;
      rule.style.width = w + "px";
      actor.x = ir.left + w; actor.y = hr.top + hr.height - 1.5; drawActor(actor);
    }, token, easeInOut);
    guard(token);
    await sleep(pace(.06, .36), token); guard(token);
    for (const pill of ch.pills) {
      const r = pill.rect;
      const ghost = doc.createElement("div");
      ghost.className = "cv-rv-nav-pill";
      ghost.style.width = "0px"; ghost.style.height = r.height + "px";
      ghost.style.transform = "translate3d(" + r.left + "px," + r.top + "px,0)";
      ghost.style.borderRadius = pill.radius; ghost.style.background = pill.background;
      overlayNode(ghost); ch.nodes.add(ghost);
      await moveActor(token, actor, r.left, r.top, .2); guard(token);
      setTool(actor, "cross"); actor.press = 1; drawActor(actor);
      await tween(pace(.44, .2) / Math.sqrt(actor.tempo || 1), p => {
        const w = r.width * p, h = r.height * p;
        ghost.style.width = w + "px"; ghost.style.height = h + "px";
        actor.x = r.left + w; actor.y = r.top + h; drawActor(actor);
      }, token, easeInOut);
      guard(token);
      await sleep(pace(.09, .34), token); guard(token);
      ghost.remove(); ch.nodes.delete(ghost); dropOverlay();
      restoreChromeElement(ch, pill.anchor);
      setTool(actor, "arrow");
    }
    if (ch.pills.length) await sleep(pace(.08, .34), token);
  }

  async function typeChromeLabel(ch, actor, label) {
    const token = ch.token;
    guard(token);
    await sleep(between(.03, .46), token); guard(token);
    await moveActor(token, actor, label.rect.left - 12, label.rect.top + label.rect.height * .55, .3);
    guard(token);
    setTool(actor, "ibeam"); actor.press = 1; drawActor(actor);
    const node = chromeTextNode();
    Object.assign(node.style, {
      transform: "translate3d(" + label.rect.left + "px," + label.rect.top + "px,0)",
      color: label.cs.color, fontFamily: label.cs.fontFamily, fontSize: label.cs.fontSize,
      fontWeight: label.cs.fontWeight, fontStyle: label.cs.fontStyle, letterSpacing: label.cs.letterSpacing,
      lineHeight: label.rect.height + "px"
    });
    overlayNode(node); ch.nodes.add(node);
    const chars = Array.from(label.text); let shown = -1;
    const duration = clamp((.5 + chars.length * .055) * between(.8, 1.22) / Math.sqrt(actor.tempo || 1), .5, 1.8);
    await tween(duration, p => {
      const count = Math.min(chars.length, Math.max(1, Math.ceil(p * chars.length)));
      if (count === shown) return;
      shown = count; node.textContent = chars.slice(0, count).join("");
      const t = node.firstChild; let rr = label.rect;
      if (t) {
        const range = doc.createRange(); range.setStart(t, 0); range.setEnd(t, count);
        const b = range.getBoundingClientRect();
        if (b.width || b.height) rr = { left: b.left + scrollX, top: b.top + scrollY, width: b.width, height: b.height };
      }
      actor.x = rr.left + rr.width + 1; actor.y = rr.top + rr.height * .55; drawActor(actor);
    }, token);
    guard(token);
    await sleep(.07, token); guard(token);
    node.remove(); ch.nodes.delete(node); dropOverlay();
    for (const el of label.els) restoreChromeElement(ch, el);
    actor.press = 0; drawActor(actor);
  }

  async function runChrome(ch) {
    const token = ch.token;
    try {
      await sleep(between(.025, .1), token); guard(token);
      const frame = createActor(ch, ...edgeStart(ch.header.getBoundingClientRect().left + 80, ch.header.getBoundingClientRect().top + 30), "arrow");
      await Promise.all([drawChromeFrame(ch, frame), ...ch.labels.map((label, i) => {
        const r = label.rect; const p = edgeStart(r.left + r.width * .5, r.top + r.height * .5);
        const a = createActor(ch, p[0], p[1], "arrow");
        return typeChromeLabel(ch, a, label);
      })]);
      guard(token);
      await leaveAsync(frame);
      const typers = [...ch.actors].filter(a => a !== frame);
      for (const a of typers) leaveAsync(a);
      await sleep(pace(.42, .22), token);
    } catch (error) {
      if (error !== CANCEL && !stopped) console.warn("[cvooc-reveal]", error);
    } finally {
      cleanupChrome(ch);
    }
  }

  function beginChrome() {
    if (stopped || chrome) return;
    const header = doc.querySelector("header.site-header") || doc.querySelector("header");
    if (!header || !isLaidOut(header)) return;
    const ch = { token: makeToken(), actors: new Set(), nodes: new Set(), restores: new Map(), header, labels: [], pills: [] };
    const brand = header.querySelector(".brand");
    if (brand && isLaidOut(brand)) {
      const b = brand.querySelector("b");
      const blink = brand.querySelector(".animate-blink");
      if (b && isLaidOut(b)) {
        const parts = [b, blink].filter(el => el && isLaidOut(el));
        const r = unionRects(parts.map(el => el.getBoundingClientRect()));
        if (r) ch.labels.push({ els: parts, text: parts.map(el => el.textContent).join(""), rect: docRect(r), cs: getComputedStyle(b) });
      }
    }
    for (const link of header.querySelectorAll(".nav-menu a")) {
      const span = link.querySelector("span") || link;
      if (!isLaidOut(link) || !isLaidOut(span)) continue;
      const r = span.getBoundingClientRect();
      if (r.width < 1) continue;
      const text = span.textContent.trim();
      if (text) ch.labels.push({ els: [span], text, rect: docRect(r), cs: getComputedStyle(span) });
    }
    for (const anchor of header.querySelectorAll(".nav-menu li.active > a")) {
      const r = anchor.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      const cs = getComputedStyle(anchor);
      if (isTransparentColor(cs.backgroundColor)) continue;
      ch.pills.push({ anchor, rect: docRect(r), radius: cs.borderTopLeftRadius, background: cs.backgroundColor });
    }
    chrome = ch;
    for (const label of ch.labels) for (const el of label.els) { rememberChromeStyle(ch, el); el.style.visibility = "hidden"; }
    for (const pill of ch.pills) { rememberChromeStyle(ch, pill.anchor); pill.anchor.style.backgroundColor = "transparent"; }
    runChrome(ch);
  }

  function isTransparentColor(value) {
    if (!value || value === "transparent") return true;
    return /,\s*0(?:\.0+)?\s*\)\s*$/.test(value) || /\/\s*(?:0(?:\.0+)?|0?\.0+)\s*\)\s*$/.test(value);
  }

  function describeSurface(el) {
    const cs = getComputedStyle(el);
    if (!(parseFloat(cs.borderTopLeftRadius) >= 8)) return null;
    const r = el.getBoundingClientRect();
    if (r.width < 140 || r.height < 56) return null;
    if (isTransparentColor(cs.backgroundColor) && cs.backgroundImage === "none" && cs.boxShadow === "none") return null;
    return {
      r,
      skin: {
        backgroundColor: cs.backgroundColor, borderTopWidth: cs.borderTopWidth,
        borderTopColor: cs.borderTopColor, borderTopLeftRadius: cs.borderTopLeftRadius, boxShadow: cs.boxShadow
      }
    };
  }

  function collectSurfaces(root) {
    const candidatesForSurface = [];
    for (const el of root.querySelectorAll(SURFACE_SELECTOR)) {
      if (unitByEl.has(el) || el.closest(SKIP_SELECTOR)) continue;
      const info = describeSurface(el);
      if (!info) continue;
      const kids = candidates.filter(t => el.contains(t.el) && t.el !== el);
      if (!kids.length) continue;
      candidatesForSurface.push({ el, r: info.r, skin: info.skin, tasks: kids, actors: new Set(), started: false, done: false, ghost: null, token: null });
    }
    return candidatesForSurface;
  }

  function startSurfaces(root) {
    surfaces = collectSurfaces(root);
    for (const task of candidates) {
      let nearest = null;
      for (const s of surfaces) if (s.el.contains(task.el) && (!nearest || nearest.el.contains(s.el))) nearest = s;
      task.blocker = nearest || null;
    }
    surfaces = surfaces.filter(s => s.tasks.some(t => t.blocker === s));
    for (const s of surfaces) {
      s.el.classList.add("cv-rv-surface-pending");
      surfaceByEl.set(s.el, s);
    }
  }

  function findOrCreateSurface(task) {
    for (let el = task.el.parentElement; el && el !== contentRoot && el !== doc.body; el = el.parentElement) {
      if (!el.matches(SURFACE_SELECTOR) || unitByEl.has(el) || el.closest(SKIP_SELECTOR)) continue;
      let surface = surfaceByEl.get(el);
      if (!surface) {
        const info = describeSurface(el);
        if (!info) continue;
        surface = { el, r: info.r, skin: info.skin, tasks: [], actors: new Set(), started: false, done: false, ghost: null, token: null };
        surfaces.push(surface);
        surfaceByEl.set(el, surface);
      }
      return surface;
    }
    return null;
  }

  function registerTask(task, unit) {
    task.unit = unit; task.state = "pending"; task.slot = -1; task.nodes = new Set(); task.animations = new Set(); task.settled = false;
    task.box = null; task.boxP = 0; task.caret = null; task.typeActor = null; task.shown = 0;
    task.role = isDisplayHeading(task.el) ? "heading" : "text";
    candidateByEl.set(task.el, task);
    unit.remaining++;
    unit.el.classList.add("cv-rv-unit");
    candidates.push(task);
    task.el.classList.add("cv-rv-pending");
  }

  function unitForTask(el) {
    let unit = null;
    for (const u of units) {
      if (!u.el.contains(el)) continue;
      if (!unit || u.el.contains(unit.el)) unit = u;
    }
    if (unit) return unit;
    const parent = el.closest("section") || contentRoot;
    unit = { el: parent, order: units.length, remaining: 0, revealed: true };
    units.push(unit); unitByEl.set(parent, unit);
    return unit;
  }

  function ingestContent(root) {
    if (stopped || !initialized || !root) return;
    const fresh = [];
    for (const task of discoverTasks(root)) {
      if (candidateByEl.has(task.el)) continue;
      registerTask(task, unitForTask(task.el));
      fresh.push(task);
    }
    if (!fresh.length) return;
    for (const task of fresh) {
      const surface = findOrCreateSurface(task);
      task.blocker = surface;
      if (surface) {
        surface.tasks.push(task);
        if (!surface.done) surface.el.classList.add("cv-rv-surface-pending");
      }
      if (io) io.observe(task.el);
    }
    if (io) refreshGuides();
  }

  async function drawSurface(surface) {
    const token = makeToken(); surface.token = token; const owner = surface;
    const cs = surface.skin;
    surface.ghostP = 0; surface.actor = null;
    try {
      guard(token);
      // Cards on the same screen start their outlines at different moments.
      await sleep(between(.04, .6), token); guard(token);
      const ghost = doc.createElement("div"); surface.ghost = ghost; ghost.className = "cv-rv-card";
      ghost.style.setProperty("--c", "#1686e8");
      ghost.style.width = "0px"; ghost.style.height = "0px";
      ghost.style.background = "rgba(13,153,255,.07)"; ghost.style.border = "1.4px solid #1686e8"; ghost.style.borderRadius = "2px";
      ghost.innerHTML = '<b class="cv-rv-dim">0 × 0</b>';
      overlayNode(ghost);
      const start = syncSurfaceGhost(surface) || docRect(surface.el.getBoundingClientRect());
      const actor = createActor(owner, ...edgeStart(start.left, start.top), "cross");
      surface.actor = actor;
      await moveActor(token, actor, start.left, start.top, .28); guard(token);
      const arrived = syncSurfaceGhost(surface) || start;
      actor.x = arrived.left; actor.y = arrived.top;
      actor.press = 1; drawActor(actor);
      const dur = clamp(.36 + Math.sqrt(start.width * start.height) * .0015, .44, .72) * between(.82, 1.2) / Math.sqrt(actor.tempo || 1);
      await tween(dur, p => {
        surface.ghostP = p;
        syncSurfaceGhost(surface);
      }, token, easeInOut);
      guard(token); surface.ghostP = 1; syncSurfaceGhost(surface);
      await sleep(between(.13, .29), token); guard(token);
      setTool(actor, "arrow");
      ghost.style.transition = "background-color .22s ease, border-color .22s ease, border-width .22s ease, border-radius .22s ease, box-shadow .22s ease";
      ghost.style.backgroundColor = cs.backgroundColor;
      ghost.style.borderWidth = cs.borderTopWidth; ghost.style.borderColor = cs.borderTopColor;
      ghost.style.borderRadius = cs.borderTopLeftRadius; ghost.style.boxShadow = cs.boxShadow;
      await sleep(between(.18, .32), token); guard(token);
      surface.el.classList.remove("cv-rv-surface-pending");
      await tween(between(.17, .27), p => { ghost.style.opacity = String(1 - p); }, token);
      guard(token);
      if (surface.ghost) { surface.ghost.remove(); surface.ghost = null; dropOverlay(); }
      // Keep the children behind the surface until its ghost has fully gone.
      surface.done = true;
      releaseSurface(surface);
      await leaveAsync(actor);
    } catch (error) {
      if (error !== CANCEL && !stopped) console.warn("[cvooc-reveal]", error);
    } finally {
      if (surface.ghost) { surface.ghost.remove(); surface.ghost = null; dropOverlay(); }
      surface.el.classList.remove("cv-rv-surface-pending");
      cancelToken(token);
      if (!surface.done) { surface.done = true; if (!stopped) releaseSurface(surface); }
      for (const a of [...owner.actors]) removeActor(a);
      surface.ghostP = 0; surface.actor = null;
    }
  }

  function ensureSurface(surface) {
    if (stopped || surface.started || surface.done) return;
    surface.started = true;
    drawSurface(surface);
  }

  function releaseSurface(surface) {
    if (stopped) return;
    let added = false;
    for (const task of surface.tasks) {
      if (task.blocker !== surface || task.state !== "held") continue;
      task.state = "queued"; queue.push(task); added = true;
    }
    if (added) { shuffleQueue(); ensureSwarm(); }
  }

  async function paintHeading(token, actor, task) {
    const el = task.el;
    guard(token);
    const origRect = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const finalSize = parseFloat(cs.fontSize), parsedLH = parseFloat(cs.lineHeight);
    const finalLH = isFinite(parsedLH) ? parsedLH : origRect.height;
    const slot = acquireSlot();
    if (slot < 0) { revealUnit(task.unit); el.classList.remove("cv-rv-pending"); return; }
    task.slot = slot; task.name = "cv-rv-t" + slot;
    CSS.highlights.set(task.name, new Highlight(...rangesFor(task.pieces, 0)));
    saveTaskStyle(task);
    // Every heading starts smaller than its settled size. The proportion keeps
    // the grow visible for h3/h4 whose final size is below HEADING_START.
    const draftSize = Math.min(HEADING_START, finalSize * HEADING_DRAFT_RATIO);
    const draftLH = draftSize * 1.25;
    el.style.fontSize = draftSize + "px"; el.style.lineHeight = draftLH + "px"; el.style.minHeight = origRect.height + "px";
    revealUnit(task.unit); el.classList.remove("cv-rv-pending");
    const draft = glyphRect(task);
    const headingTempo = Math.sqrt(actor.tempo || 1);
    await moveActor(token, actor, draft.left, draft.top, .26); guard(token);
    setTool(actor, "cross"); actor.press = 1; drawActor(actor);
    const parts = makeBox(task);
    await tween(pace(.28, .2) / headingTempo, p => {
      task.boxP = p;
      const r = drawTaskBox(task);
      actor.x = r.right; actor.y = r.bottom; drawActor(actor);
    }, token, easeInOut);
    guard(token); task.boxP = 1; drawTaskBox(task);
    setTool(actor, "ibeam"); actor.press = 1; drawActor(actor);
    const caret = taskNode(task, "cv-rv-caret"); caret.style.setProperty("--c", actor.color);
    await typeTask(token, actor, task, caret); guard(token);
    task.caret = null; task.typeActor = null;
    caret.remove(); applyMask(task, task.total);
    await sleep(between(.07, .19), token); guard(token);
    setTool(actor, "measure");
    let bounds = drawTaskBox(task);
    await moveActor(token, actor, bounds.right + 1, bounds.bottom + 1, .25); guard(token);
    actor.press = 1; drawActor(actor);
    const place = (size, lh) => {
      el.style.fontSize = size + "px"; el.style.lineHeight = lh + "px";
      task.boxP = 1;
      return drawTaskBox(task);
    };
    const overSize = finalSize * 1.055, overLH = finalLH * 1.055;
    await tween(pace(.62, .22) / headingTempo, p => {
      const size = draftSize + (overSize - draftSize) * p;
      const lh = draftLH + (overLH - draftLH) * p;
      const r = place(size, lh);
      actor.x = r.right; actor.y = r.bottom; drawActor(actor);
    }, token, easeInOut);
    guard(token); await sleep(between(.05, .14), token); guard(token);
    await tween(pace(.28, .22) / headingTempo, p => {
      const r = place(overSize + (finalSize - overSize) * p, overLH + (finalLH - overLH) * p);
      actor.x = r.right; actor.y = r.bottom; drawActor(actor);
    }, token, easeOut);
    guard(token); await sleep(between(.055, .16), token); guard(token);
    place(finalSize, finalLH);
    let live = drawTaskBox(task);
    const relX = Math.min(live.width * .32, 150), relY = live.height * .55;
    await moveActor(token, actor, live.left + relX, live.top + relY, .25); guard(token);
    live = drawTaskBox(task);
    actor.x = live.left + relX; actor.y = live.top + relY; drawActor(actor);
    setTool(actor, "arrow"); actor.press = 1; drawActor(actor);
    const offX = 32, offY = 9;
    await tween(pace(.3, .2) / headingTempo, p => {
      el.style.transform = "translate3d(" + (offX * p) + "px," + (offY * p) + "px,0)";
      const r = drawTaskBox(task);
      actor.x = r.left + relX; actor.y = r.top + relY; drawActor(actor);
    }, token, easeOut);
    guard(token); await sleep(between(.045, .125), token); guard(token);
    await tween(pace(.26, .22) / headingTempo, p => {
      const dx = offX * (1 - p), dy = offY * (1 - p);
      el.style.transform = "translate3d(" + dx + "px," + dy + "px,0)";
      const r = drawTaskBox(task);
      actor.x = r.left + relX; actor.y = r.top + relY; drawActor(actor);
    }, token, easeInOut);
    guard(token);
    el.style.transform = "";
    live = drawTaskBox(task);
    actor.x = live.left + relX; actor.y = live.top + relY; actor.press = 0; drawActor(actor);
    await sleep(between(.11, .25), token); guard(token);
    await tween(between(.13, .24), p => { parts.box.style.opacity = String(1 - p); }, token);
  }

  function guideNode(group, horizontal) {
    const n = doc.createElement("div");
    n.className = "cv-rv-guide " + (horizontal ? "cv-rv-guide-h" : "cv-rv-guide-v");
    n.style.opacity = "0"; overlayNode(n); group.nodes.add(n); return n;
  }

  function destroyGuideGroup(group) {
    if (!group) return;
    cancelToken(group.token);
    for (const n of group.nodes || []) n.remove();
    group.nodes = new Set();
    dropOverlay();
    for (const a of [...(group.actors || [])]) removeActor(a);
  }

  async function createGuideGroup(unit) {
    if (stopped) return null;
    const r = docRect(unit.el.getBoundingClientRect());
    if (r.height < 2 || r.width < 2) return null;
    const group = { unit, token: makeToken(), actors: new Set(), nodes: new Set() };
    const left = guideNode(group, false), right = guideNode(group, false), top = guideNode(group, true);
    for (const n of [left, right]) { n.style.height = "0px"; n.style.transform = "translate3d(" + (n === left ? r.left : r.right) + "px," + r.top + "px,0)"; }
    top.style.transform = "translate3d(" + r.right + "px," + r.top + "px,0)"; top.style.width = "0px";
    const draw = async (line, axis, a, x, y, ex, ey) => {
      await sleep(between(0, .16), group.token); guard(group.token);
      await moveActor(group.token, a, x, y, .28); guard(group.token);
      a.press = 1; drawActor(a); line.style.opacity = "1";
      const dist = Math.hypot(ex - x, ey - y);
      const dur = clamp(.3 + Math.sqrt(dist) * .012, .34, .82) * between(.8, 1.25) / Math.sqrt(a.tempo || 1);
      await tween(dur, p => {
        if (axis === "v") { line.style.height = (r.height * p) + "px"; a.x = x; a.y = y + r.height * p; }
        else { const xx = x + (ex - x) * p; line.style.width = (r.width * p) + "px"; line.style.transform = "translate3d(" + xx + "px," + y + "px,0)"; a.x = xx; a.y = y; }
        drawActor(a);
      }, group.token, easeInOut);
      guard(group.token);
      await sleep(pace(.08, .35), group.token); guard(group.token);
      a.press = 0; drawActor(a); leaveAsync(a);
    };
    const mk = (tx, ty, shape) => createActor(group, ...edgeStart(tx, ty), shape);
    try {
      await sleep(between(0, .1), group.token); guard(group.token);
      await Promise.all([
        draw(left, "v", mk(r.left, r.top + 80, "ns"), r.left, r.top, r.left, r.top + r.height),
        draw(right, "v", mk(r.right, r.top + 80, "ns"), r.right, r.top, r.right, r.top + r.height),
        draw(top, "h", mk(r.left, r.top, "ew"), r.right, r.top, r.left, r.top)
      ]);
      guard(group.token);
      left.style.height = r.height + "px"; right.style.height = r.height + "px";
      top.style.transform = "translate3d(" + r.left + "px," + r.top + "px,0)"; top.style.width = r.width + "px";
      return group;
    } catch (error) {
      if (error !== CANCEL && !stopped) console.warn("[cvooc-reveal]", error);
      destroyGuideGroup(group); return null;
    } finally { cancelToken(group.token); }
  }

  async function fadeGuideGroup(group) {
    if (!group) return;
    const token = makeToken();
    try { await tween(between(.2, .3), p => { for (const n of group.nodes) n.style.opacity = String(1 - p); }, token); }
    catch (_) {}
    cancelToken(token); destroyGuideGroup(group);
  }

  async function pumpGuides() {
    const gs = guideState;
    if (!gs || gs.busy || stopped) return;
    gs.busy = true;
    try {
      while (guideState === gs && !stopped) {
        const want = gs.want || null;
        if (gs.active && gs.active.unit !== want) {
          const old = gs.active; gs.active = null;
          await fadeGuideGroup(old);
          continue;
        }
        if (!want || gs.active) break;
        const group = await createGuideGroup(want);
        if (!group) break;
        if (stopped || guideState !== gs) { destroyGuideGroup(group); break; }
        if (gs.want !== want) { await fadeGuideGroup(group); continue; }
        gs.active = group;
        break;
      }
    } finally { gs.busy = false; }
  }

  function refreshGuides() {
    if (stopped) return;
    let want = null;
    for (const task of candidates) {
      if (!task.settled && onScreen(task.el)) { want = task.unit; break; }
    }
    if (!guideState) guideState = { active: null, want: null, busy: false };
    guideState.want = want;
    pumpGuides();
  }

  function cleanupGuides() {
    if (!guideState) return;
    const gs = guideState; guideState = null;
    if (gs.active) destroyGuideGroup(gs.active);
  }

  function onScreen(el) {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight;
  }

  async function runWorker(pool, actor) {
    try {
      while (!stopped && queue.length) {
        const task = queue.shift();
        if (!task || task.state !== "queued") continue;
        if (!onScreen(task.el)) {
          task.state = "pending";
          if (io) io.observe(task.el);
          continue;
        }
        task.state = "working";
        try { await paintTask(pool.token, actor, task); }
        catch (error) { if (error !== CANCEL && !stopped) console.warn("[cvooc-reveal]", error); }
        finally { settleTask(task); }
      }
    } finally {
      pool.workers--;
      if (pool.workers === 0) {
        if (swarm === pool) swarm = null;
        if (!pool.token.dead) cancelToken(pool.token);
      }
      if (!stopped) await leaveAsync(actor); else removeActor(actor);
    }
  }

  // Assign queued work in a fresh order per load/visibility wave instead of
  // letting document order make the same rows activate first every time.
  function shuffleQueue() {
    for (let i = queue.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [queue[i], queue[j]] = [queue[j], queue[i]];
    }
  }

  function ensureSwarm() {
    if (stopped || !queue.length) return;
    if (!swarm || swarm.workers === 0) {
      swarm = { actors: new Set(), workers: 0, token: makeToken() };
    }
    const pool = swarm;
    const count = Math.min(POOL_SIZE - pool.workers, queue.length);
    if (count <= 0) return;
    const team = [];
    for (let i = 0; i < count; i++) {
      const task = queue[i];
      if (!task) break;
      const r = task.el.getBoundingClientRect();
      const p = edgeStart(r.left + scrollX + Math.min(90, r.width / 2), scrollY + clamp(r.top + r.height / 2, 0, innerHeight));
      team.push(createActor(pool, p[0], p[1], ["arrow", "ibeam", "measure"][i % 3]));
      pool.workers++;
    }
    for (const actor of team) runWorker(pool, actor);
  }

  function onIntersect(entries) {
    if (stopped) return;
    let added = false;
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const task = candidateByEl.get(entry.target);
      if (!task || task.state !== "pending" || !task.el.isConnected) continue;
      if (io) io.unobserve(entry.target);
      if (task.blocker && !task.blocker.done) {
        task.state = "held";
        ensureSurface(task.blocker);
        continue;
      }
      task.state = "queued";
      queue.push(task);
      added = true;
    }
    refreshGuides();
    if (added) { shuffleQueue(); ensureSwarm(); }
  }

  function beginObservation() {
    if (stopped) return;
    for (const unit of units) {
      if (!unit.remaining) { revealUnit(unit); unit.el.classList.remove("cv-rv-unit"); }
    }
    io = new IntersectionObserver(onIntersect, { rootMargin: "0px", threshold: 0 });
    for (const task of candidates) if (task.state === "pending") io.observe(task.el);
    beginChrome();
  }

  function onResize() {
    if (stopped) return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      resizeTimer = 0;
      if (stopped) return;
      if (innerWidth !== lastWidth) { lastWidth = innerWidth; stop(); }
      else refreshGuides();
    }, 160);
  }

  function onVisibility() {
    if (doc.hidden) {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0; running = false;
    } else ensureLoop();
  }

  function onScroll() { if (stopped) return; syncPlane(); refreshGuides(); }

  function onMotion(event) { if (event.matches) stop(); }

  function init() {
    if (initialized || stopped) return;
    initialized = true;
    const root = doc.querySelector("main .content") || doc.querySelector("main");
    if (!root) { stop(); return; }
    let els = [...root.querySelectorAll("section")].filter(el => {
      if (el.closest("[data-cv-reveal='off']")) return false;
      const ancestor = el.parentElement && el.parentElement.closest("section");
      if (ancestor && root.contains(ancestor)) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
    if (!els.length) {
      els = [...root.children].filter(el => {
        if (/^(SCRIPT|STYLE|LINK|TEMPLATE|NOSCRIPT)$/.test(el.tagName)) return false;
        if (el.matches("[data-cv-reveal='off']")) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      });
    }
    if (!els.length) { stop(); return; }
    for (const el of els) {
      const unit = { el, order: units.length, remaining: 0, revealed: false };
      units.push(unit); unitByEl.set(el, unit);
      el.classList.add("cv-rv-unit", "cv-rv-wait");
    }
    for (const task of discoverTasks(root)) {
      const unitEl = task.el.closest(".cv-rv-unit");
      const unit = unitEl && unitByEl.get(unitEl);
      if (!unit) continue;
      registerTask(task, unit);
    }
    startSurfaces(root);
    html.classList.add("cv-rv-ready");
    lastWidth = innerWidth;
    addEventListener("resize", onResize, { passive: true });
    addEventListener("scroll", onScroll, { passive: true });
    doc.addEventListener("visibilitychange", onVisibility);
    if (!candidates.length) { stop(); return; }
    contentRoot = root;
    contentObserver = new MutationObserver(records => {
      if (stopped || !initialized) return;
      const added = new Set();
      for (const record of records) for (const node of record.addedNodes) if (node.nodeType === 1) added.add(node);
      for (const node of added) if (node.isConnected) ingestContent(node);
    });
    contentObserver.observe(contentRoot, { childList: true, subtree: true });
    const fontReady = doc.fonts && doc.fonts.ready ? Promise.resolve(doc.fonts.ready).catch(() => {}) : Promise.resolve();
    Promise.race([fontReady, new Promise(resolve => { fontTimer = setTimeout(resolve, FONT_WAIT); })]).then(() => {
      if (stopped) return;
      clearTimeout(fontTimer); fontTimer = 0;
      try { beginObservation(); } catch (error) { console.warn("[cvooc-reveal]", error); stop(); }
    }).catch(error => { console.warn("[cvooc-reveal]", error); stop(); });
  }

  function stop() {
    if (stopped) return;
    stopped = true;
    finishAvatar();
    if (contentObserver) { contentObserver.disconnect(); contentObserver = null; }
    contentRoot = null;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0; running = false;
    clearTimeout(fontTimer); clearTimeout(resizeTimer);
    fontTimer = 0; resizeTimer = 0;
    if (io) { try { io.disconnect(); } catch (_) {} io = null; }
    queue.length = 0;
    cleanupChrome(chrome);
    cleanupGuides();
    for (const s of surfaces) { if (s.ghost) s.ghost.remove(); s.el.classList.remove("cv-rv-surface-pending"); }
    for (const task of candidates) if (!task.settled) settleTask(task);
    for (const token of [...tokens]) cancelToken(token);
    for (const a of [...actors]) removeActor(a);
    for (const unit of units) unit.el.classList.remove("cv-rv-unit", "cv-rv-wait");
    surfaces = [];
    for (let i = 0; i < SLOT_COUNT; i++) { slots[i] = false; CSS.highlights.delete("cv-rv-t" + i); }
    swarm = null;
    timers.clear(); tweens.clear();
    syncPlane();
    if (layer) { layer.remove(); layer = null; overlay = null; }
    html.classList.remove("cv-rv-ready", "cv-rv-live");
    removeEventListener("resize", onResize);
    removeEventListener("scroll", onScroll);
    doc.removeEventListener("visibilitychange", onVisibility);
    if (motion.removeEventListener) motion.removeEventListener("change", onMotion);
    style.remove();
  }

  function boot() {
    try {
      const ready = () => { try { init(); } catch (error) { console.warn("[cvooc-reveal]", error); stop(); } };
      if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", ready, { once: true });
      else ready();
      if (motion.addEventListener) motion.addEventListener("change", onMotion);
    } catch (error) { console.warn("[cvooc-reveal]", error); stop(); }
  }

  boot();
})();
