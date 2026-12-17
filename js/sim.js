// Load-case dynamics simulation (Phase 5, extended).
//
// A planar rigid-body model of the evaluated design flown through a set of
// load cases – take-off, landing, hard landing, landing next to a platform
// edge, fast descent into the vortex ring state, fast climb, sling pick-up,
// payload release, braking stop, gusts, turbulence, wind shear and a motor
// failure.
//
//  * plane: pitch (wind on the nose) or roll (wind from the side); x is the
//    wind axis, z up (height above the ground datum), θ the attitude angle
//    (positive = rotor plane tilts so thrust points to −x).
//  * every rotor has a first-order thrust lag with a slew limit (rotor + motor
//    inertia against aerodynamic and back-EMF damping, torque headroom). Its
//    state is the static thrust at the current rpm; the thrust it really makes
//    is that times
//      – the inflow factor at constant rpm: blade-element theory with Johnson's
//        empirical vortex-ring-state inflow model (js/rotoraero.js), from the
//        rotor's own axial and in-plane air velocity (climb, descent, wind,
//        tilt, pitch rate),
//      – the ground-effect factor of Kan et al. 2019 (multirotor flight data)
//        from the rotor's height above the surface below it, with partial
//        cover at a platform edge,
//      – an unsteady fluctuation while in the vortex ring state;
//  * airframe drag, rotor H-force (≈ T·V/V_tip), landing gear as two
//    spring-damper feet with Coulomb friction, a slung payload as a point
//    mass on a tension-only elastic cable with ground contact;
//  * cascaded controller like a PX4/ArduPilot multirotor: position/velocity
//    tracking of an acceleration-limited reference with feed-forward,
//    attitude PID, allocation with attitude priority, take-off spool-up,
//    weight-on-gear integrator freeze, land detector and spool-down.
// RK4, dt = 2 ms. All results are model estimates.

import { rotorPositions } from './engineering.js';
import { windModel } from './mission.js';
import { propCoeffs } from './physics.js';
import { KAN_K, GE_ZMIN, geWashout, discFraction, thrustTable, bladeBeta, vrsSeverity, vrsBoundary } from './rotoraero.js';

const G = 9.80665;
const QMAX = 90 / (180 / Math.PI);                       // attitude-rate limit, rad/s (est.)
const DEG = 180 / Math.PI;

export const CASE_GROUPS = [
  ['ground', 'Take-off & landing'],
  ['vertical', 'Vertical flight'],
  ['payload', 'Payload & manoeuvres'],
  ['wind', 'Wind & failures'],
];

export const SCENARIOS = {
  takeoff: { group: 'ground', label: 'Take-off', hint: 'Spool-up on the ground, lift-off through the ground cushion and climb to the take-off height at the take-off speed (PX4 default 1.5 m/s), then hold.' },
  landing: { group: 'ground', label: 'Landing', hint: 'Descent at the descent speed to 10 m, then the final descent at the landing speed (ArduPilot default 0.5 m/s) through the ground cushion; land detector and spool-down.' },
  hardland: { group: 'ground', label: 'Hard landing', hint: 'Touchdown without the final slow-down at the limit-drop speed of 14 CFR 27.725 (13 in free drop ⇒ 2.54 m/s; 3.1 m/s for the 27.727 reserve-energy drop). Checks gear load and bounce.' },
  edge: { group: 'ground', label: 'Platform-edge landing', hint: 'Landing on an elevated platform (nacelle roof, deck, rooftop) with the edge just beyond the landing gear: rotors past the edge lose their ground effect, so the thrust becomes asymmetric at touchdown.' },
  vrs: { group: 'vertical', label: 'Fast descent (VRS)', hint: 'Vertical descent at the set rate, then arrest and hold. Between Vz/vh ≈ −0.45 and −1.5 the wake recirculates through the rotor (vortex ring state): thrust drops and fluctuates (Johnson, NASA TP-2005-213477).' },
  climb: { group: 'vertical', label: 'Fast climb & stop', hint: 'Vertical climb at the set rate, then stop. Climb inflow lowers the thrust at a given rpm (blade-element theory), so the rotors need extra rpm.' },
  pickup: { group: 'payload', label: 'Sling pick-up', hint: 'Payload on the ground with 0.3 m slack in the sling; the drone climbs slowly until the cable takes the load (snatch) and lifts it 3 m. External-load limit load factor 2.5 (14 CFR 27.865).', needs: 'sling' },
  release: { group: 'payload', label: 'Payload release', hint: 'Hover with the payload, then the hook opens: the drone is suddenly lighter and balloons until the altitude loop catches it.', needs: 'payload' },
  brake: { group: 'payload', label: 'Braking stop', hint: 'Cruise into the wind at the set speed, then stop at the set deceleration: overshoot, tilt and payload swing.' },
  gust: { group: 'wind', label: '1-cosine gust', hint: 'Discrete gust: wind rises smoothly to +amplitude and back over the gust duration (certification-style design gust).' },
  turb: { group: 'wind', label: 'Turbulence (Dryden)', hint: 'Continuous random turbulence, Dryden spectrum with MIL-F-8785C low-altitude length scales, frozen field carried by the mean wind.' },
  step: { group: 'wind', label: 'Wind step / shear front', hint: 'Mean wind jumps by the amplitude within 0.5 s and stays (gust front, leaving a building\'s lee).' },
  motor: { group: 'wind', label: 'Motor failure', hint: 'One rotor on the wind axis stops at the event time; failure is detected and re-allocated after 0.2 s.' },
};
const GROUND_CASES = new Set(['takeoff', 'landing', 'hardland', 'edge']);
const HOLD_CASES = new Set(['gust', 'turb', 'step', 'motor']);
const LAND_CASES = new Set(['landing', 'hardland', 'edge']);

export function defaultSimParams(design, r) {
  const hasHook = r?.mp?.hasHook;
  const base = {
    scenario: 'takeoff',
    axis: 'pitch',
    windMs: 5, windSrc: 'default',
    altM: 30,
    amp: 8, dir: 'h', t0: 5, dur: 3,
    ti: 20, seed: 1,
    slingM: hasHook ? (design?.layout?.slingM || 5) : 0,
    payloadCdA: null,                                       // null → estimate from payload mass
    antiSway: false,
    duration: 30,                                           // wind & failure cases
    // ground, gear, aerodynamics
    gearDefl: 25,                                           // mm static deflection (est.)
    gearLimit: 3,                                           // limit load factor of the gear (est.)
    geModel: 'kan',                                         // kan | cb | off
    vrsAmp: 30,                                             // % peak VRS thrust fluctuation (est.)
    cableStrain: 1,                                         // % sling stretch at payload weight (est.)
    // case settings
    toHeight: 10, toSpeed: 1.5,
    descSpeed: 1.5, landSpeed: 0.5, tdSpeed: 2.54, edgeGap: 0.25,
    vrsRate: null, climbRate: 5,
    pickSpeed: 0.3, cruise: 8, brakeAcc: 2.5,
  };
  return { ...base, ...missionWind(design, base.altM) };
}

// Mean wind and gust amplitude from the mission plan's weather (Open-Meteo or
// manual), carried to the work height with the planner's power-law profile.
export function missionWind(design, altM) {
  const wx = design?.plan?.weather;
  if (!wx || wx.wind10 == null) return {};
  const wm = windModel(wx);
  const U = wm.speed(altM);
  const out = { windMs: Math.round(U * 10) / 10, windSrc: `mission weather${wx.source ? ' (' + wx.source + ')' : ''}` };
  if (wx.gust10 != null && wx.gust10 > wx.wind10) out.amp = Math.round((wx.gust10 - wx.wind10) * (U / Math.max(0.5, wx.wind10)) * 10) / 10;
  return out;
}

// Reproducible pseudo-random numbers (mulberry32) + Box–Muller.
function rng(seed) {
  let a = (seed >>> 0) || 1;
  const u = () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return () => Math.sqrt(-2 * Math.log(u() + 1e-12)) * Math.cos(2 * Math.PI * u());
}

// Applicability of a case to a design.
export function caseApplies(id, r, p = {}) {
  const c = SCENARIOS[id]; if (!c) return { ok: false, why: 'unknown case' };
  const pay = (r?.mass?.payload || 0) > 0, hook = r?.mp?.hasHook && pay;
  if (c.needs === 'sling' && !(hook && (p.slingM ?? 5) > 0.2)) return { ok: false, why: hook ? 'set a sling length' : 'needs a cargo hook with payload' };
  if (c.needs === 'payload' && !pay) return { ok: false, why: 'no payload on this design' };
  return { ok: true };
}

/* ---------------------------------------------------------------- model */
// Physical parameters of the planar model, from an evaluation result.
export function simModel(design, r, p) {
  const mp = r.mp, perf = r.perf, P = r.P;
  const rho = perf.rho;
  const rot = rotorPositions(r);
  const n = rot.length;
  const mPayAll = r.mass.payload || 0;
  const detach = !!p.detach;                                   // sling load not hooked on (ground cases)
  const sling = mp.hasHook && mPayAll > 0 && p.slingM > 0.2 && !detach;
  // Body = everything except a slung (or detached) payload.
  const items = (sling || (detach && mp.hasHook)) ? mp.items.filter((i) => i.group !== 'Payload') : mp.items;
  const mPay = detach && mp.hasHook ? 0 : mPayAll;
  const mB = items.reduce((s, i) => s + i.kg, 0);
  const lat = p.axis === 'roll' ? 'z' : 'x';
  const cgL = items.reduce((s, i) => s + i.kg * i[lat], 0) / mB;
  const cgY = items.reduce((s, i) => s + i.kg * i.y, 0) / mB;
  const Iidx = p.axis === 'roll' ? 0 : 2;
  let I = 0;
  for (const i of items) I += i.I[Iidx] + i.kg * ((i[lat] - cgL) ** 2 + (i.y - cgY) ** 2);
  // Rotor arms on the simulated axis, relative to the body CoG. The plane is
  // mirrored so the wind (+x) blows onto the nose (pitch) or the right side
  // (roll): sim x = −(body x | body z).
  const arm = rot.map((q) => -((p.axis === 'roll' ? q.z : q.x) - cgL));
  // Thrust limits (installed, effective) and hover point.
  const TmaxTot = perf.maxMid.totalThrustN;
  const Tmax = TmaxTot / n;
  const Tmin = 0.03 * Tmax;                                     // ESC idle floor
  const hov = perf.hover;
  const eff = hov.effThrustN && hov.thrustN ? hov.effThrustN / hov.thrustN : 1;
  // Rotor time constant: J / (dQ/dω|aero + kt²/R) – a voltage-driven motor.
  const D = r.geom.D, Rp = D / 2;
  const propKg = (P.prop.massG || 0) > 0 ? P.prop.massG / 1000 : 0.12 * Math.pow(D, 2.5);
  const bellKg = 0.3 * (P.motor.massG || 0) / 1000, bellR = 0.25 * Math.cbrt((P.motor.massG || 500) / 1000) * 0.2;
  const J = propKg * D * D / 12 + bellKg * bellR * bellR;
  const wH = (hov.rpm * 2 * Math.PI) / 60;
  const Qh = hov.torque || hov.shaftW / Math.max(1, wH);
  const kt = 60 / (2 * Math.PI * perf.cal.kv);
  const damp = 2 * Qh / Math.max(1, wH) + kt * kt / Math.max(1e-4, perf.cal.R);
  const tauRaw = J / damp;
  const tauM = Math.min(0.6, Math.max(0.04, tauRaw + 0.015));    // + ESC / FC filtering
  const Qmax = perf.maxMid.torque || perf.maxMid.shaftW / Math.max(1, (perf.maxMid.rpm * 2 * Math.PI) / 60);
  const wdotMax = Math.max(1, (Qmax - Qh) / J);
  const slew = 2 * (hov.thrustN * eff) / Math.max(1, wH) * wdotMax;      // N/s per rotor
  // Aerodynamics
  const fTot = r.ff?.f ?? 0.04 * Math.pow(perf.auw, 2 / 3);
  const payF = mp.hasHook && mPayAll > 0 ? 0.006 * Math.pow(mPayAll, 2 / 3) : 0;
  const fBody = Math.max(0.01, fTot - payF);
  const fVert = 0.5 * (Math.PI * (r.geom.hubR) ** 2) + 0.15 * fBody; // plates + arms seen from above
  const Arot = r.geom.discArea / n;                             // per rotor (coax pairs share a disc)
  const W = (mB + (sling ? mPay : 0)) * G;
  const vh = Math.sqrt(W / (2 * rho * r.geom.discArea));
  const vTip = Math.max(30, (Math.PI * D * hov.rpm) / 60);
  const payCdA = p.payloadCdA ?? (mPayAll > 0 ? 1.05 * Math.pow(mPayAll / 400, 2 / 3) : 0);
  // Body-frame geometry (relative to the CoG): hook, gear feet, rotor discs.
  const halfGap = -mp.hookY - 0.12;
  const hook = { l: cgL, y: mp.hookY - cgY };
  const footY = -halfGap - mp.gearH - cgY;
  const footL = (p.axis === 'roll' ? 1.05 : 1.3) * r.geom.hubR;
  const rotY = rot.map((q) => q.lvl * (mp.rotorPlaneY + 0.05) - cgY);
  const hoverPerRotorW = (hov.batteryW - (r.perf.hover.auxW || 0)) / n;
  const pcf = propCoeffs(P.prop);
  const ct = pcf.ct, pd = pcf.pd;
  const beta = bladeBeta(ct, pd);
  return {
    rho, n, arm, mB, I, mPay, sling, detach, L: p.slingM, Tmax, Tmin, TmaxTot, tauM, tauRaw, slew, J,
    fBody, fVert, vh, Arot, vTip, payCdA, hook, W, mTot: W / G, hoverPerRotorW, hoverBattW: hov.batteryW,
    rigidPay: !sling && mPay > 0, cgL, cgY, rotY, footY, footL, Rp, D, ct, pd, beta,
    payBoxH: 0.8 * Math.max(0.25, Math.cbrt(Math.max(1, mPayAll) / 400)),
    hubR: r.geom.hubR, gearH: mp.gearH,
  };
}

/* ---------------------------------------------------------------- wind */
function windField(p) {
  const Uref = p.windMs, zRef = Math.max(5, p.altM);
  const sc = p.scenario;
  // Power-law profile (α = 0.14, open terrain) around the work height.
  const prof = (z) => Math.pow(Math.min(300, Math.max(2, z)) / zRef, 0.14);
  let turb = null;
  if (sc === 'turb') {
    // MIL-F-8785C low altitude (h in ft): L_w = h, L_u = h/(0.177+0.000823h)^1.2,
    // σ_w = σ_u·(0.177+0.000823h)^0.4. σ_u from the turbulence intensity.
    const hft = zRef / 0.3048, k = 0.177 + 0.000823 * hft;
    const Lu = (hft / Math.pow(k, 1.2)) * 0.3048, Lw = hft * 0.3048;
    const su = (p.ti / 100) * Math.max(Uref, 2), sw = su * Math.pow(k, 0.4);
    turb = { Lu, Lw, su, sw, u: 0, w: 0, w2: 0, rn: rng(p.seed) };
  }
  return {
    turb,
    mean: (z) => Uref * prof(z),
    // Advance the random state by dt (outside the RK4 sub-steps).
    step(t, dt) {
      if (!turb) return;
      const V = Math.max(Uref, 1);
      const au = Math.exp(-V * dt / turb.Lu), aw = Math.exp(-V * dt / turb.Lw);
      turb.u = au * turb.u + turb.su * Math.sqrt(1 - au * au) * turb.rn();
      // vertical: second stage gives the Dryden w-spectrum's roll-off
      turb.w2 = aw * turb.w2 + turb.sw * Math.sqrt(1 - aw * aw) * turb.rn();
      turb.w = aw * turb.w + (1 - aw) * turb.w2 * 1.6;
    },
    at(t, z) {
      let wx = Uref * prof(z), wz = 0;
      if (sc === 'gust' && t >= p.t0 && t <= p.t0 + p.dur) {
        const g = (p.amp / 2) * (1 - Math.cos((2 * Math.PI * (t - p.t0)) / p.dur));
        if (p.dir === 'v') wz += g; else wx += g;
      } else if (sc === 'step' && t >= p.t0) {
        const g = p.amp * Math.min(1, (t - p.t0) / 0.5);
        if (p.dir === 'v') wz += g; else wx += g;
      } else if (turb) { wx += turb.u; wz += turb.w; }
      return { wx, wz };
    },
  };
}

// Acceleration- and jerk-limited reference along one axis (like PX4's
// jerk-limited auto trajectories): go to `pos` at up to vmax, or hold the
// velocity `vel`.
const JERK = 4;                                                 // m/s³ (PX4 MPC_JERK_AUTO default)
function refStep(st, tgt, a, dt) {
  let vc;
  if (tgt.vel != null) vc = tgt.vel;
  else {
    const d = tgt.pos - st.p;
    vc = Math.sign(d) * Math.min(tgt.vmax, Math.sqrt(2 * a * 0.7 * Math.abs(d)));
    if (Math.abs(d) < 2e-3 && Math.abs(st.v) < 2e-3 && Math.abs(st.a) < 0.02) { st.v = 0; st.a = 0; st.p = tgt.pos; return; }
  }
  const Tv = Math.max(0.05, 1.2 * a / JERK);                    // velocity time constant compatible with the jerk
  const aDes = Math.max(-a, Math.min(a, (vc - st.v) / Tv));
  st.a += Math.max(-JERK * dt, Math.min(JERK * dt, aDes - st.a));
  st.v += st.a * dt; st.p += st.v * dt;
}

/* ------------------------------------------------------------ simulate */
export function simulate(design, r, params = {}) {
  const res = simulateOnce(design, r, params);
  // Hard landing: the ground cushion slows the drone in the last rotor radius, so the
  // commanded descent is raised (secant iteration) until the contact speed equals the
  // drop-test speed of 14 CFR 27.725 / 27.727.
  if (!res.ok || res.params.scenario !== 'hardland' || params.hardCmd != null) return res;
  const td = Math.abs(res.params.tdSpeed);
  let a = { c: td, v: res.metrics.vTouch }, best = res;
  if (a.v == null) return res;
  let b = { c: td * td / a.v, v: null };
  for (let k = 0; k < 4 && Math.abs(best.metrics.vTouch - td) > 0.02; k++) {
    const rk = simulateOnce(design, r, { ...params, hardCmd: b.c });
    if (!rk.ok || rk.metrics.vTouch == null) break;
    b.v = rk.metrics.vTouch;
    if (Math.abs(b.v - td) < Math.abs(best.metrics.vTouch - td)) best = rk;
    const slope = (b.v - a.v) / (b.c - a.c);
    const next = Math.abs(slope) > 1e-3 ? b.c + (td - b.v) / slope : b.c * td / b.v;
    a = b; b = { c: Math.min(3 * td, Math.max(td, next)), v: null };
  }
  return best;
}

function simulateOnce(design, r, params) {
  const p = { ...defaultSimParams(design, r), ...params };
  if (!r?.perf?.hover || !r.mp) return { ok: false, error: 'The design cannot hover – nothing to simulate.' };
  const sc = SCENARIOS[p.scenario] ? p.scenario : 'gust';
  p.scenario = sc;
  const app = caseApplies(sc, r, p);
  if (!app.ok) return { ok: false, na: true, error: `Not applicable: ${app.why}.` };
  const groundCase = GROUND_CASES.has(sc), hold = HOLD_CASES.has(sc);
  const M = simModel(design, r, { ...p, detach: groundCase && r.mp.hasHook });
  const wind = windField(p);
  const n = M.n, dt = 0.002, rho = M.rho;
  const tab = thrustTable(M.beta);
  const R = M.Rp;

  /* ---------- case set-up */
  const hGear = -M.footY;                                      // CoG above the gear bottom
  const defl = Math.max(0.005, p.gearDefl / 1000);
  const zGround = hGear - defl;                                // CoG height standing on the gear
  const edge = sc === 'edge' ? { x: M.footL + Math.max(0, p.edgeGap), drop: 80 } : null;
  const groundAt = edge ? (x) => (x <= edge.x ? 0 : -edge.drop) : () => 0;
  const aZ = 2.5, aX = sc === 'brake' ? Math.max(0.5, p.brakeAcc) : 2.5;   // reference accelerations (typical autopilot)
  const vrsRate = p.vrsRate ?? Math.max(1, Math.round(0.7 * M.vh * 2) / 2);
  let z0 = p.altM, vx0 = 0, T_END = p.duration, pre = 8, onGround0 = false;
  let tRel = null, tFail = null, tBrake = null;
  const slack0 = 0.3;
  switch (sc) {
    case 'takeoff': z0 = zGround; onGround0 = true; pre = 0.5; T_END = 1.5 + p.toHeight / Math.max(0.2, p.toSpeed) + 9; break;
    case 'landing': z0 = zGround + 15; pre = 1; T_END = 5 / Math.max(0.2, p.descSpeed) + 10 / Math.max(0.1, p.landSpeed) + 8; break;
    case 'hardland': z0 = zGround + 6; pre = 1; T_END = 9; break;
    case 'edge': z0 = zGround + 4; pre = 1; T_END = 4 / Math.max(0.1, p.landSpeed) + 8; break;
    case 'vrs': z0 = 150; pre = 1; T_END = 3 + 60 / vrsRate + 2 * vrsRate / aZ + 12; break;
    case 'climb': z0 = 30; pre = 1; T_END = 3 + 40 / Math.max(0.5, p.climbRate) + 2 * p.climbRate / aZ + 10; break;
    case 'pickup': z0 = M.payBoxH + M.L + slack0 - M.hook.y; pre = 1; T_END = 2 + 3.3 / Math.max(0.05, p.pickSpeed) + 12; break;
    case 'release': z0 = p.altM; pre = 2; tRel = 3; T_END = 18; break;
    case 'brake': z0 = p.altM; vx0 = -Math.abs(p.cruise); pre = 2; tBrake = 3; T_END = 3 + Math.abs(p.cruise) / aX + 15; break;
    case 'motor': tFail = p.t0; break;
    default: break;
  }
  T_END = Math.min(150, Math.max(5, T_END));

  /* ---------- trim */
  // Horizontal aerodynamic force (+x) at relative air speed U, thrust T.
  const payArea = M.sling || M.rigidPay ? M.payCdA : 0;
  const aeroFx = (U, T) => 0.5 * rho * (M.fBody + payArea) * U * Math.abs(U) + T * U / M.vTip;
  const mPayAir = M.sling && sc !== 'pickup' ? M.mPay : 0;     // slung load hanging at the start
  const W0 = (M.mB + mPayAir) * G;
  const trimAt = (U, W) => {
    let th = 0, T = W, phi = 0, cab = mPayAir * G;
    for (let k = 0; k < 8; k++) {
      const Dp = mPayAir ? 0.5 * rho * M.payCdA * U * Math.abs(U) : 0;
      phi = mPayAir ? Math.atan2(Dp, mPayAir * G) : 0;
      cab = mPayAir ? Math.hypot(Dp, mPayAir * G) : 0;
      const Fx = 0.5 * rho * M.fBody * U * Math.abs(U) + (M.rigidPay ? 0.5 * rho * M.payCdA * U * Math.abs(U) : 0) + T * U / M.vTip + Dp;
      T = Math.hypot(Fx, W); th = Math.atan2(Fx, W);
    }
    return { th, T, phi, cab };
  };
  const Uinit = wind.mean(z0) - vx0;
  const tr = trimAt(Uinit, W0);
  const thTrim = tr.th, phiTrim = tr.phi, cableT = tr.cab;
  const cableStatic = Math.max(0.01, (p.cableStrain / 100) * M.L);
  const kCab = M.sling ? (M.mPay * G) / cableStatic : 0;
  const cCab = M.sling ? 2 * 0.15 * Math.sqrt(kCab * M.mPay) : 0;
  const kG = (M.mB * G / 2) / defl, cG = 2 * 0.3 * Math.sqrt(kG * M.mB / 2);   // per foot, ζ ≈ 0.3 (est.)
  const kP = M.mPay > 0 ? M.mPay * G / 0.005 : 0, cP = M.mPay > 0 ? 2 * 0.5 * Math.sqrt(kP * M.mPay) : 0;
  const muG = 0.5;

  /* ---------- controller gains */
  // (_wa/_wp: test hooks to override the gains)
  // Attitude bandwidth from the rotor lag (PD on I·s² with a first-order lag
  // is stable up to ω·τ ≈ 1.6; 0.8 leaves margin) and from the thrust slew
  // limit (large rotors with strong motors are slew- not lag-limited; above
  // ≈ 2.8·slew/T_hover the rate limit turns attitude corrections into a limit
  // cycle). Position loop a quarter of that and, with a sling, below half the
  // pendulum frequency √(g/L) – faster position loops pump the swing mode (as
  // with real slung-load autopilots).
  const wa = p._wa ?? Math.min(12, 0.8 / M.tauM, 2.8 * M.slew / (M.W / n), Math.max(1.5, 0.8 / M.tauM));
  const wPend = M.sling ? Math.sqrt(G / M.L) : Infinity;
  const wp = p._wp ?? Math.min(wa / 4, 0.5 * wPend), wz = wa / 3, zeta = 0.8;
  const maxTilt = 35 / DEG;
  const kSway = p._ks ?? (M.sling ? Math.min(1, Math.max(0, (wa / wPend - 1.5) / 1.5)) : 0);
  const ctl = {
    ix: 0, iz: 0, ia: 0,
    kp: wp * wp, kd: 2 * zeta * wp, ki: wp * wp * wp / 4,
    kzp: wz * wz, kzd: 2 * zeta * wz, kzi: wz * wz * wz / 4,
    kap: wa * wa, kad: 2 * zeta * wa, kai: wa * wa * wa / 8,
    mEst: W0 / G,                                              // mass the autopilot is tuned for
  };

  /* ---------- state: [x, z, th, vx, vz, q, px, pz, pvx, pvz, T0..Tn-1] */
  const S = new Float64Array(10 + n);
  const alive = new Array(n).fill(true);
  const failIdx = (() => {                                    // the outermost rotor on the +x side
    let best = 0;
    for (let i = 1; i < n; i++) if (M.arm[i] > M.arm[best] + 1e-6) best = i;
    return best;
  })();
  const allocate = (Tc, Mc, mask, floor = M.Tmin) => {
    let s0 = 0, s1 = 0, s2 = 0;
    for (let i = 0; i < n; i++) if (mask[i]) { s0++; s1 += M.arm[i]; s2 += M.arm[i] ** 2; }
    const det = s0 * s2 - s1 * s1;
    let a, b;
    if (det > 1e-9) { a = (Tc * s2 - Mc * s1) / det; b = (s0 * Mc - s1 * Tc) / det; } else { a = Tc / s0; b = 0; }
    const out = new Array(n);
    let hi = -Infinity, lo = Infinity;
    for (let i = 0; i < n; i++) {
      out[i] = mask[i] ? a + b * M.arm[i] : 0;
      if (mask[i]) { hi = Math.max(hi, out[i]); lo = Math.min(lo, out[i]); }
    }
    // Attitude priority: shift collective to stay inside the limits, then clip.
    let sat = false;
    if (hi > M.Tmax) { const sh = Math.min(hi - M.Tmax, lo - floor); for (let i = 0; i < n; i++) if (mask[i]) out[i] -= Math.max(0, sh); sat = true; }
    else if (lo < floor) { const sh = Math.min(floor - lo, M.Tmax - hi); for (let i = 0; i < n; i++) if (mask[i]) out[i] += Math.max(0, sh); sat = true; }
    for (let i = 0; i < n; i++) if (mask[i]) {
      if (out[i] > M.Tmax + 1e-9 || out[i] < floor - 1e-9) sat = true;
      out[i] = Math.min(M.Tmax, Math.max(floor, out[i]));
    }
    return { cmd: out, sat };
  };
  const hookW = (s) => {
    const c = Math.cos(s[2]), sn = Math.sin(s[2]);
    const rx = M.hook.l * c - M.hook.y * sn, rz = M.hook.l * sn + M.hook.y * c;
    return { x: s[0] + rx, z: s[1] + rz, rx, rz, vx: s[3] - s[5] * rz, vz: s[4] + s[5] * rx };
  };

  /* ---------- per-rotor aerodynamics */
  // VRS fluctuation: half common to all rotors (one recirculating wake around
  // the vehicle), half per rotor (est.).
  const noise = new Float64Array(n), noiseRn = rng(p.seed * 7 + 3);
  let noiseC = 0;
  const vrsRms = Math.max(0, p.vrsAmp) / 100 / 2;              // peak ≈ 2 × RMS
  const geTerm = p.geModel === 'off' ? () => 0
    : p.geModel === 'cb' ? (h, Vin, vi) => ((R / (4 * Math.max(0.3 * R, h))) ** 2) / (1 + (Vin / Math.max(0.1, vi)) ** 2)
      : (h, Vin) => (KAN_K / Math.max(GE_ZMIN, h / R)) * geWashout(Vin / M.vh);
  const aero = { ge: new Float64Array(n), tau: new Float64Array(n), sev: new Float64Array(n), Z: new Float64Array(n), X: new Float64Array(n), h: new Float64Array(n) };
  const Th1 = (q) => Math.max(q, 0.02 * M.W / n);
  // Thrust factor of rotor i at state s and wind w; fills aero.* for records.
  function rotorFactor(i, s, w, c, sn) {
    const l = M.arm[i], y = M.rotY[i];
    const rx = l * c - y * sn, rz = l * sn + y * c;
    const vrx = s[3] - s[5] * rz - w.wx, vrz = s[4] + s[5] * rx - w.wz;   // rotor through the air
    const Vc = -vrx * sn + vrz * c;                                         // along the thrust axis (climb +)
    const ipx = vrx + Vc * sn, ipz = vrz - Vc * c, Vin = Math.hypot(ipx, ipz);
    const vh0 = Math.sqrt(Th1(s[10 + i]) / (2 * rho * M.Arot));
    const Z0 = Vc / vh0, X0 = Vin / vh0;
    // ground below the disc
    const xr = s[0] + rx, zr = s[1] + rz;
    let gt, hLoc;
    if (edge) {
      const f = discFraction(xr, R, edge.x);
      const h1 = zr, h2 = zr + edge.drop;
      gt = f * geTerm(h1, Vin, vh0) + (1 - f) * geTerm(h2, Vin, vh0);
      hLoc = f >= 0.5 ? h1 : h2;
    } else { hLoc = zr; gt = geTerm(zr, Vin, vh0); }
    const kGE = 1 / (1 - Math.min(0.6, gt));
    const fade = Math.min(1, Math.max(0, (hLoc / R - 1.5) / 2.5));        // no VRS close to the ground (est.)
    const tB = tab.base(Z0, X0);
    const tau = fade > 0 ? tB + fade * (tab.vrs(Z0, X0) - tB) : tB;
    const sev = fade * vrsSeverity(Z0, X0);
    aero.ge[i] = kGE; aero.tau[i] = tau; aero.sev[i] = sev; aero.Z[i] = Z0; aero.X[i] = X0; aero.h[i] = hLoc;
    return tau * kGE * (1 + vrsRms * sev * (0.7071 * noiseC + 0.7071 * noise[i]));
  }
  // Same factors at a trim state (no noise), for the start-up.
  const trimFactor = (s, w) => {
    const c = Math.cos(s[2]), sn = Math.sin(s[2]);
    let k = 0; for (let i = 0; i < n; i++) k += rotorFactor(i, s, w, c, sn) / n;
    return k;
  };

  /* ---------- initial state */
  S[0] = 0; S[1] = z0; S[3] = vx0;
  let Mtrim = 0, kHte = 1;
  const wInit = { wx: wind.mean(z0), wz: 0 };
  if (!onGround0) {
    S[2] = thTrim;
    if (mPayAir) {
      const c = Math.cos(thTrim), sn = Math.sin(thTrim);
      const rx = M.hook.l * c - M.hook.y * sn, rz = M.hook.l * sn + M.hook.y * c;
      const Fx = cableT * Math.sin(phiTrim), Fz = -cableT * Math.cos(phiTrim);
      Mtrim = -(rx * Fz - rz * Fx);
    }
    // rotor states such that the real thrust equals the trim thrust
    let T0 = allocate(tr.T, Mtrim, alive).cmd;
    for (let i = 0; i < n; i++) S[10 + i] = T0[i];
    for (let it = 0; it < 6; it++) {
      const k = trimFactor(S, wInit);
      kHte = k;
      T0 = allocate(tr.T / k, Mtrim / k, alive).cmd;
      for (let i = 0; i < n; i++) S[10 + i] = T0[i];
    }
  } else {
    // On the gear, motors stopped. The autopilot's hover-thrust estimate is
    // the out-of-ground-effect hover in the mean wind at the take-off height.
    const s2 = new Float64Array(10 + n); s2[1] = zGround + p.toHeight + 20; s2[2] = thTrim;
    const T0 = allocate(tr.T, 0, alive).cmd; for (let i = 0; i < n; i++) s2[10 + i] = T0[i];
    for (let it = 0; it < 5; it++) { kHte = trimFactor(s2, { wx: wind.mean(s2[1]), wz: 0 }); const T1 = allocate(tr.T / kHte, 0, alive).cmd; for (let i = 0; i < n; i++) s2[10 + i] = T1[i]; }
  }
  if (M.sling) {
    if (sc === 'pickup') { const h = hookW(S); S[6] = h.x; S[7] = M.payBoxH; }
    else { const h = hookW(S), Lst = M.L + cableT / kCab; S[6] = h.x + Lst * Math.sin(phiTrim); S[7] = h.z - Lst * Math.cos(phiTrim); S[8] = S[3]; }
  }

  let cmd = Array.from({ length: n }, (_, i) => S[10 + i]), sat = false;
  let failed = false, detected = false, released = false;
  let mBody = M.mB, Ibody = M.I;
  // flight phase: ground → spool → air → contact → landed
  let phase = onGround0 ? 'ground' : 'air';
  let tPhase = 0, spoolFrom = null, landTimer = 0;

  /* ---------- reference */
  const ref = { x: { p: 0, v: vx0, a: 0 }, z: { p: z0, v: 0, a: 0 } };
  const guide = (t) => {
    switch (sc) {
      case 'takeoff': return { z: { pos: zGround + p.toHeight, vmax: Math.max(0.2, p.toSpeed) } };
      case 'landing': return { z: { vel: ref.z.p - zGround > 10 ? -Math.abs(p.descSpeed) : -Math.abs(p.landSpeed) } };
      case 'hardland': return { z: { vel: -Math.abs(p.hardCmd ?? p.tdSpeed) } };
      case 'edge': return { z: { vel: -Math.abs(p.landSpeed) } };
      case 'vrs': return { z: t < 2 ? { pos: z0, vmax: 1 } : { pos: z0 - 60, vmax: vrsRate } };
      case 'climb': return { z: t < 2 ? { pos: z0, vmax: 1 } : { pos: z0 + 40, vmax: Math.max(0.5, p.climbRate) } };
      case 'pickup': return { z: t < 2 ? { pos: z0, vmax: 1 } : { pos: z0 + slack0 + 3, vmax: Math.max(0.05, p.pickSpeed) } };
      case 'brake': return { x: t < tBrake ? { vel: vx0 } : { vel: 0 } };
      default: return {};
    }
  };

  /* ---------- derivatives */
  const tmp = { cable: 0, gearF: 0, gearR: 0, payN: 0 };
  function deriv(t, s, out) {
    const th = s[2], c = Math.cos(th), sn = Math.sin(th);
    const w = wind.at(t, s[1]);
    // rotors
    let Tsum = 0, Mth = 0;
    for (let i = 0; i < n; i++) {
      const Ti = s[10 + i];
      const dead = failed && i === failIdx;
      const target = dead ? 0 : cmd[i];
      let dT = (target - Ti) / M.tauM;
      if (!dead) dT = Math.max(-M.slew, Math.min(M.slew, dT));
      out[10 + i] = dT;
      const Tr = Math.max(0, Ti) * rotorFactor(i, s, w, c, sn);
      Tsum += Tr; Mth += Tr * M.arm[i];
    }
    // forces on the body
    let Fx = -Tsum * sn, Fz = Tsum * c - mBody * G;
    const ux = w.wx - s[3], uz = w.wz - s[4];
    // in-plane relative flow → rotor H-force along the in-plane component
    const uIn = ux * c + uz * sn;
    const H = Tsum * uIn / M.vTip;
    Fx += H * c; Fz += H * sn;
    Fx += 0.5 * rho * M.fBody * Math.abs(ux) * ux;
    Fz += 0.5 * rho * M.fVert * Math.abs(uz) * uz;
    if (M.rigidPay && !released) {
      const sp = Math.hypot(ux, uz * 0.5);
      Fx += 0.5 * rho * M.payCdA * sp * ux; Fz += 0.5 * rho * M.payCdA * sp * uz * 0.5;
    }
    let Mom = Mth;
    // landing gear: two feet, spring-damper normal force, regularised Coulomb friction
    tmp.gearF = tmp.gearR = 0;
    for (let f = 0; f < 2; f++) {
      const l = f ? M.footL : -M.footL, y = M.footY;
      const rx = l * c - y * sn, rz = l * sn + y * c;
      const xf = s[0] + rx, zf = s[1] + rz, pen = groundAt(xf) - zf;
      if (pen > 0) {
        const vxf = s[3] - s[5] * rz, vzf = s[4] + s[5] * rx;
        const N = Math.max(0, kG * pen - cG * vzf);
        const Ft = -muG * N * Math.tanh(vxf / 0.05);
        Fx += Ft; Fz += N; Mom += rx * N - rz * Ft;
        if (f) tmp.gearF = N; else tmp.gearR = N;
      }
    }
    tmp.cable = 0; tmp.payN = 0;
    if (M.sling) {
      const h = hookW(s);
      const dx = s[6] - h.x, dz = s[7] - h.z, len = Math.hypot(dx, dz) || 1e-6;
      const ex = dx / len, ez = dz / len;
      const vrel = (s[8] - h.vx) * ex + (s[9] - h.vz) * ez;
      let Tn = !released && len > M.L ? kCab * (len - M.L) + cCab * vrel : 0;
      Tn = Math.max(0, Tn);
      tmp.cable = Tn;
      // on payload: drag, gravity, ground
      const pux = w.wx - s[8], puz = w.wz - s[9], ps = Math.hypot(pux, puz);
      let pfx = 0.5 * rho * M.payCdA * ps * pux - Tn * ex, pfz = 0.5 * rho * M.payCdA * ps * puz - Tn * ez - M.mPay * G;
      const pen = groundAt(s[6]) + M.payBoxH - s[7];
      if (pen > 0) {
        const N = Math.max(0, kP * pen - cP * s[9]);
        pfz += N; pfx += -0.6 * N * Math.tanh(s[8] / 0.05); tmp.payN = N;
      }
      out[6] = s[8]; out[7] = s[9];
      out[8] = pfx / M.mPay; out[9] = pfz / M.mPay;
      // on body at the hook
      Fx += Tn * ex; Fz += Tn * ez;
      Mom += h.rx * (Tn * ez) - h.rz * (Tn * ex);
    } else { out[6] = out[7] = out[8] = out[9] = 0; }
    out[0] = s[3]; out[1] = s[4]; out[2] = s[5];
    out[3] = Fx / mBody; out[4] = Fz / mBody;
    out[5] = Mom / Ibody;
  }

  /* ---------- controller (runs every step) */
  const W_gear = () => mBody * G;
  function control(t, s, dtc) {
    const tgt = guide(t);
    // reference update
    if (tgt.z) refStep(ref.z, tgt.z, aZ, dtc); else refStep(ref.z, { pos: ref.z.p, vmax: 1 }, aZ, dtc);
    if (tgt.x) refStep(ref.x, tgt.x, aX, dtc); else refStep(ref.x, { pos: ref.x.p, vmax: 3 }, aX, dtc);
    const gearLoad = tmp.gearF + tmp.gearR;
    const wow = gearLoad > 0.15 * W_gear();                      // weight on gear
    if (phase === 'ground' || phase === 'spool') { ref.z.p = s[1]; ref.z.v = 0; ref.x.p = s[0]; ref.x.v = 0; }
    if (phase === 'air' && wow && LAND_CASES.has(sc)) { phase = 'contact'; tPhase = t; }
    // on the gear before lift-off the vertical reference is tied to the vehicle
    if (sc === 'takeoff' && phase === 'air' && wow) ref.z.p = Math.min(ref.z.p, s[1] + 0.3);
    const ex = ref.x.p - s[0], ez = ref.z.p - s[1];
    let ax = ctl.kp * ex + ctl.kd * (ref.x.v - s[3]) + ctl.ki * ctl.ix + ref.x.a;
    let hz = null;
    if (p.antiSway && M.sling && !released) {
      const h = hookW(s); hz = h;
      const phi = Math.atan2(s[6] - h.x, h.z - s[7]);
      const phid = ((s[8] - h.vx) * (h.z - s[7]) + (s[9] - h.vz) * (s[6] - h.x)) / Math.max(0.5, (s[6] - h.x) ** 2 + (h.z - s[7]) ** 2);
      ax += kSway * G * (0.6 * (phi - phiTrim) + 0.5 * phid * Math.sqrt(M.L / G));
    }
    void hz;
    const az = ctl.kzp * ez + ctl.kzd * (ref.z.v - s[4]) + ctl.kzi * ctl.iz + ref.z.a;
    const m = ctl.mEst;
    // feed-forward of the aerodynamic force at the reference air speed
    const Ur = wind.mean(ref.z.p) - ref.x.v;
    const Fx = m * ax - aeroFx(Ur, m * G);
    const Fz = m * (G + az);
    let thc = Math.atan2(-Fx, Math.max(0.2 * m * G, Fz));
    thc = Math.max(-maxTilt, Math.min(maxTilt, thc));
    // on the gear the autopilot keeps the attitude level (PX4 ground-contact / maybe-landed)
    if (phase !== 'air') thc = 0;
    const Tc = Math.min(M.TmaxTot * 1.2, Fz / Math.max(0.5, Math.cos(s[2])));
    const ea = thc - s[2];
    // angle loop → rate set-point (limited, est. 90°/s for lifting multirotors) → moment
    const qSp = Math.max(-QMAX, Math.min(QMAX, (ctl.kap / ctl.kad) * ea));
    const Mc = Mtrim + Ibody * (ctl.kad * (qSp - s[5]) + ctl.kai * ctl.ia);
    const mask = detected ? alive : new Array(n).fill(true);
    let a;
    if (phase === 'ground') a = { cmd: new Array(n).fill(0), sat: false };
    else if (phase === 'spool') {
      const f = Math.min(1, (t - tPhase) / 1.0);
      a = { cmd: new Array(n).fill(M.Tmin * f), sat: false };
    } else if (phase === 'landed') {
      const f = Math.max(0, 1 - (t - tPhase) / 1.0);
      a = { cmd: spoolFrom.map((v) => v * f), sat: false };
    } else a = allocate(Tc / kHte, Mc / kHte, mask);
    // anti-windup: freeze integrators while saturated or with weight on the gear
    // (position/altitude integrators stop with weight on the gear; the attitude
    // integrator keeps running until the land detector triggers, as in PX4)
    if (!a.sat && phase === 'air' && !wow) { ctl.ix += ex * dtc; ctl.iz += ez * dtc; }
    if (!a.sat && (phase === 'air' || phase === 'contact')) ctl.ia += ea * dtc;
    cmd = a.cmd; sat = a.sat && phase === 'air';
    // phase transitions
    if (phase === 'ground' && sc === 'takeoff' && t >= 0) { phase = 'spool'; tPhase = t; }
    else if (phase === 'spool' && t - tPhase >= 1.0) { phase = 'air'; tPhase = t; ref.z.p = s[1]; ref.z.v = 0; }
    else if (phase === 'contact') {
      // land detector: on the gear and (nearly) at rest for 0.4 s (est., PX4/ArduPilot-like)
      landTimer = wow && Math.abs(s[4]) < 0.15 ? landTimer + dtc : 0;
      if (landTimer > 0.4) { phase = 'landed'; tPhase = t; spoolFrom = cmd.slice(); }
    }
    return { thc };
  }

  /* ---------- integrate */
  const k1 = new Float64Array(10 + n), k2 = new Float64Array(10 + n), k3 = new Float64Array(10 + n), k4 = new Float64Array(10 + n), st = new Float64Array(10 + n);
  const rk4 = (t) => {
    deriv(t, S, k1);
    for (let i = 0; i < S.length; i++) st[i] = S[i] + 0.5 * dt * k1[i];
    deriv(t + dt / 2, st, k2);
    for (let i = 0; i < S.length; i++) st[i] = S[i] + 0.5 * dt * k2[i];
    deriv(t + dt / 2, st, k3);
    for (let i = 0; i < S.length; i++) st[i] = S[i] + dt * k3[i];
    deriv(t + dt, st, k4);
    for (let i = 0; i < S.length; i++) S[i] += (dt / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]);
  };

  const rec = { t: [], x: [], z: [], xr: [], zr: [], ex: [], ez: [], vz: [], vzr: [], th: [], thc: [], wx: [], wz: [], px: [], pz: [], swing: [], tension: [], use: [], useMin: [], sat: [], powerKw: [], Tr: [], geMin: [], geMax: [], kin: [], zvh: [], gearF: [], gearR: [], clear: [], phase: [], vrs: [] };
  const every = 10;                                            // record at 50 Hz
  let tCur = -pre, crashed = false, crashT = null, crashWhy = '';
  const nSteps = Math.round((pre + T_END) / dt);
  let satTime = 0, energyJ = 0, energy0 = 0;
  const tmpD = new Float64Array(10 + n);
  const ev = { tLift: null, liftUse: null, liftGE: null, tTouch: null, vTouch: null, gearPeak: 0, footPeak: 0, bounce: 0, tLanded: null, vrsTime: 0, minZvh: 0, tauMin: Infinity, tauMax: 0, geAsym: 0, groundTilt: 0, airTilt: 0, sinkAfterLift: 0, liftZ: null, tenMax: 0, tenMin: Infinity, payLifted: false, slackAfter: false, tPayLift: null, balloon: 0, maxClear: 0, geMaxAll: 1, maxErrAir: 0 };
  const omegaF = 0.6 * M.vh / R;                               // VRS fluctuation frequency (ωR/vh ≈ 0.6, Brinson)
  const af = Math.exp(-omegaF * dt);
  let wasContact = false, airAfterTouch = false;
  for (let step = 0; step < nSteps; step++) {
    const t = tCur;
    if (sc === 'motor' && t >= tFail) { failed = true; if (t >= tFail + 0.2) detected = true; if (detected) alive[failIdx] = false; }
    if (tRel != null && t >= tRel && !released) {
      released = true;
      if (M.rigidPay) { Ibody *= (mBody - M.mPay) / mBody; mBody -= M.mPay; }
    }
    wind.step(t, dt);
    for (let i = 0; i < n; i++) noise[i] = af * noise[i] + Math.sqrt(1 - af * af) * noiseRn();
    noiseC = af * noiseC + Math.sqrt(1 - af * af) * noiseRn();
    const c = control(t, S, dt);
    rk4(t);
    tCur += dt;
    // failure checks
    const cth = Math.cos(S[2]), sth = Math.sin(S[2]);
    let rotorLow = Infinity;
    for (let i = 0; i < n; i++) {
      const l = M.arm[i], y = M.rotY[i];
      for (const e of [-1, 1]) {                                // disc tips in the plane
        const xx = S[0] + (l + e * R) * cth - y * sth, zz = S[1] + (l + e * R) * sth + y * cth;
        rotorLow = Math.min(rotorLow, zz - groundAt(xx));
      }
    }
    if (!Number.isFinite(S[0]) || !Number.isFinite(S[1])) { crashed = true; crashWhy = 'numerical divergence'; }
    else if (Math.abs(S[2]) > 1.3) { crashed = true; crashWhy = phase === 'air' ? 'loss of control' : 'tip-over'; }
    else if (rotorLow < 0) { crashed = true; crashWhy = 'rotor strike on the ground'; }
    else if (edge && S[0] > edge.x) { crashed = true; crashWhy = 'slid off the platform edge'; }
    else if (S[1] - groundAt(S[0]) < 0.6 * hGear - 0.02 && (phase === 'contact' || phase === 'landed' || phase === 'air')) { crashed = true; crashWhy = 'landing gear bottomed out'; }
    if (crashed) { crashT = Math.max(0, tCur); break; }
    if (t >= 0) {
      // events
      deriv(t, S, tmpD);
      const gl = tmp.gearF + tmp.gearR, Wg = W_gear();
      const contact = gl > 0;
      const clear = Math.min(...[-1, 1].map((e) => { const l = e * M.footL; return S[1] + l * sth + M.footY * cth - groundAt(S[0] + l * cth - M.footY * sth); }));
      if (sc === 'takeoff' && ev.tLift == null && phase === 'air' && !contact && clear > 0.005) {
        ev.tLift = t; ev.liftZ = S[1];
        let u = 0, g = 0; for (let i = 0; i < n; i++) { u += S[10 + i] / M.Tmax / n; g += aero.ge[i] / n; }
        ev.liftUse = u; ev.liftGE = g;
      }
      if (sc === 'takeoff' && ev.tLift != null) { ev.sinkAfterLift = Math.max(ev.sinkAfterLift, (ref.z.p - S[1])); if (contact && t - ev.tLift > 0.3) airAfterTouch = true; }
      if (contact && !wasContact && sc !== 'takeoff' && ev.tTouch == null) { ev.tTouch = t; ev.vTouch = -S[4]; ev.xTouch = S[0]; }
      if (ev.tTouch != null) {
        ev.gearPeak = Math.max(ev.gearPeak, gl / Wg);
        ev.footPeak = Math.max(ev.footPeak, Math.max(tmp.gearF, tmp.gearR) / (Wg / 2));
        if (!contact) ev.bounce = Math.max(ev.bounce, clear);
        if (contact) ev.groundTilt = Math.max(ev.groundTilt, Math.abs(S[2]) * DEG);
      }
      if (phase === 'landed' && ev.tLanded == null) ev.tLanded = t;
      wasContact = contact;
      let gmin = Infinity, gmax = 0, tauM = 0, Zm = 0, Xm = 0, sevM = 0;
      for (let i = 0; i < n; i++) { gmin = Math.min(gmin, aero.ge[i]); gmax = Math.max(gmax, aero.ge[i]); tauM += aero.tau[i] / n; Zm += aero.Z[i] / n; Xm += aero.X[i] / n; sevM = Math.max(sevM, aero.sev[i]); }
      if (phase === 'air') { ev.tauMin = Math.min(ev.tauMin, tauM); ev.tauMax = Math.max(ev.tauMax, tauM); ev.geAsym = Math.max(ev.geAsym, gmax - gmin); ev.airTilt = Math.max(ev.airTilt, Math.abs(S[2]) * DEG); }
      ev.geMaxAll = Math.max(ev.geMaxAll, gmax);
      const zvh = (S[4] - wind.at(t, S[1]).wz) / M.vh;
      ev.minZvh = Math.min(ev.minZvh, zvh);
      const bnd = vrsBoundary(Math.round(Math.min(2, Xm) * 50) / 50);
      const inVrs = bnd && Zm < bnd.onset && Zm > bnd.end && sevM > 0.05;
      if (inVrs) ev.vrsTime += dt;
      if (M.sling && !released) {
        const Wp = M.mPay * G;
        if (sc === 'pickup') {
          if (!ev.payLifted && tmp.payN === 0 && S[7] > M.payBoxH + 0.05) { ev.payLifted = true; ev.tPayLift = t; }
          if (tmp.cable > 0) { ev.tenMax = Math.max(ev.tenMax, tmp.cable / Wp); }
          if (ev.payLifted) { ev.tenMin = Math.min(ev.tenMin, tmp.cable / Wp); if (tmp.cable < 0.05 * Wp) ev.slackAfter = true; }
        } else { ev.tenMax = Math.max(ev.tenMax, tmp.cable / Wp); ev.tenMin = Math.min(ev.tenMin, tmp.cable / Wp); }
      }
      if (released) ev.balloon = Math.max(ev.balloon, S[1] - ref.z.p);
      if (phase === 'air' && !(sc === 'takeoff' && ev.tLift == null)) ev.maxErrAir = Math.max(ev.maxErrAir, Math.hypot(ref.x.p - S[0], ref.z.p - S[1]));
      if (sat) satTime += dt;
      let pw = 0;
      for (let i = 0; i < n; i++) pw += M.hoverPerRotorW * Math.pow(Math.max(0, S[10 + i]) / (M.W / n), 1.5);
      energyJ += pw * dt; energy0 += M.hoverBattW * dt;
      if (Math.round((t + pre) / dt) % every === 0) {
        const w = wind.at(t, S[1]);
        rec.t.push(t); rec.x.push(S[0]); rec.z.push(S[1]); rec.xr.push(ref.x.p); rec.zr.push(ref.z.p);
        rec.ex.push(S[0] - ref.x.p); rec.ez.push(S[1] - ref.z.p); rec.vz.push(S[4]); rec.vzr.push(ref.z.v);
        rec.th.push(S[2] * DEG); rec.thc.push(c.thc * DEG);
        rec.wx.push(w.wx); rec.wz.push(w.wz);
        let hi = 0, lo = Infinity;
        for (let i = 0; i < n; i++) { if (sc === 'motor' && failed && i === failIdx) continue; hi = Math.max(hi, S[10 + i] / M.Tmax); lo = Math.min(lo, S[10 + i] / M.Tmax); }
        rec.use.push(hi); rec.useMin.push(lo); rec.sat.push(sat ? 1 : 0);
        rec.Tr.push(Array.from({ length: n }, (_, i) => S[10 + i] / M.Tmax));
        rec.powerKw.push(pw / 1000);
        rec.geMin.push(gmin); rec.geMax.push(gmax); rec.kin.push(tauM); rec.zvh.push(zvh); rec.vrs.push(inVrs ? 1 : 0);
        rec.gearF.push(tmp.gearF / Wg); rec.gearR.push(tmp.gearR / Wg); rec.clear.push(clear); rec.phase.push(phase);
        if (M.sling) {
          const h = hookW(S);
          rec.px.push(S[6]); rec.pz.push(S[7]);
          rec.swing.push(released ? 0 : Math.atan2(S[6] - h.x, h.z - S[7]) * DEG);
          rec.tension.push(released ? 0 : tmp.cable / (M.mPay * G));
        } else { rec.px.push(null); rec.pz.push(null); rec.swing.push(0); rec.tension.push(null); }
      }
    }
  }

  /* ---------- metrics */
  const absMax = (a) => a.reduce((m, v) => (v == null ? m : Math.max(m, Math.abs(v))), 0);
  const posErr = rec.ex.map((x, i) => Math.hypot(x, rec.ez[i]));
  const evEnd = sc === 'gust' ? p.t0 + p.dur : sc === 'turb' ? null : HOLD_CASES.has(sc) ? p.t0 : null;
  let recovery = null;
  if (evEnd != null && !crashed) {
    const thr = Math.max(0.3, 0.15 * absMax(posErr));
    let last = evEnd;
    for (let i = 0; i < rec.t.length; i++) if (rec.t[i] >= evEnd && posErr[i] > thr) last = rec.t[i];
    recovery = last >= rec.t[rec.t.length - 1] - 0.05 ? null : Math.max(0, last - evEnd);
  }
  const swingDev = rec.swing.map((v) => v - phiTrim * DEG);
  const ten = rec.tension.filter((v) => v != null);
  const tEnd = rec.t.at(-1) ?? 0;
  // overshoot past the final reference (vertical cases and braking)
  let overshoot = 0;
  if (['takeoff', 'climb'].includes(sc)) overshoot = Math.max(0, ...rec.z.map((z, i) => z - rec.zr[i]).filter((_, i) => rec.t[i] > 2));
  if (sc === 'vrs') overshoot = Math.max(0, ...rec.z.map((z, i) => rec.zr[i] - z));
  if (sc === 'brake') overshoot = Math.max(0, ...rec.x.map((x, i) => (rec.t[i] > tBrake ? rec.xr[i] - x : 0)));
  let sag = 0;
  if (sc === 'pickup' && ev.tPayLift != null) sag = Math.max(0, ...rec.z.map((z, i) => (rec.t[i] >= ev.tPayLift - 1 ? rec.zr[i] - z : 0)));
  const metrics = {
    maxPos: absMax(rec.ex), maxAlt: absMax(rec.ez), maxErr: hold ? absMax(posErr) : ev.maxErrAir,
    maxTilt: absMax(rec.th), trimTilt: thTrim * DEG,
    maxSwing: M.sling ? absMax(sc === 'pickup' && ev.tPayLift == null ? [0] : swingDev.filter((_, i) => sc !== 'pickup' || rec.t[i] >= (ev.tPayLift ?? 0))) : null, trimSwing: phiTrim * DEG,
    tensionMax: M.sling ? (sc === 'pickup' ? ev.tenMax : (ten.length ? Math.max(...ten) : null)) : null,
    tensionMin: M.sling ? (sc === 'pickup' ? (Number.isFinite(ev.tenMin) ? ev.tenMin : 0) : (ten.length ? Math.min(...ten) : null)) : null,
    slack: M.sling && !released ? (sc === 'pickup' ? ev.slackAfter : (ten.length ? Math.min(...ten) < 0.05 : false)) : false,
    peakUse: Math.max(...rec.use, 0), minUse: Math.min(...rec.useMin, 1), satTime,
    peakKw: Math.max(...rec.powerKw, 0), energyPct: energy0 > 0 ? 100 * (energyJ / energy0 - 1) : 0,
    recovery, crashed, crashT, crashWhy, peakWind: absMax(rec.wx), peakWindV: absMax(rec.wz),
    // load-case results
    tLift: ev.tLift, liftUse: ev.liftUse, liftGE: ev.liftGE, sinkAfterLift: ev.sinkAfterLift, retouch: airAfterTouch,
    vTouch: ev.vTouch, gearPeak: ev.gearPeak, footPeak: ev.footPeak, bounce: ev.bounce, tLanded: ev.tLanded, groundTilt: ev.groundTilt,
    vrsTime: ev.vrsTime, minZvh: ev.minZvh, vrsRate, tauMin: Number.isFinite(ev.tauMin) ? ev.tauMin : 1, xTouch: ev.xTouch ?? null, tauMax: ev.tauMax || 1,
    geAsym: ev.geAsym, geMax: ev.geMaxAll, overshoot, sag, payLifted: ev.payLifted, balloon: ev.balloon, airTilt: ev.airTilt,
    tEnd,
  };

  /* ---------- verdict */
  const checks = [];
  const add = (level, msg) => checks.push({ level, msg });
  const f1 = (v) => v.toFixed(1), f2 = (v) => v.toFixed(2), pct = (v) => `${(v * 100).toFixed(0)} %`;
  if (crashed) add('fail', `${crashWhy[0].toUpperCase()}${crashWhy.slice(1)} at t = ${f1(crashT)} s`);
  if (metrics.satTime > 1.0) add('fail', `Rotors saturated for ${f1(metrics.satTime)} s – no authority left`);
  else if (metrics.satTime > 0.05) add('warn', `Rotors briefly saturated (${f2(metrics.satTime)} s)`);
  if (hold) {
    if (metrics.maxErr > 5) add('fail', `Position excursion ${f1(metrics.maxErr)} m`);
    else if (metrics.maxErr > 2) add('warn', `Position excursion ${f1(metrics.maxErr)} m – keep > ${Math.ceil(metrics.maxErr * 2)} m from structures`);
  }
  if (metrics.peakUse > 0.9 && metrics.satTime <= 0.05) add('warn', `Peak rotor thrust ${pct(metrics.peakUse)} of max`);
  if (metrics.airTilt > 30) add('warn', `Tilt reached ${metrics.airTilt.toFixed(0)}°`);
  const gearLim = Math.max(1, p.gearLimit);
  if (sc === 'takeoff' && !crashed) {
    if (ev.tLift == null) add('fail', 'Did not lift off');
    else {
      add('info', `Lift-off after ${f1(ev.tLift)} s at ${pct(ev.liftUse)} rotor thrust; ground effect there +${((ev.liftGE - 1) * 100).toFixed(1)} % (${p.geModel === 'off' ? 'off' : p.geModel === 'cb' ? 'Cheeseman–Bennett' : 'Kan 2019'})`);
      if (airAfterTouch) add('warn', 'Settled back onto the gear after lift-off – the ground cushion is lost as it climbs');
      else if (ev.sinkAfterLift > 0.5) add('warn', `Lags ${f1(ev.sinkAfterLift)} m behind the climb reference leaving the ground cushion`);
      if (overshoot > 1) add('warn', `Overshoots the take-off height by ${f1(overshoot)} m`);
    }
  }
  if (sc === 'edge' && crashed && ev.xTouch != null) add('info', `Drifted ${f2(ev.xTouch)} m toward the edge before touchdown – the ground cushion under the platform-side rotors tips the drone towards the drop; land further from the edge`);
  if (['landing', 'hardland', 'edge'].includes(sc) && !crashed) {
    if (ev.tTouch == null) add('fail', 'No touchdown within the run');
    else {
      const lvl = ev.gearPeak > gearLim ? 'fail' : ev.gearPeak > 0.8 * gearLim ? 'warn' : 'pass';
      add(lvl === 'pass' ? 'info' : lvl, `Touchdown at ${f2(ev.vTouch)} m/s, peak gear load ${f2(ev.gearPeak)} × weight (limit ${f1(gearLim)})`);
      if (lvl !== 'pass') {
        // the rotors carry the weight, the gear the impact: n ∝ v·√(k/m) ∝ 1/√δ
        const need = p.gearDefl * (ev.gearPeak / gearLim) ** 2;
        add('info', `To stay within ${f1(gearLim)} × W at ${f2(ev.vTouch)} m/s the gear needs ≈ ${Math.ceil(need / 5) * 5} mm static deflection (now ${p.gearDefl} mm) or an energy-absorbing stroke`);
      }
      if (sc === 'hardland' && p.hardCmd != null) add('info', `Commanded descent ${f2(p.hardCmd)} m/s so the drone still meets the ground at ${f2(ev.vTouch)} m/s through the ground cushion`);
      if (sc !== 'hardland' && ev.vTouch > 1.0) add('warn', `Touchdown faster than 1 m/s`);
      if (ev.bounce > 0.3) add('fail', `Bounced ${f2(ev.bounce)} m off the ground`);
      else if (ev.bounce > 0.03) add('warn', `Bounced ${f2(ev.bounce)} m off the ground`);
      if (ev.groundTilt > 10) add('warn', `Rocked ${ev.groundTilt.toFixed(0)}° on the gear`);
      if (ev.tLanded == null) add('warn', 'Land detector did not trigger – keeps pushing on the gear');
      if (sc === 'edge') add(ev.geAsym > 0.08 ? 'warn' : 'info', `Ground-effect asymmetry across the edge ${pct(ev.geAsym)} of rotor thrust; drifted ${f2(Math.max(0, ev.xTouch))} m towards the edge`);
    }
  }
  if (sc === 'vrs' && !crashed) {
    if (ev.vrsTime > 0.05) add('warn', `${f1(ev.vrsTime)} s in the vortex-ring state (down to Vz/vh = ${f2(ev.minZvh)}) – descend slower than ${f1(0.45 * M.vh)} m/s or with forward speed`);
    else add('info', `Stayed clear of the vortex-ring state (Vz/vh ≥ ${f2(ev.minZvh)})`);
    if (overshoot > 5) add('fail', `Sank ${f1(overshoot)} m below the arrest height`);
    else if (overshoot > 2) add('warn', `Sank ${f1(overshoot)} m below the arrest height`);
  }
  if (sc === 'climb' && !crashed) {
    add('info', `Climb inflow cut the thrust at constant rpm to ${pct(metrics.tauMin)} of static`);
    if (overshoot > 2) add('warn', `Overshoots the stop height by ${f1(overshoot)} m`);
  }
  if (M.sling && !crashed) {
    if (sc === 'pickup') {
      if (!ev.payLifted) add('fail', 'Payload not lifted off the ground');
      const T = ev.tenMax;
      add(T > 2.5 ? 'fail' : T > 1.5 ? 'warn' : 'info', `Peak sling load ${f2(T)} × payload weight (14 CFR 27.865 limit 2.5)`);
      if (ev.slackAfter) add('fail', 'Sling went slack after lift-off – re-snatch');
      if (sag > 1) add('warn', `Drone fell ${f1(sag)} m behind the climb while taking the load – the altitude loop has to integrate up the payload weight; take the load up more slowly or feed a load-cell reading forward`);
    } else if (!released) {
      if (metrics.slack) add('fail', 'Sling went slack – snatch loads on the hook and cable');
      else if (metrics.tensionMax > 1.6) add('warn', `Peak cable tension ${f2(metrics.tensionMax)} × payload weight`);
      if (metrics.maxSwing > 20) add('warn', `Payload swing ${metrics.maxSwing.toFixed(0)}° from trim${p.antiSway ? '' : ' – try anti-sway'}`);
    }
  }
  if (sc === 'release' && !crashed) {
    if (ev.balloon > 5) add('fail', `Ballooned ${f1(ev.balloon)} m after release`);
    else if (ev.balloon > 2) add('warn', `Ballooned ${f1(ev.balloon)} m after release`);
    else add('info', `Ballooned ${f2(ev.balloon)} m after release`);
  }
  if (sc === 'brake' && !crashed) {
    if (overshoot > 5) add('fail', `Overshot the stop point by ${f1(overshoot)} m`);
    else if (overshoot > 2) add('warn', `Overshot the stop point by ${f1(overshoot)} m`);
    else add('info', `Overshoot ${f2(overshoot)} m`);
  }
  if (sc === 'motor' && !r.motorOut) add('warn', `${r.cfg.name} has no motor-out redundancy; the yaw/roll loss after a failure is not in this planar model`);
  const verdict = checks.some((c) => c.level === 'fail') ? 'fail' : checks.some((c) => c.level === 'warn') ? 'warn' : 'pass';
  if (!checks.some((c) => c.level !== 'info')) checks.unshift({ level: 'pass', msg: hold ? 'Holds position with margin' : 'Within all limits' });

  return {
    ok: true, params: p, model: {
      n, mBody: M.mB, mPay: M.mPay, sling: M.sling, detach: M.detach && (r.mass.payload || 0) > 0, L: M.L, I: M.I, tauM: M.tauM, slewKNs: M.slew / 1000,
      Tmax: M.Tmax, fBody: M.fBody, payCdA: M.payCdA, vh: M.vh, vTip: M.vTip, arm: M.arm, hook: M.hook,
      wa, wp, wz, failIdx, cgY: M.cgY, rotY: M.rotY, span: r.geom.R + r.geom.D / 2, D: r.geom.D, hubR: r.geom.hubR,
      gearH: r.mp.gearH, armY: -M.cgY, rigidPay: M.rigidPay, kCab, mTot: M.mTot, wPend: Number.isFinite(wPend) ? wPend : null,
      payCdAauto: p.payloadCdA == null, footL: M.footL, footY: M.footY, Rp: R, beta: M.beta, ct: M.ct, pd: M.pd,
      zRotGround: zGround + Math.max(...M.rotY), payBoxH: M.payBoxH, edge, zGround, hGear, kHte,
      release: tRel, brake: tBrake,
    },
    rec, metrics, checks, verdict, summary: summarize(sc, metrics, checks, verdict),
  };
}

// One-line key result for the load-case matrix.
function summarize(sc, m, checks, verdict) {
  const f1 = (v) => v.toFixed(1), f2 = (v) => v.toFixed(2);
  if (m.crashed) return `${m.crashWhy} at ${f1(m.crashT)} s`;
  switch (sc) {
    case 'takeoff': return m.tLift == null ? 'no lift-off' : `lift-off at ${(m.liftUse * 100).toFixed(0)} % thrust · ground effect +${((m.liftGE - 1) * 100).toFixed(0)} %`;
    case 'landing': case 'hardland': case 'edge': return m.vTouch == null ? 'no touchdown' : `${f2(m.vTouch)} m/s · gear ${f2(m.gearPeak)} × W${m.bounce > 0.03 ? ` · bounce ${f2(m.bounce)} m` : ''}${sc === 'edge' ? ` · tilt ${f1(m.groundTilt)}°` : ''}`;
    case 'vrs': return `${f1(m.vrsRate)} m/s · ${m.vrsTime > 0.05 ? `${f1(m.vrsTime)} s in VRS` : 'clear of VRS'} · sink ${f1(m.overshoot)} m`;
    case 'climb': return `thrust/rpm ${(m.tauMin * 100).toFixed(0)} % · overshoot ${f1(m.overshoot)} m`;
    case 'pickup': return `${m.payLifted ? 'lifted' : 'not lifted'} · sling ${f2(m.tensionMax)} × W · lag ${f1(m.sag)} m`;
    case 'release': return `balloon ${f2(m.balloon)} m · tilt ${f1(m.maxTilt)}°`;
    case 'brake': return `overshoot ${f2(m.overshoot)} m · tilt ${f1(m.maxTilt)}°${m.maxSwing != null ? ` · swing ${f1(m.maxSwing)}°` : ''}`;
    default: return `excursion ${f2(m.maxErr)} m · tilt ${f1(m.maxTilt)}°${m.maxSwing != null ? ` · swing ${f1(m.maxSwing)}°` : ''}`;
  }
}

// Ids of the load cases in display order.
export const CASE_ORDER = Object.keys(SCENARIOS);
