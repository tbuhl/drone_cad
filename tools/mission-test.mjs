// Plans every mission template with its recommended drone and prints sorties, time allocation and issues.
// Usage: node tools/mission-test.mjs
import { evaluate } from '../js/design.js';
import { LIBRARY } from '../js/data/library.js';
import { TEMPLATES } from '../js/data/templates.js';
import { MISSIONS } from '../js/data/missions.js';
import { planMission } from '../js/mission.js';
for (const ms of MISSIONS) {
  const d = structuredClone(TEMPLATES.find((t) => t.id === ms.drone).design); d.plan = structuredClone(ms.plan);
  const r = evaluate(d, LIBRARY), m = planMission(d, r);
  const { passesLL, ...x } = m.metrics;
  console.log(`\n== ${ms.id} ok=${m.ok} sorties=${m.sorties.length} flight ${(m.flightS/60).toFixed(1)} total ${(m.totalS/60).toFixed(1)} min`);
  console.log(' ', m.allocation.map((a) => `${a.label} ${a.min.toFixed(1)}`).join(' | '));
  console.log(' ', m.sorties.map((s) => `${(s.durS/60).toFixed(1)}m/${s.usedPct.toFixed(0)}%`).join(' '));
  console.log(' ', JSON.stringify(x, (k, v) => typeof v === 'number' ? +v.toFixed(2) : v));
  m.issues.forEach((i) => console.log('  ', i.level, i.msg));
}
