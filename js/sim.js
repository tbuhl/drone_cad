// Gust & payload dynamics simulation (Phase 5).
//
// A planar rigid-body model of the evaluated design holding position in wind:
//   * plane: pitch (wind on the nose) or roll (wind from the side); x is the
//     wind axis, z up, θ the attitude angle (positive = rotor plane tilts so
//     thrust points to −x).
//   * every rotor is a first-order thrust lag with a slew-rate limit, both
//     derived from rotor inertia, motor constants and torque headroom;
//   * airframe drag ½ρf|v|v, rotor H-force (blade flapping, ≈ T·V/V_tip) and the
//     axial-inflow effect of vertical gusts on thrust (momentum theory);
//   * a slung payload is a point mass on a tension-only elastic cable (it can
//     go slack); without a hook the payload is rigidly attached;
//   * cascaded controller like a PX4/ArduPilot position hold: position PID →
//     tilt command, altitude PID → collective, attitude PID → moment, then
//     least-norm allocation with attitude priority and rotor saturation.
// Wind: steady mean wind plus one event: 1-cosine discrete gust, Dryden
// turbulence (MIL-F-8785C low-altitude scales), a wind step (shear front) or a
// motor failure. RK4, dt = 2 ms. All results are model estimates.

import { rotorPositions } from './engineering.js';
import { windModel } from './mission.js';

const G = 9.80665;
const DEG = 180 / Math.PI;

export const SCENARIOS = {
  gust: { label: '1-cosine gust', hint: 'Discrete gust: wind rises smoothly to +amplitude and back over the gust duration (certification-style design gust).' },
  turb: { label: 'Turbulence (Dryden)', hint: 'Continuous random turbulence, Dryden spectrum with MIL-F-8785C low-altitude length scales, frozen field carried by the mean wind.' },
  step: { label: 'Wind step / shear front', hint: 'Mean wind jumps by the amplitude within 0.5 s and stays (gust front, leaving a building\'s lee).' },
  motor: { label: 'Motor failure', hint: 'One rotor on the wind axis stops at the event time; failure is detected and re-allocated after 0.2 s.' },
};

export function defaultSimParams(design, r) {
  const hasHook = r?.mp?.hasHook;
  const base = {
    scenario: 'gust',
    axis: 'pitch',
    windMs: 5, windSrc: 'default',
    altM: 30,
    amp: 8, dir: 'h', t0: 5, dur: 3,
    ti: 20, seed: 1,
    slingM: hasHook ? (design?.layout?.slingM || 5) : 0,
    payloadCdA: null,                                       // null → estimate from payload mass
    antiSway: false,
    duration: 30,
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

/* ---------------------------------------------------------------- model */
// Physical parameters of the planar model, from an evaluation result.
export function simModel(design, r, p) {
  const mp = r.mp, perf = r.perf, P = r.P;
  const rho = perf.rho;
  const rot = rotorPositions(r);
  const n = rot.length;
  const mPay = r.mass.payload || 0;
  const sling = mp.hasHook && mPay > 0 && p.slingM > 0.2;
  // Body = everything except a slung payload.
  const items = sling ? mp.items.filter((i) => i.group !== 'Payload') : mp.items;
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
  const D = r.geom.D;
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
  const payF = sling ? 0.006 * Math.pow(mPay, 2 / 3) : 0;
  const fBody = Math.max(0.01, fTot - payF);
  const fVert = 0.5 * (Math.PI * (r.geom.hubR) ** 2) + 0.15 * fBody; // plates + arms seen from above
  const vh = r.ff?.vh ?? Math.sqrt(perf.W / (2 * rho * r.geom.discArea));
  const vTip = Math.max(30, (Math.PI * D * hov.rpm) / 60);
  const payCdA = p.payloadCdA ?? (mPay > 0 ? 1.05 * Math.pow(mPay / 400, 2 / 3) : 0);
  // Hook point in the body frame (relative to the body CoG).
  const hook = { l: cgL, y: mp.hookY - cgY };
  const W = (mB + (sling ? mPay : 0)) * G;
  const hoverPerRotorW = (hov.batteryW - (r.perf.hover.auxW || 0)) / n;
  return {
    rho, n, arm, mB, I, mPay, sling, L: p.slingM, Tmax, Tmin, TmaxTot, tauM, tauRaw, slew, J,
    fBody, fVert, vh, vTip, payCdA, hook, W, mTot: W / G, hoverPerRotorW, hoverBattW: hov.batteryW,
    rigidPay: !sling && mPay > 0, cgL, cgY,
    rotY: rot.map((q) => q.lvl * mp.rotorPlaneY - cgY),
  };
}

/* ---------------------------------------------------------------- wind */
function windField(p, M) {
  const U = p.windMs, z = Math.max(5, p.altM);
  const sc = p.scenario;
  let turb = null;
  if (sc === 'turb') {
    // MIL-F-8785C low altitude (h in ft): L_w = h, L_u = h/(0.177+0.000823h)^1.2,
    // σ_w = σ_u·(0.177+0.000823h)^0.4. σ_u from the turbulence intensity.
    const hft = z / 0.3048, k = 0.177 + 0.000823 * hft;
    const Lu = (hft / Math.pow(k, 1.2)) * 0.3048, Lw = hft * 0.3048;
    const su = (p.ti / 100) * Math.max(U, 2), sw = su * Math.pow(k, 0.4);
    turb = { Lu, Lw, su, sw, u: 0, w: 0, w2: 0, rn: rng(p.seed) };
  }
  return {
    turb,
    // Advance the random state by dt (outside the RK4 sub-steps).
    step(t, dt) {
      if (!turb) return;
      const V = Math.max(U, 1);
      const au = Math.exp(-V * dt / turb.Lu), aw = Math.exp(-V * dt / turb.Lw);
      turb.u = au * turb.u + turb.su * Math.sqrt(1 - au * au) * turb.rn();
      // vertical: second stage gives the Dryden w-spectrum's roll-off
      turb.w2 = aw * turb.w2 + turb.sw * Math.sqrt(1 - aw * aw) * turb.rn();
      turb.w = aw * turb.w + (1 - aw) * turb.w2 * 1.6;
    },
    at(t) {
      let wx = U, wz = 0;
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

/* ------------------------------------------------------------ simulate */
export function simulate(design, r, params = {}) {
  const p = { ...defaultSimParams(design, r), ...params };
  if (!r?.perf?.hover || !r.mp) return { ok: false, error: 'The design cannot hover – nothing to simulate.' };
  const M = simModel(design, r, p);
  const wind = windField(p, M);
  const n = M.n, dt = 0.002, pre = 8, T_END = p.duration;
  const rho = M.rho;

  // Drag force along a relative-air velocity (air minus body).
  const drag = (f, ux, uz) => { const s = Math.hypot(ux, uz); return [0.5 * rho * f * s * ux, 0.5 * rho * f * s * uz]; };
  // Rotor-plane relative flow → thrust factor (axial) and H-force (in-plane).
  const thrustFactor = (vAxial) => Math.min(1.6, Math.max(0.3, 1 - 0.5 * vAxial / M.vh));

  /* ---------- trim in the mean wind */
  const U = p.windMs;
  let thTrim = 0, Ttrim = M.W;
  let phiTrim = 0, cableT = M.mPay * G;
  for (let k = 0; k < 6; k++) {
    const Db = 0.5 * rho * M.fBody * U * U + (M.rigidPay ? 0.5 * rho * M.payCdA * U * U : 0);
    const Dh = Ttrim * U / M.vTip;
    const Dp = M.sling ? 0.5 * rho * M.payCdA * U * U : 0;
    phiTrim = M.sling ? Math.atan2(Dp, M.mPay * G) : 0;
    cableT = M.sling ? Math.hypot(Dp, M.mPay * G) : 0;
    const Fx = Db + Dh + Dp;                                   // wind pushes +x; thrust must pull −x
    Ttrim = Math.hypot(Fx, M.W);
    thTrim = Math.atan2(Fx, M.W);                              // positive θ tilts thrust to −x
  }
  const kCab = M.sling ? (M.mPay * G) / 0.01 : 0;              // 1 cm static stretch
  const cCab = M.sling ? 2 * 0.15 * Math.sqrt(kCab * M.mPay) : 0;

  /* ---------- controller gains */
  // (_wa/_wp: test hooks to override the gains)
  // Attitude bandwidth from the rotor lag (PD on I·s² with a first-order lag
  // is stable up to ω·τ ≈ 1.6; 0.8 leaves margin). Position loop a quarter of
  // that and, with a sling, below half the pendulum frequency √(g/L) – faster
  // position loops pump the swing mode (as with real slung-load autopilots).
  const wa = p._wa ?? Math.min(12, Math.max(1.5, 0.8 / M.tauM));
  const wPend = M.sling ? Math.sqrt(G / M.L) : Infinity;
  const wp = p._wp ?? Math.min(wa / 4, 0.5 * wPend), wz = wa / 3, zeta = 0.8;
  const maxTilt = 35 / DEG;
  // Swing feedback needs attitude bandwidth well above the pendulum frequency;
  // scale it back on slow (large-rotor) airframes.
  const kSway = p._ks ?? (M.sling ? Math.min(1, Math.max(0, (wa / wPend - 1.5) / 1.5)) : 0);
  const ctl = {
    ix: 0, iz: 0, ia: 0,
    kp: wp * wp, kd: 2 * zeta * wp, ki: wp * wp * wp / 4,
    kzp: wz * wz, kzd: 2 * zeta * wz, kzi: wz * wz * wz / 4,
    kap: wa * wa, kad: 2 * zeta * wa, kai: wa * wa * wa / 8,
  };

  /* ---------- state: [x, z, th, vx, vz, q, px, pz, pvx, pvz, T0..Tn-1] */
  const S = new Float64Array(10 + n);
  // Allocation (exact for CoG-offset layouts): T_i = a + b·arm_i.
  const alive = new Array(n).fill(true);
  const failIdx = (() => {                                    // the outermost rotor on the +x side
    let best = 0;
    for (let i = 1; i < n; i++) if (M.arm[i] > M.arm[best] + 1e-6) best = i;
    return best;
  })();
  const allocate = (Tc, Mc, mask) => {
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
    if (hi > M.Tmax) { const sh = Math.min(hi - M.Tmax, lo - M.Tmin); for (let i = 0; i < n; i++) if (mask[i]) out[i] -= Math.max(0, sh); sat = true; }
    else if (lo < M.Tmin) { const sh = Math.min(M.Tmin - lo, M.Tmax - hi); for (let i = 0; i < n; i++) if (mask[i]) out[i] += Math.max(0, sh); sat = true; }
    for (let i = 0; i < n; i++) if (mask[i]) {
      if (out[i] > M.Tmax || out[i] < M.Tmin) sat = true;
      out[i] = Math.min(M.Tmax, Math.max(M.Tmin, out[i]));
    }
    return { cmd: out, sat };
  };

  // Initial trim state. A sling pulling at the hook needs a trim moment.
  S[2] = thTrim;
  let Mtrim = 0;
  if (M.sling) {
    const c = Math.cos(thTrim), sn = Math.sin(thTrim);
    const rx = M.hook.l * c - M.hook.y * sn, rz = M.hook.l * sn + M.hook.y * c;
    const Fx = cableT * Math.sin(phiTrim), Fz = -cableT * Math.cos(phiTrim);
    Mtrim = -(rx * Fz - rz * Fx);
  }
  const T0 = allocate(Ttrim, Mtrim, alive).cmd;
  for (let i = 0; i < n; i++) S[10 + i] = T0[i];
  const hookW = (s) => {
    const c = Math.cos(s[2]), sn = Math.sin(s[2]);
    const rx = M.hook.l * c - M.hook.y * sn, rz = M.hook.l * sn + M.hook.y * c;
    return { x: s[0] + rx, z: s[1] + rz, rx, rz, vx: s[3] - s[5] * rz, vz: s[4] + s[5] * rx };
  };
  if (M.sling) {
    const h = hookW(S), Lst = M.L + cableT / kCab;
    S[6] = h.x + Lst * Math.sin(phiTrim); S[7] = h.z - Lst * Math.cos(phiTrim);
  }
  // Integrators pre-loaded with the trim so the run starts in equilibrium.
  ctl.ix = 0;

  let cmd = T0.slice(), sat = false;
  let failed = false, detected = false;

  /* ---------- derivatives */
  const tmp = { cable: 0 };
  function deriv(t, s, out) {
    const th = s[2], c = Math.cos(th), sn = Math.sin(th);
    const w = wind.at(t);
    // rotors
    let Tsum = 0, Mth = 0;
    const ux = w.wx - s[3], uz = w.wz - s[4];
    // Axial inflow: only the vertical relative air (climb rate / vertical gust)
    // changes thrust here; the tilt-induced inflow in a horizontal wind is
    // roughly cancelled by translational lift and is left out.
    const vAx = -uz;
    const kf = thrustFactor(vAx);
    for (let i = 0; i < n; i++) {
      const Ti = s[10 + i];
      const target = failed && i === failIdx ? 0 : cmd[i];
      let dT = (target - Ti) / M.tauM;
      if (!(failed && i === failIdx)) dT = Math.max(-M.slew, Math.min(M.slew, dT));
      out[10 + i] = dT;
      Tsum += Ti * kf; Mth += Ti * kf * M.arm[i];
    }
    // forces on the body
    let Fx = -Tsum * sn, Fz = Tsum * c - M.mB * G;
    // in-plane relative flow → rotor H-force along the in-plane component
    const uIn = ux * c + uz * sn;
    const H = Tsum * uIn / M.vTip;
    Fx += H * c; Fz += H * sn;
    const [dbx] = drag(M.fBody, ux, 0);
    const [, dbz] = drag(M.fVert, 0, uz);
    Fx += dbx; Fz += dbz;
    const mTot = M.mB;                                         // a rigid payload is part of the body
    if (M.rigidPay) {
      const [px, pz] = drag(M.payCdA, ux, uz * 0.5);
      Fx += px; Fz += pz;
    }
    let Mom = Mth;
    tmp.cable = 0;
    if (M.sling) {
      const h = hookW(s);
      const dx = s[6] - h.x, dz = s[7] - h.z, len = Math.hypot(dx, dz) || 1e-6;
      const ex = dx / len, ez = dz / len;
      const vrel = (s[8] - h.vx) * ex + (s[9] - h.vz) * ez;
      let Tn = len > M.L ? kCab * (len - M.L) + cCab * vrel : 0;
      Tn = Math.max(0, Tn);
      tmp.cable = Tn;
      // on payload
      const [pdx, pdz] = drag(M.payCdA, w.wx - s[8], w.wz - s[9]);
      out[6] = s[8]; out[7] = s[9];
      out[8] = (-Tn * ex + pdx) / M.mPay;
      out[9] = (-Tn * ez + pdz) / M.mPay - G;
      // on body at the hook
      Fx += Tn * ex; Fz += Tn * ez;
      Mom += h.rx * (Tn * ez) - h.rz * (Tn * ex);
    } else { out[6] = out[7] = out[8] = out[9] = 0; }
    out[0] = s[3]; out[1] = s[4]; out[2] = s[5];
    out[3] = Fx / mTot; out[4] = Fz / mTot;
    out[5] = Mom / M.I;
  }

  /* ---------- controller (runs every step) */
  function control(t, s, dtc) {
    const ex = -s[0], ez = -s[1];
    let ax = ctl.kp * ex - ctl.kd * s[3] + ctl.ki * ctl.ix;
    if (p.antiSway && M.sling) {
      const h = hookW(s);
      const phi = Math.atan2(s[6] - h.x, h.z - s[7]);
      const phid = ((s[8] - h.vx) * (h.z - s[7]) + (s[9] - h.vz) * (s[6] - h.x)) / Math.max(0.5, (s[6] - h.x) ** 2 + (h.z - s[7]) ** 2);
      ax += kSway * G * (0.6 * (phi - phiTrim) + 0.5 * phid * Math.sqrt(M.L / G));
    }
    const az = ctl.kzp * ez - ctl.kzd * s[4] + ctl.kzi * ctl.iz;
    const m = M.mTot;
    // feed-forward of the trim force keeps the integrators near zero in steady wind
    const Fx = m * ax - (Ttrim * Math.sin(thTrim));
    const Fz = m * (G + az);
    let thc = Math.atan2(-Fx, Math.max(0.2 * m * G, Fz));
    thc = Math.max(-maxTilt, Math.min(maxTilt, thc));
    const Tc = Math.min(M.TmaxTot * 1.2, Fz / Math.max(0.5, Math.cos(s[2])));
    const ea = thc - s[2];
    const Mc = Mtrim + M.I * (ctl.kap * ea - ctl.kad * s[5] + ctl.kai * ctl.ia);
    const mask = detected ? alive : new Array(n).fill(true);
    const a = allocate(Tc, Mc, mask);
    // anti-windup: freeze integrators while saturated
    if (!a.sat) { ctl.ix += ex * dtc; ctl.iz += ez * dtc; ctl.ia += ea * dtc; }
    cmd = a.cmd; sat = a.sat;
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

  const rec = { t: [], x: [], z: [], th: [], thc: [], wx: [], wz: [], px: [], pz: [], swing: [], tension: [], use: [], useMin: [], sat: [], powerKw: [], Tr: [] };
  const every = 10;                                            // record at 50 Hz
  let tCur = -pre, step = 0, crashed = false, crashT = null;
  const nSteps = Math.round((pre + T_END) / dt);
  let satTime = 0, energyJ = 0, energy0 = 0;
  const tmpD = new Float64Array(10 + n);
  for (step = 0; step < nSteps; step++) {
    const t = tCur;
    if (p.scenario === 'motor' && t >= p.t0) { failed = true; if (t >= p.t0 + 0.2) detected = true; if (detected) alive[failIdx] = false; }
    wind.step(t, dt);
    const c = control(t, S, dt);
    rk4(t);
    tCur += dt;
    if (!Number.isFinite(S[0]) || Math.abs(S[2]) > 1.3 || S[1] < -40) { crashed = true; crashT = Math.max(0, tCur); break; }
    if (t >= 0) {
      if (sat) satTime += dt;
      let pw = 0;
      for (let i = 0; i < n; i++) pw += M.hoverPerRotorW * Math.pow(Math.max(0, S[10 + i]) / (M.W / n), 1.5);
      energyJ += pw * dt; energy0 += M.hoverBattW * dt;
      if (step % every === 0) {
        deriv(t, S, tmpD);                                     // refresh the cable tension at S
        const w = wind.at(t);
        rec.t.push(t); rec.x.push(S[0]); rec.z.push(S[1]); rec.th.push(S[2] * DEG); rec.thc.push(c.thc * DEG);
        rec.wx.push(w.wx); rec.wz.push(w.wz);
        let hi = 0, lo = Infinity;
        for (let i = 0; i < n; i++) { if (p.scenario === 'motor' && failed && i === failIdx) continue; hi = Math.max(hi, S[10 + i] / M.Tmax); lo = Math.min(lo, S[10 + i] / M.Tmax); }
        rec.use.push(hi); rec.useMin.push(lo); rec.sat.push(sat ? 1 : 0);
        rec.Tr.push(Array.from({ length: n }, (_, i) => S[10 + i] / M.Tmax));
        rec.powerKw.push(pw / 1000);
        if (M.sling) {
          const h = hookW(S);
          rec.px.push(S[6]); rec.pz.push(S[7]);
          rec.swing.push(Math.atan2(S[6] - h.x, h.z - S[7]) * DEG);
          rec.tension.push(tmp.cable / (M.mPay * G));
        } else { rec.px.push(null); rec.pz.push(null); rec.swing.push(0); rec.tension.push(null); }
      }
    }
  }

  /* ---------- metrics */
  const absMax = (a) => a.reduce((m, v) => (v == null ? m : Math.max(m, Math.abs(v))), 0);
  const posErr = rec.x.map((x, i) => Math.hypot(x, rec.z[i]));
  const evEnd = p.scenario === 'gust' ? p.t0 + p.dur : p.scenario === 'turb' ? null : p.t0;
  let recovery = null;
  if (evEnd != null && !crashed) {
    const thr = Math.max(0.3, 0.15 * absMax(posErr));
    let last = evEnd;
    for (let i = 0; i < rec.t.length; i++) if (rec.t[i] >= evEnd && posErr[i] > thr) last = rec.t[i];
    recovery = last >= rec.t[rec.t.length - 1] - 0.05 ? null : Math.max(0, last - evEnd);
  }
  const swingDev = rec.swing.map((v) => v - phiTrim * DEG);
  const ten = rec.tension.filter((v) => v != null);
  const metrics = {
    maxPos: absMax(rec.x), maxAlt: absMax(rec.z), maxErr: absMax(posErr),
    maxTilt: absMax(rec.th), trimTilt: thTrim * DEG,
    maxSwing: M.sling ? absMax(swingDev) : null, trimSwing: phiTrim * DEG,
    tensionMax: ten.length ? Math.max(...ten) : null, tensionMin: ten.length ? Math.min(...ten) : null,
    slack: ten.length ? Math.min(...ten) < 0.05 : false,
    peakUse: Math.max(...rec.use, 0), minUse: Math.min(...rec.useMin, 1), satTime,
    peakKw: Math.max(...rec.powerKw, 0), energyPct: energy0 > 0 ? 100 * (energyJ / energy0 - 1) : 0,
    recovery, crashed, crashT, peakWind: absMax(rec.wx), peakWindV: absMax(rec.wz),
  };
  // Verdict
  const checks = [];
  const add = (level, msg) => checks.push({ level, msg });
  if (crashed) add('fail', `Loss of control at t = ${crashT.toFixed(1)} s`);
  if (metrics.satTime > 1.0) add('fail', `Rotors saturated for ${metrics.satTime.toFixed(1)} s – no authority left`);
  else if (metrics.satTime > 0.05) add('warn', `Rotors briefly saturated (${metrics.satTime.toFixed(2)} s)`);
  if (metrics.maxErr > 5) add('fail', `Position excursion ${metrics.maxErr.toFixed(1)} m`);
  else if (metrics.maxErr > 2) add('warn', `Position excursion ${metrics.maxErr.toFixed(1)} m – keep > ${Math.ceil(metrics.maxErr * 2)} m from structures`);
  if (metrics.peakUse > 0.9 && metrics.satTime <= 0.05) add('warn', `Peak rotor thrust ${(metrics.peakUse * 100).toFixed(0)} % of max`);
  if (metrics.maxTilt > 30) add('warn', `Tilt reached ${metrics.maxTilt.toFixed(0)}°`);
  if (M.sling) {
    if (metrics.slack) add('fail', 'Sling went slack – snatch loads on the hook and cable');
    else if (metrics.tensionMax > 1.6) add('warn', `Peak cable tension ${metrics.tensionMax.toFixed(2)} × payload weight`);
    if (metrics.maxSwing > 20) add('warn', `Payload swing ${metrics.maxSwing.toFixed(0)}° from trim${p.antiSway ? '' : ' – try anti-sway'}`);
  }
  if (p.scenario === 'motor' && !r.motorOut) add('warn', `${r.cfg.name} has no motor-out redundancy; the yaw/roll loss after a failure is not in this planar model`);
  const verdict = checks.some((c) => c.level === 'fail') ? 'fail' : checks.some((c) => c.level === 'warn') ? 'warn' : 'pass';
  if (!checks.length) checks.push({ level: 'pass', msg: 'Holds position with margin' });

  return {
    ok: true, params: p, model: {
      n, mBody: M.mB, mPay: M.mPay, sling: M.sling, L: M.L, I: M.I, tauM: M.tauM, slewKNs: M.slew / 1000,
      Tmax: M.Tmax, fBody: M.fBody, payCdA: M.payCdA, vh: M.vh, vTip: M.vTip, arm: M.arm, hook: M.hook,
      wa, wp, wz, failIdx, cgY: M.cgY, rotY: M.rotY, span: r.geom.R + r.geom.D / 2, D: r.geom.D, hubR: r.geom.hubR,
      gearH: r.mp.gearH, armY: -M.cgY, rigidPay: M.rigidPay, kCab, mTot: M.mTot, wPend: Number.isFinite(wPend) ? wPend : null,
      payCdAauto: p.payloadCdA == null,
    },
    rec, metrics, checks, verdict,
  };
}
