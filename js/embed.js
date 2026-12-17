// Embeddable design card (embed.html#d=<share code>&theme=light|dark|auto).
// Re-evaluates the shared design with the built-in library (plus the parts the
// link carries) and shows the key figures with a top view of the rotor layout.
import { LIBRARY } from './data/library.js';
import { REGIONS, setFx } from './data/vendors.js';
import { evaluate, DEFAULT_DESIGN, cloneDesign, motorModel } from './design.js';
import { DEFAULT_POWER, DEFAULT_OPS, POWER_TYPES } from './power.js';
import { rotorPositions } from './engineering.js';
import { composeLibrary, decodeShare } from './platform.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const h = new URLSearchParams(location.hash.slice(1));
const theme = h.get('theme') || 'auto';
document.documentElement.dataset.theme = theme === 'auto' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : theme;
try { const c = JSON.parse(localStorage.getItem('liftcad.fx.v1')); if (c?.fx) setFx(c.fx); } catch { /* static rate */ }

function topView(r) {
  const pos = rotorPositions(r).filter((p) => p.lvl === 1);
  const rr = r.geom.D / 2, ext = Math.max(...pos.map((p) => Math.hypot(p.x, p.z))) + rr;
  const s = 70 / ext, c = 75;
  return `<svg viewBox="0 0 150 150" role="img" aria-label="Top view: ${pos.length} rotor positions, span ${r.geom.span.toFixed(2)} m">
    ${pos.map((p) => `<line x1="${c}" y1="${c}" x2="${(c + p.x * s).toFixed(1)}" y2="${(c + p.z * s).toFixed(1)}" stroke="var(--mut)" stroke-width="3" stroke-linecap="round"/>`).join('')}
    ${pos.map((p) => `<circle cx="${(c + p.x * s).toFixed(1)}" cy="${(c + p.z * s).toFixed(1)}" r="${(rr * s).toFixed(1)}" fill="var(--rotor)" stroke="var(--acc)" stroke-width="1.5"/>${r.geom.coax ? `<circle cx="${(c + p.x * s).toFixed(1)}" cy="${(c + p.z * s).toFixed(1)}" r="${(rr * s * 0.82).toFixed(1)}" fill="none" stroke="var(--acc)" stroke-width="1" stroke-dasharray="3 2"/>` : ''}`).join('')}
    <circle cx="${c}" cy="${c}" r="${Math.max(4, r.geom.hubR * s).toFixed(1)}" fill="var(--soft)" stroke="var(--mut)" stroke-width="1.5"/></svg>`;
}

function render() {
  const root = document.getElementById('root');
  const code = h.get('d');
  if (!code) { root.innerHTML = '<div class="card"><div class="err">No design in the link.</div></div>'; return; }
  let r, d;
  try {
    const { design: sd, parts, prices } = decodeShare(code);
    const base = cloneDesign(DEFAULT_DESIGN);
    d = { ...base, ...sd, mission: { ...base.mission, ...sd.mission }, frame: { ...base.frame, ...sd.frame }, parts: { ...base.parts, ...sd.parts }, pack: { ...base.pack, ...sd.pack }, advanced: { ...base.advanced, ...sd.advanced }, layout: { ...base.layout, ...(sd.layout || {}) } };
    d.power = { ...DEFAULT_POWER, ...(sd.power || {}) }; d.ops = { ...DEFAULT_OPS, ...(sd.ops || {}) };
    d.equip = Array.isArray(sd.equip) ? sd.equip : [];
    const lib = composeLibrary(LIBRARY, [], parts.map((p) => ({ ...p, custom: true })), prices);
    for (const m of lib) if (m.cat === 'motor') { try { motorModel(m, lib); } catch { /* incomplete */ } }
    d.equip = d.equip.filter((id) => lib.some((p) => p.id === id));
    r = evaluate(d, lib);
  } catch (e) { root.innerHTML = `<div class="card"><div class="err">Could not read this design (${esc(e.message)}).</div></div>`; return; }
  if (!r?.ok) { root.innerHTML = '<div class="card"><div class="err">The shared design is incomplete.</div></div>'; return; }
  const cur = REGIONS[d.region]?.currency || 'EUR';
  const money = new Intl.NumberFormat('en', { style: 'currency', currency: cur, maximumFractionDigits: 0 }).format(r.cost);
  const e = r.issues.filter((i) => i.level === 'error').length, w = r.issues.filter((i) => i.level === 'warn').length;
  const stTxt = e ? `${e} error${e > 1 ? 's' : ''}` : w ? `${w} warning${w > 1 ? 's' : ''}` : 'all checks pass';
  const end = r.perf.endurance.continuous ? '≥ 24 h' : `${r.perf.endurance.minutes.toFixed(1)} min`;
  const k = (l, v) => `<div class="k"><div class="l">${l}</div><div class="v">${v}</div></div>`;
  document.title = `${d.name || 'LiftCAD design'} – LiftCAD`;
  root.innerHTML = `<div class="card">
    <div class="nm">${esc(d.name || 'LiftCAD design')}</div>
    <div class="sub">${esc(r.cfg.name)} · ${esc(r.P.motor.model)} · ${r.P.prop.diaIn}" props · ${r.elec.cellsS}S${r.power?.type && r.power.type !== 'battery' ? ` · ${esc(POWER_TYPES[r.power.type].label)}` : ''}</div>
    <div class="body">${topView(r)}<div class="kpis">
      ${k('Take-off mass', `${r.perf.auw.toFixed(1)} kg`)}${k('Payload', `${(+d.mission.payloadKg).toFixed(1)} kg`)}
      ${k('Thrust / weight', r.perf.tw.toFixed(2))}${k('Hover endurance', end)}
      ${k('Span', `${r.geom.span.toFixed(2)} m`)}${k(`Parts (${esc(REGIONS[d.region]?.name || '')})`, money)}</div></div>
    <div class="foot"><span class="st ${r.status}" aria-hidden="true">${{ ok: '✓', warn: '!', error: '×' }[r.status] || '!'}</span><span>${stTxt} · pre-design estimate</span>
      <a href="index.html#d=${esc(code)}" target="_blank" rel="noopener">Open in LiftCAD →</a></div></div>`;
}
render();
window.addEventListener('hashchange', () => location.reload());
