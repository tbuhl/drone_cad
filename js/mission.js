// Mission planning engine.
// A mission (design.plan) is turned into an ordered list of tasks: inspection
// passes, spray/survey lines, turns, repair work, a parcel drop. The tasks are
// scheduled into battery sorties. Each sortie is take-off and climb, transit
// with the actual wind triangle, as many tasks as the usable energy allows
// (keeping the reserve and the energy to get home), then return and descent.
// Long tasks are split across sorties. Power at every step comes from the
// design's own propulsion model at the current mass and airspeed (hover
// solution + forward-flight model), so a mission and a drone design are
// evaluated together.
import { G0, solveThrottleForThrust, forwardFlightModel } from './physics.js';
import { haversine, bearing, localFrame, polygonArea, centroid, lawnmower, dist2, polylineLength } from './geo.js';

/* ------------------------------------------------------------ types */
// Time categories in fixed order (UI colour slots follow this order).
export const TIME_CATS = ['work', 'transit', 'reposition', 'climb', 'setup', 'swap', 'turbine', 'data'];
// Param: [key, label, unit, default, step, hint]
const COMMON = [
  ['transitAlt', 'Transit height (max)', 'm', 40, 5, 'Transit to and from the work area is flown at this height or the work height if lower'],
  ['reservePct', 'Battery reserve', '%', 20, 5, 'Energy kept at landing'],
  ['climbRate', 'Climb rate', 'm/s', 3, 0.5],
  ['descentRate', 'Descent rate', 'm/s', 2, 0.5, '≤ 2–3 m/s avoids vortex-ring state'],
];
export const MISSION_TYPES = {
  'turbine-inspect': {
    label: 'Wind turbine blade inspection', work: 'Blade inspection', needs: ['site'], equip: ['camera'],
    params: [
      ['inspSpeed', 'Inspection speed along blade', 'm/s', 1.0, 0.1, 'Ground speed during image capture'],
      ['sides', 'Sides per blade', '', 4, 1, 'LE, TE, pressure and suction side'],
      ['standoff', 'Stand-off distance', 'm', 8, 1],
      ['towerPasses', 'Tower passes', '', 2, 1],
      ['setupMin', 'Arrival, briefing & pre-flight', 'min', 15, 5],
      ['stopMin', 'Turbine stop, yaw & blade lock', 'min', 10, 1],
      ['swapMin', 'Battery swap', 'min', 3, 1],
      ['dataMin', 'Data check before restart', 'min', 5, 1],
      ['restartMin', 'Turbine restart', 'min', 5, 1],
      ['packMin', 'Pack-up', 'min', 10, 5],
      ['moveMin', 'Move to next turbine', 'min', 20, 5],
      ...COMMON,
    ],
  },
  'turbine-repair': {
    label: 'Wind turbine blade repair', work: 'Repair work', needs: ['site'], equip: ['tool'],
    params: [
      ['spots', 'Repair spots', '', 2, 1],
      ['workMin', 'Contact work per spot', 'min', 12, 1, 'Sanding, filling, coating'],
      ['positionS', 'Positioning per spot', 's', 120, 10],
      ['spanPct', 'Spot position (from root)', '% span', 85, 5, 'Leading-edge erosion is worst near the tip'],
      ['setupMin', 'Arrival, briefing & pre-flight', 'min', 25, 5],
      ['stopMin', 'Turbine stop, yaw & blade lock', 'min', 10, 1],
      ['swapMin', 'Battery swap & material reload', 'min', 5, 1],
      ['cureMin', 'Cure / quality check', 'min', 20, 5],
      ['restartMin', 'Turbine restart', 'min', 5, 1],
      ['packMin', 'Pack-up', 'min', 15, 5],
      ...COMMON,
    ],
  },
  spray: {
    label: 'Crop spraying', work: 'Spraying', needs: ['area'], equip: ['spray'],
    params: [
      ['rateLHa', 'Application rate', 'L/ha', 20, 1],
      ['swathM', 'Swath width', 'm', 8, 0.5],
      ['speed', 'Spray speed', 'm/s', 6, 0.5],
      ['altM', 'Spray height', 'm', 3, 0.5],
      ['turnS', 'Turn time', 's', 6, 1],
      ['density', 'Liquid density', 'kg/L', 1.0, 0.05],
      ['setupMin', 'Setup, mixing & calibration', 'min', 20, 5],
      ['swapMin', 'Refill & battery swap', 'min', 3, 1],
      ['chargeMin', 'Battery charge time', 'min', 25, 5],
      ['packMin', 'Pack-up & rinse', 'min', 15, 5],
      ...COMMON,
    ],
  },
  survey: {
    label: 'Area survey / mapping', work: 'Survey lines', needs: ['area'], equip: ['camera', 'lidar'],
    params: [
      ['gsdCm', 'Ground sample distance (camera)', 'cm/px', 1.5, 0.1],
      ['altM', 'Flight height (LiDAR / fixed)', 'm', 60, 5, 'Used when the sensor is a LiDAR'],
      ['sidelapPct', 'Side overlap', '%', 70, 5],
      ['speed', 'Survey speed', 'm/s', 10, 1],
      ['turnS', 'Turn time', 's', 8, 1],
      ['setupMin', 'Setup & ground control points', 'min', 30, 5],
      ['swapMin', 'Battery swap', 'min', 3, 1],
      ['packMin', 'Pack-up', 'min', 10, 5],
      ...COMMON,
    ],
  },
  route: {
    label: 'Corridor inspection (route)', work: 'Corridor inspection', needs: ['route'], equip: ['camera', 'lidar'],
    params: [
      ['speed', 'Inspection speed', 'm/s', 6, 0.5],
      ['altM', 'Flight height', 'm', 40, 5],
      ['setupMin', 'Setup & pre-flight', 'min', 15, 5],
      ['swapMin', 'Battery swap', 'min', 3, 1],
      ['packMin', 'Pack-up', 'min', 10, 5],
      ...COMMON,
    ],
  },
  delivery: {
    label: 'Delivery (A → B)', work: 'Drop', needs: ['route'], equip: ['hook', 'box'],
    params: [
      ['altM', 'Cruise height', 'm', 80, 10],
      ['dropS', 'Drop (winch / landing)', 's', 90, 10],
      ['setupMin', 'Setup & loading', 'min', 10, 5],
      ['packMin', 'Pack-up', 'min', 5, 5],
      ...COMMON,
    ],
  },
};

export function defaultParams(type) {
  return Object.fromEntries(MISSION_TYPES[type].params.map((p) => [p[0], p[3]]));
}

/* ----------------------------------------------------------- weather */
// Wind at height h: power law fitted to 10 m and 100 m values when both are
// known (from the forecast), else open-terrain exponent 0.14.
export function windModel(wx = {}) {
  const w10 = Math.max(0, wx.wind10 ?? 0);
  let alpha = 0.14;
  if (wx.wind100 > 0 && w10 > 0.5) alpha = Math.min(0.4, Math.max(0.05, Math.log(wx.wind100 / w10) / Math.log(10)));
  return {
    alpha,
    speed: (h) => w10 * Math.pow(Math.max(h, 2) / 10, alpha),
    dir: (h) => (h > 50 && wx.dir100 != null ? wx.dir100 : wx.dir10 ?? 270),
  };
}

/* -------------------------------------------------------- propulsion */
// Battery power of the design at a given mass, airspeed and climb rate.
function propulsion(r) {
  const cache = new Map();
  const at = (massKg) => {
    const key = Math.round(massKg * 4) / 4;
    if (cache.has(key)) return cache.get(key);
    const W = key * G0;
    const st = solveThrottleForThrust(r.sys, W, r.elec.VocMid);
    let out = null;
    if (st) {
      const hoverShaftW = st.shaftW * r.geom.nRot;
      const ff = forwardFlightModel({ W, rho: r.perf.rho, A: r.geom.discArea, hoverShaftW, tipSpeed: Math.max(1, (Math.PI * r.geom.D * st.rpm) / 60), f: r.ff.f, Tmax: 0.9 * r.perf.maxMid.totalThrustN });
      const aux = r.equip.auxW, propW = st.batteryW - aux;
      out = {
        power(Vair = 0, climb = 0) {
          const p = ff.at(Vair);
          let ratio = p.ratio;
          if (climb > 0) ratio += (ff.kappa * W * (climb / 2 + Math.sqrt((climb / 2) ** 2 + ff.vh ** 2) - ff.vh)) / hoverShaftW;
          if (climb < 0) ratio *= 0.85;
          return propW * ratio + aux;
        },
        feasible: (Vair) => ff.at(Vair).feasible,
      };
    }
    cache.set(key, out);
    return out;
  };
  return at;
}

/* ------------------------------------------------------------ planner */
export function planMission(design, r) {
  const plan = design.plan;
  const issues = [];
  const add = (level, msg) => issues.push({ level, msg });
  if (!plan) return { ok: false, issues: [{ level: 'info', msg: 'No mission – choose a mission template' }] };
  const T = MISSION_TYPES[plan.type];
  const P = { ...defaultParams(plan.type), ...(plan.params || {}) };
  if (!r?.ok || !r.perf.hover || !r.ff) return { ok: false, issues: [{ level: 'error', msg: 'The drone design cannot hover – fix the design first' }] };
  for (const need of T.needs) {
    if (need === 'site' && !plan.site) return { ok: false, issues: [{ level: 'info', msg: 'Place the turbine on the map (or find turbines nearby)' }] };
    if (need === 'area' && !(plan.area?.length >= 3)) return { ok: false, issues: [{ level: 'info', msg: 'Draw the field / area on the map (or pick a field from OpenStreetMap)' }] };
    if (need === 'route' && !(plan.route?.length >= 2)) return { ok: false, issues: [{ level: 'info', msg: plan.type === 'delivery' ? 'Set the drop point on the map' : 'Draw the route on the map' }] };
  }

  // Geometry in a local frame around the work area.
  const ref = plan.site ? [plan.site.lat, plan.site.lon] : plan.area?.length ? centroid(plan.area) : plan.route[0];
  const F = localFrame(ref);
  const launchLL = plan.launch ? [plan.launch.lat, plan.launch.lon] : plan.type === 'delivery' || plan.type === 'route' ? plan.route[0] : ref;
  if (!plan.launch && plan.type !== 'delivery') add('warn', 'No launch point – assuming take-off at the work site. Use “Find road access” or place the launch point.');
  const L0 = F.fwd(launchLL);
  const wind = windModel(plan.weather);
  const mass0 = r.perf.auw;
  const payload = design.mission.payloadKg;
  const cruise = design.mission.cruiseMs > 0 ? design.mission.cruiseMs : 10;
  const equip = r.equip.items;
  const hasKind = (...k) => equip.some((e) => k.includes(e.kind));
  if (T.equip.length && !hasKind(...T.equip)) add('warn', `The design carries no ${T.equip.join('/')} equipment for this mission – load the recommended drone template or add equipment`);

  /* ---------- tasks */
  const tasks = [];
  let workAlt = 50, extra = {}, liquidCap = 0, density = 1;
  if (plan.type === 'turbine-inspect' || plan.type === 'turbine-repair') {
    const s = plan.site, hub = s.hubH || 100, D = s.rotorD || 120;
    const blade = Math.max(10, D / 2 - Math.max(1.5, 0.03 * D));
    const site = [0, 0];
    workAlt = hub;
    extra = { hubH: hub, rotorD: D, bladeL: blade, tipH: hub + D / 2 };
    if (plan.type === 'turbine-inspect') {
      tasks.push({ name: 'Approach & position at hub', cat: 'reposition', durS: 60, from: site, to: site, alt: hub });
      const repS = (Math.PI * P.standoff / 2) / 2 + 12;           // quarter orbit at 2 m/s + settle
      for (let b = 1; b <= 3; b++) {
        for (let k = 1; k <= P.sides; k++) {
          tasks.push({ name: `Blade ${b} – side ${k}`, cat: 'work', len: blade, speed: P.inspSpeed, from: site, to: site, alt: hub });
          if (k < P.sides) tasks.push({ name: `Blade ${b} – reposition`, cat: 'reposition', durS: repS, from: site, to: site, alt: hub });
        }
        if (b < 3) tasks.push({ name: `Move to blade ${b + 1}`, cat: 'reposition', durS: 45, from: site, to: site, alt: hub });
      }
      for (let k = 1; k <= P.towerPasses; k++) tasks.push({ name: `Tower pass ${k}`, cat: 'work', len: hub, speed: 1.5, from: site, to: site, alt: hub / 2 });
      extra.images = Math.round((3 * P.sides * blade + P.towerPasses * hub) / 1.2);
    } else {
      const spotAlt = hub - (P.spanPct / 100) * blade;            // blade pointing down (6 o'clock)
      for (let k = 1; k <= P.spots; k++) {
        tasks.push({ name: `Spot ${k} – position & engage`, cat: 'reposition', durS: P.positionS, from: site, to: site, alt: spotAlt });
        tasks.push({ name: `Spot ${k} – repair`, cat: 'work', durS: P.workMin * 60, from: site, to: site, alt: spotAlt, divisible: true, contact: true });
      }
      extra.spotAlt = spotAlt;
      workAlt = spotAlt;
    }
    if (extra.tipH > 120) add('info', `Tip height ${extra.tipH.toFixed(0)} m: work above 120 m AGL is outside the EU Open category (Specific category, or the 15 m-above-obstacle provision on the owner's request)`);
    const wHub = wind.speed(hub);
    if (wHub > 12) add('warn', `Wind at hub height ${wHub.toFixed(1)} m/s – typical limit for blade work is 10–12 m/s`);
  } else if (plan.type === 'spray' || plan.type === 'survey') {
    const poly = plan.area.map((p) => F.fwd(p));
    const areaM2 = polygonArea(poly);
    let spacing;
    if (plan.type === 'spray') {
      workAlt = P.altM; spacing = P.swathM; density = P.density;
      const sprayEq = equip.find((e) => e.kind === 'spray');
      liquidCap = Math.min(sprayEq?.tankL ?? Infinity, payload / density);
      if (!(liquidCap > 0)) { add('error', 'No liquid capacity: set the mission payload (tank fill) and add a spray system'); liquidCap = 0; }
      extra.liters = (areaM2 / 1e4) * P.rateLHa;
      extra.tankL = liquidCap;
      const w10 = plan.weather?.wind10 ?? 0;
      if (w10 > 5) add('warn', `Wind ${w10.toFixed(1)} m/s at 10 m – spray drift risk; most product labels limit drone spraying to 3–5 m/s`);
    } else {
      const lidar = equip.find((e) => e.kind === 'lidar' && e.fovDeg);
      const cam = equip.find((e) => e.kind === 'camera' && e.sensorWmm);
      if (cam && !lidar) {
        workAlt = (P.gsdCm / 100) * cam.focalMm * cam.px / cam.sensorWmm;
        const footprint = workAlt * cam.sensorWmm / cam.focalMm;
        spacing = footprint * (1 - P.sidelapPct / 100);
        extra.gsdCm = P.gsdCm; extra.sensor = cam.model;
      } else {
        workAlt = P.altM;
        const fov = lidar?.fovDeg ?? 70;
        spacing = 2 * workAlt * Math.tan((fov / 2) * Math.PI / 180) * (1 - Math.min(P.sidelapPct, 50) / 100);
        extra.sensor = lidar?.model || 'generic sensor (70° FOV)';
        if (!lidar && !cam) add('warn', 'No mapping camera or LiDAR with sensor data in the design – using a generic 70° swath');
      }
      if (workAlt > 120) add('warn', `Flight height ${workAlt.toFixed(0)} m exceeds 120 m AGL (EU Open category limit)`);
    }
    const lm = lawnmower(poly, spacing);
    extra.areaHa = areaM2 / 1e4; extra.lineKm = lm.lineLen / 1000; extra.passes = lm.passes.length; extra.spacing = spacing; extra.heading = lm.headingDeg;
    extra.passesLL = lm.passes.map((p) => [F.inv(p.a), F.inv(p.b)]);
    const lPerM = plan.type === 'spray' ? (P.rateLHa / 1e4) * spacing : 0;   // litres per metre of line
    lm.passes.forEach((p, i) => {
      if (i > 0) tasks.push({ name: 'Turn', cat: 'reposition', durS: P.turnS + dist2(lm.passes[i - 1].b, p.a) / 3, from: lm.passes[i - 1].b, to: p.a, alt: workAlt });
      const len = dist2(p.a, p.b);
      tasks.push({ name: `Line ${i + 1}`, cat: 'work', len, speed: P.speed, from: p.a, to: p.b, alt: workAlt, divisible: true, liquidL: lPerM * len });
    });
  } else if (plan.type === 'route') {
    workAlt = P.altM;
    const pts = plan.route.map((p) => F.fwd(p));
    for (let i = 1; i < pts.length; i++) tasks.push({ name: `Leg ${i}`, cat: 'work', len: dist2(pts[i - 1], pts[i]), speed: P.speed, from: pts[i - 1], to: pts[i], alt: workAlt, divisible: true });
    extra.routeKm = polylineLength(plan.route) / 1000;
  } else if (plan.type === 'delivery') {
    workAlt = P.altM;
    const B = F.fwd(plan.route[plan.route.length - 1]);
    tasks.push({ name: 'Drop at destination', cat: 'work', durS: P.dropS, from: B, to: B, alt: 20, dropKg: payload });
    extra.distKm = haversine(launchLL, plan.route[plan.route.length - 1]) / 1000;
    if (!(payload > 0)) add('warn', 'Mission payload is 0 kg – nothing to deliver');
  }

  // Tethered power: the drone stays within the tether length of the ground station
  // (placed at the launch point); slant distance to every task point is checked.
  // Footprint of the plan (also used by the SORA helper: VLOS range, flight height).
  let far = 0, farGround = 0, maxAlt = 0;
  for (const t of tasks) {
    maxAlt = Math.max(maxAlt, t.alt || 0);
    for (const q of [t.from, t.to]) if (q) { const g = dist2(L0, q); farGround = Math.max(farGround, g); far = Math.max(far, Math.hypot(g, t.alt || 0)); }
  }
  if (r.power?.type === 'tether') {
    const Lt = r.power.tetherM || 0;
    if (far > Lt * 0.95) add('error', `Tethered drone: the mission needs ${Math.round(far)} m slant distance from the ground station, the tether is ${Math.round(Lt)} m – move the station to the work site or use a longer tether`);
    else add('info', `Tethered: all task points within ${Math.round(far)} m of the ground station (tether ${Math.round(Lt)} m)`);
  }

  /* ---------- energy model */
  const P_ = P;
  const perfAt = propulsion(r);
  const usableWh = (r.perf.endurance.minutes / 60) * r.perf.hoverPowerW;
  const budgetJ = usableWh * 3600 * (1 - P.reservePct / 100);
  const vMax = r.ff.vMax, vBR = r.ff.bestRange?.V ?? cruise;
  const tAlt = () => (plan.type === 'delivery' || plan.type === 'route' ? workAlt : Math.min(workAlt, P.transitAlt));
  const leg = (a, b, mass, alt) => {
    const d = dist2(a, b);
    if (d < 1) return { durS: 0, E: 0, P: 0, d: 0 };
    const pf = perfAt(mass); if (!pf) return null;
    const track = (Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI;
    const w = wind.speed(alt), rel = ((wind.dir(alt) - track) * Math.PI) / 180;
    const head = w * Math.cos(rel), cross = w * Math.sin(rel);
    // Transit airspeed: the design's cruise or best-range speed, whichever is higher,
    // raised against a headwind to keep ≥ 4 m/s ground speed, capped at 85 % of vMax.
    const Va = Math.min(0.85 * vMax, Math.max(cruise, vBR, Math.abs(cross) + 1, head + 4));
    const Vg = Math.sqrt(Math.max(0, Va * Va - cross * cross)) - head;
    if (Vg < 1) return null;
    const P = pf.power(Va);
    return { durS: d / Vg, P, E: P * (d / Vg), d, Vg };
  };
  const station = (mass, vGround, alt, climb = 0) => {
    const pf = perfAt(mass); if (!pf) return null;
    return pf.power(Math.hypot(vGround, wind.speed(alt)), climb);
  };
  const taskCost = (t, mass) => {
    const durS = t.durS ?? t.len / t.speed;
    const m = mass - (t.liquidL ? 0.5 * t.liquidL * density : 0);
    const P = station(m, t.durS ? 0 : t.speed, t.alt) * (t.contact ? 1.1 : 1);   // contact work: +10 % control effort
    return { durS, P, E: P * durS };
  };
  const climbCost = (mass) => { const P = station(mass, 0, workAlt / 2, P_.climbRate); return { durS: workAlt / P_.climbRate, P, E: P * workAlt / P_.climbRate }; };
  const descCost = (mass) => { const P = station(mass, 0, workAlt / 2, -P_.descentRate); return { durS: workAlt / P_.descentRate, P, E: P * workAlt / P_.descentRate }; };
  const homeCost = (pos, mass) => { const l = leg(pos, L0, mass, tAlt()); if (!l) return null; const dsc = descCost(mass); return { E: l.E + dsc.E, l, dsc }; };

  // Wind vs. the drone's capability (station-keeping = flying at the wind speed).
  const wWork = wind.speed(workAlt);
  if (wWork > 0.85 * vMax) add('error', `Wind ${wWork.toFixed(1)} m/s at ${workAlt.toFixed(0)} m exceeds the drone's capability (max airspeed ≈ ${vMax.toFixed(0)} m/s)`);
  else if (wWork > 0.6 * vMax) add('warn', `Wind ${wWork.toFixed(1)} m/s at ${workAlt.toFixed(0)} m is ${(100 * wWork / vMax).toFixed(0)} % of max airspeed – little margin for gusts`);
  if ((plan.weather?.tempC ?? 15) < 5) add('warn', `Air temperature ${plan.weather.tempC} °C – cold batteries lose capacity (not modelled); pre-heat packs`);

  /* ---------- scheduler */
  const sorties = [];
  const queue = tasks.map((t) => ({ ...t }));
  let stuck = false;
  while (queue.length && sorties.length < 400) {
    let mass = mass0, liquid = liquidCap, pos = L0, E = 0;
    const segs = [];
    const push = (cat, name, c) => { segs.push({ cat, name, durS: c.durS, P: c.P, E: c.E }); E += c.E; };
    push('climb', `Take-off & climb to ${workAlt.toFixed(0)} m`, climbCost(mass));
    let progressed = false;
    while (queue.length) {
      const t = queue[0];
      const tr = leg(pos, t.from, mass, tAlt());
      if (!tr) { add('error', `Cannot make headway against the wind to ${t.name}`); stuck = true; break; }
      const c = taskCost(t, mass);
      if (!Number.isFinite(c.E)) { add('error', 'Design cannot carry this load'); stuck = true; break; }
      const massAfter = mass - (t.liquidL ? Math.min(t.liquidL, liquid) * density : 0) - (t.dropKg || 0);
      const home = homeCost(t.to, massAfter);
      if (!home) { add('error', 'Cannot make headway home against the wind'); stuck = true; break; }
      const liqOk = !t.liquidL || liquid >= t.liquidL - 1e-6;
      if (liqOk && E + tr.E + c.E + home.E <= budgetJ) {
        if (tr.durS) push('transit', `Transit to ${t.name.toLowerCase()}`, tr);
        push(t.cat, t.name, c);
        mass = massAfter; if (t.liquidL) liquid -= t.liquidL; pos = t.to; queue.shift(); progressed = true;
        continue;
      }
      if (t.divisible) {
        const homeFrom = homeCost(t.from, mass);
        const avail = budgetJ - E - tr.E - Math.max(home.E, homeFrom?.E ?? home.E);
        let f = Math.min(1, avail / c.E);
        if (t.liquidL) f = Math.min(f, liquid / t.liquidL);
        if (f > 0.03) {
          const mid = [t.from[0] + f * (t.to[0] - t.from[0]), t.from[1] + f * (t.to[1] - t.from[1])];
          const part = { ...t, to: mid, durS: t.durS != null ? t.durS * f : undefined, len: t.len != null ? t.len * f : undefined, liquidL: t.liquidL ? t.liquidL * f : undefined };
          const pc = taskCost(part, mass);
          if (tr.durS) push('transit', `Transit to ${t.name.toLowerCase()}`, tr);
          push(t.cat, `${t.name} (part)`, pc);
          mass -= part.liquidL ? part.liquidL * density : 0; if (part.liquidL) liquid -= part.liquidL;
          pos = mid; progressed = true;
          queue[0] = { ...t, from: mid, durS: t.durS != null ? t.durS * (1 - f) : undefined, len: t.len != null ? t.len * (1 - f) : undefined, liquidL: t.liquidL ? t.liquidL * (1 - f) : undefined, name: t.name };
        }
      }
      break;
    }
    if (stuck) break;
    if (!progressed) { add('error', `“${queue[0].name}” does not fit in one battery charge (incl. transit and ${P.reservePct} % reserve)`); stuck = true; break; }
    const home = homeCost(pos, mass);
    if (home.l.durS) push('transit', 'Return to launch', home.l);
    push('climb', 'Descent & landing', home.dsc);
    const durS = segs.reduce((s, x) => s + x.durS, 0);
    sorties.push({ segs, durS, E, usedPct: (100 * E) / (usableWh * 3600), liquidL: liquidCap - liquid });
  }

  /* ---------- ground time & totals */
  const n = sorties.length;
  const flightS = sorties.reduce((s, x) => s + x.durS, 0);
  const ground = [];
  const g = (cat, name, min) => { if (min > 0) ground.push({ cat, name, durS: min * 60 }); };
  g('setup', 'Arrival, setup & pre-flight', P.setupMin);
  if (P.stopMin) g('turbine', 'Turbine stop & lock', P.stopMin);
  g('swap', plan.type === 'spray' ? 'Refill & battery swaps' : 'Battery swaps', Math.max(0, n - 1) * (P.swapMin || 0));
  if (P.dataMin) g('data', 'Data check', P.dataMin);
  if (P.cureMin) g('data', 'Cure & quality check', P.cureMin);
  if (P.restartMin) g('turbine', 'Turbine restart', P.restartMin);
  g('setup', 'Pack-up', P.packMin);
  const groundS = ground.reduce((s, x) => s + x.durS, 0);
  const totalS = flightS + groundS;

  // Time allocation by category.
  const CAT = { setup: 'Setup & pack-up', turbine: 'Turbine stop / restart', climb: 'Climb & descent', transit: 'Transit', work: T.work, reposition: plan.type === 'spray' || plan.type === 'survey' ? 'Turns' : 'Positioning', swap: plan.type === 'spray' ? 'Refill & swaps' : 'Battery swaps', data: 'Data / quality check' };
  const alloc = {};
  for (const s of sorties) for (const x of s.segs) alloc[x.cat] = (alloc[x.cat] || 0) + x.durS;
  for (const x of ground) alloc[x.cat] = (alloc[x.cat] || 0) + x.durS;
  const allocation = Object.entries(alloc).map(([k, v]) => ({ key: k, label: CAT[k] || k, min: v / 60 })).sort((a, b) => b.min - a.min);

  // Chronological timeline of the operation (adjacent items of one category merged).
  const timeline = [];
  const tl = (cat, durS, sortie) => {
    if (!(durS > 0)) return;
    const last = timeline[timeline.length - 1];
    if (last && last.cat === cat && !sortie) last.durS += durS; else timeline.push({ cat, label: CAT[cat] || cat, durS, sortie });
  };
  tl('setup', P.setupMin * 60);
  if (P.stopMin) tl('turbine', P.stopMin * 60);
  sorties.forEach((s, i) => {
    if (i) tl('swap', (P.swapMin || 0) * 60);
    s.segs.forEach((x, k) => tl(x.cat, x.durS, k === 0 ? i + 1 : undefined));
  });
  if (P.dataMin) tl('data', P.dataMin * 60);
  if (P.cureMin) tl('data', P.cureMin * 60);
  if (P.restartMin) tl('turbine', P.restartMin * 60);
  tl('setup', P.packMin * 60);

  const metrics = { ...extra, workAlt, windWork: wWork, launchDistM: haversine(launchLL, plan.site ? ref : plan.area?.length ? centroid(plan.area) : plan.type === 'route' ? plan.route[0] : plan.route[plan.route.length - 1]) };
  const workS = plan.type === 'delivery' ? flightS : alloc.work || 0;   // for a delivery the flight itself is the service
  if (plan.type === 'turbine-inspect') {
    metrics.downtimeMin = (P.stopMin + flightS / 60 + Math.max(0, n - 1) * P.swapMin + P.dataMin + P.restartMin);
    metrics.perTurbineMin = (totalS / 60) - P.packMin + P.moveMin - P.setupMin + 10;  // in a campaign: short setup per turbine
    metrics.turbinesPerDay = Math.floor((8 * 60 - P.setupMin - P.packMin) / metrics.perTurbineMin);
  }
  if (plan.type === 'turbine-repair') metrics.downtimeMin = P.stopMin + flightS / 60 + Math.max(0, n - 1) * P.swapMin + P.cureMin + P.restartMin;
  if (plan.type === 'spray') {
    metrics.haPerHour = extra.areaHa / (totalS / 3600);
    const cycle = flightS / Math.max(1, n) / 60 + P.swapMin;
    metrics.batterySets = Math.min(n, Math.ceil(P.chargeMin / cycle) + 1);
  }
  if (plan.type === 'survey') metrics.haPerHour = extra.areaHa / (totalS / 3600);
  if (plan.type === 'route') metrics.kmPerHour = extra.routeKm / (totalS / 3600);
  if (plan.type === 'delivery') metrics.roundTripMin = flightS / 60;

  const ok = !stuck && !issues.some((i) => i.level === 'error');
  return {
    ok, type: plan.type, label: T.label, params: P, sorties, ground, flightS, groundS, totalS, workS, allocation, timeline, metrics, issues,
    usableWh, reservePct: P.reservePct, launchLL, windAlpha: wind.alpha, footprint: { maxDistM: farGround, maxSlantM: far, maxAltM: maxAlt },
  };
}

// Distance and bearing between two lat/lon points (for UI).
export function legInfo(a, b) { return { m: haversine(a, b), brg: bearing(a, b) }; }
