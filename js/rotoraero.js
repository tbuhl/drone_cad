// Rotor aerodynamics near the ground and in vertical flight, for the dynamics
// simulation (js/sim.js). Every model here is taken from a published source and
// checked against measured data in tools/aero-validate.mjs.
//
//  * Ground effect, multirotor: Kan, Thomas, Teng, Tanner, Poulakakis,
//    "Analysis of Ground Effect for Small-scale UAVs in Forward Flight",
//    IEEE RA-L 4(4) 2019, Model 1 (eq. 11/12), fitted on AscTec Hummingbird
//    flights and validated on a Crazyflie: T_IGE/T_h = (1 − 3R/25z)/(1+0.06(V/vh)³).
//    T_IGE there is the thrust inferred from rpm (an out-of-ground calibration),
//    so at a given rpm the rotor really makes 1/(1 − 3R/25z) times its
//    out-of-ground thrust. The height term is separable from the speed term,
//    i.e. the ground-effect ratio does not wash out up to V/vh ≈ 1.2 (their
//    validity limit); beyond that we fade it out by V/vh = 2.2 (est.).
//  * Ground effect, isolated rotor: Cheeseman & Bennett, ARC R&M 3021 (1955):
//    T_IGE/T_OGE = 1/(1 − (R/4z)²/(1+(V/vi)²)).
//  * Two rotors without a body: Sánchez-Cuevas, Heredia, Ollero, "Experimental
//    approach to the aerodynamic effects produced in multirotors flying close
//    to obstacles", ROBOT 2019 – measured thrust *loss* (fountain between the
//    rotors) at z/R ≈ 1.5–2, but only without a fuselage; with a body the
//    fountain hits the body and adds lift (Sánchez-Cuevas IJAE 2017, Carter
//    et al. AIAA J 2021, Kan 2019).
//  * Vortex ring state: W. Johnson, "Model for Vortex Ring State Influence on
//    Rotorcraft Flight Dynamics", NASA TP-2005-213477, Tables 3 and 4 – an
//    empirical extension of momentum theory fitted to helicopter, tiltrotor
//    and wind-tunnel data (instability between Vz/vh ≈ −0.45 and −1.5).
//  * Thrust at constant rpm from the inflow: blade-element theory with uniform
//    inflow and linear twist (Johnson, Rotorcraft Aeromechanics, ch. 3):
//    CT = σa/2 (θ.75/3 − λ/2) ⇒ T/T_h = (β − λ/λh)/(β − 1), β = 1 + 4√(2CT)/(σa).
//
// All velocities in the normalised functions are divided by vh.

/* ------------------------------------------------------------- ground effect */
export const KAN_K = 3 / 25;                       // Kan 2019 eq. 11/12
export const GE_ZMIN = 0.5;                        // lowest z/R used (data reach ≈ 1)

// Wash-out of the ground-effect ratio with in-plane speed (μ = V/vh).
export function geWashout(mu) {
  const m = Math.abs(mu);
  if (m <= 1.2) return 1;                          // Kan Model 1 is separable to 1.2
  if (m >= 2.2) return 0;
  return 0.5 * (1 + Math.cos(Math.PI * (m - 1.2)));  // est. fade, consistent with Kan Fig. 3
}

// Thrust ratio at constant rpm, multirotor (Kan 2019). zR = rotor height / radius.
export function geKan(zR, mu = 0, frac = 1) {
  const z = Math.max(GE_ZMIN, zR);
  return 1 / (1 - (KAN_K / z) * geWashout(mu) * frac);
}

// Isolated rotor (Cheeseman & Bennett 1955); muI = V / vi.
export function geCheeseman(zR, muI = 0) {
  const z = Math.max(0.3, zR);
  return 1 / (1 - ((1 / (4 * z)) ** 2) / (1 + muI * muI));
}

// Measured data used in the validation and plotted in the UI.
export const GE_DATA = {
  // Kan 2019 Fig. 4a/b, Hummingbird hover (V/vh = 0), required-thrust ratio
  // T_IGE/T_OGE digitised; the thrust ratio at constant rpm is its inverse.
  kanHover: [[1.05, 0.905], [1.5, 0.93], [2.0, 0.952], [2.5, 0.965], [3.0, 0.975], [4.0, 0.987], [5.0, 0.997]],
  // Sánchez-Cuevas 2019 Fig. 3, single rotor at constant PWM, T_IGE/T_OGE.
  scSingle: [[0.6, 1.24], [1.0, 1.06], [1.6, 1.025], [2.0, 1.015], [2.4, 1.008], [3.2, 1.0], [4.0, 0.998]],
  // Sánchez-Cuevas 2019 Fig. 10, two rotors, 2 cm tip gap, no body, T_IGE/T_OGE.
  scPair: [[0.6, 1.10], [1.0, 1.04], [1.5, 0.975], [2.0, 0.985], [3.0, 1.005], [4.0, 1.0]],
};

// Fraction of a rotor disc of radius R (centre xc) lying over ground that ends
// at an edge x = xe (ground for x ≤ xe). Circular-segment area.
export function discFraction(xc, R, xe) {
  const d = (xe - xc) / R;
  if (d >= 1) return 1;
  if (d <= -1) return 0;
  const seg = Math.acos(d) - d * Math.sqrt(1 - d * d);     // area beyond the edge / R²
  return 1 - seg / Math.PI;
}

/* ------------------------------------------------- momentum theory & VRS */
// Johnson (NASA TP-2005-213477) Table 4, velocities ÷ vh.
export const JOHNSON = { VzA: -1.5, VzB: -2.1, VxC: 0.75, VzD: -0.2, VzN: -0.45, uN: 0.85, VzX: -1.5, uX: 1.25, VzE: -2.0, VxM: 0.95 };

// Momentum theory: v²·(X² + (Z+v)²) = 1. Returns all positive roots v, sorted
// by Z+v (windmill branch first, helicopter branch last).
function momentumRoots(Z, X) {
  const f = (v) => v * v * (X * X + (Z + v) * (Z + v)) - 1;
  const vMax = -Z / 2 + Math.sqrt(Z * Z / 4 + 1) + 1e-6;   // axial helicopter branch bounds v
  const N = 90, roots = [];
  let a = 1e-9, fa = f(a);
  for (let k = 1; k <= N; k++) {
    const b = (vMax * k) / N, fb = f(b);
    if (fa === 0) roots.push(a);
    else if (fa * fb < 0) {
      let lo = a, hi = b, flo = fa;
      for (let it = 0; it < 60; it++) { const m = (lo + hi) / 2, fm = f(m); if (flo * fm <= 0) hi = m; else { lo = m; flo = fm; } }
      roots.push((lo + hi) / 2);
    }
    a = b; fa = fb;
  }
  if (!roots.length) roots.push(vMax);
  return roots;
}
// For fixed Z, v and Z+v increase together, so the helicopter branch (largest
// Z+v) is the largest root and the windmill branch the smallest.
const momH = (Z, X) => { const r = momentumRoots(Z, X); return r[r.length - 1]; };
const momW = (Z, X) => momentumRoots(Z, X)[0];

// Hermite cubic on [z0, z1] matching value & slope at both ends.
function hermite(z0, y0, s0, z1, y1, s1) {
  const h = z1 - z0;
  return (z) => {
    const t = (z - z0) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * h * s0 + (-2 * t3 + 3 * t2) * y1 + (t3 - t2) * h * s1;
  };
}
// Cubic without constant term, p(z) = b z + c z² + d z³, matching p(z1), p'(z1), p(z2).
function cubic0(z1, y1, s1, z2, y2) {
  // rows: [z, z², z³] · [b c d]ᵀ
  const A = [[z1, z1 * z1, z1 ** 3], [1, 2 * z1, 3 * z1 * z1], [z2, z2 * z2, z2 ** 3]], y = [y1, s1, y2];
  const det = (M) => M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]);
  const D = det(A);
  const col = (j) => A.map((r, i) => r.map((v, k) => (k === j ? y[i] : v)));
  const b = det(col(0)) / D, c = det(col(1)) / D, d = det(col(2)) / D;
  return { f: (z) => b * z + c * z * z + d * z ** 3, df: (z) => b + 2 * c * z + 3 * d * z * z };
}

// Per-Vx column of Johnson's model: baseline cubic and VRS increment segments.
const colCache = new Map();
function johnsonColumn(X) {
  const key = Math.round(X * 1e4);
  if (colCache.has(key)) return colCache.get(key);
  const J = JOHNSON, col = { X };
  // 2) baseline: cubic between B and A when Vx < VxC
  if (X < J.VxC) {
    const r = X / J.VxC;
    const A = J.VzA + 0.2 * r * r;
    let B = J.VzB + 0.2 * r * r;
    if (r > 0.5) B += 0.7 * (A - B) * (2 * r - 1) ** 3;
    const vA = momH(A, X), dz = 1e-4, sA = (momH(A + dz, X) - momH(A - dz, X)) / (2 * dz);
    const vB = momW(B, X);
    col.A = A; col.B = B; col.base = cubic0(A, vA, sA, B, vB);
  }
  // 3) VRS increment when Vx < VxM
  if (X < J.VxM) {
    const q = X / J.VxM, mid = 0.5 * (J.VzN + J.VzX), half = 0.5 * (J.VzN - J.VzX);
    const Nz = mid + half * Math.pow(Math.max(0, 1 - q * q), 0.2);
    const Xz = mid - half * Math.pow(Math.max(0, 1 - q * q), 1.5);
    const Dz = J.VzD, Ez = J.VzE + (Xz - J.VzX);
    const scale = Math.sqrt(Math.max(0, 1 - q ** 6));
    const vN0 = momH(J.VzN, 0), vX0 = momH(J.VzX, 0);          // axial momentum theory at N and X
    const dN = (J.uN - (J.VzN + vN0)) * scale, dX = (J.uX - (J.VzX + vX0)) * scale;
    const sN = -(1 + baseSlope(col, Nz, X)), sX = -(1 + baseSlope(col, Xz, X));
    col.vrs = { Dz, Nz, Xz, Ez, dN, dX,
      s1: hermite(Nz, dN, sN, Dz, 0, 0),
      s2: hermite(Xz, dX, sX, Nz, dN, sN),
      s3: cubic0(Xz, dX, sX, Ez, 0).f };
  }
  colCache.set(key, col);
  return col;
}
function baseV(col, Z, X) {
  if (Z >= 0 || !col.base) return momH(Z, X);
  if (Z < col.A && Z > col.B) return col.base.f(Z);
  return Z >= col.A ? momH(Z, X) : momW(Z, X);
}
function baseSlope(col, Z, X) {
  if (col.base && Z < col.A && Z > col.B) return col.base.df(Z);
  const h = 1e-4;
  return (baseV(col, Z + h, X) - baseV(col, Z - h, X)) / (2 * h);
}
function vrsDelta(col, Z) {
  const v = col.vrs;
  if (!v || Z >= v.Dz || Z <= v.Ez) return 0;
  if (Z >= v.Nz) return v.s1(Z);
  if (Z >= v.Xz) return v.s2(Z);
  return v.s3(Z);
}

// Normalised inflow through the disc, U = (Vz + v)/vh, with Vz = climb velocity
// along the thrust axis and X = in-plane speed (both ÷ vh). vrs=false gives
// Johnson's baseline (momentum theory without the VRS increment).
export function inflowJohnson(Z, X = 0, vrs = true) {
  X = Math.abs(X);
  const col = johnsonColumn(X);
  const v = baseV(col, Z, X) + (vrs ? vrsDelta(col, Z) : 0);
  return Z + v;
}
// Classic axial momentum theory: helicopter branch for climb/hover, windmill
// branch for Vz ≤ −2vh; it has no valid solution in between (null).
export function inflowMomentum(Z) {
  if (Z >= 0) return Z / 2 + Math.sqrt(Z * Z / 4 + 1);
  if (Z <= -2) return Z / 2 - Math.sqrt(Z * Z / 4 - 1);
  return null;
}

// Stability boundary (zero slope) at in-plane speed X: Johnson's N and X points.
export function vrsBoundary(X = 0) {
  const c = johnsonColumn(Math.abs(X));
  return c.vrs ? { onset: c.vrs.Nz, end: c.vrs.Xz, start: c.vrs.Dz, exit: c.vrs.Ez } : null;
}

// Strength of the unsteady VRS thrust fluctuation, 0…1 (est.): a sin² bump over
// the band where flight tests report roughness (Vz/vh ≈ −0.2 … −1.8, peak near
// −1, cf. Johnson Fig. 2/36, Yeates, Azuma & Obata), fading with forward speed
// like Johnson's increment (gone at Vx/vh = 0.95).
export function vrsSeverity(Z, X = 0) {
  const a = -0.2, b = -1.8;
  if (Z >= a || Z <= b) return 0;
  const q = Math.abs(X) / JOHNSON.VxM;
  if (q >= 1) return 0;
  return Math.sin((Math.PI * (Z - a)) / (b - a)) ** 2 * Math.sqrt(1 - q ** 6);
}

/* ---------------------------------------------------- thrust at constant rpm */
// Table of U(Z, X) for fast bilinear lookup (built once).
const UZ0 = -6, UZ1 = 6, UDZ = 0.02, UX1 = 4, UDX = 0.1;
const UNZ = Math.round((UZ1 - UZ0) / UDZ) + 1, UNX = Math.round(UX1 / UDX) + 1;
let U_VRS = null, U_BASE = null;
function buildU() {
  if (U_VRS) return;
  U_VRS = new Float64Array(UNZ * UNX); U_BASE = new Float64Array(UNZ * UNX);
  for (let j = 0; j < UNX; j++) {
    const X = j * UDX;
    for (let i = 0; i < UNZ; i++) {
      const Z = UZ0 + i * UDZ;
      U_BASE[j * UNZ + i] = inflowJohnson(Z, X, false);
      U_VRS[j * UNZ + i] = inflowJohnson(Z, X, true);
    }
  }
}
function lookU(tab, Z, X) {
  if (Z > UZ1) return Z + (-Z / 2 + Math.sqrt(Z * Z / 4 + 1));          // climb: axial momentum
  if (Z < UZ0) return Z + (-Z / 2 - Math.sqrt(Z * Z / 4 - 1));          // windmill brake
  const fx = Math.min(UNX - 1.000001, Math.abs(X) / UDX), fz = (Z - UZ0) / UDZ;
  const i = Math.min(UNZ - 2, Math.floor(fz)), j = Math.floor(fx), a = fz - i, b = fx - j;
  const p = j * UNZ + i, q = p + UNZ;
  return (1 - b) * ((1 - a) * tab[p] + a * tab[p + 1]) + b * ((1 - a) * tab[q] + a * tab[q + 1]);
}

// β = λ_ZT/λh from the propeller: the zero-thrust inflow λ_ZT = ⅔·θ.75 (aero
// pitch at 75 % radius = geometric pitch angle + zero-lift angle of a cambered
// section, ≈ 4°), λh = √(CT/2) with CT (helicopter convention) = 4·ct/π³ for
// T = ct·ρ·n²·D⁴. Zero thrust then sits at the advance ratio J0 = π·λ_ZT.
// Without a pitch, β from an assumed solidity: β = 1 + 4√(2CT)/(σa).
export const ALPHA0 = 4 * Math.PI / 180;             // |zero-lift angle| (est., cambered prop sections)
export const SIGMA_A = 0.08 * 5.7;                   // solidity × lift slope (est., 2-blade), fallback
export function bladeBeta(ct, pd = null) {
  const CT = (4 * ct) / Math.PI ** 3, lh = Math.sqrt(CT / 2);
  if (!(pd > 0)) return 1 + (4 * Math.sqrt(2 * CT)) / SIGMA_A;
  const th = Math.atan(pd / (0.75 * Math.PI)) + ALPHA0;
  return Math.min(3.5, Math.max(1.3, (2 * th / 3) / lh));
}
// Implied blade numbers (for the model table and the validation).
export function bladeInfo(ct, pd) {
  const CT = (4 * ct) / Math.PI ** 3, lh = Math.sqrt(CT / 2);
  const beta = bladeBeta(ct, pd), th = (1.5 * beta * lh);
  const sigmaA = (2 * CT) / Math.max(1e-4, th / 3 - lh / 2);
  return { beta, CT, lambdaH: lh, theta75: th, J0: Math.PI * beta * lh, sigma: sigmaA / 5.7 };
}

// Thrust ratio τ = T/T_static at the same rpm for climb velocity Z0 and
// in-plane speed X0, both ÷ the induced velocity vh0 of the static thrust.
// Solves τ(β−1) = β − √τ·U(Z0/√τ, X0/√τ).
export function thrustRatio(Z0, X0, beta, vrs = true) {
  buildU();
  const tab = vrs ? U_VRS : U_BASE;
  const g = (t) => { const s = Math.sqrt(t); return t * (beta - 1) - beta + s * lookU(tab, Z0 / s, X0 / s); };
  let lo = 1e-4, hi = 3;
  if (g(lo) >= 0) return 0;
  if (g(hi) <= 0) return hi;
  for (let k = 0; k < 30; k++) { const m = (lo + hi) / 2; if (g(m) > 0) hi = m; else lo = m; }
  return (lo + hi) / 2;
}

// Pre-tabulated τ(Z0, X0) for one β (vrs and baseline), bilinear lookup.
const TZ0 = -5, TZ1 = 5, TDZ = 0.02, TX1 = 4, TDX = 0.1;
const TNZ = Math.round((TZ1 - TZ0) / TDZ) + 1, TNX = Math.round(TX1 / TDX) + 1;
const tauCache = new Map();
export function thrustTable(beta) {
  const key = Math.round(beta * 100);
  if (tauCache.has(key)) return tauCache.get(key);
  const b = key / 100;
  const vrsT = new Float64Array(TNZ * TNX), baseT = new Float64Array(TNZ * TNX);
  for (let j = 0; j < TNX; j++) for (let i = 0; i < TNZ; i++) {
    const Z = TZ0 + i * TDZ, X = j * TDX;
    vrsT[j * TNZ + i] = thrustRatio(Z, X, b, true);
    baseT[j * TNZ + i] = thrustRatio(Z, X, b, false);
  }
  const look = (tab, Z, X) => {
    if (Z > TZ1 || Z < TZ0) return thrustRatio(Z, X, b, false);
    const fx = Math.min(TNX - 1.000001, Math.abs(X) / TDX), fz = (Z - TZ0) / TDZ;
    const i = Math.min(TNZ - 2, Math.floor(fz)), j = Math.floor(fx), a = fz - i, c = fx - j;
    const p = j * TNZ + i, q = p + TNZ;
    return (1 - c) * ((1 - a) * tab[p] + a * tab[p + 1]) + c * ((1 - a) * tab[q] + a * tab[q + 1]);
  };
  const t = { beta: b, vrs: (Z, X) => look(vrsT, Z, X), base: (Z, X) => look(baseT, Z, X) };
  tauCache.set(key, t);
  return t;
}

/* --------------------------------------------------------------- references */
export const AERO_REFS = [
  { key: 'kan', text: 'Kan et al., "Analysis of Ground Effect for Small-scale UAVs in Forward Flight", IEEE RA-L 4(4), 2019', url: 'https://par.nsf.gov/servlets/purl/10267925' },
  { key: 'carter', text: 'Carter, Bouchard, Quinn, "Influence of the Ground, Ceiling, and Sidewall on Micro-Quadrotors", AIAA J. 59(4), 2021', url: 'https://par.nsf.gov/servlets/purl/10181219' },
  { key: 'sc', text: 'Sánchez-Cuevas, Heredia, Ollero, "Experimental approach to the aerodynamic effects produced in multirotors flying close to obstacles", ROBOT 2019', url: 'https://zenodo.org/records/3647908/files/Multirotor%20aerodynamic%20effects%20close%20to%20obstacles-preprint.pdf' },
  { key: 'cb', text: 'Cheeseman & Bennett, "The Effect of the Ground on a Helicopter Rotor in Forward Flight", ARC R&M 3021, 1955' },
  { key: 'johnson', text: 'W. Johnson, "Model for Vortex Ring State Influence on Rotorcraft Flight Dynamics", NASA TP-2005-213477', url: 'https://rotorcraft.arc.nasa.gov/Publications/files/Johnson%20AHS-SF2004.pdf' },
  { key: 'cfr725', text: '14 CFR 27.725 Limit drop test (13 in free drop ⇒ 2.54 m/s)', url: 'https://www.law.cornell.edu/cfr/text/14/27.725' },
  { key: 'cfr865', text: '14 CFR 27.865 External loads (limit load factor 2.5)', url: 'https://www.law.cornell.edu/cfr/text/14/27.865' },
  { key: 'px4', text: 'PX4 take-off mode (MPC_TKO_SPEED 1.5 m/s)', url: 'https://docs.px4.io/main/en/flight_modes_mc/takeoff.html' },
];
