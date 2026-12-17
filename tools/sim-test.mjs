// Load-case dynamics regression: runs every template through every load case
// and the classic wind cases, prints the key results and checks invariants.
// `node tools/sim-test.mjs [templateId]`
import { LIBRARY } from '../js/data/library.js';
import { TEMPLATES } from '../js/data/templates.js';
import { DEFAULT_DESIGN, cloneDesign, evaluate } from '../js/design.js';
import { simulate, CASE_ORDER, caseApplies } from '../js/sim.js';

const only = process.argv[2];
const windCases = [
  { name: 'calm (equilibrium)', p: { scenario: 'gust', amp: 0, windMs: 0 } },
  { name: 'steady 8 m/s', p: { scenario: 'gust', amp: 0, windMs: 8 } },
  { name: 'gust +8 h', p: { scenario: 'gust', amp: 8, dur: 3 } },
  { name: 'gust +6 v', p: { scenario: 'gust', amp: 6, dir: 'v', dur: 2 } },
  { name: 'gust roll', p: { scenario: 'gust', amp: 8, axis: 'roll' } },
  { name: 'turbulence 25%', p: { scenario: 'turb', windMs: 8, ti: 25 } },
  { name: 'step +6', p: { scenario: 'step', amp: 6 } },
];
const designs = [{ id: 'default', design: cloneDesign(DEFAULT_DESIGN) }, ...TEMPLATES];
let bad = 0, runs = 0, ms = 0;
const fail = (msg) => { bad++; console.log('  !! ' + msg); };
const tally = {};
for (const tpl of designs) {
  if (only && tpl.id !== only) continue;
  const d = cloneDesign(tpl.design);
  const r = evaluate(d, LIBRARY);
  const run = (p) => { const t0 = performance.now(); const s = simulate(d, r, { duration: 25, ...p }); ms += performance.now() - t0; runs++; return s; };
  for (const c of windCases) {
    const s = run(c.p);
    if (!s.ok) { fail(`${tpl.id} ${c.name}: ${s.error}`); continue; }
    const m = s.metrics;
    if (c.name.startsWith('calm') && (m.maxErr > 0.02 || m.maxTilt > 0.5)) fail(`${tpl.id} not in equilibrium (err ${m.maxErr.toFixed(3)} m, tilt ${m.maxTilt.toFixed(2)}°)`);
    if (c.name.startsWith('steady') && m.maxErr > 0.05) fail(`${tpl.id} not in equilibrium in steady wind (err ${m.maxErr.toFixed(3)} m)`);
    if (!only) continue;
    console.log(`${tpl.id.padEnd(13)} ${c.name.padEnd(18)} ${s.verdict.padEnd(4)} ${s.summary}`);
  }
  const row = [];
  for (const id of CASE_ORDER) {
    const app = caseApplies(id, r, { slingM: 5 });
    const s = run({ scenario: id });
    if (!s.ok) { row.push('-'); if (app.ok) fail(`${tpl.id} ${id}: ${s.error}`); continue; }
    const m = s.metrics;
    row.push({ pass: '.', warn: 'w', fail: 'F' }[s.verdict]);
    tally[id] = tally[id] || { pass: 0, warn: 0, fail: 0 }; tally[id][s.verdict]++;
    if (s.rec.t.some((t, i) => !Number.isFinite(s.rec.z[i]))) fail(`${tpl.id} ${id}: non-finite state`);
    // physics invariants
    if (id === 'takeoff' && !m.crashed) {
      if (m.tLift == null) fail(`${tpl.id} take-off: no lift-off`);
      else if (!(m.liftGE > 1.02 && m.liftGE < 1.4)) fail(`${tpl.id} take-off: ground-effect factor at lift-off ${m.liftGE}`);
    }
    if (id === 'landing' && !m.crashed) {
      if (m.vTouch == null) fail(`${tpl.id} landing: no touchdown`);
      else if (m.vTouch > s.params.landSpeed + 0.1) fail(`${tpl.id} landing: touchdown ${m.vTouch.toFixed(2)} m/s faster than the landing speed`);
      if (m.tLanded == null) fail(`${tpl.id} landing: land detector did not trigger`);
    }
    if (id === 'hardland' && !m.crashed && Math.abs(m.vTouch - s.params.tdSpeed) > 0.08) fail(`${tpl.id} hard landing: touchdown ${m.vTouch?.toFixed(2)} m/s`);
    if (id === 'climb' && !(m.tauMin < 0.97)) fail(`${tpl.id} climb: no climb-inflow thrust loss (τ ${m.tauMin})`);
    if (id === 'pickup' && !m.crashed && !m.payLifted) fail(`${tpl.id} pick-up: payload not lifted`);
    if (only) {
      console.log(`${tpl.id.padEnd(13)} ${id.padEnd(18)} ${s.verdict.padEnd(4)} ${s.summary}`);
      for (const k of s.checks) if (k.level !== 'pass') console.log(`${' '.repeat(33)}${k.level}: ${k.msg}`);
    }
  }
  if (!only) console.log(`${tpl.id.padEnd(15)} ${row.join(' ')}`);
}
// ground-effect switch: the lift-off thrust must rise when ground effect is off
{
  const d = cloneDesign(DEFAULT_DESIGN), r = evaluate(d, LIBRARY);
  const on = simulate(d, r, { scenario: 'takeoff', windMs: 0 }), off = simulate(d, r, { scenario: 'takeoff', windMs: 0, geModel: 'off' });
  if (!(off.metrics.liftGE === 1 && on.metrics.liftUse < off.metrics.liftUse)) fail(`ground-effect switch: lift-off at ${on.metrics.liftUse} (on) vs ${off.metrics.liftUse} (off)`);
  const land = simulate(d, r, { scenario: 'landing', windMs: 0 }), landOff = simulate(d, r, { scenario: 'landing', windMs: 0, geModel: 'off' });
  console.log(`\nground cushion: lift-off at ${(on.metrics.liftUse * 100).toFixed(1)} % thrust with ground effect, ${(off.metrics.liftUse * 100).toFixed(1)} % without; touchdown ${land.metrics.vTouch.toFixed(2)} vs ${landOff.metrics.vTouch.toFixed(2)} m/s`);
  if (!(land.metrics.vTouch < landOff.metrics.vTouch)) fail('ground cushion does not slow the touchdown');
}
if (!only) console.log(`\ncases: ${CASE_ORDER.join(' ')}\n${Object.entries(tally).map(([k, v]) => `${k} ${v.pass}/${v.warn}/${v.fail}`).join(' · ')} (pass/warn/fail)`);
console.log(`${runs} runs, ${(ms / runs).toFixed(0)} ms each`);
if (bad) { console.log(`\n${bad} problem(s)`); process.exit(1); }
