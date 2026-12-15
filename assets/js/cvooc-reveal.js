/*!
 * cvooc-reveal.js — a zero-dependency, single-file reveal choreography.
 * Behavioural clean-room implementation. The stylesheet is injected below.
 */
(() => {
  "use strict";

  const doc = document;
  const html = doc.documentElement;
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  if (motion.matches) return;

  const HAS_HIGHLIGHT = typeof CSS !== "undefined" && !!CSS.highlights && typeof Highlight === "function";
  const SLOT_COUNT = 18;
  const CONCURRENCY = 3;
  const MAX_BLOCKS = 6;
  const MAX_CHARS = 180;
  const IDLE = 2.4;
  const FONT_WAIT = 1000;
  const CANCEL = Symbol("cancel");

  const PALETTE = [
    "#3b6fd4", "#d34f4b", "#2b9468", "#c28a22", "#7757d6", "#c85da1",
    "#bd6337", "#2b7d78", "#4355b8", "#7a862c", "#9c4961"
  ];
  const NAMES = ["lin", "mio", "kai", "sol", "yun", "ada", "ren", "leo", "ivo", "nia", "ray", "bo"];
  const ICONS = {
    arrow: '<path d="M9 1.6 15.2 14.7 9.7 11.8 6.1 16.4Z" fill="var(--c)" stroke="#17171a" stroke-width="1.15" stroke-linejoin="round"/>',
    ibeam: '<path d="M5 2.5h8M9 2.5v13M5 15.5h8" fill="none" stroke="var(--c)" stroke-width="1.7" stroke-linecap="round"/>',
    measure: '<path d="M4 14 14 4M4 14h4M4 14v-4M14 4h-4M14 4v4" fill="none" stroke="var(--c)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>'
  };
  const TOOL = { arrow: [9, 2.4], ibeam: [9, 9], measure: [9, 9] };
  const HIGHLIGHT_RULE = Array.from({ length: SLOT_COUNT }, (_, i) => `::highlight(cv-rv-t${i})`).join(",") + " { color: transparent; }";

  const CSS_TEXT = `
@media screen {
  html.cv-rv-live:not(.cv-rv-ready) main > * { visibility: hidden !important; }
  html.cv-rv-live .cv-rv-wait { visibility: hidden !important; }
  html.cv-rv-live .cv-rv-anchor { visibility: visible !important; }
}
${HIGHLIGHT_RULE}
.cv-rv-layer { position: fixed; inset: 0; z-index: 80; overflow: hidden; overflow: clip; pointer-events: none; user-select: none; -webkit-user-select: none; }
.cv-rv-hand, .cv-rv-box, .cv-rv-dim, .cv-rv-guide, .cv-rv-caret { position: absolute; left: 0; top: 0; }
.cv-rv-hand { z-index: 2; width: 18px; height: 18px; will-change: transform; }
.cv-rv-hand svg { display: block; width: 18px; height: 18px; overflow: visible; filter: drop-shadow(0 2px 2px rgb(0 0 0 / .28)); }
.cv-rv-tag { position: absolute; left: 15px; top: 12px; padding: 2px 5px; border-radius: 4px; background: var(--c); color: #fff; font: 600 9px/1.2 ui-monospace, Consolas, monospace; letter-spacing: .02em; white-space: nowrap; opacity: 0; will-change: opacity; }
.cv-rv-box { --c: #1686e8; z-index: 1; border: 1.4px solid var(--c); background: color-mix(in srgb, var(--c) 6%, transparent); box-sizing: border-box; }
.cv-rv-box > i { position: absolute; width: 6px; height: 6px; background: var(--bg, #faf9f7); border: 1.4px solid var(--c); box-sizing: border-box; }
.cv-rv-box > i:nth-child(1) { left: -4px; top: -4px; } .cv-rv-box > i:nth-child(2) { right: -4px; top: -4px; }
.cv-rv-box > i:nth-child(3) { left: -4px; bottom: -4px; } .cv-rv-box > i:nth-child(4) { right: -4px; bottom: -4px; }
.cv-rv-dim { left: 50%; top: calc(100% + 6px); transform: translateX(-50%); display: block; padding: 2px 6px; border-radius: 4px; background: var(--c); color: #fff; font: 600 10px/1.2 ui-monospace, Consolas, monospace; white-space: nowrap; }
.cv-rv-guide { z-index: 1; height: 1px; background: var(--c); opacity: .55; transform-origin: 0 50%; }
.cv-rv-caret { z-index: 1; width: 2px; border-radius: 2px; background: var(--c); will-change: transform; }
`;

  const style = doc.createElement("style");
  style.id = "cv-rv-style";
  style.textContent = CSS_TEXT;
  (doc.head || html).append(style);
  html.classList.add("cv-rv-live");

  let stopped = false, initialized = false, started = false;
  let rafId = 0, running = false, prevNow = 0, clock = 0;
  let overlay = null, io = null, ioTimer = 0, resizeTimer = 0, fontTimer = 0, scrollTimer = 0;
  let pointer = null, serial = 0;
  let units = [], queue = [], activeJobs = new Set(), pending = new Set();
  const unitByEl = new WeakMap();
  const timers = new Set(), tweens = new Set(), tickers = new Set(), actors = new Set(), tokens = new Set();
  const slots = new Array(SLOT_COUNT).fill(false);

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
    if (stopped || running || doc.hidden || !(timers.size || tweens.size || tickers.size)) return;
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
      if (tickers.size) for (const fn of [...tickers]) fn(dt);
      for (const a of actors) tickActor(a, dt);
      if (!stopped && (timers.size || tweens.size || tickers.size)) {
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
    if (HAS_HIGHLIGHT) CSS.highlights.delete("cv-rv-t" + slot);
  }

  function overlayNode(node) {
    if (!overlay || !overlay.isConnected) {
      overlay = doc.createElement("div");
      overlay.className = "cv-rv-layer";
      overlay.setAttribute("aria-hidden", "true");
      doc.body.append(overlay);
    }
    overlay.append(node);
    return node;
  }
  function dropOverlay() { if (overlay && !overlay.childElementCount) { overlay.remove(); overlay = null; } }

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
    a.el.style.transform = `translate3d(${a.x - a.ox}px,${a.y - a.oy}px,0)`;
    a.art.style.transform = `rotate(${a.shape === "arrow" ? a.angle : 0}deg) scale(${1 - a.press * .12})`;
    a.tag.style.opacity = a.press > .12 ? "1" : "0";
  }

  function setTool(a, shape) {
    if (!ICONS[shape] || a.shape === shape) return;
    a.shape = shape;
    a.ox = TOOL[shape][0]; a.oy = TOOL[shape][1];
    a.art.innerHTML = ICONS[shape];
    a.art.style.transformOrigin = `${a.ox}px ${a.oy}px`;
    drawActor(a);
  }

  function createActor(owner, x, y, shape = "arrow") {
    const n = serial++;
    const a = {
      owner, x, y, shape, ox: 9, oy: 9, angle: 0, targetAngle: 0, press: 0,
      phase: "", idleTok: null, exitTok: null, removed: false,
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
    const W = innerWidth, H = innerHeight;
    const exits = [
      { d: a.x, x: -46, y: a.y }, { d: W - a.x, x: W + 46, y: a.y },
      { d: a.y, x: a.x, y: -46 }, { d: H - a.y, x: a.x, y: H + 46 }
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

  function retireActor(a, delay = IDLE) {
    if (a.phase || a.removed) return;
    a.phase = "idle";
    const token = makeToken();
    a.idleTok = token;
    (async () => {
      await sleep(delay + Math.random() * .22, token);
      if (a.idleTok === token) a.idleTok = null;
      if (!token.dead) cancelToken(token);
      if (stopped || !actors.has(a) || a.phase !== "idle") return;
      await leaveAsync(a);
    })();
  }

  function hurryActor(a) {
    if (a.removed || a.phase === "dead") return;
    if (a.phase === "idle" && a.idleTok) {
      const token = a.idleTok; a.idleTok = null; cancelToken(token);
    } else if (!a.phase) leaveAsync(a);
  }

  function jobNode(job, cls) {
    const node = doc.createElement("div");
    node.className = cls;
    overlayNode(node);
    job.nodes.add(node);
    return node;
  }

  function discardNode(job, node) {
    node.remove(); job.nodes.delete(node); dropOverlay();
  }

  function sweepElements(job) {
    if (!job.el.animate) return;
    const skip = "pre,code,kbd,samp,.copy,[data-cv-reveal='off']";
    const els = [...job.el.querySelectorAll("img,li,hr")].filter(el => {
      if (el.closest(skip)) return false;
      const r = el.getBoundingClientRect();
      return r.width > 1 && r.height > 1 && r.bottom > -40 && r.top < innerHeight + 180;
    }).slice(0, 12);
    if (!els.length) return;
    let end = 0;
    els.forEach((el, i) => {
      let frames, duration = 420;
      if (el.tagName === "IMG") { frames = [{ opacity: 0, transform: "scale(.975)" }, { opacity: 1, transform: "scale(1)" }]; duration = 500; }
      else if (el.tagName === "HR") { frames = [{ opacity: .25, transform: "scaleX(0)" }, { opacity: 1, transform: "scaleX(1)" }]; }
      else { frames = [{ opacity: 0, transform: "translateY(9px)" }, { opacity: 1, transform: "translateY(0)" }]; }
      const delay = Math.min(i, 7) * 32;
      try {
        const animation = el.animate(frames, { duration, delay, easing: "cubic-bezier(.22,.7,.2,1)", fill: "backwards" });
        job.animations.add(animation);
        end = Math.max(end, delay + duration);
      } catch (_) {}
    });
    job.sweepEnd = clock + end / 1000;
  }

  function edgeStart(tx, ty) {
    const W = innerWidth, H = innerHeight;
    const d = [tx, W - tx, ty, H - ty];
    const side = d.indexOf(Math.min(...d));
    if (side === 0) return [-28, clamp(ty + (Math.random() - .5) * 80, 16, H - 16)];
    if (side === 1) return [W + 28, clamp(ty + (Math.random() - .5) * 80, 16, H - 16)];
    if (side === 2) return [clamp(tx + (Math.random() - .5) * 100, 16, W - 16), -28];
    return [clamp(tx + (Math.random() - .5) * 100, 16, W - 16), H + 28];
  }

  function frameTargets(unit) {
    return [...unit.querySelectorAll("h1,h2,h3,h4,img,figure,article")].filter(el => {
      if (el.closest("pre,code,[data-cv-reveal='off']")) return false;
      if (el.querySelector("h1,h2,h3,h4,img,figure,article")) return false;
      const r = el.getBoundingClientRect();
      return r.width >= 2 && r.height >= 2 && r.bottom > 0 && r.top < innerHeight;
    }).slice(0, 2);
  }

  async function measureBox(job, actor, el) {
    const token = job.token;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    setTool(actor, "measure");
    const gx = Math.max(0, Math.round(r.left - 28));
    const gw = Math.max(8, Math.min(innerWidth, Math.ceil(r.right + 28)) - gx);
    const gy = Math.max(1, Math.round(r.top - 7));
    const guide = jobNode(job, "cv-rv-guide");
    guide.style.setProperty("--c", actor.color);
    guide.style.width = gw + "px";
    guide.style.transform = `translate3d(${gx}px,${gy}px,0) scaleX(0)`;
    await Promise.all([
      moveActor(token, actor, r.left, r.top, .26, 0),
      tween(.2, p => { guide.style.transform = `translate3d(${gx}px,${gy}px,0) scaleX(${p})`; }, token, easeOut)
    ]);
    guard(token);
    actor.press = 1; drawActor(actor);
    await sleep(.03, token);
    guard(token);
    const box = jobNode(job, "cv-rv-box");
    box.innerHTML = '<i></i><i></i><i></i><i></i><b class="cv-rv-dim"></b>';
    box.style.transform = `translate3d(${r.left}px,${r.top}px,0)`;
    box.style.opacity = "0";
    const dim = box.lastChild;
    if (r.bottom + 36 > innerHeight) { dim.style.top = "auto"; dim.style.bottom = "calc(100% + 6px)"; }
    await tween(.28, p => {
      box.style.opacity = String(Math.min(1, p * 8));
      box.style.width = (r.width * p) + "px";
      box.style.height = (r.height * p) + "px";
      dim.textContent = Math.round(r.width * p) + " × " + Math.round(r.height * p);
      actor.x = r.left + r.width * p; actor.y = r.top + r.height * p; drawActor(actor);
    }, token, easeInOut);
    guard(token);
    await sleep(.04, token);
    guard(token);
    await tween(.15, p => { box.style.opacity = String(1 - p); dim.style.opacity = String(1 - p); }, token);
    guard(token);
    discardNode(job, box); discardNode(job, guide);
  }

  async function splash(job) {
    const hero = job.unit.hero;
    if (!hero) return;
    const anchor = hero.querySelector(".avatar");
    if (!anchor) return;
    const r = anchor.getBoundingClientRect();
    if (r.width < 2 || r.bottom <= 0 || r.top >= innerHeight) return;
    job.anchor = anchor;
    anchor.classList.add("cv-rv-anchor");
    const token = job.token;
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const n = Math.min(8, Math.max(5, Math.round(innerWidth / 220) + 3));
    const ring = clamp(r.width * .62 + 14, 46, 122);
    const parts = [];
    try {
      for (let i = 0; i < n; i++) {
        const ang = i / n * Math.PI * 2 - .35;
        const side = i % 4;
        let sx, sy;
        if (side === 0) { sx = -26; sy = clamp(cy + (Math.random() - .5) * innerHeight * .6, 10, innerHeight - 10); }
        else if (side === 1) { sx = innerWidth + 26; sy = clamp(cy + (Math.random() - .5) * innerHeight * .6, 10, innerHeight - 10); }
        else if (side === 2) { sx = clamp(cx + (Math.random() - .5) * innerWidth * .6, 10, innerWidth - 10); sy = -26; }
        else { sx = clamp(cx + (Math.random() - .5) * innerWidth * .6, 10, innerWidth - 10); sy = innerHeight + 26; }
        const a = createActor(job, sx, sy, ["arrow", "ibeam", "measure"][i % 3]);
        parts.push({ a, ang, rad: ring * (.82 + (i % 3) * .13), dir: i % 3 === 0 ? -1 : 1 });
      }
      await Promise.all(parts.map(q => moveActor(token, q.a, cx + Math.cos(q.ang) * q.rad, cy + Math.sin(q.ang) * q.rad, .34 + Math.random() * .08)));
      guard(token);
      await tween(.9, p => {
        for (const q of parts) {
          const ang = q.ang + p * q.dir * 1.08;
          q.a.x = cx + Math.cos(ang) * q.rad; q.a.y = cy + Math.sin(ang) * q.rad;
          drawActor(q.a);
        }
      }, token);
      guard(token);
    } finally {
      if (job.anchor === anchor) { anchor.classList.remove("cv-rv-anchor"); job.anchor = null; }
      for (const q of parts) { if (job.actors.delete(q.a)) leaveAsync(q.a); }
    }
  }

  let segmenter = null;
  try { if (typeof Intl !== "undefined" && Intl.Segmenter) segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" }); } catch (_) {}

  function textPieces(el) {
    const walker = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        const parent = node.parentElement;
        if (!parent || parent.closest("pre,code,kbd,samp,script,style,noscript,textarea,svg,button,select,[hidden],[aria-hidden='true'],.copy,[data-cv-reveal='off']")) return NodeFilter.FILTER_REJECT;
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

  function collectTextTasks(unit) {
    if (!HAS_HIGHLIGHT) return [];
    const skip = "pre,code,kbd,samp,script,style,noscript,textarea,select,button,[hidden],[aria-hidden='true'],.copy,#comments,[data-cv-reveal='off']";
    const tasks = [];
    for (const el of unit.querySelectorAll("h1,h2,h3,h4,p,li,figcaption")) {
      if (tasks.length >= MAX_BLOCKS) break;
      if (el.closest(skip) || el.querySelector("h1,h2,h3,h4,p,li,figcaption")) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1 || r.bottom <= 0 || r.top >= innerHeight + 40) continue;
      if (el.textContent.trim().length > MAX_CHARS + 30) continue;
      const data = textPieces(el);
      if (!data.units.length || data.units.length > MAX_CHARS) continue;
      tasks.push({ el, pieces: data.pieces, units: data.units, total: data.units.length });
    }
    return tasks;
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

  function addMask(job, task) {
    const slot = acquireSlot();
    if (slot < 0) return false;
    task.slot = slot;
    task.name = "cv-rv-t" + slot;
    job.slots.add(slot);
    CSS.highlights.set(task.name, new Highlight(...rangesFor(task.pieces, 0)));
    return true;
  }

  function showJob(job) {
    if (job.closed || job.revealed) return;
    job.revealed = true;
    sweepElements(job);
    job.el.classList.remove("cv-rv-wait");
    pump();
  }

  async function typeBlock(job, actor, task) {
    const token = job.token;
    guard(token);
    const slot = task.slot, name = task.name;
    const mask = count => {
      if (count >= task.total) CSS.highlights.delete(name);
      else CSS.highlights.set(name, new Highlight(...rangesFor(task.pieces, count)));
    };
    const caret = jobNode(job, "cv-rv-caret");
    caret.style.setProperty("--c", actor.color);
    setTool(actor, "ibeam");
    try {
      const first = task.units[0];
      let range = doc.createRange();
      range.setStart(first.node, first.start); range.setEnd(first.node, first.start + first.len);
      let br = range.getBoundingClientRect();
      if (!br.width && !br.height) br = task.el.getBoundingClientRect();
      await moveActor(token, actor, br.left + 1, br.top + br.height * .55, .3);
      guard(token);
      actor.press = 1; drawActor(actor);
      await sleep(.05, token);
      guard(token);
      const base = Math.max(12, Math.min(44, 1500 / Math.max(1, task.total)));
      for (let i = 0; i < task.units.length; i++) {
        const u = task.units[i];
        range = doc.createRange(); range.setStart(u.node, u.start); range.setEnd(u.node, u.start + u.len);
        br = range.getBoundingClientRect();
        if (br.width || br.height) {
          actor.x = br.left + 1; actor.y = br.top + br.height * .52; drawActor(actor);
          caret.style.transform = `translate3d(${br.left}px,${br.top}px,0)`;
          caret.style.height = Math.max(1, br.height) + "px";
        }
        let d = base * (.82 + Math.random() * .33);
        if (/\s/.test(u.ch)) d *= .72;
        else if (/[.,!?;:，。！？；：、]/.test(u.ch)) d *= 1.55;
        await sleep(d / 1000, token);
        guard(token);
        mask(i + 1);
        if (!i) showJob(job);
      }
    } finally {
      if (!job.closed) {
        caret.remove(); job.nodes.delete(caret); dropOverlay();
        if (job.slots.delete(slot)) releaseSlot(slot);
      }
    }
  }

  async function runJob(job) {
    const token = job.token;
    const unit = job.el;
    const splashTask = job.unit.hero
      ? splash(job).catch(error => { if (error !== CANCEL && !stopped) console.warn("[cvooc-reveal]", error); })
      : Promise.resolve();
    guard(token);
    const targets = frameTargets(unit);
    const probe = targets[0] ? targets[0].getBoundingClientRect() : unit.getBoundingClientRect();
    const origin = edgeStart(probe.left + Math.min(100, probe.width / 2), probe.top + Math.min(32, probe.height / 2));
    const measurer = createActor(job, origin[0], origin[1], "measure");
    for (const target of targets) { await measureBox(job, measurer, target); guard(token); }
    await splashTask;
    guard(token);
    job.actors.delete(measurer);
    retireActor(measurer);
    const tasks = [];
    for (const task of collectTextTasks(unit)) {
      if (!addMask(job, task)) break;
      tasks.push(task);
    }
    const workers = Math.min(2, tasks.length);
    const team = [];
    if (workers) {
      const r = unit.getBoundingClientRect();
      for (let i = 0; i < workers; i++) {
        const p = edgeStart(r.left + r.width * .5, clamp(r.top + 60, 0, innerHeight));
        team.push(createActor(job, p[0], p[1], "ibeam"));
      }
    }
    if (!workers) showJob(job);
    let next = 0;
    if (workers) {
      await Promise.all(team.map(async actor => {
        while (next < tasks.length && !token.dead) {
          const task = tasks[next++];
          await typeBlock(job, actor, task);
          guard(token);
        }
      }));
      guard(token);
    }
    if (!job.revealed) showJob(job);
    if (job.sweepEnd && clock < job.sweepEnd) {
      await sleep(job.sweepEnd - clock, token);
      guard(token);
    }
    for (const actor of team) { job.actors.delete(actor); retireActor(actor); }
  }

  function closeJob(job, leave = true) {
    if (job.closed) return;
    job.closed = true;
    const unit = job.unit;
    unit.state = "done";
    if (io) io.unobserve(job.el);
    job.el.classList.remove("cv-rv-unit", "cv-rv-wait");
    if (job.anchor) { job.anchor.classList.remove("cv-rv-anchor"); job.anchor = null; }
    for (const slot of [...job.slots]) { releaseSlot(slot); job.slots.delete(slot); }
    for (const node of [...job.nodes]) node.remove();
    job.nodes.clear();
    for (const animation of [...job.animations]) { try { animation.cancel(); } catch (_) {} }
    job.animations.clear();
    cancelToken(job.token);
    for (const actor of [...job.actors]) {
      job.actors.delete(actor);
      if (leave && !stopped) leaveAsync(actor); else removeActor(actor);
    }
    dropOverlay();
  }

  function pump() {
    if (stopped || scrollTimer) return;
    while (activeJobs.size < CONCURRENCY && queue.length) {
      const unit = queue.shift();
      if (!unit || unit.state !== "queued" || !unit.el.isConnected) continue;
      const rect = unit.el.getBoundingClientRect();
      if (rect.bottom <= 0 || rect.top >= innerHeight) { unit.state = "wait"; continue; }
      const heroPreparing = [...activeJobs].some(job => job.unit.hero && !job.revealed);
      if (heroPreparing && !unit.hero) { queue.unshift(unit); break; }
      unit.state = "active";
      const job = {
        unit, el: unit.el, token: makeToken(), actors: new Set(), nodes: new Set(),
        animations: new Set(), slots: new Set(), closed: false, anchor: null, sweepEnd: 0
      };
      activeJobs.add(job);
      runJob(job).catch(error => {
        if (error !== CANCEL && !stopped) console.warn("[cvooc-reveal]", error);
      }).finally(() => {
        closeJob(job, true);
        activeJobs.delete(job);
        pump();
        if (!activeJobs.size && !queue.length && pointer) endPointer(true);
      });
    }
  }

  function flushPending() {
    ioTimer = 0;
    const readyUnits = [...pending].sort((a, b) => a.order - b.order);
    pending.clear();
    for (const unit of readyUnits) if (unit.state === "wait") { unit.state = "queued"; queue.push(unit); }
    pump();
  }

  function onIntersect(entries) {
    for (const entry of entries) {
      const unit = unitByEl.get(entry.target);
      if (!unit || unit.state !== "wait") continue;
      if (entry.isIntersecting) pending.add(unit); else pending.delete(unit);
    }
    clearTimeout(ioTimer);
    if (pending.size) ioTimer = setTimeout(flushPending, 160);
  }

  function beginObservation() {
    if (stopped) return;
    started = true;
    io = new IntersectionObserver(onIntersect, { rootMargin: "0px 0px -12% 0px", threshold: 0 });
    for (const unit of units) io.observe(unit.el);
  }

  function pointerTick(dt) {
    if (!pointer) return;
    if (stopped || clock - pointer.lastAt > 1.4 || clock - pointer.started > 6) { endPointer(true); return; }
    const age = clock - pointer.started;
    for (const a of [...pointer.actors]) {
      const ang = a.ang + clock * a.dir * a.speed;
      const rad = a.rad * (.93 + .07 * Math.sin(clock * 1.8 + a.wobble));
      const tx = pointer.x + Math.cos(ang) * rad;
      const ty = pointer.y + Math.sin(ang) * rad * .86;
      const dx = tx - a.x, dy = ty - a.y;
      const entry = age < .5;
      const k = entry ? 7 : a.k;
      const damping = entry ? 5.2 : 2 * Math.sqrt(a.k) * .92;
      a.vx += (dx * k - a.vx * damping) * dt;
      a.vy += (dy * k - a.vy * damping) * dt;
      a.x += a.vx * dt; a.y += a.vy * dt;
      if (a.shape === "arrow" && Math.hypot(a.vx, a.vy) > 12) a.targetAngle = Math.atan2(a.vy, a.vx) * 180 / Math.PI + 90;
      drawActor(a);
    }
  }

  function endPointer(leave) {
    if (!pointer) return;
    tickers.delete(pointerTick);
    const session = pointer; pointer = null;
    for (const a of [...session.actors]) {
      session.actors.delete(a);
      if (leave && !stopped) hurryActor(a); else removeActor(a);
    }
  }

  function onPointerMove(event) {
    if (stopped || !started || event.pointerType !== "mouse") return;
    if (pointer) { pointer.x = event.clientX; pointer.y = event.clientY; pointer.lastAt = clock; return; }
    // The pointer troupe belongs to the reveal, not to every later mouse move.
    if (!activeJobs.size) return;
    const n = Math.min(7, Math.max(4, Math.round(innerWidth / 210)));
    const session = { actors: new Set(), x: event.clientX, y: event.clientY, started: clock, lastAt: clock };
    pointer = session;
    for (let i = 0; i < n; i++) {
      const side = Math.floor(Math.random() * 4);
      const r = Math.random();
      const sx = side === 0 ? -24 : side === 1 ? innerWidth + 24 : innerWidth * r;
      const sy = side === 2 ? -24 : side === 3 ? innerHeight + 24 : innerHeight * r;
      const a = createActor(session, sx, sy, i % 3 === 0 ? "ibeam" : "arrow");
      a.ang = i / n * Math.PI * 2;
      a.dir = i % 4 === 3 ? -1 : 1;
      a.speed = 1.6 + Math.random() * 1.2;
      a.rad = 28 + Math.random() * 28;
      a.k = 2.4 + Math.random() * 2;
      a.wobble = Math.random() * Math.PI * 2;
      a.vx = 0; a.vy = 0;
    }
    tickers.add(pointerTick);
    ensureLoop();
  }

  function interrupt() {
    if (stopped) return;
    for (const job of [...activeJobs]) closeJob(job, true);
    if (pointer) endPointer(true);
    for (const a of [...actors]) hurryActor(a);
  }

  function onScroll() {
    if (stopped) return;
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
      scrollTimer = 0;
      if (stopped) return;
      interrupt();
      pump();
    }, 140);
  }

  function onResize() {
    if (stopped) return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { resizeTimer = 0; if (!stopped) { interrupt(); pump(); } }, 120);
  }

  function onVisibility() {
    if (doc.hidden) {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0; running = false;
    } else ensureLoop();
  }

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
      const unit = { el, order: units.length, state: "wait", hero: null };
      units.push(unit); unitByEl.set(el, unit);
      el.classList.add("cv-rv-unit", "cv-rv-wait");
    }
    const hero = doc.querySelector(".home-main .hero");
    if (hero) for (const unit of units) if (unit.el === hero || unit.el.contains(hero)) { unit.hero = hero; break; }
    html.classList.add("cv-rv-ready");
    addEventListener("scroll", onScroll, { passive: true });
    addEventListener("resize", onResize, { passive: true });
    addEventListener("pointermove", onPointerMove, { passive: true });
    doc.addEventListener("visibilitychange", onVisibility);
    const fontReady = doc.fonts && doc.fonts.ready ? Promise.resolve(doc.fonts.ready).catch(() => {}) : Promise.resolve();
    Promise.race([fontReady, new Promise(resolve => { fontTimer = setTimeout(resolve, FONT_WAIT); })]).then(() => {
      if (stopped) return;
      clearTimeout(fontTimer); fontTimer = 0;
      try {
        if (typeof IntersectionObserver !== "function") { stop(); return; }
        beginObservation();
      } catch (error) { console.warn("[cvooc-reveal]", error); stop(); }
    }).catch(error => { console.warn("[cvooc-reveal]", error); stop(); });
  }

  function stop() {
    if (stopped) return;
    stopped = true;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0; running = false;
    clearTimeout(ioTimer); clearTimeout(resizeTimer); clearTimeout(fontTimer); clearTimeout(scrollTimer);
    scrollTimer = 0;
    if (io) { try { io.disconnect(); } catch (_) {} io = null; }
    for (const job of [...activeJobs]) closeJob(job, false);
    activeJobs.clear(); queue.length = 0; pending.clear();
    if (pointer) endPointer(false);
    for (const token of [...tokens]) cancelToken(token);
    for (const a of [...actors]) removeActor(a);
    for (const unit of units) unit.el.classList.remove("cv-rv-unit", "cv-rv-wait");
    if (HAS_HIGHLIGHT) for (let i = 0; i < SLOT_COUNT; i++) { slots[i] = false; CSS.highlights.delete("cv-rv-t" + i); }
    timers.clear(); tweens.clear(); tickers.clear();
    if (overlay) { overlay.remove(); overlay = null; }
    html.classList.remove("cv-rv-ready", "cv-rv-live");
    removeEventListener("scroll", onScroll);
    removeEventListener("resize", onResize);
    removeEventListener("pointermove", onPointerMove);
    doc.removeEventListener("visibilitychange", onVisibility);
    if (motion.removeEventListener) motion.removeEventListener("change", onMotion);
    style.remove();
    started = false;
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
