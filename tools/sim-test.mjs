// Gust-dynamics regression: runs every template through the scenarios and
// prints the key metrics. `node tools/sim-test.mjs [templateId]`
import { LIBRARY } from '../js/data/library.js';
import { TEMPLATES } from '../js/data/templates.js';
import { DEFAULT_DESIGN, cloneDesign, evaluate } from '../js/design.js';
import { simulate } from '../js/sim.js';

const only = process.argv[2];
const cases = [
  { name: 'calm (equilibrium)', p: { scenario: 'gust', amp: 0, windMs: 0 } },
  { name: 'steady 8 m/s', p: { scenario: 'gust', amp: 0, windMs: 8 } },
  { name: 'gust +8 h', p: { scenario: 'gust', amp: 8, dur: 3 } },
  { name: 'gust +6 v', p: { scenario: 'gust', amp: 6, dir: 'v', dur: 2 } },
  { name: 'gust roll', p: { scenario: 'gust', amp: 8, axis: 'roll' } },
  { name: 'turbulence 25%', p: { scenario: 'turb', windMs: 8, ti: 25 } },
  { name: 'step +6', p: { scenario: 'step', amp: 6 } },
  { name: 'motor out', p: { scenario: 'motor' } },
];
const designs = [{ id: 'default', design: cloneDesign(DEFAULT_DESIGN) }, ...TEMPLATES];
let bad = 0;
for (const tpl of designs) {
  if (only && tpl.id !== only) continue;
  const d = cloneDesign(tpl.design);
  const r = evaluate(d, LIBRARY);
  for (const c of cases) {
    const t0 = performance.now();
    const s = simulate(d, r, { duration: 25, ...c.p });
    const ms = performance.now() - t0;
    if (!s.ok) { console.log(tpl.id, c.name, s.error); bad++; continue; }
    const m = s.metrics, M = s.model;
    if (c.name.startsWith('calm') && (m.maxErr > 0.02 || m.maxTilt > 0.5)) { bad++; console.log('  !! not in equilibrium'); }
    console.log(`${tpl.id.padEnd(13)} ${c.name.padEnd(18)} ${s.verdict.padEnd(4)} err ${m.maxErr.toFixed(2)} m  tilt ${m.maxTilt.toFixed(1)}° (trim ${m.trimTilt.toFixed(1)})  use ${(m.peakUse * 100).toFixed(0)}%  sat ${m.satTime.toFixed(2)}s` +
      (M.sling ? `  swing ${m.maxSwing.toFixed(1)}°  T ${m.tensionMin.toFixed(2)}–${m.tensionMax.toFixed(2)}` : '') +
      `  rec ${m.recovery == null ? '–' : m.recovery.toFixed(1) + 's'}  τm ${M.tauM.toFixed(3)}  ωa ${M.wa.toFixed(1)}  ${ms.toFixed(0)} ms`);
  }
}
if (bad) { console.log(`\n${bad} problem(s)`); process.exit(1); }
