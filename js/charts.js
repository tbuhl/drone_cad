// Minimal SVG chart kit: line chart with crosshair tooltip + reference lines,
// horizontal bar chart with per-bar tooltip. Colours come from CSS variables.
const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, parent) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
};

function niceTicks(min, max, count = 5) {
  const span = max - min || 1;
  const step0 = span / count;
  const mag = Math.pow(10, Math.floor(Math.log10(step0)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= count) || 10 * mag;
  const ticks = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) ticks.push(+v.toFixed(10));
  return ticks;
}

function tooltip(host) {
  let tip = host.querySelector('.chart-tip');
  if (!tip) { tip = document.createElement('div'); tip.className = 'chart-tip'; host.appendChild(tip); }
  return tip;
}

/**
 * series: [{ name, color, points:[{x,y}], dots?, dash? }]  (y = null breaks a line)
 * opts: { xLabel, yLabel, xFmt, yFmt, refs:[{axis:'x'|'y', value, label, anchor?:'start'}], marker:{x,y,label,below?},
 *         bands:[{x0, x1, label}], xMin, xMax, yMin, yMax }
 */
export function lineChart(host, series, opts = {}) {
  host.innerHTML = '';
  host.classList.add('chart');
  const W = host.clientWidth || 360, H = opts.height || 190;
  const m = { l: 44, r: 14, t: 12, b: 34 };
  const iw = W - m.l - m.r, ih = H - m.t - m.b;
  const all = series.flatMap((s) => s.points).filter((p) => p.y != null && Number.isFinite(p.y));
  if (!all.length) return;
  const xs = all.map((p) => p.x), ys = all.map((p) => p.y);
  (opts.refs || []).forEach((r) => (r.axis === 'y' ? ys : xs).push(r.value));
  let x0 = opts.xMin ?? Math.min(...xs), x1 = opts.xMax ?? Math.max(...xs);
  let y0 = opts.yMin ?? Math.min(0, ...ys), y1 = opts.yMax ?? Math.max(...ys) * 1.08;
  if (x1 === x0) x1 = x0 + 1;
  if (y1 === y0) y1 = y0 + 1;
  const yt = niceTicks(y0, y1, 4); y1 = Math.max(y1, yt[yt.length - 1]);
  const xt = niceTicks(x0, x1, 6);
  const sx = (x) => m.l + ((x - x0) / (x1 - x0)) * iw;
  const sy = (y) => m.t + ih - ((y - y0) / (y1 - y0)) * ih;
  const xFmt = opts.xFmt || ((v) => v), yFmt = opts.yFmt || ((v) => v);

  const svg = el('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': opts.aria || '' }, host);
  const g = el('g', {}, svg);
  yt.forEach((v) => {
    el('line', { x1: m.l, x2: m.l + iw, y1: sy(v), y2: sy(v), class: 'grid' }, g);
    el('text', { x: m.l - 6, y: sy(v) + 3.5, class: 'tick', 'text-anchor': 'end' }, g).textContent = yFmt(v);
  });
  xt.forEach((v) => {
    el('text', { x: sx(v), y: m.t + ih + 15, class: 'tick', 'text-anchor': 'middle' }, g).textContent = xFmt(v);
  });
  el('line', { x1: m.l, x2: m.l + iw, y1: sy(y0), y2: sy(y0), class: 'axis' }, g);
  if (opts.xLabel) el('text', { x: m.l + iw, y: H - 4, class: 'axis-label', 'text-anchor': 'end' }, g).textContent = opts.xLabel;
  if (opts.yLabel) el('text', { x: m.l - 38, y: m.t - 2, class: 'axis-label', 'text-anchor': 'start' }, g).textContent = opts.yLabel;

  // Shaded bands (e.g. an unsafe region), labelled.
  (opts.bands || []).forEach((b) => {
    const a = sx(Math.max(x0, Math.min(b.x0, b.x1))), c = sx(Math.min(x1, Math.max(b.x0, b.x1)));
    if (c <= a) return;
    el('rect', { x: a, y: m.t, width: c - a, height: ih, class: 'band' }, g);
    if (b.label) el('text', { x: (a + c) / 2, y: m.t + ih - 6, class: 'band-label', 'text-anchor': 'middle' }, g).textContent = b.label;
  });
  // Reference lines (limits / targets): dashed, secondary ink, named + valued.
  (opts.refs || []).forEach((r) => {
    if (r.axis === 'y') {
      el('line', { x1: m.l, x2: m.l + iw, y1: sy(r.value), y2: sy(r.value), class: 'ref' }, g);
      const left = r.anchor === 'start';
      el('text', { x: left ? m.l + 4 : m.l + iw - 2, y: sy(r.value) - 4, class: 'ref-label', 'text-anchor': left ? 'start' : 'end' }, g).textContent = r.label;
    } else if (r.value >= x0 && r.value <= x1) {
      el('line', { x1: sx(r.value), x2: sx(r.value), y1: m.t, y2: m.t + ih, class: 'ref' }, g);
      el('text', { x: sx(r.value) + (sx(r.value) > m.l + iw * 0.7 ? -4 : 4), y: m.t + 10, class: 'ref-label', 'text-anchor': sx(r.value) > m.l + iw * 0.7 ? 'end' : 'start' }, g).textContent = r.label;
    }
  });

  series.forEach((s) => {
    if (s.dots) {
      s.points.forEach((p) => { if (p.y != null) el('circle', { cx: sx(p.x), cy: sy(p.y), r: 4, fill: s.color, stroke: 'var(--chart-surface)', 'stroke-width': 2 }, g); });
      return;
    }
    let pen = false;
    const d = s.points.map((p) => {
      if (p.y == null || !Number.isFinite(p.y)) { pen = false; return ''; }
      const c = `${pen ? 'L' : 'M'}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`; pen = true; return c;
    }).join('');
    if (s.area) el('path', { d: `${d}L${sx(s.points.at(-1).x)},${sy(y0)}L${sx(s.points[0].x)},${sy(y0)}Z`, fill: s.color, opacity: 0.1 }, g);
    el('path', { d, fill: 'none', stroke: s.color, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', ...(s.dash ? { 'stroke-dasharray': '6 4' } : {}) }, g);
  });
  if (opts.marker && opts.marker.x >= x0 && opts.marker.x <= x1) {
    const mk = opts.marker;
    el('circle', { cx: sx(mk.x), cy: sy(mk.y), r: 5, fill: mk.color || series[0].color, stroke: 'var(--chart-surface)', 'stroke-width': 2 }, g);
    const right = sx(mk.x) > m.l + iw * 0.75;
    el('text', { x: sx(mk.x) + (right ? -9 : 9), y: sy(mk.y) + (mk.below ? 17 : -8), class: 'mark-label', 'text-anchor': right ? 'end' : 'start' }, g).textContent = mk.label;
  }

  // Crosshair + tooltip
  const cross = el('line', { y1: m.t, y2: m.t + ih, class: 'crosshair', visibility: 'hidden' }, g);
  const dots = series.map((s) => el('circle', { r: 4, fill: s.color, stroke: 'var(--chart-surface)', 'stroke-width': 2, visibility: 'hidden' }, g));
  const hit = el('rect', { x: m.l, y: m.t, width: iw, height: ih, fill: 'transparent' }, svg);
  const tip = tooltip(host);
  hit.addEventListener('mousemove', (ev) => {
    const rect = svg.getBoundingClientRect();
    const px = ev.clientX - rect.left;
    const xv = x0 + ((px - m.l) / iw) * (x1 - x0);
    const lines = series.filter((s) => !s.dots);
    const pts = (lines.length ? lines : series).reduce((a, s) => (s.points.length > a.length ? s.points : a), (lines[0] || series[0]).points);
    let idx = 0;
    pts.forEach((p, i) => { if (Math.abs(p.x - xv) < Math.abs(pts[idx].x - xv)) idx = i; });
    const xp = pts[idx].x;
    cross.setAttribute('x1', sx(xp)); cross.setAttribute('x2', sx(xp)); cross.setAttribute('visibility', 'visible');
    let html = `<div class="tip-h">${opts.xName || opts.xLabel || 'x'}: ${xFmt(xp)}</div>`;
    series.forEach((s, k) => {
      const p = s.dots ? s.points.find((q) => q.y != null && Math.abs(q.x - xp) <= (x1 - x0) * 0.025) : s.points.find((q) => Math.abs(q.x - xp) < 1e-9);
      if (!p || p.y == null) { dots[k].setAttribute('visibility', 'hidden'); return; }
      dots[k].setAttribute('cx', sx(p.x)); dots[k].setAttribute('cy', sy(p.y)); dots[k].setAttribute('visibility', 'visible');
      html += `<div><span class="key" style="background:${s.color}"></span>${s.name}: <b>${(s.fmt || yFmt)(p.y)}</b></div>`;
      (s.extra || []).forEach((e) => { html += `<div class="tip-sub">${e.name}: ${e.fmt(p)}</div>`; });
    });
    tip.innerHTML = html;
    tip.style.display = 'block';
    const tx = sx(xp) + 12, tw = tip.offsetWidth;
    tip.style.left = `${tx + tw > W ? sx(xp) - tw - 12 : tx}px`;
    tip.style.top = `${m.t + 4}px`;
  });
  hit.addEventListener('mouseleave', () => {
    tip.style.display = 'none'; cross.setAttribute('visibility', 'hidden');
    dots.forEach((d) => d.setAttribute('visibility', 'hidden'));
  });

  if (series.length > 1) {
    const lg = document.createElement('div'); lg.className = 'legend';
    lg.innerHTML = series.map((s) => `<span><i class="${s.dots ? 'dot' : s.dash ? 'dash' : ''}" style="${s.dash ? `border-color:${s.color}` : `background:${s.color}`}"></i>${s.name}</span>`).join('');
    host.appendChild(lg);
  }
  // Optional playback cursor (simulation replay) and click-to-seek.
  let cur = null;
  if (opts.onSeek) {
    hit.style.cursor = 'pointer';
    hit.addEventListener('click', (ev) => {
      const rect = svg.getBoundingClientRect();
      opts.onSeek(Math.min(x1, Math.max(x0, x0 + ((ev.clientX - rect.left - m.l) / iw) * (x1 - x0))));
    });
  }
  return {
    setCursor(x) {
      if (!cur) cur = el('line', { y1: m.t, y2: m.t + ih, class: 'tcursor' }, g);
      const v = sx(Math.min(x1, Math.max(x0, x)));
      cur.setAttribute('x1', v); cur.setAttribute('x2', v);
    },
  };
}

/** rows: [{ label, value, sub }] – horizontal bars, single series. */
export function barChart(host, rows, opts = {}) {
  host.innerHTML = '';
  host.classList.add('chart');
  const W = host.clientWidth || 360;
  const rowH = 22, gap = 6, labelW = opts.labelW || 92, valW = 64;
  const H = rows.length * (rowH + gap) + 4;
  const max = Math.max(...rows.map((r) => r.value), 1e-9);
  const iw = W - labelW - valW - 8;
  const svg = el('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': opts.aria || '' }, host);
  const tip = tooltip(host);
  rows.forEach((r, i) => {
    const y = i * (rowH + gap) + 2;
    el('text', { x: labelW - 8, y: y + rowH / 2 + 4, class: 'tick strong', 'text-anchor': 'end' }, svg).textContent = r.label;
    const w = Math.max(2, (r.value / max) * iw);
    const bh = Math.min(16, rowH);
    const by = y + (rowH - bh) / 2;
    // 4px rounded data-end, square at the baseline.
    const rr = Math.min(4, w / 2);
    el('path', { d: `M${labelW},${by}H${labelW + w - rr}Q${labelW + w},${by} ${labelW + w},${by + rr}V${by + bh - rr}Q${labelW + w},${by + bh} ${labelW + w - rr},${by + bh}H${labelW}Z`, fill: opts.color || 'var(--series-1)' }, svg);
    el('text', { x: labelW + w + 6, y: y + rowH / 2 + 4, class: 'tick' }, svg).textContent = (opts.fmt || ((v) => v))(r.value);
    const hit = el('rect', { x: 0, y, width: W, height: rowH + gap, fill: 'transparent' }, svg);
    hit.addEventListener('mousemove', (ev) => {
      const rect = host.getBoundingClientRect();
      tip.innerHTML = `<div class="tip-h">${r.label}</div><div><b>${(opts.fmt || ((v) => v))(r.value)}</b>${r.sub ? ` · ${r.sub}` : ''}</div>`;
      tip.style.display = 'block';
      tip.style.left = `${Math.min(ev.clientX - rect.left + 12, W - tip.offsetWidth - 4)}px`;
      tip.style.top = `${y + rowH}px`;
    });
    hit.addEventListener('mouseleave', () => { tip.style.display = 'none'; });
  });
}


/**
 * Scatter chart with an optional Pareto front.
 * points: [{ x, y, front?:bool, hollow?:bool, data }]
 * opts: { xLabel, yLabel, xFmt, yFmt, xLog, refs:[{axis:'y', value, label}], tip:(pt)=>html, onPick:(pt)=>void,
 *         selected: data, frontLabel, otherLabel, hollowLabel }
 */
export function scatterChart(host, points, opts = {}) {
  host.innerHTML = '';
  host.classList.add('chart');
  if (!points.length) return;
  const W = host.clientWidth || 520, H = opts.height || 300;
  const m = { l: 48, r: 16, t: 14, b: 36 };
  const iw = W - m.l - m.r, ih = H - m.t - m.b;
  const tx = opts.xLog ? Math.log10 : (v) => v, itx = opts.xLog ? (v) => 10 ** v : (v) => v;
  const xs = points.map((p) => tx(p.x)), ys = points.map((p) => p.y);
  (opts.refs || []).forEach((r) => r.axis === 'y' && ys.push(r.value));
  let x0 = Math.min(...xs), x1 = Math.max(...xs);
  const pad = (x1 - x0) * 0.04 || 0.5; x0 -= pad; x1 += pad;
  let y0 = Math.min(0, ...ys), y1 = Math.max(...ys) * 1.08;
  const yt = niceTicks(y0, y1, 5); y1 = Math.max(y1, yt[yt.length - 1]);
  let xt;
  if (opts.xLog) {
    xt = [];
    for (let e = Math.floor(x0); e <= Math.ceil(x1); e++) for (const k of [1, 2, 5]) { const v = Math.log10(k) + e; if (v >= x0 && v <= x1) xt.push(v); }
  } else xt = niceTicks(x0, x1, 6);
  const sx = (v) => m.l + ((v - x0) / (x1 - x0)) * iw;
  const sy = (v) => m.t + ih - ((v - y0) / (y1 - y0)) * ih;
  const xFmt = opts.xFmt || ((v) => v), yFmt = opts.yFmt || ((v) => v);
  const svg = el('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': opts.aria || '' }, host);
  const g = el('g', {}, svg);
  yt.forEach((v) => {
    el('line', { x1: m.l, x2: m.l + iw, y1: sy(v), y2: sy(v), class: 'grid' }, g);
    el('text', { x: m.l - 6, y: sy(v) + 3.5, class: 'tick', 'text-anchor': 'end' }, g).textContent = yFmt(v);
  });
  xt.forEach((v) => { el('text', { x: sx(v), y: m.t + ih + 15, class: 'tick', 'text-anchor': 'middle' }, g).textContent = xFmt(itx(v)); });
  el('line', { x1: m.l, x2: m.l + iw, y1: sy(y0), y2: sy(y0), class: 'axis' }, g);
  if (opts.xLabel) el('text', { x: m.l + iw, y: H - 4, class: 'axis-label', 'text-anchor': 'end' }, g).textContent = opts.xLabel;
  if (opts.yLabel) el('text', { x: m.l - 42, y: m.t - 3, class: 'axis-label', 'text-anchor': 'start' }, g).textContent = opts.yLabel;
  (opts.refs || []).forEach((r) => {
    el('line', { x1: m.l, x2: m.l + iw, y1: sy(r.value), y2: sy(r.value), class: 'ref' }, g);
    el('text', { x: m.l + iw - 2, y: sy(r.value) - 4, class: 'ref-label', 'text-anchor': 'end' }, g).textContent = r.label;
  });
  // Front as a step line (each point dominates everything to its right and below).
  const front = points.filter((p) => p.front).sort((a, b) => a.x - b.x);
  if (front.length > 1) {
    let d = '';
    front.forEach((p, i) => { d += i ? `H${sx(tx(p.x)).toFixed(1)}V${sy(p.y).toFixed(1)}` : `M${sx(tx(p.x)).toFixed(1)},${sy(p.y).toFixed(1)}`; });
    el('path', { d, fill: 'none', stroke: 'var(--series-1)', 'stroke-width': 2, 'stroke-linejoin': 'round', opacity: 0.85 }, g);
  }
  // Dominated points first (under), front on top.
  const order = [...points].sort((a, b) => (a.front === b.front ? 0 : a.front ? 1 : -1));
  const dots = order.map((p) => {
    const front = !!p.front, r = front ? 5 : 4;
    const c = el('circle', { cx: sx(tx(p.x)), cy: sy(p.y), r, class: `pt ${front ? 'front' : 'other'}${p.hollow ? ' hollow' : ''}` }, g);
    if (opts.selected && p.data === opts.selected) c.classList.add('sel');
    return { p, c };
  });
  const tip = tooltip(host);
  const hit = el('rect', { x: m.l, y: m.t, width: iw, height: ih, fill: 'transparent', style: opts.onPick ? 'cursor:pointer' : '' }, svg);
  const nearest = (ev) => {
    const rect = svg.getBoundingClientRect(), px = ev.clientX - rect.left, py = ev.clientY - rect.top;
    let best = null, bd = 16 * 16;
    for (const d of dots) { const dx = sx(tx(d.p.x)) - px, dy = sy(d.p.y) - py, dd = dx * dx + dy * dy; if (dd < bd || (dd === bd && d.p.front)) { bd = dd; best = d; } }
    return best;
  };
  let hot = null;
  hit.addEventListener('mousemove', (ev) => {
    const n = nearest(ev);
    if (hot && hot !== n) hot.c.classList.remove('hot');
    hot = n;
    if (!n) { tip.style.display = 'none'; return; }
    n.c.classList.add('hot');
    tip.innerHTML = opts.tip ? opts.tip(n.p) : `${xFmt(n.p.x)} · ${yFmt(n.p.y)}`;
    tip.style.display = 'block';
    const x = sx(tx(n.p.x)) + 12, tw = tip.offsetWidth;
    tip.style.left = `${x + tw > W ? sx(tx(n.p.x)) - tw - 12 : x}px`;
    tip.style.top = `${Math.max(0, sy(n.p.y) - 20)}px`;
  });
  hit.addEventListener('mouseleave', () => { tip.style.display = 'none'; if (hot) hot.c.classList.remove('hot'); hot = null; });
  hit.addEventListener('click', (ev) => { const n = nearest(ev); if (n && opts.onPick) opts.onPick(n.p); });
  const lg = document.createElement('div'); lg.className = 'legend';
  lg.innerHTML = `<span><i class="lg-pt front"></i>${opts.frontLabel || 'Pareto front'}</span><span><i class="lg-pt other"></i>${opts.otherLabel || 'Dominated'}</span>${points.some((p) => p.hollow) ? `<span><i class="lg-pt hollow"></i>${opts.hollowLabel || 'Below target'}</span>` : ''}`;
  host.appendChild(lg);
}
