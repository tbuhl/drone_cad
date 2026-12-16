// Build suggestion engine.
// Given the mission (payload, endurance, T/W) and an airframe configuration
// (optionally a fixed rotor diameter), enumerate compatible propulsion/battery
// combinations, size the remaining parts by rule, evaluate each with the full
// physics model and rank the feasible builds.
import { byCat, byId, CONFIGS, MATERIALS } from './data/library.js';
import { evaluate, cloneDesign, motorModel } from './design.js';
import { autoBalance } from './engineering.js';

// Rule-based sizing of the secondary parts from AUW / current / voltage.
export function sizeSecondary(d, r, lib) {
  const auw = r.perf.auw;
  const gear = byCat(lib, 'gear').filter((g) => g.maxMtowKg >= auw * 1.1).sort((a, b) => a.maxMtowKg - b.maxMtowKg)[0]
    || byCat(lib, 'gear').sort((a, b) => b.maxMtowKg - a.maxMtowKg)[0];
  const plate = auw < 15 ? 'cf-sheet-2' : auw < 45 ? 'cf-sheet-3' : auw < 120 ? 'cf-sheet-4' : auw < 300 ? 'cf-sheet-5' : auw < 700 ? 'cf-sheet-8' : 'cf-sheet-12';
  const pms = byCat(lib, 'power').filter((p) => p.maxS >= r.elec.cellsS).sort((a, b) => a.maxA - b.maxA);
  const pm = pms.find((p) => p.maxA >= r.elec.totalMaxA * 0.8) || pms[pms.length - 1];
  d.parts.gear = gear.id;
  sizeChute(d, auw, lib);
  d.parts.plate = plate;
  d.parts.power = pm?.id || 'pm-400-28s';
  if (!d.parts.fc) d.parts.fc = auw < 12 ? 'holybro-6c' : 'holybro-6x';
  if (!d.parts.gps) d.parts.gps = auw < 12 ? 'holybro-m10' : 'cube-here4';
  if (!d.parts.link) d.parts.link = 'rfd868x';
}

// A parachute in the equipment list is re-rated to the current AUW.
export function sizeChute(d, auw, lib) {
  const eq = d.equip || [];
  const i = eq.findIndex((id) => byId(lib, id)?.kind === 'chute');
  if (i < 0) return null;
  const cur = byId(lib, eq[i]);
  if (cur.maxMtowKg >= auw * 1.05 && cur.maxMtowKg <= auw * 6) return null;
  const chutes = byCat(lib, 'equip').filter((e) => e.kind === 'chute' && e.maxMtowKg).sort((a, b) => a.maxMtowKg - b.maxMtowKg);
  const pick = chutes.find((c) => c.maxMtowKg >= auw * 1.05) || chutes[chutes.length - 1];
  if (pick.id === cur.id) return null;
  d.equip = eq.map((id, k) => (k === i ? pick.id : id));
  return pick;
}

// Lightest arm tube that passes structure checks (and fits integrated clamps).
export function sizeArm(d, lib, motor) {
  let tubes = byCat(lib, 'arm');
  if (motor.integrated) tubes = tubes.filter((t) => t.shape === 'round' && Math.abs(t.od - motor.tubeOD) < 0.5);
  else tubes = tubes.filter((t) => t.mat === 'rw');
  tubes.sort((a, b) => a.gPerM - b.gPerM);
  // Max rotor thrust and arm length do not depend on the tube, so screen the
  // bending safety factor analytically before running full evaluations.
  const r0 = evaluate(d, lib, { steps: 4, curves: false });
  if (r0.ok) {
    const { Fmax } = r0.struct, L = r0.geom.Lfree;
    const pass = tubes.filter((t) => MATERIALS[t.mat].sigma / ((Fmax * L * t.c) / t.I) >= 2.3);
    const firstPass = tubes.indexOf(pass[0]);
    if (firstPass > 0) tubes = tubes.slice(Math.max(0, firstPass - 1));
  }
  let best = null;
  for (const t of tubes) {
    const trial = cloneDesign(d); trial.parts.arm = t.id;
    const r = evaluate(trial, lib, { steps: 4, curves: false });
    if (!r.ok) continue;
    best = t;
    const s = r.struct;
    const resonant = s.f1P > 0 && (Math.abs(s.fn - s.f1P) / s.f1P < 0.15 || Math.abs(s.fn - s.f2P) / s.f2P < 0.15);
    if (s.sfBend >= 2.5 && s.defl / r.geom.Lfree <= 0.008 && !resonant) return t;
  }
  return best;
}

// ESC/inverter choice. Units with a published peak rating are checked
// peak ≥ motor peak and continuous ≥ hover current; hobby ESCs (one rating)
// keep the 15 % headroom rule.
export function escFits(e, cellsS, peakA, hoverA = 0, strict = true) {
  if (e.cells[0] > cellsS || e.cells[1] < cellsS) return false;
  if (e.peakA) return e.peakA >= peakA * (strict ? 1.05 : 1) && e.contA >= hoverA * (strict ? 1.25 : 1);
  return e.contA >= peakA * (strict ? 1.15 : 1);
}
function pickEsc(lib, cellsS, amps, hoverA = 0) {
  const fit = byCat(lib, 'esc').sort((a, b) => a.usd - b.usd);
  return fit.find((e) => escFits(e, cellsS, amps, hoverA, true)) || fit.find((e) => escFits(e, cellsS, amps, hoverA, false));
}

// Series count of battery modules that lands closest to the motor's design voltage.
export function seriesFor(m, b) {
  const target = m.designCells || (m.refV ? m.refV / 3.7 : (m.cells[0] + m.cells[1]) / 2);
  let best = null;
  for (let s = 1; s <= 16; s++) {
    const cells = b.S * s;
    if (cells < m.cells[0] || cells > m.cells[1]) continue;
    if (!best || Math.abs(cells - target) < Math.abs(b.S * best - target)) best = s;
  }
  return best;
}

export function suggestBuilds(base, lib, { propDiaIn = null, sort = 'balanced', limit = 8 } = {}) {
  const cfg = CONFIGS[base.frame.config];
  const motors = byCat(lib, 'motor');
  const props = byCat(lib, 'prop');
  const batteries = byCat(lib, 'battery');
  const out = [];
  const near = [];   // builds that fail only on T/W or endurance – shown when nothing is feasible
  let tried = 0;

  const payload = base.mission.payloadKg, twReq = base.mission.twReq;
  const altPower = base.power?.type && base.power.type !== 'battery';
  const equipKg = (base.equip || []).reduce((s, id) => s + (byId(lib, id)?.massG || 0) / 1000, 0);
  const tf = base.advanced.installedFactor * (cfg.coax ? base.advanced.coaxFactor : 1);
  for (const m of motors) {
    if (m.pairUnit && !cfg.coax) continue;
    motorModel(m, lib);                                   // fills modelled maxThrustKg
    const totalMaxKg = (m.maxThrustKg || 0) * cfg.rotors * tf;
    if (totalMaxKg < 0.75 * twReq * payload) continue;   // cannot lift even the payload
    if (totalMaxKg > 8 * twReq * (2.5 * (payload + equipKg) + 5)) continue;   // grossly oversized for the mission
    let candProps = m.integrated ? [byId(lib, m.refProp)] : props.filter((p) => !p.integratedWith && p.diaIn >= m.propRange[0] && p.diaIn <= m.propRange[1]);
    if (propDiaIn) candProps = candProps.filter((p) => Math.abs(p.diaIn - propDiaIn) <= 1.01);
    for (const p of candProps) {
      for (const b of batteries) {
        // Series stacking to reach the motor's cell range (e.g. 2× 6S = 12S, 2× 12S = 24S).
        const series = seriesFor(m, b);
        if (!series) continue;
        // Phase 1 – quick scan of the parallel count with a placeholder arm.
        const cands = [];
        let metEndurance = false;
        for (let par = 1; par <= 16 && series * par <= 64; par++) {   // ≤ 64 packs: beyond that, use bigger modules
          const d = cloneDesign(base);
          d.parts.motor = m.id; d.parts.prop = p.id; d.parts.battery = b.id;
          d.frame.propDiaIn = p.diaIn;
          d.pack = { series, parallel: par };
          d.parts.esc = m.integrated ? null : 'tm-vl300a';
          d.parts.arm = m.integrated ? (byCat(lib, 'arm').find((t) => t.shape === 'round' && t.od === m.tubeOD)?.id || 'rd-40x37-rw') : 'sq-40x25-rw';
          tried++;
          const r = evaluate(d, lib, { steps: 6, curves: false });
          if (!r.ok) break;
          // More parallel modules only add weight: stop once T/W is hopeless,
          // or once a smaller pack already met the endurance target.
          if (!r.perf.hover || r.perf.tw < twReq * 0.75) break;
          if (metEndurance && r.perf.endurance.minutes > base.mission.enduranceMin * 1.6) break;
          if (r.perf.endurance.minutes >= base.mission.enduranceMin) metEndurance = true;
          cands.push({ d, r });
        }
        if (!cands.length) continue;
        // Phase 2 – full sizing only for the most promising pack sizes.
        const ok = cands.filter((c) => c.r.perf.tw >= twReq * 0.9);
        let picks;
        if (ok.length) {
          const iE = ok.findIndex((c) => c.r.perf.endurance.minutes >= base.mission.enduranceMin);
          const iMax = ok.reduce((bi, c, i) => (c.r.perf.endurance.minutes > ok[bi].r.perf.endurance.minutes ? i : bi), 0);
          let idx = sort === 'endurance' || iE < 0 ? [iMax, iMax - 1, iMax - 2] : [iE - 1, iE, iE + 1];
          // Hybrid / fuel cell / tether: the pack is a buffer – try the smallest one
          // with ≥ 3 min reserve (and the next size) besides the endurance optimum.
          if (altPower) {
            const iR = ok.findIndex((c) => (c.r.perf.endurance.battery?.minutes || 0) >= 3);
            if (iR >= 0) idx = [iR, iR + 1, iMax];
          }
          picks = [...new Set(idx)].filter((i) => i >= 0 && i < ok.length).map((i) => ok[i]);
        } else picks = [cands[0]];
        for (const { d, r: r0 } of picks) {
          let r = r0;
          // Size ESC from the computed motor peak current.
          if (!m.integrated) {
            const esc = pickEsc(lib, r.elec.cellsS, r.elec.motorMaxA, r.perf.hover.Imotor);
            if (!esc) continue;
            d.parts.esc = esc.id;
          }
          // Two passes: secondary parts depend on AUW, arm sizing on thrust.
          for (let k = 0; k < 2; k++) {
            r = evaluate(d, lib, { steps: 6, curves: false });
            if (!r.ok) break;
            sizeSecondary(d, r, lib);
            const arm = sizeArm(d, lib, m);
            if (arm) d.parts.arm = arm.id;
          }
          r = evaluate(d, lib, { steps: 12, curves: false });
          if (!r.ok || !r.perf.hover) continue;
          // Off-centre equipment (e.g. a tool boom): re-position battery/payload over the hub.
          if (r.mp.rotorLoad.imbalancePct > 3) { d.layout = autoBalance(d, r); r = evaluate(d, lib, { steps: 12, curves: false }); }
          const errors = r.issues.filter((i) => i.level === 'error' && !/Thrust-to-weight/.test(i.msg));
          if (errors.length) continue;
          if (r.perf.tw < base.mission.twReq * 0.98) { near.push({ design: d, r, meets: false }); continue; }
          out.push({ design: d, r, meets: r.perf.endurance.minutes >= base.mission.enduranceMin });
        }
      }
    }
  }

  // Keep the best parallel count per motor/prop/battery (avoid near-duplicates).
  const key = (x) => `${x.design.parts.motor}|${x.design.parts.prop}|${x.design.parts.battery}`;
  const best = new Map();
  for (const x of out) {
    const k = key(x), cur = best.get(k);
    if (!cur || score(x, base, 'balanced', null) > score(cur, base, 'balanced', null)) best.set(k, x);
  }
  const ctx = { minCost: Math.min(...[...best.values()].map((x) => x.r.cost)), minAuw: Math.min(...[...best.values()].map((x) => x.r.perf.auw)) };
  let sorted = [...best.values()].sort((a, b) => score(b, base, sort, ctx) - score(a, base, sort, ctx));
  // With a hybrid / fuel-cell / tether source, builds the source can sustain in
  // hover come first: draining the buffer pack is not a design point.
  if (altPower) sorted = [...sorted.filter((x) => !x.r.perf.endurance.deficitW), ...sorted.filter((x) => x.r.perf.endurance.deficitW)];
  // At most two builds per motor/prop pairing, so the list shows real alternatives.
  const per = new Map();
  const list = sorted.filter((x) => { const k = x.design.parts.motor + '|' + x.design.parts.prop; per.set(k, (per.get(k) || 0) + 1); return per.get(k) <= 2; });
  if (!list.length) {
    // Nothing meets the T/W requirement: return the closest attempts, best T/W first.
    const seen = new Set();
    const closest = near.sort((a, b) => b.r.perf.tw - a.r.perf.tw).filter((x) => !seen.has(key(x)) && seen.add(key(x)));
    return { builds: closest.slice(0, limit), pool: [], tried, feasible: 0, infeasible: true, config: cfg.name };
  }
  // pool: every fully sized feasible build (all pack sizes) for trade-off views.
  return { builds: list.slice(0, limit), pool: out, tried, feasible: out.length, config: cfg.name };
}

// Variations: the suggestion engine run on every airframe configuration with
// the design's mission and equipment fixed (e.g. alternatives to a template).
// Runs configuration by configuration so the UI can show progress.
export async function suggestVariations(base, lib, opts = {}, onProgress = () => {}) {
  const keys = Object.keys(CONFIGS);
  const all = [], pool = [];
  let tried = 0, feasible = 0;
  const perConfig = [];
  for (let i = 0; i < keys.length; i++) {
    onProgress(i, keys.length, CONFIGS[keys[i]].name);
    await new Promise((r) => setTimeout(r, 0));
    const b = cloneDesign(base);
    b.frame.config = keys[i];
    const res = suggestBuilds(b, lib, { ...opts, limit: 6 });
    tried += res.tried; feasible += res.feasible;
    perConfig.push({ config: keys[i], name: CONFIGS[keys[i]].name, feasible: res.feasible, infeasible: !!res.infeasible });
    if (!res.infeasible) { all.push(...res.builds); pool.push(...res.pool); }
  }
  onProgress(keys.length, keys.length, '');
  const builds = rankBuilds(all, base, opts.sort || 'balanced', { perConfig: 3, limit: opts.limit || 16 });
  return { builds, pool, tried, feasible, perConfig, infeasible: !builds.length };
}

// Rank builds from several runs on one scale; at most perConfig per airframe.
export function rankBuilds(list, base, sort = 'balanced', { perConfig = 3, limit = 16 } = {}) {
  if (!list.length) return [];
  const ctx = { minCost: Math.min(...list.map((x) => x.r.cost)), minAuw: Math.min(...list.map((x) => x.r.perf.auw)) };
  const sorted = [...list].sort((a, b) => score(b, base, sort, ctx) - score(a, base, sort, ctx));
  const n = new Map();
  return sorted.filter((x) => { const k = x.design.frame.config; n.set(k, (n.get(k) || 0) + 1); return n.get(k) <= perConfig; }).slice(0, limit);
}

// Pareto front: minimise x, maximise y. Returns the indices of non-dominated points sorted by x.
export function paretoFront(points, x, y) {
  const idx = points.map((_, i) => i).sort((a, b) => x(points[a]) - x(points[b]) || y(points[b]) - y(points[a]));
  const front = [];
  let bestY = -Infinity;
  for (const i of idx) if (y(points[i]) > bestY + 1e-9) { front.push(i); bestY = y(points[i]); }
  return front;
}

// Scores are scale-free (cost and mass relative to the cheapest/lightest
// candidate) so the ranking behaves the same for a 20 kg and a 1 t build.
function score(x, base, sort, ctx) {
  const r = x.r, end = r.perf.endurance.minutes, target = base.mission.enduranceMin;
  const warns = r.issues.filter((i) => i.level === 'warn').length;
  const minCost = ctx?.minCost || r.cost, minAuw = ctx?.minAuw || r.perf.auw;
  if (sort === 'endurance') return end / target * 100 - warns * 2;
  if (sort === 'cost') return (x.meets ? 1e6 : 0) - 100 * r.cost / minCost - warns * 3;
  if (sort === 'mass') return (x.meets ? 1e6 : 0) - 100 * r.perf.auw / minAuw - warns * 3;
  // Balanced: meet the endurance target, then trade cost vs. margin.
  const endScore = Math.min(end / target, 1.25) * 100;
  const costScore = -60 * (r.cost / minCost - 1);
  const hoverPenalty = Math.max(0, r.perf.hover.tau - 0.6) * 80;
  const packPenalty = Math.log2(r.elec.series * r.elec.parallel) * 6;      // handling complexity
  return endScore + costScore - warns * 6 - hoverPenalty - packPenalty;
}

// After a part changes, adapt the parts that depend on it so the build stays
// consistent. Returns a list of human-readable changes.
export function adaptDependents(d, lib, slot) {
  const changes = [];
  const m = byId(lib, d.parts.motor);
  if (!m) return changes;
  const set = (key, id, why) => {
    if (d.parts[key] !== id) { d.parts[key] = id; const it = id && byId(lib, id); changes.push(`${key.toUpperCase()} → ${it ? it.model : 'none'} (${why})`); }
  };
  if (slot === 'motor' || slot === 'prop') {
    if (m.integrated) {
      set('prop', m.refProp, 'included with ' + m.model);
      set('esc', null, 'integrated ESC');
    } else {
      const cur = byId(lib, d.parts.prop);
      if (!cur || cur.integratedWith || cur.diaIn < m.propRange[0] || cur.diaIn > m.propRange[1]) {
        const p = byCat(lib, 'prop').filter((p) => !p.integratedWith && p.diaIn >= m.propRange[0] && p.diaIn <= m.propRange[1])
          .sort((a, b) => Math.abs(a.diaIn - d.frame.propDiaIn) - Math.abs(b.diaIn - d.frame.propDiaIn))[0];
        if (p) set('prop', p.id, `fits ${m.propRange[0]}–${m.propRange[1]}"`);
      }
    }
    const p = byId(lib, d.parts.prop);
    if (p) d.frame.propDiaIn = p.diaIn;
  }
  if (slot === 'motor' || slot === 'battery') {
    let b = byId(lib, d.parts.battery);
    if (b && slot === 'motor' && !seriesFor(m, b)) {
      // Current pack cannot reach this motor's voltage: switch to the compatible
      // battery that keeps the installed energy closest to the current pack.
      const E = b.S * b.capAh * d.pack.series * d.pack.parallel;
      let best = null;
      for (const c of byCat(lib, 'battery')) {
        const s2 = seriesFor(m, c);
        if (!s2) continue;
        const par = Math.max(1, Math.min(16, Math.round(E / (c.S * c.capAh * s2))));
        const err = Math.abs(c.S * c.capAh * s2 * par - E) / E + 0.02 * s2 * par;
        if (!best || err < best.err) best = { c, s2, par, err };
      }
      if (best) {
        set('battery', best.c.id, `${m.cells.join('–')}S motor`);
        d.pack = { series: best.s2, parallel: best.par };
        changes.push(`Pack → ${best.s2} in series × ${best.par} in parallel`);
        b = best.c;
      }
    }
    if (b) {
      const inRange = b.S * d.pack.series >= m.cells[0] && b.S * d.pack.series <= m.cells[1];
      const s = inRange && slot === 'battery' ? d.pack.series : seriesFor(m, b);
      if (s && s !== d.pack.series) {
        // Keep roughly the same number of modules (≈ same energy) when the series count changes.
        const par = Math.max(1, Math.min(16, Math.round((d.pack.series * d.pack.parallel) / s)));
        d.pack.series = s;
        changes.push(`Pack series → ${s}× ${b.S}S = ${s * b.S}S`);
        if (par !== d.pack.parallel) { d.pack.parallel = par; changes.push(`Pack parallel → ${par}`); }
      }
    }
  }
  if (slot === 'motor' || slot === 'arm') {
    if (m.integrated) {
      const a = byId(lib, d.parts.arm);
      if (!a || a.shape !== 'round' || Math.abs(a.od - m.tubeOD) > 0.5) {
        const t = sizeArm(d, lib, m);
        if (t) set('arm', t.id, `${m.model} clamps Ø${m.tubeOD} mm`);
      }
    }
  }
  if (!m.integrated && ['motor', 'prop', 'battery'].includes(slot)) {
    if (!d.parts.esc) d.parts.esc = 'tm-vl300a';
    const r = evaluate(d, lib, { steps: 4, curves: false });
    if (r.ok) {
      const cur = byId(lib, d.parts.esc);
      const hoverA = r.perf.hover?.Imotor || 0;
      const okCur = cur && escFits(cur, r.elec.cellsS, r.elec.motorMaxA, hoverA, true);
      if (!okCur) { const e = pickEsc(lib, r.elec.cellsS, r.elec.motorMaxA, hoverA); if (e) set('esc', e.id, `${r.elec.cellsS}S, ${r.elec.motorMaxA.toFixed(0)} A peak`); }
    }
  }
  // Weight-dependent parts: keep landing gear and power module adequate.
  if (['motor', 'prop', 'battery'].includes(slot)) {
    const r = evaluate(d, lib, { steps: 4, curves: false });
    if (r.ok) {
      const ch = sizeChute(d, r.perf.auw, lib);
      if (ch) changes.push(`PARACHUTE → ${ch.model} (AUW ${r.perf.auw.toFixed(0)} kg)`);
      const g = byId(lib, d.parts.gear);
      if (g && g.maxMtowKg < r.perf.auw) {
        const ng = byCat(lib, 'gear').filter((x) => x.maxMtowKg >= r.perf.auw * 1.1).sort((a, b) => a.maxMtowKg - b.maxMtowKg)[0];
        if (ng) set('gear', ng.id, `AUW ${r.perf.auw.toFixed(0)} kg`);
      }
      const pm = byId(lib, d.parts.power);
      if (pm && (pm.maxS < r.elec.cellsS || pm.maxA < 0.8 * r.elec.totalMaxA)) {
        const np = byCat(lib, 'power').filter((p) => p.maxS >= r.elec.cellsS && p.maxA >= 0.8 * r.elec.totalMaxA).sort((a, b) => a.maxA - b.maxA)[0];
        if (np) set('power', np.id, `${r.elec.cellsS}S, ${r.elec.totalMaxA.toFixed(0)} A peak`);
      }
    }
  }
  return changes;
}

// What-if ranking for a single slot: swap each candidate in (adapting the
// dependent parts) and compare against the current build.
export function rankSlot(d, lib, slot, current) {
  const base = current?.ok ? current : null;
  return byCat(lib, slot).map((item) => {
    const trial = cloneDesign(d);
    let changes = [];
    if (slot === 'equip') trial.equip = [...new Set([...(trial.equip || []), item.id])];
    else { trial.parts[slot] = item.id; changes = adaptDependents(trial, lib, slot); }
    const r = evaluate(trial, lib, { steps: 8, curves: false });
    const errors = r.issues.filter((i) => i.level === 'error');
    const warns = r.issues.filter((i) => i.level === 'warn');
    const status = !r.ok || errors.length ? 'error' : warns.length ? 'warn' : 'ok';
    return {
      item, r, status, errors, warns, trial, changes,
      delta: r.ok && base ? {
        auw: r.perf.auw - base.perf.auw,
        endurance: r.perf.endurance.minutes - base.perf.endurance.minutes,
        tw: r.perf.tw - base.perf.tw,
        cost: r.cost - base.cost,
      } : null,
    };
  }).sort((a, b) => {
    const rank = { ok: 0, warn: 1, error: 2 };
    if (rank[a.status] !== rank[b.status]) return rank[a.status] - rank[b.status];
    const ea = a.r.ok ? a.r.perf.endurance.minutes : -1, eb = b.r.ok ? b.r.perf.endurance.minutes : -1;
    return eb - ea;
  });
}
