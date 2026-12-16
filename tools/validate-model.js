// Cross-checks the propulsion model against published datasheet figures.
// Run: node tools/validate-model.js
import { LIBRARY, byId, byCat } from '../js/data/library.js';
import { G0, airDensity, propCoeffs, propThrust, propTorque, motorOperatingPoint, solveThrottleForThrust, limitsFor } from '../js/physics.js';
import { motorModel, evaluate, DEFAULT_DESIGN } from '../js/design.js';

const rho = airDensity(0, 15);
// Published efficiency points: [motorId, thrust per rotor kg, volts, expected g/W range]
const refs = [
  ['hw-x9plus', 12, 50, [7.4, 8.1]],
  ['hw-x11plus', 16.5, 50, [7.4, 8.0]],
  ['hw-x13-g2', 27, 66, [7.5, 7.5]],
  ['tm-mn1005-kv90', 3, 44.4, [11.5, 11.5]],
];
console.log('Motor calibration (effective R incl. ESC; loaded/no-load rpm at max):');
for (const m of byCat(LIBRARY, 'motor')) {
  const cal = motorModel(m, LIBRARY);
  const pc = propCoeffs(byId(LIBRARY, m.refProp));
  const op = motorOperatingPoint(cal, pc, rho, m.refV, limitsFor(m, pc));
  console.log(`  ${m.model.padEnd(30)} KV ${String(cal.kv).padStart(4)}${cal.kvEstimated ? '*' : ' '} R ${(cal.R * 1000).toFixed(0).padStart(4)} mΩ  max ${(op.thrustN / G0).toFixed(1).padStart(5)} kg  ${op.I.toFixed(0).padStart(4)} A  ${(op.elecW / 1000).toFixed(2)} kW  rpm ${op.rpm.toFixed(0)} (${(op.rpm / (cal.kv * m.refV) * 100).toFixed(0)}%) ${cal.calibrated ? '' : 'UNCALIBRATED'}${op.limitedBy ? ' [' + op.limitedBy + '-limited]' : ''}`);
}
console.log('\nMejzlik datasheet fits (ρ 1.225, at the rpm limit):');
for (const p of byCat(LIBRARY, 'prop').filter((p) => p.poly)) {
  const pc = propCoeffs(p), n = p.rpmLimit / 60;
  const poly = (c, x) => c[0] * x * x + c[1] * x + c[2];
  const tSheet = poly(p.poly.T, p.rpmLimit) / G0, qSheet = poly(p.poly.Q, p.rpmLimit);
  console.log(`  ${p.model.padEnd(26)} Ct ${pc.ct.toFixed(4)} Cp ${pc.cp.toFixed(4)} FM ${pc.fm.toFixed(2)}  T ${(propThrust(pc, 1.225, n) / G0).toFixed(1)} kg (sheet poly ${tSheet.toFixed(1)}, table max ${p.maxThrustKg})  Q ${propTorque(pc, 1.225, n).toFixed(1)} N·m (sheet ${qSheet.toFixed(1)})`);
}
console.log('\nEfficiency vs datasheet:');
for (const [id, kg, V, [lo, hi]] of refs) {
  const m = byId(LIBRARY, id), cal = motorModel(m, LIBRARY), pc = propCoeffs(byId(LIBRARY, m.refProp));
  const sys = { motor: cal, pc, rho, n: 1, thrustFactor: 1, batt: { Rpack: 0 }, avionicsW: 0 };
  const st = solveThrottleForThrust(sys, kg * G0, V);
  const gw = (kg * 1000) / st.batteryW;
  console.log(`  ${m.model.padEnd(30)} ${kg} kg: ${gw.toFixed(2)} g/W (datasheet ${lo}–${hi}) throttle ${(st.tau * 100).toFixed(0)}%`);
}
const t0 = performance.now();
const r = evaluate(DEFAULT_DESIGN, LIBRARY);
console.log(`\nDefault design: AUW ${r.perf.auw.toFixed(1)} kg, T/W ${r.perf.tw.toFixed(2)}, hover ${(r.perf.hover.tau * 100).toFixed(0)}% ${(r.perf.hoverPowerW / 1000).toFixed(2)} kW, ${r.perf.endurance.minutes.toFixed(1)} min, cost ${r.cost.toFixed(0)}, SF ${r.struct.sfBend.toFixed(2)}, defl ${(r.struct.defl * 1000).toFixed(1)} mm, fn ${r.struct.fn.toFixed(1)} Hz / 1P ${r.struct.f1P.toFixed(1)} Hz  (${(performance.now() - t0).toFixed(0)} ms)`);
for (const i of r.issues) console.log(`  [${i.level}] ${i.slot}: ${i.msg}`);
console.log('Mass:', Object.fromEntries(Object.entries(r.mass).map(([k, v]) => [k, +v.toFixed(2)])));
