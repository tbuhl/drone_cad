// Thrust-stand CSV calibration of the selected motor/prop pair (Phase 5).
// Reads a stand log (Tyto/RCbenchmark, T-Motor/Hobbywing test sheets, or any
// CSV with thrust + rpm columns), fits the prop coefficients C_T (and C_P when
// torque or mechanical power is logged) and the motor's KV / effective
// resistance (when voltage and current are logged), and stores the fit in the
// design. evaluate() then uses it instead of the datasheet model.
import { lineChart } from './charts.js';
import { airDensity, G0 } from './physics.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = (d) => new Intl.NumberFormat('en', { minimumFractionDigits: d, maximumFractionDigits: d });
const f0 = nf(0), f1 = nf(1), f2 = nf(2);

const THRUST_UNITS = { N: 1, kgf: G0, gf: G0 / 1000, lbf: 4.448222 };

/* ------------------------------------------------------------------ parse */
export function parseStandCsv(text) {
  const lines = text.replace(/\r/g, '').split('\n').filter((l) => l.trim());
  if (lines.length < 3) return { error: 'Need a header row and at least two data rows.' };
  const sep = [';', '\t', ','].map((c) => [c, lines.slice(0, 5).reduce((s, l) => s + l.split(c).length - 1, 0)]).sort((a, b) => b[1] - a[1])[0][0];
  const decComma = sep !== ',' && /\d,\d/.test(lines.slice(1, 6).join(' '));
  const split = (l) => l.split(sep).map((c) => c.trim().replace(/^"|"$/g, ''));
  const hi = lines.findIndex((l) => /[a-z]{3,}/i.test(l));
  if (hi < 0) return { error: 'No header row found.' };
  const head = split(lines[hi]);
  const low = head.map((h) => h.toLowerCase());
  const find = (re, not) => low.findIndex((h) => re.test(h) && !(not && not.test(h)));
  const col = {
    thrust: find(/thrust|lift|force/),
    rpmOpt: find(/optical|mech.*(rpm|speed)|\brpm\b|speed/, /electrical|erpm|e-rpm/),
    rpmEl: find(/electrical|erpm|e-rpm/),
    volt: find(/volt|\(v\)|^v$|^u /, /ripple/),
    amp: find(/current|\(a\)|^i |^a$|amps?/),
    torque: find(/torque/),
    pElec: find(/electrical power|input power|power \(w\)|^power|watts?$/, /mech/),
    pMech: find(/mech.*power|shaft power|output power/),
    thr: find(/throttle|pwm|esc signal/),
  };
  if (col.thrust < 0) return { error: 'No thrust column (header containing "thrust").', head };
  if (col.rpmOpt < 0 && col.rpmEl < 0) return { error: 'No rpm / speed column.', head };
  const h = low[col.thrust];
  const unit = /lbf|\(lb/.test(h) ? 'lbf' : /kgf|\(kg/.test(h) ? 'kgf' : /\(g\)|gf|gram|\bg\b/.test(h) ? 'gf' : /\(n\)|\bn\b|newton/.test(h) ? 'N' : null;
  const tq = col.torque >= 0 ? low[col.torque] : '';
  const torqueScale = /kgf.?cm/.test(tq) ? G0 / 100 : /n.?cm/.test(tq) ? 0.01 : /n.?mm/.test(tq) ? 0.001 : 1;
  const num = (c) => { if (c == null) return NaN; const s = decComma ? c.replace(/\./g, '').replace(',', '.') : c; return parseFloat(s); };
  const rows = [];
  for (const l of lines.slice(hi + 1)) {
    const c = split(l);
    const get = (k) => (col[k] >= 0 ? num(c[col[k]]) : NaN);
    const r = { thrust: get('thrust'), rpmOpt: get('rpmOpt'), rpmEl: get('rpmEl'), volt: get('volt'), amp: get('amp'), torque: get('torque') * torqueScale, pElec: get('pElec'), pMech: get('pMech'), thr: get('thr') };
    if (Number.isFinite(r.thrust) && (Number.isFinite(r.rpmOpt) || Number.isFinite(r.rpmEl))) rows.push(r);
  }
  if (rows.length < 3) return { error: 'Fewer than three usable data rows.', head };
  // Without a unit in the header, guess from the magnitude (logs in grams are common).
  const maxT = Math.max(...rows.map((r) => Math.abs(r.thrust)));
  return { rows, col, head, unit: unit || (maxT > 300 ? 'gf' : 'kgf'), unitGuessed: !unit, hasElectricalOnly: col.rpmOpt < 0 };
}

/* -------------------------------------------------------------------- fit */
// ρ, D in SI; poles = pole pairs for electrical rpm columns.
export function fitStand(parsed, { rho, D, unit, polePairs = 7, kv0, R0, i0 = 0 }) {
  const k = THRUST_UNITS[unit] || 1;
  const pts = parsed.rows.map((r) => {
    const rpm = Number.isFinite(r.rpmOpt) ? r.rpmOpt : r.rpmEl / polePairs;
    const pe = Number.isFinite(r.pElec) ? r.pElec : (Number.isFinite(r.volt) && Number.isFinite(r.amp) ? r.volt * r.amp : NaN);
    const pm = Number.isFinite(r.pMech) ? r.pMech : Number.isFinite(r.torque) ? r.torque * rpm * 2 * Math.PI / 60 : NaN;
    return { rpm, T: Math.abs(r.thrust) * k, V: r.volt, I: r.amp, pe, pm };
  }).filter((p) => p.rpm > 50 && p.T > 0).sort((a, b) => a.rpm - b.rpm);
  if (pts.length < 3) return { error: 'Fewer than three points with rpm > 50 and positive thrust.' };
  // C_T: least squares through the origin, T = C_T·ρn²D⁴
  const xT = (p) => rho * (p.rpm / 60) ** 2 * D ** 4;
  const ct = pts.reduce((s, p) => s + p.T * xT(p), 0) / pts.reduce((s, p) => s + xT(p) ** 2, 0);
  const tMax = Math.max(...pts.map((p) => p.T));
  const big = pts.filter((p) => p.T > 0.05 * tMax);
  const rms = 100 * Math.sqrt(big.reduce((s, p) => s + ((ct * xT(p) - p.T) / p.T) ** 2, 0) / big.length);
  // C_P from shaft power, P = C_P·ρn³D⁵
  const xP = (p) => rho * (p.rpm / 60) ** 3 * D ** 5;
  const pp = pts.filter((p) => Number.isFinite(p.pm) && p.pm > 0);
  const cp = pp.length >= 3 ? pp.reduce((s, p) => s + p.pm * xP(p), 0) / pp.reduce((s, p) => s + xP(p) ** 2, 0) : null;
  // Motor: DC-equivalent  V_m = I_m·R + rpm/KV,  V_m = P_in/I_m,  I_m = Q/K_t + i0
  let kv = null, R = null, motorNote = '';
  const pe = pts.filter((p) => Number.isFinite(p.pe) && p.pe > 0);
  if (pe.length >= 4 && (cp || pp.length >= 3 || kv0)) {
    let KV = kv0;
    for (let it = 0; it < 4; it++) {
      const kt = 60 / (2 * Math.PI * KV);
      const d = pe.map((p) => {
        const Q = Number.isFinite(p.pm) ? p.pm / (p.rpm * 2 * Math.PI / 60) : (cp ?? null) != null ? cp * xP(p) / (p.rpm * 2 * Math.PI / 60) : null;
        if (Q == null) return null;
        const Im = Q / kt + i0;
        return { Im, Vm: p.pe / Im, w: p.rpm };
      }).filter(Boolean);
      if (d.length < 4) break;
      // two-parameter LS: Vm = R·Im + w·a  (a = 1/KV)
      let s11 = 0, s12 = 0, s22 = 0, b1 = 0, b2 = 0;
      for (const q of d) { s11 += q.Im ** 2; s12 += q.Im * q.w; s22 += q.w ** 2; b1 += q.Im * q.Vm; b2 += q.w * q.Vm; }
      const det = s11 * s22 - s12 * s12;
      let Rf = det > 0 ? (b1 * s22 - b2 * s12) / det : NaN, a = det > 0 ? (s11 * b2 - s12 * b1) / det : NaN;
      let KVf = a > 0 ? 1 / a : NaN;
      if (!(KVf > kv0 * 0.6 && KVf < kv0 * 1.4) || !(Rf > 0)) {
        // keep the datasheet KV, fit R alone
        KVf = kv0; Rf = d.reduce((s, q) => s + (q.Vm - q.w / kv0) * q.Im, 0) / s11;
        motorNote = 'KV kept at datasheet value (free fit outside ±40 %)';
      }
      KV = KVf; R = Rf > 0 ? Rf : null;
    }
    kv = KV;
    if (!(R > 0)) { R = null; motorNote = 'resistance fit failed – motor model unchanged'; }
    else if (R0 && (R > 5 * R0 || R < 0.2 * R0)) { motorNote = `resistance fit ${Math.round(R * 1000)} mΩ is implausible (> 5× off the model) – motor model unchanged; check voltage/current columns`; R = null; }
  } else motorNote = pe.length < 4 ? 'no voltage/current or electrical power – motor model unchanged' : 'no torque or C_P – motor model unchanged';
  return { pts, ct, cp, rms, kv: R ? kv : null, R, motorNote, n: pts.length, tMax };
}

/* -------------------------------------------------------------- template */
function templateCsv(r) {
  const D = r.geom.D, rho = r.perf.rho, pc = r.perf.pc, V = r.elec.VocMid, max = r.perf.maxMid.rpm;
  let s = 'Throttle (%),Voltage (V),Current (A),Motor Optical Speed (RPM),Thrust (kgf),Torque (N·m)\n';
  for (let i = 1; i <= 10; i++) {
    const rpm = max * Math.sqrt(i / 10), n = rpm / 60;
    const T = pc.ct * rho * n * n * D ** 4, Q = pc.cp * rho * n * n * D ** 5 / (2 * Math.PI);
    const P = Q * n * 2 * Math.PI / 0.85;
    s += `${i * 10},${V.toFixed(1)},${(P / V).toFixed(1)},${rpm.toFixed(0)},${(T / G0).toFixed(3)},${Q.toFixed(3)}\n`;
  }
  return s;
}

/* ------------------------------------------------------------------- UI */
export function openCalibration(ctx) {
  const { design, result: r } = ctx;
  if (!r?.ok) return;
  const M = r.P.motor, P = r.P.prop, D = r.geom.D;
  const st = { text: '', name: '', parsed: null, fit: null, unit: null, poles: 7, tempC: design.mission.tempC, altM: design.mission.altM };
  const cur = r.calib;
  const modal = ctx.showModal(`
    <div class="modal-head"><h2>Thrust-stand calibration</h2><span class="sub">${esc(M.brand)} ${esc(M.model)} + ${esc(P.brand)} ${esc(P.model)}</span><button class="btn ghost x" data-close>✕</button></div>
    <div class="modal-body cal-body">
      <div class="cal-in">
        <p class="hint" style="margin-top:0">Paste or load a stand log (CSV). Columns are found by their headers: <b>thrust</b> (N, kgf, g or lbf) and <b>rpm</b> are required; <b>voltage</b> + <b>current</b> (or electrical power) and <b>torque</b> (or mechanical power) improve the fit. Tyto/RCbenchmark and manufacturer test sheets work as exported.</p>
        <div class="sim-row" style="margin-top:6px"><label class="btn small">Load CSV…<input type="file" accept=".csv,.txt,text/csv" id="calFile" hidden></label><button class="btn small ghost" id="calTpl">Download template</button><span class="muted" id="calName"></span></div>
        <textarea id="calText" spellcheck="false" placeholder="Throttle (%),Voltage (V),Current (A),Motor Optical Speed (RPM),Thrust (kgf),Torque (N·m)&#10;…"></textarea>
        <div class="grid2" style="margin-top:8px">
          <label class="fld"><span>Test air temperature</span><div class="inp"><input type="number" id="calT" value="${st.tempC}" step="1"><em>°C</em></div></label>
          <label class="fld"><span>Test site altitude</span><div class="inp"><input type="number" id="calA" value="${st.altM}" step="10"><em>m</em></div></label>
          <label class="fld"><span>Thrust unit</span><div class="inp"><select id="calU"><option value="">auto</option>${Object.keys(THRUST_UNITS).map((u) => `<option>${u}</option>`).join('')}</select></div></label>
          <label class="fld" id="calPolesF" hidden><span>Pole pairs (electrical rpm)</span><div class="inp"><input type="number" id="calP" value="7" step="1" min="1"></div></label>
        </div>
      </div>
      <div class="cal-out" id="calOut"></div>
    </div>
    <div class="modal-foot"><span class="note">Stored with the design for this motor/prop pair only. Changing either part reverts to the datasheet model.</span>${cur || design.calib ? '<button class="btn" id="calRemove">Remove calibration</button>' : ''}<button class="btn" data-close>Cancel</button><button class="btn primary" id="calApply" disabled>Apply to design</button></div>`);

  const out = $('#calOut', modal);
  const rho = () => airDensity(st.altM, st.tempC);
  function compute() {
    st.parsed = st.text.trim() ? parseStandCsv(st.text) : null;
    st.fit = null;
    if (st.parsed && !st.parsed.error) {
      $('#calPolesF', modal).hidden = !st.parsed.hasElectricalOnly;
      st.fit = fitStand(st.parsed, { rho: rho(), D, unit: st.unit || st.parsed.unit, polePairs: st.poles, kv0: r.perf.cal.kv, R0: r.perf.cal.R, i0: r.perf.cal.i0 || 0 });
    }
    render();
  }
  function render() {
    $('#calApply', modal).disabled = !(st.fit && !st.fit.error);
    if (!st.parsed) {
      out.innerHTML = `<div class="cal-empty">No data yet.<br><span class="muted">Current model: C<sub>T</sub> ${r.perf.pc.ct.toFixed(4)} · C<sub>P</sub> ${r.perf.pc.cp.toFixed(4)} · KV ${f0.format(r.perf.cal.kv)} · R ${f0.format(r.perf.cal.R * 1000)} mΩ${cur ? ` <b>(calibrated: ${esc(cur.src)})</b>` : ''}</span></div>`;
      return;
    }
    const e = st.parsed.error || st.fit?.error;
    if (e) { out.innerHTML = `<div class="cal-empty"><span class="st error">×</span> ${esc(e)}${st.parsed.head ? `<div class="muted" style="margin-top:6px">Headers found: ${st.parsed.head.map(esc).join(' · ')}</div>` : ''}</div>`; return; }
    const f = st.fit, pc = r.perf.pc, c = r.perf.cal;
    const d = (a, b) => (b ? `${a >= b ? '+' : '−'}${f1.format(Math.abs(100 * (a / b - 1)))} %` : '');
    const fm = f.cp ? Math.pow(f.ct, 1.5) / (Math.sqrt(Math.PI / 2) * f.cp) : null;
    const used = st.parsed.col;
    out.innerHTML = `
      <table class="data">
        <tr><th>Parameter</th><th class="n">Datasheet model</th><th class="n">Stand fit</th><th class="n">Δ</th></tr>
        <tr><td>Thrust coefficient C<sub>T</sub></td><td class="n">${pc.ct.toFixed(4)}</td><td class="n"><b>${f.ct.toFixed(4)}</b></td><td class="n">${d(f.ct, pc.ct)}</td></tr>
        <tr><td>Power coefficient C<sub>P</sub></td><td class="n">${pc.cp.toFixed(4)}</td><td class="n">${f.cp ? `<b>${f.cp.toFixed(4)}</b>` : '<span class="muted">kept</span>'}</td><td class="n">${f.cp ? d(f.cp, pc.cp) : ''}</td></tr>
        <tr><td>Figure of merit</td><td class="n">${f2.format(pc.fm)}</td><td class="n">${fm ? f2.format(fm) : '—'}</td><td class="n"></td></tr>
        <tr><td>Motor KV</td><td class="n">${f0.format(c.kv)}</td><td class="n">${f.kv ? `<b>${f0.format(f.kv)}</b>` : '<span class="muted">kept</span>'}</td><td class="n">${f.kv ? d(f.kv, c.kv) : ''}</td></tr>
        <tr><td>Effective resistance</td><td class="n">${f0.format(c.R * 1000)} mΩ</td><td class="n">${f.R ? `<b>${f0.format(f.R * 1000)} mΩ</b>` : '<span class="muted">kept</span>'}</td><td class="n">${f.R ? d(f.R, c.R) : ''}</td></tr>
      </table>
      ${Math.abs(f.ct / pc.ct - 1) > 0.4 ? `<p class="cal-warn"><span class="st warn">!</span> C<sub>T</sub> is ${f0.format(Math.abs(100 * (f.ct / pc.ct - 1)))} % off the datasheet model – check the thrust unit, the rpm column (electrical vs mechanical) and that the log matches this prop.</p>` : ''}
      <p class="hint">${f.n} points · max ${f1.format(f.tMax / G0)} kgf · ρ ${f2.format(rho())} kg/m³ · thrust fit RMS <b>${f1.format(f.rms)} %</b>${st.parsed.unitGuessed && !st.unit ? ` · thrust unit guessed as <b>${st.parsed.unit}</b> – set it if wrong` : ''}${f.motorNote ? ` · ${esc(f.motorNote)}` : ''}.<br>Columns used: ${['thrust', 'rpmOpt', 'rpmEl', 'volt', 'amp', 'torque', 'pElec', 'pMech'].filter((k) => used[k] >= 0).map((k) => esc(st.parsed.head[used[k]])).join(' · ')}</p>
      <div class="chart-card"><div class="cap">Thrust vs rpm</div><div id="calCh"></div></div>`;
    lineChart($('#calCh', modal), [
      { name: 'Measured', color: 'var(--series-2)', points: f.pts.map((p) => ({ x: p.rpm, y: p.T / G0 })), fmt: (v) => `${f2.format(v)} kgf` },
      { name: 'Fitted C_T', color: 'var(--series-1)', points: f.pts.map((p) => ({ x: p.rpm, y: f.ct * rho() * (p.rpm / 60) ** 2 * D ** 4 / G0 })), fmt: (v) => `${f2.format(v)} kgf` },
      { name: 'Datasheet model', color: 'var(--series-3)', points: f.pts.map((p) => ({ x: p.rpm, y: pc.ct * rho() * (p.rpm / 60) ** 2 * D ** 4 / G0 })), fmt: (v) => `${f2.format(v)} kgf` },
    ], { xLabel: 'rpm', xName: 'rpm', yLabel: 'kgf', xFmt: (v) => f0.format(v), yFmt: (v) => f1.format(v), height: 220, aria: 'Measured and modelled thrust versus rpm' });
  }

  $('#calText', modal).addEventListener('input', (e) => { st.text = e.target.value; st.name = 'pasted CSV'; $('#calName', modal).textContent = ''; compute(); });
  $('#calFile', modal).addEventListener('change', async (e) => {
    const f = e.target.files[0]; if (!f) return;
    st.text = await f.text(); st.name = f.name;
    $('#calText', modal).value = st.text; $('#calName', modal).textContent = f.name;
    compute();
  });
  $('#calTpl', modal).addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([templateCsv(r)], { type: 'text/csv' }));
    a.download = `thrust-stand-template-${M.id}-${P.id}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  $('#calT', modal).addEventListener('change', (e) => { st.tempC = +e.target.value; compute(); });
  $('#calA', modal).addEventListener('change', (e) => { st.altM = +e.target.value; compute(); });
  $('#calU', modal).addEventListener('change', (e) => { st.unit = e.target.value || null; compute(); });
  $('#calP', modal).addEventListener('change', (e) => { st.poles = Math.max(1, +e.target.value || 7); compute(); });
  $('#calApply', modal).addEventListener('click', () => {
    const f = st.fit;
    ctx.apply({ motor: M.id, prop: P.id, ct: f.ct, cp: f.cp ?? undefined, kv: f.kv ?? undefined, R: f.R ?? undefined, n: f.n, rms: f.rms, src: st.name || 'CSV', date: new Date().toISOString().slice(0, 10), rho: rho() });
  });
  $('#calRemove', modal)?.addEventListener('click', () => ctx.apply(null));
  render();
}
