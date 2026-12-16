// Mission templates: real sites from OpenStreetMap (© OpenStreetMap contributors, ODbL).
// Launch points are the nearest public road found with services.nearestPublicRoad
// (motorways, private / agricultural access and un-tagged service roads excluded),
// placed 15 m off the carriageway towards the site. Weather is a typical
// condition for the region and season – fetch live weather in the app.
// Each mission names the drone template it is planned with ("drone").
export const MISSIONS = [
  {
    id: 'mis-blade-inspect', industry: 'wind', drone: 'wind-inspect',
    name: 'Blade inspection – Vestas V112 (3 MW)',
    place: 'Wind farm near Holstebro, Denmark',
    blurb: 'Full external inspection of all three blades (4 sides each) and the tower of a stopped and yaw-locked V112-3.075 (hub 84 m, rotor Ø 112 m). Realistic day plan: setup, turbine stop, flight, data check and restart.',
    plan: {
      type: 'turbine-inspect',
      site: { lat: 56.4234, lon: 8.60807, hubH: 84, rotorD: 112, name: 'Vestas V112-3.075', osm: 1876067639, dimsFromOsm: true },
      launch: { lat: 56.427372, lon: 8.608541, label: 'Ausumvej', road: { name: 'Ausumvej', ref: null, cls: 'Minor road', surface: 'asphalt', osmWay: 102730757, distM: 458 } },
      weather: { wind10: 5, dir10: 260, wind100: 7.5, dir100: 265, tempC: 10, source: 'Typical conditions (template) – fetch live weather' },
      params: {},
    },
  },
  {
    id: 'mis-blade-repair', industry: 'wind', drone: 'wind-repair',
    name: 'Leading-edge repair – Vestas V112',
    place: 'Wind farm near Holstebro, Denmark',
    blurb: 'Two leading-edge erosion spots near the tip of a blade parked at 6 o’clock: position, sand, fill and coat with a contact end-effector, then cure and quality check before restart.',
    plan: {
      type: 'turbine-repair',
      site: { lat: 56.4234, lon: 8.60807, hubH: 84, rotorD: 112, name: 'Vestas V112-3.075', osm: 1876067639, dimsFromOsm: true },
      launch: { lat: 56.427372, lon: 8.608541, label: 'Ausumvej', road: { name: 'Ausumvej', ref: null, cls: 'Minor road', surface: 'asphalt', osmWay: 102730757, distM: 458 } },
      weather: { wind10: 4, dir10: 260, wind100: 6, dir100: 265, tempC: 14, source: 'Typical conditions (template) – fetch live weather' },
      params: {},
    },
  },
  {
    id: 'mis-spray-funen', industry: 'agri', drone: 'agri-40',
    name: 'Crop spraying – 15 ha field',
    place: 'Farmland on Funen, Denmark',
    blurb: 'Fungicide application at 20 L/ha on a 15.5 ha OSM-mapped field: 8 m swath at 3 m height, tank-limited sorties with refill and battery swap at the field-side road.',
    plan: {
      type: 'spray',
      area: [[55.413273, 9.98816], [55.413893, 9.993503], [55.414867, 9.994651], [55.416183, 9.995466], [55.417389, 9.996958], [55.417901, 9.996915], [55.417828, 9.99331], [55.417165, 9.993385], [55.417153, 9.991711], [55.416032, 9.990295], [55.415732, 9.989244], [55.415051, 9.988493], [55.414796, 9.988514], [55.41348, 9.98831]],
      areaSrc: 'OSM farmland · way 263088348',
      launch: { lat: 55.416134, lon: 9.990613, label: 'Agerstien', road: { name: 'Agerstien', ref: null, cls: 'Minor road', surface: null, osmWay: 118013286, distM: 127 } },
      weather: { wind10: 2.5, dir10: 240, tempC: 15, source: 'Typical spraying conditions (template) – fetch live weather' },
      params: {},
    },
  },
  {
    id: 'mis-survey-funen', industry: 'mapping', drone: 'map-photo',
    name: 'Photogrammetry / crop survey – 28 ha',
    place: 'Farmland on Funen, Denmark',
    blurb: 'Nadir photogrammetry of a 28 ha field at 1.5 cm/px with the 45 MP full-frame camera (≈ 120 m AGL), 70 % side overlap, including ground-control setup.',
    plan: {
      type: 'survey',
      area: [[55.414355, 10.009694], [55.413405, 10.011196], [55.415508, 10.023141], [55.414596, 10.023784], [55.414756, 10.025662], [55.416689, 10.023394], [55.416567, 10.022516], [55.417104, 10.022289], [55.417164, 10.022945], [55.417852, 10.022607], [55.41788, 10.022368], [55.41801, 10.022263], [55.419052, 10.022078], [55.419423, 10.02181], [55.419651, 10.021304]],
      areaSrc: 'OSM farmland · way 435697729',
      launch: { lat: 55.417118, lon: 10.022814, label: 'Rørupgyden', road: { name: 'Rørupgyden', ref: null, cls: 'Tertiary road', surface: 'asphalt', osmWay: 612909780, distM: 343 } },
      weather: { wind10: 5, dir10: 250, tempC: 12, source: 'Typical conditions (template) – fetch live weather' },
      params: {},
    },
  },
  {
    id: 'mis-powerline', industry: 'inspection', drone: 'insp-corridor',
    name: 'Power-line inspection – 60 kV, 4.5 km',
    place: 'Overhead line on Funen, Denmark',
    blurb: 'Visual and thermal inspection along a 4.5 km 60 kV overhead line at 40 m and 6 m/s, launched from the road at the start of the line.',
    plan: {
      type: 'route',
      route: [[55.467657, 9.886532], [55.467288, 9.888077], [55.466412, 9.891664], [55.465427, 9.895698], [55.464445, 9.899676], [55.463679, 9.902876], [55.462979, 9.905758], [55.461506, 9.907739], [55.459945, 9.909827], [55.458913, 9.913562], [55.457745, 9.917744], [55.456812, 9.921082], [55.455647, 9.92523], [55.45459, 9.928998], [55.453433, 9.93312], [55.452354, 9.936946], [55.451252, 9.940895], [55.44938, 9.942603], [55.447876, 9.943971], [55.447289, 9.94565]],
      routeLabel: 'OSM power line · way 146442405 (60 kV)',
      launch: { lat: 55.46636, lon: 9.891657, label: 'Assensvej (313)', road: { name: 'Assensvej', ref: '313', cls: 'Secondary road', surface: 'asphalt', osmWay: 999570800, distM: 369 } },
      weather: { wind10: 5, dir10: 250, tempC: 10, source: 'Typical conditions (template) – fetch live weather' },
      params: {},
    },
  },
  {
    id: 'mis-island-delivery', industry: 'heavy', drone: 'delivery-20',
    name: 'Island delivery – Svendborg → Skarø',
    place: 'South Funen archipelago, Denmark',
    blurb: '20 kg parcel from Svendborg harbour to the island of Skarø (10.7 km over water), lowered by winch at the harbour, and return – a single sortie with reserve.',
    plan: {
      type: 'delivery',
      route: [[55.0613346, 10.6152591], [55.0100085, 10.4723456]],
      routeLabel: 'Svendborg Havn → Skarø Havn',
      launchLabel: 'Svendborg Havn (harbour)',
      weather: { wind10: 6, dir10: 260, tempC: 12, source: 'Typical conditions (template) – fetch live weather' },
      params: {},
    },
  },
];
