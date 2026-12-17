// Platform UI (Phase 7): library packs & review, local price updates, live
// exchange rate, projects with revision history and team-folder sync, share
// links and embeds. Pure logic lives in platform.js; this module owns the
// browser storage and the dialogs. app.js hands in a context object (C).
import { LIBRARY, LIBRARY_META, CATEGORIES } from './data/library.js';
import { REGIONS, FX, setFx, usdFromLocal, regionalPrice } from './data/vendors.js';
import {
  makePack, verifyPack, validatePack, semverCmp, reviewPart, partHash, partCore, newProject, addRevision, headsOf, headOf,
  mergeProjects, diffDesigns, fetchFx, staticEmbedHtml, markdownSummary, encodeShare, usedParts, usedPrices, PACK_FORMAT, PROJECT_FORMAT,
} from './platform.js';
import { download } from './viewer3d.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const today = () => new Date().toISOString().slice(0, 10);
const slugify = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-').slice(0, 40) || 'liftcad';
const stIcon = (lvl) => `<span class="st ${lvl}" aria-label="${lvl}">${{ ok: '✓', warn: '!', error: '×', info: 'i' }[lvl] || 'i'}</span>`;
const BUILTIN = new Set(LIBRARY.map((p) => p.id));

let C = null;                    // context from app.js
export function initPlatform(ctx) { C = ctx; }

/* ================================================================ STORAGE */
const LS = { packs: 'liftcad.packs.v1', prices: 'liftcad.prices.v1', profile: 'liftcad.profile.v1', projects: 'liftcad.projects.v1', cur: 'liftcad.project.cur.v1', fx: 'liftcad.fx.v1' };
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
export const store = { packs: load(LS.packs, []), prices: load(LS.prices, []), profile: load(LS.profile, { name: '' }), projects: load(LS.projects, []), cur: load(LS.cur, null) };
function persist(k) {
  try { localStorage.setItem(LS[k], JSON.stringify(store[k])); return true; }
  catch (e) { C?.toast(`Could not save to browser storage (${esc(e.message)}). Export your projects to files.`, 6000); return false; }
}
function setProfileName(n) { n = String(n || '').trim(); if (n !== store.profile.name) { store.profile.name = n; persist('profile'); } }

// Inputs for composeLibrary: enabled packs + their price updates + local price updates.
export function libraryInputs() {
  const on = store.packs.filter((p) => !p.disabled);
  const packPrices = on.flatMap((p) => (p.prices || []).map((x) => ({ ...x, source: x.source || `pack ${p.pack.name}` })));
  return { packs: on, prices: [...packPrices, ...store.prices] };
}

/* ================================================================== FX */
// ECB reference rate, refreshed once a day; the cached rate is used offline.
export function initFx(onChange) {
  const c = load(LS.fx, null);
  if (c?.fx) setFx(c.fx);
  if (!c || Date.now() - c.t > 864e5) refreshFx(onChange);
}
export async function refreshFx(onChange) {
  const fx = await fetchFx();
  if (fx) { setFx(fx); localStorage.setItem(LS.fx, JSON.stringify({ t: Date.now(), fx })); onChange?.(); }
  return fx;
}
const fxText = () => `1 USD = ${FX.eurPerUsd.toFixed(4)} EUR${FX.date ? ` · ${esc(FX.source)}, ${esc(FX.date)}` : ' · built-in default (offline)'}`;

/* ============================================================ PROVENANCE */
const reviewTxt = (rv) => (rv ? `${rv.decision === 'approved' ? 'approved' : 'rejected'} by ${esc(rv.reviewer || '—')} · ${esc(rv.date || '')}` : 'not reviewed');
export function sourceRows(i) {
  const rows = [];
  if (i.pack) rows.push(['Source', `Pack “${esc(i.pack.name)}” v${esc(i.pack.version)}`], ['Review', `${i.review ? stIcon(i.review.decision === 'approved' ? 'ok' : 'error') + ' ' : ''}${reviewTxt(i.review)}`]);
  else if (i.custom) rows.push(['Source', 'Custom part (this browser)']);
  else rows.push(['Source', `Built-in library ${esc(LIBRARY_META.version)}`]);
  if (i.priceDate) rows.push(['Price updated', `${esc(i.priceDate)} · ${esc(i.priceSrc)}${i.usdBase != null ? ` <span class="muted">(was $${Math.round(i.usdBase)})</span>` : ''}`]);
  else if (!i.custom && (i.usd != null || i.usdPerM != null || i.usdPerM2 != null)) rows.push(['Price basis', esc(i.pack ? `pack ${i.pack.name}` : LIBRARY_META.priceBasis)]);
  return rows;
}
export function bomSourceLine(region, lib) {
  const packs = store.packs.filter((p) => !p.disabled).length;
  const upd = lib.filter((p) => p.priceDate).length;
  const conv = region === 'eu' ? `${fxText()} · +20 % VAT` : region === 'asia' ? 'direct-from-manufacturer factor 0.86 on US prices' : 'US street prices, excl. sales tax';
  return `Library ${esc(LIBRARY_META.version)}${packs ? ` + ${packs} pack${packs > 1 ? 's' : ''}` : ''}${upd ? ` · ${upd} updated price${upd > 1 ? 's' : ''}` : ''} · ${conv}`;
}
// Local price update (entered in the region's currency, stored in USD).
export function addPriceUpdate(item, localPrice, source, region) {
  const usd = usdFromLocal(localPrice, region);
  store.prices = store.prices.filter((x) => !(x.id === item.id && x.date === today()));
  store.prices.push({ id: item.id, usd: +usd.toFixed(2), date: today(), source: source || 'manual', by: store.profile.name || '', local: { price: localPrice, currency: REGIONS[region].currency } });
  persist('prices');
}
export function priceFormHtml(i, region) {
  if (i.usdPerM != null || i.usdPerM2 != null || i.integratedWith) return '';
  const cur = REGIONS[region].currency;
  return `<details class="pu"><summary>Update price…</summary>
    <div class="pu-grid"><label class="fld"><span>Price (${esc(cur)}${region === 'eu' ? ', incl. VAT' : ''})</span><div class="inp"><input type="number" id="puPrice" min="0" step="any" value="${i.usd != null ? Math.round(regionalPrice(i.usd, region)) : ''}"></div></label>
    <label class="fld"><span>Source (shop / quote / URL)</span><div class="inp"><input id="puSrc" placeholder="e.g. shop name, quote no."></div></label></div>
    <div style="display:flex;gap:8px;align-items:center;margin-top:8px"><button class="btn small primary" id="puSave">Save price</button><span class="muted">Stored as USD ${region === 'eu' ? 'at today\'s ECB rate' : ''} with today's date. Export it from Library packs → Prices.</span></div></details>`;
}

/* ============================================================ PROJECTS */
const curProject = () => store.projects.find((p) => p.id === store.cur?.projectId) || null;
function setCur(projectId, revId) { store.cur = projectId ? { projectId, revId } : null; persist('cur'); }
// A different design was loaded (template, file, link): it no longer belongs to the open project.
export function detachProject() { if (store.cur) setCur(null); }
export function projectChip(design) {
  const p = curProject(); if (!p) return '';
  const rev = p.revisions.find((r) => r.id === store.cur.revId);
  const dirty = !rev || diffDesigns(rev.design, design).length > 0;
  const branched = headsOf(p).length > 1;
  return `<span><a href="#" data-act="projects" title="Projects and revision history">${esc(p.name)}</a> · r${rev?.n ?? '–'}${dirty ? ' · <b>unsaved changes</b>' : ' · saved'}${branched ? ' · <b class="warnc">branched</b>' : ''}</span>`;
}
const kpiCells = (k, base) => {
  if (!k) return '<td class="n" colspan="4">—</td>';
  const d = (v, b, f, better) => (b == null || Math.abs(v - b) < 1e-9 ? '' : `<div class="dl ${(v > b) === (better === 'hi') ? 'up' : 'dn'}">${v > b ? '+' : '−'}${f(Math.abs(v - b))}</div>`);
  return `<td class="n">${k.auw.toFixed(1)} kg${d(k.auw, base?.auw, (x) => x.toFixed(1), 'lo')}</td><td class="n">${k.tw.toFixed(2)}${d(k.tw, base?.tw, (x) => x.toFixed(2), 'hi')}</td>
    <td class="n">${k.endurance.toFixed(1)} min${d(k.endurance, base?.endurance, (x) => x.toFixed(1), 'hi')}</td><td class="n">${Math.round(k.cost).toLocaleString('en')}${d(k.cost, base?.cost, (x) => Math.round(x).toLocaleString('en'), 'lo')}</td>`;
};
function fmtDiffVal(path, v) {
  if (v === undefined) return '<span class="muted">—</span>';
  if ((path.startsWith('parts.') || /^power\.(genset|fuelcell|tank|tether)$/.test(path)) && typeof v === 'string') return esc(C.lib.find((p) => p.id === v)?.model || v);
  if (path === 'equip' && Array.isArray(v)) return esc(v.map((id) => C.lib.find((p) => p.id === id)?.model || id).join(', ') || 'none');
  return esc(typeof v === 'object' ? JSON.stringify(v) : String(v));
}
const diffHtml = (list, title) => `<h4>${title}</h4>${list.length ? `<table class="data diff"><tr><th>Field</th><th>From</th><th>To</th></tr>${list.slice(0, 60).map((x) => `<tr><td>${esc(x.path)}</td><td>${fmtDiffVal(x.path, x.from)}</td><td>${fmtDiffVal(x.path, x.to)}</td></tr>`).join('')}</table>${list.length > 60 ? `<p class="hint">… ${list.length - 60} more</p>` : ''}` : '<p class="hint">No differences.</p>'}`;

function saveRevisionTo(prj, note, author) {
  setProfileName(author);
  const parent = store.cur?.projectId === prj.id && prj.revisions.some((r) => r.id === store.cur.revId) ? store.cur.revId : undefined;
  const rev = addRevision(prj, C.design, C.result, { author, note, parent });
  if (!store.projects.includes(prj)) store.projects.push(prj);
  if (!persist('projects')) { prj.revisions.pop(); return null; }
  setCur(prj.id, rev.id);
  return rev;
}

export function openSaveRevision() {
  const cur = curProject();
  const m = C.showModal(`
    <div class="modal-head"><h2>Save revision</h2><span class="sub">Snapshot of the design with KPIs, kept in the project history</span><button class="btn ghost x" data-close>✕</button></div>
    <div class="form-grid">
      <label class="fld" style="grid-column:span 2"><span>Project</span><div class="inp"><select id="srPrj">${store.projects.map((p) => `<option value="${p.id}" ${p === cur ? 'selected' : ''}>${esc(p.name)} (${p.revisions.length} rev.)</option>`).join('')}<option value="" ${cur ? '' : 'selected'}>New project…</option></select></div></label>
      <label class="fld" style="grid-column:span 2" id="srNameF"><span>New project name</span><div class="inp"><input id="srName" value="${esc(C.design.name || 'LiftCAD project')}"></div></label>
      <label class="fld" style="grid-column:span 2"><span>What changed (note)</span><div class="inp ta"><textarea id="srNote" rows="3" placeholder="e.g. switched to 28&quot; props for endurance"></textarea></div></label>
      <label class="fld"><span>Author</span><div class="inp"><input id="srAuthor" value="${esc(store.profile.name)}" placeholder="your name"></div></label>
    </div>
    <div class="modal-foot"><span class="note">Stored in this browser. Share with a team folder or export from Projects.</span><button class="btn" data-close>Cancel</button><button class="btn primary" id="srSave">Save revision</button></div>`, true);
  const syncName = () => { $('#srNameF', m).hidden = !!$('#srPrj', m).value; };
  $('#srPrj', m).addEventListener('change', syncName); syncName();
  $('#srNote', m).focus();
  $('#srSave', m).addEventListener('click', () => {
    if (!C.result?.ok) { C.toast('Complete the design before saving a revision'); return; }
    const pid = $('#srPrj', m).value, author = $('#srAuthor', m).value.trim();
    const prj = pid ? store.projects.find((p) => p.id === pid) : newProject($('#srName', m).value.trim() || 'LiftCAD project', author);
    const rev = saveRevisionTo(prj, $('#srNote', m).value.trim(), author);
    if (!rev) return;
    C.closeModal(); C.update({ rebuild3d: false });
    C.toast(`Saved ${esc(prj.name)} r${rev.n}${headsOf(prj).length > 1 ? ' – note: the history now has more than one branch' : ''}`, 3500);
  });
}

/* ---- team folder (File System Access API; handle kept in IndexedDB) */
const hasFS = typeof window !== 'undefined' && 'showDirectoryPicker' in window;
function idb(mode, fn) {
  return new Promise((res, rej) => {
    const o = indexedDB.open('liftcad', 1);
    o.onupgradeneeded = () => o.result.createObjectStore('kv');
    o.onerror = () => rej(o.error);
    o.onsuccess = () => { const tx = o.result.transaction('kv', mode); const q = fn(tx.objectStore('kv')); tx.oncomplete = () => res(q?.result); tx.onerror = () => rej(tx.error); };
  });
}
async function teamDir(ask) {
  let h = null;
  try { h = await idb('readonly', (s) => s.get('teamDir')); } catch { h = null; }
  if (h) {
    let perm = await h.queryPermission({ mode: 'readwrite' });
    if (perm !== 'granted' && ask) perm = await h.requestPermission({ mode: 'readwrite' });
    if (perm === 'granted') return h;
    if (!ask) return null;
  }
  if (!ask) return null;
  h = await window.showDirectoryPicker({ id: 'liftcad-team', mode: 'readwrite' });
  await idb('readwrite', (s) => s.put(h, 'teamDir'));
  return h;
}
async function pickTeamDir() {
  const h = await window.showDirectoryPicker({ id: 'liftcad-team', mode: 'readwrite' });
  await idb('readwrite', (s) => s.put(h, 'teamDir'));
  return h;
}
async function teamDirName() { try { return (await idb('readonly', (s) => s.get('teamDir')))?.name || null; } catch { return null; } }
// Two-way sync: merge every project file in the folder into the local store, then
// write back every local project that lives in the folder (union of revisions).
async function syncTeam(addProject) {
  const dir = await teamDir(true);
  if (addProject && !addProject.teamFile) {
    let name = `${slugify(addProject.name)}.liftcad-project.json`;
    try { const ex = JSON.parse(await (await (await dir.getFileHandle(name)).getFile()).text()); if (ex.id !== addProject.id) name = `${slugify(addProject.name)}-${addProject.id.slice(0, 6)}.liftcad-project.json`; } catch { /* free name */ }
    addProject.teamFile = name;
  }
  let added = 0, newPrj = 0; const branched = [];
  for await (const [name, h] of dir.entries()) {
    if (h.kind !== 'file' || !name.endsWith('.liftcad-project.json')) continue;
    let remote; try { remote = JSON.parse(await (await h.getFile()).text()); } catch { continue; }
    if (remote?.format !== PROJECT_FORMAT || !Array.isArray(remote.revisions)) continue;
    const i = store.projects.findIndex((p) => p.id === remote.id);
    if (i < 0) { store.projects.push({ ...remote, teamFile: name }); newPrj++; continue; }
    const mg = mergeProjects(store.projects[i], remote);
    store.projects[i] = { ...mg.project, teamFile: store.projects[i].teamFile || name };
    added += mg.added; if (mg.diverged) branched.push(mg.project.name);
  }
  for (const p of store.projects.filter((x) => x.teamFile)) {
    const w = await (await dir.getFileHandle(p.teamFile, { create: true })).createWritable();
    await w.write(JSON.stringify(p, null, 1)); await w.close();
  }
  persist('projects');
  return { added, newPrj, branched, dir: dir.name };
}

export function openProjects() {
  let sel = curProject()?.id || store.projects[store.projects.length - 1]?.id || null, diff = null, folder = null;
  const m = C.showModal(`
    <div class="modal-head"><h2>Projects</h2><span class="sub">Named projects with revision history · team folder sync</span><button class="btn ghost x" data-close>✕</button></div>
    <div class="modal-body plat2"><div class="modal-list" id="pjList"></div><div class="modal-detail wide" id="pjDetail"></div></div>
    <div class="modal-foot"><span class="note" id="pjNote"></span><button class="btn" id="pjImport">Import project file…</button><button class="btn" id="pjNew">New project from current design</button><button class="btn" data-close>Close</button></div>
    <input type="file" id="pjFile" accept=".json,application/json" hidden>`);
  const renderList = () => {
    $('#pjList', m).innerHTML = store.projects.length ? `<div class="plist">${store.projects.slice().reverse().map((p) => {
      const h = headOf(p);
      return `<button class="pitem ${p.id === sel ? 'on' : ''}" data-pid="${p.id}"><b>${esc(p.name)}</b>${p.id === store.cur?.projectId ? '<span class="est">open</span>' : ''}${p.teamFile ? '<span class="est">team</span>' : ''}
        <span>${p.revisions.length} revision${p.revisions.length !== 1 ? 's' : ''}${h ? ` · ${esc(h.date.slice(0, 10))}${h.author ? ' · ' + esc(h.author) : ''}` : ''}</span></button>`;
    }).join('')}</div>` : '<div class="empty">No projects yet.<br>Save a revision to start one.</div>';
  };
  const renderDetail = () => {
    const host = $('#pjDetail', m);
    const p = store.projects.find((x) => x.id === sel);
    if (!p) { host.innerHTML = `<div class="empty">Projects keep a history of design revisions (with KPIs and field-level differences) and can be shared through a team folder${hasFS ? '' : ' or as project files'}.</div>`; return; }
    const heads = headsOf(p), revs = p.revisions.slice().sort((a, b) => b.n - a.n);
    const byId = new Map(p.revisions.map((r) => [r.id, r]));
    const isCurPrj = store.cur?.projectId === p.id;
    host.innerHTML = `<div class="detail">
      <h3>${esc(p.name)}</h3><div class="br">created ${esc(p.created.slice(0, 10))}${p.createdBy ? ` by ${esc(p.createdBy)}` : ''} · ${p.revisions.length} revisions · ${p.teamFile ? `team folder: ${esc(folder || 'linked')} / ${esc(p.teamFile)}` : 'this browser only'}</div>
      <div class="pj-acts"><button class="btn small primary" data-pa="save">Save current design as revision…</button>
        ${hasFS ? `<button class="btn small" data-pa="sync">${p.teamFile ? 'Sync team folder' : 'Share via team folder…'}</button>` : ''}
        <button class="btn small" data-pa="export">Export project file</button><button class="btn small" data-pa="rename">Rename</button><button class="btn small" data-pa="delete">Delete</button></div>
      ${heads.length > 1 ? `<div class="banner">${stIcon('warn')}<span>The history has <b>${heads.length} branches</b> (heads r${heads.map((h) => h.n).join(', r')}) – two people saved in parallel, or a revision was saved on top of an older one. Compare the heads, restore the one to keep and save it as the next revision.</span></div>` : ''}
      <table class="data hist"><tr><th>Rev.</th><th>Date · author</th><th>Note</th><th class="n">AUW</th><th class="n">T/W</th><th class="n">Hover</th><th class="n">Cost</th><th></th></tr>
      ${revs.map((r) => {
        const par = r.parent ? byId.get(r.parent) : null;
        const tags = `${isCurPrj && store.cur.revId === r.id ? '<span class="est">open</span>' : ''}${heads.length > 1 && heads.includes(r) ? '<span class="est">head</span>' : ''}`;
        return `<tr><td><b>r${r.n}</b>${par && par.n !== r.n - 1 ? `<div class="muted">from r${par.n}</div>` : ''}${tags}</td><td>${esc(r.date.slice(0, 16).replace('T', ' '))}<div class="muted">${esc(r.author || '—')}</div></td><td>${esc(r.note || '')}</td>
          ${kpiCells(r.kpi, par?.kpi)}<td class="n"><button class="btn small" data-rv="${r.id}">Restore</button> <button class="btn small ghost" data-df="${r.id}" title="Differences to the parent revision">Δ</button></td></tr>`;
      }).join('')}</table>
      <div style="margin-top:8px"><button class="btn small" data-pa="vscur">Compare latest revision with current design</button></div>
      <div id="pjDiff">${diff || ''}</div></div>`;
  };
  const render = () => { renderList(); renderDetail(); $('#pjNote', m).textContent = hasFS ? 'Team folder: any shared/synced folder (network drive, OneDrive, Dropbox…) – one JSON file per project, revisions merged by id.' : 'This browser cannot open folders – exchange project files instead (Export / Import).'; };
  teamDirName().then((n) => { folder = n; if (sel) renderDetail(); });

  $('#pjList', m).addEventListener('click', (e) => { const b = e.target.closest('[data-pid]'); if (b) { sel = b.dataset.pid; diff = null; render(); } });
  $('#pjDetail', m).addEventListener('click', async (e) => {
    const p = store.projects.find((x) => x.id === sel); if (!p) return;
    const rv = e.target.closest('[data-rv]'), df = e.target.closest('[data-df]'), pa = e.target.closest('[data-pa]')?.dataset.pa;
    if (rv) {
      const r = p.revisions.find((x) => x.id === rv.dataset.rv);
      C.setDesign(r.design); setCur(p.id, r.id); C.closeModal();
      C.toast(`Restored ${esc(p.name)} r${r.n}`); return;
    }
    if (df) {
      const r = p.revisions.find((x) => x.id === df.dataset.df), par = p.revisions.find((x) => x.id === r.parent);
      diff = par ? diffHtml(diffDesigns(par.design, r.design), `Changes r${par.n} → r${r.n}`) : `<h4>r${r.n}</h4><p class="hint">First revision – nothing to compare.</p>`;
      renderDetail(); return;
    }
    if (pa === 'vscur') { const h = headOf(p); diff = h ? diffHtml(diffDesigns(h.design, C.design), `Changes r${h.n} → current design`) : ''; renderDetail(); return; }
    if (pa === 'save') {
      if (!C.result?.ok) { C.toast('Complete the design before saving a revision'); return; }
      const note = prompt('What changed in this revision?', '');
      if (note === null) return;
      const rev = saveRevisionTo(p, note.trim(), store.profile.name);
      if (rev) { C.update({ rebuild3d: false }); C.toast(`Saved r${rev.n}`); render(); }
      return;
    }
    if (pa === 'export') { download(new Blob([JSON.stringify(p, null, 1)], { type: 'application/json' }), `${slugify(p.name)}.liftcad-project.json`); return; }
    if (pa === 'rename') { const n = prompt('Project name', p.name); if (n && n.trim()) { p.name = n.trim(); persist('projects'); render(); C.update({ rebuild3d: false }); } return; }
    if (pa === 'delete') {
      if (!confirm(`Delete project “${p.name}” and its ${p.revisions.length} revisions from this browser?${p.teamFile ? ' The team-folder file is kept.' : ''}`)) return;
      store.projects = store.projects.filter((x) => x !== p); persist('projects');
      if (store.cur?.projectId === p.id) setCur(null);
      sel = store.projects[store.projects.length - 1]?.id || null; diff = null; render(); C.update({ rebuild3d: false }); return;
    }
    if (pa === 'sync') {
      try {
        if (!p.teamFile && !(await teamDirName())) await pickTeamDir();
        const s = await syncTeam(p); folder = s.dir;
        C.toast(`Team folder “${esc(s.dir)}” synced: ${s.added} new revision${s.added !== 1 ? 's' : ''}${s.newPrj ? `, ${s.newPrj} new project${s.newPrj > 1 ? 's' : ''}` : ''}${s.branched.length ? ` – <b>${esc(s.branched.join(', '))}</b> has parallel branches` : ''}`, 5000);
        render(); C.update({ rebuild3d: false });
      } catch (err) { if (err?.name !== 'AbortError') C.toast(`Team folder sync failed: ${esc(err.message)}`, 5000); }
    }
  });
  $('#pjNew', m).addEventListener('click', () => {
    if (!C.result?.ok) { C.toast('Complete the design before saving a revision'); return; }
    const n = prompt('Project name', C.design.name || 'LiftCAD project'); if (!n) return;
    const p = newProject(n.trim(), store.profile.name);
    const rev = saveRevisionTo(p, 'Initial revision', store.profile.name);
    if (rev) { sel = p.id; diff = null; render(); C.update({ rebuild3d: false }); }
  });
  $('#pjImport', m).addEventListener('click', () => $('#pjFile', m).click());
  $('#pjFile', m).addEventListener('change', async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const remote = JSON.parse(await f.text());
      if (remote?.format !== PROJECT_FORMAT) throw new Error('not a LiftCAD project file');
      const i = store.projects.findIndex((p) => p.id === remote.id);
      if (i < 0) { store.projects.push(remote); C.toast(`Imported ${esc(remote.name)} (${remote.revisions.length} revisions)`); }
      else { const mg = mergeProjects(store.projects[i], remote); store.projects[i] = { ...mg.project, teamFile: store.projects[i].teamFile }; C.toast(`Merged ${esc(remote.name)}: ${mg.added} new revision${mg.added !== 1 ? 's' : ''}${mg.diverged ? ' – history has parallel branches' : ''}`, 4000); }
      persist('projects'); sel = remote.id; diff = null; render();
    } catch (err) { C.toast(`Could not import: ${esc(err.message)}`, 4000); }
    e.target.value = '';
  });
  render();
}

/* ======================================================= SHARE & EMBED */
const appBase = () => `${location.origin}${location.pathname.replace(/[^/]*$/, '')}`;
export function shareCode(design, lib) { return encodeShare(design, usedParts(design, lib, BUILTIN), usedPrices(design, lib, BUILTIN)); }
export function shareLink(design, lib) { return `${location.origin}${location.pathname}#d=${shareCode(design, lib)}`; }

export function openShare() {
  if (!C.result?.ok) { C.toast('Complete the design before sharing it'); return; }
  let theme = 'light';
  const parts = usedParts(C.design, C.lib, BUILTIN);
  const prices = usedPrices(C.design, C.lib, BUILTIN);
  const code = encodeShare(C.design, parts, prices);
  const link = `${location.origin}${location.pathname}#d=${code}`;
  const local = /^(localhost|127\.|\[::1\]|0\.0\.0\.0)/.test(location.hostname) || location.protocol === 'file:';
  const s = C.summary();
  const m = C.showModal(`
    <div class="modal-head"><h2>Share &amp; embed</h2><span class="sub">${esc(s.name)}</span><button class="btn ghost x" data-close>✕</button></div>
    ${local ? `<div class="banner">${stIcon('warn')}<span>LiftCAD is running on <b>${esc(location.host || 'a local file')}</b>: links and embeds only open on this computer. Host the app (e.g. GitHub Pages from the repository) to share them.</span></div>` : ''}
    <div class="modal-body plat-share"><div class="modal-list pad">
      <h4>Link</h4><div class="copyrow"><input readonly id="shLink" value="${esc(link)}"><button class="btn small" data-copy="shLink">Copy</button></div>
      <p class="hint">${link.length.toLocaleString('en')} characters · the whole design is in the link (nothing is uploaded)${parts.length ? ` · includes ${parts.length} non-library part${parts.length > 1 ? 's' : ''}: ${esc(parts.map((p) => p.model).join(', '))}` : ''}${prices.length ? ` · ${prices.length} updated price${prices.length > 1 ? 's' : ''} (used by the embed)` : ''}.${link.length > 8000 ? ' <b>Long link</b> – some chat tools truncate it; send the project file instead.' : ''}</p>
      <h4>Live embed (iframe) <span class="seg small" id="shTheme" style="margin-left:8px"><button data-th="light" class="on">Light</button><button data-th="dark">Dark</button></span></h4>
      <div class="copyrow"><textarea readonly id="shFrame" rows="3"></textarea><button class="btn small" data-copy="shFrame">Copy</button></div>
      <p class="hint">Recomputes the design in the reader's browser from the built-in library – for wikis and dashboards that allow iframes.</p>
      <h4>Static card (HTML)</h4><div class="copyrow"><textarea readonly id="shHtml" rows="4"></textarea><button class="btn small" data-copy="shHtml">Copy</button></div>
      <p class="hint">No script; values frozen at today's state – for e-mail, Confluence/SharePoint HTML blocks.</p>
      <h4>Markdown</h4><div class="copyrow"><textarea readonly id="shMd" rows="4"></textarea><button class="btn small" data-copy="shMd">Copy</button></div>
      <p class="hint">For GitHub issues, pull requests, wikis and chat.</p>
    </div><div class="modal-detail"><h4>Live embed preview</h4><iframe id="shPrev" title="Embed preview" loading="lazy"></iframe><h4>Static card preview</h4><div id="shCard"></div></div></div>
    <div class="modal-foot"><span class="note">Values are pre-design estimates; the embed shows the same disclaimer.</span><button class="btn" data-close>Close</button></div>`);
  const embedUrl = () => `${appBase()}embed.html#d=${code}&theme=${theme}`;
  const render = () => {
    $('#shFrame', m).value = `<iframe src="${embedUrl()}" width="480" height="290" style="border:0;border-radius:8px" loading="lazy" title="${esc(s.name)} – LiftCAD"></iframe>`;
    $('#shPrev', m).src = embedUrl();
    $$('#shTheme button', m).forEach((b) => b.classList.toggle('on', b.dataset.th === theme));
  };
  $('#shHtml', m).value = staticEmbedHtml(s, link);
  $('#shMd', m).value = markdownSummary(s, link);
  $('#shCard', m).innerHTML = staticEmbedHtml(s, link);           // escaped by staticEmbedHtml, no script
  $('#shTheme', m).addEventListener('click', (e) => { const b = e.target.closest('[data-th]'); if (b) { theme = b.dataset.th; render(); } });
  m.onclick = (e) => {
    const b = e.target.closest('[data-copy]'); if (!b) return;
    const el = $(`#${b.dataset.copy}`, m);
    navigator.clipboard?.writeText(el.value).then(() => C.toast('Copied to clipboard'), () => { el.select(); document.execCommand('copy'); C.toast('Copied'); });
  };
  render();
}

/* ======================================================= PACKS & REVIEW */
let available = null;          // library/packs/index.json
async function loadIndex() {
  try { const r = await fetch('library/packs/index.json', { cache: 'no-store' }); available = r.ok ? ((await r.json()).packs || []) : []; }
  catch { available = []; }
  return available;
}
async function packStatus(p) {
  const integrity = await verifyPack(p);
  const parts = new Map((p.parts || []).map((x) => [x.id, x]));
  let valid = 0, approved = 0, stale = 0;
  for (const rv of p.reviews || []) {
    const part = parts.get(rv.partId); if (!part) continue;
    const ok = (await partHash(part)) === rv.partHash;
    if (ok) { valid++; if (rv.decision === 'approved') approved++; } else stale++;
  }
  return { integrity, valid, approved, stale };
}
async function installPack(p) {
  const v = validatePack(p, LIBRARY);
  if (!v.ok) { C.toast(`Pack not installed:<br>${v.errors.slice(0, 4).map(esc).join('<br>')}`, 7000); return false; }
  const integ = await verifyPack(p);
  if (integ === false && !confirm('The pack content does not match its sha256 – it was edited after packing. Install anyway?')) return false;
  const i = store.packs.findIndex((x) => x.pack.id === p.pack.id);
  if (i >= 0) {
    const c = semverCmp(p.pack.version, store.packs[i].pack.version);
    if (c <= 0 && !confirm(`${p.pack.name} v${store.packs[i].pack.version} is installed. Replace it with v${p.pack.version}?`)) return false;
    store.packs.splice(i, 1);
  }
  const { format, formatVersion, pack, parts, prices, reviews, sha256 } = p;
  store.packs.push({ format, formatVersion, pack, parts: parts || [], prices: prices || [], reviews: reviews || [], sha256, installed: today(), disabled: false });
  if (!persist('packs')) { store.packs.pop(); return false; }
  C.rebuildLib();
  C.toast(`Installed ${esc(p.pack.name)} v${esc(p.pack.version)}: ${(parts || []).length} parts, ${(prices || []).length} prices${v.warnings.length ? ` · ${v.warnings.length} warning${v.warnings.length > 1 ? 's' : ''}` : ''}`, 4000);
  return true;
}
const readJsonFile = (input) => new Promise((res, rej) => {
  input.onchange = async () => { const f = input.files[0]; input.value = ''; if (!f) return; try { res(JSON.parse(await f.text())); } catch (e) { rej(e); } };
  input.click();
});
const checksHtml = (rv) => `<ul class="checks">${rv.checks.map((c) => `<li>${stIcon(c.lvl)}<span>${esc(c.msg)}</span></li>`).join('')}</ul>`;
const customPart = (c) => { const p = partCore(C.normalizeCustom(c)); delete p.normalized; return p; };

export function openPacks(tab = 'packs') {
  let sub = null;              // submission under review
  const m = C.showModal(`
    <div class="modal-head"><h2>Library packs &amp; review</h2><div class="seg small" id="lpTabs"><button data-t="packs">Packs</button><button data-t="mine">My parts</button><button data-t="review">Review</button><button data-t="prices">Prices</button></div><button class="btn ghost x" data-close>✕</button></div>
    <div class="modal-body single"><div class="modal-list pad" id="lpBody"></div></div>
    <div class="modal-foot"><span class="note" id="lpNote"></span><button class="btn" data-close>Close</button></div>
    <input type="file" id="lpFile" accept=".json,application/json" hidden>`);
  const body = () => $('#lpBody', m);
  const note = (t) => { $('#lpNote', m).textContent = t; };

  const renderPacks = async () => {
    note('Packs are versioned JSON bundles of parts, price updates and reviews (sha256-sealed). Built-in parts cannot be overridden, only re-priced.');
    const st = await Promise.all(store.packs.map(packStatus));
    const idx = available || await loadIndex();
    const integ = (s) => (s.integrity === true ? `${stIcon('ok')} sealed` : s.integrity === false ? `${stIcon('error')} modified` : `${stIcon('info')} unsealed`);
    body().innerHTML = `
      <h4>Built-in library</h4>
      <p class="plat-p">LiftCAD library <b>${esc(LIBRARY_META.version)}</b> (${esc(LIBRARY_META.date)}) · ${LIBRARY.length} parts · ${esc(LIBRARY_META.priceBasis)}. Every part links its manufacturer page or datasheet; values marked <span class="est">est.</span> are estimates.</p>
      <h4>Installed packs</h4>
      ${store.packs.length ? `<table class="data"><tr><th>Pack</th><th>Version</th><th class="n">Parts</th><th class="n">Prices</th><th>Integrity</th><th>Reviews</th><th>Enabled</th><th></th></tr>
        ${store.packs.map((p, i) => `<tr><td><b>${esc(p.pack.name)}</b><div class="muted">${esc(p.pack.id)}${p.pack.author ? ` · ${esc(p.pack.author)}` : ''} · installed ${esc(p.installed)}</div>${p.pack.description ? `<div class="muted">${esc(p.pack.description)}</div>` : ''}</td>
          <td>${esc(p.pack.version)}<div class="muted">${esc(p.pack.date || '')}</div></td><td class="n">${p.parts.length}</td><td class="n">${p.prices.length}</td><td>${integ(st[i])}</td>
          <td>${st[i].approved}/${p.parts.length} approved${st[i].stale ? `<div class="muted">${stIcon('warn')} ${st[i].stale} review${st[i].stale > 1 ? 's' : ''} no longer match the part</div>` : ''}</td>
          <td><input type="checkbox" data-en="${i}" ${p.disabled ? '' : 'checked'} aria-label="Enable ${esc(p.pack.name)}"></td>
          <td class="n"><button class="btn small" data-exp="${i}">Export</button> <button class="btn small ghost" data-rm="${i}">Remove</button></td></tr>`).join('')}</table>`
        : '<p class="hint">No packs installed.</p>'}
      <div style="margin:10px 0 18px"><button class="btn small" id="lpImport">Install pack from file…</button></div>
      <h4>Published packs <span class="muted">(library/packs in the LiftCAD repository)</span></h4>
      ${idx.length ? `<table class="data"><tr><th>Pack</th><th>Version</th><th class="n">Parts</th><th></th></tr>${idx.map((a) => {
        const inst = store.packs.find((p) => p.pack.id === a.id);
        const upd = inst && semverCmp(a.version, inst.pack.version) > 0;
        return `<tr><td><b>${esc(a.name)}</b><div class="muted">${esc(a.description || '')}</div></td><td>${esc(a.version)}${inst ? `<div class="muted">installed ${esc(inst.pack.version)}</div>` : ''}</td><td class="n">${a.parts ?? '—'}</td>
          <td class="n"><button class="btn small ${upd ? 'primary' : ''}" data-get="${esc(a.file)}" ${inst && !upd ? 'disabled' : ''}>${inst ? (upd ? 'Update' : 'Installed') : 'Install'}</button></td></tr>`;
      }).join('')}</table>` : '<p class="hint">No published packs yet. Export your parts as a pack (My parts) and open a pull request to <b>library/packs/</b> – see library/packs/README.md.</p>'}`;
    $('#lpImport', m).addEventListener('click', async () => {
      try { const p = await readJsonFile($('#lpFile', m)); if (await installPack(p)) renderPacks(); } catch (e) { C.toast(`Could not read pack: ${esc(e.message)}`, 4000); }
    });
  };
  const renderMine = () => {
    note('Automated review compares each part with its library peers. It catches unit and typing errors – a person still checks the datasheet.');
    const lib = C.lib;
    const rows = C.custom.map((c) => { const p = customPart(c); return { c, p, rv: reviewPart(p, lib) }; });
    body().innerHTML = `<h4>My custom parts</h4>
      ${rows.length ? `<table class="data"><tr><th><input type="checkbox" id="mpAll" checked aria-label="Select all"></th><th>Part</th><th>Category</th><th>Automated review</th></tr>
        ${rows.map(({ p, rv }, i) => `<tr><td><input type="checkbox" data-mp="${i}" checked></td><td><b>${esc(p.model)}</b><div class="muted">${esc(p.brand)} · ${esc(p.id)}</div></td><td>${esc(CATEGORIES[p.cat]?.short || p.cat)}</td>
          <td><div>${stIcon(rv.level)} <b>${esc(rv.summary)}</b></div>${checksHtml(rv)}</td></tr>`).join('')}</table>
      <h4>Export selected as a pack</h4>
      <div class="form-grid tight">
        <label class="fld"><span>Pack id</span><div class="inp"><input id="mpId" value="${esc(slugify((store.profile.name || 'my') + '-parts'))}"></div></label>
        <label class="fld"><span>Pack name</span><div class="inp"><input id="mpName" value="${esc((store.profile.name ? store.profile.name + "'s" : 'My') + ' parts')}"></div></label>
        <label class="fld"><span>Version</span><div class="inp"><input id="mpVer" value="1.0.0"></div></label>
        <label class="fld"><span>Author</span><div class="inp"><input id="mpAuthor" value="${esc(store.profile.name)}"></div></label>
        <label class="fld" style="grid-column:span 2"><span>Description</span><div class="inp"><input id="mpDesc" placeholder="What the parts are, where the data comes from"></div></label>
      </div><div style="display:flex;gap:8px;align-items:center"><button class="btn primary small" id="mpExport">Export pack (.json)</button><span class="muted" id="mpErr"></span></div>
      <p class="hint">To share with everyone: open a pull request adding the file to <b>library/packs/</b>. CI checks structure, seal and the automated review; a maintainer verifies the datasheets in the Review tab.</p>`
        : '<p class="hint">No custom parts yet – add one in the component library (+ Custom part).</p>'}`;
    $('#mpAll', m)?.addEventListener('change', (e) => $$('[data-mp]', m).forEach((x) => { x.checked = e.target.checked; }));
    $('#mpExport', m)?.addEventListener('click', async () => {
      const parts = rows.filter((_, i) => $(`[data-mp="${i}"]`, m).checked).map((x) => x.p);
      setProfileName($('#mpAuthor', m).value);
      const pk = await makePack({ id: $('#mpId', m).value.trim(), name: $('#mpName', m).value.trim(), version: $('#mpVer', m).value.trim(), author: $('#mpAuthor', m).value.trim(), description: $('#mpDesc', m).value.trim(), parts });
      const v = validatePack(pk, LIBRARY);
      if (!v.ok) { $('#mpErr', m).textContent = v.errors.join(' '); return; }
      $('#mpErr', m).textContent = '';
      download(new Blob([JSON.stringify(pk, null, 1)], { type: 'application/json' }), `${pk.pack.id}-${pk.pack.version}.liftcad-pack.json`);
      C.toast(`Exported ${parts.length} part${parts.length !== 1 ? 's' : ''}${v.warnings.length ? ` · ${esc(v.warnings[0])}` : ''}`, 4000);
    });
  };
  const renderReview = () => {
    note('Approving records the reviewer, date and the part\'s sha256 – any later change to the part invalidates the approval.');
    if (!sub) {
      body().innerHTML = `<h4>Review a submitted pack</h4><p class="plat-p">Open a pack file (for example from a pull request). Each part is checked against the library automatically; you then approve or reject it against its datasheet and save the reviewed pack or install the approved parts.</p>
        <div class="form-grid tight"><label class="fld"><span>Reviewer</span><div class="inp"><input id="rvWho" value="${esc(store.profile.name)}" placeholder="your name"></div></label></div>
        <button class="btn primary small" id="rvOpen">Open submission…</button>`;
      $('#rvWho', m).addEventListener('change', (e) => setProfileName(e.target.value));
      $('#rvOpen', m).addEventListener('click', async () => {
        try {
          const p = await readJsonFile($('#lpFile', m));
          const v = validatePack(p, LIBRARY);
          if (p?.format !== PACK_FORMAT) { C.toast('Not a LiftCAD library pack', 4000); return; }
          const integrity = await verifyPack(p);
          const lib = C.lib.filter((x) => !(x.pack && x.pack.id === p.pack?.id));       // compare with the library, not with itself
          const prev = new Map((p.reviews || []).map((r) => [r.partId, r]));
          const parts = await Promise.all((p.parts || []).map(async (part) => {
            const hash = await partHash(part), old = prev.get(part.id);
            return { part, hash, rv: reviewPart(part, lib), decision: old && old.partHash === hash ? old.decision : '', note: old?.note || '' };
          }));
          sub = { p, v, integrity, parts };
          renderReview();
        } catch (e) { C.toast(`Could not read pack: ${esc(e.message)}`, 4000); }
      });
      return;
    }
    const { p, v, integrity, parts } = sub;
    body().innerHTML = `<div class="rv-head"><div><h3>${esc(p.pack?.name)} <span class="muted">v${esc(p.pack?.version)}</span></h3><div class="muted">${esc(p.pack?.id)} · ${esc(p.pack?.author || 'no author')} · ${esc(p.pack?.date || '')} · library ${esc(p.pack?.libraryVersion || '?')} · ${parts.length} parts · ${(p.prices || []).length} prices</div></div>
        <div>${integrity === true ? `${stIcon('ok')} sealed (sha256 matches)` : integrity === false ? `${stIcon('error')} sha256 mismatch – edited after packing` : `${stIcon('info')} not sealed`}</div></div>
      ${v.errors.length || v.warnings.length ? `<ul class="checks">${v.errors.map((x) => `<li>${stIcon('error')}<span>${esc(x)}</span></li>`).join('')}${v.warnings.map((x) => `<li>${stIcon('warn')}<span>${esc(x)}</span></li>`).join('')}</ul>` : `<p class="plat-p">${stIcon('ok')} Structure valid.</p>`}
      ${parts.map((x, i) => `<div class="rv-part"><div class="rv-top"><div><b>${esc(x.part.model)}</b> <span class="muted">${esc(x.part.brand || '')} · ${esc(CATEGORIES[x.part.cat]?.label || x.part.cat)} · ${esc(x.part.id)}</span>
          ${x.part.url ? `<div><a href="${esc(x.part.url)}" target="_blank" rel="noopener noreferrer">Datasheet / product page ↗</a></div>` : ''}</div>
          <div class="rv-dec"><select data-dec="${i}" aria-label="Decision for ${esc(x.part.model)}"><option value="">Pending</option><option value="approved" ${x.decision === 'approved' ? 'selected' : ''}>Approve</option><option value="rejected" ${x.decision === 'rejected' ? 'selected' : ''}>Reject</option></select>
          <input data-note="${i}" placeholder="Reviewer note" value="${esc(x.note)}"></div></div>
          <div>${stIcon(x.rv.level)} <b>${esc(x.rv.summary)}</b> <span class="muted mono">sha256 ${x.hash.slice(0, 12)}…</span></div>${checksHtml(x.rv)}
          <details><summary>All fields</summary><pre class="json">${esc(JSON.stringify(x.part, null, 1))}</pre></details></div>`).join('')}
      <div class="form-grid tight"><label class="fld"><span>Reviewer</span><div class="inp"><input id="rvWho" value="${esc(store.profile.name)}"></div></label></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn small" id="rvClose">Close submission</button><button class="btn small" id="rvAll" title="Parts with review notes still need a decision by hand">Approve parts that pass all checks</button><button class="btn small" id="rvSave">Save reviewed pack…</button><button class="btn small primary" id="rvInstall">Install approved parts</button><span class="muted" id="rvErr"></span></div>`;
    m.querySelectorAll('[data-dec]').forEach((s) => s.addEventListener('change', () => { parts[+s.dataset.dec].decision = s.value; }));
    m.querySelectorAll('[data-note]').forEach((s) => s.addEventListener('input', () => { parts[+s.dataset.note].note = s.value; }));
    $('#rvClose', m).addEventListener('click', () => { sub = null; renderReview(); });
    $('#rvAll', m).addEventListener('click', () => { parts.forEach((x) => { if (x.rv.level === 'ok' && !x.decision) x.decision = 'approved'; }); renderReview(); });
    const reviewed = () => {
      const who = $('#rvWho', m).value.trim();
      if (!who) { $('#rvErr', m).textContent = 'Enter the reviewer name.'; return null; }
      setProfileName(who);
      const keep = (p.reviews || []).filter((r) => !parts.some((x) => x.part.id === r.partId));
      return [...keep, ...parts.filter((x) => x.decision).map((x) => ({ partId: x.part.id, partHash: x.hash, decision: x.decision, reviewer: who, date: today(), note: x.note }))];
    };
    $('#rvSave', m).addEventListener('click', async () => {
      const reviews = reviewed(); if (!reviews) return;
      const pk = await makePack({ ...p.pack, parts: p.parts, prices: p.prices || [], reviews });
      download(new Blob([JSON.stringify(pk, null, 1)], { type: 'application/json' }), `${pk.pack.id}-${pk.pack.version}.liftcad-pack.json`);
      C.toast('Reviewed pack saved – commit it to the pull request');
    });
    $('#rvInstall', m).addEventListener('click', async () => {
      const reviews = reviewed(); if (!reviews) return;
      const ok = parts.filter((x) => x.decision === 'approved');
      if (!ok.length && !(p.prices || []).length) { $('#rvErr', m).textContent = 'No approved parts.'; return; }
      const pk = await makePack({ ...p.pack, parts: ok.map((x) => x.part), prices: p.prices || [], reviews: reviews.filter((r) => r.decision === 'approved' && ok.some((x) => x.part.id === r.partId)) });
      if (await installPack(pk)) { sub = null; setTab('packs'); }
    });
  };
  const renderPrices = () => {
    note('Shop prices change daily and few shops offer an API – update prices you have actually been quoted, and share them as a pack.');
    const lib = C.lib, region = C.design.region;
    const name = (id) => lib.find((p) => p.id === id)?.model || id;
    const packPrices = store.packs.filter((p) => !p.disabled).reduce((n, p) => n + p.prices.length, 0);
    body().innerHTML = `<h4>Exchange rate</h4>
      <p class="plat-p">${fxText()} <button class="btn small" id="fxRef">Refresh</button></p>
      <p class="hint">Regional prices: EU = US price × rate × 1.20 (VAT); North America = US street price (no sales tax); Asia = US price × 0.86 (direct from manufacturer). The library stores prices in USD.</p>
      <h4>My price updates</h4>
      ${store.prices.length ? `<table class="data"><tr><th>Part</th><th class="n">Entered</th><th class="n">USD</th><th class="n">Was (USD)</th><th>Date</th><th>Source</th><th></th></tr>
        ${store.prices.map((x, i) => { const base = LIBRARY.find((p) => p.id === x.id)?.usd; return `<tr><td>${esc(name(x.id))}</td><td class="n">${x.local ? `${x.local.price.toLocaleString('en')} ${esc(x.local.currency)}` : '—'}</td><td class="n">${x.usd.toLocaleString('en')}</td><td class="n">${base != null ? base.toLocaleString('en') : '—'}</td><td>${esc(x.date)}</td><td>${esc(x.source)}${x.by ? `<div class="muted">${esc(x.by)}</div>` : ''}</td><td class="n"><button class="btn small ghost" data-prm="${i}">Remove</button></td></tr>`; }).join('')}</table>
        <div style="margin-top:10px;display:flex;gap:8px;align-items:center"><button class="btn small" id="prExport">Export as price pack…</button><span class="muted">${packPrices ? `${packPrices} more price${packPrices > 1 ? 's come' : ' comes'} from installed packs.` : ''}</span></div>`
        : `<p class="hint">No local price updates. Use “Update price…” in a part's detail in the component library.${packPrices ? ` ${packPrices} price${packPrices > 1 ? 's come' : ' comes'} from installed packs.` : ''}</p>`}
      <p class="hint">Current region: ${esc(REGIONS[region].name)} (${esc(REGIONS[region].currency)}).</p>`;
    $('#fxRef', m).addEventListener('click', async (e) => {
      e.target.disabled = true;
      const fx = await refreshFx(() => C.update({ rebuild3d: false }));
      C.toast(fx ? `Rate updated: 1 USD = ${fx.eurPerUsd.toFixed(4)} EUR (${esc(fx.date)})` : 'Could not reach the rate service – keeping the cached rate', 3500);
      renderPrices();
    });
    m.querySelectorAll('[data-prm]').forEach((b) => b.addEventListener('click', () => { store.prices.splice(+b.dataset.prm, 1); persist('prices'); C.rebuildLib(); renderPrices(); }));
    $('#prExport', m)?.addEventListener('click', async () => {
      const id = slugify(`${store.profile.name || 'my'}-prices-${today()}`);
      const pk = await makePack({ id, name: `Price updates ${today()}${store.profile.name ? ` (${store.profile.name})` : ''}`, version: '1.0.0', author: store.profile.name, description: 'Prices observed in shops or quotes', prices: store.prices.map(({ id: pid, usd, date, source }) => ({ id: pid, usd, date, source })) });
      download(new Blob([JSON.stringify(pk, null, 1)], { type: 'application/json' }), `${id}.liftcad-pack.json`);
    });
  };
  const setTab = (t) => {
    tab = t;
    $$('#lpTabs button', m).forEach((b) => b.classList.toggle('on', b.dataset.t === t));
    ({ packs: renderPacks, mine: renderMine, review: renderReview, prices: renderPrices })[t]();
  };
  $('#lpTabs', m).addEventListener('click', (e) => { const b = e.target.closest('[data-t]'); if (b) setTab(b.dataset.t); });
  m.onclick = async (e) => {
    const t = e.target;
    if (t.dataset.rm != null) {
      const p = store.packs[+t.dataset.rm];
      if (!confirm(`Remove ${p.pack.name}? Designs that use its parts fall back to library parts.`)) return;
      store.packs.splice(+t.dataset.rm, 1); persist('packs'); C.rebuildLib(); renderPacks();
    } else if (t.dataset.exp != null) {
      const { installed, disabled, ...p } = store.packs[+t.dataset.exp];
      download(new Blob([JSON.stringify(p, null, 1)], { type: 'application/json' }), `${p.pack.id}-${p.pack.version}.liftcad-pack.json`);
    } else if (t.dataset.get) {
      t.disabled = true;
      try { const r = await fetch(`library/packs/${t.dataset.get}`, { cache: 'no-store' }); if (!r.ok) throw new Error(`HTTP ${r.status}`); if (await installPack(await r.json())) renderPacks(); else t.disabled = false; }
      catch (err) { C.toast(`Download failed: ${esc(err.message)}`, 4000); t.disabled = false; }
    }
  };
  m.onchange = (e) => {
    const t = e.target;
    if (t.dataset.en != null) { store.packs[+t.dataset.en].disabled = !t.checked; persist('packs'); C.rebuildLib(); }
  };
  setTab(tab);
}
