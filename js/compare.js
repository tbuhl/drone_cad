// Design comparison: the current design next to up to three pinned designs
// (snapshots of earlier variations, templates or suggested builds). Every
// column is re-evaluated live; numbers show the difference to the baseline
// column, the current mission is re-planned with every drone, and the power
// and endurance curves are overlaid.
import { evaluate } from './design.js';
import { planMission } from './mission.js';
import { CONFIGS } from './data/library.js';
import { TEMPLATES } from './data/templates.js';
import { lineChart } from './charts.js';

const LS = 'liftcad.compare.v1';
export const MAX_PINS = 3;
const COLORS = ['var(--series-1)', 'var(--series-2)', 'var(--series-3)', 'var(--c4)'];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = (d) => new Intl.NumberFormat('en', { minimumFractionDigits: d, maximumFractionDigits: d });
const F = [nf(0), nf(1), nf(2)];

export function loadPins() { try { const v = JSON.parse(localStorage.getItem(LS)); return Array.isArray(v) ? v : []; } catch { return []; } }
function savePins(p) { localStorage.setItem(LS, JSON.stringify(p)); }
export function pinDesign(d, label, src = '') {
  const pins = loadPins();
  if (pins.length >= MAX_PINS) return { ok: false, msg: `The comparison holds ${MAX_PINS} pinned designs plus the current one – remove one first` };
  pins.push({ id: Math.random().toString(36).slice(2, 9), label: label || d.name || 'Design', src, design: structuredClone(d), at: Date.now() });
  savePins(pins);
  return { ok: true, count: pins.length };
}

// h: { design(), setDesign(d), lib(), migrate(d), money(v), showModal, closeModal, toast, stIcon, onPinsChanged() }
export function openCompare(h) {
  let baseline = 0, diffOnly = false;
  const modal = h.showModal(`
    <div class="modal-head"><h2>Compare designs</h2><span class="sub">The current design and up to ${MAX_PINS} pinned designs, evaluated live · differences are against the baseline column</span><button class="btn ghost x" data-close>✕</button></div>
    <div class="modal-tools">
      <button class="btn small primary" data-cmp="pin">Pin current design</button>
      <div class="inp"><select id="cmpTpl"><option value="">Add a template…</option>${TEMPLATES.map((t) => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('')}</select></div>
      <label class="chk"><input type="checkbox" id="cmpDiff"> Differences only</label>
      <span style="flex:1"></span><span class="muted" id="cmpMis"></span>
    </div>
    <div class="modal-body single"><div class="modal-list cmp-wrap" id="cmpBody"></div></div>
    <div class="modal-foot"><span class="note">Pinned designs are stored in this browser. “Make current” swaps a pinned design with the current one, so nothing is lost. Pin builds from <b>Suggest build</b> or templates to compare alternatives.</span><button class="btn" data-close>Close</button></div>`);

  const render = () => {
    const lib = h.lib(), cur = h.design();
    const pins = loadPins();
    const cols = [{ id: null, label: cur.name || 'Current design', current: true, design: cur }, ...pins.map((p) => ({ ...p, design: h.migrate(structuredClone(p.design)) || p.design }))];
    if (baseline >= cols.length) baseline = 0;
    for (const c of cols) { c.design.region = cur.region; c.r = evaluate(c.design, lib); }
    // The mission to compare on: the current design's plan, else the first pinned plan.
    const plan = cur.plan || cols.find((c) => c.design.plan)?.design.plan || null;
    $('#cmpMis', modal).innerHTML = plan ? `Mission row: <b>${esc(plan.name || plan.type)}</b> planned with every design` : 'No mission – plan one in the Mission tab to compare time on site';
    for (const c of cols) c.m = plan && c.r.ok ? planMission({ ...c.design, plan }, c.r) : null;

    const ok = (c) => c.r.ok;
    const rows = [
      { g: 'Build' },
      { l: 'Template', t: (c) => (c.design.templateId ? TEMPLATES.find((t) => t.id === c.design.templateId)?.name || '—' : '—') },
      { l: 'Airframe', t: (c) => `${CONFIGS[c.design.frame.config]?.name} · ${c.design.frame.propDiaIn}"` },
      { l: 'Motor', t: (c) => (ok(c) ? `${c.r.P.motor.brand} ${c.r.P.motor.model}` : '—') },
      { l: 'Propeller', t: (c) => (ok(c) ? c.r.P.prop.model : '—') },
      { l: 'Battery', t: (c) => (ok(c) ? `${c.design.pack.series * c.design.pack.parallel}× ${c.r.P.battery.model} (${c.r.elec.cellsS}S, ${F[1].format(c.r.elec.energyWh / 1000)} kWh)` : '—') },
      { l: 'Arm tube', t: (c) => (ok(c) ? c.r.P.arm.model : '—') },
      { l: 'Equipment', t: (c) => (ok(c) && c.r.equip.items.length ? c.r.equip.items.map((e) => e.model.replace(/\s*\(.*\)/, '')).join(', ') : 'none') },
      { g: 'Mission inputs' },
      { l: 'Payload', v: (c) => c.design.mission.payloadKg, u: 'kg', d: 1 },
      { l: 'Required T/W', v: (c) => c.design.mission.twReq, d: 2 },
      { l: 'Cruise speed', v: (c) => c.design.mission.cruiseMs, u: 'm/s', d: 0 },
      { g: 'Mass & cost' },
      { l: 'Take-off weight', v: (c) => c.r.perf?.auw, u: 'kg', d: 1, b: 'lo' },
      { l: 'Empty weight', v: (c) => c.r.perf?.empty, u: 'kg', d: 1, b: 'lo' },
      { l: 'Est. cost', v: (c) => c.r.cost, money: true, b: 'lo' },
      { g: 'Performance' },
      { l: 'Thrust / weight', v: (c) => c.r.perf?.tw, d: 2, b: 'hi' },
      { l: 'Hover throttle', v: (c) => (c.r.perf?.hover ? c.r.perf.hover.tau * 100 : null), u: '%', d: 0, b: 'lo' },
      { l: 'Hover power', v: (c) => (c.r.perf?.hoverPowerW ?? 0) / 1000, u: 'kW', d: 2, b: 'lo' },
      { l: 'Hover endurance', v: (c) => c.r.perf?.endurance.minutes, u: 'min', d: 1, b: 'hi' },
      { l: 'Cruise endurance', v: (c) => c.r.ff?.cruise?.minutes ?? null, u: 'min', d: 1, b: 'hi', note: (c) => (c.r.ff?.cruise ? `at ${F[0].format(c.r.ff.cruise.V)} m/s` : '') },
      { l: 'Best range', v: (c) => c.r.ff?.bestRange.rangeKm ?? null, u: 'km', d: 1, b: 'hi', note: (c) => (c.r.ff ? `at ${F[1].format(c.r.ff.bestRange.V)} m/s` : '') },
      { l: 'Max speed (est.)', v: (c) => c.r.ff?.vMax ?? null, u: 'm/s', d: 0, b: 'hi' },
      { l: 'Max payload @ req. T/W', v: (c) => c.r.perf?.maxPayloadReq, u: 'kg', d: 1, b: 'hi' },
      { l: 'System efficiency', v: (c) => c.r.perf?.gPerW, u: 'g/W', d: 1, b: 'hi' },
      { l: 'T/W after motor failure', v: (c) => c.r.motorOut?.tw ?? null, d: 2, b: 'hi', none: 'no redundancy' },
      { g: 'Structure & footprint' },
      { l: 'Arm bending SF', v: (c) => c.r.struct?.sfBend, d: 1, b: 'hi' },
      { l: 'Span (tip to tip)', v: (c) => (c.r.geom ? c.r.geom.span * 1000 : null), u: 'mm', d: 0, b: 'lo' },
      { l: 'Disc loading', v: (c) => c.r.perf?.diskLoading, u: 'kg/m²', d: 1, b: 'lo' },
      { g: 'Checks & rules' },
      { l: 'Checks', t: (c) => (!ok(c) ? 'incomplete' : (() => { const e = c.r.issues.filter((i) => i.level === 'error').length, w = c.r.issues.filter((i) => i.level === 'warn').length; return e ? `${e} error${e > 1 ? 's' : ''}` : w ? `${w} warning${w > 1 ? 's' : ''}` : 'all pass'; })()), st: (c) => (ok(c) ? c.r.status : 'error') },
      { l: 'Regulatory (indicative)', t: (c) => (ok(c) ? c.r.reg.category : '—') },
    ];
    if (plan) {
      rows.push({ g: `Mission: ${plan.name || plan.type}` },
        { l: 'Feasible', t: (c) => (!c.m ? '—' : c.m.ok ? 'yes' : (c.m.issues.find((i) => i.level === 'error')?.msg || 'no')), st: (c) => (c.m?.ok ? (c.m.issues.some((i) => i.level === 'warn') ? 'warn' : 'ok') : 'error') },
        { l: 'Time on site', v: (c) => (c.m?.sorties?.length ? c.m.totalS / 60 : null), u: 'min', d: 0, b: 'lo' },
        { l: 'Flight time', v: (c) => (c.m?.sorties?.length ? c.m.flightS / 60 : null), u: 'min', d: 0, b: 'lo' },
        { l: 'Sorties', v: (c) => c.m?.sorties?.length || null, d: 0, b: 'lo' });
      const x = cols.find((c) => c.m?.metrics)?.m.metrics || {};
      if (x.haPerHour != null) rows.push({ l: 'Work rate', v: (c) => c.m?.metrics?.haPerHour ?? null, u: 'ha/h', d: 1, b: 'hi' });
      if (x.turbinesPerDay != null) rows.push({ l: 'Turbines per day', v: (c) => c.m?.metrics?.turbinesPerDay ?? null, d: 0, b: 'hi' }, { l: 'Turbine downtime', v: (c) => c.m?.metrics?.downtimeMin ?? null, u: 'min', d: 0, b: 'lo' });
      if (x.downtimeMin != null && x.turbinesPerDay == null) rows.push({ l: 'Turbine downtime', v: (c) => c.m?.metrics?.downtimeMin ?? null, u: 'min', d: 0, b: 'lo' });
      if (x.kmPerHour != null) rows.push({ l: 'Inspection rate', v: (c) => c.m?.metrics?.kmPerHour ?? null, u: 'km/h', d: 1, b: 'hi' });
    }

    const fmtV = (row, v) => (v == null ? (row.none || '—') : row.money ? h.money(v) : `${F[row.d ?? 1].format(v)}${row.u ? ` <small>${row.u}</small>` : ''}`);
    const body = [];
    let group = null;
    for (const row of rows) {
      if (row.g) { group = row.g; continue; }
      const texts = cols.map((c) => { try { return row.t ? row.t(c) : row.v(c); } catch { return null; } });
      if (diffOnly && cols.length > 1 && texts.every((t) => JSON.stringify(t) === JSON.stringify(texts[0]))) continue;
      if (group) { body.push(`<tr class="grp"><td colspan="${cols.length + 1}">${esc(group)}</td></tr>`); group = null; }
      let cells;
      if (row.t) {
        cells = cols.map((c, i) => `<td>${row.st ? h.stIcon(row.st(c)) + ' ' : ''}${esc(texts[i])}</td>`);
      } else {
        // Compare at display precision so rounding noise is not shown as a difference.
        const q = row.money ? 0 : (row.d ?? 1), rnd = (v) => (v == null || !Number.isFinite(v) ? null : +v.toFixed(q));
        const vals = texts.map(rnd);
        const nums = vals.filter((v) => v != null && Number.isFinite(v));
        const best = row.b && nums.length > 1 && new Set(nums.map((v) => v.toFixed(6))).size > 1 ? (row.b === 'hi' ? Math.max(...nums) : Math.min(...nums)) : null;
        const bv = vals[baseline];
        cells = cols.map((c, i) => {
          const v = vals[i];
          let delta = '';
          if (i !== baseline && v != null && bv != null && Math.abs(v - bv) > 1e-9) {
            const dv = v - bv, good = row.b ? (row.b === 'hi' ? dv > 0 : dv < 0) : null;
            const mag = row.money ? h.money(Math.abs(dv)) : `${F[row.d ?? 1].format(Math.abs(dv))}${row.u ? ` ${row.u}` : ''}`;
            const pct = bv !== 0 && Math.abs(bv) > 1e-9 ? ` (${dv > 0 ? '+' : '−'}${F[0].format(Math.abs(100 * dv / bv))} %)` : '';
            delta = `<div class="dl ${good == null ? '' : good ? 'up' : 'dn'}">${dv > 0 ? '+' : '−'}${mag}${pct}</div>`;
          }
          const note = row.note ? `<div class="nt">${esc(row.note(c))}</div>` : '';
          return `<td class="n${best != null && v != null && Math.abs(v - best) < 1e-9 ? ' best' : ''}">${fmtV(row, v)}${delta}${note}</td>`;
        });
      }
      body.push(`<tr><td class="rl">${esc(row.l)}</td>${cells.join('')}</tr>`);
    }
    const head = cols.map((c, i) => `<th>
        <div class="ch"><i class="key" style="background:${COLORS[i]}"></i><span class="cl" title="${esc(c.label)}">${esc(c.label)}</span></div>
        <div class="cs">${c.current ? 'Current design' : esc(c.src || 'Pinned')}</div>
        <div class="ca">
          <button class="btn small ${i === baseline ? 'on' : 'ghost'}" data-base="${i}" title="Show differences against this design">${i === baseline ? 'Baseline' : 'Set baseline'}</button>
          ${c.current ? '' : `<button class="btn small" data-swap="${esc(c.id)}" title="Swap with the current design">Make current</button><button class="btn small ghost" data-rm="${esc(c.id)}" title="Remove from comparison">✕</button>`}
        </div></th>`).join('');
    $('#cmpBody', modal).innerHTML = `
      <table class="data cmp"><thead><tr><th class="rl"></th>${head}</tr></thead><tbody>${body.join('')}</tbody></table>
      ${cols.length < 2 ? '<div class="empty" style="padding:18px">Pin the current design, then change it (or load another template) to compare. You can also pin builds from <b>Suggest build</b>.</div>' : ''}
      <div class="cmp-charts">
        <div class="chart-card"><h5>Battery power vs airspeed</h5><div id="cmpSpeed"></div></div>
        <div class="chart-card"><h5>Hover endurance vs payload</h5><div id="cmpPay"></div></div>
      </div>`;
    const named = cols.map((c, i) => ({ c, i })).filter(({ c }) => c.r.ok);
    lineChart($('#cmpSpeed', modal), named.filter(({ c }) => c.r.ff).map(({ c, i }) => ({ name: c.label, color: COLORS[i], points: c.r.ff.curve.map((q) => ({ x: q.V, y: q.kw })), fmt: (v) => `${F[2].format(v)} kW` })),
      { xLabel: 'airspeed (m/s)', xName: 'Airspeed', yLabel: 'kW', xFmt: (v) => F[0].format(v), yFmt: (v) => F[1].format(v), yMin: 0, aria: 'Battery power versus airspeed for each design', height: 210 });
    lineChart($('#cmpPay', modal), named.filter(({ c }) => c.r.curves).map(({ c, i }) => ({ name: c.label, color: COLORS[i], points: c.r.curves.payload.map((q) => ({ x: +q.x.toFixed(1), y: q.minutes })), fmt: (v) => `${F[1].format(v)} min` })),
      { xLabel: 'payload (kg)', xName: 'Payload', yLabel: 'min', xFmt: (v) => F[0].format(v), yFmt: (v) => F[0].format(v), yMin: 0, aria: 'Hover endurance versus payload for each design', height: 210 });
  };
  const $ = (s, r) => r.querySelector(s);

  modal.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.cmp === 'pin') {
      const d = h.design(), res = pinDesign(d, d.name, 'Pinned ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
      h.toast(res.ok ? 'Current design pinned – change it now and compare' : res.msg); h.onPinsChanged(); render();
    }
    if (b.dataset.base != null) { baseline = +b.dataset.base; render(); }
    if (b.dataset.rm) { savePins(loadPins().filter((p) => p.id !== b.dataset.rm)); h.onPinsChanged(); if (baseline > loadPins().length) baseline = 0; render(); }
    if (b.dataset.swap) {
      const pins = loadPins(), k = pins.findIndex((p) => p.id === b.dataset.swap); if (k < 0) return;
      const cur = h.design(), next = h.migrate(structuredClone(pins[k].design));
      if (!next) { h.toast('That pinned design can no longer be loaded'); return; }
      next.region = cur.region;
      pins[k] = { ...pins[k], label: cur.name || 'Design', src: 'Swapped out ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), design: structuredClone(cur) };
      savePins(pins); h.setDesign(next); h.onPinsChanged();
      if (baseline === k + 1) baseline = 0; else if (baseline === 0) baseline = k + 1;
      render();
    }
  });
  $('#cmpTpl', modal).addEventListener('change', (e) => {
    const t = TEMPLATES.find((x) => x.id === e.target.value); e.target.value = '';
    if (!t) return;
    const d = h.migrate(structuredClone(t.design)); d.templateId = t.id; d.name = t.name;
    const res = pinDesign(d, t.name, 'Template');
    if (!res.ok) h.toast(res.msg);
    h.onPinsChanged(); render();
  });
  $('#cmpDiff', modal).addEventListener('change', (e) => { diffOnly = e.target.checked; render(); });
  render();
}
