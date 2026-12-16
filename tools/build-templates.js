// Generates js/data/templates.js: each industry template's propulsion, pack and
// structure are chosen by the suggestion engine for the template's mission and
// equipment, then frozen so templates stay stable when the library grows.
// Run: node tools/build-templates.js            (review output, then --write)
import fs from 'fs';
import { LIBRARY } from '../js/data/library.js';
import { DEFAULT_DESIGN, cloneDesign, evaluate } from '../js/design.js';
import { suggestBuilds } from '../js/recommend.js';

const SPECS = [
  // Heavy lift & logistics
  { id: 'heavy-500', industry: 'heavy', name: 'Heavy-lift cargo 500 kg', blurb: 'Coaxial X16 with EMRAX drives and 80" Mejzlik props for 500 kg sling loads; cargo hook and ballistic parachute.',
    config: 'x16', dia: 80, mission: { payloadKg: 500, enduranceMin: 8, twReq: 1.6, cruiseMs: 12 }, equip: ['eq-hook-1000', 'eq-chute-700', 'eq-lte', 'eq-remoteid'], link: 'herelink' },
  { id: 'heavy-120', industry: 'heavy', name: 'Utility lifter 120 kg', blurb: 'Coaxial X8 on Hobbywing H15MD Plus pair units for construction, forestry and power-line stringing loads up to 120 kg.',
    config: 'x8', dia: null, motor: 'hw-h15md-plus', mission: { payloadKg: 120, enduranceMin: 12, twReq: 1.8, cruiseMs: 12 }, equip: ['eq-hook-200', 'eq-chute-700', 'eq-remoteid'], link: 'herelink' },
  { id: 'heavy-50', industry: 'heavy', name: 'Utility lifter 50 kg', blurb: 'Coaxial X8 with motor-out redundancy for 50 kg loads on a hook: site logistics, mountain huts, offshore.',
    config: 'x8', dia: null, mission: { payloadKg: 50, enduranceMin: 15, twReq: 2.0, cruiseMs: 12 }, equip: ['eq-hook-200', 'eq-chute-150', 'eq-remoteid'], link: 'herelink' },
  { id: 'delivery-20', industry: 'heavy', name: 'Long-range delivery 20 kg', blurb: 'Hexa with winch drop and faired cargo pod, optimised for range at cruise speed (BVLOS with LTE).',
    config: 'hexa-x', dia: null, mission: { payloadKg: 20, enduranceMin: 25, twReq: 1.8, cruiseMs: 15 }, equip: ['eq-winch-30', 'eq-cargo-box', 'eq-chute-150', 'eq-lte', 'eq-remoteid'] },
  { id: 'hybrid-cargo', industry: 'heavy', name: 'Hybrid cargo 10 kg (long range)', blurb: 'Quad on an 8 kW heavy-fuel hybrid generator with a small LiPo buffer: 10 kg winch deliveries with over an hour in the air and a 6-minute refuel instead of a battery swap.',
    config: 'quad-x', dia: null, mission: { payloadKg: 10, enduranceMin: 60, twReq: 1.8, cruiseMs: 12 }, equip: ['eq-winch-30', 'eq-lte', 'eq-remoteid'], power: { type: 'hybrid', genset: 'gen-fusionflight-arc', fuelL: 10 } },
  // Inspection
  { id: 'insp-compact', industry: 'inspection', name: 'Close-range inspection', blurb: 'Compact quad with EO/IR gimbal for bridges, towers and solar parks; stays below 25 kg.',
    config: 'quad-x', dia: null, mission: { payloadKg: 0, enduranceMin: 40, twReq: 2.0, cruiseMs: 6 }, equip: ['eq-gimbal-eoir-s', 'eq-remoteid'], link: 'herelink', sort: 'mass', maxAuw: 25 },
  { id: 'insp-corridor', industry: 'inspection', name: 'Corridor inspection (power line / pipeline)', blurb: 'Hexa with zoom EO/IR and LTE link for long BVLOS corridor flights at cruise speed.',
    config: 'hexa-x', dia: null, mission: { payloadKg: 0, enduranceMin: 40, twReq: 1.8, cruiseMs: 12 }, equip: ['eq-gimbal-eoir-zoom', 'eq-lte', 'eq-remoteid', 'eq-chute-25'], link: 'herelink', sort: 'endurance', maxAuw: 25 },
  { id: 'h2-inspect', industry: 'inspection', name: 'Hydrogen long-endurance inspection', blurb: 'Quad on a 2.4 kW PEM fuel cell with a 6.8 L 350 bar type-IV cylinder: over an hour of quiet, emission-free EO/IR inspection per fill, with a small LiPo buffer for climbs.',
    config: 'quad-x', dia: null, mission: { payloadKg: 0, enduranceMin: 60, twReq: 2.0, cruiseMs: 10 }, equip: ['eq-gimbal-eoir-s', 'eq-remoteid'], link: 'herelink', sort: 'endurance', power: { type: 'fuelcell', fuelcell: 'fc-ie-soar-24', tank: 'h2-hypercomp-68-350', tanks: 1 } },
  // Surveillance & public safety
  { id: 'surv-loiter', industry: 'surveillance', name: 'Persistent surveillance', blurb: 'Long-loiter quad with zoom EO/IR, edge-AI tracking and LTE; flown at best-endurance speed.',
    config: 'quad-x', dia: null, mission: { payloadKg: 0, enduranceMin: 60, twReq: 1.8, cruiseMs: 8 }, equip: ['eq-gimbal-eoir-zoom', 'eq-companion', 'eq-lte', 'eq-remoteid'], link: 'herelink', sort: 'endurance', maxAuw: 25 },
  { id: 'sar-night', industry: 'surveillance', name: 'Search & rescue (night)', blurb: 'Redundant hexa with thermal zoom, 30 000 lm searchlight and loudspeaker.',
    config: 'hexa-x', dia: null, mission: { payloadKg: 2, enduranceMin: 35, twReq: 2.0, cruiseMs: 10 }, equip: ['eq-gimbal-eoir-zoom', 'eq-searchlight', 'eq-speaker', 'eq-remoteid'], link: 'herelink' },
  { id: 'tether-telecom', industry: 'surveillance', name: 'Tethered mast (surveillance / telecom relay)', blurb: 'Hexa on a 3 kW ground-powered tether at 100 m: zoom EO/IR, LTE relay and 2 kg of comms payload, on station for a full shift with the battery only as a 10-minute safe-landing reserve.',
    config: 'hexa-x', dia: null, mission: { payloadKg: 2, enduranceMin: 240, twReq: 2.0, cruiseMs: 6 }, equip: ['eq-gimbal-eoir-zoom', 'eq-lte', 'eq-remoteid'], link: 'herelink', power: { type: 'tether', tether: 'teth-rosefinch-3', tetherM: 100 } },
  // Agriculture
  { id: 'agri-40', industry: 'agri', name: 'Crop sprayer 40 L', blurb: 'Coaxial X8 with 40 L centrifugal spray system; liquid payload 40 kg, short sorties with fast battery swaps.',
    config: 'x8', dia: null, mission: { payloadKg: 40, enduranceMin: 9, twReq: 1.8, cruiseMs: 6 }, equip: ['eq-spray-40', 'eq-remoteid'], gps: 'holybro-f9p' },
  { id: 'agri-10', industry: 'agri', name: 'Spot sprayer 10 L', blurb: 'Quad with 10 L spray system for vineyards, orchards and spot treatment.',
    config: 'quad-x', dia: null, mission: { payloadKg: 10, enduranceMin: 12, twReq: 1.8, cruiseMs: 5 }, equip: ['eq-spray-10', 'eq-remoteid'], gps: 'holybro-f9p' },
  // Mapping & survey
  { id: 'map-lidar', industry: 'mapping', name: 'LiDAR survey', blurb: 'Quad carrying a survey LiDAR with RTK; long survey lines at 10 m/s.',
    config: 'quad-x', dia: null, mission: { payloadKg: 0, enduranceMin: 45, twReq: 2.0, cruiseMs: 10 }, equip: ['eq-lidar-survey', 'eq-remoteid'], gps: 'holybro-f9p', sort: 'endurance', maxAuw: 25 },
  { id: 'map-photo', industry: 'mapping', name: 'Photogrammetry & multispectral', blurb: 'Quad with full-frame mapping camera and multispectral sensor for survey and crop-health mapping.',
    config: 'quad-x', dia: null, mission: { payloadKg: 0, enduranceMin: 45, twReq: 2.0, cruiseMs: 12 }, equip: ['eq-camera-mapping', 'eq-multispec', 'eq-remoteid'], gps: 'holybro-f9p', sort: 'endurance', maxAuw: 25 },
  { id: 'hybrid-lidar', industry: 'mapping', name: 'Hybrid LiDAR corridor survey', blurb: 'Quad on a 2.6 kW gasoline hybrid generator: survey LiDAR with RTK for several hours of corridor mapping per tank (pipelines, rail, forestry).',
    config: 'quad-x', dia: null, mission: { payloadKg: 0, enduranceMin: 150, twReq: 2.0, cruiseMs: 10 }, equip: ['eq-lidar-survey', 'eq-remoteid'], gps: 'holybro-f9p', sort: 'endurance', power: { type: 'hybrid', genset: 'gen-quaternium-hybrix', fuelL: 4 } },
  // Wind energy
  { id: 'wind-inspect', industry: 'wind', name: 'Wind turbine blade inspector', blurb: 'Redundant hexa with a 61 MP blade camera and 360° proximity sensing; inspects all three blades of a stopped turbine at 8 m stand-off in one or two sorties. Stays below 25 kg.',
    config: 'hexa-x', dia: null, mission: { payloadKg: 0, enduranceMin: 35, twReq: 2.2, cruiseMs: 10 }, equip: ['eq-blade-cam', 'eq-proximity', 'eq-remoteid', 'eq-chute-25'], link: 'herelink', gps: 'holybro-f9p', sort: 'endurance', maxAuw: 25 },
  { id: 'wind-repair', industry: 'wind', name: 'Wind turbine blade repair (< 30 kg tool load)', blurb: 'Coaxial X8 carrying a stabilised repair end-effector plus 15 kg of filler, coating and spare tool heads (≈ 26 kg mission load in total) for leading-edge erosion repair at height; proximity sensing, parachute and motor-out redundancy.',
    config: 'x8', dia: null, mission: { payloadKg: 15, enduranceMin: 18, twReq: 2.2, cruiseMs: 8 }, equip: ['eq-repair-arm', 'eq-proximity', 'eq-gimbal-eoir-s', 'eq-remoteid', 'eq-chute-150'], link: 'herelink', gps: 'holybro-f9p' },
  // Media
  { id: 'media-cine', industry: 'media', name: 'Cinema heavy lifter', blurb: 'Coaxial X8 for full-frame cinema packages: motor-out redundancy and high T/W for smooth, agile shots.',
    config: 'x8', dia: null, mission: { payloadKg: 0, enduranceMin: 12, twReq: 2.2, cruiseMs: 15 }, equip: ['eq-gimbal-cine', 'eq-chute-150', 'eq-remoteid'], link: 'herelink' },
];

const out = [];
for (const sp of SPECS) {
  const d = cloneDesign(DEFAULT_DESIGN);
  d.name = sp.name; d.templateId = sp.id;
  d.frame.config = sp.config;
  Object.assign(d.mission, sp.mission);
  d.equip = sp.equip;
  if (sp.power) d.power = { ...d.power, ...sp.power };
  if (sp.link) d.parts.link = sp.link;
  if (sp.gps) d.parts.gps = sp.gps;
  const lib = sp.motor ? LIBRARY.filter((i) => i.cat !== 'motor' || i.id === sp.motor) : LIBRARY;
  const res = suggestBuilds(d, lib, { propDiaIn: sp.dia, sort: sp.sort || 'balanced', limit: 30 });
  let builds = res.builds.filter((b) => b.r.status !== 'error');
  if (sp.maxAuw) builds = builds.filter((b) => b.r.perf.auw < sp.maxAuw);
  if (sp.power) builds = [...builds.filter((b) => !b.r.perf.endurance.deficitW), ...builds.filter((b) => b.r.perf.endurance.deficitW)];
  const b = builds.slice(0, 4).find((x) => x.r.status === 'ok') || builds[0];
  if (!b) { console.log(`${sp.id}: NO BUILD (${res.feasible} feasible, infeasible=${!!res.infeasible})`); continue; }
  const t = b.design;
  if (sp.link) t.parts.link = sp.link;
  if (sp.gps) t.parts.gps = sp.gps;
  const r = evaluate(t, LIBRARY);
  console.log(`${sp.id.padEnd(14)} ${t.parts.motor} + ${r.P.prop.id} | ${t.pack.series}x${t.pack.parallel} ${t.parts.battery} | AUW ${r.perf.auw.toFixed(1)} T/W ${r.perf.tw.toFixed(2)} hover ${r.perf.endurance.minutes.toFixed(1)} min, cruise ${r.ff?.cruise?.minutes.toFixed(1)} min / ${r.ff?.cruise?.rangeKm.toFixed(1)} km  ${r.status}  €${(r.cost / 1000).toFixed(1)}k`);
  for (const i of r.issues.filter((i) => i.level !== 'info')) console.log(`      [${i.level}] ${i.msg}`);
  out.push({ id: sp.id, industry: sp.industry, name: sp.name, blurb: sp.blurb, design: t });
}

if (process.argv.includes('--write')) {
  const body = `// Industry templates – generated by tools/build-templates.js (suggestion engine
// run on each template's mission + equipment, then frozen). Edit the SPECS there
// and regenerate, or hand-tune the designs below.
export const INDUSTRIES = {
  heavy: { name: 'Heavy lift & logistics' },
  inspection: { name: 'Inspection' },
  surveillance: { name: 'Surveillance & public safety' },
  agri: { name: 'Agriculture' },
  mapping: { name: 'Mapping & survey' },
  media: { name: 'Media & cinema' },
  wind: { name: 'Wind energy' },
};

export const TEMPLATES = ${JSON.stringify(out, null, 2)};
`;
  fs.writeFileSync(new URL('../js/data/templates.js', import.meta.url), body);
  console.log('\nwrote js/data/templates.js');
}
