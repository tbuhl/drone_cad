// Validation of the rotor aerodynamics used by the dynamics simulation
// (js/rotoraero.js) against published test data and model definitions.
// `node tools/aero-validate.mjs` – exits 1 if a check is outside its tolerance.
import { geKan, geCheeseman, geWashout, GE_DATA, inflowJohnson, inflowMomentum, vrsBoundary, JOHNSON, thrustRatio, bladeBeta, bladeInfo, discFraction } from '../js/rotoraero.js';
import { LIBRARY } from '../js/data/library.js';
import { propCoeffs } from '../js/physics.js';
import { DEFAULT_DESIGN, cloneDesign, evaluate } from '../js/design.js';
import { simulate } from '../js/sim.js';

let bad = 0;
const row = (name, model, data, tol) => {
  const err = model - data, ok = Math.abs(err) <= tol;
  if (!ok) bad++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(34)} model ${model.toFixed(3)}  data ${data.toFixed(3)}  Δ ${err >= 0 ? '+' : ''}${err.toFixed(3)}  (±${tol})`);
  return Math.abs(err);
};
const check = (name, cond, info = '') => { if (!cond) bad++; console.log(`  ${cond ? 'ok  ' : 'FAIL'} ${name}${info ? '  ' + info : ''}`); };
const head = (t) => console.log(`\n${t}`);

/* 1. Multirotor ground effect – Kan et al. 2019 (Hummingbird hover data) */
head('1  Ground effect, multirotor: Kan et al. 2019 Model 1 vs Hummingbird hover flights (Fig. 4, V/vh = 0)');
console.log('   thrust at constant rpm, T/T_OGE = 1 / (required-thrust ratio)');
let worst = 0;
for (const [zR, req] of GE_DATA.kanHover) worst = Math.max(worst, row(`z/R = ${zR}`, geKan(zR), 1 / req, 0.03));
console.log(`   max |Δ| ${worst.toFixed(3)} – Model 1 is fitted over 0 ≤ V/vh ≤ 1.2, so it sits 1–2 % above the hover-only points`);
check('effect below 2.4 % above z = 5R (paper)', geKan(5) - 1 < 0.025, `+${((geKan(5) - 1) * 100).toFixed(1)} %`);
check('wash-out: none up to V/vh = 1.2 (separable model)', geWashout(1.2) === 1 && geWashout(0.5) === 1);

/* 2. Isolated rotor – Cheeseman & Bennett vs Sánchez-Cuevas 2019 single-rotor test stand */
head('2  Ground effect, single rotor: Cheeseman & Bennett (1955) vs Sánchez-Cuevas et al. 2019 Fig. 3');
for (const [zR, T] of GE_DATA.scSingle) row(`z/R = ${zR}`, geCheeseman(zR), T, zR < 0.8 ? 0.04 : 0.015);
check('multirotor effect larger than isolated-rotor theory at z/R = 2 (Carter 2021, Kan 2019)', geKan(2) > geCheeseman(2), `${geKan(2).toFixed(3)} vs ${geCheeseman(2).toFixed(3)}`);

/* 3. Two rotors without a body – fountain loss */
head('3  Rotor pair without fuselage: Sánchez-Cuevas et al. 2019 Fig. 10 (2 cm tip gap)');
const minPair = GE_DATA.scPair.reduce((a, b) => (b[1] < a[1] ? b : a));
console.log(`   measured minimum ${minPair[1].toFixed(3)} at z/R = ${minPair[0]} (loss ${((1 - minPair[1]) * 100).toFixed(1)} %) – the fountain between bare rotors;`);
console.log('   with a fuselage the fountain hits the body and adds lift (Kan, Carter), so the multirotor model is used in the simulation.');
check('fountain loss is small (< 3 %) and confined to 1.2 < z/R < 2.5', minPair[1] > 0.97 && minPair[0] > 1.2 && minPair[0] < 2.5);

/* 4. Vortex ring state – Johnson NASA TP-2005-213477 */
head('4  Inflow model: Johnson (NASA TP-2005-213477) Tables 3/4 and momentum theory');
row('(Vz+v)/vh at Vz/vh = −0.45 (point N)', inflowJohnson(JOHNSON.VzN), JOHNSON.uN, 0.002);
row('(Vz+v)/vh at Vz/vh = −1.50 (point X)', inflowJohnson(JOHNSON.VzX), JOHNSON.uX, 0.002);
const slope = (Z, X = 0) => (inflowJohnson(Z + 1e-3, X) - inflowJohnson(Z - 1e-3, X)) / 2e-3;
check('zero slope at the stability boundary N and X', Math.abs(slope(-0.45)) < 0.03 && Math.abs(slope(-1.5)) < 0.03, `${slope(-0.45).toFixed(3)} / ${slope(-1.5).toFixed(3)}`);
check('negative slope (unstable heave) between N and X', [-0.6, -0.8, -1.0, -1.2, -1.4].every((Z) => slope(Z) < 0));
check('positive slope (stable) outside', [0.5, 0, -0.3, -1.8, -2.5, -3].every((Z) => slope(Z) > 0));
for (const Z of [2, 1, 0.5, 0]) row(`climb: momentum theory Vz/vh = ${Z}`, inflowJohnson(Z), inflowMomentum(Z), 1e-3);
for (const Z of [-2.5, -3, -4]) row(`windmill brake Vz/vh = ${Z}`, inflowJohnson(Z), inflowMomentum(Z), 1e-3);
check('no VRS increment at Vx/vh ≥ VxM = 0.95', Math.abs(inflowJohnson(-1, 1.0, true) - inflowJohnson(-1, 1.0, false)) < 1e-9);
const b0 = vrsBoundary(0), b5 = vrsBoundary(0.5);
console.log(`   instability band Vz/vh ${b0.onset.toFixed(2)} … ${b0.end.toFixed(2)} in vertical descent, ${b5.onset.toFixed(2)} … ${b5.end.toFixed(2)} at Vx/vh = 0.5`);
check('band overlaps flight-test roughness (Yeates: −0.23 … −1.25 vh)', b0.onset < -0.23 && b0.onset > -0.6 && b0.end < -1.25 && b0.end > -1.7);
check('band narrows with forward speed (Johnson Fig. 2, Newman)', b5.onset < b0.onset && b5.end > b0.end);

/* 5. Thrust at constant rpm – blade-element theory */
head('5  Thrust at constant rpm (blade-element theory, uniform inflow)');
const pc = propCoeffs(LIBRARY.find((p) => p.id === 'mj-70x24'));
const bi = bladeInfo(pc.ct, pc.pd), beta = bi.beta;
console.log(`   Mejzlik 70x24 (manufacturer data): ct ${pc.ct.toFixed(3)}, P/D ${pc.pd.toFixed(2)} ⇒ β ${beta.toFixed(2)}, implied solidity σ ${bi.sigma.toFixed(3)}, zero-thrust J0 ${bi.J0.toFixed(2)}`);
row('static: T/T_h at Vz = 0', thrustRatio(0, 0, beta), 1, 1e-3);
const x = 0.05, dTdx = (thrustRatio(x, 0, beta) - thrustRatio(-x, 0, beta)) / (2 * x);
row('slope near hover dτ/d(Vz/vh) = −1/(2β−1)', dTdx, -1 / (2 * beta - 1), 0.01);
row('zero thrust at Vz/vh = β (J = J0)', thrustRatio(beta * 0.999, 0, beta), 0, 0.02);
const sig = LIBRARY.filter((p) => p.cat === 'prop').map((p) => { const c = propCoeffs(p); return bladeInfo(c.ct, c.pd).sigma; });
check('implied solidity of every library prop is plausible (0.05–0.15)', sig.every((s) => s > 0.05 && s < 0.15), `${Math.min(...sig).toFixed(3)} … ${Math.max(...sig).toFixed(3)}`);
check('translational lift: more thrust at constant rpm with in-plane flow', thrustRatio(0, 0.5, beta) > 1.02, `τ(0, 0.5) = ${thrustRatio(0, 0.5, beta).toFixed(3)}`);
check('VRS: thrust at constant rpm falls with descent between N and X', thrustRatio(-1.4, 0, beta) < thrustRatio(-0.6, 0, beta));
check('solidity fallback β (no pitch) close to the pitch-based value', Math.abs(bladeBeta(pc.ct) - beta) < 0.4, `${bladeBeta(pc.ct).toFixed(2)} vs ${beta.toFixed(2)}`);

/* 6. Platform edge – disc area over the platform */
head('6  Partial ground cover at an edge (circular segment)');
row('disc centred on the edge', discFraction(0, 1, 0), 0.5, 1e-9);
row('edge at 0.5 R past the centre', discFraction(0, 1, 0.5), 1 - (Math.acos(0.5) - 0.5 * Math.sqrt(0.75)) / Math.PI, 1e-9);

/* 7. Landing gear – spring-mass check */
head('7  Landing gear: simulated touchdown vs spring-mass theory');
{
  const d = cloneDesign(DEFAULT_DESIGN), r = evaluate(d, LIBRARY);
  for (const defl of [15, 25, 50]) {
    const s = simulate(d, r, { scenario: 'hardland', windMs: 0, gearDefl: defl, gearLimit: 99 });
    const v = s.metrics.vTouch, g = 9.80665, wn = Math.sqrt(g / (defl / 1000)), z = 0.3, wd = wn * Math.sqrt(1 - z * z);
    // impact of a damped spring at velocity v: x = v/ωd·e^(−ζωn t)·sin ωd t, F/m = ωn²x + 2ζωn·ẋ
    let nDyn = 0;
    for (let k = 0; k <= 2000; k++) {
      const t = (k / 2000) * Math.PI / wd, e = Math.exp(-z * wn * t);
      const x = (v / wd) * e * Math.sin(wd * t), xd = v * e * (Math.cos(wd * t) - (z * wn / wd) * Math.sin(wd * t));
      nDyn = Math.max(nDyn, (wn * wn * x + 2 * z * wn * xd) / g);
    }
    // the rotors carry the weight at contact; the autopilot then cuts thrust, so up to 1 × W more
    const n = s.metrics.gearPeak, ok = n >= nDyn - 0.05 && n <= nDyn + 1.0;
    check(`peak gear load, δ = ${defl} mm, v = ${v.toFixed(2)} m/s`, ok, `sim ${n.toFixed(2)} × W, damped spring ${nDyn.toFixed(2)} (+ ≤ 1 weight transfer)`);
  }
}

/* 8. End-to-end: ground cushion in the simulation equals the model */
head('8  End-to-end: thrust factor on the ground in the simulation');
{
  const d = cloneDesign(DEFAULT_DESIGN), r = evaluate(d, LIBRARY);
  const s = simulate(d, r, { scenario: 'takeoff', windMs: 0 });
  const M = s.model;
  const hRot = M.hGear - Math.max(0.005, s.params.gearDefl / 1000) + Math.max(...M.rotY);
  row('ground-effect factor at lift-off (upper rotors)', s.rec.geMax[0], geKan(hRot / M.Rp), 0.005);
}

console.log(bad ? `\n${bad} check(s) outside tolerance` : '\nall checks within tolerance');
process.exit(bad ? 1 : 0);
