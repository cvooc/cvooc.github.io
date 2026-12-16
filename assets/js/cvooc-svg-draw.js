/*!
 * cvooc-svg-draw.js — zero-dependency SVG line drawing and staged colour reveal.
 *
 * Public API (classic script): CvoocSvgDraw.draw(svgElement, options) -> handle | null
 *
 * The module reads an *inline* <svg> at runtime. It does not know about avatar IDs,
 * paths, layers or order: every visible vector primitive is inspected through computed
 * style and scheduled on one immutable timeline. Fill-only shapes receive a temporary
 * outline on their existing geometry; that outline is faded and every touched style
 * attribute is restored verbatim on completion, interruption or failure.
 */
(() => {
  "use strict";

  const SVG_NS = "http://www.w3.org/2000/svg";
  const GEOMETRY = new Set(["path", "rect", "circle", "ellipse", "line", "polyline", "polygon"]);
  const FADEABLE = new Set(["text", "image", "use", "foreignobject"]);
  const NON_RENDERING = new Set([
    "defs", "symbol", "clippath", "mask", "pattern", "marker", "lineargradient",
    "radialgradient", "filter", "style", "script", "metadata", "title", "desc"
  ]);
  const OPTIONS = Object.freeze({
    duration: 4200,
    outlineRatio: 0.6,
    outlineColor: "auto",
    outlineWidth: null,
    autoplay: true,
    respectReducedMotion: true
  });

  const clamp01 = value => Math.min(1, Math.max(0, value));
  const span = (time, start, end) => end <= start ? (time >= end ? 1 : 0) : clamp01((time - start) / (end - start));
  const inOut = p => p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
  const easeOut = p => 1 - Math.pow(1 - p, 3);
  const number = (value, fallback) => Number.isFinite(value) ? value : fallback;
  const parse = (value, fallback = 0) => number(Number.parseFloat(value), fallback);
  const format = value => String(Number(value.toFixed(4)));
  const styleValue = (el, name, value) => el.style.setProperty(name, value, "important");
  const localName = el => (el.localName || el.tagName || "").toLowerCase();

  function paintVisible(paint) {
    if (!paint) return false;
    const value = paint.trim().toLowerCase();
    if (!value || value === "none" || value === "transparent") return false;
    const color = value.match(/^rgba?\(([^)]+)\)$/);
    if (!color) return true; // URLs (gradients/patterns) and other paint servers are paints.
    const parts = color[1].split(/[\s,\/]+/).filter(Boolean);
    return parts.length < 4 || parse(parts[3], 1) > 0;
  }

  function isInNonRendering(el, root) {
    for (let node = el; node && node !== root.parentNode; node = node.parentElement) {
      if (node.nodeType !== 1) continue;
      if (NON_RENDERING.has(localName(node))) return true;
      if (node.hasAttribute("data-cvooc-svg-skip")) return true;
    }
    return false;
  }

  function isDisplayed(el, root) {
    for (let node = el; node && node !== root.parentNode; node = node.parentElement) {
      if (node.nodeType !== 1) continue;
      const cs = getComputedStyle(node);
      if (cs.display === "none" || cs.opacity === "0") return false;
    }
    const cs = getComputedStyle(el);
    return cs.visibility !== "hidden" && cs.visibility !== "collapse";
  }

  function lineUnits(el, measured) {
    const attr = el.getAttribute("pathLength");
    if (attr !== null) {
      const specified = Number(attr);
      if (Number.isFinite(specified) && specified > 0) return specified;
    }
    return measured;
  }

  function viewportSize(svg) {
    try {
      const box = svg.viewBox && svg.viewBox.baseVal;
      if (box && box.width > 0 && box.height > 0) return { width: box.width, height: box.height };
    } catch (_) { /* a missing/degenerate viewBox falls back to the rendered box. */ }
    const rect = svg.getBoundingClientRect();
    return { width: number(rect.width, 100) || 100, height: number(rect.height, 100) || 100 };
  }

  function makePlan(svg, settings) {
    const items = [];
    const strokeWidths = [];
    const strokeColours = new Map();
    const selector = [...GEOMETRY, ...FADEABLE].join(",");
    for (const el of svg.querySelectorAll(selector)) {
      // Snapshot before any style inspection or write: style attributes are restored verbatim.
      const originalStyle = el.getAttribute("style");
      if (el.namespaceURI !== SVG_NS || isInNonRendering(el, svg) || !isDisplayed(el, svg)) continue;
      const tag = localName(el);
      const cs = getComputedStyle(el);
      const opacity = Math.max(0, parse(cs.opacity, 1));
      const item = {
        el,
        originalStyle,
        trace: null, fill: null, fade: null
      };

      if (GEOMETRY.has(tag)) {
        let measured = 0;
        try { measured = el.getTotalLength(); } catch (_) { /* unsupported geometry stays static. */ }
        const hasLength = Number.isFinite(measured) && measured > 0;
        const strokeOn = hasLength && paintVisible(cs.stroke) && parse(cs.strokeOpacity, 1) > 0 && parse(cs.strokeWidth, 1) > 0;
        const fillOn = tag !== "line" && paintVisible(cs.fill) && parse(cs.fillOpacity, 1) > 0;
        if (!strokeOn && !fillOn) continue;
        if (strokeOn) {
          strokeWidths.push(parse(cs.strokeWidth, 1));
          if (/^rgba?\(/.test(cs.stroke)) strokeColours.set(cs.stroke, (strokeColours.get(cs.stroke) || 0) + 1);
        }
        if (hasLength && (strokeOn || fillOn)) {
          const units = lineUnits(el, measured);
          const margin = Math.max(1, units * 0.01);
          item.trace = {
            synthetic: !strokeOn,
            units, gap: units + margin, hide: units + margin / 2, measured,
            weight: Math.sqrt(Math.max(1, measured)),
            start: 0, end: 0
          };
        } else if (strokeOn || fillOn) {
          // Geometry without a usable length still gets a soft opacity fallback.
          item.fade = { from: 0, to: opacity, start: 0, end: 0 };
        }
        if (fillOn) item.fill = { to: parse(cs.fillOpacity, 1), start: 0, end: 0 };
        if (!item.trace && !item.fill && !item.fade) continue;
        items.push(item);
      } else if (FADEABLE.has(tag)) {
        const rect = el.getBoundingClientRect();
        if (!(rect.width > 0 && rect.height > 0)) continue;
        item.fade = { from: 0, to: opacity, start: 0, end: 0 };
        items.push(item);
      }
    }

    const traced = items.filter(item => item.trace);
    if (!traced.length) return null;

    let popular = "", bestCount = 0;
    for (const [paint, count] of strokeColours) if (count > bestCount) { popular = paint; bestCount = count; }
    const outlineColor = settings.outlineColor === "auto" ? (popular || "#27241a") : String(settings.outlineColor);
    let outlineWidth = settings.outlineWidth === null || settings.outlineWidth === undefined || settings.outlineWidth === "" ? NaN : Number(settings.outlineWidth);
    if (!Number.isFinite(outlineWidth) || outlineWidth < 0) {
      const size = viewportSize(svg);
      const shortest = Math.min(size.width, size.height) || 100;
      if (strokeWidths.length) {
        const ordered = strokeWidths.toSorted((a, b) => a - b);
        const middle = ordered.length >> 1;
        outlineWidth = ordered.length % 2 ? ordered[middle] : (ordered[middle - 1] + ordered[middle]) / 2;
        outlineWidth = Math.min(Math.max(outlineWidth, shortest * 0.004), shortest * 0.025);
      } else outlineWidth = Math.min(Math.max(shortest * 0.01, 0.75), 16);
    }

    return { items, traced, outlineColor, outlineWidth };
  }

  // Lay intervals back-to-back, allowing adjacent reveals to overlap slightly.
  function schedule(entries, from, to, overlap) {
    if (!entries.length) return;
    const last = entries.length - 1;
    let total = 0;
    for (const entry of entries) total += entry.weight;
    const denominator = total - overlap * (total - entries[last].weight);
    const unit = denominator > 0 ? (to - from) / denominator : 0;
    let cursor = from;
    for (const entry of entries) {
      const duration = unit * entry.weight;
      entry.start = cursor;
      entry.end = Math.min(to, cursor + duration);
      cursor += duration * (1 - overlap);
    }
  }

  function reducedMotionQuery() {
    return typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
  }

  const activeByRoot = new WeakMap();

  /**
   * Create and (by default) play the choreography for one inline SVG.
   * Returns null without changing anything when there is nothing that can be drawn.
   */
  function drawSvg(svg, options = {}) {
    if (!svg || svg.nodeType !== 1 || localName(svg) !== "svg" || svg.namespaceURI !== SVG_NS) return null;
    const settings = { ...OPTIONS, ...options };
    const duration = Number.isFinite(Number(settings.duration)) && Number(settings.duration) > 0 ? Number(settings.duration) : OPTIONS.duration;
    settings.duration = duration;
    settings.outlineWidth = options.outlineWidth ?? null;
    const motion = settings.respectReducedMotion === false ? null : reducedMotionQuery();
    if (motion && motion.matches) return null;
    const previous = activeByRoot.get(svg);
    if (previous) previous.finish();

    let plan;
    try { plan = makePlan(svg, settings); } catch (error) { console.warn("[cvooc-svg-draw]", error); return null; }
    if (!plan) return null;

    const { items, traced, outlineColor, outlineWidth } = plan;
    const fills = items.filter(item => item.fill);
    const fades = items.filter(item => item.fade);
    const synthetic = traced.filter(item => item.trace.synthetic);
    const hasPaintSteps = fills.length + fades.length > 0;
    const outro = synthetic.length && hasPaintSteps ? Math.min(280, duration * 0.08) : 0;
    const outlineRatio = hasPaintSteps ? Math.min(0.95, Math.max(0.1, number(Number(settings.outlineRatio), OPTIONS.outlineRatio))) : 1;

    schedule(traced.map(item => item.trace), 0, duration * outlineRatio, 0.08);
    if (hasPaintSteps) {
      const fillStart = duration * outlineRatio;
      const paintEntries = [
        ...fills.map(item => Object.assign(item.fill, { weight: 1 })),
        ...fades.map(item => Object.assign(item.fade, { weight: 1 }))
      ];
      schedule(paintEntries, fillStart, duration - outro, 0.22);
    }
    const fadeStart = duration - outro;

    let state = "ready";
    let elapsed = 0;
    let rafId = 0;
    let lastNow = 0;
    let destroyed = false;

    function removeMotionListener() { if (motion && onMotionChange) motion.removeEventListener("change", onMotionChange); }
    function onMotionChange(event) { if (event.matches) finish(); }

    function restore() {
      for (let i = items.length - 1; i >= 0; i--) {
        const item = items[i];
        if (item.originalStyle === null) {
          item.el.removeAttribute("style");
          // Chrome can leave an empty style attribute behind after a CSSOM write; remove it again.
          if (item.el.hasAttribute("style")) item.el.removeAttribute("style");
        } else item.el.setAttribute("style", item.originalStyle);
      }
      if (activeByRoot.get(svg) === handle) activeByRoot.delete(svg);
    }

    function render(time) {
      for (const item of items) {
        const trace = item.trace;
        if (trace) {
          const p = inOut(span(time, trace.start, trace.end));
          const el = item.el;
          if (trace.synthetic) {
            styleValue(el, "stroke", outlineColor);
            styleValue(el, "stroke-width", format(outlineWidth));
            styleValue(el, "stroke-linecap", "round");
            styleValue(el, "stroke-linejoin", "round");
            styleValue(el, "vector-effect", "none");
            const leave = outro ? 1 - inOut(clamp01((time - fadeStart) / outro)) : 1;
            styleValue(el, "stroke-opacity", format(leave));
          }
          styleValue(el, "stroke-dasharray", `${format(trace.units)} ${format(trace.gap)}`);
          styleValue(el, "stroke-dashoffset", format(trace.hide * (1 - p)));
        }
        if (item.fill) {
          const p = easeOut(span(time, item.fill.start, item.fill.end));
          styleValue(item.el, "fill-opacity", format(item.fill.to * p));
        }
        if (item.fade) {
          const p = easeOut(span(time, item.fade.start, item.fade.end));
          styleValue(item.el, "opacity", format(item.fade.to * p));
        }
      }
    }

    function cancelFrame() { if (rafId) cancelAnimationFrame(rafId); rafId = 0; }
    function finalize(reason) {
      if (destroyed) return;
      destroyed = true;
      cancelFrame();
      removeMotionListener();
      restore();
      state = reason;
      if (reason === "done" && typeof settings.onComplete === "function") {
        try { settings.onComplete(handle); } catch (error) { console.warn("[cvooc-svg-draw]", error); }
      }
    }

    function tick(now) {
      rafId = 0;
      if (destroyed || state !== "playing") return;
      const dt = Math.min(100, Math.max(0, now - lastNow));
      lastNow = now;
      elapsed = Math.min(duration, elapsed + dt);
      try {
        if (elapsed >= duration) { render(duration); finalize("done"); return; }
        render(elapsed);
        rafId = requestAnimationFrame(tick);
      } catch (error) {
        console.warn("[cvooc-svg-draw]", error);
        finalize("cancelled");
      }
    }

    function play() {
      if (destroyed || state === "playing" || state === "done" || state === "cancelled") return handle;
      try { render(elapsed); } catch (error) { console.warn("[cvooc-svg-draw]", error); finalize("cancelled"); return handle; }
      state = "playing";
      lastNow = performance.now();
      rafId = requestAnimationFrame(tick);
      return handle;
    }
    function pause() {
      if (state === "playing") { cancelFrame(); state = "paused"; }
      return handle;
    }
    function seek(ms) {
      if (destroyed || state === "done" || state === "cancelled") return handle;
      cancelFrame();
      elapsed = Math.min(duration, Math.max(0, Number(ms) || 0));
      state = "paused";
      try { render(elapsed); if (elapsed >= duration) finalize("done"); }
      catch (error) { console.warn("[cvooc-svg-draw]", error); finalize("cancelled"); }
      return handle;
    }
    function finish() {
      if (destroyed) return handle;
      elapsed = duration;
      state = "paused";
      finalize("done");
      return handle;
    }
    function cancel() {
      if (destroyed) return handle;
      finalize("cancelled");
      return handle;
    }

    const handle = {
      play, pause, seek, finish, cancel,
      destroy: cancel,
      get state() { return state; },
      get elapsed() { return elapsed; },
      get duration() { return duration; },
      get summary() {
        return Object.freeze({
          elements: items.length, traced: traced.length,
          syntheticOutlines: synthetic.length, fills: fills.length,
          otherFades: fades.length, outlineColor, outlineWidth
        });
      }
    };
    activeByRoot.set(svg, handle);
    if (motion && typeof motion.addEventListener === "function") motion.addEventListener("change", onMotionChange);
    try { render(0); } catch (error) { console.warn("[cvooc-svg-draw]", error); finalize("cancelled"); return null; }
    if (settings.autoplay !== false) play();
    return handle;
  }

  globalThis.CvoocSvgDraw = Object.freeze({ draw: drawSvg, version: "1.0.0" });
})();
