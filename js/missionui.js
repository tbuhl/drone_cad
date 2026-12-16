// Mission planning UI: Leaflet map stage over the 3D viewport + the "Mission" tab.
// The plan lives in design.plan; every change goes through ctx.commit() so it is
// saved, shared and re-evaluated with the drone like any other design change.
import { MISSION_TYPES, TIME_CATS, defaultParams, planMission } from './mission.js';
import * as svc from './services.js';
import { haversine, centroid, polylineLength, polygonArea, localFrame } from './geo.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = (d) => new Intl.NumberFormat('en', { minimumFractionDigits: d, maximumFractionDigits: d });
const f0 = nf(0), f1 = nf(1);
export const fmtMin = (min) => (min >= 60 ? `${Math.floor(min / 60)} h ${String(Math.round(min % 60)).padStart(2, '0')} min` : `${f0.format(min)} min`);
const stIcon = (lvl) => `<span class="st ${lvl}" aria-label="${lvl}">${{ ok: '✓', warn: '!', error: '×', info: 'i' }[lvl]}</span>`;
const CAT_SLOT = Object.fromEntries(TIME_CATS.map((c, i) => [c, i + 1]));
const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
const compass = (deg) => COMPASS[Math.round(((deg % 360) + 360) % 360 / 22.5) % 16];
const NEEDS = (type) => MISSION_TYPES[type]?.needs[0];

const TILE = {
  sat: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 20, maxNativeZoom: 19, attribution: 'Imagery © Esri, Maxar, Earthstar Geographics, GIS User Community' }],
  labels: ['https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', { maxZoom: 20, maxNativeZoom: 19, attribution: '' }],
  roads: ['https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}', { maxZoom: 20, maxNativeZoom: 19, attribution: '', opacity: 0.75 }],
  osm: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 20, maxNativeZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors' }],
};

export class MissionUI {
  constructor({ host, stage, ctx }) {
    this.host = host; this.stage = stage; this.ctx = ctx;
    this.L = null; this.map = null; this.mode = null; this.tmp = []; this.fitKey = null; this.turbines = [];
    this.last = null;
    host.addEventListener('change', (e) => this.onChange(e));
    host.addEventListener('click', (e) => this.onClick(e));
    this.buildStage();
  }

  get plan() { return this.ctx.design().plan; }
  commit(mut, opts) { const d = this.ctx.design(); const p = d.plan ? structuredClone(d.plan) : null; const np = mut(p) ?? p; this.ctx.commit(np, opts); }

  /* ------------------------------------------------------------- stage */
  buildStage() {
    const el = document.createElement('div');
    el.className = 'map-stage'; el.hidden = true;
    el.innerHTML = `
      <div class="map" id="mapView"></div>
      <div class="map-tools" id="mapTools"></div>
      <div class="map-search"><input id="mapQ" placeholder="Search place or address…" autocomplete="off" spellcheck="false"><div class="map-results" id="mapRes" hidden></div></div>
      <div class="map-hint" id="mapHint" hidden></div>
      <div class="map-wind" id="mapWind" hidden></div>
      <div class="map-legend" id="mapLegend"></div>`;
    this.stage.appendChild(el);
    this.el = el;
    $('#mapTools', el).addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) this.tool(b.dataset.tool, b); });
    let qT = 0;
    $('#mapQ', el).addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { clearTimeout(qT); this.search(e.target.value); }
      if (e.key === 'Escape') { $('#mapRes', el).hidden = true; }
    });
    $('#mapRes', el).addEventListener('click', (e) => {
      const r = e.target.closest('[data-i]'); if (!r) return;
      const hit = this.results[+r.dataset.i];
      $('#mapRes', el).hidden = true;
      if (hit.bbox) this.map.fitBounds([[hit.bbox[0], hit.bbox[2]], [hit.bbox[1], hit.bbox[3]]], { maxZoom: 16 });
      else this.map.setView([hit.lat, hit.lon], 15);
    });
    document.addEventListener('keydown', (e) => {
      if (!this.mode || this.el.hidden) return;
      if (e.key === 'Escape') this.endDraw(false);
      if (e.key === 'Enter') this.endDraw(true);
    });
  }

  get shown() { return !this.el.hidden; }
  async show(on) {
    this.el.hidden = !on;
    this.stage.classList.toggle('map-on', on);
    if (!on) { if (this.mode) this.endDraw(false); return; }
    if (!this.map) await this.initMap();
    this.map.invalidateSize();
    this.refreshMap();
  }

  async initMap() {
    const L = this.L = await import('leaflet');
    const map = this.map = L.map($('#mapView', this.el), { zoomControl: false, attributionControl: true, worldCopyJump: true, preferCanvas: false });
    L.control.zoom({ position: 'bottomright' }).addTo(map);
    L.control.scale({ position: 'bottomright', imperial: false }).addTo(map);
    map.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noopener">Leaflet</a>');
    const t = (k) => L.tileLayer(TILE[k][0], TILE[k][1]);
    this.base = { sat: L.layerGroup([t('sat'), t('roads'), t('labels')]), osm: t('osm') };
    this.layer = 'sat';
    this.base.sat.addTo(map);
    this.gTurb = L.layerGroup().addTo(map);
    this.gPlan = L.layerGroup().addTo(map);
    this.gTmp = L.layerGroup().addTo(map);
    map.setView([54.5, 9.5], 6);
    map.on('click', (e) => this.mapClick(e));
    map.on('dblclick', (e) => { if (this.mode === 'area' || this.mode === 'route') { L.DomEvent.stop(e); this.endDraw(true); } });
    map.on('mousemove', (e) => this.drawTmp(e.latlng));
  }

  setLayer(k) {
    if (k === this.layer) return;
    this.map.removeLayer(this.base[this.layer]); this.base[k].addTo(this.map); this.layer = k;
    this.renderTools();
  }

  renderTools() {
    const p = this.plan, need = p ? NEEDS(p.type) : null;
    const b = (tool, label, title, on) => `<button class="btn small ${on ? 'on' : ''}" data-tool="${tool}" title="${esc(title)}">${label}</button>`;
    const m = this.mode;
    let h = `<div class="seg small"><button data-tool="layer-sat" class="${this.layer === 'sat' ? 'on' : ''}">Satellite</button><button data-tool="layer-osm" class="${this.layer === 'osm' ? 'on' : ''}">Map</button></div>`;
    if (!p) h += `<span class="map-note">Choose or create a mission in the Mission tab</span>`;
    else {
      if (need === 'site') h += b('turbines', 'Find turbines', 'Load wind turbines from OpenStreetMap in the visible area (zoom in first)') + b('site', 'Place turbine', 'Click the map to place the turbine', m === 'site');
      if (need === 'area') h += b('field', 'Pick OSM field', 'Click inside a field to use its OpenStreetMap boundary', m === 'field') + b('area', 'Draw area', 'Click the corners, double-click or Enter to finish', m === 'area');
      if (need === 'route') h += b('route', p.type === 'delivery' ? 'Draw A → B' : 'Draw route', 'Click the points, double-click or Enter to finish', m === 'route');
      if (p.type !== 'delivery') h += b('launch', 'Place launch', 'Click the map to place the take-off / landing point', m === 'launch') + b('road', 'Road access', 'Find the nearest public road and use it as the launch point');
      h += b('fit', 'Fit', 'Zoom to the mission');
    }
    $('#mapTools', this.el).innerHTML = h;
  }

  async tool(t, btn) {
    if (t === 'layer-sat' || t === 'layer-osm') return this.setLayer(t.slice(6));
    if (t === 'fit') return this.fit(true);
    if (t === 'turbines') return this.busy(btn, () => this.loadTurbines());
    if (t === 'road') return this.busy(btn, () => this.roadAccess());
    if (this.mode === t) return this.endDraw(t === 'area' || t === 'route');
    this.startDraw(t);
  }

  async busy(btn, fn) {
    if (btn) { btn.disabled = true; btn.classList.add('busy'); }
    try { await fn(); } catch (e) { this.ctx.toast(esc(e.message || String(e)), 5000); } finally { if (btn) { btn.disabled = false; btn.classList.remove('busy'); } }
  }
  retryNote = (k, wait) => this.ctx.toast(`OpenStreetMap server busy – retrying in ${Math.round(wait / 1000)} s (attempt ${k + 1})…`, wait);

  async search(q) {
    if (!q.trim()) return;
    const res = $('#mapRes', this.el);
    res.hidden = false; res.innerHTML = '<div class="muted">Searching…</div>';
    try {
      this.results = await svc.geocode(q);
      res.innerHTML = this.results.length ? this.results.map((r, i) => `<div data-i="${i}">${esc(r.name)}</div>`).join('') : '<div class="muted">No match</div>';
    } catch (e) { res.innerHTML = `<div class="muted">${esc(e.message)}</div>`; }
  }

  /* ------------------------------------------------------------ drawing */
  startDraw(kind) {
    this.mode = kind; this.tmp = [];
    this.map.doubleClickZoom.disable();
    this.map.getContainer().classList.add('drawing');
    const hint = {
      site: 'Click the turbine tower position.', launch: 'Click the take-off / landing point.', field: 'Click inside a field to fetch its boundary from OpenStreetMap.',
      area: 'Click the corners of the area. Double-click or Enter to finish, Esc to cancel.',
      route: 'Click the route points. Double-click or Enter to finish, Esc to cancel.',
    }[kind];
    const h = $('#mapHint', this.el); h.textContent = hint; h.hidden = false;
    this.renderTools();
  }
  endDraw(apply) {
    const mode = this.mode, pts = this.dedupe(this.tmp);
    this.mode = null; this.tmp = [];
    this.gTmp?.clearLayers();
    this.map?.doubleClickZoom.enable();
    this.map?.getContainer().classList.remove('drawing');
    $('#mapHint', this.el).hidden = true;
    if (apply && mode === 'area') {
      if (pts.length < 3) this.ctx.toast('An area needs at least 3 points');
      else this.commit((p) => { p.area = pts; p.areaSrc = 'Drawn on map'; });
    }
    if (apply && mode === 'route') {
      if (pts.length < 2) this.ctx.toast('A route needs at least 2 points');
      else this.commit((p) => { p.route = pts; });
    }
    this.renderTools();
  }
  dedupe(pts) { return pts.filter((p, i) => i === 0 || haversine(p, pts[i - 1]) > 1); }
  drawTmp(ll) {
    if (!this.mode || !(this.mode === 'area' || this.mode === 'route') || !this.tmp.length) return;
    this.gTmp.clearLayers();
    const pts = [...this.tmp, [ll.lat, ll.lng]];
    const L = this.L;
    (this.mode === 'area' ? L.polygon(pts, { color: '#fbb315', weight: 2, dashArray: '5 4', fillOpacity: 0.08 }) : L.polyline(pts, { color: '#fbb315', weight: 2, dashArray: '5 4' })).addTo(this.gTmp);
    this.tmp.forEach((p) => L.circleMarker(p, { radius: 4, color: '#fbb315', weight: 2, fillOpacity: 1 }).addTo(this.gTmp));
  }
  async mapClick(e) {
    const ll = [e.latlng.lat, e.latlng.lng];
    if (!this.mode) return;
    if (this.mode === 'area' || this.mode === 'route') { this.tmp.push(ll); this.drawTmp(e.latlng); return; }
    const mode = this.mode; this.endDraw(false);
    if (mode === 'site') this.commit((p) => { p.site = { ...(p.site || { hubH: 100, rotorD: 120 }), lat: ll[0], lon: ll[1], name: 'Turbine (placed on map)', osm: null }; });
    if (mode === 'launch') this.commit((p) => { p.launch = { lat: ll[0], lon: ll[1], label: 'Launch (placed on map)' }; });
    if (mode === 'field') {
      await this.busy(null, async () => {
        this.ctx.toast('Fetching field boundary from OpenStreetMap…', 20000);
        const f = await svc.fieldAt(ll[0], ll[1], { onRetry: this.retryNote });
        if (!f) { this.ctx.toast('No mapped field at that point – draw the area instead'); return; }
        this.commit((p) => { p.area = f.ring; p.areaSrc = `OSM ${f.landuse}${f.crop ? ` (${f.crop})` : ''} · way ${f.id}`; });
        this.ctx.toast(`Field loaded: ${f1.format(f.areaHa)} ha (${esc(f.landuse)})`);
      });
    }
  }

  async loadTurbines() {
    if (this.map.getZoom() < 10) { this.ctx.toast('Zoom in to a wind farm first (the search covers the visible map)'); return; }
    const b = this.map.getBounds();
    this.ctx.toast('Loading wind turbines from OpenStreetMap…', 20000);
    const list = await svc.findTurbines([b.getSouth(), b.getWest(), b.getNorth(), b.getEast()], { onRetry: this.retryNote });
    this.turbines = list;
    this.drawTurbines();
    this.ctx.toast(list.length ? `${list.length} turbine${list.length > 1 ? 's' : ''} found – click one to inspect it` : 'No wind turbines mapped in this area');
  }
  drawTurbines() {
    const L = this.L; this.gTurb.clearLayers();
    for (const t of this.turbines) {
      const mk = L.circleMarker([t.lat, t.lon], { radius: 6, color: '#fff', weight: 2, fillColor: '#9887ef', fillOpacity: 0.9 }).addTo(this.gTurb);
      mk.bindTooltip(`${esc(t.name || 'Wind turbine')}${t.model ? ` · ${esc(t.model)}` : ''}<br>Hub ${t.hubH ?? '?'} m · rotor Ø ${t.rotorD ?? '?'} m${t.powerMW ? ` · ${t.powerMW} MW` : ''}`);
      mk.on('click', (e) => { this.L.DomEvent.stop(e); this.useTurbine(t); });
    }
  }
  useTurbine(t) {
    const missing = !(t.hubH && t.rotorD);
    // Fallbacks: tip height minus half the rotor, else typical 3 MW class.
    const rotorD = t.rotorD ?? (t.tipH && t.hubH ? 2 * (t.tipH - t.hubH) : 112);
    const hubH = t.hubH ?? (t.tipH ? t.tipH - rotorD / 2 : 94);
    this.commit((p) => { p.site = { lat: t.lat, lon: t.lon, hubH, rotorD, name: [t.name, t.model].filter(Boolean).join(' · ') || 'Wind turbine', osm: t.id, dimsFromOsm: !missing }; });
    if (missing) this.ctx.toast('Hub height / rotor diameter not in OpenStreetMap – typical values used; enter the datasheet values in the Mission tab', 6000);
  }

  async roadAccess() {
    const p = this.plan; if (!p) return;
    const ref = p.site ? [p.site.lat, p.site.lon] : p.area?.length ? centroid(p.area) : p.route?.length ? p.route[0] : null;
    if (!ref) { this.ctx.toast('Place the turbine, area or route first'); return; }
    this.ctx.toast('Searching nearest public road (OpenStreetMap)…', 20000);
    const r = await svc.nearestPublicRoad(ref[0], ref[1], { onRetry: this.retryNote });
    if (!r) { this.ctx.toast('No public road found within 5 km'); return; }
    // Launch a few metres off the road edge towards the site.
    const F = localFrame([r.lat, r.lon]), v = F.fwd(ref), L = Math.hypot(...v) || 1, off = Math.min(15, L);
    const pt = F.inv([v[0] / L * off, v[1] / L * off]);
    this.commit((pl) => { pl.launch = { lat: pt[0], lon: pt[1], label: `${r.name || r.cls}${r.name && r.ref && r.ref !== r.name ? ` (${r.ref})` : ''}`, road: { name: r.name, ref: r.ref, cls: r.cls, surface: r.surface, osmWay: r.osmWay, distM: r.distM } }; });
    this.ctx.toast(`Launch set at ${esc(r.name || r.cls)} – ${f0.format(r.distM)} m from the work site`);
  }

  async fetchWeather(btn) {
    const p = this.plan; if (!p) return;
    const ref = p.site ? [p.site.lat, p.site.lon] : p.area?.length ? centroid(p.area) : p.route?.[0];
    if (!ref) { this.ctx.toast('Set the work site first'); return; }
    await this.busy(btn, async () => {
      const wx = await svc.weather(ref[0], ref[1]);
      this.commit((pl) => { pl.weather = wx; });
      this.ctx.toast(`Weather loaded: ${f1.format(wx.wind10)} m/s from ${compass(wx.dir10)} at 10 m, ${f0.format(wx.tempC)} °C`);
    });
  }

  fit(force) {
    const p = this.plan; if (!this.map || !p) return;
    const key = `${p.templateId || ''}|${p.type}|${p.site?.lat},${p.area?.length},${p.route?.length}`;
    if (!force && key === this.fitKey) return;
    this.fitKey = key;
    const pts = [];
    if (p.site) pts.push([p.site.lat, p.site.lon]);
    if (p.launch) pts.push([p.launch.lat, p.launch.lon]);
    if (p.area) pts.push(...p.area);
    if (p.route) pts.push(...p.route);
    if (pts.length === 1) this.map.setView(pts[0], 16);
    else if (pts.length) this.map.fitBounds(pts, { padding: [70, 70], maxZoom: 17 });
  }

  /* ----------------------------------------------------- map rendering */
  refreshMap() {
    if (!this.map || !this.shown) return;
    const p = this.plan, m = this.last, L = this.L, g = this.gPlan;
    this.renderTools();
    g.clearLayers();
    const leg = [];
    if (!p) { $('#mapWind', this.el).hidden = true; $('#mapLegend', this.el).innerHTML = ''; return; }
    const accent = '#338ced', work = '#00a888', transit = '#e76624';
    if (p.area?.length) {
      L.polygon(p.area, { color: accent, weight: 2, fillColor: accent, fillOpacity: 0.12 }).addTo(g);
      leg.push(['area', accent, 'Work area']);
    }
    if (m?.metrics?.passesLL?.length) {
      const path = m.metrics.passesLL.flat();
      L.polyline(path, { color: work, weight: 1.5, opacity: 0.95 }).addTo(g);
      leg.push(['line', work, `Flight lines (${m.metrics.passes} × ${f1.format(m.metrics.spacing)} m)`]);
    }
    if (p.route?.length) {
      L.polyline(p.route, { color: work, weight: 4, opacity: 0.95 }).addTo(g);
      p.route.forEach((pt, i) => L.circleMarker(pt, { radius: i === 0 || i === p.route.length - 1 ? 6 : 3, color: '#fff', weight: 2, fillColor: work, fillOpacity: 1 }).addTo(g));
      if (p.type === 'delivery') {
        const B = p.route[p.route.length - 1];
        L.marker(B, { icon: L.divIcon({ className: 'map-pin drop', html: 'B', iconSize: [24, 24] }) }).addTo(g).bindTooltip('Drop point');
      }
      leg.push(['line', work, p.type === 'delivery' ? 'Delivery route' : 'Inspection route']);
    }
    if (p.site) {
      const s = [p.site.lat, p.site.lon], Rr = (p.site.rotorD || 120) / 2;
      L.circle(s, { radius: Rr, color: '#9887ef', weight: 2, dashArray: '6 5', fill: false }).addTo(g).bindTooltip(`Rotor Ø ${f0.format(p.site.rotorD)} m`);
      const sd = m?.params?.standoff;
      if (sd) L.circle(s, { radius: Rr + sd, color: work, weight: 1, dashArray: '2 4', fill: false, interactive: false }).addTo(g);
      const mk = L.marker(s, { draggable: true, icon: L.divIcon({ className: 'map-pin turbine', html: '<svg viewBox="0 0 24 24" width="16" height="16"><g stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 12V2"/><path d="M12 12l8.7 5"/><path d="M12 12l-8.7 5"/></g></svg>', iconSize: [26, 26] }) }).addTo(g);
      mk.bindTooltip(`${esc(p.site.name || 'Turbine')}<br>Hub ${f0.format(p.site.hubH)} m · rotor Ø ${f0.format(p.site.rotorD)} m · tip ${f0.format(p.site.hubH + p.site.rotorD / 2)} m`);
      mk.on('dragend', () => { const ll = mk.getLatLng(); this.commit((pl) => { pl.site.lat = ll.lat; pl.site.lon = ll.lng; }); });
      leg.push(['ring', '#9887ef', 'Turbine & rotor disc']);
    }
    const launch = m?.launchLL || (p.launch ? [p.launch.lat, p.launch.lon] : null);
    if (launch) {
      const target = p.site ? [p.site.lat, p.site.lon] : m?.metrics?.passesLL?.[0]?.[0] || (p.route?.length ? p.route[p.type === 'delivery' ? p.route.length - 1 : 0] : null);
      if (target && p.type !== 'delivery' && haversine(launch, target) > 5) L.polyline([launch, target], { color: transit, weight: 2.5, dashArray: '8 6' }).addTo(g);
      if (p.launch || p.type === 'delivery') {
        const mk = L.marker(launch, { draggable: p.type !== 'delivery', icon: L.divIcon({ className: 'map-pin launch', html: 'H', iconSize: [24, 24] }) }).addTo(g);
        const rd = p.launch?.road;
        mk.bindTooltip(`Launch: ${esc(p.launch?.label || 'route start')}${rd ? `<br>${esc(rd.cls)}${rd.surface ? `, ${esc(rd.surface)}` : ''} · OSM way ${rd.osmWay}` : ''}`);
        mk.on('dragend', () => { const ll = mk.getLatLng(); this.commit((pl) => { pl.launch = { ...pl.launch, lat: ll.lat, lon: ll.lng, label: `${pl.launch?.label?.replace(/ \(moved\)$/, '') || 'Launch'} (moved)` }; }); });
        if (p.type !== 'delivery') leg.push(['line', transit, 'Transit']);
      }
    }
    $('#mapLegend', this.el).innerHTML = leg.map(([k, c, t]) => `<span><i class="${k}" style="--c:${c}"></i>${esc(t)}</span>`).join('');
    // Wind indicator (arrow points downwind).
    const wx = p.weather;
    const w = $('#mapWind', this.el);
    if (wx?.wind10 != null) {
      w.hidden = false;
      w.innerHTML = `<svg viewBox="0 0 40 40" width="38" height="38" style="transform:rotate(${(wx.dir10 ?? 0) + 180}deg)"><path d="M20 4 L28 22 L22 20 L22 36 L18 36 L18 20 L12 22 Z" fill="currentColor"/></svg>
        <div><b>${f1.format(wx.wind10)} m/s</b> from ${compass(wx.dir10 ?? 0)} <span>at 10 m</span>${wx.wind100 != null ? `<br><b>${f1.format(wx.wind100)} m/s</b> <span>at 100 m</span>` : ''}${wx.gust10 != null ? `<br><span>gusts ${f1.format(wx.gust10)} m/s</span>` : ''}</div>`;
    } else w.hidden = true;
    this.fit(false);
  }

  /* ---------------------------------------------------------- panel */
  render(result, design) {
    const p = design.plan;
    this.last = p ? planMission(design, result) : null;
    const m = this.last;
    if (this.shown) this.refreshMap();
    if (!p) { this.host.innerHTML = this.emptyHtml(); return; }
    const T = MISSION_TYPES[p.type];
    const P = { ...defaultParams(p.type), ...(p.params || {}) };
    const typeSel = `<select data-k="type">${Object.entries(MISSION_TYPES).map(([k, v]) => `<option value="${k}" ${k === p.type ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}</select>`;
    let h = `<div class="mis-head">
      <input class="mis-name" data-k="name" value="${esc(p.name || T.label)}" spellcheck="false" aria-label="Mission name">
      <div class="mis-row">${typeSel}<button class="btn small" data-act="mission-templates">Mission templates…</button><button class="btn small ghost" data-act="mission-clear" title="Remove the mission from this design">Remove</button></div>
    </div>`;

    // --- Results
    if (m?.sorties?.length || m?.ok) h += this.kpisHtml(m, p);
    const issues = m?.issues || [];
    if (issues.length) h += `<div class="mis-issues">${issues.map((i) => `<div class="issue ${i.level}">${stIcon(i.level)}<span>${esc(i.msg)}</span></div>`).join('')}</div>`;
    if (m?.timeline?.length && m.sorties.length) h += this.timelineHtml(m);
    if (m?.sorties?.length) h += this.sortiesHtml(m);

    // --- Site & access
    h += `<h4>Site & access <small>${p.site?.osm ? `OSM node ${p.site.osm}` : p.areaSrc ? esc(p.areaSrc) : ''}</small></h4><table class="data kv mis-kv"><tbody>`;
    if (NEEDS(p.type) === 'site') {
      h += p.site ? `<tr><td>Turbine</td><td>${esc(p.site.name || '—')}<div class="muted">${p.site.lat.toFixed(5)}, ${p.site.lon.toFixed(5)}</div></td></tr>
        <tr><td>Hub height</td><td><input type="number" class="in-sm" data-site="hubH" value="${p.site.hubH}" step="1" min="20"> m ${p.site.dimsFromOsm === false ? '<span class="est" title="Not in OpenStreetMap – typical value">est.</span>' : ''}</td></tr>
        <tr><td>Rotor diameter</td><td><input type="number" class="in-sm" data-site="rotorD" value="${p.site.rotorD}" step="1" min="10"> m · tip ${f0.format(p.site.hubH + p.site.rotorD / 2)} m</td></tr>`
        : `<tr><td colspan="2" class="muted">Use <b>Find turbines</b> or <b>Place turbine</b> on the map.</td></tr>`;
    } else if (NEEDS(p.type) === 'area') {
      h += p.area?.length >= 3 ? `<tr><td>Area</td><td>${f1.format(polygonArea(p.area.map(localFrame(p.area[0]).fwd)) / 1e4)} ha · ${p.area.length} corners</td></tr>` : `<tr><td colspan="2" class="muted">Use <b>Pick OSM field</b> or <b>Draw area</b> on the map.</td></tr>`;
    } else {
      h += p.route?.length >= 2 ? `<tr><td>${p.type === 'delivery' ? 'Distance A → B' : 'Route length'}</td><td>${f1.format((p.type === 'delivery' ? haversine(p.route[0], p.route[p.route.length - 1]) : polylineLength(p.route)) / 1000)} km${p.routeLabel ? `<div class="muted">${esc(p.routeLabel)}</div>` : ''}</td></tr>` : `<tr><td colspan="2" class="muted">Use <b>Draw route</b> on the map.</td></tr>`;
    }
    if (p.type !== 'delivery') {
      const rd = p.launch?.road;
      h += `<tr><td>Launch</td><td>${p.launch ? `${esc(p.launch.label || 'Launch')}${rd ? `<div class="muted">Public road · ${esc(rd.cls)}${rd.surface ? `, ${esc(rd.surface)}` : ''}${rd.ref && rd.ref !== rd.name ? ` · ${esc(rd.ref)}` : ''}</div>` : ''}` : '<span class="muted">not set – take-off at the work site assumed</span>'}${m?.metrics?.launchDistM != null && p.launch ? `<div class="muted">${f0.format(m.metrics.launchDistM)} m to the work site</div>` : ''}</td></tr>`;
      h += `<tr><td></td><td><button class="btn small" data-act="road">Find nearest public road</button></td></tr>`;
    } else if (p.launchLabel) h += `<tr><td>Launch</td><td>${esc(p.launchLabel)}</td></tr>`;
    h += '</tbody></table>';

    // --- Weather
    const wx = p.weather || {};
    h += `<h4>Weather <small>${wx.source ? esc(wx.source) + (wx.time ? ` · ${esc(wx.time.replace('T', ' '))} ${esc(wx.tz || '')}` : '') : 'manual'}</small></h4>
      <div class="mis-wx">
        <label>Wind 10 m<span><input type="number" data-wx="wind10" value="${wx.wind10 ?? ''}" step="0.5" min="0"> m/s</span></label>
        <label>From<span><input type="number" data-wx="dir10" value="${wx.dir10 ?? ''}" step="10" min="0" max="360"> °</span></label>
        <label>Wind 100 m<span><input type="number" data-wx="wind100" value="${wx.wind100 ?? ''}" step="0.5" min="0" placeholder="auto"> m/s</span></label>
        <label>Air temp.<span><input type="number" data-wx="tempC" value="${wx.tempC ?? ''}" step="1"> °C</span></label>
      </div>
      <div class="mis-row"><button class="btn small" data-act="weather">Fetch live weather</button>${wx.tempC != null ? `<button class="btn small ghost" data-act="apply-cond" title="Set the design's air temperature and altitude (air density) to the site conditions">Apply to design (ρ)</button>` : ''}${m?.windAlpha ? `<span class="muted">shear exponent ${m.windAlpha.toFixed(2)}</span>` : ''}</div>`;

    // --- Assumptions
    h += `<h4>Assumptions <small>edit to match your operation</small></h4><div class="mis-params">${T.params.map(([k, label, unit, , step, hint]) => `<label title="${esc(hint || '')}">${esc(label)}<span><input type="number" data-p="${k}" value="${P[k]}" step="${step}" min="0">${unit ? ` ${esc(unit)}` : ''}</span></label>`).join('')}</div>`;
    h += `<p class="mis-foot">Flight energy from this design's propulsion model at the actual mass and airspeed (payload drop and tank emptying included), wind from a power-law profile, ${P.reservePct} % battery reserve. Ground times are typical industry values – adjust them above. Map data © OpenStreetMap contributors (ODbL); imagery © Esri; weather by Open-Meteo.</p>`;
    this.host.innerHTML = h;
  }

  emptyHtml() {
    return `<div class="mis-empty">
      <h4>Mission planning</h4>
      <p>Plan a real operation on the map with this drone: the planner splits the work into battery sorties, accounts for wind, transit from the launch point and ground time, and reports the realistic time on site.</p>
      <div class="mis-row"><button class="btn primary small" data-act="mission-templates">Mission templates…</button></div>
      <p class="muted">or start an empty mission:</p>
      <div class="mis-new">${Object.entries(MISSION_TYPES).map(([k, v]) => `<button class="btn small" data-new="${k}">${esc(v.label)}</button>`).join('')}</div>
    </div>`;
  }

  kpisHtml(m, p) {
    const k = (l, v, u, s) => `<div class="kpi"><div class="l">${l}</div><div class="v">${v}${u ? `<small>${u}</small>` : ''}</div>${s ? `<div class="s">${s}</div>` : ''}</div>`;
    const x = m.metrics;
    let h = `<div class="kpis"><div class="kpi hero">
      <div><div class="l">Time on site</div><div class="v">${fmtMin(m.totalS / 60)}</div><div class="s">setup to pack-up</div></div>
      <div><div class="l">Flight time</div><div class="v">${fmtMin(m.flightS / 60)}</div><div class="s">${f0.format(100 * m.workS / Math.max(1, m.totalS))} % productive work</div></div>
      <div><div class="l">Sorties</div><div class="v">${m.sorties.length}</div><div class="s">battery cycles</div></div>
    </div>`;
    if (p.type === 'turbine-inspect') h += k('Turbine downtime', fmtMin(x.downtimeMin), '', 'stop → restart') + k('Turbines per day', x.turbinesPerDay, '', `${fmtMin(x.perTurbineMin)} each incl. move`) + k('Blade length', f1.format(x.bladeL), 'm', `${x.images} images est.`) + k('Wind at hub', f1.format(x.windWork), 'm/s', `${f0.format(x.hubH)} m AGL`);
    if (p.type === 'turbine-repair') h += k('Turbine downtime', fmtMin(x.downtimeMin), '', 'incl. cure & check') + k('Work height', f0.format(x.spotAlt), 'm', `wind ${f1.format(x.windWork)} m/s`);
    if (p.type === 'spray') h += k('Area', f1.format(x.areaHa), 'ha', `${f0.format(x.liters)} L product`) + k('Work rate', f1.format(x.haPerHour), 'ha/h', 'incl. setup & refills') + k('Tank loads', f0.format(Math.ceil(x.liters / Math.max(1e-9, x.tankL))), '', `${f0.format(x.tankL)} L tank`) + k('Battery sets', x.batterySets, '', 'for continuous work');
    if (p.type === 'survey') h += k('Area', f1.format(x.areaHa), 'ha', `${x.passes} lines · ${f1.format(x.lineKm)} km`) + k('Work rate', f1.format(x.haPerHour), 'ha/h', 'incl. setup') + k('Flight height', f0.format(x.workAlt), 'm', x.gsdCm ? `GSD ${x.gsdCm} cm/px` : esc(x.sensor)) + k('Line spacing', f0.format(x.spacing), 'm', esc(x.sensor));
    if (p.type === 'route') h += k('Route', f1.format(x.routeKm), 'km', `at ${f0.format(x.workAlt)} m AGL`) + k('Inspection rate', f1.format(x.kmPerHour), 'km/h', 'incl. setup & swaps');
    if (p.type === 'delivery') h += k('Distance', f1.format(x.distKm), 'km', 'one way') + k('Round trip', fmtMin(x.roundTripMin), '', `${f0.format(m.sorties[0]?.usedPct ?? 0)} % battery used`);
    return h + '</div>';
  }

  timelineHtml(m) {
    const tot = m.timeline.reduce((s, x) => s + x.durS, 0);
    const bars = m.timeline.map((x) => `<i class="c${CAT_SLOT[x.cat] || 8}${x.sortie ? ' sortie' : ''}" style="flex-grow:${x.durS}" title="${esc(x.label)}: ${f1.format(x.durS / 60)} min${x.sortie ? ` (sortie ${x.sortie} starts)` : ''}"></i>`).join('');
    const rows = m.allocation.map((a) => `<tr><td><i class="sw c${CAT_SLOT[a.key] || 8}"></i>${esc(a.label)}</td><td class="n">${f1.format(a.min)} min</td><td class="n">${f0.format((100 * a.min * 60) / tot)} %</td><td class="bar"><span class="c${CAT_SLOT[a.key] || 8}" style="width:${(100 * a.min * 60) / tot}%"></span></td></tr>`).join('');
    return `<h4>Time allocation <small>chronological · ${fmtMin(tot / 60)}</small></h4>
      <div class="tl-strip" role="img" aria-label="Timeline of the operation">${bars}</div>
      <div class="tl-axis"><span>0</span><span>${fmtMin(tot / 120)}</span><span>${fmtMin(tot / 60)}</span></div>
      <table class="data alloc"><tbody>${rows}</tbody></table>`;
  }

  sortiesHtml(m) {
    const liquid = m.type === 'spray';
    const rows = m.sorties.map((s, i) => {
      const work = s.segs.filter((x) => x.cat === 'work').reduce((a, x) => a + x.durS, 0);
      const pct = s.usedPct, lim = 100 - m.reservePct;
      return `<tr><td>${i + 1}</td><td class="n">${f1.format(s.durS / 60)}</td><td class="n">${f1.format(work / 60)}</td>${liquid ? `<td class="n">${f0.format(s.liquidL)} L</td>` : ''}<td class="energy"><span class="eb"><span style="width:${Math.min(100, pct)}%"></span><b style="left:${lim}%"></b></span>${f0.format(pct)} %</td></tr>`;
    }).join('');
    return `<h4>Sorties <small>energy used vs. ${m.reservePct} % reserve line · ${f0.format(m.usableWh)} Wh usable</small></h4>
      <table class="data sorties"><thead><tr><th>#</th><th class="n">Flight min</th><th class="n">Work min</th>${liquid ? '<th class="n">Sprayed</th>' : ''}<th>Battery</th></tr></thead><tbody>${rows}</tbody></table>`;
  }

  /* --------------------------------------------------------- events */
  onChange(e) {
    const t = e.target, v = t.value === '' ? null : +t.value;
    if (t.dataset.k === 'name') return this.commit((p) => { p.name = t.value; }, { rebuild3d: false });
    if (t.dataset.k === 'type') return this.commit((p) => { p.type = t.value; p.name = MISSION_TYPES[t.value].label; });
    if (t.dataset.p) return this.commit((p) => { p.params = { ...(p.params || {}), [t.dataset.p]: v ?? defaultParams(p.type)[t.dataset.p] }; });
    if (t.dataset.site) return this.commit((p) => { if (v > 0) { p.site[t.dataset.site] = v; p.site.dimsFromOsm = true; } });
    if (t.dataset.wx) return this.commit((p) => { p.weather = { ...(p.weather || {}), [t.dataset.wx]: v, source: 'Manual' }; });
  }
  onClick(e) {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.new) return this.commit(() => ({ type: b.dataset.new, name: MISSION_TYPES[b.dataset.new].label, params: {}, weather: null }));
    const a = b.dataset.act;
    if (a === 'mission-templates') this.ctx.openMissionTemplates();
    if (a === 'mission-clear') this.commit(() => null);
    if (a === 'weather') this.fetchWeather(b);
    if (a === 'road') this.busy(b, () => this.roadAccess());
    if (a === 'apply-cond') {
      const wx = this.plan.weather, alt = (wx.elevation ?? 0) + (this.last?.metrics?.workAlt ?? 0);
      this.ctx.applyConditions({ tempC: Math.round(wx.tempC), altM: Math.round(alt) });
    }
  }
}
