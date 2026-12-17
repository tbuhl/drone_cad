// LiftCAD application controller: state, panels, dialogs.
import { LIBRARY, CATEGORIES, CONFIGS, PROP_SIZES_IN, MATERIALS, byId, byCat, tubeSection } from './data/library.js';
import { REGIONS, vendorLinks, regionalPrice } from './data/vendors.js';
import { evaluate, DEFAULT_DESIGN, cloneDesign, motorModel } from './design.js';
import { suggestBuilds, rankSlot, adaptDependents, suggestVariations, paretoFront } from './recommend.js';
import { lineChart, barChart, scatterChart } from './charts.js';
import { openCompare, pinDesign, loadPins, MAX_PINS } from './compare.js';
import { Viewer, download } from './viewer3d.js';
import { G0, NOMINAL_CELL_V, propCoeffs } from './physics.js';
import { TEMPLATES, INDUSTRIES } from './data/templates.js';
import { MISSIONS } from './data/missions.js';
import { MISSION_TYPES, planMission } from './mission.js';
import { MissionUI, fmtMin } from './missionui.js';
import { SimUI } from './simui.js';
import { rotorPositions, autoBalance } from './engineering.js';
import { openCalibration } from './calib.js';
import { POWER_TYPES, DEFAULT_POWER, DEFAULT_OPS, operations } from './power.js';
import { soraAssess, euPathway, usPathway, POP_BANDS, AEC, MITIGATIONS, ADJ_POP, ADJ_ASM, DEFAULT_SORA, SORA_REF } from './compliance.js';
import { ownership, DEFAULT_OWN } from './maintenance.js';
import { composeLibrary, decodeShare, summaryOf } from './platform.js';
import { initPlatform, libraryInputs, initFx, sourceRows, bomSourceLine, addPriceUpdate, priceFormHtml, projectChip, detachProject, openSaveRevision, openProjects, openShare, openPacks, shareLink } from './platformui.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ------------------------------------------------------------------ state */
const LS_DESIGN = 'liftcad.design.v1', LS_CUSTOM = 'liftcad.custom.v1';
let custom = loadJSON(LS_CUSTOM, []);
let lib = buildLib();
const firstRun = !localStorage.getItem(LS_DESIGN);
let design = migrate(loadJSON(LS_DESIGN, null)) || cloneDesign(DEFAULT_DESIGN);
let result = null;
let activeTab = 'perf';

function loadJSON(k, def) { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? def; } catch { return def; } }
function buildLib() {
  // Built-in library + installed packs + custom parts, then price updates (platform.js).
  const { packs, prices } = libraryInputs();
  const l = composeLibrary(LIBRARY, packs, custom.map(normalizeCustom), prices);
  // Motors specified by electrical data (e.g. EMRAX) get their max thrust from the model.
  for (const m of l) if (m.cat === 'motor') { try { motorModel(m, l); } catch { /* incomplete custom part */ } }
  return l;
}
function migrate(d) {
  if (!d || !d.parts) return null;
  const base = cloneDesign(DEFAULT_DESIGN);
  const m = { ...base, ...d, mission: { ...base.mission, ...d.mission }, frame: { ...base.frame, ...d.frame }, parts: { ...base.parts, ...d.parts }, pack: { ...base.pack, ...d.pack }, advanced: { ...base.advanced, ...d.advanced }, layout: { ...base.layout, ...(d.layout || {}) } };
  m.calib = d.calib && typeof d.calib === 'object' && d.calib.motor ? d.calib : null;
  m.sim = d.sim && typeof d.sim === 'object' ? d.sim : null;
  m.power = { ...DEFAULT_POWER, ...(d.power && typeof d.power === 'object' ? d.power : {}) };
  if (!POWER_TYPES[m.power.type]) m.power.type = 'battery';
  for (const k of ['genset', 'fuelcell', 'tank', 'tether']) if (m.power[k] && !byId(lib, m.power[k])) m.power[k] = null;
  m.ops = { ...DEFAULT_OPS, ...(d.ops && typeof d.ops === 'object' ? d.ops : {}) };
  const c = d.comp && typeof d.comp === 'object' ? d.comp : {};
  m.comp = { sora: { ...DEFAULT_SORA, ...(c.sora || {}) }, own: { ...DEFAULT_OWN, ...(c.own || {}) } };
  for (const [k, v] of Object.entries(m.parts)) if (v && !byId(lib, v)) m.parts[k] = base.parts[k];
  m.equip = Array.isArray(d.equip) ? d.equip.filter((id) => byId(lib, id)) : [];
  m.plan = d.plan && typeof d.plan === 'object' && MISSION_TYPES[d.plan.type] ? d.plan : null;
  return m;
}
function save() { localStorage.setItem(LS_DESIGN, JSON.stringify(design)); }

/* --------------------------------------------------------------- formats */
const nf = (d) => new Intl.NumberFormat('en', { minimumFractionDigits: d, maximumFractionDigits: d });
const f0 = nf(0), f1 = nf(1), f2 = nf(2);
const money = (v) => v == null ? '—' : new Intl.NumberFormat('en', { style: 'currency', currency: REGIONS[design.region].currency, maximumFractionDigits: 0 }).format(v);
const kgFmt = (kg) => kg < 1 ? `${f0.format(kg * 1000)} g` : `${f1.format(kg)} kg`;
const sign = (v, f = f1) => (v > 0 ? '+' : v < 0 ? '−' : '±') + f.format(Math.abs(v));
// Endurance as text: a tether-sustained hover is open-ended.
const endTxt = (e, unit = true) => (e?.continuous ? '≥ 24 h' : `${f1.format(e?.minutes ?? 0)}${unit ? ' min' : ''}`);
const stIcon = (lvl) => `<span class="st ${lvl}" aria-label="${lvl}">${{ ok: '✓', warn: '!', error: '×', info: 'i' }[lvl]}</span>`;
const estTag = (item, field) => (item?.est?.includes(field) ? '<span class="est" title="Estimated value – verify with datasheet">est.</span>' : '');

/* ------------------------------------------------------------------ viewer */
const viewer = new Viewer($('#viewport'), $('#dimOverlay'));
const missionUI = new MissionUI({
  host: $('#tab-mission'), stage: $('.viewport-wrap'),
  ctx: {
    design: () => design,
    commit: (plan, opts = {}) => { design.plan = plan; update({ rebuild3d: false, ...opts }); },
    toast: (h, ms) => toast(h, ms),
    openMissionTemplates: () => openTemplates('mission'),
    applyConditions: ({ tempC, altM }) => {
      design.mission.tempC = tempC; design.mission.altM = altM; update({ rebuild3d: false });
      toast(`Design air density set to site conditions: ${altM} m AMSL (ground + work height), ${tempC} °C`, 4500);
    },
  },
});
const simUI = new SimUI({
  host: $('#tab-dyn'), stage: $('.viewport-wrap'),
  ctx: {
    design: () => design,
    commit: (sim) => { design.sim = sim && Object.keys(sim).length ? sim : null; update({ rebuild3d: false }); },
    showStage: () => setStage('sim', activeTab === 'dyn'),
  },
});

/* =================================================================== LEFT */
const EQUIP_KIND = { camera: 'Camera / gimbal', lidar: 'LiDAR', spray: 'Spray / spread', hook: 'Hook / winch', box: 'Cargo', chute: 'Parachute', light: 'Light / speaker', tool: 'Tool / contact', comp: 'Compute / comms' };
const SLOTS = [
  ['motor', 'Motor / propulsion'], ['prop', 'Propeller'], ['esc', 'ESC'], ['battery', 'Battery'],
  ['arm', 'Arm tube'], ['plate', 'Center plate'], ['gear', 'Landing gear'], ['fc', 'Flight controller'],
  ['gps', 'GNSS'], ['link', 'RC / telemetry'], ['power', 'Power module'],
];

function specLine(item) {
  if (!item) return '—';
  switch (item.cat) {
    case 'motor': return `${item.pairUnit ? 'Coax pair · ' : item.integrated ? 'Integrated · ' : ''}${item.kv ? item.kv + ' KV · ' : ''}${item.cells[0] === item.cells[1] ? item.cells[0] : item.cells.join('–')}S · ${item.maxThrustKg} kg max${item.maxThrustModelled ? ' (model)' : ''}${item.pairUnit ? '/rotor' : ''}`;
    case 'prop': return `${item.diaIn}×${item.pitchIn}" · Ø${f0.format(item.diaIn * 25.4)} mm${item.maxThrustKg ? ` · ${item.maxThrustKg} kg max` : ''}`;
    case 'esc': return `${item.contA} A${item.peakA ? ` (${item.peakA} pk)` : ''} · ${item.cells.join('–')}S${item.cells[1] > 30 ? ` · ${f0.format(item.cells[1] * 4.2)} V` : ''}`;
    case 'battery': return `${item.S}S ${item.capAh} Ah ${item.cRate}C · ${item.chem}`;
    case 'arm': return `${item.material} · ${f0.format(item.gPerM)} g/m`;
    case 'plate': return `${item.tMm} mm sheet`;
    case 'gear': return `MTOW ≤ ${item.maxMtowKg} kg`;
    case 'power': return `${item.maxA} A · ≤ ${item.maxS}S`;
    case 'equip': return `${kgFmt(item.massG / 1000)} · ${item.powerW ? f0.format(item.powerW) + ' W' : 'no power'}${item.maxMtowKg ? ` · ≤ ${item.maxMtowKg} kg MTOW` : ''}${item.maxLoadKg ? ` · ≤ ${item.maxLoadKg} kg load` : ''}${item.tankL ? ` · ${item.tankL} L` : ''}`;
    default: return `${item.massG} g`;
  }
}

function configIcon(key) {
  const c = CONFIGS[key];
  const n = c.arms, R = 13, r = c.arms <= 4 ? 6.5 : c.arms <= 6 ? 5 : 3.8;
  let s = `<svg viewBox="-20 -20 40 40" aria-hidden="true"><g stroke="currentColor" fill="none" stroke-width="1.6">`;
  for (let i = 0; i < n; i++) {
    const th = Math.PI / n + (2 * Math.PI * i) / n - Math.PI / 2;
    const x = Math.cos(th) * R, y = Math.sin(th) * R;
    s += `<line x1="0" y1="0" x2="${x}" y2="${y}"/><circle cx="${x}" cy="${y}" r="${r}"/>`;
    if (c.coax) s += `<circle cx="${x}" cy="${y}" r="${r - 2.2}" stroke-dasharray="2 1.5"/>`;
  }
  return s + `<rect x="-3.5" y="-3.5" width="7" height="7" fill="currentColor"/></g></svg>`;
}

function initLeft() {
  $('#configs').innerHTML = Object.entries(CONFIGS).map(([k, c]) => `<button data-cfg="${k}" role="radio">${configIcon(k)}<span>${c.name.replace(' (coaxial quad)', '').replace(' (coaxial hexa)', '').replace(' (coaxial octo)', '').replace(' (coaxial)', '')}</span></button>`).join('');
  $('#configs').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    design.frame.config = b.dataset.cfg; update();
  });
  $('#propDia').innerHTML = PROP_SIZES_IN.map((d) => `<option value="${d}">${d}" · ${(d * 0.0254).toFixed(2)} m</option>`).join('');
  $('#propDia').addEventListener('change', (e) => setRotorDiameter(+e.target.value));

  const bindNum = (id, obj, key, scale = 1) => {
    const el = $('#' + id);
    el.value = +(obj()[key] * scale).toFixed(4);
    el.addEventListener('input', () => { const v = parseFloat(el.value); if (Number.isFinite(v)) { obj()[key] = v / scale; update(); } });
  };
  bindNum('payloadKg', () => design.mission, 'payloadKg');
  bindNum('enduranceMin', () => design.mission, 'enduranceMin');
  bindNum('cruiseMs', () => design.mission, 'cruiseMs');
  bindNum('dragAreaM2', () => design.advanced, 'dragAreaM2');
  bindNum('altM', () => design.mission, 'altM');
  bindNum('tempC', () => design.mission, 'tempC');
  bindNum('dod', () => design.mission, 'dod', 100);
  bindNum('avionicsW', () => design.mission, 'avionicsW');
  bindNum('clearance', () => design.frame, 'clearance', 100);
  bindNum('installedFactor', () => design.advanced, 'installedFactor');
  bindNum('coaxFactor', () => design.advanced, 'coaxFactor');
  bindNum('hwAllowance', () => design.advanced, 'hwAllowance', 100);
  bindNum('mixedFlightFactor', () => design.advanced, 'mixedFlightFactor');
  $('#twReq').addEventListener('change', (e) => { design.mission.twReq = +e.target.value; update(); });
  $('#projectName').addEventListener('input', (e) => { design.name = e.target.value; save(); renderStatus(); });

  $('#slots').addEventListener('click', (e) => {
    const st = e.target.closest('[data-step]');
    if (st) {
      const [k, dlt] = st.dataset.step.split(':');
      design.pack[k] = Math.max(1, Math.min(k === 'series' ? 24 : 16, design.pack[k] + +dlt));
      update(); return;
    }
    const s = e.target.closest('.slot');
    if (s && !s.classList.contains('locked')) openPicker(s.dataset.slot);
  });
}

function syncInputs() {
  const set = (id, v) => { const el = $('#' + id); if (document.activeElement !== el) el.value = v; };
  set('payloadKg', design.mission.payloadKg); set('enduranceMin', design.mission.enduranceMin);
  set('cruiseMs', design.mission.cruiseMs); set('dragAreaM2', design.advanced.dragAreaM2);
  set('altM', design.mission.altM); set('tempC', design.mission.tempC); set('dod', Math.round(design.mission.dod * 100));
  set('avionicsW', design.mission.avionicsW); set('clearance', Math.round(design.frame.clearance * 100));
  set('installedFactor', design.advanced.installedFactor); set('coaxFactor', design.advanced.coaxFactor);
  set('hwAllowance', Math.round(design.advanced.hwAllowance * 100)); set('mixedFlightFactor', design.advanced.mixedFlightFactor);
  $('#twReq').value = String(design.mission.twReq);
  if (![...$('#twReq').options].some((o) => o.value === String(design.mission.twReq))) $('#twReq').value = '2';
  $('#propDia').value = String(design.frame.propDiaIn);
  $('#projectName').value = design.name;
  $$('#configs button').forEach((b) => b.classList.toggle('on', b.dataset.cfg === design.frame.config));
  $$('#regionSeg button').forEach((b) => b.classList.toggle('on', b.dataset.region === design.region));
}

function setRotorDiameter(dia) {
  design.frame.propDiaIn = dia;
  const m = byId(lib, design.parts.motor);
  const cur = byId(lib, design.parts.prop);
  if (cur && Math.abs(cur.diaIn - dia) < 0.5) return update();
  if (m && !m.integrated && dia >= m.propRange[0] && dia <= m.propRange[1]) {
    const p = byCat(lib, 'prop').find((p) => !p.integratedWith && Math.abs(p.diaIn - dia) < 0.5);
    if (p) { design.parts.prop = p.id; toast(`Propeller → ${p.model}`); return update(); }
  }
  update();
  toast(`${m?.model || 'Current motor'} does not run ${dia}" props. Use <b>Suggest build</b> to get matching motors, ESCs, batteries and tubes.`, 5000);
}

function slotStatus(slot) {
  if (!result) return 'info';
  const lv = (result.issues || []).filter((i) => i.slot === slot || (slot === 'arm' && i.slot === 'frame')).map((i) => i.level);
  return lv.includes('error') ? 'error' : lv.includes('warn') ? 'warn' : 'ok';
}

function renderEquip() {
  const items = (design.equip || []).map((id) => byId(lib, id)).filter(Boolean);
  const lv = (result?.issues || []).filter((i) => i.slot === 'equip').map((i) => i.level);
  const st = lv.includes('error') ? 'error' : lv.includes('warn') ? 'warn' : 'ok';
  $('#equipList').innerHTML = items.length ? items.map((i) => `<div class="slot eq" data-eq="${esc(i.id)}">${stIcon(st)}<div style="min-width:0"><div class="lbl">${esc(EQUIP_KIND[i.kind] || 'Equipment')}</div><div class="nm">${esc(i.model)}</div><div class="sp">${esc(specLine(i))}</div></div><div class="rt">${money(regionalPrice(i.usd, design.region))}<br><button class="btn ghost small eq-x" data-eqx="${esc(i.id)}" aria-label="Remove ${esc(i.model)}">Remove</button></div></div>`).join('')
    : '<p class="hint" style="margin:0 0 8px">No mission equipment – add sensors, spray system, hook/winch or parachute.</p>';
  const tot = result?.ok ? result.equip : null;
  $('#equipSum').textContent = tot && items.length ? `${kgFmt(tot.massKg)} · ${f0.format(tot.powerW)} W` : '';
}

function renderSlots() {
  const P = result?.P || {};
  const integrated = P.motor?.integrated;
  const qty = (slot) => {
    if (!result?.ok) return 1;
    const g = result.geom;
    return { motor: P.motor?.pairUnit ? g.nRot / 2 : g.nRot, prop: g.nRot, esc: g.nRot, battery: result.elec.series * result.elec.parallel, arm: g.nArms, plate: 2 }[slot] || 1;
  };
  $('#slots').innerHTML = SLOTS.map(([slot, label]) => {
    const item = slot === 'prop' ? P.prop : P[slot] ?? byId(lib, design.parts[slot]);
    const locked = integrated && (slot === 'prop' || slot === 'esc');
    if (slot === 'esc' && integrated) {
      return `<div class="slot locked" data-slot="esc">${stIcon('ok')}<div><div class="lbl">${label}</div><div class="nm">Integrated in ${esc(P.motor.model)}</div><div class="sp">FOC drive in motor housing</div></div><div class="rt"></div></div>`;
    }
    const st = item ? slotStatus(slot) : (['fc', 'motor', 'battery', 'arm', 'esc'].includes(slot) ? 'error' : 'warn');
    const n = qty(slot);
    const unitUsd = item ? (item.usd ?? (item.usdPerM ? item.usdPerM : null)) : null;
    let html = `<button class="slot ${locked ? 'locked' : ''}" data-slot="${slot}">${stIcon(st)}<div style="min-width:0"><div class="lbl">${label}${locked ? ' · included' : ''}</div><div class="nm">${item ? esc((item.brand && !['Generic', 'Carbon tube', 'Carbon sheet', 'Custom'].includes(item.brand) ? item.brand + ' ' : '') + item.model) : '<span style="color:var(--text-3)">Not selected</span>'}</div><div class="sp">${esc(specLine(item))}</div></div><div class="rt">${item && n > 1 ? `× ${n}<br>` : ''}${item && unitUsd && !locked && slot !== 'arm' && slot !== 'plate' ? money(regionalPrice(unitUsd, design.region)) : ''}</div></button>`;
    if (slot === 'battery' && item) {
      html += `<div class="slot-extra">
        <span>S</span><span class="stepper"><button data-step="series:-1" aria-label="fewer in series">−</button><span>${design.pack.series}</span><button data-step="series:1" aria-label="more in series">+</button></span>
        <span>P</span><span class="stepper"><button data-step="parallel:-1" aria-label="fewer in parallel">−</button><span>${design.pack.parallel}</span><button data-step="parallel:1" aria-label="more in parallel">+</button></span>
        <span class="num" style="margin-left:auto;white-space:nowrap">${result?.ok ? `= ${result.elec.cellsS}S ${f0.format(result.elec.capAh)} Ah` : ''}</span></div>`;
    }
    return html;
  }).join('');

  const hint = $('#airframeHint');
  if (result?.ok) {
    const p = result.P.prop;
    const mismatch = Math.abs(p.diaIn - design.frame.propDiaIn) > 0.5;
    hint.innerHTML = mismatch
      ? `Fitted prop is <b>${p.diaIn}"</b>, target <b>${design.frame.propDiaIn}"</b>: run <a href="#" data-act="suggest">Suggest build</a> to get matching parts.`
      : `Rotor Ø <b>${f0.format(result.geom.D * 1000)} mm</b> · wheelbase <b>${f0.format(result.geom.wheelbase * 1000)} mm</b> · span <b>${f0.format(result.geom.span * 1000)} mm</b>`;
  }
}

/* ================================================================= RIGHT */
function renderPerf() {
  const host = $('#tab-perf');
  if (!result?.ok) { host.innerHTML = `<div class="empty">Select ${result?.missing?.join(', ')} to analyse the design.</div>`; return; }
  const p = { ...result.perf, ff: result.ff, motorOut: result.motorOut, reg: result.reg }, h = p.hover, d = design;
  const twSt = p.tw >= d.mission.twReq ? 'ok' : p.tw >= 1.4 ? 'warn' : 'error';
  const enSt = p.endurance.minutes >= d.mission.enduranceMin ? 'ok' : 'warn';
  const hvSt = !h ? 'error' : h.tau > 0.75 ? 'warn' : 'ok';
  host.innerHTML = `
    <div class="kpis">
      <div class="kpi hero">
        <div><div class="l">Take-off weight</div><div class="v">${f1.format(p.auw)}<small>kg</small></div><div class="s">empty ${f1.format(p.empty)} kg + payload ${f1.format(d.mission.payloadKg)}</div></div>
        <div><div class="l">${stIcon(twSt)} Thrust / weight</div><div class="v">${f2.format(p.tw)}</div><div class="s">req. ${f1.format(d.mission.twReq)} · full pack ${f2.format(p.twFull)}</div></div>
        <div><div class="l">${stIcon(enSt)} Hover endurance</div><div class="v">${p.endurance.continuous ? '≥ 24<small>h</small>' : `${f1.format(p.endurance.minutes)}<small>min</small>`}</div><div class="s">${p.endurance.continuous ? 'tethered · continuous power' : `mixed flight ≈ ${f0.format(p.mixedMin)} min${p.endurance.limit && p.endurance.limit !== 'battery' ? ` · ${LIMIT_TXT[p.endurance.limit]}` : ''}`}</div></div>
      </div>
      <div class="kpi"><div class="l">${stIcon(hvSt)} Hover throttle</div><div class="v">${h ? f0.format(h.tau * 100) : '—'}<small>%</small></div><div class="s">${h ? `${f0.format(h.rpm)} rpm · tip M ${f2.format(p.tipMachHover)}` : 'cannot hover'}</div></div>
      <div class="kpi"><div class="l">Hover power</div><div class="v">${f2.format(p.hoverPowerW / 1000)}<small>kW</small></div><div class="s">${f2.format(p.hoverPowerW / 1000 / result.geom.nRot)} kW per rotor · ${f0.format(h?.Itot || 0)} A</div></div>
      <div class="kpi"><div class="l">Max payload @ T/W ${f1.format(d.mission.twReq)}</div><div class="v">${f1.format(Math.max(0, p.maxPayloadReq))}<small>kg</small></div><div class="s">${f1.format(Math.max(0, p.maxPayload16))} kg @ T/W 1.6 (limit)</div></div>
      <div class="kpi"><div class="l">System efficiency</div><div class="v">${f1.format(p.gPerW)}<small>g/W</small></div><div class="s">system FM ${f2.format(p.fmSystem)} · disc ${f1.format(p.diskLoading)} kg/m²</div></div>
    </div>

    ${p.ff ? (() => {
      const ff = p.ff, cr = ff.cruise, kmh = (v) => f0.format(v * 3.6);
      return `<h4>Forward flight <small>level cruise · drag area ${f2.format(ff.f)} m²${d.advanced.dragAreaM2 > 0 ? ' (user)' : ' (est.)'}</small></h4>
      <div class="kpis four">
        <div class="kpi"><div class="l">${cr ? `Cruise @ ${f0.format(cr.V)} m/s` : 'Cruise'}</div><div class="v">${cr ? f1.format(cr.minutes) : '—'}<small>min</small></div><div class="s">${cr ? `${f1.format(cr.rangeKm)} km · ${f2.format(cr.kw)} kW · tilt ${f0.format(cr.tiltDeg)}°` : 'set a cruise speed'}</div></div>
        <div class="kpi"><div class="l">Best endurance</div><div class="v">${f1.format(ff.bestEndurance.minutes)}<small>min</small></div><div class="s">at ${f1.format(ff.bestEndurance.V)} m/s (${kmh(ff.bestEndurance.V)} km/h)</div></div>
        <div class="kpi"><div class="l">Best range</div><div class="v">${f1.format(ff.bestRange.rangeKm)}<small>km</small></div><div class="s">at ${f1.format(ff.bestRange.V)} m/s · ${f1.format(ff.bestRange.minutes)} min</div></div>
        <div class="kpi"><div class="l">Max speed (est.)</div><div class="v">${ff.vMax >= 40 ? '≥ 40' : f0.format(ff.vMax)}<small>m/s</small></div><div class="s">${kmh(ff.vMax)} km/h · 35° tilt / 90 % thrust</div></div>
      </div>
      <div class="chart-card"><div id="chSpeed"></div></div>`;
    })() : ''}

    ${powerSection()}

    <h4>Operations</h4>
    <table class="data kv ops">
      <tr><td>Redundancy</td><td>${p.motorOut ? `T/W ${f2.format(p.motorOut.tw)} after one rotor failure${p.motorOut.tw < 1 ? ' – cannot hold altitude' : p.motorOut.tw < 1.15 ? ' – marginal' : ''}` : 'none (quad: no motor-out capability)'}</td></tr>
      <tr><td>Mission equipment</td><td>${result.equip.items.length ? `${result.equip.items.length} item${result.equip.items.length > 1 ? 's' : ''} · ${kgFmt(result.equip.massKg)} · ${f0.format(result.equip.powerW)} W` : 'none'}</td></tr>
      <tr><td>Regulatory (${esc(p.reg.region)}, indicative)</td><td>${esc(p.reg.category)}</td></tr>
    </table>
    ${p.reg.notes.length ? `<p class="hint">${p.reg.notes.map(esc).join(' ')} Indicative only – not legal advice.</p>` : ''}

    <h4>Endurance vs payload <small>hover, ${f0.format(d.mission.dod * 100)} % usable capacity</small></h4>
    <div class="chart-card"><div id="chEndurance"></div></div>
    <h4>Operating envelope <small>hover endurance, min · altitude × air temperature</small></h4>
    <div id="envGrid"><div class="muted" style="font-size:11px">computing…</div></div>
    <p class="hint">Air density effect only (thrust margin and hover power). Battery capacity loss in the cold is not modelled – below ≈ 5 °C pre-heat packs and keep extra reserve.</p>

    <h4>Thrust per rotor vs throttle <small>mid-pack ${f1.format(result.elec.VocMid)} V</small></h4>
    <div class="chart-card"><div id="chThrust"></div></div>

    <h4>Operating points</h4>
    <table class="data">
      <tr><th></th><th class="n">Throttle</th><th class="n">rpm</th><th class="n">A/motor</th><th class="n">A total</th><th class="n">kW</th><th class="n">kg/rotor</th><th class="n">Tip M</th></tr>
      ${opRow('Hover', h, result)}
      ${opRow('Max (mid-pack)', p.maxMid, result)}
      ${opRow('Max (full pack)', p.maxFull, result)}
    </table>
    ${thermalSection()}
    ${noiseSection()}

    <h4>Model parameters</h4>
    <table class="data kv">
      <tr><td>Air density (${f0.format(d.mission.altM)} m, ${f0.format(d.mission.tempC)} °C)</td><td class="n">${f2.format(p.rho)} kg/m³</td></tr>
      <tr><td>Prop C<sub>T</sub> / C<sub>P</sub> / figure of merit</td><td class="n">${p.pc.ct.toFixed(4)} / ${p.pc.cp.toFixed(4)} / ${f2.format(p.pc.fm)}</td></tr>
      <tr><td>Motor KV ${p.cal.kvEstimated ? '<span class="est">est.</span>' : ''}</td><td class="n">${p.cal.kv} rpm/V</td></tr>
      <tr><td>Prop data</td><td class="n">${esc(p.pc.source)}${Number.isFinite(p.pc.rpmLimit) ? ` · limit ${f0.format(p.pc.rpmLimit)} rpm` : ''}</td></tr>
      <tr><td>Effective resistance (${result.P.motor.phaseRmOhm ? 'datasheet phase R + drive' : 'calibrated, motor+ESC'})</td><td class="n">${f0.format(p.cal.R * 1000)} mΩ</td></tr>
      ${p.maxFull.limitedBy ? `<tr><td>Full-throttle limit</td><td class="n">${p.maxFull.limitedBy === 'rpm' ? `rpm ${f0.format(p.maxFull.rpm)}` : `torque ${f0.format(p.maxFull.torque)} N·m`} (drive limits output)</td></tr>` : ''}
      ${p.hover ? `<tr><td>Hover rpm / torque per rotor</td><td class="n">${f0.format(p.hover.rpm)} rpm · ${f0.format(p.hover.torque)} N·m</td></tr>` : ''}
      <tr><td>Pack: ${result.elec.cellsS}S ${f0.format(result.elec.capAh)} Ah, R<sub>i</sub></td><td class="n">${f0.format(result.elec.Rpack * 1000)} mΩ · ${f2.format(result.elec.energyWh / 1000)} kWh</td></tr>
      <tr><td>${result.P.motor.maxThrustModelled ? 'Max thrust (computed from datasheet KV/R)' : 'Calibration point (datasheet)'}</td><td class="n">${result.P.motor.maxThrustKg} kg @ ${result.P.motor.refV} V</td></tr>
      <tr><td>Thrust-stand calibration</td><td class="n">${result.calib ? `<span class="st ok">✓</span> ${esc(result.calib.src || 'CSV')} · ${result.calib.n} pts · RMS ${f1.format(result.calib.rms)} %` : d.calib ? '<span class="muted">stored for another motor/prop pair</span>' : '<span class="muted">none – datasheet model</span>'} <button class="btn small" data-act="calib" style="margin-left:6px">${result.calib ? 'Edit…' : 'Import CSV…'}</button></td></tr>
    </table>
    <p class="hint">Static-thrust model: T = C<sub>T</sub>ρn²D⁴, P = C<sub>P</sub>ρn³D⁵, coupled to a DC motor model whose effective resistance is calibrated to the datasheet max-thrust point. Endurance integrates the hover point over the discharge curve with pack sag. Results are pre-design estimates – validate with thrust-stand data.</p>`;

  const c = result.curves;
  const hoverPer = result.perf.W / G0 / result.geom.nRot;
  lineChart($('#chEndurance'), [{
    name: 'Hover endurance', color: 'var(--series-1)', area: true, points: c.payload.map((q) => ({ x: q.x, y: q.minutes, tw: q.tw })),
    fmt: (v) => `${f1.format(v)} min`, extra: [{ name: 'T/W', fmt: (q) => f2.format(q.tw) }],
  }], {
    xLabel: 'payload (kg)', xName: 'Payload', yLabel: 'min', xFmt: (v) => f0.format(v), yFmt: (v) => f0.format(v),
    refs: [
      { axis: 'y', value: d.mission.enduranceMin, label: `target ${d.mission.enduranceMin} min` },
      ...(p.maxPayloadReq > 0 ? [{ axis: 'x', value: p.maxPayloadReq, label: `T/W ${f1.format(d.mission.twReq)} limit ${f1.format(p.maxPayloadReq)} kg` }] : []),
    ],
    marker: { x: d.mission.payloadKg, y: p.endurance.minutes, label: `${f1.format(p.endurance.minutes)} min` },
    aria: 'Hover endurance versus payload',
  });
  lineChart($('#chThrust'), [{
    name: 'Thrust per rotor', color: 'var(--series-1)', points: c.throttle.map((q) => ({ x: q.x, y: q.thrustKg, kw: q.powerKw, a: q.currentA })),
    fmt: (v) => `${f1.format(v)} kg`, extra: [{ name: 'Power/rotor', fmt: (q) => `${f2.format(q.kw)} kW` }, { name: 'Pack current', fmt: (q) => `${f0.format(q.a)} A` }],
  }], {
    xLabel: 'throttle (%)', xName: 'Throttle', yLabel: 'kg', xFmt: (v) => `${v}`, yFmt: (v) => f0.format(v),
    refs: [{ axis: 'y', value: hoverPer, label: `hover ${f1.format(hoverPer)} kg` }],
    marker: h ? { x: Math.round(h.tau * 20) * 5, y: c.throttle[Math.round(h.tau * 20)].thrustKg, label: `${f0.format(h.tau * 100)} %` } : null,
    aria: 'Thrust per rotor versus throttle',
  });
  if (p.ff) {
    const ff = p.ff;
    lineChart($('#chSpeed'), [{
      name: 'Battery power', color: 'var(--series-1)', points: ff.curve.map((q) => ({ x: q.V, y: q.kw, m: q.minutes, km: q.rangeKm, t: q.tiltDeg })),
      fmt: (v) => `${f2.format(v)} kW`, extra: [{ name: 'Endurance', fmt: (q) => `${f1.format(q.m)} min` }, { name: 'Range', fmt: (q) => `${f1.format(q.km)} km` }, { name: 'Tilt', fmt: (q) => `${f0.format(q.t)}°` }],
    }], {
      xLabel: 'airspeed (m/s)', xName: 'Airspeed', yLabel: 'kW', xFmt: (v) => f0.format(v), yFmt: (v) => (Math.max(...ff.curve.map((q) => q.kw)) < 12 ? f1.format(v) : f0.format(v)), yMin: 0,
      refs: [
        { axis: 'y', value: p.hoverPowerW / 1000, label: `hover ${f2.format(p.hoverPowerW / 1000)} kW`, anchor: 'start' },
        ...(ff.cruise ? [{ axis: 'x', value: ff.cruise.V, label: `cruise ${f0.format(ff.cruise.V)} m/s` }] : []),
      ],
      marker: { x: ff.bestEndurance.V, y: ff.bestEndurance.kw, label: `best endurance ${f1.format(ff.bestEndurance.V)} m/s`, below: true },
      aria: 'Battery power versus airspeed',
    });
  }
  if (opsCache?.lines.length) barChart($('#chOpCost'), opsCache.lines.filter((l) => l.v > 0.005).map((l) => ({ label: l.k, value: l.v, sub: 'per flight hour' })),
    { fmt: (v) => money2(v), labelW: 200, aria: 'Operating cost per flight hour by item' });
  // The envelope needs ~36 evaluations: render it after the tab has painted.
  clearTimeout(envT);
  envT = setTimeout(() => { if (activeTab === 'perf') renderEnvelope($('#envGrid')); }, 80);
}
let envT = 0;

/* ------------------------------------------- power source & operations */
const LIMIT_TXT = { battery: 'battery', fuel: 'limited by fuel', buffer: 'buffer pack drains', tether: 'tethered' };
const money2 = (v) => v == null ? '—' : new Intl.NumberFormat('en', { style: 'currency', currency: REGIONS[design.region].currency, maximumFractionDigits: v < 10 ? 2 : 0 }).format(v);
let opsCache = null;
function powerSection() {
  const ps = result.power, e = result.perf.endurance, P = result.perf.hoverPowerW;
  const ops = opsCache = operations(design, result, (usd) => regionalPrice(usd, design.region));
  const o = ops.ops, cur = REGIONS[design.region].currency;
  const alt = ps && ps.type !== 'battery';
  const kw = (w) => f2.format(w / 1000);
  let k2, k3, k4;
  if (!alt) {
    k2 = `<div class="kpi"><div class="l">Pack energy</div><div class="v">${kw(result.elec.energyWh)}<small>kWh</small></div><div class="s">${result.elec.series * result.elec.parallel} module${result.elec.series * result.elec.parallel > 1 ? 's' : ''} · ${ops.cycles} cycles est.</div></div>`;
    k3 = `<div class="kpi"><div class="l">Charge time</div><div class="v">${f0.format(ops.chargeMin)}<small>min</small></div><div class="s">${f1.format(ops.chargerKw)} kW charger${o.chargerKw > 0 ? '' : ' (1C default)'}</div></div>`;
    k4 = `<div class="kpi"><div class="l">Pack sets for non-stop ops</div><div class="v">${ops.setsForContinuous}</div><div class="s">you have ${o.packSets} · swap ${f0.format(o.swapMin)} min</div></div>`;
  } else {
    const use = P / ps.contW;
    const stUse = e.deficitW ? 'error' : use > 0.9 ? 'warn' : 'ok';
    k2 = `<div class="kpi"><div class="l">${stIcon(stUse)} Source power (cont.)</div><div class="v">${kw(ps.contW)}<small>kW</small></div><div class="s">hover ${kw(P)} kW = ${f0.format(use * 100)} %${ps.count > 1 ? ` · ${ps.count} units` : ''}</div></div>`;
    if (ps.type === 'hybrid') k3 = `<div class="kpi"><div class="l">Fuel on board</div><div class="v">${f1.format(ps.fuelL)}<small>L</small></div><div class="s">${f1.format(ps.fuelKg)} kg ${esc(ps.fuelLabel)} · ${f1.format(ps.energyWh / 1000)} kWh el.</div></div>`;
    else if (ps.type === 'fuelcell') k3 = `<div class="kpi"><div class="l">Hydrogen on board</div><div class="v">${f0.format(ps.h2Kg * 1000)}<small>g</small></div><div class="s">${f1.format(ps.energyWh / 1000)} kWh el. · ${f0.format(ps.eff * 100)} % net (est.)</div></div>`;
    else k3 = `<div class="kpi"><div class="l">Tether</div><div class="v">${f0.format(ps.tetherM)}<small>m</small></div><div class="s">${f1.format(ps.items[1]?.kg || 0)} kg cable lifted · ${ps.groundKg ? `${ps.groundKg} kg ground station` : 'ground station'}</div></div>`;
    const res = e.battery?.minutes ?? 0;
    k4 = `<div class="kpi"><div class="l">${stIcon(res < 1.5 ? 'error' : res < 3 ? 'warn' : 'ok')} Reserve if source fails</div><div class="v">${f1.format(res)}<small>min</small></div><div class="s">buffer pack ${kw(result.elec.energyWh)} kWh · hover on battery</div></div>`;
  }
  const k1 = `<div class="kpi"><div class="l">Endurance</div><div class="v">${e.continuous ? '≥ 24<small>h</small>' : `${f1.format(e.minutes)}<small>min</small>`}</div><div class="s">${alt ? LIMIT_TXT[e.limit] + (e.deficitW ? ` (${kw(e.deficitW)} kW short)` : '') : 'battery only'}</div></div>`;
  const num = (k, label, unit, step = 1, min = 0) => `<label class="fld"><span>${label}</span><div class="inp"><input type="number" data-ops="${k}" value="${+(+o[k]).toFixed(3)}" min="${min}" step="${step}"><em>${unit}</em></div></label>`;
  const inputs = !alt ? [num('packSets', 'Pack sets owned', 'sets', 1, 1), num('chargerKw', 'Charger power (0 = 1C)', 'kW', 0.5), num('swapMin', 'Swap time', 'min', 1), num('shiftH', 'Shift length', 'h', 1, 1), num('elecPrice', 'Electricity', `${cur}/kWh`, 0.01)]
    : ps.type === 'hybrid' ? [num('refuelMin', 'Refuel turnaround', 'min', 1), num('shiftH', 'Shift length', 'h', 1, 1), ps.fuel === 'jet' ? num('jetPrice', 'Jet fuel', `${cur}/L`, 0.05) : num('fuelPrice', 'Gasoline', `${cur}/L`, 0.05)]
    : ps.type === 'fuelcell' ? [num('refuelMin', 'Cylinder swap', 'min', 1), num('shiftH', 'Shift length', 'h', 1, 1), num('h2Price', 'Hydrogen (350 bar)', `${cur}/kg`, 0.5)]
    : [num('shiftH', 'Shift length', 'h', 1, 1), num('elecPrice', 'Electricity', `${cur}/kWh`, 0.01)];
  return `<h4>Power source &amp; operating cost <small>${esc(POWER_TYPES[ps?.type || 'battery'].label)} · est.</small></h4>
    <div class="kpis four">${k1}${k2}${k3}${k4}</div>
    <div class="op-cost">
      <div class="op-cost-h"><span>Direct operating cost</span><b>${money2(ops.perHour)}</b><small>per flight hour</small></div>
      <div class="chart-card"><div id="chOpCost"></div></div>
    </div>
    <table class="data kv">
      <tr><td>Turnaround</td><td class="n">${ps?.type === 'tether' ? 'none – continuous power' : `${f0.format(ops.turnMin)} min ${esc(ops.turnLabel)}`}</td></tr>
      <tr><td>Flight hours per ${f0.format(o.shiftH)} h shift</td><td class="n">${f1.format(ops.airHoursPerShift)} h · ${f0.format(ops.utilisation * 100)} % in the air</td></tr>
      ${!alt ? `<tr><td>Battery set</td><td class="n">${money(ops.packCost)} · ${f0.format(ops.cycles)} cycles to 80 % (est.)</td></tr>` : ''}
    </table>
    <div class="grid2 ops-in">${inputs.join('')}</div>
    <p class="hint">${!alt
      ? 'Battery wear = pack price ÷ cycle life ÷ flight time per cycle. Cycle life to 80 % capacity is estimated by chemistry (LiPo ≈ 300, Li-ion ≈ 600, semi-solid ≈ 1000) – use the manufacturer figure for your pack. Charging at 92 % efficiency plus ≈ 15 % constant-voltage tail.'
      : ps.type === 'hybrid' ? `Fuel burn = hover power × ${f0.format(ps.sfc)} g/kWh specific fuel consumption${ps.est ? ' (est.)' : ''}. Overhaul reserve = 35 % of the genset price per TBO. The buffer pack sees shallow cycles (≈ 3× life). Fuel burn-off makes the drone lighter during flight – not modelled (conservative).`
      : ps.type === 'fuelcell' ? 'Hydrogen use from LHV 33.3 kWh/kg × net system efficiency (est.); 92 % of the cylinder is usable (residual pressure). Stack reserve = 50 % of the price over the rated life. Prices for 350 bar H₂ vary widely by supplier.'
      : 'Ground supply from grid or generator, 92 % tether transmission efficiency (est.) and 95 % ground rectifier. Endurance is capped at 24 h for display – real limits are motor/bearing wear and crew shifts.'}
    </p>`;
}
document.addEventListener('change', (e) => {
  const k = e.target?.dataset?.ops;
  if (!k) return;
  const v = parseFloat(e.target.value);
  if (Number.isFinite(v) && v >= 0) { design.ops = { ...DEFAULT_OPS, ...design.ops, [k]: v }; update({ rebuild3d: false }); }
});

/* left panel: power source */
const POWER_CAT = { hybrid: 'genset', fuelcell: 'fuelcell', tether: 'tether' };
function pickPowerUnit(type) {
  const P = result?.ok ? result.perf.hoverPowerW : 3000;
  const list = byCat(lib, POWER_CAT[type]).sort((a, b) => a.contW - b.contW);
  return (list.find((u) => u.contW >= P * 1.25) || list[list.length - 1])?.id || null;
}
function initPower() {
  $('#powerSeg').innerHTML = Object.entries(POWER_TYPES).map(([k, t]) => `<button data-pw="${k}" role="radio">${esc(t.short)}</button>`).join('');
  $('#powerSeg').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const type = b.dataset.pw, pw = design.power;
    pw.type = type;
    const cat = POWER_CAT[type];
    const key = { hybrid: 'genset', fuelcell: 'fuelcell', tether: 'tether' }[type];
    if (cat && !byId(lib, pw[key])) pw[key] = pickPowerUnit(type);
    if (type === 'fuelcell' && !byId(lib, pw.tank) && !byId(lib, pw.fuelcell)?.tankIncl) pw.tank = byId(lib, 'h2-ie-93-350') ? 'h2-ie-93-350' : byCat(lib, 'h2tank')[0]?.id;
    update();
    if (type !== 'battery') toast('The battery is now a <b>buffer pack</b>. Run <b>Suggest build</b> to re-size propulsion and pack for this source.', 4500);
  });
  const onEdit = (e) => {
    const k = e.target.dataset.pwk; if (!k) return;
    const pw = design.power;
    if (e.target.tagName === 'SELECT') pw[k] = e.target.value || null;
    else { const v = parseFloat(e.target.value); if (!Number.isFinite(v) || v < 0) return; pw[k] = v; }
    update();
  };
  $('#powerBody').addEventListener('change', onEdit);
  $('#powerBody').addEventListener('input', (e) => { if (e.target.tagName === 'INPUT') onEdit(e); });
}
function renderPower() {
  const pw = design.power, type = pw.type, body = $('#powerBody');
  $$('#powerSeg button').forEach((b) => b.classList.toggle('on', b.dataset.pw === type));
  const ps = result?.ok ? result.power : null, e = result?.ok ? result.perf.endurance : null;
  $('#powerSum').textContent = ps && type !== 'battery' ? `${f1.format(ps.massKg + ps.fuelKg)} kg · ${endTxt(e)}` : '';
  const key = JSON.stringify([type, pw.genset, pw.fuelcell, pw.tank, pw.tether, lib.length]);
  const focused = body.contains(document.activeElement);
  if (focused && body.dataset.key === key) { $('#powerInfo').innerHTML = powerInfo(ps, e); return; }
  body.dataset.key = key;
  const opt = (cat, sel, extra = '') => byCat(lib, cat).map((u) => `<option value="${esc(u.id)}" ${u.id === sel ? 'selected' : ''}>${esc(u.brand ? u.brand + ' ' : '')}${esc(u.model)} · ${u.contW ? f1.format(u.contW / 1000) + ' kW · ' : ''}${f1.format(u.massG / 1000)} kg${u.L ? ` · ${u.L} L ${u.bar} bar` : ''}</option>`).join('') + extra;
  const num = (k, label, unit, step, min, max) => `<label class="fld"><span>${label}</span><div class="inp"><input type="number" data-pwk="${k}" value="${pw[k]}" min="${min}" max="${max}" step="${step}"><em>${unit}</em></div></label>`;
  let html = '';
  if (type === 'hybrid') html = `<label class="fld wide"><span>Generator</span><div class="inp"><select data-pwk="genset">${opt('genset', pw.genset)}</select></div></label>
    <div class="grid2">${num('gensets', 'Units', 'pcs', 1, 1, 4)}${num('fuelL', 'Fuel', 'L', 0.5, 0, 200)}</div>`;
  else if (type === 'fuelcell') {
    const fc = byId(lib, pw.fuelcell);
    html = `<label class="fld wide"><span>Fuel cell</span><div class="inp"><select data-pwk="fuelcell">${opt('fuelcell', pw.fuelcell)}</select></div></label>
    <label class="fld wide"><span>H₂ cylinder</span><div class="inp"><select data-pwk="tank">${fc?.tankIncl ? `<option value="" ${!pw.tank ? 'selected' : ''}>integrated cylinder only</option>` : ''}${opt('h2tank', pw.tank)}</select></div></label>
    <div class="grid2">${num('fuelcells', 'Fuel cells', 'pcs', 1, 1, 4)}${num('tanks', 'Cylinders', 'pcs', 1, 0, 6)}</div>`;
  } else if (type === 'tether') html = `<label class="fld wide"><span>Tether system</span><div class="inp"><select data-pwk="tether">${opt('tether', pw.tether)}</select></div></label>
    <div class="grid2">${num('tetherM', 'Tether length', 'm', 10, 10, 500)}</div>`;
  body.innerHTML = html + `<div id="powerInfo">${powerInfo(ps, e)}</div>`;
}
function powerInfo(ps, e) {
  if (!ps) return '';
  if (ps.type === 'battery') return '<p class="hint" style="margin:4px 0 0">All energy comes from the battery pack above. Switch to a hybrid generator, hydrogen fuel cell or tether for long endurance – the pack then becomes a buffer.</p>';
  const u = ps.unit;
  const links = [u, ps.tank].filter((x) => x?.url).map((x) => `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.model)} ↗</a>`).join(' · ');
  const rows = ps.items.map((i) => `<tr><td>${esc(i.name)}${i.qty > 1 ? ` ×${i.qty}` : ''}${i.est ? ' <span class="est">est.</span>' : ''}</td><td class="n">${kgFmt(i.kg)}</td></tr>`).join('')
    + (ps.fuelKg ? `<tr><td>${ps.type === 'hybrid' ? 'Fuel' : 'Hydrogen'}</td><td class="n">${kgFmt(ps.fuelKg)}</td></tr>` : '');
  return `<table class="data kv pw-tab">${rows}<tr class="tot"><td>On board</td><td class="n">${kgFmt(ps.massKg + ps.fuelKg)}</td></tr></table>
    <p class="hint" style="margin:4px 0 0">${f1.format(ps.contW / 1000)} kW continuous${ps.type !== 'tether' ? ` · ${f1.format(ps.energyWh / 1000)} kWh electric` : ''} · ${e ? `${endTxt(e)} (${LIMIT_TXT[e.limit]})` : ''}${ps.est ? ' · <span class="est">est.</span>' : ''}${u?.notes ? `<br>${esc(u.notes)}` : ''}${links ? `<br>${links}` : ''}</p>`;
}

function opRow(name, s, r) {
  if (!s) return `<tr><td>${name}</td><td colspan="7" class="muted">not achievable</td></tr>`;
  const mach = (Math.PI * r.geom.D * s.rpm / 60) / Math.sqrt(1.4 * 287.05 * (design.mission.tempC + 273.15));
  return `<tr><td>${name}</td><td class="n">${f0.format(s.tau * 100)} %</td><td class="n">${f0.format(s.rpm)}</td><td class="n">${f0.format(s.Imotor * s.tau)}</td><td class="n">${f0.format(s.Itot)}</td><td class="n">${f1.format(s.batteryW / 1000)}</td><td class="n">${f1.format(s.effThrustN / G0)}</td><td class="n">${f2.format(mach)}</td></tr>`;
}

function thermalSection() {
  const t = result.thermal; if (!t?.hover) return '';
  const C = (v) => (v == null ? '<span class="muted">in motor</span>' : `${f0.format(v)} °C`);
  const lvlM = (v) => (v > t.limMotor ? 'error' : v > 100 ? 'warn' : 'ok');
  const lvlE = (v) => (v == null ? 'ok' : v > t.limEsc ? 'error' : v > 85 ? 'warn' : 'ok');
  const secs = (v) => (v == null ? '—' : !Number.isFinite(v) ? 'never (stays below)' : v <= 0 ? 'already above' : v > 600 ? `${f0.format(v / 60)} min` : `${f0.format(v)} s`);
  return `<h4>Motor &amp; ESC temperature <small>steady state · ambient ${f0.format(t.amb)} °C · est.</small></h4>
    <table class="data">
      <tr><th></th><th class="n">Loss / rotor</th><th class="n">Efficiency</th><th class="n">Motor</th><th class="n">ESC</th></tr>
      <tr><td>Hover</td><td class="n">${f0.format(t.hover.lossW)} W</td><td class="n">${f0.format(t.hover.eff * 100)} %</td><td class="n">${stIcon(lvlM(t.hover.motorC))} ${C(t.hover.motorC)}</td><td class="n">${t.integrated ? C(null) : `${stIcon(lvlE(t.hover.escC))} ${C(t.hover.escC)}`}</td></tr>
      <tr><td>Full throttle, if sustained</td><td class="n">${f0.format(t.max.lossW)} W</td><td class="n">${f0.format(t.max.eff * 100)} %</td><td class="n">${C(t.max.motorC)}</td><td class="n">${t.integrated ? C(null) : C(t.max.escC)}</td></tr>
    </table>
    <table class="data kv" style="margin-top:6px">
      <tr><td>Full throttle from hover → ${t.limMotor} °C motor</td><td class="n">${secs(t.fullMotorS)}</td></tr>
      ${t.integrated ? '' : `<tr><td>Full throttle from hover → ${t.limEsc} °C ESC</td><td class="n">${secs(t.fullEscS)}</td></tr>`}
      <tr><td>Motor R<sub>th</sub> · time constant</td><td class="n">${f2.format(t.Rth)} K/W · ${f0.format(t.tau)} s${t.liquid ? ' · liquid' : ''}</td></tr>
    </table>
    <p class="hint">ΔT = P<sub>loss</sub>·R<sub>th</sub>, first-order warm-up with τ = m·c·R<sub>th</sub>. Air-cooled motors: forced convection in the downwash (h ≈ 70 W/m²K over ≈ 0.045·m<sup>2/3</sup> m²); ESC loses ≈ 2.5 % of its throughput. Limits 120 °C motor windings (≈ 100 °C continuous), 90 °C ESC. A manufacturer's continuous rating overrides this estimate – log temperatures on the thrust stand. Loss model: ${esc(t.method)}.</p>`;
}
function noiseSection() {
  const n = result.noise; if (!n) return '';
  const lvl = { low: 'ok', moderate: 'ok', high: 'warn', 'very high': 'warn' }[n.cls];
  return `<h4>Noise drivers <small>hover · no absolute dB</small></h4>
    <table class="data kv">
      <tr><td>${stIcon(lvl)} Tip speed · tip Mach</td><td class="n">${f0.format(n.tip)} m/s · M ${f2.format(n.mach)} (${n.cls})</td></tr>
      <tr><td>Blade-passing frequency</td><td class="n">${f0.format(n.bpf)} Hz · ${n.B} blades × ${f0.format(n.rpm)} rpm</td></tr>
      <tr><td>Disc loading · rotors</td><td class="n">${f1.format(n.diskLoading)} kg/m² · ${n.rotors}</td></tr>
    </table>
    <p class="hint">Tonal rotor noise rises steeply with tip Mach (≈ M<sup>4–6</sup>); broadband noise with disc loading. Lower tip speed (larger, slower rotors) is the strongest lever; a low BPF carries further and is harder to mask. No dB figure is given on purpose: published multirotor noise models are fitted to drones below ≈ 7 kg and do not extrapolate to heavy lift – measure per EU 2019/945 (ISO 3744) instead.</p>`;
}

function renderStruct() {
  const host = $('#tab-struct');
  if (!result?.ok) { host.innerHTML = '<div class="empty">Incomplete design.</div>'; return; }
  const s = result.struct, g = result.geom, a = result.P.arm;
  const sfSt = s.sfBend < 1.5 ? 'error' : s.sfBend < 2.5 ? 'warn' : 'ok';
  const dSt = s.defl / g.Lfree > 0.01 ? 'warn' : 'ok';
  const res = s.f1P > 0 && (Math.abs(s.fn - s.f1P) / s.f1P < 0.15 || Math.abs(s.fn - s.f2P) / s.f2P < 0.15);
  const sec = a.shape === 'square' ? `□ ${a.b}×${a.b}×${a.t} mm` : `Ø ${a.od}/${a.id_} mm`;
  host.innerHTML = `${balanceSection()}
    <h4>Arm cantilever <small>clamp edge → rotor axis</small></h4>
    <div class="chart-card">${armSketch(s, g)}</div>
    <h4>Arm strength &amp; stiffness <small>${esc(sec)} · ${esc(s.mat.name)}</small></h4>
    <table class="data kv">
      <tr><td>Free length / cut length</td><td class="n">${f0.format(g.Lfree * 1000)} / ${f0.format(g.cutLen * 1000)} mm</td></tr>
      <tr><td>Max tip load ${g.coax ? '(coax pair)' : ''}</td><td class="n">${f0.format(s.Fmax)} N (${f1.format(s.Fmax / G0)} kgf)</td></tr>
      <tr><td>Root bending moment</td><td class="n">${f0.format(s.M)} N·m</td></tr>
      <tr><td>Bending stress / allowable</td><td class="n">${f0.format(s.sigma / 1e6)} / ${f0.format(s.mat.sigma / 1e6)} MPa</td></tr>
      <tr><td>${stIcon(sfSt)} Bending safety factor</td><td class="n"><b>${f2.format(s.sfBend)}</b> <span class="muted">(aim ≥ 2.5)</span></td></tr>
      <tr><td>Motor reaction torque ${g.coax ? '(net, coax)' : ''}</td><td class="n">${f1.format(s.Qmax)} N·m → τ ${f1.format(s.tau / 1e6)} MPa · SF ${s.sfTors > 99 ? '> 99' : f1.format(s.sfTors)}</td></tr>
      <tr><td>${stIcon(dSt)} Tip deflection at hover</td><td class="n">${f1.format(s.defl * 1000)} mm (${f2.format(100 * s.defl / g.Lfree)} %)</td></tr>
      <tr><td>Tip deflection at max thrust</td><td class="n">${f1.format(s.deflMax * 1000)} mm</td></tr>
      <tr><td>${stIcon(res ? 'warn' : 'ok')} Arm 1st bending frequency</td><td class="n">${f1.format(s.fn)} Hz</td></tr>
      <tr><td>Rotor excitation at hover (1P / 2P)</td><td class="n">${f1.format(s.f1P)} / ${f1.format(s.f2P)} Hz</td></tr>
      <tr><td>Tip mass (motor${g.coax ? 's' : ''}, mount${result.P.motor.integrated ? '' : ', prop, ESC'})</td><td class="n">${f2.format(s.tipMass)} kg</td></tr>
      <tr><td>Tube mass</td><td class="n">${f0.format(a.gPerM)} g/m · E ${f0.format(s.mat.E / 1e9)} GPa</td></tr>
    </table>
    <p class="hint">Euler–Bernoulli cantilever: σ = M·c/I at the clamp, δ = F·L³/(3EI), f = (1/2π)·√(3EI / L³(m<sub>tip</sub> + 0.236 m<sub>arm</sub>)). Torsion via Bredt thin-wall shear. Keep arm frequency ≥ 15 % away from 1P/2P to avoid resonance with rotor imbalance and blade passage.</p>
    <h4>Geometry</h4>
    <table class="data kv">
      <tr><td>Configuration</td><td class="n">${esc(result.cfg.name)} · ${g.nArms} arms · ${g.nRot} rotors</td></tr>
      <tr><td>Rotor diameter</td><td class="n">${f0.format(g.D * 1000)} mm (${result.P.prop.diaIn}")</td></tr>
      <tr><td>Wheelbase (motor–motor diagonal)</td><td class="n">${f0.format(g.wheelbase * 1000)} mm</td></tr>
      <tr><td>Overall span (tip to tip)</td><td class="n">${f0.format(g.span * 1000)} mm</td></tr>
      <tr><td>Adjacent prop tip gap</td><td class="n">${f0.format(g.tipGap * 1000)} mm</td></tr>
      <tr><td>Hub diameter</td><td class="n">${f0.format(g.hubR * 2000)} mm</td></tr>
      <tr><td>Total disc area</td><td class="n">${f2.format(g.nArms * Math.PI * g.D * g.D / 4)} m²</td></tr>
    </table>`;
}

/* ------------------------------------------------- mass properties & balance */
const mmS = (v) => { const r = Math.round(v * 1000); return r === 0 ? '0' : (r > 0 ? '+' : '−') + f0.format(Math.abs(r)); };
function balanceSection() {
  const mp = result.mp, L = mp.layout, rl = mp.rotorLoad, d = design;
  const imbSt = rl.imbalancePct > 10 ? 'warn' : 'ok';
  const useSt = rl.worstUse > 0.85 ? 'warn' : 'ok';
  const hasPay = result.mass.payload > 0;
  const num = (k, label, unit, v, step, title) => `<label class="fld" title="${title}"><span>${label}</span><div class="inp"><input type="number" data-lay="${k}" value="${v}" step="${step}"><em>${unit}</em></div></label>`;
  const bal = mp.offsetMm < 5;
  return `<h4>Mass properties &amp; balance <small>lumped-mass model · X forward, Y up, Z right</small></h4>
    <div class="chart-card bal-card">${balanceSketch()}</div>
    <div class="grid2 bal-lay">
      <label class="fld"><span>Battery</span><div class="seg small"><button data-lay-pos="top" class="${L.batteryPos !== 'bottom' ? 'on' : ''}">On top plate</button><button data-lay-pos="bottom" class="${L.batteryPos === 'bottom' ? 'on' : ''}">Under hub</button></div></label>
      ${num('batteryX', 'Battery fore/aft (+ fwd)', 'mm', L.batteryX, 5, 'Battery centre ahead (+) or behind (−) the hub centre')}
      ${hasPay ? num('payloadX', 'Payload fore/aft (+ fwd)', 'mm', L.payloadX, 5, 'Payload / hook ahead (+) or behind (−) the hub centre') : ''}
      ${mp.hasHook ? num('slingM', 'Sling length (dynamics)', 'm', L.slingM || 5, 0.5, 'Cable length used by the Dynamics simulation') : ''}
    </div>
    <div class="sim-row"><button class="btn small" data-act="balance" ${bal ? 'disabled' : ''} title="Slide the battery (then the payload) so the CoG sits over the hub">⚖ Auto-balance</button><span class="muted">${bal ? 'CoG within 5 mm of the hub centre' : `CoG ${f0.format(mp.offsetMm)} mm off centre`}</span></div>
    <table class="data kv">
      <tr><td>Total mass (model)</td><td class="n">${f1.format(mp.total)} kg</td></tr>
      <tr><td>Centre of gravity x / y / z</td><td class="n">${mmS(mp.cg.x)} / ${mmS(mp.cg.y)} / ${mmS(mp.cg.z)} mm</td></tr>
      <tr><td>CoG relative to the rotor plane</td><td class="n">${f0.format((mp.rotorPlaneY - mp.cg.y) * 1000)} mm below</td></tr>
      <tr><td>Inertia roll / pitch / yaw</td><td class="n">${f2.format(mp.I.roll)} / ${f2.format(mp.I.pitch)} / ${f2.format(mp.I.yaw)} kg·m²</td></tr>
      <tr><td>${stIcon(imbSt)} Hover rotor load imbalance</td><td class="n">${f1.format(rl.imbalancePct)} % · ${f1.format(rl.min / G0)}–${f1.format(rl.max / G0)} kg/rotor</td></tr>
      <tr><td>${stIcon(useSt)} Most loaded rotor in hover</td><td class="n">${f0.format(rl.worstUse * 100)} % of its max thrust</td></tr>
    </table>
    <p class="hint">Each mass group sits where the airframe carries it: arms as rods, motors/props/ESCs at the rotor stations, wiring and hardware as rings, battery as a box on the top plate or under the hub, mission equipment where the 3D model places it, a payload at the hook (or under the hub). Rotor loads are the least-norm thrust split that holds the CoG in hover – an offset CoG costs control authority on the loaded side.</p>`;
}
function balanceSketch() {
  const mp = result.mp, g = result.geom, rl = mp.rotorLoad, L = mp.layout;
  const W = 380, H = 300, ext = g.R + g.D / 2 + 0.05, k = (Math.min(W, H) / 2 - 16) / ext, cx = W / 2, cy = H / 2;
  const P = (x, z) => [cx + z * k, cy - x * k];
  const rot = rotorPositions(result);
  const st = new Map();
  rot.forEach((q, i) => { const key = `${q.x.toFixed(3)},${q.z.toFixed(3)}`; const e = st.get(key) || { x: q.x, z: q.z, T: 0, n: 0 }; e.T += rl.T[i]; e.n++; st.set(key, e); });
  let svg = `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" role="img" aria-label="Top view: rotor stations, battery, payload and centre of gravity">`;
  for (const e of st.values()) { const [x, y] = P(e.x, e.z); svg += `<line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" stroke="#4a525c" stroke-width="4" stroke-linecap="round"/>`; }
  svg += `<circle cx="${cx}" cy="${cy}" r="${g.hubR * k}" fill="#222731" stroke="#474f5b"/>`;
  for (const e of st.values()) {
    const [x, y] = P(e.x, e.z), dev = 100 * (e.T / e.n / rl.mean - 1);
    const hot = Math.abs(dev) >= 3;
    svg += `<circle cx="${x}" cy="${y}" r="${g.D / 2 * k}" fill="var(--series-1)" fill-opacity="${hot && dev > 0 ? 0.22 : 0.08}" stroke="${hot ? (dev > 0 ? 'var(--warning)' : 'var(--series-1)') : '#5b6573'}" stroke-width="1.5"/>`;
    svg += `<text x="${x}" y="${y + 4}" class="bal-t" text-anchor="middle">${dev >= 0 ? '+' : '−'}${f1.format(Math.abs(dev))} %</text>`;
  }
  // battery box + payload marker
  const side = Math.cbrt(result.mass.battery / 2100);
  const [bx, by] = P(L.batteryX / 1000, 0);
  svg += `<rect x="${bx - side * 0.525 * k}" y="${by - side * 0.8 * k}" width="${side * 1.05 * k}" height="${side * 1.6 * k}" rx="3" fill="#3a3f2a" stroke="#b8a44a" stroke-dasharray="${L.batteryPos === 'bottom' ? '4 3' : ''}"/><text x="${bx}" y="${by + 3}" class="bal-t sm" text-anchor="middle">battery</text>`;
  if (result.mass.payload > 0) { const [px, py] = P(L.payloadX / 1000, 0); svg += `<rect x="${px - 7}" y="${py - 7}" width="14" height="14" fill="none" stroke="var(--series-2)" stroke-width="2" transform="rotate(45 ${px} ${py})"/><text x="${px + 12}" y="${py + 16}" class="bal-t sm">${mp.hasHook ? 'hook' : 'payload'}</text>`; }
  // CoG (quartered disc) at its true position; offsets are small, so label them
  const [gx, gy] = P(mp.cg.x, mp.cg.z);
  svg += `<g><circle cx="${gx}" cy="${gy}" r="7" fill="#e6e9ee"/><path d="M${gx} ${gy}V${gy - 7}A7 7 0 0 1 ${gx + 7} ${gy}ZM${gx} ${gy}V${gy + 7}A7 7 0 0 1 ${gx - 7} ${gy}Z" fill="#0d0f13"/></g>`;
  svg += `<text x="${gx + 11}" y="${gy - 9}" class="bal-t">CoG ${mmS(mp.cg.x)} fwd · ${mmS(mp.cg.z)} right (mm)</text>`;
  svg += `<path d="M${cx} 6l6 10h-12z" fill="#9aa4b2"/><text x="${cx + 10}" y="15" class="bal-t sm">forward</text>`;
  svg += `<text x="6" y="${H - 6}" class="bal-t sm">rotor labels: hover load vs mean (coax pairs summed)</text>`;
  return svg + '</svg>';
}
function onStructEvent(e) {
  const t = e.target;
  if (e.type === 'change' && t.dataset.lay) {
    const v = parseFloat(t.value); if (!Number.isFinite(v)) return;
    design.layout = { ...design.layout, [t.dataset.lay]: t.dataset.lay === 'slingM' ? Math.max(0, Math.min(60, v)) : Math.round(Math.max(-3000, Math.min(3000, v))) };
    if (t.dataset.lay === 'slingM' && design.sim) { const { slingM, ...rest } = design.sim; design.sim = Object.keys(rest).length ? rest : null; }
    update(); return;
  }
  const b = t.closest('button'); if (!b || e.type !== 'click') return;
  if (b.dataset.layPos) { design.layout = { ...design.layout, batteryPos: b.dataset.layPos }; update(); }
  if (b.dataset.act === 'balance') {
    design.layout = autoBalance(design, result); update();
    toast(`Auto-balanced: battery ${mmS(design.layout.batteryX / 1000)} mm${result.mass.payload > 0 ? `, payload ${mmS(design.layout.payloadX / 1000)} mm` : ''} (fore/aft)`);
  }
}
$('#tab-struct').addEventListener('change', onStructEvent);
$('#tab-struct').addEventListener('click', onStructEvent);

function armSketch(s, g) {
  const W = 380, H = 120, x0 = 40, x1 = 290, y = 66;
  const dmax = Math.min(28, (s.deflMax / g.Lfree) * 600);
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" role="img" aria-label="Arm cantilever sketch">
    <defs><pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" stroke="#4a525c" stroke-width="2"/></pattern>
    <marker id="arr" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#e6e9ee"/></marker></defs>
    <rect x="14" y="30" width="26" height="72" fill="url(#hatch)" stroke="#474f5b"/>
    <path d="M${x0} ${y} Q ${(x0 + x1) / 2} ${y} ${x1} ${y - dmax}" stroke="#338ced" stroke-width="2" fill="none" stroke-dasharray="5 4" opacity=".8"/>
    <rect x="${x0}" y="${y - 6}" width="${x1 - x0}" height="12" rx="2" fill="#2b3038" stroke="#474f5b"/>
    <rect x="${x1 - 18}" y="${y - 22}" width="36" height="16" rx="3" fill="#3d4450"/>
    <line x1="${x1}" y1="${y - 26}" x2="${x1}" y2="${y - 58}" stroke="#e6e9ee" stroke-width="2" marker-start="arr"/>
    <text x="${x1 + 8}" y="${y - 44}" fill="#e6e9ee" font-size="11">F<tspan font-size="8" dy="2">max</tspan><tspan dy="-2"> ${f0.format(s.Fmax)} N</tspan></text>
    <line x1="${x0}" y1="${y + 26}" x2="${x1}" y2="${y + 26}" stroke="#9aa4b2" marker-start="arr" marker-end="arr"/>
    <text x="${(x0 + x1) / 2}" y="${y + 42}" fill="#9aa4b2" font-size="11" text-anchor="middle">L = ${f0.format(g.Lfree * 1000)} mm</text>
    <text x="${x1 - 6}" y="${y - dmax + 18}" fill="#338ced" font-size="10.5" text-anchor="end">δ<tspan font-size="8" dy="2">max</tspan><tspan dy="-2"> ${f1.format(s.deflMax * 1000)} mm (exagg.)</tspan></text>
    <text x="${x0 + 4}" y="${y - 12}" fill="#9aa4b2" font-size="10.5">M ${f0.format(s.M)} N·m · SF ${f2.format(s.sfBend)}</text>
  </svg>`;
}

const MASS_LABELS = { equipment: 'Mission equipment', motors: 'Motors', props: 'Propellers', escs: 'ESCs', battery: 'Battery', arms: 'Arm tubes', clamps: 'Clamps & mounts', plates: 'Center plates', gear: 'Landing gear', avionics: 'Avionics', wiring: 'Wiring', cooling: 'Liquid cooling', hvBox: 'HV junction box', hardware: 'Hardware', payload: 'Payload' };

function renderBom() {
  const host = $('#tab-bom');
  if (!result?.ok) { host.innerHTML = '<div class="empty">Incomplete design.</div>'; return; }
  const reg = REGIONS[design.region];
  const groups = [...new Set(result.bom.map((l) => l.group))];
  const massRows = Object.entries(result.mass).filter(([, v]) => v > 0.0005).sort((a, b) => b[1] - a[1])
    .map(([k, v]) => ({ label: MASS_LABELS[k], value: v, sub: `${f1.format(100 * v / result.perf.auw)} % of AUW` }));
  host.innerHTML = `
    <h4>Mass breakdown <small>AUW ${f1.format(result.perf.auw)} kg</small></h4>
    <div class="chart-card"><div id="chMass"></div></div>
    <h4>Bill of materials <small>${esc(reg.name)} · ${esc(reg.currency)}</small></h4>
    <table class="data">
      <tr><th>Item</th><th class="n">Qty</th><th class="n">Unit</th><th class="n">Total</th><th class="n">Mass</th></tr>
      ${groups.map((gname) => `<tr class="grp"><td colspan="5">${esc(gname)}</td></tr>` + result.bom.filter((l) => l.group === gname).map((l) => `
        <tr><td>${esc(l.name)}${l.est ? '<span class="est" title="Contains estimated values">est.</span>' : ''}
          ${l.note ? `<div class="muted">${esc(l.note)}</div>` : ''}
          <div class="links">${l.url ? `<a class="pri" href="${esc(l.url)}" target="_blank" rel="noopener">Manufacturer</a>` : ''}${l.links.map((v) => `<a href="${esc(v.url)}" target="_blank" rel="noopener" title="${esc(v.country)}">${esc(v.name)}</a>`).join('')}</div></td>
          <td class="n">${l.qty}${l.unit !== 'pcs' ? `<div class="muted">${esc(l.unit)}</div>` : ''}</td><td class="n">${money(l.unitPrice)}</td><td class="n">${money(l.total)}</td><td class="n">${l.massG != null ? kgFmt(l.massG / 1000) : ''}</td></tr>`).join('')).join('')}
      <tr class="tot"><td>Total (excl. payload)</td><td></td><td></td><td class="n">${money(result.cost)}</td><td class="n">${f1.format(result.perf.empty)} kg</td></tr>
    </table>
    <p class="hint">${bomSourceLine(design.region, lib)}. <a href="#" data-act="packs">Packs &amp; prices…</a></p>
    <p class="hint">${esc(reg.note)}. Vendor links open the shop's search (or a site search) for the part, so they keep working when catalogues change. Prices and masses marked <span class="est">est.</span> are estimates.</p>
    <div style="display:flex;gap:8px;margin-top:10px"><button class="btn small" data-act="csv">Export CSV</button><button class="btn small" data-act="report">Print report</button></div>`;
  barChart($('#chMass'), massRows, { fmt: (v) => kgFmt(v), labelW: 108, aria: 'Mass breakdown' });
}

function renderChecks() {
  const host = $('#tab-checks');
  const iss = (result?.issues || []).slice().sort((a, b) => ({ error: 0, warn: 1, info: 2 }[a.level] - { error: 0, warn: 1, info: 2 }[b.level]));
  const errs = iss.filter((i) => i.level === 'error').length, warns = iss.filter((i) => i.level === 'warn').length;
  const badge = $('#checkBadge');
  badge.className = 'badge ' + (errs ? 'error' : warns ? 'warn' : 'ok');
  badge.textContent = errs || warns || '✓';
  host.innerHTML = (errs + warns === 0 ? `<div class="allgood">${stIcon('ok')}<div><b>All design checks pass.</b><div class="muted">Compatibility, electrical, structural and performance checks are within limits.</div></div></div>` : '')
    + `<h4>${errs} error${errs === 1 ? '' : 's'} · ${warns} warning${warns === 1 ? '' : 's'} · ${iss.length - errs - warns} note${iss.length - errs - warns === 1 ? '' : 's'}</h4>`
    + iss.map((i) => `<div class="issue" data-slot="${esc(i.slot)}">${stIcon(i.level)}<div><div class="m"><span class="tag">${esc(i.slot)}</span>${esc(i.msg)}</div>${i.detail ? `<div class="d">${esc(i.detail)}</div>` : ''}</div></div>`).join('')
    + `<h4>What is checked</h4><p class="hint">Pack voltage vs motor/ESC range · ESC peak & continuous current · motor current, power and continuous torque · pack C-rating and voltage collapse · prop size range, rpm limit, restricted rpm band & tip Mach · coaxial pair units · integrated-system tube diameter · T/W vs requirement · hover throttle · recommended per-rotor load · endurance target · arm bending SF, deflection and resonance · prop tip clearance · landing-gear rating · power-module rating.</p>`;
}

function renderDimCard() {
  if (!result?.ok) { $('#dimCard').innerHTML = ''; return; }
  const g = result.geom;
  $('#dimCard').innerHTML = `<div class="cap">Key dimensions</div><table>
    <tr><td>Wheelbase</td><td>${f0.format(g.wheelbase * 1000)} mm</td></tr>
    <tr><td>Span (tip–tip)</td><td>${f0.format(g.span * 1000)} mm</td></tr>
    <tr><td>Rotor Ø</td><td>${f0.format(g.D * 1000)} mm</td></tr>
    <tr><td>Arm (free)</td><td>${f0.format(g.Lfree * 1000)} mm</td></tr>
    <tr><td>Hub Ø</td><td>${f0.format(g.hubR * 2000)} mm</td></tr>
    <tr><td>Tip gap</td><td>${f0.format(g.tipGap * 1000)} mm</td></tr></table>`;
  $('#vpTitle').innerHTML = `<b>${esc(result.cfg.name)}</b> · ${esc(result.P.motor.model)} · ${result.P.prop.diaIn}" · ${result.elec.cellsS}S`;
}

function renderStatus() {
  const r = result;
  if (!r?.ok) { $('#statusbar').innerHTML = `<span class="stx">${stIcon('error')} Incomplete design</span>`; return; }
  const e = r.issues.filter((i) => i.level === 'error').length, w = r.issues.filter((i) => i.level === 'warn').length;
  $('#statusbar').innerHTML = `<span class="stx">${stIcon(r.status)} ${e ? `${e} error${e > 1 ? 's' : ''}` : w ? `${w} warning${w > 1 ? 's' : ''}` : 'All checks pass'}</span>
    <span>AUW <b>${f1.format(r.perf.auw)} kg</b></span><span>T/W <b>${f2.format(r.perf.tw)}</b></span>
    <span>Hover <b>${r.perf.hover ? f0.format(r.perf.hover.tau * 100) + ' %' : '—'}</b> · <b>${f1.format(r.perf.hoverPowerW / 1000)} kW</b></span>
    <span>Endurance <b>${endTxt(r.perf.endurance)}</b>${r.power?.type !== 'battery' ? ` · ${esc(POWER_TYPES[r.power.type].short)}` : ''}</span><span>Cost <b>${money(r.cost)}</b></span>
    <span class="sp"></span>${projectChip(design)}${missionChip()}${templateChip()}<span>Region: ${esc(REGIONS[design.region].name)}</span><span>ρ ${f2.format(r.perf.rho)} kg/m³</span>`;
}

/* ============================================================ COMPLIANCE */
let compView = null;            // 'eu' | 'us' (default from the sourcing region)
const ROB_CLS = { NR: 'nr', Low: 'lo', Medium: 'me', High: 'hi' };
function renderComp() {
  const host = $('#tab-comp');
  if (!result?.ok || !result.perf.hover) { host.innerHTML = '<div class="empty">Complete the design (it must be able to hover) to assess compliance.</div>'; return; }
  const view = compView || (design.region === 'na' ? 'us' : 'eu');
  let plan = null;
  if (design.plan) { try { plan = planMission(design, result); } catch { plan = null; } }
  const s = soraAssess(design, result, plan);
  const inp = s.inp, P = result.P;
  const sel = (k, opts, label, hint = '') => `<label class="fld"><span>${label}</span><div class="inp"><select data-sora="${k}">${opts.map(([v, t]) => `<option value="${esc(v)}" ${String(inp[k]) === String(v) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>${hint ? `<em class="fh">${hint}</em>` : ''}</label>`;
  const num = (k, label, unit, step, auto = '') => `<label class="fld"><span>${label}</span><div class="inp"><input type="number" data-sora="${k}" value="${inp[k] || ''}" placeholder="${auto}" min="0" step="${step}"><em>${unit}</em></div></label>`;
  const chip = (lvl) => `<span class="rob ${ROB_CLS[lvl] || 'nr'}">${lvl}</span>`;
  const kpi = (l, v, sub, st) => `<div class="kpi"><div class="l">${st ? stIcon(st) + ' ' : ''}${l}</div><div class="v">${v}</div><div class="s">${sub}</div></div>`;
  const m = (v) => `${f0.format(v)} m`;
  const evidence = {
    '03': 'Maintenance plan (below)', '05': result.motorOut ? `motor-out T/W ${f2.format(result.motorOut.tw)}` : 'no motor-out redundancy (quad)',
    '06': P.link ? `C2: ${esc(P.link.model)}` : '—', '07': 'BOM + configuration record (documentation pack)',
    '08': design.plan ? 'Mission plan & time allocation (Mission tab)' : 'plan a mission', '18': P.fc ? `${esc(P.fc.model)}: envelope protection, geofence` : '—',
    '19': 'failsafes (RTL / land), parachute trigger logic', '23': 'gust & wind limits: Dynamics tab, mission weather', '24': 'IP rating / temperature range of parts – datasheets',
  };

  let body = '';
  if (view === 'eu') {
    const eu = euPathway(design, result, s);
    const arcRed = [[0, 'none']].concat(s.arcRedMax >= 1 ? [[1, 'one class (Annex C case)']] : [], s.arcRedMax >= 2 ? [[2, 'two classes (Annex C case)']] : []);
    body = `
    <div class="verdict ${eu.openOk ? 'ok' : s.level}">${stIcon(eu.openOk ? 'ok' : s.level)}<div><b>${esc(eu.category)}</b><div>${eu.openOk ? `No SORA needed in the open category. Flown in the specific category (e.g. closer to people), the assessment below gives ${s.sail ? 'SAIL ' + s.sail : 'certified'}.` : esc(s.verdict)}</div></div></div>
    <ul class="reasons">${eu.reasons.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>

    <h4>SORA 2.5 pre-assessment <small>${esc(SORA_REF)} · indicative</small></h4>
    <div class="kpis four">
      ${kpi('Intrinsic GRC', s.igrc ?? '—', `${s.colLabel} column · ${esc((POP_BANDS.find((p) => p.k === inp.pop) || {}).label || '')}`, s.outOfScope ? 'error' : null)}
      ${kpi('Final GRC', s.fgrc ?? '—', s.steps.length ? s.steps.map((x) => `${MITIGATIONS[x.k].label.split(' ')[0]} ${x.level} ${x.red}`).join(' · ') : 'no mitigations', s.certified ? 'error' : null)}
      ${kpi('Air risk class', `${s.arcInit.toUpperCase()}${s.arcRes !== s.arcInit ? '→' + s.arcRes.toUpperCase() : ''}`, esc(s.aec.label.split(' · ')[0]) + (s.vlos ? ' · VLOS' : ' · BVLOS'))}
      ${kpi('SAIL', s.sail || '—', s.sail ? `${s.osos.filter((o) => o.req !== 'NR').length} OSOs required` : 'certified category', s.level)}
    </div>

    <div class="grid2 sora-in">
      ${sel('pop', POP_BANDS.map((p) => [p.k, p.label]), 'Population in the iGRC footprint (max)', 'highest density under flight geography + buffer')}
      ${sel('vlos', [['auto', `auto (${s.vlos ? 'VLOS' : 'BVLOS'})`], ['vlos', 'VLOS'], ['bvlos', 'BVLOS']], 'Visual line of sight')}
      ${sel('aec', [['auto', `auto – ${s.aec.label.split(' · ')[0]}`], ...AEC.map((a) => [a.k, a.label])], 'Airspace (initial ARC)')}
      ${sel('arcRed', arcRed, 'Strategic air-risk mitigation')}
      ${num('hFG', 'Flight geography height', 'm', 10, String(s.hFG))}
      ${num('v0', 'Operating speed V₀', 'm/s', 1, f0.format(s.V0))}
      ${num('vMax', 'Max commanded speed', 'm/s', 1, f0.format(s.vMaxModel))}
      ${sel('altSrc', [['baro', 'barometric (1 m)'], ['gnss', 'GNSS (4 m)']], 'Altitude source')}
    </div>
    <h4>Ground-risk mitigations</h4>
    <div class="grid2 sora-in">
      ${sel('m1a', [['', 'none'], ['L', 'Low (−1)'], ['M', 'Medium (−2)']], MITIGATIONS.m1a.label)}
      ${sel('m1b', [['', 'none'], ['M', 'Medium (−1)'], ['H', 'High (−2)']], MITIGATIONS.m1b.label)}
      ${sel('m1c', [['', 'none'], ['L', 'Low (−1)']], MITIGATIONS.m1c.label)}
      ${sel('m2', [['auto', `auto (${s.chute ? 'parachute → Medium' : 'none'})`], ['', 'none'], ['M', 'Medium (−1)'], ['H', 'High (−2)']], 'M2 Impact dynamics (parachute)')}
      ${sel('buffer', [['auto', `auto (${s.grb.method})`], ['1:1', '1:1 rule'], ['ballistic', 'ballistic'], ...(s.chute ? [['parachute', 'parachute descent']] : [])], 'Ground risk buffer')}
      ${s.chute ? `${num('tP', 'Parachute opening time', 's', 0.5, '2')}${num('vz', 'Descent rate under canopy', 'm/s', 0.5, '5')}${num('windMax', 'Max operating wind', 'm/s', 1, '10')}` : ''}
    </div>
    <h4>Volumes &amp; containment</h4>
    <table class="data kv">
      <tr><td>Max characteristic dimension · max speed</td><td class="n">${f2.format(s.cd)} m · ${f0.format(s.vMax)} m/s${inp.vMax > 0 ? ' (FC limit)' : ' (model est.)'} → ${s.colLabel} column</td></tr>
      <tr><td>Contingency volume (horizontal · height)</td><td class="n">+${m(s.cv.s)} · ${m(s.cv.h)} AGL</td></tr>
      <tr><td>Ground risk buffer (${esc(s.grb.method)})</td><td class="n">${m(s.grb.value)} <span class="muted">· 1:1 ${m(s.grb.rule)} · ballistic ${m(s.grb.ballistic)}${s.grb.chute != null ? ` · parachute ${m(s.grb.chute)}` : ''}</span></td></tr>
      <tr><td>Adjacent area (3 min at max speed, 5–35 km)</td><td class="n">${f1.format(s.adjKm)} km</td></tr>
      <tr><td>Tactical mitigation (TMPR)</td><td class="n">${esc(s.tmpr)}</td></tr>
      <tr><td>${s.containment ? stIcon(s.containment.code === 'X' ? 'error' : s.containment.code === 'H' ? 'warn' : 'ok') : ''} Containment robustness</td><td class="n">${s.containment ? esc(s.containment.level) : '—'}</td></tr>
    </table>
    <div class="grid2 sora-in">
      ${sel('adjPop', ADJ_POP.map((p) => [p.k, p.label]), 'Adjacent area: average density')}
      ${sel('adjAsm', ADJ_ASM.map((p) => [p.k, p.label]), 'Largest outdoor assembly within 1 km')}
    </div>
    ${s.notes.length ? `<ul class="reasons">${s.notes.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    ${s.sail ? `<h4>Operational safety objectives <small>SAIL ${s.sail} · Table 14</small></h4>
    <table class="data oso">
      <tr><th>OSO</th><th>Objective · evidence from</th><th>Robustness</th><th>In LiftCAD</th></tr>
      ${s.osos.map((o) => `<tr class="${o.req === 'NR' ? 'nr' : ''}"><td class="n">#${o.id}</td><td>${esc(o.title)}<div class="muted" style="font-size:10.5px">${esc(o.who)}</div></td><td>${chip(o.req)}</td><td class="muted">${evidence[o.id] || ''}</td></tr>`).join('')}
    </table>` : ''}
    <h4>Design checklist <small>EU 2019/945 · 2019/947</small></h4>
    ${checkTable(eu.checklist)}
    <p class="hint">Pre-assessment for design decisions, not a SORA submission or legal advice. Population density must come from maps designated by the competent authority, airspace from the aeronautical chart; M1/M2 credits need the evidence in Annex B (parachute: ASTM F3322 or MoC Light-UAS.2512 for medium robustness).</p>`;
  } else {
    const us = usPathway(design, result, s);
    body = `
    <div class="verdict ${us.p107 ? 'ok' : 'warn'}">${stIcon(us.p107 ? 'ok' : 'warn')}<div><b>${esc(us.path)}</b><div>${us.p107 ? 'Remote pilot certificate (Part 107), registration under Part 48.' : 'Exemption petition with operating limitations; registration under Part 47; Certificate of Waiver or Authorization for the airspace.'}</div></div></div>
    <div class="grid2 sora-in">
      ${sel('vlos', [['auto', `auto (${s.vlos ? 'VLOS' : 'BVLOS'})`], ['vlos', 'VLOS'], ['bvlos', 'BVLOS']], 'Visual line of sight')}
      ${num('hFG', 'Max height AGL', 'm', 10, String(s.hFG))}
    </div>
    <h4>FAA checklist <small>14 CFR Part 107 / 137 / 89</small></h4>
    ${checkTable(us.checklist)}
    <p class="hint">Indicative only – not legal advice. Waivers and exemptions are granted case by case with operating limitations.</p>`;
  }
  host.innerHTML = `<div class="seg small comp-seg" id="compSeg"><button data-cv="eu" class="${view === 'eu' ? 'on' : ''}">EU · SORA 2.5</button><button data-cv="us" class="${view === 'us' ? 'on' : ''}">US · FAA</button></div>
    ${body}
    ${ownershipSection()}`;
  if (tcoCache) barChart($('#chTco'), tcoCache.lines.filter((l) => l.v > 0.005).map((l) => ({ label: l.k, value: l.v, sub: 'per flight hour' })), { fmt: (v) => money2(v), labelW: 220, aria: 'Cost of ownership per flight hour by item' });
}
function checkTable(rows) {
  const lbl = { ok: 'ok', warn: 'warn', error: 'error', info: 'info', manual: 'info' };
  return `<table class="data chk">${rows.map((c) => `<tr><td>${c.st === 'manual' ? '<span class="st man" aria-label="to verify">?</span>' : stIcon(lbl[c.st])}</td><td>${esc(c.item)}</td><td class="muted">${esc(c.note || '')}</td></tr>`).join('')}</table>`;
}
let tcoCache = null;
function ownershipSection() {
  const o = tcoCache = ownership(design, result, (usd) => regionalPrice(usd, design.region));
  const own = o.own, cur = REGIONS[design.region].currency;
  const every = (t) => t.unit === 'flight' ? 'every flight' : t.unit === 'h' ? `${t.every} h` : t.unit === 'cycles' ? `${t.every} cycles` : t.every % 12 === 0 ? `${t.every / 12} yr` : `${t.every} months`;
  const num = (k, label, unit, step) => `<label class="fld"><span>${label}</span><div class="inp"><input type="number" data-own="${k}" value="${+(+own[k]).toFixed(2)}" min="0" step="${step}"><em>${unit}</em></div></label>`;
  return `<h4>Maintenance plan <small>OSO #03 · intervals est. – manufacturer instructions take precedence</small></h4>
    <table class="data mnt">
      <tr><th>Area</th><th>Task</th><th class="n">Interval</th><th class="n">Labour</th><th class="n">Parts</th></tr>
      ${o.plan.map((t) => `<tr><td class="muted">${esc(t.group)}</td><td>${esc(t.what)}${t.note ? `<div class="muted" style="font-size:11px">${esc(t.note)}</div>` : ''}</td><td class="n">${every(t)}</td><td class="n">${t.labourH ? f1.format(t.labourH) + ' h' : '—'}</td><td class="n">${t.partsUsd ? money(regionalPrice(t.partsUsd, design.region)) : '—'}</td></tr>`).join('')}
    </table>
    <h4>Cost of ownership <small>${f0.format(own.hoursYear)} flight h/year · ${f0.format(own.years)} years · est.</small></h4>
    <div class="kpis four">
      <div class="kpi"><div class="l">Per flight hour</div><div class="v">${money2(o.perHour)}</div><div class="s">all-in, excl. crew${own.crewHour > 0 ? ' → incl. crew' : ''}</div></div>
      <div class="kpi"><div class="l">Per year</div><div class="v">${money(o.perYear)}</div><div class="s">${f0.format(own.hoursYear)} flight hours</div></div>
      <div class="kpi"><div class="l">Over ${f0.format(own.years)} years</div><div class="v">${money(o.life)}</div><div class="s">purchase ${money(o.hull)} incl.</div></div>
      <div class="kpi"><div class="l">Maintenance load</div><div class="v">${f2.format(o.labourH)}<small>h/h</small></div><div class="s">labour per flight hour</div></div>
    </div>
    <div class="chart-card"><div id="chTco"></div></div>
    <div class="grid2 ops-in">
      ${num('hoursYear', 'Flight hours per year', 'h', 10)}${num('years', 'Service life', 'years', 1)}
      ${num('residualPct', 'Residual value', '%', 5)}${num('insurancePct', 'Insurance per year', '% of hull', 0.5)}
      ${num('labourRate', 'Technician rate', `${cur}/h`, 5)}${num('crewHour', 'Crew cost (optional)', `${cur}/h`, 5)}
    </div>
    <p class="hint">Depreciation = purchase price (BOM) less residual value over the service life. Energy and wear come from the Performance tab's operating cost (battery cycle life, fuel or H₂, generator / stack reserves). Insurance rates for heavy UAS vary widely (≈ 5–12 % of hull value per year plus liability) – use your quote.</p>`;
}
document.addEventListener('change', (e) => {
  const t = e.target, ks = t?.dataset?.sora, ko = t?.dataset?.own;
  if (!ks && !ko) return;
  design.comp = design.comp || { sora: { ...DEFAULT_SORA }, own: { ...DEFAULT_OWN } };
  if (ks) {
    const v = t.tagName === 'SELECT' ? t.value : parseFloat(t.value);
    design.comp.sora = { ...DEFAULT_SORA, ...design.comp.sora, [ks]: ks === 'arcRed' ? +v : t.tagName === 'SELECT' ? v : (Number.isFinite(v) && v >= 0 ? v : 0) };
  } else {
    const v = parseFloat(t.value);
    if (!Number.isFinite(v) || v < 0) return;
    design.comp.own = { ...DEFAULT_OWN, ...design.comp.own, [ko]: v };
  }
  update({ rebuild3d: false });
});
document.addEventListener('click', (e) => {
  const b = e.target.closest('#compSeg button'); if (!b) return;
  compView = b.dataset.cv; renderComp();
});

/* ============================================================= TEMPLATES */
const tplById = (id) => TEMPLATES.find((t) => t.id === id);
// Fields that define a variation of a template (name and region excluded).
const variationKey = (d) => JSON.stringify([d.frame, d.parts, d.pack, d.mission, [...(d.equip || [])].sort(), d.advanced, d.power]);
function isModified(d, t) {
  const m = migrate(cloneDesign(t.design));
  return variationKey(migrateFull(d)) !== variationKey(m);
}
function migrateFull(d) { return migrate(cloneDesign(d)); }
function templateChip() {
  const t = tplById(design.templateId);
  if (!t) return '';
  return `<span><a href="#" data-act="templates" title="Open templates">Template: ${esc(t.name)}</a>${isModified(design, t) ? ' · <b>your variation</b>' : ''}</span>`;
}

const MISSION_ICON = {
  'turbine-inspect': '<svg viewBox="0 0 24 24" width="22" height="22"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 11V2.5"/><path d="M12 11l8 4.6"/><path d="M12 11l-8 4.6"/><path d="M12 11v11"/><circle cx="12" cy="11" r="1.2"/></g></svg>',
  'turbine-repair': '<svg viewBox="0 0 24 24" width="22" height="22"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 11V2.5"/><path d="M12 11l8 4.6"/><path d="M12 11l-8 4.6"/><path d="M12 11v11"/><path d="M16 20l4-4"/></g></svg>',
  spray: '<svg viewBox="0 0 24 24" width="22" height="22"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 20h18"/><path d="M6 16v4M10 14v6M14 15v5M18 13v7"/><path d="M5 6h14M8 6v3M12 6v3M16 6v3"/></g></svg>',
  survey: '<svg viewBox="0 0 24 24" width="22" height="22"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 4h16v16H4z"/><path d="M8 4v16M12 4v16M16 4v16"/></g></svg>',
  route: '<svg viewBox="0 0 24 24" width="22" height="22"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 18l6-9 6 6 6-11"/><circle cx="3" cy="18" r="1.4"/><circle cx="21" cy="4" r="1.4"/></g></svg>',
  delivery: '<svg viewBox="0 0 24 24" width="22" height="22"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 18c4-10 12-10 16 0"/><path d="M8 8h8v6H8z"/></g></svg>',
};

function missionChip() {
  const m = missionUI.last;
  if (!design.plan || !m) return '';
  return `<span><a href="#" data-goto="mission">Mission: ${esc(design.plan.name || m.label)}</a>${m.sorties?.length ? ` · ${fmtMin(m.totalS / 60)} on site, ${m.sorties.length} sortie${m.sorties.length > 1 ? 's' : ''}` : ''}${m.ok ? '' : ' · <b>not feasible</b>'}</span>`;
}

function loadMission(ms, withDrone) {
  const t = tplById(ms.drone);
  if (withDrone && t) { detachProject(); const d = migrate(cloneDesign(t.design)); d.region = design.region; d.templateId = t.id; design = d; }
  design.plan = { ...structuredClone(ms.plan), templateId: ms.id, name: ms.name };
  update();
  $('#tabs button[data-tab="mission"]').click();
  toast(`Loaded mission “${esc(ms.name)}”${withDrone && t ? ` with the ${esc(t.name)} drone` : ' on your current drone'}. Fetch live weather or move the launch point to plan your own operation.`, 5500);
}

function loadTemplate(t) {
  detachProject();
  const d = migrate(cloneDesign(t.design));
  d.region = design.region;
  d.templateId = t.id;
  design = d;
  update();
  toast(`Loaded template “${esc(t.name)}”. Change mission, parts or equipment to make your variation; the original stays available.`, 5000);
}

function openTemplates(kind = 'drone') {
  if (typeof kind !== 'string') kind = 'drone';
  let filter = 'all';
  const modal = showModal(`
    <div class="modal-head"><h2>Start from a template</h2><span class="sub">Proven starting points per industry, re-evaluated live with your region and the current model</span><button class="btn ghost x" data-close>✕</button></div>
    <div class="modal-tools"><div class="seg" id="tplKind"><button data-kind="drone">Drone templates</button><button data-kind="mission">Mission templates</button></div><div class="cat-tabs" id="tplInd"><button data-ind="all" class="on">All</button>${Object.entries(INDUSTRIES).map(([k, v]) => `<button data-ind="${k}">${esc(v.name)}</button>`).join('')}</div></div>
    <div class="modal-body single"><div class="modal-list" id="tplGrid"></div></div>
    <div class="modal-foot"><span class="note" id="tplNote"></span><button class="btn" data-act="new">Blank design</button><button class="btn" data-close>Close</button></div>`);
  const evals = new Map(TEMPLATES.map((t) => {
    const d = migrate(cloneDesign(t.design)); d.region = design.region;
    return [t.id, evaluate(d, lib, { steps: 10, curves: false })];
  }));
  const cur = result?.ok ? result : null;
  const plans = new Map();
  const planFor = (ms) => {
    if (!plans.has(ms.id)) {
      const t = tplById(ms.drone), d = migrate(cloneDesign(t.design));
      d.region = design.region; d.plan = structuredClone(ms.plan);
      plans.set(ms.id, planMission(d, evals.get(t.id)));
    }
    return plans.get(ms.id);
  };
  const hm = (min) => (min >= 60 ? `${Math.floor(min / 60)}:${String(Math.round(min % 60)).padStart(2, '0')} h` : `${f0.format(min)} min`);
  const missionKpi = (ms, m) => {
    const x = m.metrics;
    return { 'turbine-inspect': [x.turbinesPerDay, '', 'turbines/day'], 'turbine-repair': [hm(x.downtimeMin), '', 'downtime'], spray: [f1.format(x.haPerHour), 'ha/h', `${f1.format(x.areaHa)} ha`], survey: [f1.format(x.haPerHour), 'ha/h', `${f1.format(x.areaHa)} ha`], route: [f1.format(x.routeKm), 'km', 'route'], delivery: [f1.format(x.distKm), 'km', 'one way'] }[ms.plan.type];
  };
  const renderMissions = () => {
    $('#tplNote', modal).textContent = 'Real sites from OpenStreetMap with road access for the launch point. Each mission is planned with its recommended drone: sorties, transit, wind and typical ground times. Use it with your current drone to compare.';
    $('#tplGrid', modal).innerHTML = `<div class="tpl-grid">${MISSIONS.filter((ms) => filter === 'all' || ms.industry === filter).map((ms) => {
      const t = tplById(ms.drone), m = planFor(ms), k = missionKpi(ms, m);
      const mine = design.plan?.templateId === ms.id;
      return `<article class="tpl-card ${mine ? 'mine' : ''}">
        <div class="tpl-top"><span class="tpl-ico mis">${MISSION_ICON[ms.plan.type] || ''}</span><div><div class="tpl-ind">${esc(INDUSTRIES[ms.industry]?.name || '')} · ${esc(MISSION_TYPES[ms.plan.type].label)}</div><h3>${esc(ms.name)}</h3></div>${stIcon(m.ok ? (m.issues.some((i) => i.level === 'warn') ? 'warn' : 'ok') : 'error')}</div>
        <p class="tpl-blurb">${esc(ms.blurb)}</p>
        <div class="tpl-spec">📍 ${esc(ms.place)}</div>
        <div class="tpl-eq"><span>Drone: ${esc(t.name)}</span></div>
        <div class="tpl-kpis">
          <div><b>${m.sorties?.length ? hm(m.totalS / 60) : "—"}</b><span>on site</span></div>
          <div><b>${m.sorties?.length ? hm(m.flightS / 60) : "—"}</b><span>flight</span></div>
          <div><b>${m.sorties?.length ?? 0}</b><span>sorties</span></div>
          <div><b>${k[0]}</b>${k[1] ? ` ${k[1]}` : ''}<span>${k[2]}</span></div>
          <div><b>${f0.format(100 * m.workS / Math.max(1, m.totalS))} %</b><span>productive</span></div>
        </div>
        <div class="tpl-act"><button class="btn small" data-mis="${esc(ms.id)}" data-mine="1" title="Keep the drone you are designing and plan this mission with it">With my drone</button><button class="btn primary small" data-mis="${esc(ms.id)}">Use with recommended drone</button></div>
      </article>`;
    }).join('')}</div>`;
  };
  const render = () => {
    $$('#tplInd button', modal).forEach((b) => b.classList.toggle('on', b.dataset.ind === filter));
    $$('#tplKind button', modal).forEach((b) => b.classList.toggle('on', b.dataset.kind === kind));
    if (kind === 'mission') return renderMissions();
    $('#tplNote', modal).textContent = `Each template's propulsion, pack and structure were picked by the suggestion engine for its mission and equipment. Figures: hover and cruise endurance, AUW, cost in ${REGIONS[design.region].currency}.`;
    $('#tplGrid', modal).innerHTML = `<div class="tpl-grid">${TEMPLATES.filter((t) => filter === 'all' || t.industry === filter).map((t) => {
      const r = evals.get(t.id), cfg = CONFIGS[t.design.frame.config];
      const eqNames = (t.design.equip || []).map((id) => byId(lib, id)).filter((e) => e && e.kind !== 'comp').map((e) => e.model.replace(/\s*\(.*\)/, ''));
      const mine = design.templateId === t.id;
      const delta = mine && cur && r.ok ? `<div class="tpl-var">Your variation: AUW ${sign(cur.perf.auw - r.perf.auw)} kg · endurance ${sign(cur.perf.endurance.minutes - r.perf.endurance.minutes)} min · cost ${sign(cur.cost - r.cost, f0)}</div>` : '';
      return `<article class="tpl-card ${mine ? 'mine' : ''}" data-tpl="${esc(t.id)}">
        <div class="tpl-top"><span class="tpl-ico">${configIcon(t.design.frame.config)}</span><div><div class="tpl-ind">${esc(INDUSTRIES[t.industry].name)}</div><h3>${esc(t.name)}</h3></div>${r.ok ? stIcon(r.status) : ''}</div>
        <p class="tpl-blurb">${esc(t.blurb)}</p>
        <div class="tpl-spec">${esc(cfg.name)} · ${r.ok ? `${r.P.prop.diaIn}" · ${esc(r.P.motor.model)}` : ''}${t.design.mission.payloadKg ? ` · ${t.design.mission.payloadKg} kg payload` : ''}</div>
        ${eqNames.length ? `<div class="tpl-eq">${eqNames.map((n) => `<span>${esc(n)}</span>`).join('')}</div>` : ''}
        ${r.ok ? `<div class="tpl-kpis">
          <div><b>${f1.format(r.perf.auw)}</b> kg<span>AUW</span></div>
          <div><b>${r.perf.endurance.continuous ? '≥ 24 h' : f0.format(r.perf.endurance.minutes)}</b>${r.perf.endurance.continuous ? '' : ' min'}<span>${r.power?.type && r.power.type !== 'battery' ? esc(POWER_TYPES[r.power.type].short) : 'hover'}</span></div>
          <div><b>${r.ff?.cruise ? f0.format(r.ff.cruise.minutes) : '—'}</b> min<span>@ ${f0.format(t.design.mission.cruiseMs)} m/s</span></div>
          <div><b>${f2.format(r.perf.tw)}</b><span>T/W</span></div>
          <div><b>${money(r.cost)}</b><span>est. cost</span></div>
        </div>` : ''}
        ${delta}
        <div class="tpl-act"><button class="btn small" data-var="${esc(t.id)}" title="Load the template and search every airframe for alternatives with the same mission and equipment">Variations…</button><button class="btn primary small" data-use="${esc(t.id)}">${mine ? 'Reset to template' : 'Use template'}</button></div>
      </article>`;
    }).join('')}</div>`;
  };
  $('#tplInd', modal).addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { filter = b.dataset.ind; render(); } });
  $('#tplKind', modal).addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { kind = b.dataset.kind; render(); } });
  $('#tplGrid', modal).addEventListener('click', (e) => {
    const b = e.target.closest('[data-use]');
    if (b) { closeModal(); loadTemplate(tplById(b.dataset.use)); }
    const vb = e.target.closest('[data-var]');
    if (vb) { closeModal(); loadTemplate(tplById(vb.dataset.var)); setTimeout(() => openSuggest({ allFrames: true }), 60); }
    const mb = e.target.closest('[data-mis]');
    if (mb) { closeModal(); loadMission(MISSIONS.find((x) => x.id === mb.dataset.mis), !mb.dataset.mine); }
  });
  render();
}

function renderTab() {
  ({ perf: renderPerf, struct: renderStruct, bom: renderBom, checks: renderChecks, comp: renderComp, mission: () => missionUI.render(result, design), dyn: () => simUI.render(result, design) })[activeTab]();
}

let raf = 0;
function update({ rebuild3d = true } = {}) {
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(() => {
    result = evaluate(design, lib);
    save();
    syncInputs();
    renderSlots();
    renderEquip();
    renderPower();
    renderTab();
    if (activeTab !== 'checks') renderChecks();
    if (activeTab !== 'mission' && missionUI.shown) missionUI.render(result, design);
    else if (activeTab !== 'mission') missionUI.last = design.plan ? planMission(design, result) : null;   // for the status bar
    if (activeTab !== 'dyn' && simUI.shown) simUI.render(result, design);
    renderStatus();
    renderDimCard();
    if (rebuild3d) viewer.build(result, design);
  });
}

/* ================================================================ PICKER */
const PICK_COLS = {
  motor: [['KV', (i) => (i.kv ? i.kv : '—')], ['Cells', (i) => i.cells.join('–') + 'S'], ['Max thrust', (i) => `${i.maxThrustKg} kg${i.maxThrustModelled ? '*' : ''}`], ['Props', (i) => `${i.propRange[0]}${i.propRange[1] !== i.propRange[0] ? '–' + i.propRange[1] : ''}"`]],
  prop: [['Size', (i) => `${i.diaIn}×${i.pitchIn}"`], ['Ø', (i) => `${f0.format(i.diaIn * 25.4)} mm`], ['Max thrust', (i) => (i.maxThrustKg ? `${i.maxThrustKg} kg` : '—')], ['rpm limit', (i) => (i.rpmLimit ? f0.format(i.rpmLimit) : '—')], ['FM', (i) => f2.format(propCoeffs(i).fm)]],
  esc: [['Cont.', (i) => `${i.contA} A`], ['Peak', (i) => (i.peakA ? `${i.peakA} A` : '—')], ['Cells', (i) => i.cells.join('–') + 'S'], ['Max V', (i) => `${f0.format(i.cells[1] * 4.2)} V`]],
  battery: [['Config', (i) => `${i.S}S ${i.capAh} Ah`], ['C', (i) => `${i.cRate}C`], ['Wh/kg', (i) => f0.format(i.S * NOMINAL_CELL_V[i.chem] * i.capAh / (i.massG / 1000))]],
  arm: [['Section', (i) => (i.shape === 'square' ? `□${i.b}×${i.t}` : `Ø${i.od}/${i.id_}`)], ['g/m', (i) => f0.format(i.gPerM)], ['EI', (i) => `${f0.format(MATERIALS[i.mat].E * i.I)} N·m²`]],
  plate: [['Thickness', (i) => `${i.tMm} mm`]],
  gear: [['MTOW', (i) => `≤ ${i.maxMtowKg} kg`]],
  power: [['Rating', (i) => `${i.maxA} A / ${i.maxS}S`]],
  equip: [['Type', (i) => EQUIP_KIND[i.kind] || '—'], ['Power', (i) => (i.powerW ? `${i.powerW} W` : '—')], ['Rating', (i) => (i.maxMtowKg ? `≤ ${i.maxMtowKg} kg MTOW` : i.maxLoadKg ? `≤ ${i.maxLoadKg} kg` : i.tankL ? `${i.tankL} L` : '—')]],
  fc: [], gps: [], link: [],
};

function unitPriceUsd(i) { return i.usd ?? (i.usdPerM != null ? i.usdPerM : i.usdPerM2 != null ? i.usdPerM2 : null); }
function priceSuffix(i) { return i.usdPerM != null ? '/m' : i.usdPerM2 != null ? '/m²' : ''; }

function openPicker(cat, fromLibrary = false) {
  let state = { cat, q: '', compatOnly: false, sel: null };
  const modal = showModal(`
    <div class="modal-head"><h2>${fromLibrary ? 'Component library' : 'Select component'}</h2><span class="sub" id="pkSub"></span><button class="btn ghost x" data-close>✕</button></div>
    <div class="modal-tools">
      <div class="cat-tabs" id="pkCats">${Object.entries(CATEGORIES).map(([k, c]) => `<button data-cat="${k}">${c.short}</button>`).join('')}</div>
      <span class="spacer" style="flex:1"></span>
      <div class="inp" style="width:220px"><input id="pkSearch" placeholder="Search brand, model…"></div>
      <label style="display:flex;gap:6px;align-items:center;font-size:12px;color:var(--text-2)"><input type="checkbox" id="pkCompat"> Compatible only</label>
      <button class="btn small" id="pkAdd">+ Custom part</button>
      <button class="btn small" id="pkPacks" title="Install community packs, review parts, update prices">Packs &amp; review…</button>
    </div>
    <div class="modal-body"><div class="modal-list" id="pkList"></div><div class="modal-detail" id="pkDetail"></div></div>
    <div class="modal-foot"><span class="note">Δ columns: effect of swapping this part into the current design (dependent parts auto-adapted). Region: ${esc(REGIONS[design.region].name)}.</span><button class="btn" data-close>Close</button></div>`);

  let ranked = [];
  const refresh = () => {
    $$('#pkCats button', modal).forEach((b) => b.classList.toggle('on', b.dataset.cat === state.cat));
    $('#pkSub', modal).textContent = CATEGORIES[state.cat].label;
    ranked = rankSlot(design, lib, state.cat, result);
    if (!state.sel || !ranked.some((r) => r.item.id === state.sel)) state.sel = design.parts[state.cat] && ranked.some((r) => r.item.id === design.parts[state.cat]) ? design.parts[state.cat] : ranked[0]?.item.id;
    $('.modal-foot .note', modal).textContent = state.cat === 'equip'
      ? `Δ columns: effect of adding this item to the current design. Region: ${REGIONS[design.region].name}.`
      : `Δ columns: effect of swapping this part into the current design (dependent parts auto-adapted). Region: ${REGIONS[design.region].name}.`;
    renderList();
  };
  const renderList = () => {
    const q = state.q.toLowerCase();
    const rows = ranked.filter((r) => (!state.compatOnly || r.status !== 'error') && (!q || `${r.item.brand} ${r.item.model}`.toLowerCase().includes(q)));
    const cols = PICK_COLS[state.cat] || [];
    $('#pkList', modal).innerHTML = rows.length ? `<table class="pick"><thead><tr><th></th><th>Component</th>${cols.map((c) => `<th class="n">${c[0]}</th>`).join('')}<th class="n">Mass</th><th class="n">Price</th><th class="n">Δ AUW</th><th class="n">Δ Endur.</th><th class="n">T/W</th><th class="n">Δ Cost</th></tr></thead><tbody>
      ${rows.map((r) => {
        const i = r.item, dl = r.delta, isCur = state.cat === 'equip' ? design.equip.includes(i.id) : design.parts[state.cat] === i.id || (state.cat === 'prop' && result?.P?.prop?.id === i.id);
        const pr = unitPriceUsd(i);
        return `<tr data-id="${esc(i.id)}" class="${state.sel === i.id ? 'sel' : ''} ${isCur ? 'cur' : ''}">
          <td>${stIcon(r.status)}</td>
          <td><div class="nm">${esc(i.model)}${i.est?.length ? '<span class="est">est.</span>' : ''}${i.custom ? '<span class="est">custom</span>' : ''}${i.pack ? `<span class="est" title="From pack ${esc(i.pack.name)} v${esc(i.pack.version)}">pack</span>` : ''}${i.priceDate ? `<span class="est" title="Price updated ${esc(i.priceDate)}">price ${esc(i.priceDate.slice(0, 7))}</span>` : ''}</div><div class="br">${esc(i.brand)}${i.integrated ? ' · integrated system' : ''}${i.integratedWith ? ' · kit-only' : ''}</div></td>
          ${cols.map((c) => `<td class="n">${esc(c[1](i))}</td>`).join('')}
          <td class="n">${i.massG != null ? kgFmt(i.massG / 1000) : i.gPerM ? `${f0.format(i.gPerM)} g/m` : '—'}</td>
          <td class="n">${pr ? money(regionalPrice(pr, design.region)) + priceSuffix(i) : i.integratedWith ? 'incl.' : '—'}</td>
          <td class="n ${dl ? (dl.auw > 0.05 ? 'neg' : dl.auw < -0.05 ? 'pos' : '') : ''}">${dl ? sign(dl.auw) : '—'}</td>
          <td class="n ${dl ? (dl.endurance > 0.05 ? 'pos' : dl.endurance < -0.05 ? 'neg' : '') : ''}">${dl ? sign(dl.endurance) : '—'}</td>
          <td class="n">${r.r.ok ? f2.format(r.r.perf.tw) : '—'}</td>
          <td class="n ${dl ? (dl.cost > 1 ? 'neg' : dl.cost < -1 ? 'pos' : '') : ''}">${dl ? sign(dl.cost, f0) : '—'}</td></tr>`;
      }).join('')}</tbody></table>` : '<div class="empty">No components match.</div>';
    renderDetail();
  };
  const renderDetail = () => {
    const r = ranked.find((x) => x.item.id === state.sel);
    const host = $('#pkDetail', modal);
    if (!r) { host.innerHTML = '<div class="empty">Select a component</div>'; return; }
    const i = r.item;
    const specs = detailSpecs(i);
    const links = vendorLinks(i, design.region);
    const isEq = state.cat === 'equip';
    const isCur = isEq ? design.equip.includes(i.id) : design.parts[state.cat] === i.id;
    const kitOnly = !!i.integratedWith;
    host.innerHTML = `<div class="detail">
      <h3>${esc(i.model)}</h3><div class="br">${esc(i.brand)} · ${esc(CATEGORIES[i.cat].label)}</div>
      <table>${specs.map(([k, v, f]) => `<tr><td>${k}</td><td>${v}${estTag(i, f)}</td></tr>`).join('')}${sourceRows(i).map(([k, v]) => `<tr class="src"><td>${k}</td><td>${v}</td></tr>`).join('')}</table>
      ${priceFormHtml(i, design.region)}
      ${i.notes ? `<div class="notes">${esc(i.notes)}</div>` : ''}
      ${r.changes?.length ? `<div class="chg"><b>Auto-adapted to stay compatible:</b><br>${r.changes.map(esc).join('<br>')}</div>` : ''}
      ${r.r.ok ? `<div class="chg"><b>With this part:</b> AUW ${f1.format(r.r.perf.auw)} kg · T/W ${f2.format(r.r.perf.tw)} · hover ${r.r.perf.hover ? f0.format(r.r.perf.hover.tau * 100) + ' %' : '—'} · ${f1.format(r.r.perf.endurance.minutes)} min · ${money(r.r.cost)}</div>` : ''}
      ${[...r.errors, ...r.warns].slice(0, 5).map((x) => `<div class="iss">${stIcon(x.level)}<span>${esc(x.msg)}</span></div>`).join('')}
      <h4 style="margin:14px 0 6px;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:var(--text-2)">Buy · ${esc(REGIONS[design.region].name)}</h4>
      <div class="links">${i.url ? `<a class="pri" href="${esc(i.url)}" target="_blank" rel="noopener">Manufacturer / datasheet</a>` : ''}${links.map((v) => `<a href="${esc(v.url)}" target="_blank" rel="noopener">${esc(v.name)} <span class="muted">${esc(v.country)}</span></a>`).join('')}</div>
      <div style="display:flex;gap:8px;margin-top:16px">
        ${isEq ? `<button class="btn primary" id="pkEq">${isCur ? 'Remove from design' : 'Add to design'}</button>`
          : `<button class="btn primary" id="pkUse" ${isCur || kitOnly ? 'disabled' : ''}>${isCur ? 'In design' : kitOnly ? 'Included with its system' : 'Use in design'}</button>`}
        ${i.custom ? '<button class="btn" id="pkDel">Delete custom part</button>' : ''}
      </div></div>`;
    $('#puSave', host)?.addEventListener('click', () => {
      const v = parseFloat($('#puPrice', host).value);
      if (!(v > 0)) { toast('Enter a price above zero'); return; }
      addPriceUpdate(i, v, $('#puSrc', host).value.trim(), design.region);
      lib = buildLib(); update({ rebuild3d: false }); refresh();
      toast(`Price of ${esc(i.model)} updated to ${money(v)}`);
    });
    $('#pkUse', host)?.addEventListener('click', () => {
      design.parts[state.cat] = i.id;
      const ch = adaptDependents(design, lib, state.cat);
      if (state.cat === 'prop') design.frame.propDiaIn = i.diaIn;
      closeModal(); update();
      toast(`${esc(i.model)} selected${ch.length ? '. Adapted: ' + ch.map(esc).join(' · ') : ''}`, ch.length ? 6000 : 2500);
    });
    $('#pkEq', host)?.addEventListener('click', () => {
      design.equip = isCur ? design.equip.filter((x) => x !== i.id) : [...design.equip, i.id];
      closeModal(); update();
      toast(`${esc(i.model)} ${isCur ? 'removed' : 'added'}`);
    });
    $('#pkDel', host)?.addEventListener('click', () => {
      custom = custom.filter((c) => c.id !== i.id);
      localStorage.setItem(LS_CUSTOM, JSON.stringify(custom));
      lib = buildLib(); refresh();
    });
  };

  $('#pkCats', modal).addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { state.cat = b.dataset.cat; state.sel = null; refresh(); } });
  $('#pkSearch', modal).addEventListener('input', (e) => { state.q = e.target.value; renderList(); });
  $('#pkCompat', modal).addEventListener('change', (e) => { state.compatOnly = e.target.checked; renderList(); });
  $('#pkList', modal).addEventListener('click', (e) => { const tr = e.target.closest('tr[data-id]'); if (tr) { state.sel = tr.dataset.id; $$('tr', modal).forEach((t) => t.classList.toggle('sel', t === tr)); renderDetail(); } });
  $('#pkList', modal).addEventListener('dblclick', (e) => { if (e.target.closest('tr[data-id]')) ($('#pkUse', modal) || $('#pkEq', modal))?.click(); });
  $('#pkAdd', modal).addEventListener('click', () => openCustomForm(state.cat));
  $('#pkPacks', modal).addEventListener('click', () => openPacks());
  setTimeout(refresh, 0);
  $('#pkList', modal).innerHTML = '<div class="empty"><span class="spinner"></span></div>';
}

function detailSpecs(i) {
  const row = (k, v, f) => [k, esc(v), f];
  const s = [];
  if (i.massG != null) s.push(row('Mass', `${f0.format(i.massG)} g`, 'massG'));
  const pr = unitPriceUsd(i);
  if (pr) s.push(row('Price (indicative)', money(regionalPrice(pr, design.region)) + priceSuffix(i), i.usd != null ? 'usd' : i.usdPerM != null ? 'usdPerM' : 'usdPerM2'));
  switch (i.cat) {
    case 'motor':
      s.push(row('Type', i.integrated ? 'Integrated (motor + ESC + prop)' : 'Motor only'));
      s.push(row('KV', i.kv ? `${i.kv} rpm/V` : 'not published', 'kv'));
      if (i.pairUnit) s.push(row('Unit', 'Coaxial pair: 2 motors, 2 ESCs, 2 props per unit (mass/thrust listed per rotor, price per pair)'));
      s.push(row('Cells', `${i.cells.join('–')}S (${f0.format(i.cells[0] * 3.7)}–${f0.format(i.cells[1] * 4.2)} V)`, 'cells'));
      s.push(row(i.maxThrustModelled ? 'Max thrust (computed)' : 'Max thrust (datasheet)', `${i.maxThrustKg} kg @ ${i.refV} V with ${byId(lib, i.refProp)?.model || i.refProp}`, 'maxThrustKg'));
      if (i.phaseRmOhm) s.push(row('Phase resistance', `${i.phaseRmOhm} mΩ`, 'phaseRmOhm'));
      if (i.maxTorqueNm) s.push(row('Torque peak / continuous', `${i.maxTorqueNm} / ${i.contTorqueNm ?? '—'} N·m`, 'maxTorqueNm'));
      if (i.maxRpm) s.push(row('Max speed', `${f0.format(i.maxRpm)} rpm`, 'maxRpm'));
      if (i.cooling) s.push(row('Cooling', i.cooling === 'liquid' ? 'Liquid (pump/radiator required)' : i.cooling));
      s.push(row('Reference prop', byId(lib, i.refProp)?.model || i.refProp));
      if (i.recThrustKg) s.push(row('Recommended load', `${i.recThrustKg.join('–')} kg/rotor`, 'recThrustKg'));
      if (i.maxCurrentA) s.push(row('Max current', `${i.maxCurrentA} A`, 'maxCurrentA'));
      if (i.maxPowerW) s.push(row('Max power', `${f0.format(i.maxPowerW)} W`, 'maxPowerW'));
      s.push(row('Prop range', `${i.propRange.join('–')}"`));
      if (i.tubeOD) s.push(row('Arm tube', `Ø${i.tubeOD} mm round`, 'tubeOD'));
      break;
    case 'prop': {
      const pc = propCoeffs(i);
      s.push(row('Diameter × pitch', `${i.diaIn} × ${i.pitchIn}" (Ø${f0.format(i.diaIn * 25.4)} mm)`, 'diaIn'), row('C_T / C_P / FM', `${pc.ct.toFixed(4)} / ${pc.cp.toFixed(4)} / ${f2.format(pc.fm)} (${pc.source})`));
      if (i.maxThrustKg) s.push(row('Max thrust (datasheet)', `${i.maxThrustKg} kg`));
      if (i.rpmLimit) s.push(row('rpm limit', `${f0.format(i.rpmLimit)} rpm`));
      if (i.restrictRpm) s.push(row('Avoid continuous', `${i.restrictRpm.join('–')} rpm`));
      break;
    }
    case 'esc':
      s.push(row('Continuous current', `${i.contA} A`), row('Cells', `${i.cells.join('–')}S (≤ ${f0.format(i.cells[1] * 4.2)} V)`, 'cells'));
      if (i.peakA) s.push(row('Peak current', `${i.peakA} A`, 'peakA'));
      if (i.cooling) s.push(row('Cooling', i.cooling === 'liquid' ? 'Liquid' : i.cooling));
      break;
    case 'battery': s.push(row('Configuration', `${i.S}S · ${i.capAh} Ah · ${i.chem}`), row('Energy', `${f0.format(i.S * NOMINAL_CELL_V[i.chem] * i.capAh)} Wh`), row('Continuous', `${i.cRate}C (${f0.format(i.cRate * i.capAh)} A)`, 'cRate'), row('Internal resistance', `${i.irMohm} mΩ`, 'irMohm')); break;
    case 'arm': s.push(row('Section', i.shape === 'square' ? `□ ${i.b}×${i.b}, wall ${i.t} mm` : `Ø ${i.od} / ${i.id_} mm`), row('Material', i.material), row('E / σ allow.', `${f0.format(MATERIALS[i.mat].E / 1e9)} GPa / ${f0.format(MATERIALS[i.mat].sigma / 1e6)} MPa`), row('Mass per metre', `${f0.format(i.gPerM)} g/m`), row('Bending stiffness EI', `${f0.format(MATERIALS[i.mat].E * i.I)} N·m²`)); break;
    case 'plate': s.push(row('Thickness', `${i.tMm} mm`)); break;
    case 'gear': s.push(row('Rated MTOW', `${i.maxMtowKg} kg`)); break;
    case 'power': s.push(row('Rating', `${i.maxA} A · up to ${i.maxS}S`)); break;
    case 'equip':
      s.push(row('Type', EQUIP_KIND[i.kind] || '—'), row('Average power', `${i.powerW ?? 0} W (from main pack)`, 'powerW'), row('Drag area', `${i.dragM2 ?? 0} m²`, 'dragM2'));
      if (i.maxMtowKg) s.push(row('Rated MTOW', `${i.maxMtowKg} kg`));
      if (i.maxLoadKg) s.push(row('Rated load', `${i.maxLoadKg} kg`));
      if (i.tankL) s.push(row('Capacity', `${i.tankL} L`));
      break;
  }
  return s;
}

/* ============================================================ CUSTOM PARTS */
const FORM = {
  motor: [['brand', 'Brand', 't'], ['model', 'Model', 't'], ['integrated', 'Integrated (motor+ESC+prop)', 'c'], ['kv', 'KV (blank = estimate)', 'n'], ['cellsMin', 'Min cells (S)', 'n', 12], ['cellsMax', 'Max cells (S)', 'n', 12], ['refV', 'Datasheet voltage (V)', 'n', 48], ['maxThrustKg', 'Datasheet max thrust (kg)', 'n'], ['refProp', 'Datasheet prop', 'prop'], ['propMin', 'Min prop (in)', 'n'], ['propMax', 'Max prop (in)', 'n'], ['massG', 'Mass (g)', 'n'], ['maxCurrentA', 'Max current (A)', 'n'], ['tubeOD', 'Tube Ø (integrated, mm)', 'n'], ['usd', 'Price (USD)', 'n'], ['url', 'Datasheet URL', 't']],
  prop: [['brand', 'Brand', 't'], ['model', 'Model', 't'], ['diaIn', 'Diameter (in)', 'n'], ['pitchIn', 'Pitch (in)', 'n'], ['fm', 'Figure of merit', 'n', 0.74], ['massG', 'Mass each (g)', 'n'], ['usd', 'Price each (USD)', 'n'], ['url', 'URL', 't']],
  esc: [['brand', 'Brand', 't'], ['model', 'Model', 't'], ['contA', 'Continuous current (A)', 'n'], ['cellsMin', 'Min cells', 'n', 6], ['cellsMax', 'Max cells', 'n', 14], ['massG', 'Mass (g)', 'n'], ['usd', 'Price (USD)', 'n'], ['url', 'URL', 't']],
  battery: [['brand', 'Brand', 't'], ['model', 'Model', 't'], ['chem', 'Chemistry', 's', 'lipo', ['lipo', 'lihv', 'semisolid', 'liion']], ['S', 'Cells in series (S)', 'n', 12], ['capAh', 'Capacity (Ah)', 'n'], ['cRate', 'Continuous C', 'n', 15], ['irMohm', 'Pack IR (mΩ)', 'n', 15], ['massG', 'Mass (g)', 'n'], ['usd', 'Price (USD)', 'n'], ['url', 'URL', 't']],
  arm: [['shape', 'Shape', 's', 'square', ['square', 'round']], ['b', 'Square: outer (mm)', 'n'], ['t', 'Square: wall (mm)', 'n'], ['od', 'Round: OD (mm)', 'n'], ['id_', 'Round: ID (mm)', 'n'], ['mat', 'Material', 's', 'rw', ['rw', 'pul']], ['usdPerM', 'Price per metre (USD)', 'n'], ['url', 'URL', 't']],
  plate: [['model', 'Name', 't'], ['tMm', 'Thickness (mm)', 'n'], ['usdPerM2', 'Price per m² (USD)', 'n']],
  gear: [['brand', 'Brand', 't'], ['model', 'Model', 't'], ['maxMtowKg', 'Rated MTOW (kg)', 'n'], ['massG', 'Mass (g)', 'n'], ['usd', 'Price (USD)', 'n'], ['url', 'URL', 't']],
  fc: [['brand', 'Brand', 't'], ['model', 'Model', 't'], ['massG', 'Mass (g)', 'n'], ['usd', 'Price (USD)', 'n'], ['url', 'URL', 't']],
  gps: [['brand', 'Brand', 't'], ['model', 'Model', 't'], ['massG', 'Mass (g)', 'n'], ['usd', 'Price (USD)', 'n'], ['url', 'URL', 't']],
  link: [['brand', 'Brand', 't'], ['model', 'Model', 't'], ['massG', 'Mass (g)', 'n'], ['usd', 'Price (USD)', 'n'], ['url', 'URL', 't']],
  equip: [['brand', 'Brand', 't'], ['model', 'Model', 't'], ['kind', 'Type', 's', 'camera', ['camera', 'lidar', 'spray', 'hook', 'box', 'chute', 'light', 'tool', 'comp']], ['massG', 'Mass (g)', 'n'], ['powerW', 'Average power (W)', 'n', 0], ['dragM2', 'Drag area (m²)', 'n', 0], ['maxMtowKg', 'Parachute: rated MTOW (kg)', 'n'], ['maxLoadKg', 'Hook/winch: rated load (kg)', 'n'], ['tankL', 'Tank capacity (L)', 'n'], ['usd', 'Price (USD)', 'n'], ['url', 'URL', 't']],
  power: [['brand', 'Brand', 't'], ['model', 'Model', 't'], ['maxA', 'Max current (A)', 'n'], ['maxS', 'Max cells', 'n'], ['massG', 'Mass (g)', 'n'], ['usd', 'Price (USD)', 'n'], ['url', 'URL', 't']],
};

function normalizeCustom(c) {
  if (c.normalized) return { ...c, custom: true };          // already in library form (from a share link)
  const i = { ...c, custom: true, est: ['usd'] };
  if (i.cat === 'motor') { i.cells = [i.cellsMin, i.cellsMax]; i.propRange = [i.propMin, i.propMax]; i.kv = i.kv || null; }
  if (i.cat === 'esc') i.cells = [i.cellsMin, i.cellsMax];
  if (i.cat === 'arm') {
    const sec = tubeSection(i);
    i.brand = 'Carbon tube'; i.vendorSet = 'carbon';
    i.model = i.shape === 'square' ? `Square ${i.b}×${i.b}×${i.t} mm (custom)` : `Round Ø${i.od}/${i.id_} mm (custom)`;
    i.q = i.shape === 'square' ? `carbon fibre square tube ${i.b}x${i.b}mm` : `carbon fibre tube ${i.od}mm`;
    Object.assign(i, sec, { material: MATERIALS[i.mat].name, gPerM: sec.A * MATERIALS[i.mat].rho * 1000 });
  }
  if (i.cat === 'plate') { i.brand = 'Carbon sheet'; i.vendorSet = 'carbon'; i.q = `carbon fibre sheet ${i.tMm}mm`; }
  i.brand = i.brand || 'Custom';
  return i;
}

function openCustomForm(cat) {
  const fields = FORM[cat];
  const modal = showModal(`
    <div class="modal-head"><h2>Add custom ${esc(CATEGORIES[cat].short.toLowerCase())}</h2><span class="sub">Saved in this browser · included in suggestions & BOM</span><button class="btn ghost x" data-close>✕</button></div>
    <form class="form-grid" id="cf">${fields.map(([k, label, type, def, opts]) => {
      if (type === 'c') return `<label class="fld" style="flex-direction:row;align-items:center;gap:8px;grid-column:span 2"><input type="checkbox" name="${k}"> <span>${label}</span></label>`;
      if (type === 's') return `<label class="fld"><span>${label}</span><div class="inp"><select name="${k}">${opts.map((o) => `<option ${o === def ? 'selected' : ''}>${o}</option>`).join('')}</select></div></label>`;
      if (type === 'prop') return `<label class="fld"><span>${label}</span><div class="inp"><select name="${k}">${byCat(lib, 'prop').map((p) => `<option value="${p.id}">${esc(p.model)}</option>`).join('')}</select></div></label>`;
      return `<label class="fld"><span>${label}</span><div class="inp"><input name="${k}" ${type === 'n' ? 'type="number" step="any"' : ''} value="${def ?? ''}"></div></label>`;
    }).join('')}</form>
    <div class="modal-foot"><span class="note" id="cfErr"></span><button class="btn" data-close>Cancel</button><button class="btn primary" id="cfSave">Save part</button></div>`, true);
  $('#cfSave', modal).addEventListener('click', () => {
    const fd = new FormData($('#cf', modal));
    const o = { cat, id: `custom-${cat}-${Date.now().toString(36)}` };
    for (const [k, , type] of fields) {
      if (type === 'c') o[k] = fd.get(k) === 'on';
      else if (type === 'n') { const v = parseFloat(fd.get(k)); o[k] = Number.isFinite(v) ? v : null; }
      else o[k] = fd.get(k) || '';
    }
    const need = { motor: ['model', 'maxThrustKg', 'refV', 'massG', 'propMin', 'propMax'], prop: ['model', 'diaIn', 'pitchIn', 'massG'], esc: ['model', 'contA'], battery: ['model', 'capAh', 'massG'], arm: ['usdPerM'], plate: ['tMm'], gear: ['model', 'maxMtowKg', 'massG'], power: ['model', 'maxA', 'maxS'], equip: ['model', 'massG'] }[cat] || ['model'];
    const miss = need.filter((k) => o[k] == null || o[k] === '');
    if (cat === 'arm' && !((o.shape === 'square' && o.b && o.t) || (o.shape === 'round' && o.od && o.id_))) miss.push('section dimensions');
    if (miss.length) { $('#cfErr', modal).textContent = `Required: ${miss.join(', ')}`; return; }
    custom.push(o);
    localStorage.setItem(LS_CUSTOM, JSON.stringify(custom));
    lib = buildLib();
    closeModal();
    toast(`Custom part saved. It now appears in the ${CATEGORIES[cat].short} library.`);
    openPicker(cat, true);
  });
}

/* =============================================================== SUGGEST */
function openSuggest(init = {}) {
  const cfg = CONFIGS[design.frame.config];
  const tpl = tplById(design.templateId);
  const opts = { propDiaIn: init.allFrames ? null : design.frame.propDiaIn, sort: 'balanced' };
  let allFrames = !!init.allFrames, view = init.view || 'list', res = null, picked = null, xAxis = 'cost', runId = 0;
  const cur = result?.ok ? result : null;                   // Δ against the design you have now
  const modal = showModal(`
    <div class="modal-head"><h2 id="sgTitle"></h2><span class="sub">Matches motors, props, ESCs, batteries, arm tubes and avionics to your mission and equipment</span><button class="btn ghost x" data-close>✕</button></div>
    <div class="modal-tools">
      <span class="muted" style="color:var(--text-2)">payload <b style="color:var(--text)">${design.mission.payloadKg} kg</b> · target <b style="color:var(--text)">${design.mission.enduranceMin} min</b> · T/W ≥ <b style="color:var(--text)">${design.mission.twReq}</b>${design.equip?.length ? ` · <b style="color:var(--text)">${design.equip.length}</b> equipment items` : ''}</span>
      <span style="flex:1"></span>
      <label class="fld" style="flex-direction:row;align-items:center;gap:6px"><span>Airframe</span><div class="inp"><select id="sgFrame"><option value="cur">${esc(cfg.name)}</option><option value="all" ${allFrames ? 'selected' : ''}>All airframes (variations)</option></select></div></label>
      <label class="fld" style="flex-direction:row;align-items:center;gap:6px"><span>Rotor</span><div class="inp"><select id="sgDia"><option value="">Any size</option>${PROP_SIZES_IN.map((d) => `<option value="${d}" ${d === opts.propDiaIn ? 'selected' : ''}>${d}" · ${(d * 0.0254).toFixed(2)} m</option>`).join('')}</select></div></label>
      <label class="fld" style="flex-direction:row;align-items:center;gap:6px"><span>Optimise for</span><div class="inp"><select id="sgSort"><option value="balanced">Balanced</option><option value="cost">Lowest cost</option><option value="endurance">Longest endurance</option><option value="mass">Lightest</option></select></div></label>
      <div class="seg" id="sgView"><button data-view="list">List</button><button data-view="trade">Trade-offs</button></div>
    </div>
    <div id="sgBanner"></div>
    <div class="modal-body single"><div class="modal-list" id="sgList"></div></div>
    <div class="modal-foot"><span class="note" id="sgNote"></span><button class="btn" data-act="compare">Compare…</button><button class="btn" data-close>Close</button></div>`);

  const delta = (v, base, better, fmt) => {
    if (base == null || v == null || fmt(Math.abs(v - base)) === fmt(0)) return '';
    const dv = v - base, good = better === 'hi' ? dv > 0 : dv < 0;
    return `<div class="dl ${good ? 'up' : 'dn'}">${dv > 0 ? '+' : '−'}${fmt(Math.abs(dv))}</div>`;
  };
  const label = (b) => `${CONFIGS[b.design.frame.config].name.replace(/ \(.*\)/, '')} · ${b.r.P.motor.model} · ${b.r.P.prop.diaIn}" · ${b.design.pack.series * b.design.pack.parallel}× ${b.r.P.battery.model}`;
  const apply = (b) => {
    const keep = { name: design.name, region: design.region, plan: design.plan };
    design = { ...cloneDesign(b.design), ...keep };
    closeModal(); update();
    toast(`Applied: ${esc(label(b))}`);
  };
  const pin = (b) => {
    const r = pinDesign({ ...cloneDesign(b.design), name: label(b), region: design.region }, label(b), 'Suggestion');
    renderPinBadge();
    toast(r.ok ? `Pinned for comparison (${r.count}/${MAX_PINS}) – open <b>Compare</b> to see it next to your design` : r.msg, 4000);
  };

  const renderList = () => {
    const showCfg = allFrames;
    $('#sgList', modal).innerHTML = res.builds.length ? `<table class="pick"><thead><tr><th>#</th>${showCfg ? '<th>Airframe</th>' : ''}<th>Propulsion</th><th>Battery</th><th>Arm tube</th><th class="n">AUW</th><th class="n">T/W</th><th class="n">Hover</th><th class="n" title="Thrust/weight after one rotor failure">Motor-out</th><th class="n">Endurance</th><th class="n">Cost</th><th></th></tr></thead><tbody>
      ${res.builds.map((b, k) => {
        const r = b.r, P = r.P, warns = r.issues.filter((i) => i.level === 'warn');
        return `<tr data-k="${k}"><td>${stIcon(r.status === 'error' ? 'error' : warns.length ? 'warn' : 'ok')}</td>
          ${showCfg ? `<td><div class="cfg-cell">${configIcon(b.design.frame.config)}<span>${esc(CONFIGS[b.design.frame.config].name)}</span></div></td>` : ''}
          <td><div class="nm">${esc(P.motor.brand)} ${esc(P.motor.model)}</div><div class="br">${P.prop.diaIn}×${P.prop.pitchIn}" ${P.motor.integrated ? '(integrated)' : '· ' + esc(P.prop.model) + ' · ' + esc(P.esc.model)}</div></td>
          <td><div class="nm">${b.design.pack.series * b.design.pack.parallel}× ${esc(P.battery.model)}</div><div class="br">${r.elec.cellsS}S · ${f0.format(r.elec.capAh)} Ah · ${f2.format(r.elec.energyWh / 1000)} kWh</div></td>
          <td><div>${esc(P.arm.model)}</div><div class="br">${esc(P.gear?.model || '')}</div></td>
          <td class="n">${f1.format(r.perf.auw)} kg${delta(r.perf.auw, cur?.perf.auw, 'lo', (v) => `${f1.format(v)} kg`)}</td><td class="n">${f2.format(r.perf.tw)}</td><td class="n">${f0.format(r.perf.hover.tau * 100)} %</td>
          <td class="n">${r.motorOut ? f2.format(r.motorOut.tw) : '<span class="muted">none</span>'}</td>
          <td class="n ${b.meets ? 'pos' : 'neg'}">${f1.format(r.perf.endurance.minutes)} min${delta(r.perf.endurance.minutes, cur?.perf.endurance.minutes, 'hi', (v) => `${f1.format(v)} min`)}</td>
          <td class="n">${money(r.cost)}${delta(r.cost, cur?.cost, 'lo', money)}</td>
          <td class="acts"><button class="btn small" data-pin="${k}" title="Pin for side-by-side comparison">Compare</button><button class="btn small primary" data-apply="${k}">Apply</button></td></tr>
          ${warns.length ? `<tr><td></td><td colspan="${showCfg ? 11 : 10}" class="br" style="padding-top:0;color:var(--text-3)">${warns.map((w) => esc(w.msg)).join(' · ')}</td></tr>` : ''}`;
      }).join('')}</tbody></table>${cur ? '<p class="hint" style="margin:8px 12px">Small figures under AUW, endurance and cost: difference to your current design.</p>' : ''}` : '';
  };

  const renderTrade = () => {
    const pool = res.pool || [];
    if (!pool.length) { $('#sgList', modal).innerHTML = '<div class="empty">No feasible builds to compare – relax the requirements or try all airframes.</div>'; return; }
    const xv = xAxis === 'cost' ? (b) => b.r.cost : (b) => b.r.perf.auw;
    const yv = (b) => b.r.perf.endurance.minutes;
    const front = new Set(paretoFront(pool, xv, yv));
    const frontList = [...front].map((i) => pool[i]).sort((a, b) => xv(a) - xv(b));
    if (!picked || !pool.includes(picked)) picked = frontList.find((b) => b.meets) || frontList[0];
    const xs = pool.map(xv), wide = Math.max(...xs) / Math.max(1e-9, Math.min(...xs)) > 6;
    $('#sgList', modal).innerHTML = `
      <div class="trade">
        <div class="trade-head"><div class="seg small" id="sgX"><button data-x="cost" class="${xAxis === 'cost' ? 'on' : ''}">Cost</button><button data-x="auw" class="${xAxis === 'auw' ? 'on' : ''}">Take-off weight</button></div>
          <span class="muted">${pool.length} feasible builds${allFrames ? ' across all airframes' : ''} · ${front.size} on the Pareto front (nothing else is both ${xAxis === 'cost' ? 'cheaper' : 'lighter'} and longer-flying) · click a point</span></div>
        <div class="chart-card"><div id="sgScatter"></div></div>
        <div class="trade-pick" id="sgPick"></div>
        <h4 style="margin:14px 0 6px">Pareto front <small>${xAxis === 'cost' ? 'cheapest' : 'lightest'} first</small></h4>
        <table class="pick front"><thead><tr>${allFrames ? '<th>Airframe</th>' : ''}<th>Propulsion</th><th>Battery</th><th class="n">AUW</th><th class="n">Motor-out</th><th class="n">Endurance</th><th class="n">Cost</th></tr></thead><tbody>
          ${frontList.map((b) => `<tr data-front="${pool.indexOf(b)}" class="${b === picked ? 'sel' : ''}">${allFrames ? `<td>${esc(CONFIGS[b.design.frame.config].name)}</td>` : ''}<td>${esc(b.r.P.motor.model)} · ${b.r.P.prop.diaIn}"</td><td>${b.design.pack.series * b.design.pack.parallel}× ${esc(b.r.P.battery.model)}</td><td class="n">${f1.format(b.r.perf.auw)} kg</td><td class="n">${b.r.motorOut ? f2.format(b.r.motorOut.tw) : '—'}</td><td class="n ${b.meets ? 'pos' : 'neg'}">${f1.format(b.r.perf.endurance.minutes)} min</td><td class="n">${money(b.r.cost)}</td></tr>`).join('')}
        </tbody></table>
      </div>`;
    scatterChart($('#sgScatter', modal), pool.map((b, i) => ({ x: xv(b), y: yv(b), front: front.has(i), hollow: !b.meets, data: b })), {
      xLabel: xAxis === 'cost' ? `cost (${REGIONS[design.region].currency})${wide ? ', log scale' : ''}` : `take-off weight (kg)${wide ? ', log scale' : ''}`, yLabel: 'hover min', xLog: wide,
      xFmt: (v) => (xAxis === 'cost' ? money(v).replace(/\.\d+/, '') : f0.format(v)), yFmt: (v) => f0.format(v), height: 300,
      refs: [{ axis: 'y', value: design.mission.enduranceMin, label: `target ${design.mission.enduranceMin} min` }],
      selected: picked, frontLabel: 'Pareto front', otherLabel: 'Dominated build', hollowLabel: 'Below endurance target',
      tip: (p) => { const b = p.data; return `<div class="tip-h">${esc(label(b))}</div><div>${money(b.r.cost)} · ${f1.format(b.r.perf.auw)} kg · <b>${f1.format(b.r.perf.endurance.minutes)} min</b> · T/W ${f2.format(b.r.perf.tw)}</div>${p.front ? '<div class="tip-sub">on the Pareto front</div>' : ''}`; },
      onPick: (p) => { picked = p.data; renderTrade(); },
      aria: 'Builds by cost and hover endurance with the Pareto front',
    });
    const b = picked;
    $('#sgPick', modal).innerHTML = b ? `<div class="pick-card">${stIcon(b.r.status === 'error' ? 'error' : b.r.issues.some((i) => i.level === 'warn') ? 'warn' : 'ok')}
      <div class="pc-main"><div class="nm">${esc(label(b))}</div><div class="br">${esc(b.r.P.arm.model)} · ${b.r.elec.cellsS}S ${f2.format(b.r.elec.energyWh / 1000)} kWh · T/W ${f2.format(b.r.perf.tw)} · hover ${f0.format(b.r.perf.hover.tau * 100)} % · motor-out ${b.r.motorOut ? 'T/W ' + f2.format(b.r.motorOut.tw) : 'none'}</div></div>
      <div class="pc-kpi"><b>${f1.format(b.r.perf.auw)}</b> kg${delta(b.r.perf.auw, cur?.perf.auw, 'lo', (v) => `${f1.format(v)} kg`)}</div>
      <div class="pc-kpi"><b>${f1.format(b.r.perf.endurance.minutes)}</b> min${delta(b.r.perf.endurance.minutes, cur?.perf.endurance.minutes, 'hi', (v) => `${f1.format(v)} min`)}</div>
      <div class="pc-kpi"><b>${money(b.r.cost)}</b>${delta(b.r.cost, cur?.cost, 'lo', money)}</div>
      <button class="btn small" data-pinb="1">Compare</button><button class="btn small primary" data-applyb="1">Apply</button></div>` : '';
  };

  const render = () => {
    $$('#sgView button', modal).forEach((b) => b.classList.toggle('on', b.dataset.view === view));
    $('#sgTitle', modal).textContent = allFrames ? (tpl ? `Variations of “${tpl.name}”` : 'Variations across airframes') : 'Suggest complete build';
    if (!res) return;
    if (view === 'trade') renderTrade(); else renderList();
  };

  const run = async () => {
    const my = ++runId;
    res = null; picked = null;
    $('#sgBanner', modal).innerHTML = '';
    $('#sgList', modal).innerHTML = `<div class="empty"><span class="spinner"></span><div style="margin-top:8px" id="sgProg">Evaluating combinations with the full physics model…</div>${allFrames ? '<div class="prog"><span id="sgBar"></span></div>' : ''}</div>`;
    render();
    await new Promise((r) => setTimeout(r, 30));
    const t0 = performance.now();
    let out;
    if (allFrames) {
      out = await suggestVariations(design, lib, opts, (i, n, name) => {
        if (my !== runId) return;
        const p = $('#sgProg', modal), bar = $('#sgBar', modal);
        if (p) p.textContent = name ? `Airframe ${i + 1} of ${n}: ${name}…` : 'Ranking…';
        if (bar) bar.style.width = `${(100 * i) / n}%`;
      });
    } else out = suggestBuilds(design, lib, opts);
    if (my !== runId || !modal.isConnected || $('#modalBack').hidden) return;
    res = out;
    $('#sgNote', modal).textContent = `${res.tried} combinations evaluated, ${res.feasible} feasible${allFrames ? ` (${res.perConfig.filter((c) => c.feasible).map((c) => `${c.name.replace(/ \(.*\)/, '')} ${c.feasible}`).join(', ')})` : ''} · ${f1.format((performance.now() - t0) / 1000)} s`;
    $('#sgBanner', modal).innerHTML = res.infeasible
      ? `<div class="banner">${stIcon('warn')}<div><b>No build reaches T/W ${design.mission.twReq} ${allFrames ? 'on any airframe' : `with ${opts.propDiaIn ? opts.propDiaIn + '" rotors on a ' + esc(cfg.name) : 'any rotor on a ' + esc(cfg.name)}`} at ${design.mission.payloadKg} kg payload.</b> ${allFrames ? 'Lower the payload or the T/W requirement.' : 'Closest builds shown, best T/W first. Try <b>All airframes</b>, a larger rotor, a lower payload or a lower T/W requirement.'}</div></div>`
      : (res.builds.length ? '' : `<div class="banner">${stIcon('warn')}<div>No compatible propulsion systems found for this rotor size. Choose “Any size”.</div></div>`);
    render();
  };

  modal.addEventListener('click', (e) => {
    const b = e.target.closest('button, tr[data-front]'); if (!b || !res) return;
    if (b.dataset.apply) apply(res.builds[+b.dataset.apply]);
    if (b.dataset.pin) pin(res.builds[+b.dataset.pin]);
    if (b.dataset.applyb && picked) apply(picked);
    if (b.dataset.pinb && picked) pin(picked);
    if (b.dataset.x) { xAxis = b.dataset.x; renderTrade(); }
    if (b.dataset.front) { picked = res.pool[+b.dataset.front]; renderTrade(); }
  });
  $('#sgView', modal).addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { view = b.dataset.view; render(); } });
  $('#sgFrame', modal).addEventListener('change', (e) => { allFrames = e.target.value === 'all'; if (allFrames) { opts.propDiaIn = null; $('#sgDia', modal).value = ''; } run(); });
  $('#sgDia', modal).addEventListener('change', (e) => { opts.propDiaIn = e.target.value ? +e.target.value : null; run(); });
  $('#sgSort', modal).addEventListener('change', (e) => { opts.sort = e.target.value; run(); });
  run();
}

function compareCtx() {
  return {
    design: () => design, setDesign: (d) => { design = d; update(); }, lib: () => lib, migrate, money, showModal, closeModal, toast, stIcon,
    onPinsChanged: renderPinBadge,
  };
}
function openCompareDlg() { openCompare(compareCtx()); }
function renderPinBadge() { const n = loadPins().length; $('#cmpBadge').textContent = n ? n + 1 : ''; $('#cmpBadge').className = n ? 'badge ok' : 'badge'; }
function pinCurrent() {
  const r = pinDesign(design, design.name, 'Pinned ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
  renderPinBadge();
  toast(r.ok ? `Design pinned (${r.count}/${MAX_PINS}). Change it now – <b>Compare</b> shows both side by side.` : r.msg, 4000);
}

/* ======================================================= ENVELOPE */
// Hover endurance and T/W over altitude × air temperature (air density only).
const ENV_ALT = [0, 500, 1000, 1500, 2000, 3000], ENV_T = [-10, 0, 10, 20, 30, 40];
let envCache = { key: null, grid: null };
function envelope() {
  const key = variationKey(design) + design.region;
  if (envCache.key === key) return envCache.grid;
  const grid = ENV_ALT.map((alt) => ENV_T.map((t) => {
    const d = cloneDesign(design); d.mission.altM = alt; d.mission.tempC = t;
    const r = evaluate(d, lib, { steps: 10, curves: false });
    return r.ok ? { min: r.perf.hover ? r.perf.endurance.minutes : 0, tw: r.perf.tw, hover: !!r.perf.hover, rho: r.perf.rho } : null;
  }));
  envCache = { key, grid };
  return grid;
}
function renderEnvelope(host) {
  if (!host || !result?.ok) return;
  const grid = envelope(), d = design;
  const all = grid.flat().filter(Boolean).map((c) => c.min);
  const lo = Math.min(...all), hi = Math.max(...all);
  const nearest = (arr, v) => arr.reduce((b, x) => (Math.abs(x - v) < Math.abs(b - v) ? x : b));
  const ca = nearest(ENV_ALT, d.mission.altM), ct = nearest(ENV_T, d.mission.tempC);
  host.innerHTML = `<table class="env" aria-label="Hover endurance by altitude and temperature">
    <thead><tr><th>Alt. \\ temp.</th>${ENV_T.map((t) => `<th>${t} °C</th>`).join('')}</tr></thead>
    <tbody>${grid.map((row, i) => `<tr><th>${ENV_ALT[i]} m</th>${row.map((c, j) => {
      if (!c) return '<td>—</td>';
      const fail = !c.hover || c.tw < d.mission.twReq;
      const k = hi > lo ? (c.min - lo) / (hi - lo) : 1;
      const mine = ENV_ALT[i] === ca && ENV_T[j] === ct;
      return `<td class="${mine ? 'mine' : ''}${fail ? ' fail' : ''}" style="--k:${(12 + 58 * k).toFixed(0)}%" title="${ENV_ALT[i]} m, ${ENV_T[j]} °C · ρ ${f2.format(c.rho)} kg/m³ · T/W ${f2.format(c.tw)}${fail ? ` – below the required ${d.mission.twReq}` : ''}">${c.hover ? f1.format(c.min) : '×'}${fail ? ' <span class="st warn">!</span>' : ''}</td>`;
    }).join('')}</tr>`).join('')}</tbody></table>
    <div class="env-leg"><span><i class="sw lo"></i>shorter</span><span><i class="sw hi"></i>longer hover endurance (min)</span><span><span class="st warn">!</span> T/W below ${d.mission.twReq}</span><span><i class="sw mine"></i>design conditions</span></div>`;
}

/* ================================================================= MODAL */
function showModal(html, narrow = false) {
  const m = $('#modal');
  m.className = 'modal' + (narrow ? ' narrow' : '');
  m.onclick = m.onchange = null;            // dialogs may delegate events on the shared modal element
  m.innerHTML = html;
  $('#modalBack').hidden = false;
  $$('[data-close]', m).forEach((b) => b.addEventListener('click', closeModal));
  return m;
}
function closeModal() { $('#modalBack').hidden = true; $('#modal').innerHTML = ''; }
$('#modalBack').addEventListener('mousedown', (e) => { if (e.target.id === 'modalBack') closeModal(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#modalBack').hidden) closeModal(); });

let toastT = 0;
function toast(html, ms = 2800) {
  const t = $('#toast'); t.innerHTML = html; t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), ms);
}

/* ================================================================ EXPORT */
function exportCsv() {
  if (!result?.ok) return;
  const cur = REGIONS[design.region].currency;
  const rows = [['Group', 'Item', 'Qty', 'Unit', `Unit price (${cur})`, `Total (${cur})`, 'Mass (g)', 'Estimated', 'Note', 'Manufacturer URL', 'Vendor', 'Vendor URL']];
  for (const l of result.bom) {
    rows.push([l.group, l.name, l.qty, l.unit, l.unitPrice?.toFixed(2) ?? '', l.total?.toFixed(2) ?? '', l.massG != null ? l.massG.toFixed(0) : '', l.est ? 'yes' : '', l.note, l.url || '', l.links[0]?.name || '', l.links[0]?.url || '']);
  }
  rows.push(['', 'TOTAL', '', '', '', result.cost.toFixed(2), (result.perf.empty * 1000).toFixed(0), '', '', '', '', '']);
  const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n');
  download(new Blob(['﻿' + csv], { type: 'text/csv' }), `${slug()}-BOM-${design.region}.csv`);
}
const slug = () => (design.name || 'liftcad').replace(/[^\w-]+/g, '_');

function fileAction(act) {
  $('#fileMenu').classList.remove('open');
  if (act === 'new') { closeModal(); detachProject(); const r = design.region; design = cloneDesign(DEFAULT_DESIGN); design.region = r; update(); toast('New blank design'); }
  if (act === 'templates') openTemplates();
  if (act === 'calib') openCalibration({
    design, result, showModal, closeModal,
    apply: (c) => { design.calib = c; closeModal(); update({ rebuild3d: false }); toast(c ? `Calibration applied: C<sub>T</sub> ${c.ct.toFixed(4)}${c.R ? `, R ${Math.round(c.R * 1000)} mΩ` : ''} – all results now use the stand data` : 'Calibration removed – datasheet model restored', 4000); },
  });
  if (act === 'save') download(new Blob([JSON.stringify({ app: 'LiftCAD', version: 1, design, customParts: custom }, null, 2)], { type: 'application/json' }), `${slug()}.liftcad.json`);
  if (act === 'open') $('#fileInput').click();
  if (act === 'csv') exportCsv();
  if (act === 'stl') viewer.exportSTL(`${slug()}.stl`);
  if (act === 'png') viewer.exportPNG(`${slug()}.png`);
  if (act === 'report') printReport();
  if (act === 'suggest') openSuggest();
  if (act === 'compare') openCompareDlg();
  if (act === 'pin') pinCurrent();
  if (act === 'share') openShare();
  if (act === 'copylink') { const url = shareLink(design, lib); navigator.clipboard?.writeText(url).then(() => toast('Share link copied to clipboard'), () => prompt('Copy this link:', url)); }
  if (act === 'projects') openProjects();
  if (act === 'saverev') openSaveRevision();
  if (act === 'packs') openPacks();
}

// Cover sheet of the documentation pack (print only).
function printCover() {
  const r = result; if (!r?.ok) return;
  let plan = null; if (design.plan) { try { plan = planMission(design, r); } catch { plan = null; } }
  const s = r.perf.hover ? soraAssess(design, r, plan) : null;
  const eu = s ? euPathway(design, r, s) : null;
  const t = design.templateId ? tplById(design.templateId) : null;
  const e = r.issues.filter((i) => i.level === 'error').length, w = r.issues.filter((i) => i.level === 'warn').length;
  $('#printCover').innerHTML = `<h1>${esc(design.name || 'LiftCAD design')}</h1>
    <p class="pc-sub">Design documentation pack · ${new Date().toISOString().slice(0, 10)} · LiftCAD${t ? ` · based on template “${esc(t.name)}”` : ''}</p>
    <table class="data kv">
      <tr><td>Airframe</td><td>${esc(r.cfg.name)} · ${esc(r.P.motor.model)} · ${r.P.prop.diaIn}" · ${r.elec.cellsS}S</td></tr>
      <tr><td>Take-off mass · payload</td><td>${f1.format(r.perf.auw)} kg · ${f1.format(design.mission.payloadKg)} kg</td></tr>
      <tr><td>T/W · hover endurance</td><td>${f2.format(r.perf.tw)} · ${endTxt(r.perf.endurance)}${r.power?.type !== 'battery' ? ` (${esc(POWER_TYPES[r.power.type].label)})` : ''}</td></tr>
      <tr><td>Bill of materials</td><td>${money(r.cost)} (${esc(REGIONS[design.region].name)})</td></tr>
      <tr><td>Design checks</td><td>${e} errors · ${w} warnings</td></tr>
      ${eu ? `<tr><td>EU category (indicative)</td><td>${esc(eu.category)}${s.sail ? `${eu.openOk ? ' · if specific:' : ' ·'} final GRC ${s.fgrc} · ARC-${s.arcRes} · SAIL ${s.sail}` : ''}</td></tr>` : ''}
      ${design.plan ? `<tr><td>Mission</td><td>${esc(MISSION_TYPES[design.plan.type]?.label || design.plan.type)}</td></tr>` : ''}
    </table>
    <p class="pc-sub">Contents: performance · structure &amp; balance · mass &amp; BOM · design checks · compliance (SORA 2.5 pre-assessment, checklists, maintenance plan, cost of ownership)${design.plan ? ' · mission plan' : ''}. Pre-design estimates – validate by test.</p>`;
}

function printReport() {
  // Render every tab so the print stylesheet can show them all.
  const prev = activeTab;
  ['perf', 'struct', 'bom', 'checks', 'comp', ...(design.plan ? ['mission'] : [])].forEach((t) => { activeTab = t; renderTab(); });
  printCover();
  activeTab = prev;
  setTimeout(() => window.print(), 50);
}

$('#fileInput').addEventListener('change', async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    if (Array.isArray(data.customParts)) {
      const known = new Set(custom.map((c) => c.id));
      custom.push(...data.customParts.filter((c) => !known.has(c.id)));
      localStorage.setItem(LS_CUSTOM, JSON.stringify(custom));
      lib = buildLib();
    }
    const d = migrate(data.design || data);
    if (!d) throw new Error('not a LiftCAD project');
    detachProject(); design = d; update(); toast(`Opened ${esc(f.name)}`);
  } catch (err) { toast(`Could not open file: ${esc(err.message)}`, 4000); }
  e.target.value = '';
});

/* ================================================================ WIRING */
$('#btnFile').addEventListener('click', (e) => { e.stopPropagation(); $('#fileMenu').classList.toggle('open'); });
document.addEventListener('click', (e) => {
  if (!e.target.closest('.menu')) $('#fileMenu').classList.remove('open');
  const a = e.target.closest('[data-act]');
  if (a) { e.preventDefault(); fileAction(a.dataset.act); }
});
$('#btnSuggest').addEventListener('click', openSuggest);
$('#btnAddEquip').addEventListener('click', () => openPicker('equip'));
$('#equipList').addEventListener('click', (e) => {
  const x = e.target.closest('[data-eqx]');
  if (x) { design.equip = design.equip.filter((id) => id !== x.dataset.eqx); update(); return; }
  if (e.target.closest('[data-eq]')) openPicker('equip');
});
$('#btnLibrary').addEventListener('click', () => openPicker('motor', true));
$('#btnTemplates').addEventListener('click', () => openTemplates());
$('#btnCompare').addEventListener('click', openCompareDlg);
renderPinBadge();
$('#statusbar').addEventListener('click', (e) => { const a = e.target.closest('[data-goto]'); if (a) { e.preventDefault(); $(`#tabs button[data-tab="${a.dataset.goto}"]`)?.click(); } });
$('#regionSeg').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  design.region = b.dataset.region; update({ rebuild3d: false });
  toast(`Sourcing region: ${REGIONS[design.region].name} – prices in ${REGIONS[design.region].currency}, vendor links updated`);
});
$('#tabs').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  activeTab = b.dataset.tab;
  $$('#tabs button').forEach((x) => x.classList.toggle('on', x === b));
  $$('.tab-body').forEach((x) => { x.hidden = x.id !== 'tab-' + activeTab; });
  renderTab();
  const want = { mission: 'map', dyn: 'sim' }[activeTab];
  if (want && stage !== want) setStage(want, true);
  else if (!want && stageAuto) setStage('3d');
});
// Centre stage: 3D model, mission map or dynamics replay. The Mission and
// Dynamics tabs bring up their stage automatically (and leaving the tab returns
// to 3D, unless the stage was chosen by hand).
let stageAuto = false, stage = '3d';
function setStage(st, auto = false) {
  stageAuto = auto && st !== '3d';
  stage = st;
  $$('#stageSeg button').forEach((x) => x.classList.toggle('on', x.dataset.stage === st));
  simUI.show(st === 'sim');
  if (st === 'sim') simUI.render(result, design);
  missionUI.show(st === 'map').then(() => { if (st === 'map') missionUI.render(result, design); });
}
$('#stageSeg').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setStage(b.dataset.stage); });
$('#tab-checks').addEventListener('click', (e) => {
  const it = e.target.closest('.issue'); if (!it) return;
  const slot = it.dataset.slot === 'frame' ? 'arm' : it.dataset.slot;
  if (CATEGORIES[slot]) openPicker(slot);
});
$('#viewSeg').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  $$('#viewSeg button').forEach((x) => x.classList.toggle('on', x === b));
  viewer.view(b.dataset.view);
});
$('#toggleSeg').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  b.classList.toggle('on');
  viewer.set(b.dataset.tog, b.classList.contains('on'));
});
let rz = 0;
window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(renderTab, 150); });

// Deep links: #tab=bom | #dialog=suggest | #dialog=picker:battery | #view=top
function applyHash() {
  const h = new URLSearchParams(location.hash.slice(1));
  if (h.get('d')) {
    try {
      const { design: sd, parts } = decodeShare(h.get('d'));
      const missing = parts.filter((p) => p?.id && p.cat && !byId(lib, p.id));
      if (missing.length) {
        custom.push(...missing.map((p) => ({ ...p, normalized: true })));
        localStorage.setItem(LS_CUSTOM, JSON.stringify(custom));
        lib = buildLib();
        toast(`The link carried ${missing.length} part${missing.length > 1 ? 's' : ''} not in your library – added to your custom parts: ${missing.map((p) => esc(p.model)).join(', ')}`, 6000);
      }
      const d = migrate(sd); if (d) { detachProject(); design = d; update(); }
    } catch { toast('Invalid share link'); }
  }
  if (h.get('tab')) $(`#tabs button[data-tab="${h.get('tab')}"]`)?.click();
  if (h.get('view')) $(`#viewSeg button[data-view="${h.get('view')}"]`)?.click();
  const dlg = h.get('dialog') || '';
  if (h.get('template') && tplById(h.get('template'))) loadTemplate(tplById(h.get('template')));
  if (dlg === 'suggest') openSuggest({ view: h.get('view2') || 'list' });
  if (dlg === 'variations') openSuggest({ allFrames: true, view: h.get('view2') || 'list' });
  if (dlg === 'compare') openCompareDlg();
  if (dlg === 'templates') openTemplates();
  if (dlg === 'missions') openTemplates('mission');
  const ms = MISSIONS.find((x) => x.id === h.get('mission'));
  if (ms) loadMission(ms, h.get('drone') !== 'current');
  if (dlg.startsWith('picker:')) openPicker(dlg.split(':')[1], true);
}

initPlatform({
  get design() { return design; }, get result() { return result; }, get lib() { return lib; }, get custom() { return custom; },
  setDesign(d) { const m = migrate(cloneDesign(d)); if (m) { design = m; update(); } },
  rebuildLib() { lib = buildLib(); design = migrate(design) || design; update(); },
  normalizeCustom, showModal, closeModal, toast, update,
  summary() {
    let cat = '';
    if (result?.ok && result.perf.hover) { try { cat = euPathway(design, result, soraAssess(design, result, null)).category; } catch { cat = ''; } }
    return summaryOf(design, result, { money, endText: (e) => endTxt(e), category: cat });
  },
});
initFx(() => update({ rebuild3d: false }));
initLeft();
initPower();
update();
setTimeout(() => { if (firstRun && !location.hash) openTemplates(); else applyHash(); }, 100);
window.addEventListener('hashchange', applyHash);
