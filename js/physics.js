// LiftCAD physics core: atmosphere, propeller, BLDC motor, battery.
// Pure functions, no DOM. All SI units unless suffixed (…Kg, …G, …In, …Mm).

export const G0 = 9.80665;
export const IN = 0.0254;

/* ---------------------------------------------------------------- atmosphere */

// ISA pressure at altitude, density with the actual (user-given) temperature.
export function airDensity(altM = 0, tempC = 15) {
  const T0 = 288.15, L = 0.0065, P0 = 101325, R = 287.053;
  const p = P0 * Math.pow(1 - (L * altM) / T0, G0 / (R * L));
  return p / (R * (tempC + 273.15));
}

export function speedOfSound(tempC = 15) {
  return Math.sqrt(1.4 * 287.053 * (tempC + 273.15));
}

/* ---------------------------------------------------------------- propeller */
// Static propeller model:  T = Ct·ρ·n²·D⁴ ,  P = Cp·ρ·n³·D⁵  (n in rev/s).
// Three sources, best first:
//  1. Manufacturer static-performance fits (Mejzlik publishes thrust(rpm) and
//     torque(rpm) polynomials): Ct/Cp are least-squares fitted over the
//     working range (45–100 % of the rpm limit), referenced to ρ = 1.225.
//  2. Explicit ct/cp on the prop.
//  3. Ct from pitch/diameter and Cp from the figure of merit (momentum theory):
//     FM = Ct^1.5 / (√(π/2)·Cp).

const SQRT_HALF_PI = Math.sqrt(Math.PI / 2);
const RHO0 = 1.225;
const polyAt = (p, x) => p[0] * x * x + p[1] * x + p[2];
const coeffCache = new WeakMap();

export function propCoeffs(prop) {
  if (coeffCache.has(prop)) return coeffCache.get(prop);
  const D = prop.diaIn * IN;
  const pd = prop.pitchIn / prop.diaIn;
  let ct, cp, fm, source;
  if (prop.poly) {
    // Fit T = kT·n², Q = kQ·n² over the working range.
    let sT = 0, sQ = 0, s4 = 0;
    const r1 = prop.rpmLimit, r0 = 0.45 * r1;
    for (let k = 0; k <= 20; k++) {
      const rpm = r0 + ((r1 - r0) * k) / 20, n = rpm / 60;
      sT += polyAt(prop.poly.T, rpm) * n * n; sQ += polyAt(prop.poly.Q, rpm) * n * n; s4 += n ** 4;
    }
    ct = sT / s4 / (RHO0 * D ** 4);
    cp = (2 * Math.PI * sQ) / s4 / (RHO0 * D ** 5);
    fm = Math.pow(ct, 1.5) / (SQRT_HALF_PI * cp);
    source = 'manufacturer data';
  } else {
    ct = prop.ct ?? 0.022 + 0.16 * pd;
    fm = prop.fm ?? 0.74;
    cp = prop.cp ?? Math.pow(ct, 1.5) / (SQRT_HALF_PI * fm);
    source = prop.ct ? 'explicit' : 'pitch/FM estimate';
  }
  const pc = { D, ct, cp, fm, pd, source, rpmLimit: prop.rpmLimit || Infinity };
  coeffCache.set(prop, pc);
  return pc;
}

export function propThrust(pc, rho, n) { return pc.ct * rho * n * n * Math.pow(pc.D, 4); }
export function propPower(pc, rho, n) { return pc.cp * rho * n * n * n * Math.pow(pc.D, 5); }
export function propTorque(pc, rho, n) { return (pc.cp * rho * n * n * Math.pow(pc.D, 5)) / (2 * Math.PI); }
export function propNForThrust(pc, rho, T) { return Math.sqrt(Math.max(T, 0) / (pc.ct * rho * Math.pow(pc.D, 4))); }

// Ideal (momentum theory) hover power for thrust T on disc area A.
export function idealPower(T, rho, A) { return Math.pow(T, 1.5) / Math.sqrt(2 * rho * A); }

/* -------------------------------------------------------------------- motor */
// DC-equivalent BLDC/PMSM model with an *effective* resistance R (motor + drive
// + wiring) and no-load current I0:
//   Vm = I·R + rpm/KV        Q_motor = Kt·(I − I0)        Kt = 60 / (2π·KV)
// Coupled with prop torque Q = Cp·ρ·n²·D⁵/(2π) this is a closed-form quadratic in n.
// Limits (applied like a real controller would): prop rpm limit / motor speed
// limit and the motor's peak torque (controller current limit). When a limit
// bites, the drive reduces its effective output voltage (duty).

export function motorOperatingPoint(m, pc, rho, Vm, lim = null) {
  const Kt = 60 / (2 * Math.PI * m.kv);
  const a = (pc.cp * rho * Math.pow(pc.D, 5)) / (2 * Math.PI);
  const b = (Kt * 60) / (m.kv * m.R);
  const c = -Kt * (Vm / m.R - m.i0);
  let n = 0, limitedBy = null;
  if (c < 0) n = (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a);
  if (lim) {
    const nRpm = (lim.rpmMax || Infinity) / 60;
    const nTq = lim.torqueMax ? Math.sqrt(lim.torqueMax / a) : Infinity;
    if (n > nRpm && nRpm <= nTq) { n = nRpm; limitedBy = 'rpm'; }
    else if (n > nTq) { n = nTq; limitedBy = 'torque'; }
  }
  const rpm = n * 60;
  const torque = a * n * n;
  let I, VmEff = Vm;
  if (limitedBy) { I = torque / Kt + m.i0; VmEff = rpm / m.kv + I * m.R; }
  else I = n > 0 ? (Vm - rpm / m.kv) / m.R : 0;
  const shaftW = propPower(pc, rho, n);
  return { n, rpm, I, torque, thrustN: propThrust(pc, rho, n), shaftW, elecW: VmEff * I, VmEff, limitedBy };
}

export function limitsFor(motor, pc) {
  const rpmMax = Math.min(pc.rpmLimit || Infinity, motor.maxRpm || Infinity);
  return { rpmMax: Number.isFinite(rpmMax) ? rpmMax : null, torqueMax: motor.maxTorqueNm || null };
}

// Motor model parameters.
//  * Datasheet electrical data (KV + phase resistance, e.g. EMRAX): used directly,
//    R_eff = 3·R_phase (copper loss of three phases referred to the DC side)
//    + drive/cabling allowance; the max thrust is then *computed*.
//  * Otherwise: calibrate R so the model reproduces the datasheet max-thrust
//    point (100 % throttle at refV with the reference prop, sea level 15 °C).
//    When KV is unknown (integrated systems), it is estimated assuming loaded
//    rpm ≈ 72 % of no-load rpm (78 % for integrated FOC systems).
export function calibrateMotor(motor, refProp) {
  const rho = airDensity(0, 15);
  const pc = propCoeffs(refProp);
  if (motor.phaseRmOhm != null) {
    const R = (3 * motor.phaseRmOhm + (motor.driveRmOhm ?? 4)) / 1000;
    const i0 = motor.i0 ?? (0.004 * (motor.maxPowerW || 20000)) / motor.refV;
    const m = { kv: motor.kv, R, i0 };
    const op = motorOperatingPoint(m, pc, rho, motor.refV, limitsFor(motor, pc));
    return { kv: motor.kv, kvEstimated: false, R, i0, calibrated: true, source: 'datasheet R', modelMaxThrustKg: op.thrustN / G0, limitedBy: op.limitedBy };
  }
  const T = motor.maxThrustKg * G0;
  const nReq = propNForThrust(pc, rho, T);
  const kvEstimated = !motor.kv;
  const ratio = motor.loadedRatio ?? (motor.integrated ? 0.78 : 0.72);
  const kv = motor.kv || Math.round((nReq * 60) / (ratio * motor.refV));
  // No-load current: ~1.5 % of rated current is typical for large outrunners.
  const i0 = motor.i0 ?? Math.max(0.6, 0.015 * (motor.maxCurrentA || 60));
  // Bisection on R: thrust decreases monotonically with R.
  let lo = 1e-4, hi = 5, ok = true;
  const thrustAt = (R) => motorOperatingPoint({ kv, R, i0 }, pc, rho, motor.refV).thrustN;
  if (thrustAt(lo) < T) ok = false; // KV too low to ever reach the datasheet point
  for (let k = 0; k < 80 && ok; k++) {
    const mid = Math.sqrt(lo * hi);
    if (thrustAt(mid) > T) lo = mid; else hi = mid;
  }
  const R = ok ? Math.sqrt(lo * hi) : 1e-4;
  return { kv, kvEstimated, R, i0, calibrated: ok, source: 'calibrated to datasheet thrust', modelMaxThrustKg: motor.maxThrustKg };
}

/* ------------------------------------------------------------------ battery */
// Open-circuit voltage per cell vs state of charge, by chemistry.
const OCV = {
  lipo:      [[0, 3.30], [0.05, 3.55], [0.1, 3.65], [0.2, 3.72], [0.3, 3.76], [0.4, 3.80], [0.5, 3.84], [0.6, 3.88], [0.7, 3.94], [0.8, 4.00], [0.9, 4.08], [1, 4.20]],
  lihv:      [[0, 3.35], [0.05, 3.60], [0.1, 3.70], [0.2, 3.78], [0.3, 3.83], [0.4, 3.87], [0.5, 3.92], [0.6, 3.98], [0.7, 4.05], [0.8, 4.13], [0.9, 4.22], [1, 4.35]],
  semisolid: [[0, 3.20], [0.05, 3.45], [0.1, 3.55], [0.2, 3.63], [0.3, 3.68], [0.4, 3.72], [0.5, 3.76], [0.6, 3.81], [0.7, 3.88], [0.8, 3.96], [0.9, 4.06], [1, 4.20]],
  liion:     [[0, 3.00], [0.05, 3.20], [0.1, 3.32], [0.2, 3.45], [0.3, 3.54], [0.4, 3.62], [0.5, 3.69], [0.6, 3.77], [0.7, 3.86], [0.8, 3.95], [0.9, 4.06], [1, 4.20]],
};
export const NOMINAL_CELL_V = { lipo: 3.7, lihv: 3.8, semisolid: 3.7, liion: 3.6 };

export function cellOCV(chem, soc) {
  const t = OCV[chem] || OCV.lipo;
  const s = Math.min(1, Math.max(0, soc));
  for (let i = 1; i < t.length; i++) {
    if (s <= t[i][0]) {
      const [s0, v0] = t[i - 1], [s1, v1] = t[i];
      return v0 + ((s - s0) / (s1 - s0)) * (v1 - v0);
    }
  }
  return t[t.length - 1][1];
}

/* ------------------------------------------------------- propulsion system */
// A "rotor set" = N identical motor+prop units fed from one battery.
// sys: { motor:{kv,R,i0}, pc, rho, n:count, thrustFactor (installed×coax),
//        batt:{ chem, cellsS, capAh, Rpack }, avionicsW }

// Solve electrical state at throttle tau for given open-circuit pack voltage.
// The terminal voltage V solves V = Voc − I(V)·Rpack. Normal operation is the
// upper root; if there is none the pack cannot deliver the demanded power
// (voltage collapse) and the state at the best reachable voltage is returned
// with brownout = true.
export function systemAtThrottle(sys, tau, Voc) {
  const R = sys.batt.Rpack;
  const state = (V) => {
    const op = motorOperatingPoint(sys.motor, sys.pc, sys.rho, tau * V, sys.lim);
    const Itot = sys.n * (op.VmEff / V) * Math.max(op.I, 0) + sys.avionicsW / Math.max(V, 1);
    return { op, Itot, f: Voc - Itot * R - V };
  };
  let V = Voc, st = state(V), ok = false, brownout = false;
  for (let k = 0; k < 30; k++) {
    const Vn = Voc - st.Itot * R;
    if (Vn <= 0) break;
    if (Math.abs(Vn - V) < 1e-4 * Voc) { V = Vn; st = state(V); ok = true; break; }
    V = 0.5 * V + 0.5 * Vn; st = state(V);
  }
  if (!ok) {
    // Scan down from Voc for the first sign change of f, then bisect.
    let hi = Voc, fHi = state(hi).f, best = { V: hi, st: state(hi) };
    for (let k = 1; k <= 40; k++) {
      const lo = Voc * (1 - k / 41), sLo = state(lo);
      if (sLo.f > best.st.f) best = { V: lo, st: sLo };
      if (sLo.f >= 0 && fHi < 0) {
        let a = lo, b = hi;
        for (let j = 0; j < 40; j++) { const m = 0.5 * (a + b); if (state(m).f >= 0) a = m; else b = m; }
        V = a; st = state(V); ok = true; break;
      }
      hi = lo; fHi = sLo.f;
    }
    if (!ok) { V = best.V; st = best.st; brownout = true; }
  }
  const op = st.op, Itot = st.Itot;
  const effThrustN = op.thrustN * sys.thrustFactor;
  return {
    tau, brownout, duty: op.VmEff / V, V, Itot, Imotor: op.I, rpm: op.rpm, torque: op.torque, limitedBy: op.limitedBy,
    thrustN: op.thrustN, effThrustN, totalThrustN: effThrustN * sys.n,
    shaftW: op.shaftW, motorInW: op.VmEff * Math.max(op.I, 0),
    batteryW: V * Itot,
  };
}

// Throttle needed for a total effective thrust (N). Returns null if impossible.
export function solveThrottleForThrust(sys, totalN, Voc) {
  const max = systemAtThrottle(sys, 1, Voc);
  if (max.totalThrustN < totalN) return null;
  let lo = 0, hi = 1;
  for (let k = 0; k < 40; k++) {
    const mid = 0.5 * (lo + hi);
    if (systemAtThrottle(sys, mid, Voc).totalThrustN < totalN) lo = mid; else hi = mid;
  }
  return systemAtThrottle(sys, hi, Voc);
}

// Hover endurance by integrating over the discharge curve (SoC 100% → 1−DoD).
// The hover operating point is re-solved as pack voltage sags.
export function hoverEndurance(sys, weightN, dod = 0.8, steps = 24) {
  const capAs = sys.batt.capAh * 3600;
  let t = 0, energyWh = 0, minMargin = Infinity;
  const dq = (capAs * dod) / steps;
  for (let i = 0; i < steps; i++) {
    const soc = 1 - (dod * (i + 0.5)) / steps;
    const Voc = sys.batt.cellsS * cellOCV(sys.batt.chem, soc);
    const st = solveThrottleForThrust(sys, weightN, Voc);
    if (!st) return { minutes: t / 60, energyWh, cutoff: soc, minThrottleMargin: 0 };
    t += dq / st.Itot;
    energyWh += (dq / st.Itot) * st.batteryW / 3600;
    minMargin = Math.min(minMargin, 1 - st.tau);
  }
  return { minutes: t / 60, energyWh, cutoff: null, minThrottleMargin: minMargin };
}

// Forward flight (level, steady). Momentum theory with Glauert's induced
// velocity vi⁴ + V²vi² = vh⁴ (thrust tilted to balance drag), profile power
// from hover with the advance-ratio growth (1 + 4.65 μ²), and parasite
// power from a flat-plate drag area f. The hover split between induced and
// profile power comes from the model's own hover shaft power, so forward
// flight is consistent with the calibrated hover point.
// A rotor-interaction factor (rear rotors in the front rotors' wake) raises
// induced power by up to 15 % as speed builds.
export function forwardFlightModel({ W, rho, A, hoverShaftW, tipSpeed, f, Tmax, maxTiltDeg = 35 }) {
  const vh = Math.sqrt(W / (2 * rho * A));
  let kappa = 1.15, P0 = hoverShaftW - kappa * W * vh;
  if (P0 < 0.1 * hoverShaftW) { P0 = 0.1 * hoverShaftW; kappa = (0.9 * hoverShaftW) / (W * vh); }
  const maxTilt = (maxTiltDeg * Math.PI) / 180;
  const at = (V) => {
    const D = 0.5 * rho * V * V * f;
    const T = Math.hypot(W, D);
    const tilt = Math.atan2(D, W);
    const vhT2 = T / (2 * rho * A);
    const vi = Math.sqrt((-V * V + Math.sqrt(V ** 4 + 4 * vhT2 * vhT2)) / 2);
    const kint = 1 + 0.15 * (1 - Math.exp(-V / vh));
    const mu = V / tipSpeed;
    const Pi = kappa * kint * T * vi, Pp = P0 * (1 + 4.65 * mu * mu), Pd = D * V;
    const shaftW = Pi + Pp + Pd;
    return { V, D, T, tilt, Pi, Pp, Pd, shaftW, ratio: shaftW / hoverShaftW, feasible: tilt <= maxTilt && T <= Tmax };
  };
  return { vh, kappa, P0, at };
}
