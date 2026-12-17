// Compliance helpers (Phase 6): EU SORA 2.5 pre-assessment, EU category and
// technical checklist, US FAA pathway. Indicative pre-design aid – not legal advice.
//
// SORA tables are transcribed from the EASA AMC & GM to Regulation (EU) 2019/947,
// Issue 1 Amendment 3 (SORA 2.5), Annex to ED Decision 2025/018/R:
//   iGRC Table 2 (S.4.2), mitigations Table 5 (S.4.3), AEC/ARC Annex C,
//   SAIL Table 7 (S.4.7), TMPR Table 6, containment Tables 8–13 (S.4.8),
//   OSOs Table 14 (S.4.9), contingency volume and ground risk buffer Annex A.5.2.
import { G0 } from './physics.js';

export const SORA_REF = 'EASA AMC1 Art. 11 (SORA 2.5), ED Decision 2025/018/R';

/* ------------------------------------------------------------ inputs */
export const POP_BANDS = [
  { k: 'cga', label: 'Controlled ground area', desc: 'only involved persons present', max: 0 },
  { k: 'p5', label: '< 5 /km² · remote', desc: 'forests, deserts, large farm parcels', max: 5 },
  { k: 'p50', label: '< 50 /km² · lightly populated', desc: 'small farms, very large residential lots', max: 50 },
  { k: 'p500', label: '< 500 /km² · sparsely populated', desc: 'homes and small businesses on large lots', max: 500 },
  { k: 'p5k', label: '< 5 000 /km² · suburban', desc: 'single-family homes, apartments, commercial', max: 5000 },
  { k: 'p50k', label: '< 50 000 /km² · high-density metro', desc: 'downtown, multistorey buildings', max: 50000 },
  { k: 'asm', label: '> 50 000 /km² · assemblies of people', desc: 'gatherings where people cannot move away', max: Infinity },
];
const IGRC = { cga: [1, 1, 2, 3, 3], p5: [2, 3, 4, 5, 6], p50: [3, 4, 5, 6, 7], p500: [4, 5, 6, 7, 8], p5k: [5, 6, 7, 8, 9], p50k: [6, 7, 8, 9, 10], asm: [7, 8, null, null, null] };
const COLS = [{ dim: 1, v: 25 }, { dim: 3, v: 35 }, { dim: 8, v: 75 }, { dim: 20, v: 120 }, { dim: 40, v: 200 }];

export const MITIGATIONS = {
  m1a: { label: 'M1(A) Sheltering', levels: { L: -1, M: -2 } },
  m1b: { label: 'M1(B) Operational restrictions', levels: { M: -1, H: -2 } },
  m1c: { label: 'M1(C) Ground observation', levels: { L: -1 } },
  m2: { label: 'M2 Impact dynamics reduced (e.g. parachute)', levels: { M: -1, H: -2 } },
};

export const AEC = [
  { k: 'aec1', arc: 'd', label: 'AEC 1 · airport/heliport environment, class B/C/D' },
  { k: 'aec2', arc: 'd', label: 'AEC 2 · > 500 ft AGL in a Mode-S veil / TMZ' },
  { k: 'aec3', arc: 'd', label: 'AEC 3 · > 500 ft AGL, controlled airspace' },
  { k: 'aec4', arc: 'c', label: 'AEC 4 · > 500 ft AGL, uncontrolled, over urban' },
  { k: 'aec5', arc: 'c', label: 'AEC 5 · > 500 ft AGL, uncontrolled, over rural' },
  { k: 'aec6', arc: 'c', label: 'AEC 6 · airport/heliport environment, class E/F/G' },
  { k: 'aec7', arc: 'c', label: 'AEC 7 · < 500 ft AGL in a Mode-S veil / TMZ' },
  { k: 'aec8', arc: 'c', label: 'AEC 8 · < 500 ft AGL, controlled airspace' },
  { k: 'aec9', arc: 'c', label: 'AEC 9 · < 500 ft AGL, uncontrolled, over urban' },
  { k: 'aec10', arc: 'b', label: 'AEC 10 · < 500 ft AGL, uncontrolled, over rural' },
  { k: 'aec11', arc: 'b', label: 'AEC 11 · above FL600' },
  { k: 'aec12', arc: 'a', label: 'AEC 12 · atypical / segregated airspace' },
];
// Strategic mitigation by airspace density (Annex C): how far the iARC may be lowered.
const ARC_RED = { aec1: 2, aec2: 2, aec3: 2, aec4: 1, aec5: 1, aec6: 1, aec7: 1, aec8: 1, aec9: 1, aec10: 0, aec11: 0, aec12: 0 };

const SAIL = { 2: ['I', 'II', 'IV', 'VI'], 3: ['II', 'II', 'IV', 'VI'], 4: ['III', 'III', 'IV', 'VI'], 5: ['IV', 'IV', 'IV', 'VI'], 6: ['V', 'V', 'V', 'VI'], 7: ['VI', 'VI', 'VI', 'VI'] };
const SAIL_N = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6 };
const TMPR = { a: 'none', b: 'Low', c: 'Medium', d: 'High' };

// Containment (Tables 8–13). Column limits: adjacent-area average density and the
// largest outdoor assembly within 1 km; X = out of scope of the specific category.
const CONT = [
  { dim: 1, dens: [Infinity, 50000, 50000], asm: [Infinity, 400000, 40000],
    rows: { 1: 'HML', 2: 'HML', 3: 'MLL', 4: 'LLL', 5: 'LLL', 6: 'LLL' } },
  { dim: 3, dens: [Infinity, 50000, 5000, 500], asm: [Infinity, 400000, 40000, 40000],
    rows: { 1: 'XHML', 2: 'XHML', 3: 'XMLL', 4: 'MLLL', 5: 'LLLL', 6: 'LLLL' } },
  { dim: 8, dens: [Infinity, 50000, 5000, 500, 50], asm: [Infinity, 400000, 40000, 40000, 40000],
    rows: { 1: 'XXHML', 2: 'XXHML', 3: 'XXMLL', 4: 'XMLLL', 5: 'MLLLL', 6: 'LLLLL' } },
  { dim: 20, dens: [Infinity, 50000, 5000, 500, 50], asm: [Infinity, 400000, 40000, 40000, 40000],
    rows: { 1: 'XXXHM', 2: 'XXXHM', 3: 'XXXML', 4: 'XXMLL', 5: 'XMLLL', 6: 'MLLLL' } },
  { dim: 40, dens: [Infinity, 50000, 5000, 500, 50], asm: [Infinity, 400000, 40000, 40000, 40000],
    rows: { 1: 'XXXXH', 2: 'XXXXH', 3: 'XXXXM', 4: 'XXXML', 5: 'XXMLL', 6: 'XMLLL' } },
];
export const ADJ_POP = [
  { k: 'p50', label: '< 50 /km²', max: 50 }, { k: 'p500', label: '< 500 /km²', max: 500 },
  { k: 'p5k', label: '< 5 000 /km²', max: 5000 }, { k: 'p50k', label: '< 50 000 /km²', max: 50000 },
  { k: 'any', label: '≥ 50 000 /km²', max: Infinity },
];
export const ADJ_ASM = [
  { k: 'a40k', label: '< 40 000 people', max: 40000 }, { k: 'a400k', label: '40 000 – 400 000', max: 400000 },
  { k: 'any', label: '> 400 000', max: Infinity },
];

// OSOs (Table 14): robustness per SAIL I..VI, who provides the evidence.
export const OSOS = [
  ['01', 'UAS operator is a competent and/or proven organisation', 'NLMHHH', 'Operator'],
  ['02', 'UAS designed and produced by a competent and/or proven organisation', 'NNLMHH', 'Designer'],
  ['03', 'UAS maintenance', 'LLMMHH', 'Operator · designer'],
  ['04', 'Components essential to safe operations designed to an airworthiness design standard', 'NNNMHH', 'Designer'],
  ['05', 'UAS designed considering system safety and reliability', 'NNLMHH', 'Designer'],
  ['06', 'C3 link characteristics appropriate for the operation', 'NLLMHH', 'Operator · designer'],
  ['07', 'Conformity check of the UAS configuration', 'LLMMHH', 'Operator'],
  ['08', 'Operational procedures defined, validated and adhered to', 'LMHHHH', 'Operator · training · designer'],
  ['09', 'Remote crew trained and current', 'LLMMHH', 'Operator · training'],
  ['13', 'External services supporting the operation are adequate', 'LLMHHH', 'Operator'],
  ['16', 'Multi-crew coordination', 'LLMMHH', 'Operator · training'],
  ['17', 'Remote crew is fit to operate', 'LLMMHH', 'Operator'],
  ['18', 'Automatic protection of the flight envelope from human errors', 'NNLMHH', 'Designer'],
  ['19', 'Safe recovery from human error', 'NNLMMH', 'Designer'],
  ['20', 'Human factors evaluation performed, HMI appropriate', 'NLLMMH', 'Designer'],
  ['23', 'Environmental conditions for safe operations defined and measurable', 'LLMMHH', 'Designer'],
  ['24', 'UAS designed and qualified for adverse environmental conditions', 'NNMHHH', 'Designer'],
];
const ROB = { N: 'NR', L: 'Low', M: 'Medium', H: 'High' };

export const DEFAULT_SORA = {
  pop: 'p500', vlos: 'auto', aec: 'auto', arcRed: 0, hFG: 0, v0: 0, vMax: 0, altSrc: 'baro', buffer: 'auto',
  m1a: '', m1b: '', m1c: '', m2: 'auto', tP: 2, vz: 5, windMax: 10, adjPop: 'p5k', adjAsm: 'a40k', shelterAdj: false,
};

/* ------------------------------------------------------- SORA 2.5 */
// d: design, r: evaluate() result, plan: planMission() result (optional).
export function soraAssess(d, r, plan = null) {
  const inp = { ...DEFAULT_SORA, ...(d.comp?.sora || {}) };
  const notes = [];
  const chute = r.equip?.items?.find((e) => e.kind === 'chute') || null;
  const cd = r.geom.span;                                                    // max characteristic dimension (tip-to-tip)
  const vMaxModel = r.ff?.vMax || 20;
  const vMax = inp.vMax > 0 ? inp.vMax : vMaxModel;
  const V0 = inp.v0 > 0 ? inp.v0 : (d.mission.cruiseMs > 0 ? d.mission.cruiseMs : 10);
  const foot = plan?.footprint;
  const hFG = inp.hFG > 0 ? inp.hFG : foot?.maxAltM ? Math.ceil(foot.maxAltM / 10) * 10 : 120;
  const vlos = inp.vlos === 'auto' ? !(foot && foot.maxDistM > 500) && !['route', 'delivery'].includes(d.plan?.type) : inp.vlos === 'vlos';

  // Step 2 – iGRC column: first column whose dimension AND speed bound both cover the UA.
  let col = COLS.findIndex((c) => cd <= c.dim && vMax <= c.v);
  const beyond = col < 0;
  if (beyond) col = 4;
  const colDim = COLS.findIndex((c) => cd <= c.dim);
  if (!beyond && colDim >= 0 && colDim < col) notes.push(`Speed sets the iGRC column: limiting the commanded speed to ≤ ${COLS[colDim].v} m/s in the flight controller would use the ${COLS[colDim].dim} m column (iGRC ${(IGRC[inp.pop] || IGRC.p500)[colDim] ?? '–'}).`);
  const iRow = IGRC[inp.pop] || IGRC.p500;
  const igrc = iRow[col];
  const outOfScope = beyond || igrc == null;

  // Step 3 – mitigations (M1 in sequence, floored at the controlled-ground-area value; then M2).
  const m2Level = inp.m2 === 'auto' ? (chute ? 'M' : '') : inp.m2;
  const steps = [];
  let g = igrc ?? 99;
  for (const k of ['m1a', 'm1b', 'm1c']) {
    const lv = inp[k]; const red = MITIGATIONS[k].levels[lv];
    if (red) { g += red; steps.push({ k, level: lv, red }); }
  }
  const floor = IGRC.cga[col];
  if (g < floor && igrc != null) { notes.push(`M1 credit capped: the final GRC cannot go below the controlled-ground-area value (${floor}) for this column.`); g = floor; }
  if (m2Level && MITIGATIONS.m2.levels[m2Level]) { const red = MITIGATIONS.m2.levels[m2Level]; g += red; steps.push({ k: 'm2', level: m2Level, red, auto: inp.m2 === 'auto' }); }
  const fgrc = outOfScope ? null : Math.max(1, g);
  if (m2Level && !chute) notes.push('M2 credit claimed without a parachute in the equipment list – document the impact-energy reduction.');

  // Operational volume (Annex A.5.2, multirotor stopping at ≤ 45° pitch, T/W ≥ 2).
  const tR = 1;
  const useChute = !!chute && (inp.buffer === 'auto' || inp.buffer === 'parachute');
  const sCM = useChute ? V0 * inp.tP : (V0 * V0) / (2 * G0 * Math.tan(Math.PI / 4));
  const sCV = 3 + 3 + 1 + V0 * tR + sCM;
  const hAM = inp.altSrc === 'gnss' ? 4 : 1;
  const hCM = useChute ? 0.7 * V0 * inp.tP : (V0 * V0) / (2 * G0);
  const hCV = hFG + hAM + 0.7 * V0 * tR + hCM;
  const grbRule = hCV + cd / 2;
  const grbBallistic = V0 * Math.sqrt((2 * hCV) / G0) + cd / 2;
  const grbChute = chute ? V0 * inp.tP + Math.max(3, inp.windMax) * hCV / Math.max(1, inp.vz) : null;
  const bufMethod = inp.buffer === 'auto' ? (chute ? 'parachute' : 'ballistic') : inp.buffer;
  const grb = bufMethod === 'parachute' && grbChute != null ? grbChute : bufMethod === '1:1' ? grbRule : grbBallistic;
  if (r.perf.tw < 2) notes.push(`Contingency stopping distance assumes T/W ≥ 2 (design: ${r.perf.tw.toFixed(2)}) – substantiate a longer stop.`);

  // Step 4/5 – air risk.
  const above500 = hCV > 152.4;
  const aecK = inp.aec === 'auto' ? (above500 ? (['p5k', 'p50k', 'asm'].includes(inp.pop) ? 'aec4' : 'aec5') : (['p5k', 'p50k', 'asm'].includes(inp.pop) ? 'aec9' : 'aec10')) : inp.aec;
  const aec = AEC.find((a) => a.k === aecK) || AEC[9];
  const red = Math.min(inp.arcRed || 0, ARC_RED[aec.k]);
  const arcs = 'abcd';
  const arcRes = aec.arc === 'a' ? 'a' : arcs[Math.max(1, arcs.indexOf(aec.arc) - red)];
  if (red) notes.push(`Residual ARC-${arcRes} needs a strategic-mitigation case (local air-traffic density, time or boundary restrictions – Annex C) accepted by the authority/ANSP.`);
  if (!vlos && inp.aec === 'auto') notes.push('Air risk class assumed from height and population; check the actual airspace (controlled, TMZ/RMZ, airport environment) on the aeronautical chart.');

  // Step 7 – SAIL.
  const certified = outOfScope || fgrc > 7;
  const sail = certified ? null : SAIL[Math.max(2, fgrc)][arcs.indexOf(arcRes)];
  const tmpr = vlos ? 'VLOS deconfliction scheme (see-and-avoid)' : TMPR[arcRes] === 'none' ? 'No requirement' : `${TMPR[arcRes]} robustness (Annex D – DAA / ADS-B / U-space)`;

  // Step 8 – containment.
  const adjKm = Math.min(35, Math.max(5, (vMax * 180) / 1000));
  let containment = null, contTable = null;
  if (sail) {
    contTable = CONT.find((t) => cd <= t.dim) || CONT[4];
    const dMax = (ADJ_POP.find((p) => p.k === inp.adjPop) || ADJ_POP[2]).max;
    const aMax = (ADJ_ASM.find((p) => p.k === inp.adjAsm) || ADJ_ASM[0]).max;
    let jD = -1, jA = -1;
    contTable.dens.forEach((lim, j) => { if (dMax <= lim) jD = j; });
    contTable.asm.forEach((lim, j) => { if (aMax <= lim) jA = j; });
    const j = Math.min(jD, jA);
    const c = j < 0 ? 'X' : contTable.rows[SAIL_N[sail]][j];
    containment = { level: { H: 'High', M: 'Medium', L: 'Low', X: 'Out of scope' }[c], code: c };
    if (contTable.dim > 1 && contTable.dim <= 3 && inp.shelterAdj) notes.push('Sheltering in the adjacent area gives the same containment values for a 3 m UA (Tables 9/10).');
  }

  // Step 9 – OSOs.
  const osos = sail ? OSOS.map(([id, title, rob, who]) => ({ id, title, who, req: ROB[rob[SAIL_N[sail] - 1]] })) : [];

  let verdict, level;
  if (outOfScope) { verdict = beyond ? 'Outside the SORA table (UA larger/faster than 40 m / 200 m/s) – certified category' : 'Not part of SORA at this population density – certified category'; level = 'error'; }
  else if (certified) { verdict = `Final GRC ${fgrc} > 7 – the operation falls in the certified category unless mitigated further`; level = 'error'; }
  else if (containment?.code === 'X') { verdict = `SAIL ${sail}, but containment is out of scope for this adjacent area – relocate or raise the SAIL`; level = 'error'; }
  else { verdict = `SAIL ${sail} · specific category (operational authorisation)`; level = SAIL_N[sail] >= 5 ? 'warn' : 'ok'; }

  return {
    inp, cd, vMax, vMaxModel, V0, hFG, vlos, col, colLabel: `${COLS[col].dim} m / ${COLS[col].v} m/s`, igrc, outOfScope, steps, floor, fgrc,
    chute, m2Level, cv: { s: sCV, h: hCV, hAM }, grb: { value: grb, method: bufMethod, rule: grbRule, ballistic: grbBallistic, chute: grbChute },
    footprintM: sCV + grb, aec, arcInit: aec.arc, arcRes, arcRedMax: ARC_RED[aec.k], sail, certified, tmpr, adjKm, containment, contTable,
    osos, verdict, level, notes, above500,
  };
}

/* ----------------------------------------------- EU category & checklist */
export function euPathway(d, r, sora) {
  const auw = r.perf.auw, cd = r.geom.span, eq = r.equip?.items || [];
  const has = (k) => eq.some((e) => e.kind === k);
  const spray = has('spray'), drop = spray || has('hook') || (eq.some((e) => /winch/i.test(e.model)));
  const reasons = [];
  let cat;
  const openOk = auw < 25 && sora.vlos && sora.hFG <= 120 && !drop;
  if (openOk) {
    cat = 'Open – A3 (privately built < 25 kg, ≥ 150 m from residential/commercial/industrial areas)';
    reasons.push('Below 25 kg MTOM, VLOS, ≤ 120 m, no dropping of material: the open category A3 is possible without class marking.');
  } else {
    if (auw >= 25) reasons.push(`MTOM ${auw.toFixed(1)} kg ≥ 25 kg → not open category.`);
    if (!sora.vlos) reasons.push('BVLOS → not open category.');
    if (sora.hFG > 120) reasons.push(`Flight height ${sora.hFG} m > 120 m → not open category.`);
    if (drop) reasons.push(`${spray ? 'Spraying' : 'Dropping / lowering payload'} → not open category${spray ? ' (dangerous goods; national derogation from Dir. 2009/128/EC needed)' : ''}.`);
    cat = sora.certified ? 'Certified category' : `Specific category – SORA ${sora.sail ? 'SAIL ' + sora.sail : ''}`;
  }
  if (auw < 25 && cd < 3 && !openOk && !sora.certified) {
    reasons.push(sora.vlos
      ? 'Standard scenario STS-01 (VLOS over a controlled ground area) needs a C5 class-marked UAS; a privately built UAS can use PDRA-S01 instead.'
      : 'Standard scenario STS-02 (BVLOS with airspace observers, sparsely populated) needs a C6 class-marked UAS; a privately built UAS can use PDRA-S02 instead.');
  }
  if (cd >= 3) reasons.push(`Characteristic dimension ${cd.toFixed(2)} m ≥ 3 m: flight over assemblies of people would be certified category; no STS.`);

  const C = [];
  const add = (item, st, note = '') => C.push({ item, st, note });
  add('MTOM < 25 kg (open category, STS, C2–C6 classes)', auw < 25 ? 'ok' : 'info', `${auw.toFixed(1)} kg`);
  add('Max characteristic dimension < 3 m (STS / C3–C6)', cd < 3 ? 'ok' : 'info', `${cd.toFixed(2)} m tip-to-tip`);
  add('Direct remote identification (open C1–C6 and specific category)', eq.some((e) => /remote id/i.test(e.model)) ? 'ok' : 'warn', eq.some((e) => /remote id/i.test(e.model)) ? 'Remote ID module fitted' : 'add a Remote ID module');
  add('Geo-awareness / geofence to the operational volume', 'manual', 'flight-controller function (ArduPilot/PX4 fence) – configure and test');
  add('Flight termination independent of the flight controller (C5/C6, medium/high containment)', sora.chute ? 'ok' : 'warn', sora.chute ? `${sora.chute.model} with independent trigger` : 'none – parachute or separate FTS');
  add('Parachute credited as M2 (ASTM F3322 or MoC Light-UAS.2512 for medium)', sora.chute ? (sora.chute.maxMtowKg >= auw ? 'ok' : 'error') : 'info', sora.chute ? `rated ${sora.chute.maxMtowKg} kg, AUW ${auw.toFixed(1)} kg` : 'no parachute');
  add('Loss of C2 link: automatic return / land procedure', 'manual', 'failsafe parameters, test on every firmware change');
  add('System safety & reliability (OSO 05): motor-out capability', r.motorOut ? (r.motorOut.tw >= 1.15 ? 'ok' : 'warn') : 'warn', r.motorOut ? `T/W ${r.motorOut.tw.toFixed(2)} after one rotor failure` : 'quad: no motor-out redundancy');
  add('C5 low-speed mode / C6 ground-speed limit (verify against Reg. (EU) 2019/945 Parts 16–17)', 'manual', `model max speed ≈ ${sora.vMaxModel.toFixed(0)} m/s – limit in the flight controller`);
  add('Lights for controllability / night operation', 'manual', 'green flashing light for night operations');
  return { category: cat, reasons, checklist: C, openOk };
}

/* ----------------------------------------------------- US FAA pathway */
export function usPathway(d, r, sora) {
  const auw = r.perf.auw, lb = auw / 0.45359237, eq = r.equip?.items || [];
  const spray = eq.some((e) => e.kind === 'spray');
  const C = [];
  const add = (item, st, note = '') => C.push({ item, st, note });
  const p107 = lb < 55;
  const path = p107 ? 'Part 107 (small UAS < 55 lb)' : '49 U.S.C. 44807 exemption + COA (UAS ≥ 55 lb)';
  add(`Weight ${lb.toFixed(1)} lb (${auw.toFixed(1)} kg) incl. payload`, p107 ? 'ok' : 'warn', p107 ? 'Part 107 applies' : '≥ 55 lb: section 44807 exemption, aircraft registration under Part 47');
  add('Remote ID (Part 89): standard RID or broadcast module', eq.some((e) => /remote id/i.test(e.model)) ? 'ok' : 'warn');
  if (!sora.vlos) add('BVLOS: § 107.31 waiver (or 44807 terms); Part 108 BVLOS rule proposed 2025 – check status', 'warn');
  if (sora.hFG > 122) add(`Above 400 ft AGL (${sora.hFG} m): § 107.51(b) waiver unless within 400 ft of a structure`, 'warn');
  if (sora.vMax > 44.7) add(`Max speed ${sora.vMax.toFixed(0)} m/s > 100 mph: § 107.51(a) waiver or speed limit`, 'warn');
  if (spray) add('Dispensing agricultural products: Part 137 agricultural aircraft operator certificate (+ 44807 exemption if ≥ 55 lb)', 'warn');
  if (spray) add('Hazardous materials (§ 107.36): pesticides need the Part 137 exemption terms', 'warn');
  add('Operations over people: Subpart D categories; heavy UAS generally need a § 107.39 waiver', p107 && auw < 25 ? 'manual' : 'warn');
  add('Controlled airspace: LAANC or DroneZone authorisation (§ 107.41)', 'manual');
  add('Night: anti-collision lighting visible 3 SM (§ 107.29)', 'manual');
  add('Dropping objects allowed if no undue hazard (§ 107.23(b))', eq.some((e) => e.kind === 'hook') ? 'manual' : 'info');
  return { path, checklist: C, p107 };
}
