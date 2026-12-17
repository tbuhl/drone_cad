// Maintenance plan and total cost of ownership (Phase 6).
// Intervals are typical values for heavy multirotors (est.) – the component
// manufacturers' instructions always take precedence (SORA OSO #03).
import { operations } from './power.js';

export const DEFAULT_OWN = { hoursYear: 300, years: 5, residualPct: 10, insurancePct: 8, labourRate: 60, crewHour: 0 };

// Build the schedule from the evaluated design. Each task: interval (flight
// hours, cycles or months), labour hours per event, parts cost per event (USD).
export function maintenancePlan(d, r) {
  const P = r.P, g = r.geom, eq = r.equip?.items || [], ps = r.power;
  const T = [];
  const task = (group, what, every, unit, labourH = 0, partsUsd = 0, note = '', est = true) => T.push({ group, what, every, unit, labourH, partsUsd, note, est });
  const nMot = P.motor.pairUnit ? g.nRot / 2 : g.nRot;
  task('Every flight', 'Pre-flight: props, arm locks, connectors, pack voltage, parachute pin, firmware/params hash', 1, 'flight', 0, 0, 'checklist, part of the flight time', false);
  task('Every flight', 'Post-flight: motor temperature, vibration/log review flags, airframe damage', 1, 'flight', 0, 0, '', false);
  task('Airframe', 'Torque check of arm clamps, motor mounts and plate fasteners', 25, 'h', 0.5);
  task('Airframe', 'Carbon arms and plates: crack / delamination inspection (tap test)', 100, 'h', 1);
  task('Airframe', 'Landing gear: joints, skids, damping', 50, 'h', 0.3);
  if (!P.motor.integrated) {
    task('Propulsion', `Propellers (${g.nRot}×): leading-edge, root and balance inspection`, 25, 'h', 0.5);
    task('Propulsion', `Propellers (${g.nRot}×): replace (and after any strike)`, 300, 'h', 0.5, (P.prop.usd || 0) * g.nRot);
  } else task('Propulsion', `Integrated propulsion (${nMot}×): blade inspection per manufacturer`, 25, 'h', 0.5);
  task('Propulsion', `Motor bearings (${nMot}×): play / noise check`, 50, 'h', 0.5);
  task('Propulsion', `Motor bearings (${nMot}×): replace`, 500, 'h', 0.5 * nMot, 0.05 * (P.motor.usd || 0) * nMot);
  task('Propulsion', 'ESC / phase wires / power connectors: inspect, re-seat, thermal marks', 50, 'h', 0.5);
  task('Energy', 'Battery: internal resistance & balance check, storage charge when idle > 7 days', 25, 'cycles', 0.3, 0, 'replacement at cycle life is in the operating cost');
  task('Avionics', 'Logs: vibration, current/voltage, EKF and RC/C2 link quality review', 25, 'h', 0.5, 0, '', false);
  task('Avionics', 'Calibration: compass, IMU, ESC/throttle range; failsafe functional test', 12, 'months', 2);
  if (eq.some((e) => e.kind === 'chute')) {
    const c = eq.find((e) => e.kind === 'chute');
    task('Safety', `Parachute (${c.model}): repack & trigger test`, 12, 'months', 1, 0.08 * (c.usd || 0), 'interval per manufacturer');
  }
  if (eq.some((e) => e.kind === 'spray')) task('Payload', 'Spray system: nozzles, pump, filters, flow calibration', 25, 'h', 1, 60);
  if (ps?.type === 'hybrid') task('Power source', `${ps.unit.model}: service (filters, plugs/igniter, fuel lines)`, 25, 'h', 1, 0.01 * (ps.unit.usd || 0), `overhaul at TBO ${ps.unit.tboH} h is in the operating cost`);
  if (ps?.type === 'fuelcell') {
    task('Power source', `${ps.unit.model}: air filter, purge valve, leak check`, 50, 'h', 0.5, 40);
    task('Power source', 'H₂ cylinders: periodic requalification (est.; per cylinder standard and national rules)', 60, 'months', 1, 150 * (ps.tanks || 1));
  }
  if (ps?.type === 'tether') task('Power source', 'Tether cable & winch: inspection of jacket, connectors, slip ring', 50, 'h', 0.5);
  task('Annual', 'Annual inspection: teardown, structural check, conformity with the configuration record (OSO #07)', 12, 'months', 8);
  return T;
}

// Cost of ownership per flight hour, per year and over the service life.
// toLocal: USD → region currency (BOM convention); energy prices in ops are local.
export function ownership(d, r, toLocal = (v) => v) {
  const own = { ...DEFAULT_OWN, ...(d.comp?.own || {}) };
  const plan = maintenancePlan(d, r);
  const ops = operations(d, r, toLocal);
  const H = Math.max(1, own.hoursYear);
  const flightMin = r.perf.endurance.continuous ? 60 : Math.max(1, r.perf.endurance.minutes);
  const perHour = (t) => {
    if (t.unit === 'h') return 1 / t.every;
    if (t.unit === 'months') return 12 / t.every / H;
    if (t.unit === 'cycles') return 60 / flightMin / t.every;
    return 0;
  };
  let labourH = 0, partsPerH = 0;
  for (const t of plan) { const k = perHour(t); labourH += t.labourH * k; partsPerH += toLocal(t.partsUsd) * k; }
  const hull = r.cost;
  const lines = [
    { k: 'Depreciation', v: (hull * (1 - own.residualPct / 100)) / (own.years * H) },
    { k: 'Insurance (hull + liability, est.)', v: (hull * own.insurancePct / 100) / H },
    { k: 'Energy & source / battery wear', v: ops.perHour },
    { k: 'Maintenance parts', v: partsPerH },
    { k: `Maintenance labour (${labourH.toFixed(2)} h per flight hour)`, v: labourH * own.labourRate },
  ];
  if (own.crewHour > 0) lines.push({ k: 'Crew', v: own.crewHour });
  const total = lines.reduce((s, l) => s + l.v, 0);
  return { own, plan, ops, lines, perHour: total, perYear: total * H, life: total * H * own.years, hull, labourH, partsPerH, perTask: perHour };
}
