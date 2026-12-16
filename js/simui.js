// Dynamics tab + Simulation stage: runs js/sim.js on the current design and
// replays it as an animated side view with wind particles, rotor thrust,
// sling and trails; charts share a time cursor with the replay.
import { simulate, defaultSimParams, SCENARIOS } from './sim.js';
import { lineChart } from './charts.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = (d) => new Intl.NumberFormat('en', { minimumFractionDigits: d, maximumFractionDigits: d });
const f0 = nf(0), f1 = nf(1), f2 = nf(2);
const ST = { pass: 'ok', warn: 'warn', fail: 'error' };
const stIcon = (lvl) => `<span class="st ${lvl}" aria-label="${lvl}">${{ ok: '✓', warn: '!', error: '×', info: 'i' }[lvl]}</span>`;
const VERDICT = { pass: 'Pass', warn: 'Marginal', fail: 'Fail' };
const sgn = (v) => { const r = Math.abs(v) < 0.005 ? 0 : v; return (r > 0 ? '+' : r < 0 ? '−' : '±') + f2.format(Math.abs(r)); };

export class SimUI {
  constructor({ host, stage, ctx }) {
    this.host = host; this.stage = stage; this.ctx = ctx;
    this.res = null; this.key = '';
    this.t = 0; this.playing = true; this.speed = 1; this.charts = [];
    this.parts = null; this.lastFrame = 0;
    host.addEventListener('change', (e) => this.onChange(e));
    host.addEventListener('click', (e) => this.onClick(e));
    this.buildStage();
  }

  /* ------------------------------------------------------------ params */
  params(design, r) { return { ...defaultSimParams(design, r), ...(design.sim || {}) }; }
  set(k, v) {
    const d = this.ctx.design();
    this.ctx.commit({ ...(d.sim || {}), [k]: v });
  }
  onChange(e) {
    const t = e.target, k = t.dataset.sp; if (!k) return;
    let v = t.type === 'checkbox' ? t.checked : t.value;
    if (t.type === 'number') {
      if (v === '' && k === 'payloadCdA') v = null;
      else { v = parseFloat(v); if (!Number.isFinite(v)) return; v = Math.min(+t.max || Infinity, Math.max(+t.min || 0, v)); }
    }
    this.set(k, v);
  }
  onClick(e) {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.spv) { const [k, v] = b.dataset.spv.split(':'); this.set(k, v); }
    if (b.dataset.act === 'sim-reset') this.ctx.commit(null);
    if (b.dataset.act === 'sim-stage') this.ctx.showStage();
    if (b.dataset.act === 'sim-replay') { this.t = 0; this.playing = true; this.ctx.showStage(); }
  }

  /* ------------------------------------------------------------- run */
  run(design, r) {
    const p = this.params(design, r);
    const key = JSON.stringify([design, p]);
    if (key === this.key && this.res) return false;
    this.key = key;
    this.res = r?.ok && r.perf.hover ? simulate(design, r, p) : null;
    this.t = 0; this.playing = true; this.trail = null;
    return true;
  }

  render(r, design) {
    const host = this.host;
    if (!r?.ok) { host.innerHTML = `<div class="empty">Select ${esc(r?.missing?.join(', '))} to simulate the design.</div>`; return; }
    if (!r.perf.hover) { host.innerHTML = '<div class="empty">The design cannot hover – nothing to simulate.</div>'; return; }
    this.run(design, r);
    const s = this.res, p = s.params, m = s.metrics, M = s.model;
    const sc = p.scenario, hasHook = r.mp.hasHook && r.mass.payload > 0;
    const num = (k, label, unit, { step = 0.5, min = 0, max = 999, val = p[k], ph = '' } = {}) =>
      `<label class="fld"><span>${label}</span><div class="inp"><input type="number" data-sp="${k}" value="${val ?? ''}" step="${step}" min="${min}" max="${max}" placeholder="${ph}"><em>${unit}</em></div></label>`;
    const seg = (k, opts) => `<div class="seg small">${opts.map(([v, l]) => `<button data-spv="${k}:${v}" class="${p[k] === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    const custom = Object.keys(design.sim || {}).length > 0;

    let h = `<h4>Gust &amp; payload dynamics <small>planar rigid-body model · est.</small></h4>
      <div class="sim-sc">${seg('scenario', Object.entries(SCENARIOS).map(([k, v]) => [k, v.label]))}</div>
      <p class="hint" style="margin-top:6px">${esc(SCENARIOS[sc].hint)}</p>
      <div class="grid2 sim-par">
        ${num('windMs', `Mean wind <span class="muted">${esc(p.windSrc === 'default' ? '' : '· ' + p.windSrc)}</span>`, 'm/s', { max: 30 })}
        <label class="fld"><span>Wind on</span>${seg('axis', [['pitch', 'Nose (pitch)'], ['roll', 'Side (roll)']])}</label>`;
    if (sc === 'gust' || sc === 'step') {
      h += `${num('amp', sc === 'gust' ? 'Gust amplitude' : 'Wind step', 'm/s', { max: 30 })}
        <label class="fld"><span>Direction</span>${seg('dir', [['h', 'Horizontal'], ['v', 'Vertical']])}</label>
        ${num('t0', 'Starts at', 's', { step: 0.5, max: 20 })}
        ${sc === 'gust' ? num('dur', 'Gust duration', 's', { step: 0.5, min: 0.3, max: 20 }) : ''}`;
    } else if (sc === 'turb') {
      h += `${num('ti', 'Turbulence intensity', '%', { step: 1, max: 60 })}
        ${num('altM', 'Height above ground', 'm', { step: 5, min: 5, max: 300 })}
        ${num('seed', 'Random seed', '#', { step: 1, min: 1, max: 9999 })}`;
    } else if (sc === 'motor') {
      h += num('t0', 'Failure at', 's', { step: 0.5, max: 20 });
    }
    if (hasHook) {
      h += `${num('slingM', 'Sling length', 'm', { step: 0.5, max: 60 })}
        ${num('payloadCdA', 'Payload drag area', 'm²', { step: 0.05, max: 10, val: p.payloadCdA, ph: `auto ${f2.format(M.payCdA)}` })}
        <label class="fld chk"><input type="checkbox" data-sp="antiSway" ${p.antiSway ? 'checked' : ''}> Anti-sway control <span class="muted">(swing feedback)</span></label>`;
    }
    h += `${num('duration', 'Simulated time', 's', { step: 5, min: 10, max: 120 })}
      </div>
      <div class="sim-row"><button class="btn small" data-act="sim-replay">▶ Replay on stage</button>${custom ? '<button class="btn small ghost" data-act="sim-reset">Reset scenario</button>' : ''}<span class="muted">${f0.format(s.rec.t.length)} samples · RK4 2 ms</span></div>`;

    // Verdict
    const v = s.verdict;
    h += `<div class="sim-verdict ${v}">
        <div class="sv-h">${stIcon(ST[v])}<b>${VERDICT[v]}</b><span>${esc(SCENARIOS[sc].label)}${sc === 'gust' || sc === 'step' ? ` · ${f1.format(p.amp)} m/s ${p.dir === 'v' ? 'vertical' : 'horizontal'}` : sc === 'turb' ? ` · ${f0.format(p.ti)} %` : ''} in ${f1.format(p.windMs)} m/s mean wind</span></div>
        <ul>${s.checks.map((c) => `<li>${stIcon(ST[c.level] || 'info')}${esc(c.msg)}</li>`).join('')}</ul>
      </div>`;

    // KPIs
    const kpi = (l, v, u, sub, lvl) => `<div class="kpi"><div class="l">${lvl ? stIcon(lvl) : ''}${l}</div><div class="v">${v}<small>${u}</small></div><div class="s">${sub}</div></div>`;
    const lvl = (x, w, f) => (x > f ? 'error' : x > w ? 'warn' : 'ok');
    const calm = m.recovery === 0 && m.maxErr <= 0.3;
    const recKpi = kpi('Recovery', m.recovery == null || calm ? '—' : f1.format(m.recovery), m.recovery == null || calm ? '' : 's',
      calm ? 'never left the 0.3 m band' : m.recovery == null ? (sc === 'turb' ? 'continuous disturbance' : 'did not settle in the run') : 'until back within 0.3 m / 15 %');
    h += `<div class="kpis sim-kpis">
      ${kpi('Position excursion', f2.format(m.maxErr), 'm', m.crashed ? `until loss of control at ${f1.format(m.crashT)} s` : `horizontal ${f2.format(m.maxPos)} · vertical ${f2.format(m.maxAlt)} m`, m.crashed ? 'error' : lvl(m.maxErr, 2, 5))}
      ${kpi('Max tilt', f1.format(m.maxTilt), '°', `trim ${f1.format(m.trimTilt)}° in mean wind`, m.crashed ? 'error' : m.maxTilt > 30 ? 'warn' : 'ok')}
      ${kpi('Peak rotor thrust', f0.format(m.peakUse * 100), '%', `of max · saturated ${f2.format(m.satTime)} s`, m.satTime > 1 ? 'error' : m.peakUse > 0.9 ? 'warn' : 'ok')}
      ${M.sling
        ? kpi('Payload swing', f1.format(m.maxSwing), '°', `from trim ${f1.format(m.trimSwing)}° · cable ${f2.format(m.tensionMin)}–${f2.format(m.tensionMax)} × W`, m.slack ? 'error' : m.maxSwing > 20 || m.tensionMax > 1.6 ? 'warn' : 'ok')
        : recKpi}
      ${M.sling ? recKpi : ''}
      ${kpi('Peak battery power', f1.format(m.peakKw), 'kW', `${m.energyPct >= 0 ? '+' : '−'}${f1.format(Math.abs(m.energyPct))} % energy vs calm hover`)}
    </div>`;

    // Charts
    h += `<h4>Wind <small>at the drone · m/s</small></h4><div class="chart-card"><div id="simChWind"></div></div>
      <h4>Position error <small>from the hold point · m</small></h4><div class="chart-card"><div id="simChPos"></div></div>
      <h4>Attitude${M.sling ? ' &amp; payload swing' : ''} <small>degrees</small></h4><div class="chart-card"><div id="simChAtt"></div></div>
      <h4>Rotor thrust <small>% of max thrust per rotor</small></h4><div class="chart-card"><div id="simChUse"></div></div>
      ${M.sling ? '<h4>Cable tension <small>× payload weight</small></h4><div class="chart-card"><div id="simChTen"></div></div>' : ''}`;

    // Model
    h += `<h4>Model <small>derived from this design</small></h4>
      <table class="data kv">
        <tr><td>Flying mass ${M.sling ? '(body + slung payload)' : ''}</td><td class="n">${M.sling ? `${f1.format(M.mBody)} + ${f1.format(M.mPay)}` : f1.format(M.mBody)} kg</td></tr>
        <tr><td>${p.axis === 'roll' ? 'Roll' : 'Pitch'} inertia (body)</td><td class="n">${f2.format(M.I)} kg·m²</td></tr>
        <tr><td>Rotor thrust time constant <span class="est">est.</span></td><td class="n">${f0.format(M.tauM * 1000)} ms · slew ${f2.format(M.slewKNs)} kN/s</td></tr>
        <tr><td>Controller bandwidth (attitude / position)</td><td class="n">${f1.format(M.wa)} / ${f2.format(M.wp)} rad/s</td></tr>
        ${M.sling ? `<tr><td>Pendulum (${f1.format(M.L)} m sling)</td><td class="n">${f2.format(M.wPend)} rad/s · period ${f1.format(2 * Math.PI / M.wPend)} s</td></tr>` : ''}
        <tr><td>Drag area body${M.sling || M.rigidPay ? ' / payload' : ''} <span class="est">est.</span></td><td class="n">${f2.format(M.fBody)}${M.sling || M.rigidPay ? ` / ${f2.format(M.payCdA)}` : ''} m²</td></tr>
        <tr><td>Induced velocity · tip speed</td><td class="n">${f1.format(M.vh)} · ${f0.format(M.vTip)} m/s</td></tr>
      </table>
      <p class="hint">Planar model of position hold: rigid body in the ${p.axis === 'roll' ? 'roll' : 'pitch'} plane, every rotor a first-order thrust lag (rotor + motor inertia against aerodynamic and back-EMF damping) with a torque-headroom slew limit, airframe drag, rotor H-force (≈ T·V/V<sub>tip</sub>) and the momentum-theory thrust change in vertical gusts. A sling is a tension-only elastic cable (1 cm static stretch), so slack and snatch loads show up. The cascaded PID controller is tuned from the rotor lag like a typical autopilot; real tuning, yaw coupling, sensor noise and downwash on the payload are not modelled. Use it to compare designs and conditions, then confirm in flight test.</p>`;
    host.innerHTML = h;
    this.drawCharts();
    if (this.shown) { this.resize(); this.updateCtl(); this.lastFrame = 0; this.loop(); }
  }

  drawCharts() {
    const s = this.res; if (!s) return;
    const R = s.rec, M = s.model, k = 5;                       // 10 Hz in the charts
    const pick = (arr, f = (v) => v) => R.t.filter((_, i) => i % k === 0).map((t, j) => ({ x: t, y: f(arr[j * k]) }));
    const tFmt = (v) => f0.format(v);
    const seek = (x) => { this.t = x; this.playing = false; this.updateCtl(); this.draw(); };
    const base = { xLabel: 'time (s)', xName: 'Time (s)', height: 150, onSeek: seek };
    this.charts = [];
    const add = (id, series, opts) => { const host = $(id, this.host); if (host) this.charts.push(lineChart(host, series, { ...base, ...opts, xFmt: tFmt })); };
    add('#simChWind', [
      { name: 'Horizontal', color: 'var(--series-1)', points: pick(R.wx), fmt: (v) => `${f1.format(v)} m/s` },
      { name: 'Vertical', color: 'var(--series-2)', points: pick(R.wz), fmt: (v) => `${f1.format(v)} m/s` },
    ], { yLabel: 'm/s', yFmt: (v) => f0.format(v), aria: 'Wind speed over time' });
    add('#simChPos', [
      { name: 'Horizontal', color: 'var(--series-1)', points: pick(R.x), fmt: (v) => `${f2.format(v)} m` },
      { name: 'Vertical', color: 'var(--series-2)', points: pick(R.z), fmt: (v) => `${f2.format(v)} m` },
    ], { yLabel: 'm', yFmt: (v) => f1.format(v), aria: 'Position error over time' });
    add('#simChAtt', [
      { name: 'Tilt', color: 'var(--series-1)', points: pick(R.th), fmt: (v) => `${f1.format(v)}°` },
      ...(M.sling ? [{ name: 'Payload swing', color: 'var(--series-2)', points: pick(R.swing), fmt: (v) => `${f1.format(v)}°` }] : []),
    ], { yLabel: '°', yFmt: (v) => f0.format(v), aria: 'Tilt and payload swing over time' });
    add('#simChUse', [
      { name: 'Most loaded rotor', color: 'var(--series-1)', points: pick(R.use, (v) => v * 100), fmt: (v) => `${f0.format(v)} %` },
      { name: 'Least loaded rotor', color: 'var(--series-2)', points: pick(R.useMin, (v) => v * 100), fmt: (v) => `${f0.format(v)} %` },
    ], { yLabel: '%', yMin: 0, yFmt: (v) => f0.format(v), refs: [{ axis: 'y', value: 100, label: 'max thrust' }], aria: 'Rotor thrust over time' });
    if (M.sling) add('#simChTen', [
      { name: 'Cable tension', color: 'var(--series-1)', points: pick(R.tension), fmt: (v) => `${f2.format(v)} × W` },
    ], { yLabel: '× W', yMin: 0, yFmt: (v) => f1.format(v), refs: [{ axis: 'y', value: 1, label: 'static', anchor: 'start' }], aria: 'Cable tension over time' });
    this.charts.forEach((c) => c.setCursor(this.t));
  }

  /* ------------------------------------------------------------- stage */
  buildStage() {
    const el = document.createElement('div');
    el.className = 'sim-stage'; el.hidden = true;
    el.innerHTML = `
      <canvas class="sim-cv"></canvas>
      <div class="sim-hud" id="simHud"></div>
      <div class="sim-legend"><span><i class="ln" style="background:var(--series-1)"></i>Drone CoG path</span><span><i class="ln" style="background:var(--series-2)"></i>Payload path</span><span><i class="ln wind"></i>Wind</span><span><i class="ln thr"></i>Rotor thrust (red &gt; 90 %)</span></div>
      <div class="sim-ctl">
        <button class="btn small" data-c="play" title="Play / pause (space)">❚❚</button>
        <button class="btn small ghost" data-c="restart" title="Restart">⟲</button>
        <input type="range" min="0" max="1000" value="0" step="1" aria-label="Time">
        <span class="sim-time">0.0 s</span>
        <div class="seg small" data-c="speed"><button data-s="0.25">¼×</button><button data-s="0.5">½×</button><button data-s="1" class="on">1×</button><button data-s="2">2×</button></div>
      </div>
      <div class="sim-empty" hidden></div>`;
    this.stage.appendChild(el);
    this.el = el;
    this.cv = $('canvas', el);
    const ctl = $('.sim-ctl', el);
    ctl.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.c === 'play') { if (this.res && this.t >= this.res.rec.t.at(-1)) this.t = 0; this.playing = !this.playing; }
      if (b.dataset.c === 'restart') { this.t = 0; this.playing = true; this.trail = null; }
      if (b.dataset.s) { this.speed = +b.dataset.s; ctl.querySelectorAll('[data-s]').forEach((x) => x.classList.toggle('on', x === b)); }
      this.updateCtl(); this.loop();
    });
    $('input[type=range]', el).addEventListener('input', (e) => {
      if (!this.res) return;
      this.t = (+e.target.value / 1000) * this.res.rec.t.at(-1); this.playing = false; this.updateCtl(); this.draw();
    });
    document.addEventListener('keydown', (e) => {
      if (this.el.hidden || e.key !== ' ' || e.target.closest('input, textarea, select, button')) return;
      e.preventDefault(); this.playing = !this.playing; this.updateCtl(); this.loop();
    });
    new ResizeObserver(() => { if (this.shown) { this.resize(); this.draw(); } }).observe(el);
    this.particles = Array.from({ length: 170 }, () => ({ x: Math.random(), y: Math.random(), s: 0.6 + Math.random() * 0.8 }));
  }
  get shown() { return !this.el.hidden; }
  show(on) {
    this.el.hidden = !on;
    this.stage.classList.toggle('sim-on', on);
    if (on) { this.resize(); this.lastFrame = 0; this.loop(); }
  }
  resize() {
    const r = this.el.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    this.W = r.width; this.H = r.height;
    this.cv.width = Math.max(1, Math.round(r.width * dpr)); this.cv.height = Math.max(1, Math.round(r.height * dpr));
    this.cv.style.width = r.width + 'px'; this.cv.style.height = r.height + 'px';
    this.dpr = dpr;
  }
  updateCtl() {
    const s = this.res; if (!s) return;
    const T = s.rec.t.at(-1);
    $('[data-c=play]', this.el).textContent = this.playing ? '❚❚' : '▶';
    $('input[type=range]', this.el).value = Math.round((this.t / T) * 1000);
    $('.sim-time', this.el).textContent = `${f1.format(this.t)} / ${f0.format(T)} s`;
    this.charts.forEach((c) => c.setCursor(this.t));
  }
  loop() {
    if (this.raf) return;
    const step = (ts) => {
      this.raf = 0;
      if (!this.shown) return;
      const dt = this.lastFrame ? Math.min(0.1, (ts - this.lastFrame) / 1000) : 0;
      this.lastFrame = ts;
      if (this.res && this.playing) {
        this.t += dt * this.speed;
        const T = this.res.rec.t.at(-1);
        if (this.t >= T) { this.t = T; this.playing = false; }
        this.updateCtl();
      }
      this.advanceParticles(dt * (this.playing ? this.speed : 0));
      this.draw();
      if (this.playing) this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  }

  sample() {
    const R = this.res.rec, n = R.t.length;
    const f = Math.min(n - 1, Math.max(0, (this.t - R.t[0]) / ((R.t[n - 1] - R.t[0]) / (n - 1))));
    const i = Math.floor(f), j = Math.min(n - 1, i + 1), a = f - i;
    const L = (arr) => (arr[i] == null ? null : arr[i] + (arr[j] - arr[i]) * a);
    return { i, x: L(R.x), z: L(R.z), th: L(R.th), wx: L(R.wx), wz: L(R.wz), px: L(R.px), pz: L(R.pz), swing: L(R.swing), tension: L(R.tension), use: L(R.use), Tr: R.Tr[i] };
  }
  advanceParticles(dt) {
    if (!this.res || !dt || !this.scale) return;
    const q = this.sample();
    const vx = (q.wx * this.scale) / this.W, vy = (-q.wz * this.scale) / this.H;
    for (const p of this.particles) {
      p.x += vx * dt * p.s; p.y += vy * dt * p.s;
      if (p.x > 1) { p.x -= 1; p.y = Math.random(); } else if (p.x < 0) { p.x += 1; p.y = Math.random(); }
      if (p.y > 1) p.y -= 1; else if (p.y < 0) p.y += 1;
    }
  }

  draw() {
    const cx = this.cv.getContext('2d'); if (!cx || !this.W) return;
    const W = this.W, H = this.H, dpr = this.dpr;
    cx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const css = getComputedStyle(this.el);
    const col = (v) => css.getPropertyValue(v).trim();
    cx.fillStyle = '#10141a'; cx.fillRect(0, 0, W, H);
    const empty = $('.sim-empty', this.el);
    if (!this.res) { empty.style.display = 'flex'; empty.textContent = 'Open the Dynamics tab to set up a gust scenario.'; return; }
    empty.style.display = 'none';
    const s = this.res, M = s.model, m = s.metrics, q = this.sample();
    // World → screen: fit the drone, sling and the worst excursion.
    const span = M.span, Ls = M.sling ? M.L + 0.6 : 0;
    const reachX = span + m.maxPos + (M.sling ? Ls * Math.sin(Math.min(1.2, ((m.maxSwing || 0) + Math.abs(m.trimSwing)) / 57.3)) : 0) + 0.8;
    const reachUp = span * 0.4 + m.maxAlt + 1, reachDown = Math.max(M.gearH + 0.5, Ls + 0.6) + m.maxAlt;
    const sc = this.scale = Math.max(8, Math.min((W - 40) / (2 * reachX), (H - 110) / (reachUp + reachDown)));
    const ox = W / 2, oy = 50 + reachUp * sc + (H - 110 - (reachUp + reachDown) * sc) / 2;
    const X = (x) => ox + x * sc, Y = (z) => oy - z * sc;

    // Metric grid
    const stepM = [0.25, 0.5, 1, 2, 5, 10, 20].find((v) => v * sc >= 48) || 50;
    cx.strokeStyle = col('--grid') || '#262c35'; cx.lineWidth = 1; cx.font = '10px ' + (col('--font') || 'sans-serif'); cx.fillStyle = col('--text-3');
    for (let gx = Math.ceil(-ox / sc / stepM) * stepM; X(gx) < W; gx += stepM) { cx.beginPath(); cx.moveTo(Math.round(X(gx)) + 0.5, 0); cx.lineTo(Math.round(X(gx)) + 0.5, H); cx.stroke(); }
    for (let gz = Math.floor(oy / sc / stepM) * stepM; Y(gz) < H; gz -= stepM) { cx.beginPath(); cx.moveTo(0, Math.round(Y(gz)) + 0.5); cx.lineTo(W, Math.round(Y(gz)) + 0.5); cx.stroke(); }
    // scale bar
    cx.strokeStyle = col('--text-2'); cx.lineWidth = 2; cx.beginPath(); cx.moveTo(16, H - 66); cx.lineTo(16 + stepM * sc, H - 66); cx.stroke();
    cx.fillStyle = col('--text-2'); cx.fillText(`${stepM} m`, 16, H - 72);

    // Wind particles
    const ws = Math.hypot(q.wx, q.wz) || 0.01;
    cx.strokeStyle = 'rgba(154,164,178,0.35)'; cx.lineWidth = 1.2;
    const len = Math.min(40, 3 + ws * 1.6);
    cx.beginPath();
    for (const p of this.particles) {
      const px = p.x * W, py = p.y * H;
      cx.moveTo(px, py); cx.lineTo(px - (q.wx / ws) * len * p.s, py + (q.wz / ws) * len * p.s);
    }
    cx.stroke();

    // Hold point
    cx.strokeStyle = col('--text-3'); cx.lineWidth = 1; cx.setLineDash([4, 4]);
    cx.beginPath(); cx.moveTo(X(0) - 14, Y(0)); cx.lineTo(X(0) + 14, Y(0)); cx.moveTo(X(0), Y(0) - 14); cx.lineTo(X(0), Y(0) + 14); cx.stroke();
    cx.setLineDash([]);

    // Trails (last 8 s)
    const R = s.rec, i0 = Math.max(0, q.i - 400);
    const trail = (xs, zs, c) => {
      cx.strokeStyle = c; cx.lineWidth = 2; cx.globalAlpha = 0.75; cx.beginPath();
      let first = true;
      for (let i = i0; i <= q.i; i++) { if (xs[i] == null) continue; if (first) { cx.moveTo(X(xs[i]), Y(zs[i])); first = false; } else cx.lineTo(X(xs[i]), Y(zs[i])); }
      cx.stroke(); cx.globalAlpha = 1;
    };
    trail(R.x, R.z, col('--series-1'));
    if (M.sling) trail(R.px, R.pz, col('--series-2'));

    // Body frame transform helpers (sim x = −body coordinate; θ CCW positive)
    const th = (q.th * Math.PI) / 180, c = Math.cos(th), sn = Math.sin(th);
    const B = (l, y) => [X(q.x + l * c - y * sn), Y(q.z + l * sn + y * c)];

    // Sling + payload
    if (M.sling && q.px != null) {
      const [hx, hy] = B(M.hook.l, M.hook.y);
      const slack = q.tension != null && q.tension < 0.05;
      cx.strokeStyle = slack ? col('--critical') : col('--text-2'); cx.lineWidth = 1.5;
      if (slack) cx.setLineDash([5, 4]);
      cx.beginPath(); cx.moveTo(hx, hy); cx.lineTo(X(q.px), Y(q.pz)); cx.stroke(); cx.setLineDash([]);
      const side = Math.max(0.25, Math.cbrt(M.mPay / 400)) * sc;
      cx.save(); cx.translate(X(q.px), Y(q.pz)); cx.rotate(Math.atan2(X(q.px) - hx, Y(q.pz) - hy) * -1);
      cx.fillStyle = '#3a3226'; cx.strokeStyle = col('--series-2'); cx.lineWidth = 1.5;
      cx.fillRect(-side / 2, 0, side, side * 0.8); cx.strokeRect(-side / 2, 0, side, side * 0.8);
      cx.restore();
    }

    // Airframe
    const arms = M.arm, lo = Math.min(...arms), hi = Math.max(...arms);
    cx.lineCap = 'round';
    cx.strokeStyle = '#8b95a3'; cx.lineWidth = Math.max(2, 0.05 * sc);
    cx.beginPath(); cx.moveTo(...B(lo, M.armY)); cx.lineTo(...B(hi, M.armY)); cx.stroke();
    // landing gear
    cx.lineWidth = Math.max(1.5, 0.025 * sc); cx.strokeStyle = '#6b7583';
    const gH = M.gearH, gw = M.hubR * 1.1;
    cx.beginPath();
    cx.moveTo(...B(-gw * 0.5, M.armY)); cx.lineTo(...B(-gw, M.armY - gH));
    cx.moveTo(...B(gw * 0.5, M.armY)); cx.lineTo(...B(gw, M.armY - gH));
    cx.moveTo(...B(-gw * 1.25, M.armY - gH)); cx.lineTo(...B(gw * 1.25, M.armY - gH));
    cx.stroke();
    // hub body
    const hub = [[-M.hubR, M.armY + 0.06], [M.hubR, M.armY + 0.06], [M.hubR * 0.85, M.armY - 0.1], [-M.hubR * 0.85, M.armY - 0.1]].map(([l, y]) => B(l, y));
    cx.fillStyle = '#2b323d'; cx.strokeStyle = '#9aa4b2'; cx.lineWidth = 1.2;
    cx.beginPath(); hub.forEach((pt, k) => (k ? cx.lineTo(...pt) : cx.moveTo(...pt))); cx.closePath(); cx.fill(); cx.stroke();
    // Rotors (edge-on discs) and one thrust arrow per rotor station.
    const Tr = q.Tr || [];
    const stations = new Map();
    arms.forEach((l, k) => {
      const key = l.toFixed(3);
      if (!stations.has(key)) stations.set(key, { l, ys: [], T: 0 });
      const st = stations.get(key); st.ys.push(M.rotY[k]); st.T = Math.max(st.T, Tr[k] || 0);
    });
    const ux = -sn, uy = -c;                                    // body "up" in screen coordinates
    for (const st of stations.values()) {
      const yTop = Math.max(...st.ys), yBot = Math.min(...st.ys);
      cx.strokeStyle = '#6b7583'; cx.lineWidth = Math.max(1.5, 0.03 * sc);
      cx.beginPath(); cx.moveTo(...B(st.l, Math.min(M.armY, yBot))); cx.lineTo(...B(st.l, Math.max(M.armY, yTop))); cx.stroke();
      cx.strokeStyle = 'rgba(154,164,178,0.85)'; cx.lineWidth = Math.max(2, 0.02 * sc);
      for (const y of new Set(st.ys.map((v) => v.toFixed(3)))) { cx.beginPath(); cx.moveTo(...B(st.l - M.D / 2, +y)); cx.lineTo(...B(st.l + M.D / 2, +y)); cx.stroke(); }
      const aLen = Math.max(0, st.T) * Math.max(30, 0.9 * sc);
      const [ax, ay] = B(st.l, yTop + 0.05);
      const hot = st.T > 0.9;
      cx.strokeStyle = hot ? col('--critical') : col('--series-3'); cx.fillStyle = cx.strokeStyle; cx.lineWidth = 2.5;
      cx.beginPath(); cx.moveTo(ax, ay); cx.lineTo(ax + ux * aLen, ay + uy * aLen); cx.stroke();
      const tx = ax + ux * aLen, ty = ay + uy * aLen;
      cx.beginPath(); cx.moveTo(tx + ux * 7, ty + uy * 7); cx.lineTo(tx - uy * 4.5, ty + ux * 4.5); cx.lineTo(tx + uy * 4.5, ty - ux * 4.5); cx.closePath(); cx.fill();
    }
    // CoG marker
    const [gx, gy] = B(0, 0);
    cx.fillStyle = '#e6e9ee'; cx.beginPath(); cx.arc(gx, gy, 4, 0, 2 * Math.PI); cx.fill();
    cx.fillStyle = '#0d0f13'; cx.beginPath(); cx.moveTo(gx, gy); cx.arc(gx, gy, 4, 0, Math.PI / 2); cx.lineTo(gx, gy); cx.arc(gx, gy, 4, Math.PI, 1.5 * Math.PI); cx.fill();
    // nose / side marker
    cx.fillStyle = col('--text-3'); cx.font = '11px ' + (col('--font') || 'sans-serif');
    const [nx, ny] = B(lo - M.D / 2 - 0.1, M.armY);
    cx.textAlign = 'right'; cx.fillText(s.params.axis === 'roll' ? 'right side' : 'nose', nx - 4, ny + 4);
    cx.textAlign = 'left';

    // HUD
    const p = s.params;
    $('#simHud', this.el).innerHTML = `
      <div class="hud-t">${esc(SCENARIOS[p.scenario].label)} <span class="sv ${s.verdict}">${stIcon(ST[s.verdict])} ${VERDICT[s.verdict]}</span></div>
      <div class="hud-g">
        <span>Wind</span><b>${f1.format(q.wx)} m/s${Math.abs(q.wz) > 0.05 ? ` · ${q.wz > 0 ? '↑' : '↓'}${f1.format(Math.abs(q.wz))}` : ''}</b>
        <span>Offset</span><b>${sgn(q.x)} m · ${sgn(q.z)} m</b>
        <span>Tilt</span><b>${f1.format(q.th)}°</b>
        <span>Rotor max</span><b>${f0.format(q.use * 100)} %</b>
        ${M.sling ? `<span>Swing</span><b>${f1.format(q.swing)}°</b><span>Cable</span><b>${f2.format(q.tension)} × W</b>` : ''}
      </div>`;
  }
}
