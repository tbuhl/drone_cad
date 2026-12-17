// Phase 7 platform logic test: packs (hash, validation, composition), part
// review, project revisions (diff, merge, divergence), embed summaries.
// Run: node tools/platform-test.mjs [pack.json ...]   (exit code 1 on failure)
// With file arguments it validates those packs instead (used by CI on library/packs).
import fs from 'fs';
import path from 'path';
import { LIBRARY } from '../js/data/library.js';
import { evaluate, cloneDesign, DEFAULT_DESIGN } from '../js/design.js';
import {
  stableStringify, makePack, verifyPack, validatePack, composeLibrary, reviewPart, semverCmp,
  newProject, addRevision, headsOf, mergeProjects, diffDesigns, summaryOf, staticEmbedHtml, markdownSummary,
  encodeShare, decodeShare, usedParts, usedPrices,
} from '../js/platform.js';

let fail = 0;
const ok = (name, cond, extra = '') => { if (!cond) fail++; console.log(`${cond ? 'pass' : 'FAIL'}  ${name}${extra ? ' – ' + extra : ''}`); };

const files = process.argv.slice(2);
if (files.length) {
  // CI mode: validate pack files (structure, hash, automated review).
  for (const f of files) {
    const p = JSON.parse(fs.readFileSync(f, 'utf8'));
    if (Array.isArray(p.packs)) {                       // library/packs/index.json
      for (const e of p.packs) {
        const fp = path.join(path.dirname(f), e.file || '');
        const pk = e.file && fs.existsSync(fp) ? JSON.parse(fs.readFileSync(fp, 'utf8')) : null;
        ok(`${f}: entry ${e.id} → ${e.file}`, !!pk && pk.pack?.id === e.id && pk.pack?.version === e.version, pk ? `file has ${pk.pack?.id} ${pk.pack?.version}` : 'file missing');
      }
      continue;
    }
    if (p.format !== 'liftcad-pack') { console.log(`skip  ${f} (not a pack)`); continue; }
    const v = validatePack(p, LIBRARY);
    const h = await verifyPack(p);
    ok(`${f}: structure`, v.ok, v.errors.join(' | '));
    ok(`${f}: sha256`, h !== false, h === null ? 'no hash' : '');
    for (const w of v.warnings) console.log(`warn  ${f}: ${w}`);
    for (const part of p.parts || []) {
      const rv = reviewPart(part, LIBRARY);
      ok(`${f}: ${part.id} automated review (${rv.summary})`, rv.level !== 'error', rv.checks.filter((c) => c.lvl === 'error').map((c) => c.msg).join(' | '));
      for (const c of rv.checks.filter((c) => c.lvl === 'warn')) console.log(`warn  ${part.id}: ${c.msg}`);
    }
  }
  process.exit(fail ? 1 : 0);
}

console.log('— hashing & packs');
ok('stable stringify ignores key order', stableStringify({ b: 1, a: [2, { d: 3, c: 4 }] }) === stableStringify({ a: [2, { c: 4, d: 3 }], b: 1 }));
const motor = LIBRARY.find((x) => x.cat === 'motor' && x.maxThrustKg && x.kv && x.url);
const contrib = { ...motor, id: 'acme-m100-kv90', model: 'ACME M100 KV90 (test)', brand: 'ACME' };
const pack = await makePack({ id: 'acme-test', name: 'ACME test pack', version: '1.0.0', author: 'tester', parts: [contrib], prices: [{ id: motor.id, usd: 999, date: '2026-12-01', source: 'https://example.invalid/quote' }] });
ok('pack hash verifies', (await verifyPack(pack)) === true);
const tampered = JSON.parse(JSON.stringify(pack)); tampered.parts[0].maxThrustKg *= 2;
ok('tampered pack fails hash', (await verifyPack(tampered)) === false);
ok('valid pack passes validation', validatePack(pack, LIBRARY).ok, validatePack(pack, LIBRARY).errors.join(' | '));
const clash = await makePack({ id: 'bad-pack', name: 'x', version: '1.0', parts: [{ ...motor }] });
const vc = validatePack(clash, LIBRARY);
ok('semver + built-in id clash rejected', !vc.ok && vc.errors.some((e) => /semantic/.test(e)) && vc.errors.some((e) => /built-in/.test(e)));
ok('semver compare', semverCmp('1.10.0', '1.9.3') > 0 && semverCmp('2.0.0', '2.0.0') === 0);

console.log('— library composition');
const lib = composeLibrary(LIBRARY, [pack], [], pack.prices);
ok('pack part added and tagged', lib.find((x) => x.id === contrib.id)?.pack?.id === 'acme-test');
const upd = lib.find((x) => x.id === motor.id);
ok('price update applied to built-in part', upd.usd === 999 && upd.usdBase === motor.usd && upd.priceDate === '2026-12-01');
ok('built-in object not mutated by price update', LIBRARY.find((x) => x.id === motor.id).usd === motor.usd);
ok('library size = built-in + 1', lib.length === LIBRARY.length + 1);

console.log('— automated part review');
const good = reviewPart(contrib, LIBRARY);
ok('copy of a real motor passes', good.level !== 'error' && !good.checks.some((c) => /Unusual/.test(c.msg)), good.summary);
const bad = reviewPart({ ...contrib, id: 'acme-bad', maxThrustKg: contrib.maxThrustKg * 20 }, LIBRARY);
ok('20× thrust flagged', bad.checks.some((c) => c.lvl === 'warn' && /Unusual/.test(c.msg)));
const batt = LIBRARY.find((x) => x.cat === 'battery' && x.chem === 'lipo');
ok('real LiPo energy density accepted', reviewPart({ ...batt, id: 'b-ok', model: 'B ok' }, LIBRARY).checks.some((c) => c.lvl === 'ok' && /Energy density/.test(c.msg)));
ok('LiPo at 3× capacity flagged', reviewPart({ ...batt, id: 'b-bad', model: 'B bad', capAh: batt.capAh * 3 }, LIBRARY).checks.some((c) => c.lvl === 'warn' && /Energy density/.test(c.msg)));
ok('missing mass is an error', reviewPart({ cat: 'prop', id: 'p-x', model: 'P', diaIn: 30 }, LIBRARY).level === 'error');

console.log('— projects');
const d0 = cloneDesign(DEFAULT_DESIGN), r0 = evaluate(d0, LIBRARY);
const prj = newProject('Test project', 'alice');
const a = addRevision(prj, d0, r0, { author: 'alice', note: 'baseline' });
const d1 = cloneDesign(d0); d1.mission.payloadKg += 5; d1.pack.parallel += 1;
const b = addRevision(prj, d1, evaluate(d1, LIBRARY), { author: 'alice', note: 'more payload' });
ok('revision chain', b.parent === a.id && b.n === 2 && headsOf(prj).length === 1);
const diff = diffDesigns(a.design, b.design).map((x) => x.path).sort();
ok('diff finds payload and pack changes', stableStringify(diff) === stableStringify(['mission.payloadKg', 'pack.parallel']), diff.join(', '));
// Bob edits from revision a in the team folder copy → diverged on merge.
const remote = JSON.parse(JSON.stringify(prj)); remote.revisions = remote.revisions.filter((x) => x.id === a.id);
const d2 = cloneDesign(d0); d2.frame.config = 'hexa-x';
addRevision(remote, d2, evaluate(d2, LIBRARY), { author: 'bob', note: 'try hexa', parent: a.id });
const m = mergeProjects(prj, remote);
ok('merge adds the remote revision', m.added === 1 && m.project.revisions.length === 3);
ok('parallel edits reported as diverged', m.diverged === true && headsOf(m.project).length === 2);
ok('merge is idempotent', mergeProjects(m.project, remote).added === 0);

console.log('— share links');
const v1 = decodeShare(encodeShare(d0));
ok('v1 link round-trips (no extra parts)', stableStringify(v1.design) === stableStringify(d0) && v1.parts.length === 0);
const libC = [...LIBRARY, { ...contrib, custom: true }];
const dC = cloneDesign(d0); dC.parts.motor = contrib.id; dC.name = 'Ünïcode – “test”';
const used = usedParts(dC, libC, new Set(LIBRARY.map((x) => x.id)));
ok('usedParts finds the custom motor only', used.length === 1 && used[0].id === contrib.id);
const v2 = decodeShare(encodeShare(dC, used));
const libP = composeLibrary(LIBRARY, [], [], [{ id: dC.parts.battery, usd: 1234, date: '2026-12-01', source: 'quote' }]);
const up = usedPrices(dC, libP, new Set(LIBRARY.map((x) => x.id)));
ok('usedPrices picks the updated battery price', up.length === 1 && up[0].usd === 1234 && decodeShare(encodeShare(d0, [], up)).prices[0].usd === 1234);
ok('v2 link carries the part and unicode name', v2.parts.length === 1 && v2.parts[0].id === contrib.id && !('custom' in v2.parts[0]) && v2.design.name === dC.name);

console.log('— embed summary');
const s = summaryOf(d0, r0, { money: (v) => `€${Math.round(v)}` });
const html = staticEmbedHtml(s, 'https://example.invalid/#d=x');
ok('static embed has no script', !/<script/i.test(html) && html.includes(s.config));
ok('markdown summary has table', /\| Take-off mass \|/.test(markdownSummary(s, 'u')));
const xss = staticEmbedHtml({ ...s, name: '<img src=x onerror=alert(1)>' }, 'u');
ok('names are escaped', !xss.includes('<img'));

console.log(fail ? `\n${fail} check(s) FAILED` : '\nall checks pass');
process.exit(fail ? 1 : 0);
