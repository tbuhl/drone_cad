// Engineering depth (Phase 5): mass properties and rotor balance, motor/ESC
// thermal estimate, noise drivers. All functions take an evaluation result
// (design.js) and return plain data; design.js turns findings into checks.
//
// Axes as in the 3D view: X forward, Y up, Z right; origin at the hub centre on
// the arm plane. Units: metres, kilograms, seconds.

const GEAR_H = { 'lg-light': 0.22, 'lg-medium': 0.32, 'lg-heavy': 0.45, 'lg-xl': 0.62, 'lg-500': 0.85, 'lg-1200': 1.1, 'lg-2000': 1.25 };
export const DEFAULT_LAYOUT = { batteryPos: 'top', batteryX: 0, payloadX: 0, slingM: 0 };

export function gearHeight(r) { return GEAR_H[r.P.gear?.id] || 0.3; }

// Rotor positions in the horizontal plane (same layout as the 3D model).
export function rotorPositions(r) {
  const { R, nArms, coax } = r.geom, off = Math.PI / nArms, out = [];
  for (let i = 0; i < nArms; i++) {
    const th = off + (2 * Math.PI * i) / nArms;
    for (const lvl of coax ? [1, -1] : [1]) out.push({ x: R * Math.cos(th), z: R * Math.sin(th), lvl, arm: i });
  }
  return out;
}

/* ------------------------------------------------------- mass properties */
// Lumped-mass model: every mass group of the evaluation is placed where it
// sits on the airframe (rods for arms, rings for distributed items, boxes for
// packs). Returns total mass, centre of gravity, inertia about the CoG and the
// rotor thrust distribution needed to hover with that CoG.
export function massProperties(d, r) {
  const L = { ...DEFAULT_LAYOUT, ...(d.layout || {}) };
  const { R, hubR, nArms, D } = r.geom, m = r.mass, items = [];
  const outer = (r.P.arm.shape === 'square' ? r.P.arm.b : r.P.arm.od) / 1000;
  const gap = outer + 0.004, gearH = gearHeight(r);
  const rotors = rotorPositions(r);
  // point(name, kg, x, y, z, Iself[xx,yy,zz]) ; Iself about the item's own centre
  const point = (name, kg, x, y, z, I = [0, 0, 0], group = name) => { if (kg > 0) items.push({ name, group, kg, x, y, z, I }); };
  const ring = (name, kg, rad, y) => point(name, kg, 0, y, 0, [kg * rad * rad / 2, kg * rad * rad, kg * rad * rad / 2]);
  const box = (kg, a, b, c) => [kg * (b * b + c * c) / 12, kg * (a * a + c * c) / 12, kg * (a * a + b * b) / 12];
  // Arms (rods from the hub to the motor)
  const armKg = m.arms / nArms, r0 = hubR * 0.35, len = R - r0;
  for (let i = 0; i < nArms; i++) {
    const th = Math.PI / nArms + (2 * Math.PI * i) / nArms, rc = r0 + len / 2;
    const Ia = armKg * len * len / 12;                         // about the rod centre, perpendicular axes
    const c = Math.cos(th), s = Math.sin(th);
    point('Arm tubes', armKg, rc * c, 0, rc * s, [Ia * s * s, Ia, Ia * c * c]);
  }
  // Motors, props, ESCs (+ cooling) at the rotor stations
  const motorDy = outer * 0.65 + 0.04;
  for (const p of rotors) {
    const y = p.lvl * motorDy;
    point('Motors', m.motors / rotors.length, p.x, y, p.z);
    point('Propellers', m.props / rotors.length, p.x, y + p.lvl * 0.05, p.z, [m.props / rotors.length * D * D / 24, m.props / rotors.length * D * D / 12, m.props / rotors.length * D * D / 24]);
    point('ESCs', m.escs / rotors.length, p.x * 0.85, 0, p.z * 0.85);
    point('Liquid cooling', (m.cooling || 0) / rotors.length, p.x * 0.8, -0.05, p.z * 0.8);
  }
  // Hub items
  point('Clamps & mounts', m.clamps * 0.5, 0, 0, 0, [0, 0, 0]);
  ring('Clamps & mounts', m.clamps * 0.5, R, 0);
  point('Center plates', m.plates, 0, 0, 0, box(m.plates, 2 * hubR, gap, 2 * hubR));
  point('Avionics', m.avionics, -hubR * 0.3, gap / 2 + 0.03, 0);
  ring('Wiring', m.wiring * 0.7, R / 2, 0);
  point('Wiring', m.wiring * 0.3, 0, 0, 0);
  ring('Hardware', m.hardware, R / 2, 0);
  point('HV junction box', m.hvBox || 0, -hubR * 0.4, -gap / 2 - 0.08, 0);
  // Battery: stacked on the top plate or hung under the bottom plate.
  const side = Math.cbrt(m.battery / 2100);                       // pack density ≈ 2.1 kg/L
  const by = L.batteryPos === 'bottom' ? -(gap / 2 + side / 2 + 0.01) : gap / 2 + side / 2 + 0.01;
  point('Battery', m.battery, L.batteryX / 1000, by, 0, box(m.battery, side * 1.6, side * 0.6, side * 1.05));
  // Landing gear: two skids
  const gk = m.gear / 2;
  for (const s of [-1, 1]) point('Landing gear', gk, 0, -gap / 2 - gearH / 2, s * hubR * 1.05, [gk * gearH * gearH / 12, gk * (hubR * 2.6) ** 2 / 12, gk * (hubR * 2.6) ** 2 / 12]);
  // Mission equipment, where the 3D model places it.
  let frontX = hubR * 0.7;
  for (const e of r.equip.items) {
    const kg = (e.massG || 0) / 1000;
    let x = 0, y = -gap / 2 - 0.08, z = 0;
    if (e.kind === 'camera' || e.kind === 'lidar') { x = frontX; frontX -= 0.12; y = -gap / 2 - 0.1; }
    else if (e.kind === 'tool') { x = (R + D / 2 + 0.12) * 0.55; y = gap / 2 + 0.06; }       // boom + end-effector reach forward
    else if (e.kind === 'chute') { x = -hubR * 0.3; y = gap / 2 + 0.1; z = -hubR * 0.45; }
    else if (e.kind === 'light') { x = -hubR * 0.45; }
    else if (e.kind === 'spray') { y = -gap / 2 - 0.25; }
    else if (e.kind === 'comp') { x = -hubR * 0.2; y = gap / 2 + 0.04; }
    point(e.model.replace(/\s*\(.*\)/, ''), kg, x, y, z, [0, 0, 0], 'Mission equipment');
  }
  // Alternative power (Phase 4): genset / fuel cell / tether module under the hub,
  // fuel or hydrogen cylinders beside it on the centreline.
  point('Power source', m.powerSrc || 0, -hubR * 0.15, -gap / 2 - 0.14, 0);
  point('Fuel / hydrogen', m.fuel || 0, hubR * 0.15, -gap / 2 - 0.12, 0);
  // Payload: a sling load acts at the hook in steady hover; a rigid load under the hub.
  const hasHook = r.equip.items.some((e) => e.kind === 'hook');
  const hookY = -gap / 2 - 0.12;
  const payY = hasHook ? hookY : -gap / 2 - Math.min(0.6 * gearH, 0.35);
  point('Payload', m.payload, L.payloadX / 1000, payY, 0, [0, 0, 0]);

  const total = items.reduce((s, i) => s + i.kg, 0);
  const cg = ['x', 'y', 'z'].reduce((o, k) => ({ ...o, [k]: items.reduce((s, i) => s + i.kg * i[k], 0) / total }), {});
  let Ixx = 0, Iyy = 0, Izz = 0;
  for (const i of items) {
    const dx = i.x - cg.x, dy = i.y - cg.y, dz = i.z - cg.z;
    Ixx += i.I[0] + i.kg * (dy * dy + dz * dz);
    Iyy += i.I[1] + i.kg * (dx * dx + dz * dz);
    Izz += i.I[2] + i.kg * (dx * dx + dy * dy);
  }
  // Rotor thrust distribution for hover with this CoG (least-norm solution of
  // ΣT = W, ΣT·x = W·cg.x, ΣT·z = W·cg.z for the symmetric layouts).
  const n = rotors.length, W = total * 9.80665;
  const sx = rotors.reduce((s, p) => s + p.x * p.x, 0), sz = rotors.reduce((s, p) => s + p.z * p.z, 0);
  const T = rotors.map((p) => W / n + (W * cg.x * p.x) / sx + (W * cg.z * p.z) / sz);
  const mean = W / n, tMax = Math.max(...T), tMin = Math.min(...T);
  const perRotorMax = r.perf.maxMid.totalThrustN / n;
  const groups = {};
  for (const i of items) groups[i.group] = (groups[i.group] || 0) + i.kg;
  return {
    total, cg, I: { roll: Ixx, yaw: Iyy, pitch: Izz }, items, groups, layout: L, hasHook, hookY, rotorPlaneY: motorDy, gearH,
    rotorLoad: { T, mean, max: tMax, min: tMin, imbalancePct: 100 * (tMax / mean - 1), worstUse: tMax / perRotorMax, perRotorMax },
    offsetMm: Math.hypot(cg.x, cg.z) * 1000,
  };
}

/* --------------------------------------------------------------- thermal */
// Steady-state and transient temperature of motor and ESC from the losses of
// the operating point: ΔT = P_loss·R_th, τ = m·c·R_th.
//  * Air-cooled outrunner in the rotor downwash: R_th = 1 / (h·A), A ≈ 0.045·m^(2/3) m²
//    (can surface vs mass), h ≈ 70 W/m²K (forced convection in the downwash).
//  * Liquid-cooled drives (EMRAX class): R_th ≈ 0.03 K/W to the coolant loop.
//  * ESC: 2.5 % of its throughput is lost; heat sink in the downwash.
// Limits: motor 120 °C (class-H windings / high-temp magnets, continuous ~100 °C), ESC 90 °C.
// These are estimates – confirm with a thrust-stand run that logs temperature.
export function thermalAnalysis(d, r) {
  const amb = d.mission.tempC;
  const M = r.P.motor, E = r.P.esc, integrated = !!M.integrated;
  const liquid = M.cooling === 'liquid';
  const mKg = (M.massG || 500) / 1000;
  const Rth = liquid ? 0.03 : 1 / (70 * 0.045 * Math.pow(mKg, 2 / 3));
  const tau = mKg * 500 * Rth;
  const escShare = integrated ? 0 : 0.025;
  const escMass = integrated ? 0 : (E?.massG || 200) / 1000;
  const escLiquid = E?.cooling === 'liquid';
  const RthE = escLiquid ? 0.05 : integrated ? 0 : 1 / (60 * 0.11 * Math.pow(escMass, 2 / 3));
  const tauE = escMass * 900 * RthE;
  // Motor losses: with a datasheet winding resistance (EMRAX class) the model's
  // own losses are physical. Otherwise the calibrated effective resistance also
  // absorbs prop-model error, so losses are scaled from the rated point instead:
  // ≈ 12 % copper loss at max current (∝ I²) + 2 % iron/bearing loss.
  const datasheetR = M.phaseRmOhm != null;
  const PinMax = r.perf.maxMid.motorInW, Imax = Math.max(1e-6, r.perf.maxMid.Imotor);
  const method = datasheetR ? 'datasheet winding resistance' : 'rated-point loss scaling (12 % copper at max current, 2 % iron)';
  const at = (op) => {
    if (!op) return null;
    const inW = op.motorInW, escW = escShare * inW;
    const motW = datasheetR ? Math.max(0, inW - op.shaftW - escW) : 0.02 * inW + 0.12 * PinMax * (op.Imotor / Imax) ** 2;
    const loss = motW + escW;
    return { inW, lossW: loss, motorLossW: motW, escLossW: escW, motorC: amb + motW * Rth, escC: integrated ? null : amb + escW * RthE, eff: inW > 0 ? op.shaftW / inW : 0 };
  };
  const hover = at(r.perf.hover), max = at(r.perf.maxMid);
  const LIM_M = 120, LIM_E = 90;
  // Time at full throttle, starting from hover equilibrium, until the limit.
  const timeTo = (T0, Tss, lim, tc) => (Tss <= lim ? Infinity : T0 >= lim ? 0 : -tc * Math.log((Tss - lim) / (Tss - T0)));
  const fullMotorS = hover && max ? timeTo(hover.motorC, max.motorC, LIM_M, tau) : null;
  const fullEscS = hover && max && !integrated ? timeTo(hover.escC, max.escC, LIM_E, tauE) : null;
  return { amb, Rth, tau, RthE, tauE, hover, max, limMotor: LIM_M, limEsc: LIM_E, fullMotorS, fullEscS, liquid, integrated, method };
}

/* ----------------------------------------------------------------- noise */
// Noise drivers only (no absolute dB): published multirotor noise models are
// fitted to drones below ~7 kg and do not extrapolate to heavy lift.
export function noiseDrivers(r) {
  const B = r.P.prop.blades || 2;
  const rpm = r.perf.hover?.rpm || 0;
  const tip = Math.PI * r.geom.D * rpm / 60;
  const mach = r.perf.tipMachHover;
  const bpf = (B * rpm) / 60;
  const cls = mach < 0.3 ? 'low' : mach < 0.45 ? 'moderate' : mach < 0.6 ? 'high' : 'very high';
  return { B, rpm, tip, mach, bpf, cls, diskLoading: r.perf.diskLoading, rotors: r.geom.nRot };
}

// Layout that brings the CoG over the hub (fore/aft): slide the battery along
// the top plate first (±90 % of the hub radius), then the payload tray (±R/2).
export function autoBalance(d, r) {
  const mp = r.mp, need = -mp.cg.x * mp.total;                 // kg·m of moment to move
  const L = { ...DEFAULT_LAYOUT, ...(d.layout || {}) };
  const clamp = (v, a) => Math.max(-a, Math.min(a, v));
  const b0 = L.batteryX / 1000, p0 = L.payloadX / 1000;
  const bKg = r.mass.battery, pKg = r.mass.payload;
  const b1 = bKg > 0 ? clamp(b0 + need / bKg, 0.9 * r.geom.hubR) : b0;
  const rem = need - (b1 - b0) * bKg;
  const p1 = pKg > 0 && Math.abs(rem) > 1e-6 ? clamp(p0 + rem / pKg, 0.5 * r.geom.R) : p0;
  return { ...L, batteryX: Math.round(b1 * 1000), payloadX: Math.round(p1 * 1000) };
}
