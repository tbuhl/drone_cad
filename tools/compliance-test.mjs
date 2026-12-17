// SORA 2.5 / compliance regression test.
// 1) Hand-checked cases against the EASA AMC tables (iGRC, M1 floor, M2, SAIL,
//    containment, contingency volume). 2) Summary of every template.
// Run: node tools/compliance-test.mjs   (exit code 1 on a failed assertion)
import { LIBRARY } from '../js/data/library.js';
import { evaluate, cloneDesign } from '../js/design.js';
import { TEMPLATES } from '../js/data/templates.js';
import { soraAssess, euPathway, usPathway } from '../js/compliance.js';
import { ownership } from '../js/maintenance.js';

let fail = 0;
const eq = (name, got, want) => { const ok = got === want; if (!ok) fail++; console.log(`${ok ? 'pass' : 'FAIL'}  ${name}: ${got}${ok ? '' : ` (expected ${want})`}`); };

// Synthetic design/result: only the fields the SORA helper reads.
const mk = ({ cd, v, sora = {}, chute = false, tw = 2.2, cruise = 10 }) => {
  const d = { mission: { cruiseMs: cruise }, comp: { sora }, equip: [], plan: null };
  const r = { geom: { span: cd }, ff: { vMax: v }, perf: { tw, auw: 20 }, equip: { items: chute ? [{ kind: 'chute', model: 'test chute', maxMtowKg: 25 }] : [] } };
  return soraAssess(d, r, null);
};

console.log('— iGRC (Table 2)');
eq('0.9 m, 20 m/s, < 5 /km²', mk({ cd: 0.9, v: 20, sora: { pop: 'p5' } }).igrc, 2);
eq('2.5 m, 30 m/s, < 500', mk({ cd: 2.5, v: 30, sora: { pop: 'p500' } }).igrc, 5);
eq('0.9 m but 30 m/s → 3 m column, < 500', mk({ cd: 0.9, v: 30, sora: { pop: 'p500' } }).igrc, 5);
eq('7 m, 60 m/s, < 50 000', mk({ cd: 7, v: 60, sora: { pop: 'p50k' } }).igrc, 8);
eq('7 m over assemblies → out of scope', mk({ cd: 7, v: 60, sora: { pop: 'asm' } }).outOfScope, true);
eq('3 m column, controlled ground area', mk({ cd: 2, v: 30, sora: { pop: 'cga' } }).igrc, 1);

console.log('— mitigations (Table 5, M1 floor)');
eq('8 m, < 50: iGRC 5, M1(A) M + M1(B) H → floor 2', mk({ cd: 7, v: 60, sora: { pop: 'p50', m1a: 'M', m1b: 'H', m2: '' } }).fgrc, 2);
eq('same + M2 medium → 1', mk({ cd: 7, v: 60, sora: { pop: 'p50', m1a: 'M', m1b: 'H', m2: 'M' } }).fgrc, 1);
eq('parachute auto-credits M2 medium', mk({ cd: 2, v: 30, chute: true, sora: { pop: 'p500' } }).fgrc, 4);
eq('M1(C) low −1', mk({ cd: 2, v: 30, sora: { pop: 'p500', m1c: 'L', m2: '' } }).fgrc, 4);

console.log('— SAIL (Table 7) and air risk');
eq('GRC 4, rural < 500 ft → ARC-b → SAIL III', mk({ cd: 2, v: 30, chute: true, sora: { pop: 'p500' } }).sail, 'III');
eq('GRC 5, urban < 500 ft → ARC-c → SAIL IV', mk({ cd: 2, v: 30, sora: { pop: 'p5k', m1a: 'L', m2: '' } }).sail, 'IV');
eq('controlled airspace AEC 8 → ARC-c', mk({ cd: 2, v: 30, sora: { aec: 'aec8' } }).arcRes, 'c');
eq('AEC 8 with one-class strategic mitigation → ARC-b', mk({ cd: 2, v: 30, sora: { aec: 'aec8', arcRed: 1 } }).arcRes, 'b');
eq('AEC 10 cannot be lowered', mk({ cd: 2, v: 30, sora: { aec: 'aec10', arcRed: 2 } }).arcRes, 'b');
eq('GRC 8 → certified', mk({ cd: 7, v: 60, sora: { pop: 'p50k', m2: '' } }).certified, true);

console.log('— containment (Tables 8–13)');
eq('3 m, SAIL II (iGRC 3), adjacent < 5 000, < 40k → Medium', mk({ cd: 2, v: 30, sora: { pop: 'p5', m2: '' } }).containment?.level, 'Medium');
eq('3 m, SAIL III (iGRC 4), adjacent < 5 000 → Low', mk({ cd: 2, v: 30, sora: { pop: 'p50', m2: '' } }).containment?.level, 'Low');
eq('3 m, SAIL II, adjacent < 500 → Low', mk({ cd: 2, v: 30, sora: { pop: 'p5', m2: '', adjPop: 'p500' } }).containment?.level, 'Low');
eq('8 m, SAIL III, adjacent < 50 000 → out of scope', mk({ cd: 7, v: 60, sora: { pop: 'p50', m2: 'M', adjPop: 'p50k' } }).containment?.code, 'X');

console.log('— contingency volume (Annex A.5.2 example: V0 10 m/s, HFG 100 m)');
const cv = mk({ cd: 2, v: 30, cruise: 10, sora: { hFG: 100, m2: '' } }).cv;
eq('S_CV ≈ 22.1 m', cv.s.toFixed(1), '22.1');
eq('H_CV ≈ 113.1 m', cv.h.toFixed(1), '113.1');

console.log('\n— templates');
for (const t of TEMPLATES) {
  const d = cloneDesign(t.design), r = evaluate(d, LIBRARY);
  if (!r.ok || !r.perf.hover) { console.log(t.id, 'cannot hover'); continue; }
  const s = soraAssess(d, r, null), eu = euPathway(d, r, s), us = usPathway(d, r, s), o = ownership(d, r);
  console.log(`${t.id.padEnd(15)} ${s.cd.toFixed(2)} m ${s.vMax.toFixed(0).padStart(2)} m/s ${s.colLabel.padEnd(13)} iGRC ${s.igrc ?? '–'} → ${s.fgrc ?? '–'}  ARC-${s.arcRes}  SAIL ${(s.sail || '–').padEnd(3)} cont ${(s.containment?.level || '–').padEnd(6)} buffer ${s.grb.value.toFixed(0).padStart(3)} m  | EU ${eu.openOk ? 'open A3' : s.certified ? 'certified' : 'specific'} | US ${us.p107 ? 'Part 107' : '44807'} | TCO $${o.perHour.toFixed(0)}/h`);
}
console.log(fail ? `\n${fail} assertion(s) FAILED` : '\nall assertions pass');
process.exit(fail ? 1 : 0);
