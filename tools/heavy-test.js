// Heavy-lift smoke test: suggestion engine for a large payload.
// Run: node tools/heavy-test.js [payloadKg] [config] [propDiaIn]
import { LIBRARY } from '../js/data/library.js';
import { DEFAULT_DESIGN, cloneDesign } from '../js/design.js';
import { suggestBuilds } from '../js/recommend.js';

const payload = +(process.argv[2] || 500);
const configs = process.argv[3] ? [process.argv[3]] : ['x8', 'octo-x', 'x12', 'x16'];
const dia = process.argv[4] ? +process.argv[4] : null;
for (const cfg of configs) {
  const d = cloneDesign(DEFAULT_DESIGN);
  d.frame.config = cfg; d.mission.payloadKg = payload; d.mission.twReq = +(process.env.TW || 2); d.mission.enduranceMin = +(process.env.ENDU || 10);
  const t0 = performance.now();
  const res = suggestBuilds(d, LIBRARY, { propDiaIn: dia, limit: 5 });
  console.log(`\n${res.config}  payload ${payload} kg  tried ${res.tried}, feasible ${res.feasible}${res.infeasible ? ' (INFEASIBLE – closest)' : ''}  ${(performance.now() - t0).toFixed(0)} ms`);
  for (const b of res.builds) {
    const r = b.r, p = b.design.parts;
    console.log(`  ${p.motor} + ${p.prop} + ${p.esc || '-'} | ${b.design.pack.series}×${b.design.pack.parallel} ${p.battery} (${r.elec.cellsS}S) | arm ${p.arm}`);
    console.log(`     AUW ${r.perf.auw.toFixed(0)} kg  T/W ${r.perf.tw.toFixed(2)}  hover ${(r.perf.hover.tau * 100).toFixed(0)}% ${(r.perf.hoverPowerW / 1000).toFixed(0)} kW  ${r.perf.endurance.minutes.toFixed(1)} min  ${r.perf.gPerW.toFixed(2)} g/W  €${(r.cost / 1000).toFixed(0)}k  SF ${r.struct.sfBend.toFixed(1)}`);
    for (const i of r.issues.filter((i) => i.level !== 'info')) console.log(`     [${i.level}] ${i.msg}`);
  }
}
