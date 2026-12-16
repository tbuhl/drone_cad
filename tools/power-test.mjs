// Alternative-power smoke test: `node tools/power-test.mjs [templateId]`
import { LIBRARY } from '../js/data/library.js';
import { TEMPLATES } from '../js/data/templates.js';
import { cloneDesign, evaluate } from '../js/design.js';
import { operations } from '../js/power.js';
import { regionalPrice } from '../js/data/vendors.js';

const id = process.argv[2] || 'wind-inspect';
const base = TEMPLATES.find((t) => t.id === id).design;
const cases = [
  ['battery', { type: 'battery' }],
  ['hybrid GH-02 5 L', { type: 'hybrid', genset: 'gen-lowental-gh02', fuelL: 5 }],
  ['hybrid HYBRiX 5 L', { type: 'hybrid', genset: 'gen-quaternium-hybrix', fuelL: 5 }],
  ['FC IE-SOAR 2.4 + 9.3 L', { type: 'fuelcell', fuelcell: 'fc-ie-soar-24', tank: 'h2-ie-93-350', tanks: 1 }],
  ['FC Doosan DP30', { type: 'fuelcell', fuelcell: 'fc-doosan-dp30', tank: null, tanks: 0 }],
  ['tether 3 kW 100 m', { type: 'tether', tether: 'teth-rosefinch-3', tetherM: 100 }],
  ['tether 12 kW 100 m', { type: 'tether', tether: 'teth-rosefinch-12', tetherM: 100 }],
];
for (const [name, power] of cases) {
  const d = cloneDesign(base); d.power = { ...d.power, ...power };
  const r = evaluate(d, LIBRARY);
  if (!r.ok) { console.log(name, 'not ok'); continue; }
  const o = operations(d, r, (u) => regionalPrice(u, d.region));
  const e = r.perf.endurance;
  console.log(`${name.padEnd(24)} AUW ${r.perf.auw.toFixed(1)} kg  hover ${(r.perf.hoverPowerW / 1000).toFixed(2)} kW  src ${r.power.contW === Infinity ? '—' : (r.power.contW / 1000).toFixed(2) + ' kW'}  endurance ${e.minutes.toFixed(0)} min (${e.limit})  reserve ${e.battery.minutes.toFixed(1)} min  T/W ${r.perf.tw.toFixed(2)}  cost/h ${o.perHour.toFixed(1)}  air h/shift ${o.airHoursPerShift.toFixed(1)}  ${r.status}  mp ${r.mp.total.toFixed(1)}`);
  for (const i of r.issues.filter((i) => i.slot === 'power' || i.level === 'error' || (i.level !== 'info' && i.slot === 'battery'))) console.log('     ', i.level, i.msg);
}
