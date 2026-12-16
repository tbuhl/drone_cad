// Online data services used by mission planning (all free, no API key):
//   OpenStreetMap Overpass API – wind turbines, roads, field boundaries
//   Nominatim                  – place search (geocoding)
//   Open-Meteo                 – current weather, wind at 10 m / 100 m, elevation
// Overpass servers are often busy: requests rotate through mirrors with back-off.
import { haversine, localFrame, nearestOnPolyline, pointInPolygon, polygonArea } from './geo.js';

const OVERPASS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function overpass(query, { tries = 6, signal, onRetry } = {}) {
  let last;
  for (let k = 0; k < tries; k++) {
    const url = k % 2 === 0 ? OVERPASS[0] : OVERPASS[1 + ((k >> 1) % (OVERPASS.length - 1))];   // main server, alternating with mirrors
    try {
      const res = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(query), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal });
      if (res.ok) {
        const j = await res.json();
        if (j.remark && /runtime error|out of memory|timed out/i.test(j.remark) && !j.elements?.length) throw new Error(j.remark);
        return j;
      }
      last = new Error(`Overpass ${res.status}`);
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      last = e;
    }
    if (k < tries - 1) { const wait = 1500 * 2 ** k; onRetry?.(k + 1, wait, last); await sleep(wait); }   // exponential back-off, as the servers ask
  }
  throw new Error(`OpenStreetMap (Overpass) is busy – try again in a minute (${last?.message || 'no response'})`);
}

const num = (v) => { const x = parseFloat(String(v ?? '').replace(',', '.')); return Number.isFinite(x) ? x : null; };

// Wind turbines in a bounding box [south, west, north, east].
export async function findTurbines(bbox, opts) {
  const q = `[out:json][timeout:25];node["generator:source"="wind"](${bbox.join(',')});out 400;`;
  const j = await overpass(q, opts);
  return j.elements.map((e) => {
    const t = e.tags || {};
    return {
      id: e.id, lat: e.lat, lon: e.lon,
      name: t.name || t.ref || null,
      hubH: num(t['height:hub']) ?? num(t['generator:height:hub']),
      rotorD: num(t['rotor:diameter']) ?? num(t['generator:rotor:diameter']),
      tipH: num(t.height),
      model: [t.manufacturer, t.model].filter(Boolean).join(' ') || null,
      powerMW: parsePower(t['generator:output:electricity']),
      operator: t.operator || null,
    };
  });
}
function parsePower(s) {
  if (!s) return null;
  const m = /([\d.,]+)\s*(k|M|G)?W/i.exec(s);
  if (!m) return null;
  const v = num(m[1]), u = (m[2] || '').toUpperCase();
  return v == null ? null : u === 'K' ? v / 1000 : u === 'G' ? v * 1000 : u === 'M' ? v : v / 1e6;
}

// Nearest public road to a point. Excludes motorways/trunks (no stopping), roads
// tagged private / no access, and (unless includeTracks) farm tracks and service
// roads without explicit public access. Widens the search until something is found.
const MAJOR = new Set(['motorway', 'motorway_link', 'trunk', 'trunk_link']);
const NONROAD = new Set(['footway', 'path', 'cycleway', 'bridleway', 'steps', 'pedestrian', 'corridor', 'construction', 'proposed', 'platform', 'raceway', 'bus_guideway', 'via_ferrata', 'elevator']);
const CLASS_LABEL = { primary: 'Primary road', secondary: 'Secondary road', tertiary: 'Tertiary road', unclassified: 'Minor road', residential: 'Residential road', living_street: 'Residential road', service: 'Service road', track: 'Track', road: 'Road' };
export async function nearestPublicRoad(lat, lon, { includeTracks = false, signal } = {}) {
  const F = localFrame([lat, lon]);
  for (const R of [400, 1000, 2500, 5000]) {
    const q = `[out:json][timeout:25];way(around:${R},${lat},${lon})[highway];out tags geom;`;
    const j = await overpass(q, { signal });
    let best = null;
    for (const w of j.elements) {
      const t = w.tags || {}, h = t.highway;
      if (!w.geometry || MAJOR.has(h) || NONROAD.has(h)) continue;
      const acc = t.motor_vehicle || t.vehicle || t.access;
      if (['private', 'no', 'agricultural', 'forestry', 'delivery', 'customers', 'destination_private'].includes(acc)) continue;
      const explicitPublic = ['yes', 'public', 'permissive', 'designated'].includes(acc);
      if ((h === 'track' || h === 'service') && !explicitPublic && !includeTracks) continue;
      const line = w.geometry.map((g) => F.fwd([g.lat, g.lon]));
      const n = nearestOnPolyline([0, 0], line);
      if (!best || n.d < best.d) best = { d: n.d, point: F.inv(n.point), tags: t, id: w.id };
    }
    if (best) {
      const t = best.tags;
      return {
        lat: best.point[0], lon: best.point[1], distM: haversine([lat, lon], best.point), osmWay: best.id,
        name: t.name || t.ref || null, ref: t.ref || null, cls: CLASS_LABEL[t.highway] || t.highway, highway: t.highway,
        surface: t.surface || null,
      };
    }
  }
  return null;
}

// Agricultural field (OSM landuse polygon) containing a point.
const FIELD_LANDUSE = 'farmland|meadow|orchard|vineyard|grass|plant_nursery|greenhouse_horticulture';
export async function fieldAt(lat, lon, opts) {
  // is_in finds the areas enclosing the point (around: would only match outlines near it).
  const lu = `[landuse~"^(${FIELD_LANDUSE})$"]`;
  const q = `[out:json][timeout:25];is_in(${lat},${lon})->.a;(way(pivot.a)${lu};relation(pivot.a)${lu};);out tags geom;`;
  const j = await overpass(q, opts);
  const F = localFrame([lat, lon]);
  const cands = [];
  for (const e of j.elements) {
    // Ways carry their ring; multipolygon relations: the outer ring that contains the point.
    const rings = e.type === 'way' ? [e.geometry] : (e.members || []).filter((m) => m.role === 'outer' && m.geometry).map((m) => m.geometry);
    for (const g of rings) {
      if (!g || g.length < 4) continue;
      const ring = g.map((p) => [p.lat, p.lon]);
      const loc = ring.map((p) => F.fwd(p));
      if (!pointInPolygon([0, 0], loc)) continue;
      cands.push({ id: e.id, type: e.type, ring, landuse: e.tags.landuse, crop: e.tags.crop || null, areaHa: polygonArea(loc) / 1e4 });
    }
  }
  cands.sort((a, b) => a.areaHa - b.areaHa);                // innermost (smallest) first
  return cands[0] || null;
}

// Place search.
export async function geocode(text, { signal } = {}) {
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&q=${encodeURIComponent(text)}`;
  const res = await fetch(url, { signal, headers: { 'Accept-Language': 'en' } });
  if (!res.ok) throw new Error(`Place search failed (${res.status})`);
  return (await res.json()).map((r) => ({ name: r.display_name, lat: +r.lat, lon: +r.lon, bbox: r.boundingbox?.map(Number) }));
}

// Current weather + wind profile + elevation for a point.
export async function weather(lat, lon, { signal } = {}) {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}`
    + '&current=temperature_2m,wind_speed_10m,wind_direction_10m,wind_gusts_10m'
    + '&hourly=wind_speed_100m,wind_direction_100m&forecast_hours=1&wind_speed_unit=ms&timezone=auto';
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`Weather service failed (${res.status})`);
  const j = await res.json(), c = j.current || {}, h = j.hourly || {};
  return {
    wind10: c.wind_speed_10m, dir10: c.wind_direction_10m, gust10: c.wind_gusts_10m, tempC: c.temperature_2m,
    wind100: h.wind_speed_100m?.[0] ?? null, dir100: h.wind_direction_100m?.[0] ?? null,
    elevation: j.elevation ?? null, time: c.time, tz: j.timezone_abbreviation || j.timezone, source: 'Open-Meteo',
  };
}
