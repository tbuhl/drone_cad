// Alternative power (Phase 4): hybrid gensets, hydrogen fuel cells and
// tethered power, plus battery turnaround and cost per flight hour.
//
// The selected battery stays on board in every architecture: it sets the bus
// voltage, covers peaks above the source's continuous rating and is the
// reserve for landing if the source stops. The source adds mass and delivers
// continuous electrical power from a fuel/hydrogen store (or the ground).

import { byId } from './data/library.js';

export const POWER_TYPES = {
  battery: { label: 'Battery', short: 'Battery' },
  hybrid: { label: 'Hybrid genset', short: 'Hybrid' },
  fuelcell: { label: 'Hydrogen fuel cell', short: 'H₂ fuel cell' },
  tether: { label: 'Tethered power', short: 'Tether' },
};
export const DEFAULT_POWER = { type: 'battery', genset: null, gensets: 1, fuelL: 5, fuelcell: null, fuelcells: 1, tank: null, tanks: 1, tether: null, tetherM: 100 };
export const DEFAULT_OPS = { packSets: 3, chargerKw: 0, swapMin: 3, refuelMin: 6, shiftH: 8, elecPrice: 0.25, fuelPrice: 1.85, jetPrice: 1.6, h2Price: 15 };

const FUEL = { gasoline: { rho: 0.74, label: 'gasoline (2-stroke mix)' }, jet: { rho: 0.80, label: 'Jet-A / kerosene' } };
const H2_LHV_WH = 33330;                        // Wh/kg
const CYCLES = { lipo: 300, liion: 600, semisolid: 1000 };   // to 80 % capacity, est.
const TETHER_DISPLAY_MIN = 24 * 60;             // tethered hover shown as ≥ 24 h

// Real-gas hydrogen density at 15 °C: ρ = P/(Z·R·T), Z ≈ 1 + 6.3e-4·P[bar].
export function h2Density(bar) { return (bar * 1e5) / ((1 + 6.3e-4 * bar) * 4124.2 * 288.15); }
export function tankH2Kg(t) { return t.h2G != null ? t.h2G / 1000 : h2Density(t.bar) * t.L / 1000; }

/* ------------------------------------------------------------- hardware */
// Mass and capability of the power system on board (independent of hover).
// busV: nominal bus voltage of the battery (for converter sizing).
export function powerSystem(d, lib, busV) {
  const cfg = { ...DEFAULT_POWER, ...(d.power || {}) };
  const out = { type: cfg.type, cfg, items: [], massKg: 0, fuelKg: 0, contW: Infinity, energyWh: 0, notes: [], issues: [], est: false, unit: null };
  if (cfg.type === 'battery') return out;
  const addItem = (name, kg, extra = {}) => { out.items.push({ name, kg, ...extra }); out.massKg += kg; };
  let outV = null;
  if (cfg.type === 'hybrid') {
    const g = byId(lib, cfg.genset) || lib.find((x) => x.cat === 'genset');
    const n = Math.max(1, cfg.gensets | 0);
    const fuel = FUEL[g.fuel] || FUEL.gasoline;
    const fuelL = Math.max(0, +cfg.fuelL || 0);
    out.unit = g; out.count = n; out.fuel = g.fuel; out.fuelL = fuelL;
    addItem(`${g.model}`, n * g.massG / 1000, { item: g, qty: n });
    addItem(`Fuel tank ${fuelL.toFixed(1)} L + lines`, 0.15 + 0.12 * fuelL, { est: true });
    out.fuelKg = fuelL * fuel.rho;
    out.contW = n * g.contW;
    out.peakW = n * (g.peakW || g.contW);
    // electrical energy from the fuel (95 % usable)
    out.energyWh = (0.95 * out.fuelKg * 1000 / g.sfc) * 1000;
    out.sfc = g.sfc; out.fuelLabel = fuel.label;
    outV = g.outV;
    out.est = (g.est || []).includes('sfc');
  } else if (cfg.type === 'fuelcell') {
    const f = byId(lib, cfg.fuelcell) || lib.find((x) => x.cat === 'fuelcell');
    const n = Math.max(1, cfg.fuelcells | 0);
    out.unit = f; out.count = n;
    addItem(f.model, n * f.massG / 1000, { item: f, qty: n });
    if (f.regG) addItem('Pressure regulator + lines', n * f.regG / 1000);
    let h2 = 0;
    if (f.tankIncl) h2 += n * (f.tankIncl.h2G ?? h2Density(f.tankIncl.bar) * f.tankIncl.L) / 1000;
    const t = byId(lib, cfg.tank);
    const nt = f.tankIncl && !t ? 0 : Math.max(0, cfg.tanks | 0);
    if (t && nt > 0) { addItem(`${t.model}`, nt * t.massG / 1000, { item: t, qty: nt }); h2 += nt * tankH2Kg(t); out.tank = t; out.tanks = nt; }
    if (h2 <= 0) out.issues.push(['error', 'No hydrogen on board: add a cylinder.']);
    out.fuelKg = h2;
    out.h2Kg = h2;
    out.contW = n * f.contW;
    out.peakW = n * (f.peakW || f.contW);
    out.eff = f.eff;
    // 92 % usable (residual pressure ≈ 20–30 bar), net system efficiency eff (LHV)
    out.energyWh = 0.92 * h2 * H2_LHV_WH * f.eff;
    outV = f.outV;
    out.est = true;
  } else if (cfg.type === 'tether') {
    const t = byId(lib, cfg.tether) || lib.find((x) => x.cat === 'tether');
    const L = Math.max(5, +cfg.tetherM || 100);
    out.unit = t; out.count = 1; out.tetherM = L;
    addItem(`${t.model} – air module`, t.airG / 1000, { item: t, qty: 1 });
    // The drone lifts the deployed cable (near-vertical catenary ≈ its full length).
    addItem(`Tether cable ${L.toFixed(0)} m (lifted)`, t.cableGpm * L / 1000);
    out.contW = t.contW * (t.eff || 0.92);
    out.peakW = out.contW;
    out.energyWh = Infinity;
    out.groundKg = t.groundKg;
    outV = t.outV;
    if (L > t.maxLenM) out.issues.push(['error', `Tether ${L.toFixed(0)} m exceeds the system's ${t.maxLenM} m`]);
    out.est = (t.est || []).includes('airG');
  }
  // DC/DC converter if the source output is far from the battery bus voltage.
  if (outV && busV && (busV < outV[0] * 0.85 || busV > outV[1] * 1.15)) {
    const kw = Math.min(out.contW, 1e6) / 1000;
    addItem(`DC/DC converter ${outV[0]}–${outV[1]} V → ${busV.toFixed(0)} V bus`, 0.12 * kw + 0.2, { est: true });
    out.converter = { kw, eff: 0.96 };
    out.contW *= 0.96; out.energyWh *= 0.96;
    out.notes.push(`Source output ${outV[0]}–${outV[1]} V differs from the ${busV.toFixed(0)} V bus: a DC/DC converter (≈ 0.12 kg/kW, 96 %) is included (est.).`);
  }
  return out;
}

/* ------------------------------------------------------------ endurance */
// Hover endurance with the source: P = electrical bus power demand (W),
// batt = battery-only hover endurance { minutes, energyWh } (the usable pack).
export function sourceEndurance(ps, P, batt) {
  if (!ps || ps.type === 'battery') return { minutes: batt.minutes, energyWh: batt.energyWh, limit: 'battery' };
  const battWh = batt.energyWh || 0;
  const cap = ps.contW;
  if (P <= cap) {
    if (ps.type === 'tether') return { minutes: TETHER_DISPLAY_MIN, energyWh: Infinity, limit: 'tether', reserveMin: batt.minutes, continuous: true };
    const min = (ps.energyWh / P) * 60;
    return { minutes: min, energyWh: ps.energyWh, limit: 'fuel', reserveMin: batt.minutes };
  }
  // Demand above the continuous rating: the pack supplies the deficit.
  const tBuf = battWh / (P - cap) * 60;
  const tFuel = ps.type === 'tether' ? Infinity : (ps.energyWh / cap) * 60;
  const min = Math.min(tBuf, tFuel);
  return { minutes: min, energyWh: (min / 60) * P, limit: tBuf < tFuel ? 'buffer' : 'fuel', reserveMin: 0, deficitW: P - cap };
}

/* --------------------------------------------- turnaround & operating cost */
// Cost per flight hour and achievable flight hours per shift.
// toLocal converts a USD list price to the region's currency (as in the BOM);
// energy prices in ops are already local.
export function operations(d, r, toLocal = (usd) => usd) {
  const ops = { ...DEFAULT_OPS, ...(d.ops || {}) };
  const ps = r.power, P = r.perf.hoverPowerW, flightMin = Math.min(r.perf.endurance.minutes, ps?.type === 'tether' ? 60 : Infinity);
  const B = r.P.battery, packs = r.elec.series * r.elec.parallel;
  const packCost = packs * toLocal(B.usd || 0);
  const packWh = r.elec.energyWh;
  const cycles = B.cycles || CYCLES[B.chem] || 400;
  const flightH = flightMin / 60;
  const lines = [];
  let turnMin = 0, turnLabel = '', setsForContinuous = null, chargeMin = null;
  const chargerKw = ops.chargerKw > 0 ? ops.chargerKw : Math.max(0.5, packWh / 1000 * 1.0);      // 1C default
  if (!ps || ps.type === 'battery') {
    // charge: energy at 92 % efficiency, plus ≈ 15 % CV tail
    chargeMin = ((packWh * d.mission.dod) / (chargerKw * 1000 * 0.92)) * 60 * 1.15;
    turnMin = ops.swapMin; turnLabel = 'battery swap';
    setsForContinuous = 1 + Math.ceil(chargeMin / (r.perf.endurance.minutes + ops.swapMin));
    const elec = (P / 1000) * (1 / 0.92) * ops.elecPrice;                         // €/h
    lines.push({ k: 'Electricity', v: elec });
    lines.push({ k: `Battery wear (${cycles} cycles est.)`, v: packCost / cycles / Math.max(0.05, flightH) });
  } else if (ps.type === 'hybrid') {
    const price = ps.fuel === 'jet' ? ops.jetPrice : ops.fuelPrice;
    const lph = (P / 1000) * ps.sfc / 1000 / (FUEL[ps.fuel]?.rho || 0.74) / (ps.converter ? 0.96 : 1);
    lines.push({ k: `Fuel (${lph.toFixed(2)} L/h)`, v: lph * price });
    const unit = ps.unit;
    lines.push({ k: `Genset overhaul (TBO ${unit.tboH} h est.)`, v: ps.count * 0.35 * toLocal(unit.usd || 0) / (unit.tboH || 300) });
    lines.push({ k: 'Buffer-pack wear', v: packCost / (cycles * 3) });                // shallow buffer cycling
    turnMin = ops.refuelMin; turnLabel = 'refuel';
  } else if (ps.type === 'fuelcell') {
    const kgph = (P / 1000) / (H2_LHV_WH / 1000 * ps.eff) / (ps.converter ? 0.96 : 1);
    lines.push({ k: `Hydrogen (${(kgph * 1000).toFixed(0)} g/h)`, v: kgph * ops.h2Price });
    lines.push({ k: `Stack life (${ps.unit.lifeH} h est.)`, v: ps.count * 0.5 * toLocal(ps.unit.usd || 0) / (ps.unit.lifeH || 2000) });
    lines.push({ k: 'Buffer-pack wear', v: packCost / (cycles * 3) });
    turnMin = ops.refuelMin; turnLabel = 'cylinder swap';
  } else if (ps.type === 'tether') {
    lines.push({ k: 'Electricity (ground supply)', v: (P / 1000) / (ps.unit.eff || 0.92) / 0.95 * ops.elecPrice });
    lines.push({ k: 'Tether cable wear (est. 1000 h)', v: 0.15 * toLocal(ps.unit.usd || 0) / 1000 });
    turnLabel = 'none (continuous)';
  }
  const perHour = lines.reduce((s, l) => s + l.v, 0);
  // Flight hours per shift
  const shiftMin = ops.shiftH * 60;
  let airMinPerShift;
  if (ps?.type === 'tether') airMinPerShift = shiftMin;
  else if (!ps || ps.type === 'battery') {
    const f = r.perf.endurance.minutes;
    const rate = Math.min(1 / (f + ops.swapMin), ops.packSets / (f + ops.swapMin + chargeMin));
    airMinPerShift = shiftMin * f * rate;
  } else airMinPerShift = shiftMin * r.perf.endurance.minutes / (r.perf.endurance.minutes + turnMin);
  return {
    ops, lines, perHour, turnMin, turnLabel, chargeMin, chargerKw, setsForContinuous, cycles, packCost, packWh,
    airHoursPerShift: airMinPerShift / 60, utilisation: airMinPerShift / shiftMin,
  };
}
