// Design evaluation: geometry → masses → performance → structure → checks → BOM.
import {
  G0, IN, airDensity, speedOfSound, propCoeffs, calibrateMotor, cellOCV, NOMINAL_CELL_V,
  systemAtThrottle, solveThrottleForThrust, hoverEndurance, idealPower, limitsFor, forwardFlightModel,
} from './physics.js';
import { byId, CONFIGS, MATERIALS } from './data/library.js';
import { regionalPrice, vendorLinks } from './data/vendors.js';
import { massProperties, thermalAnalysis, noiseDrivers, DEFAULT_LAYOUT } from './engineering.js';
import { powerSystem, sourceEndurance, DEFAULT_POWER, DEFAULT_OPS } from './power.js';

export const DEFAULT_DESIGN = {
  name: 'Heavy-lift quad',
  region: 'eu',
  templateId: null,
  mission: { payloadKg: 10, enduranceMin: 20, altM: 200, tempC: 20, twReq: 2.0, dod: 0.8, avionicsW: 40, cruiseMs: 10 },
  frame: { config: 'quad-x', clearance: 0.12, propDiaIn: 36 },
  parts: {
    motor: 'hw-x9plus', prop: 'hw-3611', esc: null, battery: 'tattu-12s-22000-25c', arm: 'rd-40x37-rw',
    plate: 'cf-sheet-3', gear: 'lg-medium', fc: 'holybro-6x', gps: 'cube-here4', link: 'rfd868x', power: 'pm-400-28s',
  },
  equip: [],
  plan: null,
  pack: { series: 1, parallel: 2 },
  advanced: { installedFactor: 0.95, coaxFactor: 0.86, hwAllowance: 0.05, mixedFlightFactor: 0.85, dragAreaM2: 0 },
  layout: { ...DEFAULT_LAYOUT },
  calib: null,
  power: { ...DEFAULT_POWER },
  ops: { ...DEFAULT_OPS },
};

const calCache = new Map();
export function motorModel(motor, lib) {
  const key = motor.id + '|' + motor.refV + '|' + motor.maxThrustKg + '|' + motor.kv;
  if (!calCache.has(key)) {
    const cal = calibrateMotor(motor, byId(lib, motor.refProp));
    // Motors specified by electrical data get their max thrust from the model.
    if (motor.maxThrustKg == null) { motor.maxThrustKg = Math.round(cal.modelMaxThrustKg * 10) / 10; motor.maxThrustModelled = true; }
    calCache.set(key, cal);
  }
  return calCache.get(key);
}

// Copper wire: conservative continuous rating for silicone wire in free air.
const AWG = [
  { awg: '12', amps: 45, gPerM: 38, usdPerM: 3 },
  { awg: '10', amps: 65, gPerM: 58, usdPerM: 4 },
  { awg: '8', amps: 95, gPerM: 92, usdPerM: 6 },
  { awg: '6', amps: 135, gPerM: 140, usdPerM: 9 },
  { awg: '4', amps: 190, gPerM: 220, usdPerM: 14 },
  { awg: '2', amps: 260, gPerM: 340, usdPerM: 22 },
  { awg: '1/0', amps: 350, gPerM: 540, usdPerM: 34 },
];
function pickWire(amps) {
  for (const w of AWG) if (w.amps >= amps) return { ...w, runs: 1 };
  const big = AWG[AWG.length - 1];
  return { ...big, runs: Math.ceil(amps / big.amps) };
}

export function resolveParts(d, lib) {
  const p = {};
  for (const [slot, id] of Object.entries(d.parts)) p[slot] = id ? byId(lib, id) : null;
  if (p.motor?.integrated) { p.prop = byId(lib, p.motor.refProp); p.esc = null; }
  return p;
}

export function evaluate(d, lib, opts = {}) {
  const steps = opts.steps ?? 24;
  const P = resolveParts(d, lib);
  const cfg = CONFIGS[d.frame.config];
  const issues = [];
  const add = (level, slot, msg, detail) => issues.push({ level, slot, msg, detail });

  const missing = ['motor', 'prop', 'battery', 'arm'].filter((s) => !P[s]);
  if (!P.motor?.integrated && !P.esc) missing.push('esc');
  if (missing.length) return { ok: false, missing, issues: missing.map((s) => ({ level: 'error', slot: s, msg: `No ${s} selected` })) };

  const { motor, prop, esc, battery, arm } = P;
  const nArms = cfg.arms, nRot = cfg.rotors, coax = cfg.coax;
  const integrated = !!motor.integrated;

  /* ----------------------------------------------------------- geometry */
  const D = prop.diaIn * IN;
  const c = d.frame.clearance;
  const R = (D * (1 + c)) / (2 * Math.sin(Math.PI / nArms));     // hub centre → rotor axis
  const hubR = Math.max(0.1, 0.2 * R);
  const Lfree = R - hubR;                                           // cantilever from clamp
  const cutLen = Lfree + 0.6 * hubR + 0.04;                         // tube cut length per arm
  const tipGap = 2 * R * Math.sin(Math.PI / nArms) - D;
  const wheelbase = 2 * R;
  const span = 2 * R + D;
  const sec = { A: arm.A, I: arm.I, c: arm.c, Am: arm.Am, tw: arm.tw };
  const mat = MATERIALS[arm.mat];

  /* -------------------------------------------------- electrical sizing */
  const series = Math.max(1, d.pack.series | 0), parallel = Math.max(1, d.pack.parallel | 0);
  const cellsS = battery.S * series;
  const capAh = battery.capAh * parallel;
  const Rpack = (battery.irMohm / 1000) * series / parallel;
  const chem = battery.chem;

  /* ------------------------------------------------- mission equipment */
  const equipment = (d.equip || []).map((id) => byId(lib, id)).filter(Boolean);
  const equipW = equipment.reduce((s, e) => s + (e.powerW || 0), 0);
  const auxW = (d.mission.avionicsW || 0) + equipW;               // continuous non-propulsion load
  // Alternative power (hybrid / fuel cell / tether): the pack sets the bus voltage.
  const ps = powerSystem(d, lib, cellsS * NOMINAL_CELL_V[chem]);

  /* -------------------------------------------------------- performance */
  const rho = airDensity(d.mission.altM, d.mission.tempC);
  const a = speedOfSound(d.mission.tempC);
  let pc = propCoeffs(prop);
  let cal = motorModel(motor, lib);
  // Thrust-stand calibration of this motor/prop pair replaces the datasheet fits.
  const calib = d.calib && d.calib.motor === motor.id && d.calib.prop === prop.id ? d.calib : null;
  if (calib) {
    const ct = calib.ct ?? pc.ct, cp = calib.cp ?? pc.cp;
    pc = { ...pc, ct, cp, fm: Math.pow(ct, 1.5) / (Math.sqrt(Math.PI / 2) * cp), source: 'thrust-stand calibration' };
    cal = { ...cal, kv: calib.kv ?? cal.kv, R: calib.R ?? cal.R, i0: calib.i0 ?? cal.i0, source: 'thrust-stand calibration', calibrated: true };
  }
  const thrustFactor = d.advanced.installedFactor * (coax ? d.advanced.coaxFactor : 1);
  const lim = limitsFor(motor, pc);
  const sys = {
    motor: { kv: cal.kv, R: cal.R, i0: cal.i0 }, pc, rho, n: nRot, thrustFactor, lim,
    batt: { chem, cellsS, capAh, Rpack }, avionicsW: auxW,
  };
  const VocMid = cellsS * cellOCV(chem, 0.5);
  const VocFull = cellsS * cellOCV(chem, 1);
  const maxMid = systemAtThrottle(sys, 1, VocMid);
  const maxFull = systemAtThrottle(sys, 1, VocFull);

  /* ------------------------------------------------------------- masses */
  const g = (x) => x / 1000;
  const mass = {};
  mass.motors = nRot * g(motor.massG);
  mass.props = integrated ? 0 : nRot * g(prop.massG);
  mass.escs = integrated ? 0 : nRot * g(esc.massG);
  mass.battery = series * parallel * g(battery.massG);
  mass.arms = nArms * cutLen * g(arm.gPerM);
  const outer = sec.c * 2000;
  const clampG = 10 + 0.04 * outer * outer;                         // CNC alu clamp mass vs tube size
  const mountG = integrated ? 0 : (30 + 1.6 * outer + 0.05 * motor.massG) * (coax ? 1.6 : 1);
  mass.clamps = g(nArms * 2 * clampG + nArms * mountG);
  const plateArea = Math.PI * hubR * hubR * 0.82;                   // lightening cut-outs
  mass.plates = P.plate ? 2 * plateArea * (P.plate.tMm / 1000) * 1600 : 0;
  mass.gear = P.gear ? g(P.gear.massG) : 0;
  mass.avionics = g((P.fc?.massG || 0) + (P.gps?.massG || 0) + (P.link?.massG || 0) + (P.power?.massG || 0) + 60 /* mast, BEC, harness */);
  // Wiring: ESC sits at the motor (heavy-lift practice) → DC pair along each arm.
  const motorMaxA = Math.max(maxFull.Imotor, 0);
  const totalMaxA = maxFull.Itot;
  // Peaks are short (manoeuvres); size copper for 70 % of peak, never below 130 % of hover.
  const hoverMotorA = Math.max(0, (maxMid.Imotor || 0) * 0.45);
  const armWire = pickWire(Math.max(0.7 * motorMaxA, 1.3 * hoverMotorA) * (coax ? 2 : 1));
  const busWire = pickWire((0.7 * totalMaxA) / 2);                  // split feed to two bus bars
  const armWireLen = nArms * 2 * (Lfree + 0.25) * armWire.runs;
  const busWireLen = 2 * 2 * (hubR + 0.3) * busWire.runs + series * parallel * 0.4;
  mass.wiring = g(armWireLen * armWire.gPerM + busWireLen * busWire.gPerM + 40 * series * parallel);
  // Liquid-cooled motors/inverters: pump, radiator, coolant, hoses per rotor.
  const liquid = motor.cooling === 'liquid' || esc?.cooling === 'liquid';
  mass.cooling = liquid ? nRot * 0.9 : 0;
  // HV bus (> 30S): junction box with contactors, pre-charge, fuses, BMS master.
  const hvBus = cellsS > 30;
  mass.hvBox = hvBus ? 4 + 0.004 * cellsS * series : 0;
  const structural = mass.arms + mass.clamps + mass.plates + mass.motors + mass.props + mass.escs + mass.wiring;
  mass.hardware = structural * d.advanced.hwAllowance;
  mass.equipment = equipment.reduce((s, e) => s + g(e.massG || 0), 0);
  mass.powerSrc = ps.massKg;
  mass.fuel = ps.fuelKg;
  mass.payload = d.mission.payloadKg;
  const empty = Object.entries(mass).filter(([k]) => k !== 'payload').reduce((s, [, v]) => s + v, 0);
  const auw = empty + mass.payload;
  const W = auw * G0;

  /* ------------------------------------------------------------ hover */
  const hover = solveThrottleForThrust(sys, W, VocMid);
  const tw = maxMid.totalThrustN / W;
  const twFull = maxFull.totalThrustN / W;
  const enduBatt = hover ? hoverEndurance(sys, W, d.mission.dod, steps) : { minutes: 0, energyWh: 0 };
  // Endurance with the selected power source (battery-only figure kept as the reserve).
  const endu = hover ? { ...enduBatt, ...sourceEndurance(ps, hover.batteryW, enduBatt), battery: enduBatt } : { minutes: 0, battery: enduBatt, limit: 'battery' };
  const maxPayloadAt = (twr) => maxMid.totalThrustN / (twr * G0) - empty;
  const discArea = nArms * Math.PI * D * D / 4;                     // projected (coax pairs share a disc)
  const diskLoading = auw / discArea;
  const fmSystem = hover ? idealPower(W, rho, discArea) / (hover.batteryW - auxW) : 0;
  const tipMachMax = (Math.PI * D * maxFull.rpm / 60) / a;
  const tipMachHover = hover ? (Math.PI * D * hover.rpm / 60) / a : 0;
  const energyWh = capAh * cellsS * NOMINAL_CELL_V[chem];

  /* ------------------------------------------------------ forward flight */
  const ff = hover ? forwardFlight(d, { W, rho, discArea, hover, endu, nRot, D, auw, equipment, auxW, Tmax: maxMid.totalThrustN, ps }) : null;

  /* --------------------------------------------------- motor-out redundancy */
  const motorOut = motorOutAnalysis(cfg, maxMid.totalThrustN, W);

  /* -------------------------------------------------------- regulation */
  const reg = regulatoryHint(d.region, auw, span, equipment);

  /* ---------------------------------------------------------- structure */
  const Fmax = maxFull.thrustN * (coax ? 2 : 1);                    // raw rotor thrust at the arm tip
  const Fhover = hover ? hover.thrustN * (coax ? 2 : 1) : W / nArms;
  const M = Fmax * Lfree;
  const sigma = (M * sec.c) / sec.I;
  const sfBend = mat.sigma / sigma;
  const defl = (Fhover * Lfree ** 3) / (3 * mat.E * sec.I);
  const deflMax = (Fmax * Lfree ** 3) / (3 * mat.E * sec.I);
  const omegaMax = (2 * Math.PI * maxFull.rpm) / 60;
  const Qmax = omegaMax > 0 ? maxFull.shaftW / omegaMax : 0;
  const Qarm = coax ? Qmax * 0.15 : Qmax;                           // coax pair torques mostly cancel
  const tau = Qarm / (2 * sec.Am * sec.tw);
  const sfTors = tau > 0 ? mat.tau / tau : Infinity;
  const tipMass = (coax ? 2 : 1) * (g(motor.massG) + (integrated ? 0 : g(prop.massG) + g(esc.massG))) + g(mountG);
  const armMass = Lfree * g(arm.gPerM);
  const k = (3 * mat.E * sec.I) / Lfree ** 3;
  const fn = Math.sqrt(k / (tipMass + 0.236 * armMass)) / (2 * Math.PI);
  const f1P = hover ? hover.rpm / 60 : 0;
  const f2P = 2 * f1P;

  /* ---------------------------------------------------------------- checks */
  const motorCells = motor.cells;
  if (cellsS < motorCells[0] || cellsS > motorCells[1])
    add('error', 'battery', `Pack voltage ${cellsS}S outside motor range ${motorCells[0]}–${motorCells[1]}S`, 'Change pack, or series count.');
  if (!integrated) {
    if (prop.diaIn < motor.propRange[0] || prop.diaIn > motor.propRange[1])
      add('warn', 'prop', `${prop.diaIn}" prop outside motor's recommended ${motor.propRange[0]}–${motor.propRange[1]}" range`);
    if (prop.integratedWith) add('error', 'prop', 'This propeller is only sold as part of an integrated propulsion system');
    if (cellsS < esc.cells[0] || cellsS > esc.cells[1])
      add('error', 'esc', `ESC rated ${esc.cells[0]}–${esc.cells[1]}S, pack is ${cellsS}S`);
    const peakA = esc.peakA ?? esc.contA;
    if (peakA < motorMaxA) add('error', 'esc', `ESC ${esc.peakA ? 'peak ' : ''}${peakA} A < motor peak ${motorMaxA.toFixed(0)} A`);
    else if (!esc.peakA && esc.contA < motorMaxA * 1.15) add('warn', 'esc', `ESC headroom only ${(100 * (esc.contA / motorMaxA - 1)).toFixed(0)} % (aim ≥ 15 %)`);
    if (hover && hover.Imotor > esc.contA) add('error', 'esc', `Hover current ${hover.Imotor.toFixed(0)} A exceeds ESC continuous ${esc.contA} A`);
    else if (hover && hover.Imotor > 0.8 * esc.contA) add('warn', 'esc', `Hover current ${hover.Imotor.toFixed(0)} A is ${(100 * hover.Imotor / esc.contA).toFixed(0)} % of ESC continuous rating`);
  }
  if (motor.maxCurrentA && motorMaxA > motor.maxCurrentA * 1.02)
    add(motorMaxA > motor.maxCurrentA * 1.2 ? 'error' : 'warn', 'motor', `Motor peak ${motorMaxA.toFixed(0)} A exceeds rating ${motor.maxCurrentA} A`, 'Full-charge, 100 % throttle.');
  if (motor.maxPowerW && maxFull.motorInW > motor.maxPowerW * 1.05)
    add('warn', 'motor', `Motor peak ${(maxFull.motorInW / 1000).toFixed(1)} kW exceeds rating ${(motor.maxPowerW / 1000).toFixed(1)} kW`);
  if (motor.pairUnit && !coax) add('error', 'motor', `${motor.model} is a coaxial pair unit`, 'Choose a coaxial configuration (Y6, X8, X12, X16).');
  if (hover && motor.contTorqueNm && hover.torque > motor.contTorqueNm)
    add(hover.torque > (motor.maxTorqueNm || Infinity) ? 'error' : 'warn', 'motor', `Hover torque ${hover.torque.toFixed(0)} N·m exceeds motor continuous ${motor.contTorqueNm} N·m`, 'Motor will overheat in sustained hover: larger motor, smaller prop or more rotors.');
  if (maxFull.limitedBy) add('info', 'motor', `Max thrust limited by ${maxFull.limitedBy === 'rpm' ? `prop/motor rpm limit (${Math.round(lim.rpmMax)} rpm)` : `motor peak torque (${motor.maxTorqueNm} N·m)`}`);
  if (hover && prop.restrictRpm && hover.rpm >= prop.restrictRpm[0] && hover.rpm <= prop.restrictRpm[1])
    add('warn', 'prop', `Hover at ${hover.rpm.toFixed(0)} rpm is inside the prop's restricted range ${prop.restrictRpm.join('–')} rpm (blade resonance)`);
  if (integrated) {
    const isRound = arm.shape === 'round';
    if (!isRound || Math.abs(arm.od - motor.tubeOD) > 0.5)
      add('error', 'arm', `${motor.model} clamps a Ø${motor.tubeOD} mm round tube`, isRound ? `Selected tube is Ø${arm.od} mm.` : 'Selected tube is square.');
  }
  if (!hover) add('error', 'motor', 'Cannot hover: maximum thrust is below take-off weight');
  if (tw < d.mission.twReq)
    add(tw < 1.4 ? 'error' : 'warn', 'motor', `Thrust-to-weight ${tw.toFixed(2)} below required ${d.mission.twReq.toFixed(1)}`, 'Larger props/motors, more rotors, or less payload/battery.');
  if (hover && hover.tau > 0.75) add('warn', 'motor', `Hover throttle ${(hover.tau * 100).toFixed(0)} % leaves little control authority`);
  if (motor.recThrustKg && hover) {
    const perRotorKg = hover.thrustN / G0;
    if (perRotorKg > motor.recThrustKg[1] * 1.1) add('warn', 'motor', `Hover load ${perRotorKg.toFixed(1)} kg/rotor above recommended ${motor.recThrustKg[0]}–${motor.recThrustKg[1]} kg`);
    if (perRotorKg < motor.recThrustKg[0] * 0.6) add('info', 'motor', `Hover load ${perRotorKg.toFixed(1)} kg/rotor well below the motor's sweet spot – a smaller system may be lighter`);
  }
  const cLimit = capAh * battery.cRate;
  if (maxMid.brownout || maxFull.brownout) add('error', 'battery', 'Pack voltage collapses at full throttle – internal resistance too high for this power', 'More parallel strings, higher-C cells or a higher-voltage pack.');
  if (hover && hover.Itot > cLimit) add('error', 'battery', `Hover current ${hover.Itot.toFixed(0)} A exceeds pack continuous rating ${cLimit.toFixed(0)} A (${battery.cRate}C)`, 'More parallel strings or higher-C cells.');
  else if (totalMaxA > cLimit) add('error', 'battery', `Peak current ${totalMaxA.toFixed(0)} A exceeds pack limit ${cLimit.toFixed(0)} A (${battery.cRate}C)`);
  else if (hover && hover.Itot > cLimit * 0.5) add('warn', 'battery', `Hover current is ${(100 * hover.Itot / cLimit).toFixed(0)} % of the pack's continuous rating`);
  if (endu.minutes < d.mission.enduranceMin) add('warn', 'battery', `Hover endurance ${endu.minutes.toFixed(1)} min below target ${d.mission.enduranceMin} min`);
  if (ps.type !== 'battery') {
    const src = ps.unit;
    for (const [lvl, msg] of ps.issues) add(lvl, 'power', msg);
    if (hover && endu.deficitW) add('warn', 'power', `Hover needs ${(hover.batteryW / 1000).toFixed(1)} kW, the ${ps.type === 'tether' ? 'tether' : 'source'} delivers ${(ps.contW / 1000).toFixed(1)} kW continuous – the pack drains in ${endu.minutes.toFixed(0)} min`, 'More or larger source units, or less weight.');
    else if (hover && hover.batteryW > 0.9 * ps.contW) add('warn', 'power', `Hover uses ${(100 * hover.batteryW / ps.contW).toFixed(0)} % of the source's continuous rating – little margin for wind and climbs`);
    if (hover && enduBatt.minutes < 3) add(enduBatt.minutes < 1.5 ? 'error' : 'warn', 'battery', `Backup pack gives only ${enduBatt.minutes.toFixed(1)} min of hover if the ${ps.type === 'tether' ? 'tether power' : 'source'} fails`, 'Aim for ≥ 3 min to land safely: larger buffer pack.');
    if (src?.mtowKg && (auw < src.mtowKg[0] * 0.8 || auw > src.mtowKg[1] * 1.1)) add('info', 'power', `${src.model} is intended for ${src.mtowKg[0]}–${src.mtowKg[1]} kg MTOW (this design ${auw.toFixed(0)} kg)`);
    if (ps.type === 'tether') add('info', 'power', `Tethered: continuous hover within ${ps.tetherM.toFixed(0)} m of the ground station (${ps.groundKg ? ps.groundKg + ' kg station, ' : ''}generator or grid supply).`);
    if (ps.notes.length) add('info', 'power', ps.notes.join(' '));
  }
  const battFrac = mass.battery / auw;
  if (battFrac > 0.55) add('info', 'battery', `Battery is ${(battFrac * 100).toFixed(0)} % of AUW – beyond ~50 % extra capacity adds little time`);
  if (tipMachMax > 0.8) add('error', 'prop', `Tip Mach ${tipMachMax.toFixed(2)} at full power – excessive noise/loss`);
  else if (tipMachMax > 0.7) add('warn', 'prop', `Tip Mach ${tipMachMax.toFixed(2)} at full power`);
  if (tipGap < 0.05 * D) add('warn', 'frame', `Prop tip gap only ${(tipGap * 1000).toFixed(0)} mm`);
  if (sfBend < 1.5) add('error', 'arm', `Arm bending safety factor ${sfBend.toFixed(2)} (< 1.5)`, 'At max thrust. Choose a larger/thicker tube.');
  else if (sfBend < 2.5) add('warn', 'arm', `Arm bending safety factor ${sfBend.toFixed(2)} (aim ≥ 2.5 for fatigue/gusts)`);
  if (defl / Lfree > 0.01) add('warn', 'arm', `Arm tip deflection ${(defl * 1000).toFixed(1)} mm at hover (${(100 * defl / Lfree).toFixed(2)} % of length)`);
  if (f1P > 0 && (Math.abs(fn - f1P) / f1P < 0.15 || Math.abs(fn - f2P) / f2P < 0.15))
    add('warn', 'arm', `Arm natural frequency ${fn.toFixed(1)} Hz close to rotor ${Math.abs(fn - f1P) < Math.abs(fn - f2P) ? '1P' : '2P'} excitation`, `Rotor 1P at hover: ${f1P.toFixed(1)} Hz.`);
  if (arm.mat === 'pul') add('info', 'arm', 'Pultruded tube: use long, padded clamps – UD tubes crush easily');
  if (P.gear && auw > P.gear.maxMtowKg) add('error', 'gear', `Landing gear rated ${P.gear.maxMtowKg} kg, AUW ${auw.toFixed(1)} kg`);
  if (!P.gear) add('warn', 'gear', 'No landing gear selected');
  if (P.power && (0.8 * totalMaxA > P.power.maxA || cellsS > P.power.maxS))
    add('warn', 'power', `Power module rated ${P.power.maxA} A / ${P.power.maxS}S, system peak ${totalMaxA.toFixed(0)} A @ ${cellsS}S`);
  if (!P.fc) add('error', 'fc', 'No flight controller selected');
  if (!P.gps) add('warn', 'gps', 'No GNSS selected');
  if (!P.link) add('warn', 'link', 'No RC/telemetry link selected');
  if (motor.est?.length) add('info', 'motor', 'Some motor data are estimates – verify against the manufacturer datasheet');
  if (cal.kvEstimated) add('info', 'motor', `KV not published – model uses an estimated ${cal.kv} KV calibrated to datasheet thrust`);

  // Mission equipment ratings
  for (const e of equipment) {
    if (e.kind === 'chute' && e.maxMtowKg != null && e.maxMtowKg < auw) add('error', 'equip', `${e.model}: rated ${e.maxMtowKg} kg, AUW ${auw.toFixed(0)} kg`);
    if (e.kind === 'hook' && e.maxLoadKg != null && e.maxLoadKg < d.mission.payloadKg) add('error', 'equip', `${e.model}: rated ${e.maxLoadKg} kg, payload ${d.mission.payloadKg} kg`);
    if (e.kind === 'spray' && e.tankL && d.mission.payloadKg > e.tankL * 1.1) add('warn', 'equip', `Payload ${d.mission.payloadKg} kg exceeds ${e.tankL} L tank (≈${e.tankL} kg liquid)`);
  }
  if (equipW > 0 && hover && equipW > 0.1 * hover.batteryW) add('info', 'equip', `Mission equipment draws ${equipW.toFixed(0)} W (${(100 * equipW / hover.batteryW).toFixed(0)} % of hover power)`);
  if (auw > 25 && !equipment.some((e) => e.kind === 'chute')) add('info', 'equip', 'No parachute recovery system – often needed as a ground-risk mitigation (SORA M2) above 25 kg');
  // Forward flight
  if (ff && d.mission.cruiseMs > 0 && d.mission.cruiseMs > ff.vMax) add('warn', 'frame', `Cruise speed ${d.mission.cruiseMs} m/s above estimated max ${ff.vMax.toFixed(0)} m/s (tilt/thrust limit)`);
  // Redundancy
  if (!motorOut) add('info', 'motor', `${cfg.name}: no motor-out redundancy – a single motor or ESC failure means loss of control`, 'Hexa, octo or coaxial layouts can survive one failure.');
  else if (motorOut.tw < 1.0) add('warn', 'motor', `After one rotor failure T/W is only ${motorOut.tw.toFixed(2)} – cannot hold altitude`, 'Increase thrust margin for a controlled descent.');
  else add('info', 'motor', `Motor-out: T/W ${motorOut.tw.toFixed(2)} after a single rotor failure${motorOut.tw < 1.15 ? ' (marginal – controlled descent only)' : ''}`);
  // Regulation
  add('info', 'reg', `${reg.region}: ${reg.category}`, reg.notes.join(' '));

  /* ----------------------------------------------------------------- curves */
  const curves = opts.curves === false ? null : buildCurves(d, sys, empty, VocMid, steps, ps);

  const result = {
    ok: true, P, cfg, issues,
    geom: { D, R, hubR, Lfree, cutLen, tipGap, wheelbase, span, nArms, nRot, coax, discArea },
    sys,
    elec: { cellsS, capAh, Rpack, VocMid, VocFull, energyWh, series, parallel, motorMaxA, totalMaxA, armWire, busWire, armWireLen, busWireLen },
    perf: {
      rho, cal, pc, auw, empty, W, hover, tw, twFull, maxMid, maxFull, endurance: endu,
      mixedMin: endu.minutes * d.advanced.mixedFlightFactor,
      maxPayloadReq: maxPayloadAt(d.mission.twReq), maxPayload16: maxPayloadAt(1.6),
      diskLoading, fmSystem, tipMachMax, tipMachHover, battFrac,
      gPerW: hover ? (W / G0 * 1000) / hover.batteryW : 0,
      hoverPowerW: hover?.batteryW || 0,
    },
    equip: { items: equipment, powerW: equipW, massKg: mass.equipment, auxW },
    ff, motorOut, reg,
    struct: { Fmax, Fhover, M, sigma, sfBend, defl, deflMax, Qmax, tau, sfTors, fn, f1P, f2P, tipMass, mat, clampG, mountG },
    mass,
    curves,
  };
  // Engineering depth: mass properties / balance, thermal, noise drivers.
  result.power = ps;
  result.mp = massProperties(d, result);
  result.thermal = hover ? thermalAnalysis(d, result) : null;
  result.noise = hover ? noiseDrivers(result) : null;
  result.calib = calib;
  const mp = result.mp, th = result.thermal;
  if (mp.rotorLoad.imbalancePct > 10) add('warn', 'frame', `CoG ${mp.offsetMm.toFixed(0)} mm off centre: the most loaded rotor needs ${mp.rotorLoad.imbalancePct.toFixed(0)} % more thrust than average in hover`, 'Move the battery or payload to bring the CoG over the hub (Structure tab → Mass properties).');
  if (hover && mp.rotorLoad.worstUse > 0.85) add('warn', 'frame', `Most loaded rotor at ${(100 * mp.rotorLoad.worstUse).toFixed(0)} % of its max thrust in hover – little control authority left`);
  if (th?.hover) {
    // A manufacturer's recommended continuous load outranks our lumped estimate.
    const rated = motor.recThrustKg && hover && hover.thrustN / G0 <= motor.recThrustKg[1] * 1.1;
    if (th.hover.motorC > 100) add(rated ? 'info' : 'warn', 'motor', `Motor ≈ ${th.hover.motorC.toFixed(0)} °C in continuous hover (est.)${rated ? ' – but the hover load is inside the manufacturer\'s recommended range, which governs' : ' – above ~100 °C continuous rating'}`, 'Larger motor, lower hover throttle, or better cooling.');
    if (th.hover.escC != null && th.hover.escC > 85) add('warn', 'esc', `ESC ≈ ${th.hover.escC.toFixed(0)} °C in continuous hover (est.)`);
    if (th.fullMotorS != null && th.fullMotorS < 20) add('warn', 'motor', `Full throttle overheats the motors after ≈ ${th.fullMotorS.toFixed(0)} s (est.)`);
  }
  result.bom = buildBom(d, result, lib);
  result.cost = result.bom.reduce((s, l) => s + (l.total || 0), 0);
  result.status = issues.some((i) => i.level === 'error') ? 'error' : issues.some((i) => i.level === 'warn') ? 'warn' : 'ok';
  return result;
}

function buildCurves(d, sys, empty, VocMid, steps, ps) {
  const throttle = [];
  for (let t = 0; t <= 100; t += 5) {
    const s = systemAtThrottle(sys, t / 100, VocMid);
    throttle.push({ x: t, thrustKg: s.effThrustN / G0, powerKw: s.batteryW / 1000 / sys.n, currentA: s.Itot });
  }
  const maxT = systemAtThrottle(sys, 1, VocMid).totalThrustN;
  const payMax = Math.max(0, maxT / (1.25 * G0) - empty);
  const payload = [];
  const n = 14;
  for (let i = 0; i <= n; i++) {
    const p = (payMax * i) / n;
    const W = (empty + p) * G0;
    let e = hoverEndurance(sys, W, d.mission.dod, Math.max(8, Math.round(steps / 2)));
    if (ps && ps.type !== 'battery') {
      const st = solveThrottleForThrust(sys, W, VocMid);
      e = st ? sourceEndurance(ps, st.batteryW, e) : { minutes: 0 };
    }
    payload.push({ x: p, minutes: e.minutes, tw: maxT / W });
  }
  return { throttle, payload, payMax };
}

/* ------------------------------------------------------------------ BOM */
function buildBom(d, r, lib) {
  const region = d.region;
  const P = r.P, { nArms, nRot, coax, cutLen } = { ...r.geom };
  const lines = [];
  const price = (usd) => (usd == null ? null : regionalPrice(usd, region));
  const line = (group, item, qty, unitUsd, massEachG, extra = {}) => {
    const unit = price(unitUsd);
    lines.push({
      group, id: item?.id, name: item ? `${item.brand && item.brand !== 'Generic' && item.brand !== 'Carbon tube' && item.brand !== 'Carbon sheet' ? item.brand + ' ' : ''}${item.model}` : extra.name,
      qty, unit: extra.unitLabel || 'pcs', unitPrice: unit, total: unit != null ? unit * qty : null,
      massG: massEachG != null ? massEachG * qty : null,
      links: item ? vendorLinks(item, region) : vendorLinks({ model: extra.name, q: extra.q, vendorSet: extra.vendorSet || 'generic' }, region),
      url: item?.url, est: extra.est ?? !!item?.est?.length, note: extra.note || '',
    });
  };

  // Propulsion
  if (P.motor.pairUnit) line('Propulsion', P.motor, nRot / 2, P.motor.usd, P.motor.massG * 2, { unitLabel: 'pairs', note: 'Coaxial pair: 2 motors + 2 ESC + 2 props' });
  else line('Propulsion', P.motor, nRot, P.motor.usd, P.motor.massG, { note: P.motor.integrated ? 'Integrated: motor + ESC + propeller' : '' });
  if (!P.motor.integrated) {
    line('Propulsion', P.prop, nRot, P.prop.usd, P.prop.massG, { note: `${nRot / 2} CW + ${nRot / 2} CCW` });
    line('Propulsion', P.esc, nRot, P.esc.usd, P.esc.massG);
  }
  // Energy
  line('Energy', P.battery, r.elec.series * r.elec.parallel, P.battery.usd, P.battery.massG,
    { note: `${r.elec.series} in series × ${r.elec.parallel} in parallel → ${r.elec.cellsS}S ${r.elec.capAh.toFixed(0)} Ah, ${(r.elec.energyWh / 1000).toFixed(2)} kWh` });
  if (P.power) line('Energy', P.power, 1, P.power.usd, P.power.massG);
  // Alternative power source
  const ps = r.power;
  if (ps && ps.type !== 'battery') {
    for (const it of ps.items) {
      if (it.item) line('Energy', it.item, it.qty, it.item.usd, it.item.cat === 'tether' ? it.item.airG : it.item.massG,
        { note: it.item.cat === 'tether' ? `Ground station + air module (${ps.groundKg || '?'} kg ground unit), cable ${ps.tetherM.toFixed(0)} m` : it.item.cat === 'h2tank' ? `${it.item.L} L ${it.item.bar} bar · ${(1000 * (it.item.h2G ?? 0) || 0) ? it.item.h2G + ' g H₂' : 'H₂ by real-gas density'}` : (it.item.notes || '').split('.')[0] });
      else {
        const kind = it.name.startsWith('DC/DC') ? ['isolated DC-DC converter drone', 120 * (ps.converter?.kw || 1)]
          : it.name.startsWith('Fuel tank') ? ['UAV fuel tank', 60]
          : it.name.startsWith('Pressure') ? ['hydrogen pressure regulator UAV', 450 * (ps.count || 1)]
          : ['drone tether cable', 0];
        line('Energy', null, 1, kind[1], it.kg * 1000, { name: it.name, est: true, q: kind[0], note: kind[1] === 0 ? 'included with the tether system' : '' });
      }
    }
  }
  // Frame
  const stock = cutLen <= 0.98 ? 1 : cutLen <= 1.98 ? 2 : 3;
  const perStock = Math.max(1, Math.floor(stock / cutLen));
  const pieces = Math.ceil(nArms / perStock);
  line('Airframe', P.arm, pieces, P.arm.usdPerM * stock, P.arm.gPerM * stock,
    { unitLabel: `× ${stock} m`, note: `Cut ${nArms} arms × ${(cutLen * 1000).toFixed(0)} mm` });
  if (P.plate) {
    const areaEach = Math.PI * r.geom.hubR ** 2;
    const usd = areaEach * P.plate.usdPerM2 * 1.6 + 40;              // sheet + CNC cutting
    line('Airframe', P.plate, 2, usd, (r.mass.plates * 1000) / 2,
      { note: `Ø${(r.geom.hubR * 2000).toFixed(0)} mm hub, top + bottom` });
  }
  const tubeLabel = P.arm.shape === 'square' ? `□${P.arm.b} mm` : `Ø${P.arm.od} mm`;
  line('Airframe', null, nArms * 2, 6 + 0.25 * P.arm.c * 2000, r.struct.clampG,
    { name: `CNC aluminium tube clamp ${tubeLabel}`, q: `aluminium tube clamp ${P.arm.shape === 'square' ? 'square ' + P.arm.b + 'mm' : P.arm.od + 'mm'} drone`, est: true });
  if (!P.motor.integrated)
    line('Airframe', null, nArms, (20 + 0.4 * P.arm.c * 2000) * (coax ? 1.6 : 1), r.struct.mountG,
      { name: `${coax ? 'Coaxial ' : ''}motor mount for ${tubeLabel} tube`, q: `motor mount ${tubeLabel.replace('□', 'square ').replace('Ø', '')} tube drone`, est: true });
  if (P.gear) line('Airframe', P.gear, 1, P.gear.usd, P.gear.massG);
  // Mission equipment
  for (const e of r.equip.items) line('Mission equipment', e, 1, e.usd, e.massG, { note: e.powerW ? `${e.powerW} W avg.` : '' });
  // Avionics
  for (const slot of ['fc', 'gps', 'link']) if (P[slot]) line('Avionics', P[slot], 1, P[slot].usd, P[slot].massG);
  line('Avionics', null, 1, 60, 60, { name: 'GNSS mast, BEC, servo/CAN harness', q: 'pixhawk GPS mast BEC', est: true });
  // Wiring
  const e = r.elec;
  line('Wiring', null, Math.ceil(e.armWireLen), e.armWire.usdPerM, e.armWire.gPerM,
    { unitLabel: 'm', name: `Silicone wire ${e.armWire.awg} AWG (arms, red/black)`, q: `silicone wire ${e.armWire.awg} AWG`, est: true, note: `Peak ${(e.motorMaxA * (coax ? 2 : 1)).toFixed(0)} A per arm` });
  line('Wiring', null, Math.ceil(e.busWireLen), e.busWire.usdPerM, e.busWire.gPerM,
    { unitLabel: 'm', name: `Silicone wire ${e.busWire.awg} AWG (main bus)`, q: `silicone wire ${e.busWire.awg} AWG`, est: true, note: `Peak ${e.totalMaxA.toFixed(0)} A total` });
  if (e.cellsS > 30) {
    line('Wiring', null, e.series * e.parallel + nRot, 70, 120,
      { name: 'HV connector pair, touch-safe (HVIL)', q: 'HV connector 250A HVIL', est: true });
    line('Energy', null, 1, 2500 + 6 * e.cellsS, r.mass.hvBox * 1000,
      { name: 'HV junction box: contactors, pre-charge, fuses, isolation monitor, BMS master', q: 'HV battery junction box contactor precharge BMS', est: true, note: `${e.cellsS}S ≈ ${(e.cellsS * 4.2).toFixed(0)} V max – HV safety design required` });
  } else line('Wiring', null, e.series * e.parallel + nRot, 9, 20,
    { name: 'AS150U anti-spark connector pair', q: 'AS150U connector', est: true });
  if (r.mass.cooling > 0)
    line('Propulsion', null, nRot, 260, 900, { name: 'Liquid cooling loop per drive (pump, radiator, coolant, hoses)', q: 'EV motor inverter cooling pump radiator kit', est: true });
  line('Hardware', null, 1, Math.round(r.mass.hardware * 25 + 30), r.mass.hardware * 1000,
    { name: 'Fasteners, stand-offs, dampers, cable ties (allowance)', q: 'stainless M3 M4 screw kit drone standoffs', est: true });
  return lines;
}

export function cloneDesign(d) { return JSON.parse(JSON.stringify(d)); }

/* ------------------------------------------------------- forward flight */
// Equivalent flat-plate drag area. The airframe term 0.04·AUW^(2/3) m² is an
// effective value that includes rotor H-force ("rotor drag"); it is back-
// calculated from published max speed / max tilt of commercial heavy
// multirotors (≈0.035–0.06). Equipment adds its own drag area, plus an
// unfaired payload term. A user override (Advanced) wins.
export function dragArea(d, auw, equipment) {
  if (d.advanced.dragAreaM2 > 0) return d.advanced.dragAreaM2;
  const faired = equipment.some((e) => e.kind === 'box' || e.kind === 'spray');
  return 0.04 * Math.pow(auw, 2 / 3) + equipment.reduce((s, e) => s + (e.dragM2 || 0), 0)
    + (!faired && d.mission.payloadKg > 0 ? 0.006 * Math.pow(d.mission.payloadKg, 2 / 3) : 0);
}

function forwardFlight(d, { W, rho, discArea, hover, endu, nRot, D, auw, equipment, auxW, Tmax, ps }) {
  const f = dragArea(d, auw, equipment);
  const hoverShaftW = hover.shaftW * nRot;
  const tipSpeed = Math.max(1, (Math.PI * D * hover.rpm) / 60);
  const m = forwardFlightModel({ W, rho, A: discArea, hoverShaftW, tipSpeed, f, Tmax: 0.9 * Tmax });
  const propW = hover.batteryW - auxW;                       // electrical propulsion power in hover
  const point = (V) => {
    const p = m.at(V);
    const kw = (propW * p.ratio + auxW) / 1000;
    // Battery: fixed energy. Hybrid / fuel cell / tether: re-run the source model
    // at the cruise power (the buffer pack only covers demand above the rating).
    const batt = endu.battery || endu;
    const minutes = ps && ps.type !== 'battery'
      ? sourceEndurance(ps, kw * 1000, { minutes: batt.minutes * hover.batteryW / (kw * 1000), energyWh: batt.energyWh }).minutes
      : endu.minutes * hover.batteryW / (kw * 1000);
    // A tethered drone cannot leave the tether radius: no transit range.
    const rangeKm = ps?.type === 'tether' ? 0 : (V * minutes * 60) / 1000;
    return { V, kw, minutes, rangeKm, tiltDeg: (p.tilt * 180) / Math.PI, feasible: p.feasible, split: { induced: p.Pi, profile: p.Pp, parasite: p.Pd } };
  };
  const curve = [];
  for (let V = 0; V <= 40.001; V += 0.5) {
    const pt = point(V);
    if (!pt.feasible && V > 0) break;
    curve.push(pt);
  }
  const vMax = curve[curve.length - 1].V;
  const be = curve.reduce((a, b) => (b.minutes > a.minutes ? b : a));
  const br = curve.reduce((a, b) => (b.rangeKm > a.rangeKm ? b : a));
  const cruise = d.mission.cruiseMs > 0 ? point(Math.min(d.mission.cruiseMs, vMax)) : null;
  return { f, vh: m.vh, curve, vMax, bestEndurance: be, bestRange: br, cruise };
}

/* ------------------------------------------------- motor-out redundancy */
// Thrust left after one rotor fails, with a factor for the control authority
// spent on trimming the asymmetry (coaxial partner rotor takes over best).
export function motorOutAnalysis(cfg, totalThrustN, W) {
  if (!cfg.coax && cfg.rotors <= 4) return null;
  const k = cfg.coax ? 0.9 : cfg.rotors >= 8 ? 0.88 : 0.78;
  const thrust = totalThrustN * ((cfg.rotors - 1) / cfg.rotors) * k;
  return { tw: thrust / W, factor: k };
}

/* ----------------------------------------------------------- regulation */
// Indicative category for a privately built UAS; not legal advice.
export function regulatoryHint(region, auw, spanM, equipment) {
  const spray = equipment.some((e) => e.kind === 'spray');
  const notes = [];
  if (region === 'eu') {
    let category;
    if (auw < 0.25) category = 'Open category A1 (< 250 g)';
    else if (auw < 25) category = 'Open category A3 (privately built < 25 kg, far from people) – Specific category for anything beyond';
    else category = 'Specific category – operational authorisation via SORA or a PDRA (Reg. (EU) 2019/947)';
    if (spanM >= 3) notes.push('≥ 3 m characteristic dimension: flight over assemblies of people would fall in the Certified category.');
    notes.push('Certified category also applies to transport of people or dangerous goods.');
    if (spray) notes.push('Aerial spraying is prohibited by default in the EU (Dir. 2009/128/EC, Art. 9) – a national derogation is required.');
    return { region: 'EU', category, notes };
  }
  if (region === 'na') {
    let category;
    if (auw < 0.25) category = 'US: under 250 g (recreational exemption from registration)';
    else if (auw < 24.95) category = 'US: Part 107 (≤ 55 lb) – waivers for BVLOS / night / over people as needed';
    else category = 'US: above 55 lb – Part 107 does not apply; Section 44807 exemption or type certification required';
    if (spray) notes.push('Dispensing agricultural products also requires a Part 137 operator certificate.');
    notes.push('Canada: RPAS > 25 kg need an SFOC from Transport Canada.');
    return { region: 'NA', category, notes };
  }
  const cls = auw <= 25 ? 'small (≤ 25 kg)' : auw <= 150 ? 'medium (25–150 kg)' : 'large (> 150 kg)';
  notes.push('Rules vary by country: e.g. JCAB (Japan), CAAS (Singapore), DGCA (India). Check the national authority.');
  if (spray) notes.push('Agricultural spraying usually needs a separate operator approval.');
  return { region: 'Asia', category: `e.g. China (CAAC) class: ${cls}`, notes };
}
