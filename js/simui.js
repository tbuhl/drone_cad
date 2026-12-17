// Dynamics tab + Simulation stage: runs every load case of js/sim.js on the
// current design (matrix, computed in the background), shows the selected
// case in detail and replays it as an animated side view with ground, wind
// particles, rotor thrust, sling and trails; charts share a time cursor with
// the replay.
import { simulate, defaultSimParams, SCENARIOS, CASE_GROUPS, CASE_ORDER, caseApplies } from './sim.js';
import { geKan, geCheeseman, GE_DATA, thrustRatio, vrsBoundary, bladeInfo, AERO_REFS } from './rotoraero.js';
import { lineChart } from './charts.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = (d) => new Intl.NumberFormat('en', { minimumFractionDigits: d, maximumFractionDigits: d });
const f0 = nf(0), f1 = nf(1), f2 = nf(2);
const ST = { pass: 'ok', warn: 'warn', fail: 'error', info: 'info' };
const stIcon = (lvl) => `<span class="st ${lvl}" aria-label="${lvl}">${{ ok: '✓', warn: '!', error: '×', info: 'i' }[lvl]}</span>`;
const VERDICT = { pass: 'Pass', warn: 'Marginal', fail: 'Fail' };
const sgn = (v) => { const r = Math.abs(v) < 0.005 ? 0 : v; return (r > 0 ? '+' : r < 0 ? '−' : '±') + f2.format(Math.abs(r)); };
const pctS = (v) => `${v >= 0 ? '+' : '−'}${f1.format(Math.abs(v) * 100)}`;
const HOLD = new Set(['gust', 'turb', 'step', 'motor']);
const GROUND = new Set(['takeoff', 'landing', 'hardland', 'edge']);
const NULLABLE = new Set(['payloadCdA', 'vrsRate']);
const PHASE = { ground: 'On the gear', spool: 'Spool-up', air: 'Flying', contact: 'Touchdown', landed: 'Landed · spool-down' };
const GE_NAME = { kan: 'Kan 2019 (multirotor)', cb: 'Cheeseman–Bennett (isolated rotor)', off: 'off' };

// Case-specific settings: [key, label, unit, opts]
const FIELDS = {
  takeoff: [['toHeight', 'Take-off height', 'm', { step: 1, min: 2, max: 100 }], ['toSpeed', 'Climb speed', 'm/s', { step: 0.1, min: 0.2, max: 8 }]],
  landing: [['descSpeed', 'Descent speed above 10 m', 'm/s', { step: 0.1, min: 0.2, max: 8 }], ['landSpeed', 'Landing speed', 'm/s', { step: 0.1, min: 0.1, max: 3 }]],
  hardland: [['tdSpeed', 'Touchdown speed', 'm/s', { step: 0.01, min: 0.5, max: 6 }]],
  edge: [['landSpeed', 'Landing speed', 'm/s', { step: 0.1, min: 0.1, max: 3 }], ['edgeGap', 'Edge beyond the gear', 'm', { step: 0.05, min: 0, max: 3 }]],
  vrs: [['vrsRate', 'Descent rate', 'm/s', { step: 0.5, min: 0.5, max: 30 }], ['vrsAmp', 'VRS thrust fluctuation', '% peak', { step: 5, min: 0, max: 100 }]],
  climb: [['climbRate', 'Climb rate', 'm/s', { step: 0.5, min: 0.5, max: 20 }]],
  pickup: [['pickSpeed', 'Pick-up climb speed', 'm/s', { step: 0.05, min: 0.05, max: 2 }], ['cableStrain', 'Sling stretch at payload weight', '%', { step: 0.5, min: 0.2, max: 10 }]],
  release: [],
  brake: [['cruise', 'Cruise speed (into the wind)', 'm/s', { step: 1, min: 1, max: 30 }], ['brakeAcc', 'Deceleration', 'm/s²', { step: 0.5, min: 0.5, max: 8 }]],
  gust: [['amp', 'Gust amplitude', 'm/s', { max: 30 }], ['dir'], ['t0', 'Starts at', 's', { step: 0.5, max: 20 }], ['dur', 'Gust duration', 's', { step: 0.5, min: 0.3, max: 20 }], ['duration', 'Simulated time', 's', { step: 5, min: 10, max: 120 }]],
  turb: [['ti', 'Turbulence intensity', '%', { step: 1, max: 60 }], ['seed', 'Random seed', '#', { step: 1, min: 1, max: 9999 }], ['duration', 'Simulated time', 's', { step: 5, min: 10, max: 120 }]],
  step: [['amp', 'Wind step', 'm/s', { max: 30 }], ['dir'], ['t0', 'Starts at', 's', { step: 0.5, max: 20 }], ['duration', 'Simulated time', 's', { step: 5, min: 10, max: 120 }]],
  motor: [['t0', 'Failure at', 's', { step: 0.5, max: 20 }], ['duration', 'Simulated time', 's', { step: 5, min: 10, max: 120 }]],
};
// Charts per case.
const CHARTS = {
  takeoff: ['height', 'vz', 'aero', 'gear', 'use'],
  landing: ['height', 'vz', 'aero', 'gear', 'use'],
  hardland: ['height', 'vz', 'gear', 'att', 'use'],
  edge: ['height', 'aero', 'att', 'gear', 'use'],
  vrs: ['height', 'zvh', 'aero', 'att', 'use'],
  climb: ['height', 'vz', 'aero', 'use'],
  pickup: ['height', 'ten', 'att', 'use'],
  release: ['height', 'ten', 'att', 'use'],
  brake: ['pos', 'att', 'ten', 'use'],
  gust: ['wind', 'pos', 'att', 'use', 'ten'], turb: ['wind', 'pos', 'att', 'use', 'ten'], step: ['wind', 'pos', 'att', 'use', 'ten'], motor: ['pos', 'att', 'use', 'ten'],
};

export class SimUI {
  constructor({ host, stage, ctx }) {
    this.host = host; this.stage = stage; this.ctx = ctx;
    this.res = null; this.key = ''; this.cache = new Map(); this.base = ''; this.token = 0;
    this.t = 0; this.playing = true; this.speed = 1; this.charts = [];
    this.lastFrame = 0;
    host.addEventListener('change', (e) => this.onChange(e));
    host.addEventListener('click', (e) => this.onClick(e));
    host.addEventListener('keydown', (e) => {
      const tr = e.target.closest?.('tr[data-case]');
      if (tr && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); this.set('scenario', tr.dataset.case); }
    });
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
      if (v === '' && NULLABLE.has(k)) v = null;
      else { v = parseFloat(v); if (!Number.isFinite(v)) return; v = Math.min(+t.max || Infinity, Math.max(+t.min || 0, v)); }
    }
    this.set(k, v);
  }
  onClick(e) {
    const tr = e.target.closest('tr[data-case]');
    if (tr) { this.set('scenario', tr.dataset.case); return; }
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.spv) { const i = b.dataset.spv.indexOf(':'); const k = b.dataset.spv.slice(0, i), raw = b.dataset.spv.slice(i + 1); this.set(k, /^-?[\d.]+$/.test(raw) ? +raw : raw); }
    if (b.dataset.act === 'sim-reset') this.ctx.commit(null);
    if (b.dataset.act === 'sim-stage') this.ctx.showStage();
    if (b.dataset.act === 'sim-replay') { this.t = 0; this.playing = true; this.ctx.showStage(); }
  }

  /* ------------------------------------------------------------- run */
  caseParams(p, id) { return { ...p, scenario: id }; }
  runCase(design, r, p, id) {
    const k = this.base + '|' + id;
    if (this.cache.has(k)) return this.cache.get(k);
    const s = simulate(design, r, this.caseParams(p, id));
    this.cache.set(k, s);
    return s;
  }
  run(design, r) {
    const p = this.params(design, r);
    const base = JSON.stringify([{ ...design, sim: null }, { ...p, scenario: null }]);
    if (base !== this.base) { this.base = base; this.cache.clear(); }
    const sel = SCENARIOS[p.scenario] ? p.scenario : 'takeoff';
    const res = r?.ok && r.perf.hover ? this.runCase(design, r, p, sel) : null;
    const key = base + '|' + sel;
    const changed = key !== this.key;
    this.key = key;
    this.res = res?.ok ? res : null;
    this.resAll = res;
    if (changed) { this.t = 0; this.playing = true; }
    return changed;
  }

  render(r, design) {
    const host = this.host;
    this.token++;
    if (!r?.ok) { host.innerHTML = `<div class="empty">Select ${esc(r?.missing?.join(', '))} to simulate the design.</div>`; this.res = null; return; }
    if (!r.perf.hover) { host.innerHTML = '<div class="empty">The design cannot hover – nothing to simulate.</div>'; this.res = null; return; }
    this.run(design, r);
    const p = this.params(design, r), sel = SCENARIOS[p.scenario] ? p.scenario : 'takeoff';
    const s = this.res, all = this.resAll;
    const hasHook = r.mp.hasHook && r.mass.payload > 0;
    const num = (k, label, unit, { step = 0.5, min = 0, max = 999, val = p[k], ph = '' } = {}) =>
      `<label class="fld"><span>${label}</span><div class="inp"><input type="number" data-sp="${k}" value="${val ?? ''}" step="${step}" min="${min}" max="${max}" placeholder="${ph}"><em>${unit}</em></div></label>`;
    const seg = (k, opts) => `<div class="seg small">${opts.map(([v, l]) => `<button data-spv="${k}:${v}" class="${p[k] === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    const custom = Object.keys(design.sim || {}).some((k) => k !== 'scenario');

    // Conditions shared by all cases
    let h = `<h4>Load cases <small>planar rigid-body model · validated rotor aerodynamics · est.</small></h4>
      <div class="grid2 sim-par">
        ${num('windMs', `Mean wind at ${f0.format(p.altM)} m <span class="muted">${esc(p.windSrc === 'default' ? '' : '· ' + p.windSrc)}</span>`, 'm/s', { max: 30 })}
        <label class="fld"><span>Wind on</span>${seg('axis', [['pitch', 'Nose (pitch)'], ['roll', 'Side (roll)']])}</label>
        ${hasHook ? `${num('slingM', 'Sling length', 'm', { step: 0.5, max: 60 })}
        ${num('payloadCdA', 'Payload drag area', 'm²', { step: 0.05, max: 10, val: p.payloadCdA, ph: `auto ${s ? f2.format(s.model.payCdA) : ''}` })}
        <label class="fld chk"><input type="checkbox" data-sp="antiSway" ${p.antiSway ? 'checked' : ''}> Anti-sway control <span class="muted">(swing feedback)</span></label>` : ''}
      </div>
      <details class="sim-adv"${this.advOpen ? ' open' : ''}><summary>Landing gear &amp; aerodynamics</summary>
        <div class="grid2 sim-par">
          ${num('gearDefl', 'Gear static deflection <span class="est">est.</span>', 'mm', { step: 5, min: 5, max: 300 })}
          ${num('gearLimit', 'Gear limit load <span class="est">est.</span>', '× W', { step: 0.5, min: 1, max: 20 })}
          <label class="fld" style="grid-column:span 2"><span>Ground-effect model</span>${seg('geModel', [['kan', 'Multirotor · Kan 2019'], ['cb', 'Isolated rotor · Cheeseman–Bennett'], ['off', 'Off']])}</label>
          ${num('altM', 'Work height (wind cases)', 'm', { step: 5, min: 5, max: 300 })}
          ${num('vrsAmp', 'VRS thrust fluctuation <span class="est">est.</span>', '% peak', { step: 5, min: 0, max: 100 })}
        </div>
      </details>`;

    // Load-case matrix
    h += `<div class="lc-head"><span id="lcCount" class="muted"></span>${custom ? '<button class="btn small ghost" data-act="sim-reset">Reset all settings</button>' : ''}</div>
      <table class="data lc-mat"><thead><tr><th>Load case</th><th>Key result</th><th class="n">Peak thrust</th><th class="n">Tilt</th></tr></thead><tbody>`;
    for (const [g, gl] of CASE_GROUPS) {
      h += `<tr class="grp"><td colspan="4">${esc(gl)}</td></tr>`;
      for (const id of CASE_ORDER.filter((c) => SCENARIOS[c].group === g)) h += `<tr data-case="${id}" tabindex="0" class="${id === sel ? 'on' : ''}">${this.rowCells(id, r, p)}</tr>`;
    }
    h += '</tbody></table>';

    // Selected case
    const sc = SCENARIOS[sel];
    h += `<div class="lc-detail"><h4>${esc(sc.label)} <small>${esc(CASE_GROUPS.find((g) => g[0] === sc.group)[1])}</small></h4>
      <p class="hint">${esc(sc.hint)}</p>`;
    const flds = FIELDS[sel] || [];
    if (flds.length) {
      h += '<div class="grid2 sim-par">';
      for (const [k, label, unit, o] of flds) {
        if (k === 'dir') { h += `<label class="fld"><span>Direction</span>${seg('dir', [['h', 'Horizontal'], ['v', 'Vertical']])}</label>`; continue; }
        const ph = k === 'vrsRate' && s ? `auto ${f1.format(s.metrics.vrsRate)}` : '';
        h += num(k, label, unit, { ...o, ph });
      }
      if (sel === 'hardland') h += `<label class="fld"><span>Preset</span>${seg('tdSpeed', [[2.54, '27.725 limit drop'], [3.11, '27.727 reserve']])}</label>`;
      h += '</div>';
    }
    if (!s) {
      h += `<div class="sim-verdict fail"><div class="sv-h">${stIcon('info')}<b>Not applicable</b><span>${esc(all?.error || '')}</span></div></div></div>`;
      host.innerHTML = h + this.aeroPanel(r, p, null);
      this.drawAero(r, p, null);
      this.pump(design, r, p);
      return;
    }
    const m = s.metrics, M = s.model;
    h += `<div class="sim-row"><button class="btn small" data-act="sim-replay">▶ Replay on stage</button><span class="muted">${f0.format(s.rec.t.length)} samples · RK4 2 ms</span></div>`;
    // Verdict
    const v = s.verdict;
    const cond = HOLD.has(sel) ? (sel === 'gust' || sel === 'step' ? ` · ${f1.format(p.amp)} m/s ${p.dir === 'v' ? 'vertical' : 'horizontal'}` : sel === 'turb' ? ` · ${f0.format(p.ti)} %` : '') : '';
    h += `<div class="sim-verdict ${v}">
        <div class="sv-h">${stIcon(ST[v])}<b>${VERDICT[v]}</b><span>${esc(sc.label)}${cond} in ${f1.format(p.windMs)} m/s mean wind${M.detach ? ' · sling load not attached' : ''}</span></div>
        <ul>${s.checks.map((c) => `<li>${stIcon(ST[c.level] || 'info')}${esc(c.msg)}</li>`).join('')}</ul>
      </div>`;
    h += `<div class="kpis sim-kpis">${this.kpis(sel, s, p)}</div>`;
    // Charts
    for (const c of CHARTS[sel]) {
      if (c === 'ten' && !M.sling) continue;
      const t = this.chartTitle(c, sel, M);
      h += `<h4>${t[0]} <small>${t[1]}</small></h4><div class="chart-card"><div id="simCh-${c}"></div></div>`;
    }
    h += '</div>';
    h += this.aeroPanel(r, p, s);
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
        <tr><td>Landing gear: CoG height · foot track · static deflection</td><td class="n">${f2.format(M.hGear)} m · ±${f2.format(M.footL)} m · ${f0.format(p.gearDefl)} mm</td></tr>
      </table>
      <p class="hint">Planar model in the ${p.axis === 'roll' ? 'roll' : 'pitch'} plane. Each rotor: first-order thrust lag (rotor + motor inertia against aerodynamic and back-EMF damping) with a torque-headroom slew limit; its thrust at a given rpm follows blade-element theory with Johnson's vortex-ring-state inflow model from its own axial and in-plane air velocity, times the measured multirotor ground effect of Kan et al. (2019) from its height over the surface below. Landing gear: two spring-damper feet with friction; sling: tension-only elastic cable; payload ground contact. The controller is a cascaded PID like PX4/ArduPilot with jerk-limited references, attitude-rate limit, spool-up, weight-on-gear logic and a land detector. Yaw coupling, rotor-rotor wake interaction, sensor noise and downwash on the payload are not modelled. Use it to compare designs and conditions, then confirm in flight test.</p>`;
    host.innerHTML = h;
    this.drawCharts();
    this.drawAero(r, p, s);
    host.querySelector('.sim-adv')?.addEventListener('toggle', (e) => { this.advOpen = e.target.open; });
    this.pump(design, r, p);
    if (this.shown) { this.resize(); this.updateCtl(); this.lastFrame = 0; this.loop(); }
  }

  /* ------------------------------------------------------ matrix rows */
  rowCells(id, r, p) {
    const app = caseApplies(id, r, p);
    const name = esc(SCENARIOS[id].label);
    if (!app.ok) return `<td><span class="lc-chip na">n/a</span>${name}</td><td class="muted">${esc(app.why)}</td><td class="n muted">–</td><td class="n muted">–</td>`;
    const s = this.cache.get(this.base + '|' + id);
    if (!s) return `<td><span class="lc-chip run">…</span>${name}</td><td class="muted">running…</td><td class="n muted"></td><td class="n muted"></td>`;
    if (!s.ok) return `<td><span class="lc-chip na">n/a</span>${name}</td><td class="muted">${esc(s.error)}</td><td class="n muted">–</td><td class="n muted">–</td>`;
    const v = s.verdict, m = s.metrics;
    return `<td><span class="lc-chip ${v}">${stIcon(ST[v])}${VERDICT[v]}</span>${name}</td><td>${esc(s.summary)}</td><td class="n">${f0.format(m.peakUse * 100)} %</td><td class="n">${f0.format(m.maxTilt)}°</td>`;
  }
  pump(design, r, p) {
    const token = this.token;
    const todo = CASE_ORDER.filter((id) => caseApplies(id, r, p).ok && !this.cache.has(this.base + '|' + id));
    const count = () => {
      const res = CASE_ORDER.map((id) => this.cache.get(this.base + '|' + id)).filter((s) => s?.ok);
      const n = (v) => res.filter((s) => s.verdict === v).length;
      const el = $('#lcCount', this.host);
      if (el) el.innerHTML = todo.length && res.length < CASE_ORDER.filter((id) => caseApplies(id, r, p).ok).length
        ? `Running load cases… ${res.length} done`
        : `${res.length} load cases · <b class="c-ok">${n('pass')} pass</b> · <b class="c-warn">${n('warn')} marginal</b> · <b class="c-fail">${n('fail')} fail</b> · click a row for details`;
    };
    count();
    const next = () => {
      if (token !== this.token) return;
      const id = todo.shift();
      if (!id) { count(); return; }
      this.runCase(design, r, p, id);
      const tr = this.host.querySelector(`tr[data-case="${id}"]`);
      if (tr) tr.innerHTML = this.rowCells(id, r, p);
      count();
      setTimeout(next, 0);
    };
    setTimeout(next, 0);
  }

  /* --------------------------------------------------------------- KPIs */
  kpis(sel, s, p) {
    const m = s.metrics, M = s.model;
    const kpi = (l, v, u, sub, lvl) => `<div class="kpi"><div class="l">${lvl ? stIcon(lvl) : ''}${l}</div><div class="v">${v}<small>${u}</small></div><div class="s">${sub}</div></div>`;
    const lvl = (x, w, f) => (x > f ? 'error' : x > w ? 'warn' : 'ok');
    const use = kpi('Peak rotor thrust', f0.format(m.peakUse * 100), '%', `of max · saturated ${f2.format(m.satTime)} s`, m.satTime > 1 ? 'error' : m.peakUse > 0.9 ? 'warn' : 'ok');
    const tilt = kpi('Max tilt', f1.format(m.maxTilt), '°', `trim ${f1.format(m.trimTilt)}°`, m.crashed ? 'error' : m.airTilt > 30 ? 'warn' : 'ok');
    const gear = () => kpi('Peak gear load', f2.format(m.gearPeak), '× W', `limit ${f1.format(p.gearLimit)} · one foot ${f2.format(m.footPeak / 2)} × W`, m.gearPeak > p.gearLimit ? 'error' : m.gearPeak > 0.8 * p.gearLimit ? 'warn' : 'ok');
    const td = () => kpi('Touchdown speed', m.vTouch == null ? '—' : f2.format(m.vTouch), m.vTouch == null ? '' : 'm/s', m.bounce > 0.03 ? `bounce ${f2.format(m.bounce)} m` : 'no bounce', m.vTouch == null ? 'error' : null);
    const swing = () => (M.sling ? kpi('Payload swing', f1.format(m.maxSwing ?? 0), '°', `cable ${f2.format(m.tensionMin ?? 0)}–${f2.format(m.tensionMax ?? 0)} × W`, m.slack ? 'error' : (m.maxSwing ?? 0) > 20 ? 'warn' : 'ok') : '');
    switch (sel) {
      case 'takeoff': return [
        kpi('Lift-off', m.tLift == null ? '—' : f1.format(m.tLift), m.tLift == null ? '' : 's', m.tLift == null ? 'no lift-off' : `at ${f0.format(m.liftUse * 100)} % rotor thrust`, m.tLift == null ? 'error' : null),
        kpi('Ground effect at lift-off', m.liftGE ? pctS(m.liftGE - 1) : '—', '%', `${GE_NAME[p.geModel]} · z/R ${f2.format(M.zRotGround / M.Rp)}`),
        kpi('Climb overshoot', f2.format(m.overshoot), 'm', `lag leaving the cushion ${f2.format(m.sinkAfterLift)} m`, m.overshoot > 1 ? 'warn' : 'ok'), use].join('');
      case 'landing': case 'hardland': case 'edge': return [td(), gear(),
        sel === 'edge' ? kpi('Ground-effect asymmetry', f0.format(m.geAsym * 100), '%', `drift to the edge ${f2.format(Math.max(0, m.xTouch ?? 0))} m · rocked ${f1.format(m.groundTilt)}°`, m.crashed ? 'error' : m.geAsym > 0.08 ? 'warn' : 'ok')
          : kpi('Ground cushion', pctS(m.geMax - 1), '%', `extra thrust per rpm at touchdown · ${GE_NAME[p.geModel]}`),
        use].join('');
      case 'vrs': {
        const b = vrsBoundary(0);
        return [kpi('Descent rate', f1.format(m.vrsRate), 'm/s', `Vz/vh down to ${f2.format(m.minZvh)} · VRS band ${f2.format(-b.onset * M.vh)}–${f1.format(-b.end * M.vh)} m/s`),
          kpi('Time in vortex ring state', f1.format(m.vrsTime), 's', m.vrsTime > 0.05 ? 'thrust drop + fluctuation' : 'stayed clear', m.vrsTime > 0.05 ? 'warn' : 'ok'),
          kpi('Sink below arrest height', f2.format(m.overshoot), 'm', 'while arresting the descent', lvl(m.overshoot, 2, 5)), tilt, use].join('');
      }
      case 'climb': return [kpi('Thrust per rpm in climb', f0.format(m.tauMin * 100), '%', `of static (β ${f2.format(M.beta)}, blade-element theory)`),
        kpi('Overshoot at the stop', f2.format(m.overshoot), 'm', '', m.overshoot > 2 ? 'warn' : 'ok'), use,
        kpi('Peak battery power', f1.format(m.peakKw), 'kW', `${m.energyPct >= 0 ? '+' : '−'}${f1.format(Math.abs(m.energyPct))} % energy vs hover`)].join('');
      case 'pickup': return [kpi('Peak sling load', f2.format(m.tensionMax ?? 0), '× W', 'limit 2.5 (14 CFR 27.865)', (m.tensionMax ?? 0) > 2.5 ? 'error' : (m.tensionMax ?? 0) > 1.5 ? 'warn' : 'ok'),
        kpi('Climb lag taking the load', f2.format(m.sag), 'm', m.payLifted ? 'behind the reference · payload lifted' : 'payload NOT lifted', !m.payLifted ? 'error' : m.sag > 1 ? 'warn' : 'ok'), swing(), use].join('');
      case 'release': return [kpi('Balloon after release', f2.format(m.balloon), 'm', 'above the hold height', lvl(m.balloon, 2, 5)), tilt, use].join('');
      case 'brake': return [kpi('Overshoot at the stop', f2.format(m.overshoot), 'm', `from ${f0.format(p.cruise)} m/s at ${f1.format(p.brakeAcc)} m/s²`, lvl(m.overshoot, 2, 5)), tilt, swing(), use].join('');
      default: {
        const calm = m.recovery === 0 && m.maxErr <= 0.3;
        const recKpi = kpi('Recovery', m.recovery == null || calm ? '—' : f1.format(m.recovery), m.recovery == null || calm ? '' : 's',
          calm ? 'never left the 0.3 m band' : m.recovery == null ? (sel === 'turb' ? 'continuous disturbance' : 'did not settle in the run') : 'until back within 0.3 m / 15 %');
        return [kpi('Position excursion', f2.format(m.maxErr), 'm', m.crashed ? `until ${m.crashWhy} at ${f1.format(m.crashT)} s` : `horizontal ${f2.format(m.maxPos)} · vertical ${f2.format(m.maxAlt)} m`, m.crashed ? 'error' : lvl(m.maxErr, 2, 5)),
          tilt, use, M.sling ? swing() : recKpi, M.sling ? recKpi : '',
          kpi('Peak battery power', f1.format(m.peakKw), 'kW', `${m.energyPct >= 0 ? '+' : '−'}${f1.format(Math.abs(m.energyPct))} % energy vs calm hover`)].join('');
      }
    }
  }

  /* ------------------------------------------------------------- charts */
  chartTitle(c, sel, M) {
    return {
      height: [GROUND.has(sel) ? 'Height of the gear above the ground' : 'Height', 'actual and reference · m'],
      vz: ['Vertical speed', 'm/s'],
      zvh: ['Vertical speed ÷ induced velocity vh', `vh ${f1.format(M.vh)} m/s · vortex ring state between the dashed lines`],
      aero: ['Rotor thrust per rpm', 'ground effect and climb/descent inflow, × static hover'],
      gear: ['Landing-gear load', '× weight per foot'],
      use: ['Rotor thrust', '% of max thrust per rotor'],
      att: ['Attitude' + (M.sling ? ' & payload swing' : ''), 'degrees'],
      pos: [sel === 'brake' ? 'Position against the reference' : 'Position error', sel === 'brake' ? 'm (− = behind the stop point)' : 'from the hold point · m'],
      ten: ['Cable tension', '× payload weight'],
      wind: ['Wind', 'at the drone · m/s'],
    }[c];
  }
  drawCharts() {
    const s = this.res; if (!s) return;
    const R = s.rec, M = s.model, sel = s.params.scenario, p = s.params;
    const k = Math.max(1, Math.ceil(R.t.length / 600));
    const idx = R.t.map((_, i) => i).filter((i) => i % k === 0);
    const pick = (arr, f = (v) => v) => idx.map((i) => ({ x: R.t[i], y: arr[i] == null ? null : f(arr[i]) }));
    const tFmt = (v) => f0.format(v);
    const seek = (x) => { this.t = x; this.playing = false; this.updateCtl(); this.draw(); };
    const base = { xLabel: 'time (s)', xName: 'Time (s)', height: 150, onSeek: seek };
    this.charts = [];
    const add = (id, series, opts) => { const host = $('#simCh-' + id, this.host); if (host) this.charts.push(lineChart(host, series, { ...base, ...opts, xFmt: tFmt })); };
    const fm = (d, u) => (v) => `${nf(d).format(v)} ${u}`;
    const zg = M.zGround;
    // after touchdown the reference is no longer flown (land detector, spool-down): break it there
    const onGnd = (i) => R.phase && (R.phase[i] === 'contact' || R.phase[i] === 'landed');
    const pickRef = (arr, f = (v) => v) => idx.map((i) => ({ x: R.t[i], y: arr[i] == null || onGnd(i) ? null : f(arr[i]) }));
    for (const c of CHARTS[sel]) {
      if (c === 'height') add(c, [
        { name: 'Actual', color: 'var(--series-1)', points: pick(R.z, (v) => v - zg), fmt: fm(2, 'm') },
        { name: 'Reference', color: 'var(--series-2)', dash: true, points: pickRef(R.zr, (v) => v - zg), fmt: fm(2, 'm') },
      ], { yLabel: 'm', yFmt: (v) => f1.format(v), aria: 'Height over time' });
      if (c === 'vz') add(c, [
        { name: 'Actual', color: 'var(--series-1)', points: pick(R.vz), fmt: fm(2, 'm/s') },
        { name: 'Reference', color: 'var(--series-2)', dash: true, points: pickRef(R.vzr), fmt: fm(2, 'm/s') },
      ], { yLabel: 'm/s', yMin: Math.min(0, ...R.vz) * 1.1, yFmt: (v) => f1.format(v), aria: 'Vertical speed over time' });
      if (c === 'zvh') {
        const b = vrsBoundary(0);
        add(c, [{ name: 'Vz / vh', color: 'var(--series-1)', points: pick(R.zvh), fmt: fm(2, '') }],
          { yLabel: 'Vz/vh', yMin: Math.min(-1.7, ...R.zvh), yMax: 0.3, yFmt: (v) => f1.format(v), refs: [{ axis: 'y', value: b.onset, label: 'VRS onset −0.45 (Johnson)', anchor: 'start' }, { axis: 'y', value: b.end, label: 'deep VRS −1.5', anchor: 'start' }], aria: 'Vertical speed relative to the induced velocity' });
      }
      if (c === 'aero') {
        const lo = Math.min(...R.kin, ...R.geMin);
        add(c, [
          { name: 'Ground effect – rotor with most', color: 'var(--series-1)', points: pick(R.geMax), fmt: fm(3, '×') },
          { name: 'Ground effect – rotor with least', color: 'var(--series-1)', dash: true, points: pick(R.geMin), fmt: fm(3, '×') },
          { name: 'Climb/descent inflow (mean)', color: 'var(--series-2)', points: pick(R.kin), fmt: fm(3, '×') },
        ], { yLabel: '×', yMin: Math.floor(Math.min(0.9, lo) * 20) / 20, yFmt: (v) => f2.format(v), refs: [{ axis: 'y', value: 1, label: 'static, out of ground effect', anchor: 'start' }], aria: 'Rotor thrust factors over time' });
      }
      if (c === 'gear') add(c, [
        { name: p.axis === 'roll' ? 'Right foot (+x)' : 'Rear foot (+x)', color: 'var(--series-1)', points: pick(R.gearF), fmt: fm(2, '× W') },
        { name: p.axis === 'roll' ? 'Left foot (−x)' : 'Front foot (−x)', color: 'var(--series-2)', points: pick(R.gearR), fmt: fm(2, '× W') },
      ], { yLabel: '× W', yMin: 0, yFmt: (v) => f1.format(v), refs: [{ axis: 'y', value: p.gearLimit / 2, label: `limit per foot (${f1.format(p.gearLimit)} × W total)`, anchor: 'start' }], aria: 'Landing gear load over time' });
      if (c === 'use') add(c, [
        { name: 'Most loaded rotor', color: 'var(--series-1)', points: pick(R.use, (v) => v * 100), fmt: fm(0, '%') },
        { name: 'Least loaded rotor', color: 'var(--series-2)', points: pick(R.useMin, (v) => v * 100), fmt: fm(0, '%') },
      ], { yLabel: '%', yMin: 0, yFmt: (v) => f0.format(v), refs: [{ axis: 'y', value: 100, label: 'max thrust' }], aria: 'Rotor thrust over time' });
      if (c === 'att') add(c, [
        { name: 'Tilt', color: 'var(--series-1)', points: pick(R.th), fmt: fm(1, '°') },
        ...(M.sling ? [{ name: 'Payload swing', color: 'var(--series-2)', points: pick(R.swing), fmt: fm(1, '°') }] : []),
      ], { yLabel: '°', yFmt: (v) => f0.format(v), aria: 'Tilt and payload swing over time' });
      if (c === 'pos') add(c, sel === 'brake'
        ? [{ name: 'Along track', color: 'var(--series-1)', points: pick(R.ex, (v) => -v), fmt: fm(2, 'm') }]
        : [{ name: 'Horizontal', color: 'var(--series-1)', points: pick(R.ex), fmt: fm(2, 'm') }, { name: 'Vertical', color: 'var(--series-2)', points: pick(R.ez), fmt: fm(2, 'm') }],
      { yLabel: 'm', yFmt: (v) => f1.format(v), aria: 'Position error over time' });
      if (c === 'ten' && M.sling) add(c, [
        { name: 'Cable tension', color: 'var(--series-1)', points: pick(R.tension), fmt: fm(2, '× W') },
      ], { yLabel: '× W', yMin: 0, yFmt: (v) => f1.format(v), refs: sel === 'pickup' ? [{ axis: 'y', value: 2.5, label: 'limit 2.5 (27.865)', anchor: 'start' }, { axis: 'y', value: 1, label: 'static', anchor: 'start' }] : [{ axis: 'y', value: 1, label: 'static', anchor: 'start' }], aria: 'Cable tension over time' });
      if (c === 'wind') add(c, [
        { name: 'Horizontal', color: 'var(--series-1)', points: pick(R.wx), fmt: fm(1, 'm/s') },
        { name: 'Vertical', color: 'var(--series-2)', points: pick(R.wz), fmt: fm(1, 'm/s') },
      ], { yLabel: 'm/s', yFmt: (v) => f0.format(v), aria: 'Wind speed over time' });
    }
    this.charts.forEach((c) => c.setCursor(this.t));
  }

  /* ------------------------------------------------ rotor aerodynamics */
  aeroPanel(r, p, s) {
    const M = s?.model;
    const D = r.geom.D, Rp = D / 2, vh = r.ff?.vh ?? M?.vh ?? 0;
    const bi = M ? bladeInfo(M.ct, M.pd) : null;
    const zR = M ? M.zRotGround / M.Rp : null;
    const b0 = vrsBoundary(0);
    const refs = AERO_REFS.filter((x) => ['kan', 'carter', 'sc', 'cb', 'johnson', 'cfr725', 'cfr865', 'px4'].includes(x.key));
    return `<h4>Rotor aerodynamics of this design <small>models used in the simulation, against measured data</small></h4>
      <div class="chart-card"><div id="simAeroGE"></div></div>
      <p class="hint">Thrust at the same rpm in ground effect. With a fuselage the fountain between the rotors hits the body and <b>adds</b> lift, so a multirotor gains more than an isolated rotor (Kan 2019 flight data, Carter 2021). Only two bare rotors without a body lose 1–2.5 % around z/R ≈ 1.5 (Sánchez-Cuevas 2019).${zR ? ` On its gear this design's rotors sit at z/R ≈ ${f2.format(zR)} (${f0.format((M.zRotGround) * 100)} cm over ${f0.format(Rp * 100)} cm radius): ${pctS(geKan(zR) - 1)} % per rpm.` : ''}</p>
      <div class="chart-card"><div id="simAeroVRS"></div></div>
      <p class="hint">Thrust at the same rpm against vertical speed. Climbing raises the inflow and costs thrust; a slow descent adds thrust; between ≈ ${f1.format(-b0.onset * vh)} and ${f1.format(-b0.end * vh)} m/s descent (0.45–1.5 vh, vh = ${f1.format(vh)} m/s) the wake recirculates through the rotor (vortex ring state): thrust falls as the descent speeds up – unstable – and fluctuates by 15–80 % in tests (Johnson's survey). Flight tests report roughness from ≈ ${f1.format(0.23 * vh)} m/s; forward speed above ≈ ${f1.format(0.95 * vh)} m/s avoids it.${bi ? ` Blade constant β ${f2.format(bi.beta)} from the prop pitch (P/D ${f2.format(M.pd)}) and thrust coefficient; implied solidity ${f2.format(bi.sigma)}.` : ''}</p>
      <div class="lc-refs"><b>Sources</b><ol>${refs.map((x) => `<li>${x.url ? `<a href="${x.url}" target="_blank" rel="noopener">${esc(x.text)}</a>` : esc(x.text)}</li>`).join('')}</ol>
      <span class="muted">Checked by <code>node tools/aero-validate.mjs</code>: Kan model within 2.4 % of the flight data, Cheeseman–Bennett within 3 % of the single-rotor test stand, Johnson's inflow extrema exact, gear impact within 1 % of the damped-spring solution.</span></div>`;
  }
  drawAero(r, p, s) {
    const M = s?.model;
    const ge = $('#simAeroGE', this.host);
    if (ge) {
      const zs = []; for (let z = 0.5; z <= 5.001; z += 0.05) zs.push(+z.toFixed(2));
      const zR = M ? M.zRotGround / M.Rp : null;
      lineChart(ge, [
        { name: 'Multirotor model · Kan 2019 (used)', color: 'var(--series-1)', points: zs.map((z) => ({ x: z, y: geKan(z) })), fmt: (v) => `${f3(v)} ×` },
        { name: 'Multirotor flight data · Kan 2019', color: 'var(--series-1)', dots: true, points: GE_DATA.kanHover.map(([z, q]) => ({ x: z, y: 1 / q })), fmt: (v) => `${f3(v)} ×` },
        { name: 'Isolated rotor · Cheeseman–Bennett', color: 'var(--series-2)', dash: true, points: zs.map((z) => ({ x: z, y: geCheeseman(z) })), fmt: (v) => `${f3(v)} ×` },
        { name: 'Single rotor test · Sánchez-Cuevas', color: 'var(--series-2)', dots: true, points: GE_DATA.scSingle.map(([z, T]) => ({ x: z, y: T })), fmt: (v) => `${f3(v)} ×` },
        { name: 'Two bare rotors, no body · Sánchez-Cuevas', color: 'var(--series-3)', dots: true, points: GE_DATA.scPair.map(([z, T]) => ({ x: z, y: T })), fmt: (v) => `${f3(v)} ×` },
      ], { xLabel: 'rotor height ÷ prop radius z/R', xName: 'z/R', yLabel: 'T/T∞', height: 210, xMin: 0.5, xMax: 5, yMin: 0.95, yMax: 1.35, xFmt: (v) => f1.format(v), yFmt: (v) => f2.format(v),
        refs: [{ axis: 'y', value: 1, label: 'no ground effect', anchor: 'start' }],
        marker: zR && zR <= 5 ? { x: Math.max(0.5, zR), y: geKan(zR), label: `this design on its gear (z/R ${f2.format(zR)})`, color: 'var(--text)' } : null,
        aria: 'Ground effect: thrust ratio against height over radius, models and measured data' });
    }
    const vr = $('#simAeroVRS', this.host);
    if (vr && M) {
      const vh = M.vh, pts = [];
      for (let Z = -2.2; Z <= 1.0001; Z += 0.02) pts.push(+Z.toFixed(2));
      const b = vrsBoundary(0);
      const rate = s.metrics.vrsRate;
      lineChart(vr, [
        { name: 'With vortex ring state · Johnson NASA TP-2005-213477 (used)', color: 'var(--series-1)', points: pts.map((Z) => ({ x: Z * vh, y: thrustRatio(Z, 0, M.beta, true) })), fmt: (v) => `${f3(v)} ×` },
        { name: 'Momentum theory without VRS', color: 'var(--series-2)', dash: true, points: pts.map((Z) => ({ x: Z * vh, y: thrustRatio(Z, 0, M.beta, false) })), fmt: (v) => `${f3(v)} ×` },
      ], { xLabel: 'vertical speed (m/s, − = descent)', xName: 'Vertical speed (m/s)', yLabel: 'T/T₀', height: 200, xFmt: (v) => f0.format(v), yFmt: (v) => f2.format(v), yMin: 0.6, yMax: 1.5,
        bands: [{ x0: b.end * vh, x1: b.onset * vh, label: 'vortex ring state' }],
        refs: [{ axis: 'y', value: 1, label: 'hover, same rpm', anchor: 'start' }],
        marker: { x: -rate, y: thrustRatio(-rate / vh, 0, M.beta, true), label: `fast-descent case ${f1.format(rate)} m/s`, below: true, color: 'var(--text)' },
        aria: 'Thrust at constant rpm against vertical speed, with and without the vortex ring state' });
    }
  }

  /* ------------------------------------------------------------- stage */
  buildStage() {
    const el = document.createElement('div');
    el.className = 'sim-stage'; el.hidden = true;
    el.innerHTML = `
      <canvas class="sim-cv"></canvas>
      <div class="sim-hud" id="simHud"></div>
      <div class="sim-legend"><span><i class="ln" style="background:var(--series-1)"></i>Drone CoG path</span><span><i class="ln" style="background:var(--series-2)"></i>Payload path</span><span><i class="ln ref"></i>Reference</span><span><i class="ln wind"></i>Wind</span><span><i class="ln thr"></i>Rotor thrust (red &gt; 90 %)</span><span><i class="ln ge"></i>Ground cushion</span></div>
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
      if (b.dataset.c === 'restart') { this.t = 0; this.playing = true; }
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
    const f = Math.min(n - 1, Math.max(0, (this.t - R.t[0]) / ((R.t[n - 1] - R.t[0]) / Math.max(1, n - 1))));
    const i = Math.floor(f), j = Math.min(n - 1, i + 1), a = f - i;
    const L = (arr) => (arr[i] == null ? null : arr[j] == null ? arr[i] : arr[i] + (arr[j] - arr[i]) * a);
    return {
      i, t: this.t, x: L(R.x), z: L(R.z), xr: L(R.xr), zr: L(R.zr), vz: L(R.vz), th: L(R.th), wx: L(R.wx), wz: L(R.wz), px: L(R.px), pz: L(R.pz),
      swing: L(R.swing), tension: L(R.tension), use: L(R.use), Tr: R.Tr[i], geMax: L(R.geMax), geMin: L(R.geMin), kin: L(R.kin), zvh: L(R.zvh),
      gearF: L(R.gearF), gearR: L(R.gearR), clear: L(R.clear), phase: R.phase[i], vrs: R.vrs[i],
    };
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
    if (!this.res) { empty.style.display = 'flex'; empty.textContent = this.resAll?.error || 'Open the Dynamics tab to pick a load case.'; $('#simHud', this.el).innerHTML = ''; return; }
    empty.style.display = 'none';
    const s = this.res, M = s.model, m = s.metrics, p = s.params, q = this.sample();
    const sel = p.scenario, hold = HOLD.has(sel);
    // World → screen: fit the airframe and sling; the camera holds the hold
    // point (wind cases) or follows the drone, keeping the ground in view.
    const Ls = M.sling ? M.L + 0.6 + M.payBoxH : 0;
    const reachX = M.span + 1 + (hold ? m.maxPos : 0) + (M.sling ? Ls * 0.45 : 0);
    const reachUp = M.span * 0.4 + 1 + (hold ? m.maxAlt : 0), reachDown = Math.max(M.hGear + 0.5, Ls + 0.5) + (hold ? m.maxAlt : 0.6);
    const sc = this.scale = Math.max(6, Math.min(400, (W - 40) / (2 * reachX), (H - 120) / (reachUp + reachDown)));
    const camX = hold ? 0 : q.x, camZ = hold ? p.altM : q.z;
    let ox = W / 2 - camX * sc;
    let oy = 50 + reachUp * sc + (H - 120 - (reachUp + reachDown) * sc) / 2 + camZ * sc;
    const yGround = oy;                                        // screen y of z = 0
    if (!hold && yGround < H - 74) oy += (H - 74) - yGround;   // near the ground: ground at the bottom
    const X = (x) => ox + x * sc, Y = (z) => oy - z * sc;

    // Metric grid (world-fixed, so motion is visible)
    const stepM = [0.25, 0.5, 1, 2, 5, 10, 20, 50].find((v) => v * sc >= 48) || 100;
    cx.strokeStyle = col('--grid') || '#262c35'; cx.lineWidth = 1; cx.font = '10px ' + (col('--font') || 'sans-serif'); cx.fillStyle = col('--text-3');
    const gx0 = Math.floor((0 - ox) / sc / stepM) * stepM;
    for (let gx = gx0; X(gx) < W; gx += stepM) { cx.beginPath(); cx.moveTo(Math.round(X(gx)) + 0.5, 0); cx.lineTo(Math.round(X(gx)) + 0.5, H); cx.stroke(); }
    const gz0 = Math.ceil((oy - H) / sc / stepM) * stepM;
    for (let gz = gz0; Y(gz) > 0; gz += stepM) {
      cx.beginPath(); cx.moveTo(0, Math.round(Y(gz)) + 0.5); cx.lineTo(W, Math.round(Y(gz)) + 0.5); cx.stroke();
      if (!hold) cx.fillText(`${+gz.toFixed(2)} m`, W - 44, Y(gz) - 3);
    }
    // scale bar
    cx.strokeStyle = col('--text-2'); cx.lineWidth = 2; cx.beginPath(); cx.moveTo(16, H - 66); cx.lineTo(16 + stepM * sc, H - 66); cx.stroke();
    cx.fillStyle = col('--text-2'); cx.fillText(`${stepM} m`, 16, H - 72);

    // Ground / platform
    const gTop = Y(0);
    if (gTop < H) {
      cx.fillStyle = '#1a1f27';
      if (M.edge) {
        const xe = X(M.edge.x);
        cx.fillRect(-1, gTop, Math.max(0, xe + 1), H - gTop);
        cx.strokeStyle = '#7a8594'; cx.lineWidth = 2; cx.beginPath(); cx.moveTo(0, gTop); cx.lineTo(xe, gTop); cx.lineTo(xe, H); cx.stroke();
        cx.fillStyle = col('--text-3'); cx.textAlign = 'left'; cx.fillText(`edge · ${f0.format(M.edge.drop)} m drop`, xe + 6, gTop + 14);
      } else {
        cx.fillRect(0, gTop, W, H - gTop);
        cx.strokeStyle = '#7a8594'; cx.lineWidth = 2; cx.beginPath(); cx.moveTo(0, gTop); cx.lineTo(W, gTop); cx.stroke();
      }
      // hatching
      cx.save(); cx.beginPath(); cx.rect(0, gTop + 1, M.edge ? Math.max(0, X(M.edge.x)) : W, H - gTop); cx.clip();
      cx.strokeStyle = 'rgba(122,133,148,0.25)'; cx.lineWidth = 1;
      for (let xx = -H; xx < W + H; xx += 12) { cx.beginPath(); cx.moveTo(xx, gTop + 2); cx.lineTo(xx - 10, gTop + 12); cx.stroke(); }
      cx.restore();
    }

    // Wind particles
    const ws = Math.hypot(q.wx, q.wz) || 0.01;
    cx.strokeStyle = 'rgba(154,164,178,0.35)'; cx.lineWidth = 1.2;
    const len = Math.min(40, 3 + ws * 1.6);
    cx.beginPath();
    for (const pt of this.particles) {
      const px = pt.x * W, py = pt.y * H;
      if (py > gTop) continue;
      cx.moveTo(px, py); cx.lineTo(px - (q.wx / ws) * len * pt.s, py + (q.wz / ws) * len * pt.s);
    }
    cx.stroke();

    // Reference point
    cx.strokeStyle = col('--text-3'); cx.lineWidth = 1; cx.setLineDash([4, 4]);
    cx.beginPath(); cx.moveTo(X(q.xr) - 14, Y(q.zr)); cx.lineTo(X(q.xr) + 14, Y(q.zr)); cx.moveTo(X(q.xr), Y(q.zr) - 14); cx.lineTo(X(q.xr), Y(q.zr) + 14); cx.stroke();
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
    const released = M.release != null && q.t >= M.release;
    if (M.sling && q.px != null) {
      const [hx, hy] = B(M.hook.l, M.hook.y);
      const slack = q.tension != null && q.tension < 0.05;
      if (!released) {
        cx.strokeStyle = slack ? col('--critical') : col('--text-2'); cx.lineWidth = 1.5;
        if (slack) cx.setLineDash([5, 4]);
        cx.beginPath(); cx.moveTo(hx, hy); cx.lineTo(X(q.px), Y(q.pz)); cx.stroke(); cx.setLineDash([]);
      }
      const side = Math.max(0.25, Math.cbrt(Math.max(1, M.mPay) / 400)) * sc;
      cx.save(); cx.translate(X(q.px), Y(q.pz)); if (!released) cx.rotate(Math.atan2(X(q.px) - hx, Y(q.pz) - hy) * -1);
      cx.fillStyle = '#3a3226'; cx.strokeStyle = col('--series-2'); cx.lineWidth = 1.5;
      cx.fillRect(-side / 2, 0, side, side * 0.8); cx.strokeRect(-side / 2, 0, side, side * 0.8);
      cx.restore();
    }

    // Ground cushion: downwash fan under rotors in ground effect
    const geOn = (q.geMax ?? 1) > 1.02;
    // Airframe
    const arms = M.arm, lo = Math.min(...arms), hi = Math.max(...arms);
    cx.lineCap = 'round';
    cx.strokeStyle = '#8b95a3'; cx.lineWidth = Math.max(2, 0.05 * sc);
    cx.beginPath(); cx.moveTo(...B(lo, M.armY)); cx.lineTo(...B(hi, M.armY)); cx.stroke();
    // landing gear (to the simulated feet)
    cx.lineWidth = Math.max(1.5, 0.025 * sc); cx.strokeStyle = '#6b7583';
    const fL = M.footL, fY = M.footY;
    cx.beginPath();
    cx.moveTo(...B(-fL * 0.5, M.armY)); cx.lineTo(...B(-fL, fY));
    cx.moveTo(...B(fL * 0.5, M.armY)); cx.lineTo(...B(fL, fY));
    cx.moveTo(...B(-fL * 1.12, fY)); cx.lineTo(...B(fL * 1.12, fY));
    cx.stroke();
    for (const [lf, load] of [[fL, q.gearF], [-fL, q.gearR]]) {
      if (!(load > 0.02)) continue;
      const [fx, fy] = B(lf, fY);
      cx.fillStyle = load > p.gearLimit / 2 ? col('--critical') : col('--warning');
      cx.beginPath(); cx.arc(fx, fy, Math.min(10, 3 + load * 3), 0, 2 * Math.PI); cx.fill();
    }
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
      // downwash reaching the ground
      if (geOn) {
        const [bx, by] = B(st.l, yBot);
        if (gTop - by < 4 * M.Rp * sc && gTop > by && (!M.edge || X(M.edge.x) > bx)) {
          cx.strokeStyle = 'rgba(0,168,136,0.35)'; cx.lineWidth = 1.2; cx.beginPath();
          for (const e of [-1, -0.5, 0, 0.5, 1]) { const x0 = bx + e * M.Rp * sc * 0.9; cx.moveTo(x0, by + 3); cx.lineTo(x0 + e * 6, gTop - 2); cx.lineTo(x0 + e * 6 + Math.sign(e || 1) * 14 * (e ? 1 : 0), gTop - 2); }
          cx.stroke();
        }
      }
      cx.strokeStyle = 'rgba(154,164,178,0.85)'; cx.lineWidth = Math.max(2, 0.02 * sc);
      for (const y of new Set(st.ys.map((v) => v.toFixed(3)))) { cx.beginPath(); cx.moveTo(...B(st.l - M.D / 2, +y)); cx.lineTo(...B(st.l + M.D / 2, +y)); cx.stroke(); }
      const aLen = Math.max(0, st.T) * Math.max(30, 0.9 * sc);
      const [ax, ay] = B(st.l, yTop + 0.05);
      const hot = st.T > 0.9;
      cx.strokeStyle = hot ? col('--critical') : col('--series-3'); cx.fillStyle = cx.strokeStyle; cx.lineWidth = 2.5;
      cx.beginPath(); cx.moveTo(ax, ay); cx.lineTo(ax + ux * aLen, ay + uy * aLen); cx.stroke();
      const tx = ax + ux * aLen, ty = ay + uy * aLen;
      if (aLen > 2) { cx.beginPath(); cx.moveTo(tx + ux * 7, ty + uy * 7); cx.lineTo(tx - uy * 4.5, ty + ux * 4.5); cx.lineTo(tx + uy * 4.5, ty - ux * 4.5); cx.closePath(); cx.fill(); }
    }
    // CoG marker
    const [gx, gy] = B(0, 0);
    cx.fillStyle = '#e6e9ee'; cx.beginPath(); cx.arc(gx, gy, 4, 0, 2 * Math.PI); cx.fill();
    cx.fillStyle = '#0d0f13'; cx.beginPath(); cx.moveTo(gx, gy); cx.arc(gx, gy, 4, 0, Math.PI / 2); cx.lineTo(gx, gy); cx.arc(gx, gy, 4, Math.PI, 1.5 * Math.PI); cx.fill();
    // nose / side marker
    cx.fillStyle = col('--text-3'); cx.font = '11px ' + (col('--font') || 'sans-serif');
    const [nx, ny] = B(lo - M.D / 2 - 0.1, M.armY);
    cx.textAlign = 'right'; cx.fillText(p.axis === 'roll' ? 'right side' : 'nose', nx - 4, ny + 4);
    cx.textAlign = 'left';

    // HUD
    const h = q.z - M.zGround;
    const contact = (q.gearF || 0) + (q.gearR || 0) > 0.01;
    $('#simHud', this.el).innerHTML = `
      <div class="hud-t">${esc(SCENARIOS[sel].label)} <span class="sv ${s.verdict}">${stIcon(ST[s.verdict])} ${VERDICT[s.verdict]}</span></div>
      <div class="hud-g">
        ${hold ? '' : `<span>Phase</span><b>${esc(PHASE[q.phase] || '')}</b>`}
        <span>Wind</span><b>${f1.format(q.wx)} m/s${Math.abs(q.wz) > 0.05 ? ` · ${q.wz > 0 ? '↑' : '↓'}${f1.format(Math.abs(q.wz))}` : ''}</b>
        ${hold ? `<span>Offset</span><b>${sgn(q.x - q.xr)} m · ${sgn(q.z - q.zr)} m</b>`
          : `<span>Gear height</span><b>${f2.format(h)} m</b><span>Vertical speed</span><b>${sgn(q.vz)} m/s · ${f2.format(q.zvh)} vh${q.vrs ? ' · VRS' : ''}</b>`}
        <span>Tilt</span><b>${f1.format(q.th)}°</b>
        <span>Rotor max</span><b>${f0.format(q.use * 100)} %</b>
        ${hold ? '' : `<span>Ground effect</span><b>${(q.geMax ?? 1) > 1.003 ? `+${f1.format(((q.geMax ?? 1) - 1) * 100)} %` : '—'}</b><span>Inflow factor</span><b>${f2.format(q.kin ?? 1)} ×</b>`}
        ${contact ? `<span>Gear load</span><b>${f2.format((q.gearF || 0) + (q.gearR || 0))} × W</b>` : ''}
        ${M.sling && !released ? `<span>Swing</span><b>${f1.format(q.swing)}°</b><span>Cable</span><b>${f2.format(q.tension)} × W</b>` : ''}
      </div>`;
  }
}
const f3 = (v) => nf(3).format(v);
