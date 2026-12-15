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
  const SLOT_COUNT = POOL_SIZE;
  const FONT_WAIT = 1000;
  const CANCEL = Symbol("cancel");

  const PALETTE = [
    "#3b6fd4", "#d34f4b", "#2b9468", "#c28a22", "#7757d6", "#c85da1",
    "#bd6337", "#2b7d78", "#4355b8", "#7a862c", "#9c4961"
  ];
  const NAMES = ["lin", "mio", "kai", "sol", "yun", "ada", "ren", "leo", "ivo", "nia", "ray", "bo", "zhi", "ani", "dee", "emi", "gus", "ida", "jon", "kai"];
  const ICONS = {
    arrow: '<path d="M9 1.6 15.2 14.7 9.7 11.8 6.1 16.4Z" fill="var(--c)" stroke="#17171a" stroke-width="1.15" stroke-linejoin="round"/>',
    ibeam: '<path d="M5 2.5h8M9 2.5v13M5 15.5h8" fill="none" stroke="var(--c)" stroke-width="1.7" stroke-linecap="round"/>',
    measure: '<path d="M4 14 14 4M4 14h4M4 14v-4M14 4h-4M14 4v4" fill="none" stroke="var(--c)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>'
  };
  const TOOL = { arrow: [9, 2.4], ibeam: [9, 9], measure: [9, 9] };
  const HIGHLIGHT_RULE = Array.from({ length: SLOT_COUNT }, (_, i) => "::highlight(cv-rv-t" + i + ")").join(",") + " { color: transparent; }";

  const CSS_TEXT = [
    "@media screen {",
    "  html.cv-rv-live:not(.cv-rv-ready) main > * { visibility: hidden !important; }",
    "  html.cv-rv-live .cv-rv-wait,",
    "  html.cv-rv-live .cv-rv-pending { visibility: hidden !important; }",
    "}",
    HIGHLIGHT_RULE,
    ".cv-rv-layer { position: fixed; inset: 0; z-index: 80; overflow: hidden; overflow: clip; pointer-events: none; user-select: none; -webkit-user-select: none; }",
    ".cv-rv-plane { position: absolute; left: 0; top: 0; width: 0; height: 0; will-change: transform; }",
    ".cv-rv-hand, .cv-rv-box, .cv-rv-dim, .cv-rv-caret { position: absolute; left: 0; top: 0; }",
    ".cv-rv-hand { z-index: 2; width: 18px; height: 18px; will-change: transform; }",
    ".cv-rv-hand svg { display: block; width: 18px; height: 18px; overflow: visible; filter: drop-shadow(0 2px 2px rgb(0 0 0 / .28)); }",
    ".cv-rv-tag { position: absolute; left: 15px; top: 12px; padding: 2px 5px; border-radius: 4px; background: var(--c); color: #fff; font: 600 9px/1.2 ui-monospace, Consolas, monospace; letter-spacing: .02em; white-space: nowrap; opacity: 0; will-change: opacity; }",
    ".cv-rv-box { --c: #1686e8; z-index: 1; border: 1.4px solid var(--c); background: color-mix(in srgb, var(--c) 6%, transparent); box-sizing: border-box; }",
    ".cv-rv-box > i { position: absolute; width: 6px; height: 6px; background: var(--bg, #faf9f7); border: 1.4px solid var(--c); box-sizing: border-box; }",
    ".cv-rv-box > i:nth-child(1) { left: -4px; top: -4px; } .cv-rv-box > i:nth-child(2) { right: -4px; top: -4px; }",
    ".cv-rv-box > i:nth-child(3) { left: -4px; bottom: -4px; } .cv-rv-box > i:nth-child(4) { right: -4px; bottom: -4px; }",
    ".cv-rv-dim { left: 50%; top: calc(100% + 6px); transform: translateX(-50%); display: block; padding: 2px 6px; border-radius: 4px; background: var(--c); color: #fff; font: 600 10px/1.2 ui-monospace, Consolas, monospace; white-space: nowrap; }",
    ".cv-rv-caret { z-index: 1; width: 2px; border-radius: 2px; background: var(--c); will-change: transform; }"
  ].join("\n");

  const style = doc.createElement("style");
  style.id = "cv-rv-style";
  style.textContent = CSS_TEXT;
  (doc.head || html).append(style);
  html.classList.add("cv-rv-live");

  let stopped = false, initialized = false, running = false;
  let rafId = 0, prevNow = 0, clock = 0;
  let layer = null, overlay = null, io = null, fontTimer = 0, resizeTimer = 0, serial = 0, lastWidth = innerWidth;
  let units = [], candidates = [], queue = [], swarm = null;
  const timers = new Set(), tweens = new Set(), actors = new Set(), tokens = new Set();
  const slots = new Array(SLOT_COUNT).fill(false);
  const unitByEl = new WeakMap();
  const candidateByEl = new WeakMap();

  const linear = p => p;
  const easeOut = p => 1 - Math.pow(1 - p, 3);
  const easeInOut = p => p < .5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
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
    if (bend == null) bend = (Math.random() < .5 ? -1 : 1) * (.04 + Math.random() * .09) * Math.min(dist, 650);
    const nx = -dy / dist, ny = dx / dist;
    const cx = (sx + x) / 2 + nx * bend, cy = (sy + y) / 2 + ny * bend;
    if (a.shape === "arrow") a.targetAngle = Math.atan2(dy, dx) * 180 / Math.PI + 90;
    await tween(duration, p => {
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
    const d = [x, W - x, y, H - y];
    const side = d.indexOf(Math.min(...d));
    if (side === 0) return [ox - 28, oy + clamp(y + (Math.random() - .5) * 80, 16, H - 16)];
    if (side === 1) return [ox + W + 28, oy + clamp(y + (Math.random() - .5) * 80, 16, H - 16)];
    if (side === 2) return [ox + clamp(x + (Math.random() - .5) * 100, 16, W - 16), oy - 28];
    return [ox + clamp(x + (Math.random() - .5) * 100, 16, W - 16), oy + H + 28];
  }

  let segmenter = null;
  try { if (typeof Intl !== "undefined" && Intl.Segmenter) segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" }); } catch (_) {}

  const SKIP_SELECTOR = "pre,code,kbd,samp,script,style,noscript,textarea,select,button,[hidden],[aria-hidden='true'],.copy,#comments,[data-cv-reveal='off']";
  const BLOCK_SELECTOR = "h1,h2,h3,h4,p,li,figcaption";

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
    while ((node = walker.nextNode())) {
      const text = node.nodeValue, gs = [];
      if (segmenter) {
        for (const s of segmenter.segment(text)) gs.push([s.index, s.segment.length, s.segment]);
      } else {
        let i = 0;
        for (const ch of Array.from(text)) { gs.push([i, ch.length, ch]); i += ch.length; }
      }
      if (!gs.length) continue;
      pieces.push({ node, gs });
      for (const g of gs) units.push({ node, start: g[0], len: g[1], ch: g[2] });
    }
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
    for (const el of root.querySelectorAll(BLOCK_SELECTOR)) {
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
    const textEls = found.map(t => t.el);
    for (const el of root.querySelectorAll("img")) {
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

  function revealUnit(unit) {
    if (!unit || unit.revealed) return;
    unit.revealed = true;
    unit.el.classList.remove("cv-rv-wait");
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
    for (const node of task.nodes) node.remove();
    task.nodes.clear();
    for (const animation of task.animations) { try { animation.cancel(); } catch (_) {} }
    task.animations.clear();
    task.el.classList.remove("cv-rv-pending");
    revealUnit(task.unit);
    task.state = "done";
    if (task.unit) {
      task.unit.remaining--;
      if (task.unit.remaining <= 0) task.unit.el.classList.remove("cv-rv-unit", "cv-rv-wait");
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
    applyMask(task, 1);
    placeCaret(actor, caret, rectOfUnit(task.units[0]));
    let shown = 1;
    const duration = clamp(.9 + task.total * .028, .9, 2.4) * (.9 + Math.random() * .2);
    return tween(duration, p => {
      const count = Math.min(task.total, Math.max(1, Math.ceil(p * task.total)));
      if (count === shown) return;
      shown = count;
      applyMask(task, count);
      placeCaret(actor, caret, rectOfUnit(task.units[count - 1]));
    }, token);
  }

  function makeBox(task, r) {
    const box = taskNode(task, "cv-rv-box");
    box.innerHTML = '<i></i><i></i><i></i><i></i><b class="cv-rv-dim"></b>';
    box.style.transform = "translate3d(" + (r.left + scrollX) + "px," + (r.top + scrollY) + "px,0)";
    box.style.width = "0px"; box.style.height = "0px";
    const dim = box.lastChild;
    if (r.bottom + 38 > innerHeight) { dim.style.top = "auto"; dim.style.bottom = "calc(100% + 6px)"; }
    dim.textContent = "0 × 0";
    return { box, dim };
  }

  function growBox(token, parts, r) {
    return tween(.34, p => {
      const w = r.width * p, h = r.height * p;
      parts.box.style.width = w + "px"; parts.box.style.height = h + "px";
      parts.dim.textContent = Math.round(w) + " × " + Math.round(h);
    }, token, easeOut);
  }

  async function paintTask(token, actor, task) {
    guard(token);
    const el = task.el;
    const first = task.kind === "text" ? rectOfUnit(task.units[0]) : null;
    const er = el.getBoundingClientRect();
    const tx = (task.kind === "text" ? first.left + 1 : er.left + er.width * .5) + scrollX;
    const ty = (task.kind === "text" ? first.top + first.height * .55 : er.top + er.height * .5) + scrollY;
    await moveActor(token, actor, tx, ty);
    guard(token);
    actor.press = 1; drawActor(actor);
    setTool(actor, task.kind === "text" ? "ibeam" : "measure");
    const slot = acquireSlot();
    if (slot < 0) { revealUnit(task.unit); el.classList.remove("cv-rv-pending"); return; }
    task.slot = slot; task.name = "cv-rv-t" + slot;
    if (task.kind === "text") {
      CSS.highlights.set(task.name, new Highlight(...rangesFor(task.pieces, 0)));
      revealUnit(task.unit);
      el.classList.remove("cv-rv-pending");
      const r = el.getBoundingClientRect();
      const caret = taskNode(task, "cv-rv-caret");
      caret.style.setProperty("--c", actor.color);
      const parts = makeBox(task, r);
      const growth = growBox(token, parts, r);
      const typing = typeTask(token, actor, task, caret);
      await Promise.all([growth, typing]);
      guard(token);
      applyMask(task, task.total);
      await tween(.16, p => { parts.box.style.opacity = String(1 - p); }, token);
    } else {
      if (el.animate) {
        try {
          const animation = el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 520, easing: "cubic-bezier(.2,.7,.2,1)" });
          task.animations.add(animation);
        } catch (_) {}
      }
      revealUnit(task.unit);
      el.classList.remove("cv-rv-pending");
      const r = el.getBoundingClientRect();
      const parts = makeBox(task, r);
      await Promise.all([growBox(token, parts, r), tween(.68, () => {}, token)]);
      guard(token);
      await tween(.16, p => { parts.box.style.opacity = String(1 - p); }, token);
    }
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
      task.state = "queued";
      queue.push(task);
      added = true;
    }
    if (added) ensureSwarm();
  }

  function beginObservation() {
    if (stopped) return;
    for (const unit of units) {
      if (!unit.remaining) { revealUnit(unit); unit.el.classList.remove("cv-rv-unit"); }
    }
    io = new IntersectionObserver(onIntersect, { rootMargin: "0px", threshold: 0 });
    for (const task of candidates) if (task.state === "pending") io.observe(task.el);
  }

  function onResize() {
    if (stopped) return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      resizeTimer = 0;
      if (!stopped && innerWidth !== lastWidth) { lastWidth = innerWidth; stop(); }
    }, 160);
  }

  function onVisibility() {
    if (doc.hidden) {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0; running = false;
    } else ensureLoop();
  }

  function onScroll() { if (!stopped) syncPlane(); }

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
      task.unit = unit; task.state = "pending"; task.slot = -1; task.nodes = new Set(); task.animations = new Set(); task.settled = false;
      candidateByEl.set(task.el, task);
      unit.remaining++;
      candidates.push(task);
      task.el.classList.add("cv-rv-pending");
    }
    html.classList.add("cv-rv-ready");
    lastWidth = innerWidth;
    addEventListener("resize", onResize, { passive: true });
    addEventListener("scroll", onScroll, { passive: true });
    doc.addEventListener("visibilitychange", onVisibility);
    if (!candidates.length) { stop(); return; }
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
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0; running = false;
    clearTimeout(fontTimer); clearTimeout(resizeTimer);
    fontTimer = 0; resizeTimer = 0;
    if (io) { try { io.disconnect(); } catch (_) {} io = null; }
    queue.length = 0;
    for (const task of candidates) if (!task.settled) settleTask(task);
    for (const token of [...tokens]) cancelToken(token);
    for (const a of [...actors]) removeActor(a);
    for (const unit of units) unit.el.classList.remove("cv-rv-unit", "cv-rv-wait");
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
