// Platform features (Phase 7) – pure logic, usable in the browser and in Node:
//  • library packs: versioned, hashed JSON bundles of parts, price updates and reviews
//  • automated plausibility review of contributed parts (against the library)
//  • project revisions: history, diff, merge (team folder sync)
//  • live exchange rate (ECB via Frankfurter)
//  • embeddable design summaries (static HTML / Markdown)
import { LIBRARY_META, CATEGORIES } from './data/library.js';
import { NOMINAL_CELL_V } from './physics.js';

export const PACK_FORMAT = 'liftcad-pack';
export const PROJECT_FORMAT = 'liftcad-project';

/* ------------------------------------------------------------- hashing */
// Deterministic JSON (sorted keys) so a hash does not depend on key order.
export function stableStringify(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  return `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stableStringify(v[k])}`).join(',')}}`;
}
export async function sha256Hex(text) {
  const buf = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
// Hash of a part's data (UI-only fields excluded).
const PART_SKIP = new Set(['custom', 'pack', 'review', 'priceDate', 'priceSrc', 'usdBase', 'maxThrustModelled']);
export function partCore(p) { const o = {}; for (const [k, v] of Object.entries(p)) if (!PART_SKIP.has(k)) o[k] = v; return o; }
export const partHash = (p) => sha256Hex(stableStringify(partCore(p)));

/* ------------------------------------------------------------- packs */
const SEMVER = /^\d+\.\d+\.\d+$/;
export async function makePack({ id, name, version = '1.0.0', author = '', description = '', parts = [], prices = [], reviews = [] }) {
  const pack = { id, name, version, author, description, date: new Date().toISOString().slice(0, 10), libraryVersion: LIBRARY_META.version };
  const body = { pack, parts: parts.map(partCore), prices, reviews };
  return { format: PACK_FORMAT, formatVersion: 1, ...body, sha256: await sha256Hex(stableStringify(body)) };
}
export async function verifyPack(p) {
  if (!p?.sha256) return null;
  const { pack, parts, prices, reviews } = p;
  return (await sha256Hex(stableStringify({ pack, parts, prices: prices || [], reviews: reviews || [] }))) === p.sha256;
}
// Structural validation (no plausibility – see reviewPart).
export function validatePack(p, baseLib = []) {
  const errors = [], warnings = [];
  if (!p || p.format !== PACK_FORMAT) { errors.push('Not a LiftCAD library pack (format field missing).'); return { ok: false, errors, warnings }; }
  const m = p.pack || {};
  if (!/^[a-z0-9][a-z0-9-]{2,40}$/.test(m.id || '')) errors.push('pack.id must be 3–41 characters: lower-case letters, digits, hyphens.');
  if (!m.name) errors.push('pack.name is missing.');
  if (!SEMVER.test(m.version || '')) errors.push('pack.version must be semantic (e.g. 1.2.0).');
  if (!m.author) warnings.push('pack.author is empty – reviewers need a contact.');
  const ids = new Set();
  for (const [i, part] of (p.parts || []).entries()) {
    const where = `parts[${i}] ${part?.id || ''}`;
    if (!part?.id || !/^[a-z0-9][a-z0-9-]+$/.test(part.id)) errors.push(`${where}: id must be lower-case letters, digits, hyphens.`);
    else if (ids.has(part.id)) errors.push(`${where}: duplicate id in the pack.`);
    else if (baseLib.some((b) => b.id === part.id && !b.pack && !b.custom)) errors.push(`${where}: id clashes with a built-in part.`);
    ids.add(part?.id);
    if (!CATEGORIES[part?.cat]) errors.push(`${where}: unknown category “${part?.cat}”.`);
    if (!part?.model) errors.push(`${where}: model is missing.`);
  }
  for (const [i, pr] of (p.prices || []).entries()) {
    if (!pr?.id || !(pr.usd > 0)) errors.push(`prices[${i}]: needs id and usd > 0.`);
    if (!pr?.date || !/^\d{4}-\d{2}-\d{2}$/.test(pr.date)) errors.push(`prices[${i}]: date must be YYYY-MM-DD.`);
    if (!pr?.source) warnings.push(`prices[${i}] ${pr?.id}: no source given.`);
  }
  if (!(p.parts || []).length && !(p.prices || []).length) warnings.push('Pack contains no parts and no prices.');
  return { ok: !errors.length, errors, warnings };
}

// Compare two semantic versions: <0, 0, >0.
export function semverCmp(a, b) {
  const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  return 0;
}

// Library = built-in + installed packs + custom parts, then price updates.
// Pack parts are tagged with their pack; later packs (by install order) win on id clashes
// between packs, built-in ids are never overridden by pack parts (prices may be).
export function composeLibrary(base, packs = [], custom = [], priceUpdates = []) {
  const out = base.map((p) => p);
  const index = new Map(out.map((p, i) => [p.id, i]));
  for (const pk of packs) {
    if (pk.disabled) continue;
    const reviews = new Map((pk.reviews || []).map((r) => [r.partId, r]));
    for (const part of pk.parts || []) {
      if (index.has(part.id) && !out[index.get(part.id)].pack) continue;
      const item = { ...part, pack: { id: pk.pack.id, name: pk.pack.name, version: pk.pack.version }, review: reviews.get(part.id) || null };
      if (index.has(part.id)) out[index.get(part.id)] = item; else { index.set(part.id, out.length); out.push(item); }
    }
  }
  for (const c of custom) { if (!index.has(c.id)) { index.set(c.id, out.length); out.push(c); } }
  // Price updates: newest date wins (packs and local updates together).
  const latest = new Map();
  for (const pu of priceUpdates) { const cur = latest.get(pu.id); if (!cur || pu.date > cur.date) latest.set(pu.id, pu); }
  for (const [id, pu] of latest) {
    const i = index.get(id); if (i == null) continue;
    const it = out[i];
    out[i] = { ...it, usdBase: it.usdBase ?? it.usd, usd: pu.usd, priceDate: pu.date, priceSrc: pu.source || pu.by || 'update', est: (it.est || []).filter((f) => f !== 'usd') };
  }
  return out;
}

/* --------------------------------------------------------- part review */
// Plausibility of a contributed part against the library: each category has a
// size-normalised figure of merit; values far from the library median are flagged.
const FOM = {
  motor: { f: (p) => p.maxThrustKg / (p.massG / 1000), label: 'max thrust per motor mass', unit: 'kg/kg' },
  prop: { f: (p) => p.massG / (p.diaIn * p.diaIn), label: 'mass per diameter²', unit: 'g/in²' },
  esc: { f: (p) => p.contA / p.massG, label: 'continuous current per gram', unit: 'A/g' },
  gear: { f: (p) => p.maxMtowKg / (p.massG / 1000), label: 'MTOW rating per gear mass', unit: 'kg/kg' },
  genset: { f: (p) => p.contW / (p.massG / 1000), label: 'continuous power per mass', unit: 'W/kg' },
  fuelcell: { f: (p) => p.contW / (p.massG / 1000), label: 'continuous power per mass', unit: 'W/kg' },
  tether: { f: (p) => p.contW / (p.airG / 1000), label: 'power per air-module mass', unit: 'W/kg' },
  power: { f: (p) => p.maxA / Math.max(1, p.massG), label: 'current rating per gram', unit: 'A/g' },
};
const WH_KG = { lipo: [110, 230], liion: [140, 300], semisolid: [180, 360] };
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : NaN; };

export function reviewPart(p, lib) {
  const out = [];
  const add = (lvl, msg) => out.push({ lvl, msg });
  if (!p.model) add('error', 'Model name is missing.');
  if (!(p.massG > 0) && !['arm', 'plate'].includes(p.cat) && !(p.cat === 'tether' && p.airG > 0)) add('error', 'Mass (massG) must be > 0.');
  if (!p.url) add('warn', 'No datasheet / product URL – reviewers cannot verify the values.');
  if (p.usd == null && p.usdPerM == null && p.usdPerM2 == null) add('warn', 'No price – the BOM will show “—”.');
  if (p.est?.length) add('info', `Estimated fields: ${p.est.join(', ')}.`);
  // Peers: same category and voltage class (HV inverters ≠ hobby ESCs).
  const hv = (x) => (x.cells?.[1] || 0) > 30;
  const peers = lib.filter((x) => x.cat === p.cat && x.id !== p.id && !x.custom && (!['esc', 'motor'].includes(p.cat) || hv(x) === hv(p)));
  const fom = FOM[p.cat];
  const modelled = p.cat === 'motor' && !(p.maxThrustKg > 0) && p.kv && (p.phaseRmOhm || p.maxTorqueNm);
  if (modelled) add('info', 'Max thrust is computed by the motor model from KV, resistance and torque limits.');
  else if (fom) {
    let v; try { v = fom.f(p); } catch { v = NaN; }
    const vals = peers.map((x) => { try { return fom.f(x); } catch { return NaN; } }).filter(Number.isFinite);
    const med = median(vals);
    if (!Number.isFinite(v)) add('error', `Cannot compute ${fom.label} – required fields missing.`);
    else if (Number.isFinite(med)) {
      const ratio = v / med;
      const txt = `${fom.label} ${v.toPrecision(3)} ${fom.unit} vs library median ${med.toPrecision(3)} (${vals.length} parts)`;
      if (ratio > 4 || ratio < 0.25) add('warn', `Unusual ${txt} – check units and datasheet.`);
      else add('ok', `Plausible ${txt}.`);
    }
  }
  if (p.cat === 'battery') {
    const v = NOMINAL_CELL_V[p.chem] || 3.7;
    const whkg = (p.S * v * p.capAh) / (p.massG / 1000);
    const [lo, hi] = WH_KG[p.chem] || [100, 350];
    if (!Number.isFinite(whkg)) add('error', 'Cannot compute energy density – S, capAh, massG and chem required.');
    else if (whkg < lo * 0.8 || whkg > hi * 1.1) add('warn', `Energy density ${whkg.toFixed(0)} Wh/kg outside the ${p.chem} range ${lo}–${hi} Wh/kg.`);
    else add('ok', `Energy density ${whkg.toFixed(0)} Wh/kg fits ${p.chem} (${lo}–${hi}).`);
    if (p.cRate > 60) add('warn', `${p.cRate}C continuous is beyond typical heavy-lift packs – burst rating entered?`);
  }
  if (p.cat === 'motor') {
    if (p.propRange && p.propRange[0] > p.propRange[1]) add('error', 'Prop range minimum is above maximum.');
    if (p.cells && p.refV && (p.refV < p.cells[0] * 3.0 || p.refV > p.cells[1] * 4.35)) add('warn', `Reference voltage ${p.refV} V outside the ${p.cells[0]}–${p.cells[1]}S range.`);
    if (p.kv && p.refV && p.propRange && !hv(p)) {           // HV drives: speed set by inverter/prop limits
      const rpm = Math.min(p.kv * p.refV, p.maxRpm || Infinity);
      const tip = (rpm * Math.PI * p.propRange[1] * 0.0254) / 60;
      if (tip > 0.95 * 343) add('warn', `No-load tip speed with the largest prop ≈ ${tip.toFixed(0)} m/s (Mach ${(tip / 343).toFixed(2)}) – KV or prop range wrong?`);
    }
  }
  if (p.usd > 0 && peers.length >= 3) {
    const key = { motor: 'maxThrustKg', prop: 'diaIn', battery: 'capAh', esc: 'contA', genset: 'contW', fuelcell: 'contW', tether: 'contW' }[p.cat];
    if (key && p[key] > 0) {
      const med = median(peers.filter((x) => x.usd > 0 && x[key] > 0).map((x) => x.usd / x[key]));
      const r = (p.usd / p[key]) / med;
      if (Number.isFinite(r) && (r > 5 || r < 0.2)) add('warn', `Price per ${key} is ${r < 1 ? r.toPrecision(2) : r.toFixed(1)}× the library median – currency or pack-vs-unit price?`);
    }
  }
  const dup = lib.find((x) => x.id !== p.id && x.cat === p.cat && x.model && p.model && x.model.toLowerCase() === p.model.toLowerCase());
  if (dup) add('warn', `Same model name as library part ${dup.id}.`);
  const lvl = out.some((x) => x.lvl === 'error') ? 'error' : out.some((x) => x.lvl === 'warn') ? 'warn' : 'ok';
  return { level: lvl, checks: out, summary: { error: 'changes needed', warn: 'review notes', ok: 'passes automated checks' }[lvl] };
}

/* ------------------------------------------------------------ projects */
const rid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
export function kpiOf(r) {
  return r?.ok ? { auw: +r.perf.auw.toFixed(2), tw: +r.perf.tw.toFixed(3), endurance: +r.perf.endurance.minutes.toFixed(1), cost: Math.round(r.cost), status: r.status } : null;
}
export function newProject(name, author) {
  return { format: PROJECT_FORMAT, formatVersion: 1, id: rid(), name, created: new Date().toISOString(), createdBy: author || '', revisions: [] };
}
// Append a revision (parent = current head unless given).
export function addRevision(prj, design, r, { author = '', note = '', parent } = {}) {
  const head = headOf(prj);
  const rev = { id: rid(), parent: parent !== undefined ? parent : head?.id || null, n: (prj.revisions.reduce((m, x) => Math.max(m, x.n || 0), 0)) + 1, date: new Date().toISOString(), author, note, kpi: kpiOf(r), design: JSON.parse(JSON.stringify(design)) };
  prj.revisions.push(rev);
  return rev;
}
// Heads: revisions that are nobody's parent (more than one = diverged branches).
export function headsOf(prj) {
  const parents = new Set(prj.revisions.map((x) => x.parent).filter(Boolean));
  return prj.revisions.filter((x) => !parents.has(x.id)).sort((a, b) => (a.date < b.date ? 1 : -1));
}
export const headOf = (prj) => headsOf(prj)[0] || null;
// Merge a remote copy of the same project (team folder): union of revisions by id.
export function mergeProjects(local, remote) {
  if (!remote) return { project: local, added: 0 };
  if (!local) return { project: remote, added: remote.revisions.length };
  const have = new Set(local.revisions.map((x) => x.id));
  const add = remote.revisions.filter((x) => !have.has(x.id));
  const project = { ...local, name: local.name || remote.name, revisions: [...local.revisions, ...add].sort((a, b) => (a.date < b.date ? -1 : 1)) };
  return { project, added: add.length, diverged: headsOf(project).length > 1 };
}
// Field-level diff of two designs (for revision history).
const DIFF_KEYS = ['name', 'region', 'frame', 'parts', 'pack', 'mission', 'equip', 'advanced', 'power', 'layout', 'ops'];
export function diffDesigns(a, b) {
  const out = [];
  const walk = (x, y, path) => {
    if (stableStringify(x) === stableStringify(y)) return;
    if (x && y && typeof x === 'object' && typeof y === 'object' && !Array.isArray(x) && !Array.isArray(y)) {
      for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) walk(x[k], y[k], path ? `${path}.${k}` : k);
    } else out.push({ path, from: x, to: y });
  };
  for (const k of DIFF_KEYS) walk(a?.[k], b?.[k], k);
  return out;
}

/* ------------------------------------------------------- exchange rate */
// Daily ECB reference rate (Frankfurter, no key, CORS-enabled). Cached by the caller.
export async function fetchFx(fetchFn = globalThis.fetch) {
  const urls = ['https://api.frankfurter.dev/v1/latest?base=USD&symbols=EUR', 'https://api.frankfurter.app/latest?from=USD&to=EUR'];
  for (const u of urls) {
    try {
      const res = await fetchFn(u, { cache: 'no-store' });
      if (!res.ok) continue;
      const j = await res.json();
      const eur = j?.rates?.EUR;
      if (eur > 0.3 && eur < 3) return { eurPerUsd: eur, date: j.date, source: 'ECB reference rate via Frankfurter' };
    } catch { /* try next */ }
  }
  return null;
}

/* ------------------------------------------------------ embed summary */
export function summaryOf(d, r, { money, endText, category } = {}) {
  return {
    name: d.name || 'LiftCAD design', config: r.cfg.name, motor: r.P.motor.model, prop: `${r.P.prop.diaIn}"`,
    auw: r.perf.auw, payload: d.mission.payloadKg, tw: r.perf.tw, endurance: endText ? endText(r.perf.endurance) : `${r.perf.endurance.minutes.toFixed(1)} min`,
    power: r.power?.type || 'battery', cost: money ? money(r.cost) : Math.round(r.cost), span: r.geom.span, status: r.status, category: category || '',
  };
}
const escH = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Self-contained HTML card (inline styles, no script) for wikis, docs and e-mail.
export function staticEmbedHtml(s, url) {
  const row = (k, v) => `<tr><td style="padding:2px 12px 2px 0;color:#5b6472">${escH(k)}</td><td style="padding:2px 0;font-weight:600">${escH(v)}</td></tr>`;
  return `<div style="font:13px/1.4 system-ui,sans-serif;border:1px solid #d5dae1;border-radius:8px;padding:12px 14px;max-width:420px;color:#1b1f24;background:#fff">
<div style="font-size:15px;font-weight:700">${escH(s.name)}</div>
<div style="color:#5b6472;margin-bottom:6px">${escH(s.config)} · ${escH(s.motor)} · ${escH(s.prop)}</div>
<table style="border-collapse:collapse">${row('Take-off mass', `${s.auw.toFixed(1)} kg (payload ${s.payload.toFixed(1)} kg)`)}${row('Thrust / weight', s.tw.toFixed(2))}${row('Hover endurance', s.endurance)}${row('Span', `${s.span.toFixed(2)} m`)}${row('Parts cost', s.cost)}${s.category ? row('EU category (indicative)', s.category) : ''}</table>
<div style="margin-top:8px"><a href="${escH(url)}" style="color:#1f6fd1">Open in LiftCAD →</a></div></div>`;
}
export function markdownSummary(s, url) {
  return `**${s.name}** — ${s.config}, ${s.motor}, ${s.prop}\n\n| | |\n|---|---|\n| Take-off mass | ${s.auw.toFixed(1)} kg (payload ${s.payload.toFixed(1)} kg) |\n| Thrust / weight | ${s.tw.toFixed(2)} |\n| Hover endurance | ${s.endurance} |\n| Span | ${s.span.toFixed(2)} m |\n| Parts cost | ${s.cost} |${s.category ? `\n| EU category (indicative) | ${s.category} |` : ''}\n\n[Open in LiftCAD](${url})\n`;
}

/* ---------------------------------------------------------- share link */
// v1 = the design itself; v2 = { v: 2, d: design, parts } so a link also carries the
// custom / pack parts it uses and opens on a machine that does not have them.
const b64u = (s) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/'))));
export function encodeShare(design, parts = [], prices = []) {
  return b64u(JSON.stringify(parts.length || prices.length ? { v: 2, d: design, parts: parts.map(partCore), prices } : design));
}
export function decodeShare(s) {
  const o = JSON.parse(unb64u(s));
  return o && o.v === 2 && o.d ? { design: o.d, parts: Array.isArray(o.parts) ? o.parts : [], prices: Array.isArray(o.prices) ? o.prices : [] } : { design: o, parts: [], prices: [] };
}
// Parts a design uses that are not built in (custom or pack parts).
export function usedParts(design, lib, builtinIds) {
  const ids = new Set([...Object.values(design.parts || {}), ...(design.equip || []), ...['genset', 'fuelcell', 'tank', 'tether'].map((k) => design.power?.[k])].filter(Boolean));
  return lib.filter((p) => ids.has(p.id) && !builtinIds.has(p.id));
}
// Updated prices of the built-in parts a design uses (so an embed shows the sender's cost).
export function usedPrices(design, lib, builtinIds) {
  const ids = new Set([...Object.values(design.parts || {}), ...(design.equip || []), ...['genset', 'fuelcell', 'tank', 'tether'].map((k) => design.power?.[k])].filter(Boolean));
  return lib.filter((p) => ids.has(p.id) && builtinIds.has(p.id) && p.priceDate).map((p) => ({ id: p.id, usd: p.usd, date: p.priceDate, source: p.priceSrc }));
}
