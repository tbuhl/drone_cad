// Geodesy and planar geometry helpers for mission planning.
// Lat/lon arrays are [lat, lon]; local coordinates are metres east/north of an origin.
export const R_EARTH = 6371008.8;
const rad = (d) => (d * Math.PI) / 180, deg = (r) => (r * 180) / Math.PI;

export function haversine(a, b) {
  const dφ = rad(b[0] - a[0]), dλ = rad(b[1] - a[1]);
  const h = Math.sin(dφ / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dλ / 2) ** 2;
  return 2 * R_EARTH * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Initial great-circle bearing a → b, degrees clockwise from north.
export function bearing(a, b) {
  const φ1 = rad(a[0]), φ2 = rad(b[0]), dλ = rad(b[1] - a[1]);
  const y = Math.sin(dλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(dλ);
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

// Equirectangular projection around an origin (accurate to < 0.1 % over a few km).
export function localFrame(origin) {
  const kx = (Math.PI / 180) * R_EARTH * Math.cos(rad(origin[0])), ky = (Math.PI / 180) * R_EARTH;
  return {
    fwd: (p) => [(p[1] - origin[1]) * kx, (p[0] - origin[0]) * ky],
    inv: (q) => [origin[0] + q[1] / ky, origin[1] + q[0] / kx],
  };
}

export const dist2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export function polylineLength(latlngs) {
  let L = 0;
  for (let i = 1; i < latlngs.length; i++) L += haversine(latlngs[i - 1], latlngs[i]);
  return L;
}

export function polygonArea(pts) {           // local metres, open or closed ring
  let a = 0;
  for (let i = 0, n = pts.length; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n]; a += p[0] * q[1] - q[0] * p[1]; }
  return Math.abs(a) / 2;
}

export function centroid(latlngs) {
  const n = latlngs.length;
  return [latlngs.reduce((s, p) => s + p[0], 0) / n, latlngs.reduce((s, p) => s + p[1], 0) / n];
}

// Nearest point on a local polyline to point p.
export function nearestOnPolyline(p, line) {
  let best = { d: Infinity, point: line[0], i: 0 };
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i];
    const vx = b[0] - a[0], vy = b[1] - a[1], L2 = vx * vx + vy * vy || 1e-9;
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / L2));
    const q = [a[0] + t * vx, a[1] + t * vy], d = dist2(p, q);
    if (d < best.d) best = { d, point: q, i };
  }
  return best;
}

export function pointInPolygon(p, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

// Back-and-forth ("lawnmower") coverage of a polygon with line spacing s.
// Lines run parallel to the polygon's longest edge (fewest turns); each scan
// line is clipped to the polygon (concave shapes give several segments).
// Returns ordered passes [{a, b}] in local metres and the lengths involved.
export function lawnmower(poly, spacing, headingDeg = null) {
  const ring = poly[0][0] === poly[poly.length - 1][0] && poly[0][1] === poly[poly.length - 1][1] ? poly.slice(0, -1) : poly;
  let ang = 0;
  if (headingDeg != null) ang = rad(90 - headingDeg);
  else {
    let Lmax = -1;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length], L = dist2(a, b);
      if (L > Lmax) { Lmax = L; ang = Math.atan2(b[1] - a[1], b[0] - a[0]); }
    }
  }
  const c = Math.cos(-ang), s = Math.sin(-ang);
  const rot = (p) => [p[0] * c - p[1] * s, p[0] * s + p[1] * c];
  const unrot = (p) => [p[0] * c + p[1] * s, -p[0] * s + p[1] * c];
  const R = ring.map(rot);
  const ys = R.map((p) => p[1]);
  const y0 = Math.min(...ys), y1 = Math.max(...ys);
  const passes = [];
  let k = 0;
  for (let y = y0 + spacing / 2; y < y1; y += spacing, k++) {
    const xs = [];
    for (let i = 0; i < R.length; i++) {
      const a = R[i], b = R[(i + 1) % R.length];
      if ((a[1] <= y && b[1] > y) || (b[1] <= y && a[1] > y)) xs.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
    }
    xs.sort((m, n) => m - n);
    const segs = [];
    for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] - xs[i] > 0.5) segs.push([xs[i], xs[i + 1]]);
    if (k % 2) segs.reverse();
    for (const [xa, xb] of segs) passes.push(k % 2 ? { a: unrot([xb, y]), b: unrot([xa, y]) } : { a: unrot([xa, y]), b: unrot([xb, y]) });
  }
  const lineLen = passes.reduce((t, p) => t + dist2(p.a, p.b), 0);
  let turnLen = 0;
  for (let i = 1; i < passes.length; i++) turnLen += dist2(passes[i - 1].b, passes[i].a);
  return { passes, lineLen, turnLen, turns: Math.max(0, passes.length - 1), headingDeg: (90 - deg(ang) + 360) % 360 };
}
