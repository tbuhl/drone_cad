// LiftCAD component library — heavy-lift multirotor parts.
//
// Values come from manufacturer datasheets / product pages where available
// (see `url`). Fields listed in `est` are engineering estimates and are shown
// with an "est." marker in the UI. Prices are indicative US street prices (usd)
// and are converted per region in vendors.js. Always verify against the
// current manufacturer datasheet before purchase.

export const CATEGORIES = {
  motor:   { label: 'Motor / propulsion unit', short: 'Motor' },
  prop:    { label: 'Propeller',               short: 'Propeller' },
  esc:     { label: 'ESC',                     short: 'ESC' },
  battery: { label: 'Battery pack',            short: 'Battery' },
  arm:     { label: 'Arm tube (carbon)',       short: 'Arm tube' },
  plate:   { label: 'Center plate (carbon sheet)', short: 'Center plate' },
  gear:    { label: 'Landing gear',            short: 'Landing gear' },
  fc:      { label: 'Flight controller',       short: 'Flight ctrl.' },
  gps:     { label: 'GNSS / compass',          short: 'GNSS' },
  link:    { label: 'RC / telemetry link',     short: 'RC link' },
  power:   { label: 'Power module',            short: 'Power module' },
  equip:   { label: 'Mission equipment',       short: 'Equipment', multi: true },
};

/* =============================================================== MOTORS
   refV / refProp / maxThrustKg = datasheet max-thrust point used to calibrate
   the effective resistance of the motor model. kv: null → estimated.
   integrated: motor + ESC + prop sold as one system (massG includes all).   */
const motors = [
  // ---- Hobbywing XRotor integrated systems (motor + FOC ESC + folding prop)
  { id: 'hw-x6plus-g2', cat: 'motor', brand: 'Hobbywing', model: 'XRotor X6 Plus G2', integrated: true,
    kv: null, cells: [12, 14], refV: 46, refProp: 'hw-2480', maxThrustKg: 12.5, recThrustKg: [4, 6],
    massG: 748, maxCurrentA: 80, tubeOD: 30, propRange: [24, 24], usd: 230,
    url: 'https://www.hobbywing.com/en/products/x6-plus-g2', vendorSet: 'hobbywing', q: 'Hobbywing X6 Plus G2',
    est: ['maxCurrentA', 'usd', 'recThrustKg'], notes: '748 g incl. cables and MFP 24×8.0 props. 30 mm round tube mount.' },
  { id: 'hw-x8-g2', cat: 'motor', brand: 'Hobbywing', model: 'XRotor X8 G2', integrated: true,
    kv: null, cells: [12, 14], refV: 46, refProp: 'hw-3011', maxThrustKg: 17.5, recThrustKg: [5, 7.5],
    massG: 1095, maxCurrentA: 100, tubeOD: 40, propRange: [30, 30], usd: 330,
    url: 'https://www.hobbywing.com/en/products/xrotor-x8-g2', vendorSet: 'hobbywing', q: 'Hobbywing X8 G2',
    est: ['maxCurrentA', 'usd'], notes: '1095 g incl. 3011S folding props. Versions for 35 mm and 40 mm tubes.' },
  { id: 'hw-x9plus', cat: 'motor', brand: 'Hobbywing', model: 'XRotor X9 Plus', integrated: true,
    kv: null, cells: [12, 14], refV: 54, refProp: 'hw-3611', maxThrustKg: 27, recThrustKg: [11, 13],
    massG: 1760, maxCurrentA: 150, tubeOD: 40, propRange: [36, 36], usd: 520,
    url: 'https://www.hobbywing.com/en/products/xrotor-x9-plus112.html', vendorSet: 'hobbywing', q: 'Hobbywing X9 Plus',
    est: ['maxCurrentA', 'usd', 'tubeOD'], notes: 'Datasheet: 27 kg max @ 54 V, 7.4–8.1 g/W at recommended load.' },
  { id: 'hw-x11plus', cat: 'motor', brand: 'Hobbywing', model: 'XRotor X11 Plus', integrated: true,
    kv: null, cells: [12, 14], refV: 54, refProp: 'hw-4314', maxThrustKg: 37, recThrustKg: [15, 18],
    massG: 2400, maxCurrentA: 160, tubeOD: 50, propRange: [43, 43], usd: 820,
    url: 'https://hobbywing.com/en/products/xrotor-x11-plus270', vendorSet: 'hobbywing', q: 'Hobbywing X11 Plus',
    est: ['massG', 'maxCurrentA', 'usd', 'tubeOD'], notes: 'Datasheet: 37 kg max, 7.4–8.0 g/W at 15–18 kg/axis. Prop size per kit – verify.' },
  { id: 'hw-x13', cat: 'motor', brand: 'Hobbywing', model: 'XRotor X13 (18S)', integrated: true,
    kv: 45, cells: [18, 18], refV: 69, refProp: 'hw-5620', maxThrustKg: 53, recThrustKg: [25, 27],
    massG: 4400, maxCurrentA: 200, tubeOD: 50, propRange: [56, 56], usd: 1450,
    url: 'https://hobbywing.com/en/products/xrotorx13', vendorSet: 'hobbywing', q: 'Hobbywing X13 18S',
    est: ['massG', 'maxCurrentA', 'usd', 'tubeOD'], notes: 'User manual: 53 kg+ @ 69 V sea level, 56×20 prop, 45 KV.' },
  { id: 'hw-x13-g2', cat: 'motor', brand: 'Hobbywing', model: 'XRotor X13 G2', integrated: true,
    kv: null, cells: [18, 18], refV: 69, refProp: 'hw-5720', maxThrustKg: 60, recThrustKg: [24, 27],
    massG: 4500, maxCurrentA: 220, tubeOD: 50, propRange: [57, 57], usd: 1650,
    url: 'https://www.hobbywing.com/en/products/x13-g2', vendorSet: 'hobbywing', q: 'Hobbywing X13 G2',
    est: ['massG', 'maxCurrentA', 'usd', 'tubeOD', 'cells', 'refV'], notes: 'Datasheet: 60 kg max, 27 kg/axis recommended, 7.5 g/W. MFC 57×20 prop.' },

  // ---- T-Motor discrete motors (pair with ESC + prop)
  { id: 'tm-p60-kv170', cat: 'motor', brand: 'T-Motor', model: 'P60 KV170', integrated: false,
    kv: 170, cells: [12, 12], refV: 48, refProp: 'tm-22x66', maxThrustKg: 8.4, recThrustKg: [2.5, 3.5],
    massG: 375, maxCurrentA: 45, maxPowerW: 1800, propRange: [20, 24], usd: 180,
    url: 'https://store.tmotor.com/goods.php?id=420', vendorSet: 'tmotor', q: 'T-Motor P60 KV170',
    est: ['maxCurrentA', 'recThrustKg'], notes: '375 g incl. cables, 8.4 kg max thrust with 22×6.6" carbon prop.' },
  { id: 'tm-mn1005-kv90', cat: 'motor', brand: 'T-Motor', model: 'MN1005 V2.0 KV90 Antigravity', integrated: false,
    kv: 90, cells: [12, 12], refV: 47.4, refProp: 'tm-g30x105', maxThrustKg: 8.46, recThrustKg: [2.5, 3.5],
    massG: 282, maxCurrentA: 32, maxPowerW: 1300, propRange: [28, 32], usd: 340,
    url: 'https://store.tmotor.com/goods-906-Antigravity+MN1005+V20+KV90.html', vendorSet: 'tmotor', q: 'T-Motor MN1005 KV90',
    est: ['recThrustKg'], notes: 'High-efficiency endurance motor: up to 11.5 g/W at 3 kg. Not for heavy payload.' },
  { id: 'tm-p80iii-kv100', cat: 'motor', brand: 'T-Motor', model: 'P80 III KV100', integrated: false,
    kv: 100, cells: [14, 14], refV: 54, refProp: 'tm-g30x105', maxThrustKg: 16.2, recThrustKg: [5, 7],
    massG: 649, maxCurrentA: 70, maxPowerW: 3500, propRange: [28, 32], usd: 260,
    url: 'https://store.tmotor.com/goods.php?id=783', vendorSet: 'tmotor', q: 'T-Motor P80 III KV100',
    est: ['maxCurrentA', 'maxPowerW', 'recThrustKg'], notes: 'Agricultural-grade, IPX-rated. 30×10.5" recommended prop.' },
  { id: 'tm-p80iii-kv120', cat: 'motor', brand: 'T-Motor', model: 'P80 III KV120', integrated: false,
    kv: 120, cells: [12, 12], refV: 48, refProp: 'tm-g30x105', maxThrustKg: 18.3, recThrustKg: [5, 7],
    massG: 649, maxCurrentA: 85, maxPowerW: 3800, propRange: [28, 32], usd: 260,
    url: 'https://store.tmotor.com/product/P80-v3-pin-kv120-p-type.html', vendorSet: 'tmotor', q: 'T-Motor P80 III KV120',
    est: ['maxCurrentA', 'maxPowerW', 'recThrustKg'], notes: '649 g incl. cable, Ø91.6 × 43 mm.' },
  { id: 'tm-u13ii-kv130', cat: 'motor', brand: 'T-Motor', model: 'U13 II KV130', integrated: false,
    kv: 130, cells: [12, 12], refV: 48, refProp: 'tm-g32x11', maxThrustKg: 24, recThrustKg: [7, 10],
    massG: 1100, maxCurrentA: 110, maxPowerW: 5200, propRange: [30, 34], usd: 520,
    url: 'https://store.tmotor.com', vendorSet: 'tmotor', q: 'T-Motor U13 II KV130',
    est: ['maxThrustKg', 'massG', 'maxCurrentA', 'maxPowerW', 'recThrustKg', 'usd'], notes: 'Values indicative – check the current T-Motor datasheet.' },
  { id: 'tm-u15ii-kv80', cat: 'motor', brand: 'T-Motor', model: 'U15 II KV80', integrated: false,
    kv: 80, cells: [12, 12], refV: 48, refProp: 'tm-g40x131', maxThrustKg: 36, recThrustKg: [11, 14],
    massG: 1650, maxCurrentA: 150, maxPowerW: 7000, propRange: [36, 42], usd: 760,
    url: 'https://store.tmotor.com/goods-731-U15_KV80.html', vendorSet: 'tmotor', q: 'T-Motor U15 II KV80',
    est: ['maxThrustKg', 'massG', 'maxCurrentA', 'maxPowerW', 'recThrustKg'], notes: 'Heavy-lift 12S, 40" class props.' },
  { id: 'tm-u15xxl-kv29', cat: 'motor', brand: 'T-Motor', model: 'U15XXL KV29', integrated: false,
    kv: 29, cells: [24, 24], refV: 99, refProp: 'tm-ns62x24', maxThrustKg: 102, recThrustKg: [35, 37],
    massG: 5400, maxCurrentA: 280, maxPowerW: 25000, propRange: [57, 62], usd: 2900,
    url: 'https://store.tmotor.com/goods.php?id=891', vendorSet: 'tmotor', q: 'T-Motor U15XXL KV29',
    est: ['massG', 'maxCurrentA', 'maxPowerW', 'usd'], notes: '102 kg max thrust, 35–37 kg/motor recommended. NS57×22 / NS62×24 props, VL300A ESC. 1.45–1.57 m rotor class.' },

  // ---- Hobbywing 60"+ class integrated systems
  { id: 'hw-x15', cat: 'motor', brand: 'Hobbywing', model: 'XRotor X15 (18S)', integrated: true,
    kv: 45, cells: [18, 18], refV: 69, refProp: 'hw-6324', maxThrustKg: 72, recThrustKg: [32.5, 37.5],
    massG: 5908, maxCurrentA: 300, tubeOD: 60, propRange: [63, 63], usd: 1900,
    url: 'https://www.hobbywing.com/en/products/xrotorx15', vendorSet: 'hobbywing', q: 'Hobbywing X15',
    est: ['usd'], notes: 'Datasheet: 72 kg max @ 69 V, 32.5–37.5 kg/rotor recommended, 8.2–7.6 g/W, 300 A max, 4.4 kW rated. 5908 g incl. MFP 63×24 prop. Ø60 mm tube.' },
  { id: 'hw-x15-g2', cat: 'motor', brand: 'Hobbywing', model: 'XRotor X15 G2', integrated: true,
    kv: null, cells: [18, 18], refV: 69, refProp: 'hw-6324', maxThrustKg: 82, recThrustKg: [35, 40],
    massG: 6000, maxCurrentA: 320, tubeOD: 60, propRange: [63, 63], usd: 2200,
    url: 'https://www.hobbywing.com/en/products/xrotorx15', vendorSet: 'hobbywing', q: 'Hobbywing X15 G2',
    est: ['massG', 'maxCurrentA', 'usd', 'cells', 'refV'], notes: 'Datasheet: 82 kg max, 37.5 kg/rotor recommended, ~8 g/W.' },

  // ---- Hobbywing coaxial units: ONE item = one rotor of a coaxial pair (pairUnit).
  // Datasheet thrust is per axis (pair); per-rotor value = pair / 2 / 0.86 coaxial factor.
  { id: 'hw-h15md-18s', cat: 'motor', brand: 'Hobbywing', model: 'H15MD coaxial (18S, 45 KV)', integrated: true, pairUnit: true,
    kv: 45, cells: [18, 18], refV: 69, refProp: 'hw-6423', maxThrustKg: 84.3, recThrustKg: [30, 35],
    massG: 5934, maxCurrentA: 260, tubeOD: 80, propRange: [64, 64], usd: 3200,
    url: 'https://www.hobbywing.com/en/products/h15md', vendorSet: 'hobbywing', q: 'Hobbywing H15MD',
    est: ['usd', 'maxCurrentA'], notes: 'Coaxial pair: 145 kg max / 60 kg recommended per axis, 7.4 g/W. 9.8 kg + 2× MSC 64×23 (1034 g). Ø80 mm tube. Price is per pair.' },
  { id: 'hw-h15md-plus', cat: 'motor', brand: 'Hobbywing', model: 'H15MD Plus coaxial (24–28S, 31 KV)', integrated: true, pairUnit: true,
    kv: 31, cells: [24, 28], refV: 92, refProp: 'hw-7321', maxThrustKg: 113.4, recThrustKg: [40, 47],
    massG: 6300, maxCurrentA: 320, tubeOD: 80, propRange: [73, 73], usd: 4600,
    url: 'https://www.hobbywing.com/en/products/h15-plus', vendorSet: 'hobbywing', q: 'Hobbywing H15MD Plus',
    est: ['usd', 'maxCurrentA', 'refV'], notes: 'Coaxial pair: 195 kg max / 80 kg recommended per axis, 7.5 g/W, 15.2 kW rated. 12.6 kg incl. MSC 73×21 props. 8-axis: > 320 kg MTOW. Price is per pair.' },

  // ---- MAD Components manned-class motors (discrete, pair with AMPX ESC)
  { id: 'mad-m40c30-43', cat: 'motor', brand: 'MAD', model: 'M40C30 PRO IPE 43KV', integrated: false,
    kv: 43, cells: [24, 24], refV: 96, refProp: 'mj-48x164', maxThrustKg: 70, recThrustKg: [20, 30],
    massG: 2700, maxCurrentA: 160, maxPowerW: 14000, propRange: [43, 48], usd: 850, vendorSet: 'mad', q: 'MAD M40C30 PRO',
    est: ['massG', 'maxCurrentA', 'maxPowerW', 'usd', 'refV'], notes: '70 kg max thrust, 47" class props, 24S. Suited to ~100 kg AUW quads.' },
  { id: 'mad-m50c35-40', cat: 'motor', brand: 'MAD', model: 'M50C35 PRO EEE 40KV', integrated: false,
    kv: 40, cells: [12, 24], refV: 96, refProp: 'mj-60x21', maxThrustKg: 92.6, recThrustKg: [30, 40],
    massG: 4205, maxCurrentA: 280, maxPowerW: 25000, propRange: [57, 63], usd: 1199,
    url: 'https://mad-motor.com/products/mad-components-m50c35-pro-eee', vendorSet: 'mad', q: 'MAD M50C35 PRO EEE',
    est: ['maxCurrentA', 'refV'], notes: '92.6 kgf peak, 30–40 kg/axis payload class, 25 kW. MAD recommends 57×19 / 60×20 props and AMPX 200–300 A (12–24S).' },

  // ---- EMRAX axial-flux motors (Slovenia, EU). Datasheet electrical data are used
  // directly (KV per V DC, phase resistance, torque limits). Combined-cooled (CC)
  // variants: continuous torque needs liquid cooling + airflow. Needs an FOC inverter.
  { id: 'emrax-188-mv', cat: 'motor', brand: 'EMRAX', model: '188 MV (combined cooled)', integrated: false,
    kv: 29.58, phaseRmOhm: 6.31, cells: [24, 110], designCells: 96, refV: 355, refProp: 'mj-48x164',
    maxTorqueNm: 100, contTorqueNm: 48, maxRpm: 8000, maxCurrentA: 310, maxPowerW: 60000, cooling: 'liquid',
    massG: 7600, propRange: [40, 60], usd: 3900,
    url: 'https://emrax.com/wp-content/uploads/2025/03/EMRAX-188_datasheet_v1.7.pdf', vendorSet: 'emrax', q: 'EMRAX 188',
    est: ['usd'], notes: 'Datasheet v1.7: 60 kW peak, 100 Nm peak / 48 Nm cont. (CC), Kv 29.58 rpm/V, R 6.31 mΩ, 7.6 kg. EMRAX announced the current range will gradually be replaced.' },
  { id: 'emrax-208-mv', cat: 'motor', brand: 'EMRAX', model: '208 MV (combined cooled)', integrated: false,
    kv: 25.02, phaseRmOhm: 5.54, cells: [24, 110], designCells: 96, refV: 355, refProp: 'mj-60x21',
    maxTorqueNm: 150, contTorqueNm: 83, maxRpm: 7000, maxCurrentA: 400, maxPowerW: 86000, cooling: 'liquid',
    massG: 10000, propRange: [48, 70], usd: 4700,
    url: 'https://emrax.com/wp-content/uploads/2025/03/EMRAX-208_datasheet_v1.7.pdf', vendorSet: 'emrax', q: 'EMRAX 208',
    est: ['usd'], notes: 'Datasheet v1.7: 86 kW peak, 150 Nm peak / 83 Nm cont. (CC), Kv 25.02 rpm/V, R 5.54 mΩ, 10.0 kg.' },
  { id: 'emrax-228-mv', cat: 'motor', brand: 'EMRAX', model: '228 MV (combined cooled)', integrated: false,
    kv: 15.53, phaseRmOhm: 6.95, cells: [24, 160], designCells: 108, refV: 400, refProp: 'mj-70x24',
    maxTorqueNm: 220, contTorqueNm: 130, maxRpm: 6500, maxCurrentA: 360, maxPowerW: 124000, cooling: 'liquid',
    massG: 13200, propRange: [60, 80], usd: 5500,
    url: 'https://emrax.com/wp-content/uploads/2025/03/EMRAX-228_datasheet_v1.7.pdf', vendorSet: 'emrax', q: 'EMRAX 228',
    est: ['usd'], notes: 'Datasheet v1.7: 124 kW peak, 220 Nm peak / 130 Nm cont. (CC), Kv 15.53 rpm/V, R 6.95 mΩ, 13.2 kg.' },
  { id: 'emrax-228-hv', cat: 'motor', brand: 'EMRAX', model: '228 HV (combined cooled)', integrated: false,
    kv: 10.14, phaseRmOhm: 16.09, driveRmOhm: 6, cells: [48, 196], designCells: 168, refV: 620, refProp: 'mj-80x28',
    maxTorqueNm: 220, contTorqueNm: 130, maxRpm: 6500, maxCurrentA: 235, maxPowerW: 104000, cooling: 'liquid',
    massG: 13200, propRange: [70, 80], usd: 5600,
    url: 'https://emrax.com/wp-content/uploads/2025/03/EMRAX-228_datasheet_v1.7.pdf', vendorSet: 'emrax', q: 'EMRAX 228',
    est: ['usd'], notes: 'Datasheet v1.7: 220 Nm peak / 130 Nm cont. (CC), Kv 10.14 rpm/V, R 16.09 mΩ, 235 A peak. For ~600–800 V packs: lowest current.' },
];

/* ============================================================ PROPELLERS
   Price per blade-set (one prop). fm = figure of merit used by the model.   */
const props = [
  { id: 'hw-2480', cat: 'prop', brand: 'Hobbywing', model: 'MFP 24×8.0 folding (X6 Plus)', diaIn: 24, pitchIn: 8, fm: 0.78, massG: 75, integratedWith: ['hw-x6plus-g2'], usd: 0, vendorSet: 'hobbywing', est: ['massG'] },
  { id: 'hw-3011', cat: 'prop', brand: 'Hobbywing', model: '3011S folding (X8 G2)', diaIn: 30, pitchIn: 11, fm: 0.78, massG: 120, integratedWith: ['hw-x8-g2'], usd: 0, vendorSet: 'hobbywing', est: ['massG'] },
  { id: 'hw-3611', cat: 'prop', brand: 'Hobbywing', model: '3611 folding (X9 Plus)', diaIn: 36, pitchIn: 11, fm: 0.78, massG: 170, integratedWith: ['hw-x9plus'], usd: 0, vendorSet: 'hobbywing', est: ['massG'] },
  { id: 'hw-4314', cat: 'prop', brand: 'Hobbywing', model: '43×14 folding (X11 Plus)', diaIn: 43, pitchIn: 14, fm: 0.78, massG: 260, integratedWith: ['hw-x11plus'], usd: 0, vendorSet: 'hobbywing', est: ['massG', 'diaIn', 'pitchIn'] },
  { id: 'hw-5620', cat: 'prop', brand: 'Hobbywing', model: 'MFP 56×20 folding (X13)', diaIn: 56, pitchIn: 20, fm: 0.78, massG: 811, integratedWith: ['hw-x13'], usd: 0, vendorSet: 'hobbywing' },
  { id: 'hw-5720', cat: 'prop', brand: 'Hobbywing', model: 'MFC 57×20 folding (X13 G2)', diaIn: 57, pitchIn: 20, fm: 0.78, massG: 805, integratedWith: ['hw-x13-g2'], usd: 0, vendorSet: 'hobbywing' },

  { id: 'hw-6324', cat: 'prop', brand: 'Hobbywing', model: 'MFP 63×24 folding (X15)', diaIn: 63, pitchIn: 24, fm: 0.78, massG: 956, integratedWith: ['hw-x15', 'hw-x15-g2'], usd: 0, vendorSet: 'hobbywing' },
  { id: 'hw-6423', cat: 'prop', brand: 'Hobbywing', model: 'MSC 64×23 (H15MD)', diaIn: 64, pitchIn: 23, fm: 0.78, massG: 1034, integratedWith: ['hw-h15md-18s'], usd: 0, vendorSet: 'hobbywing' },
  { id: 'hw-7321', cat: 'prop', brand: 'Hobbywing', model: 'MSC 73×21 (H15MD Plus)', diaIn: 73, pitchIn: 21, fm: 0.78, massG: 1315, integratedWith: ['hw-h15md-plus'], usd: 0, vendorSet: 'hobbywing' },

  // ---- Mejzlik (Czech Republic, EU) multicopter props. poly = manufacturer static
  // performance fits: Thrust[N] and Torque[Nm] as a·rpm² + b·rpm + c (datasheet Rev 3.0).
  { id: 'mj-40x133', cat: 'prop', brand: 'Mejzlik', model: '40×13.3 2B MC', diaIn: 40, pitchIn: 13.3, massG: 191, maxThrustKg: 62.6, rpmLimit: 4500,
    poly: { T: [3.407e-5, -1.975e-2, 14.17], Q: [1.965e-6, -2.170e-3, 1.770] }, usd: 230, vendorSet: 'mejzlik', q: 'Mejzlik 40x13.3 2B MC',
    url: 'https://www.mejzlik.eu/files/40x133-2b-mc-datasheet.pdf', est: ['usd'], notes: 'PN 2401332/2401333. 62.6 kgf max, hover limit 4500 rpm (tip speed).' },
  { id: 'mj-48x164', cat: 'prop', brand: 'Mejzlik', model: '48×16.4 2B MC D-Box', diaIn: 48, pitchIn: 16.4, massG: 474, maxThrustKg: 89.2, rpmLimit: 3700,
    poly: { T: [7.532e-5, -5.236e-2, 38.63], Q: [4.786e-6, -4.180e-3, 3.031] }, usd: 400, vendorSet: 'mejzlik', q: 'Mejzlik 48x16.4 2B MC D-Box',
    url: 'https://www.mejzlik.eu/files/48x164-2b-mc-d-box-datasheet.pdf', est: ['usd'], notes: 'PN 24816404/24816405. 89.2 kgf max, limit 3700 rpm.' },
  { id: 'mj-60x21', cat: 'prop', brand: 'Mejzlik', model: '60×21 2B MC D-Box', diaIn: 60, pitchIn: 21, massG: 1042, maxThrustKg: 142.6, rpmLimit: 3000,
    poly: { T: [1.810e-4, -9.637e-2, 59.88], Q: [1.510e-5, -1.237e-2, 8.014] }, usd: 780, vendorSet: 'mejzlik', q: 'Mejzlik 60x21 2B MC D-Box',
    url: 'https://www.mejzlik.eu/files/60x21-2b-mc-d-box-datasheet.pdf', est: ['usd'], notes: 'PN 26000212/26000213. 142.6 kgf max, limit 3000 rpm.' },
  { id: 'mj-70x24', cat: 'prop', brand: 'Mejzlik', model: '70×24 2B MC D-Box', diaIn: 70, pitchIn: 24, massG: 1452, maxThrustKg: 183.6, rpmLimit: 2500,
    poly: { T: [3.461e-4, -1.908e-1, 115.8], Q: [3.448e-5, -2.932e-2, 18.19] }, usd: 1150, vendorSet: 'mejzlik', q: 'Mejzlik 70x24 2B MC D-Box',
    url: 'https://www.mejzlik.eu/files/70x24-2b-mc-d-box-datasheet.pdf', est: ['usd'], notes: 'PN 27002404/27002403. 183.6 kgf max, limit 2500 rpm.' },
  { id: 'mj-80x28', cat: 'prop', brand: 'Mejzlik', model: '80×28 2B MC 1.5', diaIn: 80, pitchIn: 28, massG: 1739, maxThrustKg: 244.8, rpmLimit: 2200, restrictRpm: [1430, 1590],
    poly: { T: [5.564e-4, -1.641e-1, 70.55], Q: [6.975e-5, -5.366e-2, 30.40] }, usd: 1650, vendorSet: 'mejzlik', q: 'Mejzlik 80x28 2B MC',
    url: 'https://www.mejzlik.eu/files/80x28-2b-mc-15-datasheet.pdf', est: ['usd'], notes: 'PN 28002804/28002805. 244.8 kgf max, limit 2200 rpm. Avoid long-term operation at 1430–1590 rpm (blade-pass resonance, FEA).' },

  { id: 'tm-22x66', cat: 'prop', brand: 'T-Motor', model: '22×6.6" carbon (P-series)', diaIn: 22, pitchIn: 6.6, fm: 0.73, massG: 55, usd: 45, vendorSet: 'tmotor', q: 'T-Motor 22x6.6 carbon propeller', est: ['massG', 'usd'] },
  { id: 'tm-g28x92', cat: 'prop', brand: 'T-Motor', model: 'G28×9.2 carbon', diaIn: 28, pitchIn: 9.2, fm: 0.75, massG: 85, usd: 75, vendorSet: 'tmotor', q: 'T-Motor G28x9.2 propeller', est: ['massG', 'usd'] },
  { id: 'tm-g30x105', cat: 'prop', brand: 'T-Motor', model: 'G30×10.5 carbon', diaIn: 30, pitchIn: 10.5, fm: 0.76, massG: 100, usd: 90, vendorSet: 'tmotor', q: 'T-Motor G30x10.5 propeller', est: ['massG', 'usd'] },
  { id: 'tm-g32x11', cat: 'prop', brand: 'T-Motor', model: 'G32×11 carbon', diaIn: 32, pitchIn: 11, fm: 0.76, massG: 120, usd: 105, vendorSet: 'tmotor', q: 'T-Motor G32x11 propeller', est: ['massG', 'usd'] },
  { id: 'tm-g40x131', cat: 'prop', brand: 'T-Motor', model: 'G40×13.1 carbon', diaIn: 40, pitchIn: 13.1, fm: 0.77, massG: 210, usd: 190, vendorSet: 'tmotor', q: 'T-Motor G40x13.1 propeller', est: ['massG', 'usd'] },
  { id: 'tm-ns57x22', cat: 'prop', brand: 'T-Motor', model: 'NS57×22 carbon', diaIn: 57, pitchIn: 22, fm: 0.78, massG: 900, usd: 750, vendorSet: 'tmotor', q: 'T-Motor NS57x22 propeller', est: ['massG', 'usd'] },
  { id: 'tm-ns62x24', cat: 'prop', brand: 'T-Motor', model: 'NS62×24 carbon', diaIn: 62, pitchIn: 24, fm: 0.78, massG: 1100, usd: 900, vendorSet: 'tmotor', q: 'T-Motor NS62x24 propeller', est: ['massG', 'usd'] },
];

/* =================================================================== ESCs */
const escs = [
  { id: 'tm-flame60-12s', cat: 'esc', brand: 'T-Motor', model: 'FLAME 60A 12S', contA: 60, cells: [6, 12], massG: 75, usd: 95, vendorSet: 'tmotor', est: ['massG'] },
  { id: 'tm-alpha80-12s', cat: 'esc', brand: 'T-Motor', model: 'ALPHA 80A 12S (FOC)', contA: 80, cells: [12, 12], massG: 135, usd: 160, vendorSet: 'tmotor', est: ['massG'] },
  { id: 'tm-flame100-14s', cat: 'esc', brand: 'T-Motor', model: 'FLAME 100A 14S', contA: 100, cells: [6, 14], massG: 115, usd: 165, vendorSet: 'tmotor', est: ['massG'] },
  { id: 'hw-xrotorpro-80hv', cat: 'esc', brand: 'Hobbywing', model: 'XRotor Pro 80A HV', contA: 80, cells: [6, 14], massG: 120, usd: 120, vendorSet: 'hobbywing', est: ['massG'] },
  { id: 'tm-flame180-14s', cat: 'esc', brand: 'T-Motor', model: 'FLAME 180A 14S', contA: 180, cells: [12, 14], massG: 320, usd: 310, vendorSet: 'tmotor', est: ['massG', 'cells'] },
  { id: 'mad-ampx-200-24s', cat: 'esc', brand: 'MAD', model: 'AMPX 200A (12–24S) HV', contA: 200, cells: [12, 24], massG: 580, usd: 1190, vendorSet: 'mad', q: 'MAD AMPX 200A 24S', est: ['massG'] },
  { id: 'mad-ampx-300-24s', cat: 'esc', brand: 'MAD', model: 'AMPX 300A (12–24S) HV', contA: 300, cells: [12, 24], massG: 850, usd: 1600, vendorSet: 'mad', q: 'MAD AMPX 300A 24S', est: ['massG', 'usd'] },
  { id: 'hw-h200a-24s', cat: 'esc', brand: 'Hobbywing', model: 'XRotor Pro H200A 24S FOC', contA: 200, cells: [12, 24], massG: 650, usd: 600, vendorSet: 'hobbywing', q: 'Hobbywing XRotor Pro H200A 24S', url: 'https://www.hobbywing.com/en/products/xrotor-pro-h200a-24s-foc', est: ['massG', 'usd', 'cells'] },

  // ---- HV FOC inverters (from the EMRAX recommended-controller list v1.4, Apr 2026).
  // contA / peakA in A rms; cells from the peak DC voltage (4.2 V/cell). Liquid cooled.
  { id: 'nx-w90', cat: 'esc', brand: 'NX Technologies', model: 'W90 inverter (450 V)', contA: 280, peakA: 410, cells: [24, 106], massG: 3100, cooling: 'liquid', usd: 3800, vendors: { eu: ['nxtech', 'gshop_eu'], na: ['nxtech', 'gshop_na'], asia: ['nxtech'] }, q: 'NX Technologies W90 inverter', est: ['usd'] },
  { id: 'emsiso-h20b-470', cat: 'esc', brand: 'Emsiso', model: 'emDrive H20B (470 V)', contA: 210, peakA: 400, cells: [24, 111], massG: 7300, cooling: 'liquid', usd: 5200, vendors: { eu: ['emsiso', 'gshop_eu'], na: ['emsiso', 'gshop_na'], asia: ['emsiso'] }, q: 'Emsiso emDrive H20B', est: ['usd'] },
  { id: 'cascadia-cm200dx', cat: 'esc', brand: 'Cascadia Motion', model: 'CM200DX (480 V)', contA: 300, peakA: 740, cells: [24, 114], massG: 6750, cooling: 'liquid', usd: 6500, vendors: { eu: ['cascadia', 'gshop_eu'], na: ['cascadia', 'gshop_na'], asia: ['cascadia'] }, q: 'Cascadia Motion CM200DX', est: ['usd'] },
  { id: 'dti-hv550', cat: 'esc', brand: 'DTI', model: 'HV-550 inverter (800 V)', contA: 365, peakA: 390, cells: [48, 190], massG: 6800, cooling: 'liquid', usd: 3600, vendors: { eu: ['dti', 'gshop_eu'], na: ['dti', 'gshop_na'], asia: ['dti'] }, q: 'DTI HV-550 inverter', est: ['usd'] },
  { id: 'nx-e8160', cat: 'esc', brand: 'NX Technologies', model: 'E8160 inverter (850 V)', contA: 300, peakA: 350, cells: [48, 202], massG: 4500, cooling: 'liquid', usd: 4800, vendors: { eu: ['nxtech', 'gshop_eu'], na: ['nxtech', 'gshop_na'], asia: ['nxtech'] }, q: 'NX Technologies E8160 inverter', est: ['usd'] },
  { id: 'unitek-700-160', cat: 'esc', brand: 'Unitek', model: 'Bamocar 700-160 (700 V)', contA: 80, peakA: 120, cells: [48, 166], massG: 3500, cooling: 'liquid', usd: 3200, vendors: { eu: ['unitek', 'gshop_eu'], na: ['unitek', 'gshop_na'], asia: ['unitek'] }, q: 'Unitek Bamocar 700-160', est: ['usd'] },
  { id: 'tm-vl300a', cat: 'esc', brand: 'T-Motor', model: 'VL300A HV (U15XXL)', contA: 300, cells: [18, 26], massG: 1100, usd: 950, vendorSet: 'tmotor', q: 'T-Motor VL300A ESC', est: ['massG', 'cells', 'usd'], notes: 'Recommended pairing for U15XXL.' },
];

/* =============================================================== BATTERIES
   S = series cells, capAh, cRate continuous, irMohm = pack internal resistance. */
const batteries = [
  { id: 'tattu-6s-10000-25c', cat: 'battery', brand: 'Tattu', model: '6S 10000 mAh 25C', chem: 'lipo', S: 6, capAh: 10, cRate: 25, irMohm: 8, massG: 1371, usd: 200, vendorSet: 'tattu', q: 'Tattu 10000mAh 6S 25C', est: ['irMohm'], notes: 'Typical buffer pack for hybrid / fuel-cell / tethered drones (stack 2× for 12S).' },
  { id: 'tattu-6s-16000-15c', cat: 'battery', brand: 'Tattu', model: '6S 16000 mAh 15C', chem: 'lipo', S: 6, capAh: 16, cRate: 15, irMohm: 9, massG: 1960, usd: 290, vendorSet: 'tattu', q: 'Tattu 16000mAh 6S 15C', est: ['irMohm', 'massG'] },
  { id: 'tattu-6s-22000-25c', cat: 'battery', brand: 'Tattu', model: '6S 22000 mAh 25C', chem: 'lipo', S: 6, capAh: 22, cRate: 25, irMohm: 7, massG: 2600, usd: 420, vendorSet: 'tattu', q: 'Tattu 22000mAh 6S 25C', est: ['irMohm', 'massG'] },
  { id: 'tattu-12s-16000-15c', cat: 'battery', brand: 'Tattu', model: 'Plus 12S 16000 mAh 15C', chem: 'lipo', S: 12, capAh: 16, cRate: 15, irMohm: 20, massG: 4300, usd: 820, vendorSet: 'tattu', q: 'Tattu Plus 16000mAh 12S', est: ['irMohm', 'massG', 'usd'] },
  { id: 'tattu-12s-22000-25c', cat: 'battery', brand: 'Tattu', model: 'Pro 12S 22000 mAh 25C', chem: 'lipo', S: 12, capAh: 22, cRate: 25, irMohm: 15, massG: 6058, usd: 1100,
    url: 'https://gensace.de/products/tattu-pro-22000mah-44-4v-25c-12s1p-lipo-battery-pack-with-as150u-plug', vendorSet: 'tattu', q: 'Tattu Pro 22000mAh 12S 25C', est: ['usd'], notes: 'Smart pack, AS150U. IR ≤ 15 mΩ, 6058 g.' },
  { id: 'tattu-14s-22000-25c', cat: 'battery', brand: 'Tattu', model: 'Pro 14S 22000 mAh 25C', chem: 'lipo', S: 14, capAh: 22, cRate: 25, irMohm: 18, massG: 7200, usd: 1350,
    url: 'https://genstattu.com/tattu-pro-22000mah-51-8v-25c-14s-1p-lipo-smart-battery-pack-with-as150u-f-plug/', vendorSet: 'tattu', q: 'Tattu Pro 22000mAh 14S 25C', est: ['irMohm', 'usd'] },
  { id: 'tattu-12s-30000-ss', cat: 'battery', brand: 'Tattu', model: 'Semi-solid 12S 30000 mAh 10C', chem: 'semisolid', S: 12, capAh: 30, cRate: 10, irMohm: 18, massG: 4800, usd: 1650, vendorSet: 'tattu', q: 'Tattu semi-solid 12S 30000mAh', est: ['irMohm', 'massG', 'usd', 'cRate'], notes: 'High energy density (~280 Wh/kg). Lower C-rate: check peak current.' },
  { id: 'liion-12s6p-p45b', cat: 'battery', brand: 'Custom', model: 'Li-ion 12S6P Molicel P45B', chem: 'liion', S: 12, capAh: 27, cRate: 8, irMohm: 30, massG: 5650, usd: 650, vendorSet: 'liion', q: 'Molicel P45B 21700', est: ['irMohm', 'massG', 'usd'], notes: 'DIY/assembled pack from 72× 21700 cells. ~205 Wh/kg. Needs BMS/spot-welding.' },
  { id: 'liion-24s3p-p45b', cat: 'battery', brand: 'Custom', model: 'Li-ion HV buffer module 24S3P Molicel P45B', chem: 'liion', S: 24, capAh: 13.5, cRate: 10, irMohm: 140, massG: 5800, usd: 700, vendorSet: 'liion', q: 'Molicel P45B 21700', est: ['irMohm', 'massG', 'usd'], notes: 'Small HV buffer (72× 21700, 1.2 kWh) for hybrid buses: stack 4–8 in series. Needs BMS, contactors, pre-charge.' },
  { id: 'liion-24s10p-p45b', cat: 'battery', brand: 'Custom', model: 'Li-ion HV module 24S10P Molicel P45B', chem: 'liion', S: 24, capAh: 45, cRate: 10, irMohm: 36, massG: 18800, usd: 2400, vendorSet: 'liion', q: 'Molicel P45B 21700', est: ['irMohm', 'massG', 'usd'], notes: 'Stackable module (240× 21700 cells, 3.9 kWh, ~207 Wh/kg). Stack 4–8 in series for a 350–700 V bus. Needs BMS, contactors, pre-charge.' },
  { id: 'liion-24s16p-p45b', cat: 'battery', brand: 'Custom', model: 'Li-ion HV module 24S16P Molicel P45B', chem: 'liion', S: 24, capAh: 72, cRate: 10, irMohm: 24, massG: 30100, usd: 3700, vendorSet: 'liion', q: 'Molicel P45B 21700', est: ['irMohm', 'massG', 'usd'], notes: 'Stackable module (384× 21700 cells, 6.2 kWh). Stack in series for a 350–700 V bus.' },
  { id: 'lipo-24s2p-22000-mod', cat: 'battery', brand: 'Custom', model: 'LiPo HV module 24S2P 44 Ah 25C (Tattu-class 22 Ah cells)', chem: 'lipo', S: 24, capAh: 44, cRate: 25, irMohm: 16, massG: 25500, usd: 4600, vendorSet: 'tattu', q: 'Tattu 22000mAh 25C high voltage battery module', est: ['irMohm', 'massG', 'usd'], notes: 'Assembled module equivalent to 4× Tattu Pro 12S 22 Ah (2S2P of packs) in one enclosure: 3.9 kWh, ~153 Wh/kg, 1100 A. Stack 4–7 in series for a 350–620 V bus. Needs BMS, contactors, pre-charge.' },
  { id: 'ss-24s3p-30000-mod', cat: 'battery', brand: 'Custom', model: 'Semi-solid HV module 24S3P 90 Ah 10C (Tattu-class 30 Ah cells)', chem: 'semisolid', S: 24, capAh: 90, cRate: 10, irMohm: 13, massG: 30500, usd: 10400, vendorSet: 'tattu', q: 'Tattu semi-solid state battery 30000mAh high voltage', est: ['irMohm', 'massG', 'usd', 'cRate'], notes: 'Assembled module equivalent to 6× Tattu semi-solid 12S 30 Ah in one enclosure: 8 kWh, ~262 Wh/kg, 900 A. Stack 4–7 in series. Needs BMS, contactors, pre-charge.' },
  { id: 'liion-14s8p-p45b', cat: 'battery', brand: 'Custom', model: 'Li-ion 14S8P Molicel P45B', chem: 'liion', S: 14, capAh: 36, cRate: 8, irMohm: 26, massG: 8780, usd: 980, vendorSet: 'liion', q: 'Molicel P45B 21700', est: ['irMohm', 'massG', 'usd'], notes: 'DIY/assembled pack from 112× 21700 cells. ~207 Wh/kg.' },
];

/* =========================================================== ARM TUBES
   Carbon tubes. shape: 'square' (outer b × b, wall t) | 'round' (OD, ID).
   material: rw = roll-wrapped (0/90 + UD), pul = pultruded UD.            */
const MAT = {
  rw:  { name: 'Roll-wrapped carbon', E: 70e9,  sigma: 550e6, tau: 60e6, rho: 1550 },
  pul: { name: 'Pultruded UD carbon', E: 125e9, sigma: 1100e6, tau: 45e6, rho: 1580 },
};
export const MATERIALS = MAT;

const tubes = [
  { id: 'sq-20x2-rw',  shape: 'square', b: 20, t: 2.0, mat: 'rw',  usdPerM: 28 },
  { id: 'sq-25x2-rw',  shape: 'square', b: 25, t: 2.0, mat: 'rw',  usdPerM: 38 },
  { id: 'sq-30x2-rw',  shape: 'square', b: 30, t: 2.0, mat: 'rw',  usdPerM: 52 },
  { id: 'sq-30x30-pul', shape: 'square', b: 30, t: 2.5, mat: 'pul', usdPerM: 145, vendors: { eu: ['castro', 'rg', 'gshop_eu'] }, model: 'Square 30×30 pultruded (Ø25 bore)', innerRound: 25 },
  { id: 'sq-35x2-rw',  shape: 'square', b: 35, t: 2.0, mat: 'rw',  usdPerM: 65 },
  { id: 'sq-40x25-rw', shape: 'square', b: 40, t: 2.5, mat: 'rw',  usdPerM: 90 },
  { id: 'sq-50x3-rw',  shape: 'square', b: 50, t: 3.0, mat: 'rw',  usdPerM: 140 },
  { id: 'sq-60x3-rw',  shape: 'square', b: 60, t: 3.0, mat: 'rw',  usdPerM: 195 },
  { id: 'rd-25x23-rw', shape: 'round', od: 25, id_: 23, mat: 'rw', usdPerM: 30 },
  { id: 'rd-30x27-rw', shape: 'round', od: 30, id_: 27, mat: 'rw', usdPerM: 42, url: 'https://www.easycomposites.eu/30mm-roll-wrapped-carbon-fibre-tube-metric' },
  { id: 'rd-35x32-rw', shape: 'round', od: 35, id_: 32, mat: 'rw', usdPerM: 52, url: 'https://www.easycomposites.eu/35mm-roll-wrapped-carbon-fibre-tube-metric' },
  { id: 'rd-40x37-rw', shape: 'round', od: 40, id_: 37, mat: 'rw', usdPerM: 62, url: 'https://www.easycomposites.eu/40mm-roll-wrapped-carbon-fibre-tube-metric' },
  { id: 'rd-40x36-rw', shape: 'round', od: 40, id_: 36, mat: 'rw', usdPerM: 78 },
  { id: 'rd-50x46-rw', shape: 'round', od: 50, id_: 46, mat: 'rw', usdPerM: 110 },
  { id: 'rd-60x55-rw', shape: 'round', od: 60, id_: 55, mat: 'rw', usdPerM: 165 },
  { id: 'rd-70x64-rw', shape: 'round', od: 70, id_: 64, mat: 'rw', usdPerM: 210 },
  { id: 'rd-80x74-rw', shape: 'round', od: 80, id_: 74, mat: 'rw', usdPerM: 260 },
  { id: 'rd-80x70-rw', shape: 'round', od: 80, id_: 70, mat: 'rw', usdPerM: 340 },
  { id: 'rd-100x92-rw', shape: 'round', od: 100, id_: 92, mat: 'rw', usdPerM: 420 },
  { id: 'rd-120x110-rw', shape: 'round', od: 120, id_: 110, mat: 'rw', usdPerM: 560 },
  { id: 'rd-150x138-rw', shape: 'round', od: 150, id_: 138, mat: 'rw', usdPerM: 780 },
  { id: 'sq-80x4-rw',  shape: 'square', b: 80, t: 4.0, mat: 'rw',  usdPerM: 360 },
  { id: 'sq-100x5-rw', shape: 'square', b: 100, t: 5.0, mat: 'rw', usdPerM: 520 },
].map((t) => {
  const m = MAT[t.mat];
  const sec = tubeSection(t);
  const name = t.model || (t.shape === 'square'
    ? `Square ${t.b}×${t.b}×${t.t} mm ${t.mat === 'rw' ? 'roll-wrapped' : 'pultruded'}`
    : `Round Ø${t.od}/${t.id_} mm ${t.mat === 'rw' ? 'roll-wrapped' : 'pultruded'}`);
  return {
    ...t, cat: 'arm', brand: 'Carbon tube', model: name, vendorSet: 'carbon',
    q: t.shape === 'square' ? `carbon fibre square tube ${t.b}x${t.b}mm` : `carbon fibre tube ${t.od}mm x ${t.id_}mm`,
    material: m.name, ...sec, gPerM: sec.A * m.rho * 1000, est: ['usdPerM'],
  };
});

// Section properties (SI). Square: thin-walled closed box. Round: annulus.
export function tubeSection(t) {
  if (t.shape === 'square') {
    const b = t.b / 1000, bi = (t.b - 2 * t.t) / 1000;
    let A = b * b - bi * bi, I = (b ** 4 - bi ** 4) / 12;
    if (t.innerRound) { const d = t.innerRound / 1000; A = b * b - Math.PI * d * d / 4; I = b ** 4 / 12 - Math.PI * d ** 4 / 64; }
    const tw = (t.b - (t.innerRound || t.b - 2 * t.t)) / 2 / 1000;
    const Am = (b - tw) ** 2;
    return { A, I, c: b / 2, Am, tw, outer: t.b };
  }
  const D = t.od / 1000, d = t.id_ / 1000;
  return { A: Math.PI * (D * D - d * d) / 4, I: Math.PI * (D ** 4 - d ** 4) / 64, c: D / 2, Am: Math.PI * ((D + d) / 4) ** 2, tw: (D - d) / 2, outer: t.od };
}

/* ======================================================== CENTER PLATES
   CNC-cut carbon sheet; two plates (top/bottom). Price per m² of sheet.    */
const plates = [
  { id: 'cf-sheet-2', cat: 'plate', brand: 'Carbon sheet', model: '2 mm carbon plate pair (CNC)', tMm: 2, usdPerM2: 300, vendorSet: 'carbon', q: 'carbon fibre sheet 2mm', est: ['usdPerM2'] },
  { id: 'cf-sheet-3', cat: 'plate', brand: 'Carbon sheet', model: '3 mm carbon plate pair (CNC)', tMm: 3, usdPerM2: 400, vendorSet: 'carbon', q: 'carbon fibre sheet 3mm', est: ['usdPerM2'] },
  { id: 'cf-sheet-4', cat: 'plate', brand: 'Carbon sheet', model: '4 mm carbon plate pair (CNC)', tMm: 4, usdPerM2: 520, vendorSet: 'carbon', q: 'carbon fibre sheet 4mm', est: ['usdPerM2'] },
  { id: 'cf-sheet-8', cat: 'plate', brand: 'Carbon sheet', model: '8 mm carbon plate pair (CNC)', tMm: 8, usdPerM2: 950, vendorSet: 'carbon', q: 'carbon fibre sheet 8mm', est: ['usdPerM2'] },
  { id: 'cf-sheet-12', cat: 'plate', brand: 'Carbon sheet', model: '12 mm carbon plate pair (CNC)', tMm: 12, usdPerM2: 1400, vendorSet: 'carbon', q: 'carbon fibre sheet 12mm', est: ['usdPerM2'] },
  { id: 'cf-sheet-5', cat: 'plate', brand: 'Carbon sheet', model: '5 mm carbon plate pair (CNC)', tMm: 5, usdPerM2: 650, vendorSet: 'carbon', q: 'carbon fibre sheet 5mm', est: ['usdPerM2'] },
];

/* ======================================================== LANDING GEAR */
const gear = [
  { id: 'lg-light',  cat: 'gear', brand: 'Generic', model: 'Carbon skid gear – light (≤ 15 kg MTOW)',  maxMtowKg: 15,  massG: 450,  usd: 90,   q: 'carbon landing gear skid drone',              est: ['massG', 'usd'] },
  { id: 'lg-medium', cat: 'gear', brand: 'Generic', model: 'Carbon skid gear – medium (≤ 40 kg MTOW)', maxMtowKg: 40,  massG: 1300, usd: 220,  q: 'heavy lift drone landing gear carbon 25mm',   est: ['massG', 'usd'] },
  { id: 'lg-heavy',  cat: 'gear', brand: 'Generic', model: 'Agri-style gear – heavy (≤ 100 kg MTOW)', maxMtowKg: 100, massG: 3200, usd: 480,  q: 'agricultural drone landing gear 40mm carbon', est: ['massG', 'usd'] },
  { id: 'lg-500',    cat: 'gear', brand: 'Generic', model: 'Aluminium/carbon gear – cargo (≤ 600 kg MTOW)', maxMtowKg: 600, massG: 16000, usd: 2600, q: 'heavy cargo drone landing gear', est: ['massG', 'usd'] },
  { id: 'lg-2000',   cat: 'gear', brand: 'Generic', model: 'Welded gear w/ oleo dampers – (≤ 2000 kg MTOW)', maxMtowKg: 2000, massG: 52000, usd: 8200, q: 'eVTOL landing gear skid heavy', est: ['massG', 'usd'] },
  { id: 'lg-1200',   cat: 'gear', brand: 'Generic', model: 'Welded gear w/ dampers – (≤ 1300 kg MTOW)', maxMtowKg: 1300, massG: 34000, usd: 5200, q: 'eVTOL landing gear skid', est: ['massG', 'usd'] },
  { id: 'lg-xl',     cat: 'gear', brand: 'Generic', model: 'Welded/carbon gear – XL (≤ 250 kg MTOW)', maxMtowKg: 250, massG: 7000, usd: 1100, q: 'heavy lift drone landing gear 250kg',         est: ['massG', 'usd'] },
];

/* ============================================================== AVIONICS */
const fcs = [
  { id: 'holybro-6c',   cat: 'fc', brand: 'Holybro',   model: 'Pixhawk 6C',          massG: 60,  usd: 200, url: 'https://holybro.com/products/pixhawk-6c', vendorSet: 'holybro', est: ['massG'] },
  { id: 'holybro-6x',   cat: 'fc', brand: 'Holybro',   model: 'Pixhawk 6X (standard)', massG: 110, usd: 360, url: 'https://holybro.com/products/pixhawk-6x', vendorSet: 'holybro', est: ['massG'], notes: 'Triple-redundant IMU, isolated. Recommended for heavy-lift.' },
  { id: 'cube-orangep', cat: 'fc', brand: 'CubePilot', model: 'Cube Orange+ standard set', massG: 140, usd: 430, url: 'https://www.cubepilot.org', vendorSet: 'avionics', est: ['massG'], notes: 'Industry-standard heavy-lift autopilot (ArduPilot / PX4).' },
];
const gps = [
  { id: 'holybro-m10', cat: 'gps', brand: 'Holybro',   model: 'M10 GPS',             massG: 32,  usd: 50,  vendorSet: 'holybro', est: ['massG'] },
  { id: 'cube-here4',  cat: 'gps', brand: 'CubePilot', model: 'Here4 multi-band GNSS', massG: 55, usd: 330, vendorSet: 'avionics', est: ['massG', 'usd'] },
  { id: 'holybro-f9p', cat: 'gps', brand: 'Holybro',   model: 'H-RTK F9P rover',     massG: 100, usd: 400, vendorSet: 'holybro', est: ['massG', 'usd'], notes: 'RTK – cm-level positioning (needs base or NTRIP).' },
];
const links = [
  { id: 'elrs-rx',   cat: 'link', brand: 'Generic',    model: 'ExpressLRS 868/915 MHz receiver', massG: 6,   usd: 30,   q: 'ExpressLRS 868 receiver', est: ['massG'], notes: 'RC only, no video. Use 868 MHz in the EU.' },
  { id: 'rfd868x',   cat: 'link', brand: 'RFDesign',   model: 'RFD868x telemetry pair',          massG: 30,  usd: 330,  q: 'RFD868x telemetry', vendorSet: 'avionics', est: ['massG'], notes: 'Long-range MAVLink telemetry (868 MHz EU / 900x NA).' },
  { id: 'herelink',  cat: 'link', brand: 'CubePilot',  model: 'Herelink 1.1 (air unit + GCS)',   massG: 95,  usd: 1350, vendorSet: 'avionics', est: ['massG', 'usd'], notes: 'HD video + RC + telemetry in one link.' },
];
const power = [
  { id: 'pm-200-14s', cat: 'power', brand: 'Generic', model: 'Hall-effect power module 200 A / 14S', maxA: 200, maxS: 14, massG: 35,  usd: 110, q: 'hall sensor power module 200A 14S pixhawk', est: ['massG', 'usd'] },
  { id: 'pm-1000-28s', cat: 'power', brand: 'Generic', model: 'Hall-effect current sensor 1000 A / 28S (bus-bar)', maxA: 1000, maxS: 28, massG: 180, usd: 380, q: 'hall effect current sensor 1000A drone', est: ['massG', 'usd'] },
  { id: 'pm-hv-2500', cat: 'power', brand: 'Isabellenhütte', model: 'IVT-S 2500 A shunt sensor (CAN, 1000 V)', maxA: 2500, maxS: 230, massG: 420, usd: 900, q: 'Isabellenhutte IVT-S 2500', est: ['massG', 'usd'], notes: 'Automotive shunt-based current/voltage sensor with CAN output; ±2500 A range.' },
  { id: 'pm-hv-1000', cat: 'power', brand: 'Generic', model: 'Isolated HV current/voltage sensor 1000 A / 1000 V', maxA: 1000, maxS: 230, massG: 350, usd: 650, q: 'isolated HV current sensor 1000A CAN', est: ['massG', 'usd'] },
  { id: 'pm-400-28s', cat: 'power', brand: 'Generic', model: 'Hall-effect power module 400 A / 28S', maxA: 400, maxS: 28, massG: 90,  usd: 220, q: 'hall sensor power module 400A 28S', est: ['massG', 'usd'] },
];

/* ===================================================== MISSION EQUIPMENT
   Class-representative values (mass, average electrical power, frontal drag
   area). Specific products vary – all marked as estimates; check the chosen
   product's datasheet. powerW is the average draw during the mission and is
   taken from the main pack (via BEC/DC-DC). dragM2 adds to the airframe's
   flat-plate drag area in forward flight. */
const E = (o) => ({ cat: 'equip', brand: 'Generic', vendorSet: 'payload', est: ['massG', 'powerW', 'usd', 'dragM2'], ...o });
const equipment = [
  E({ id: 'eq-gimbal-eoir-s', kind: 'camera', model: 'Compact EO/IR gimbal (4K + 640 thermal)', massG: 650, powerW: 15, dragM2: 0.01, usd: 6500, q: 'drone EO IR gimbal 4K 640 thermal', notes: 'Inspection / public-safety class 3-axis gimbal with visible + radiometric thermal camera.' }),
  E({ id: 'eq-gimbal-eoir-zoom', kind: 'camera', model: 'Zoom EO/IR gimbal (30× zoom + 640 thermal + LRF)', massG: 1400, powerW: 35, dragM2: 0.02, usd: 15000, q: 'drone 30x zoom thermal gimbal laser rangefinder', notes: 'Surveillance class: long-range identification, laser rangefinder for geo-location.' }),
  E({ id: 'eq-gimbal-cine', kind: 'camera', model: 'Cinema gimbal + full-frame camera & lens (3-axis)', massG: 11000, powerW: 140, dragM2: 0.08, usd: 38000, q: 'heavy lift drone cinema gimbal 3 axis', notes: 'Heavy cinema package (camera body, lens, follow-focus, video TX). Mass depends strongly on lens.' }),
  E({ id: 'eq-lidar-survey', kind: 'lidar', model: 'Survey LiDAR + INS/GNSS (mid-range)', fovDeg: 70, massG: 1600, powerW: 30, dragM2: 0.015, usd: 26000, q: 'drone LiDAR survey INS GNSS', notes: 'Mid-range survey LiDAR with integrated IMU/GNSS and RGB camera. Typical flight 40–100 m AGL at 6–12 m/s.' }),
  E({ id: 'eq-camera-mapping', kind: 'camera', model: 'Full-frame mapping camera (45 MP, mechanical shutter)', sensorWmm: 35.9, focalMm: 35, px: 8192, massG: 900, powerW: 12, dragM2: 0.01, usd: 9000, q: 'drone mapping camera full frame 45MP photogrammetry', notes: 'Photogrammetry camera on a damped nadir mount.' }),
  E({ id: 'eq-multispec', kind: 'camera', model: 'Multispectral camera (5-band + irradiance sensor)', sensorWmm: 4.8, focalMm: 5.5, px: 1280, massG: 450, powerW: 8, dragM2: 0.005, usd: 5500, q: 'drone multispectral camera 5 band', notes: 'Crop-health mapping (NDVI/NDRE).' }),
  E({ id: 'eq-spray-10', kind: 'spray', model: 'Spray system 10 L (tank, pump, 4 nozzles)', massG: 2600, powerW: 150, dragM2: 0.04, usd: 900, tankL: 10, q: 'agricultural drone spray system 10L pump nozzle', notes: 'Liquid payload is entered as mission payload (≈1 kg/L).' }),
  E({ id: 'eq-spray-40', kind: 'spray', model: 'Spray system 40 L (tank, dual pump, centrifugal nozzles)', massG: 7500, powerW: 450, dragM2: 0.12, usd: 2800, tankL: 40, q: 'agricultural drone spray system 40L centrifugal nozzle', notes: 'Liquid payload is entered as mission payload (≈1 kg/L). Pump power drawn from the main pack.' }),
  E({ id: 'eq-spreader-50', kind: 'spray', model: 'Granular spreader 50 L', massG: 5500, powerW: 200, dragM2: 0.10, usd: 1900, tankL: 50, q: 'agricultural drone granule spreader 50L', notes: 'Seeds/fertiliser; payload density ≈ 0.7–1.0 kg/L.' }),
  E({ id: 'eq-blade-cam', kind: 'camera', model: 'Blade inspection camera (61 MP full-frame, 3-axis, LiDAR-assisted focus)', massG: 1900, powerW: 25, dragM2: 0.015, usd: 22000, q: 'wind turbine blade inspection drone camera full frame 61MP', notes: 'Sub-millimetre detail at 8–12 m stand-off for leading-edge erosion, cracks and lightning damage. Automated blade-tracking software usually licensed per turbine.' }),
  E({ id: 'eq-proximity', kind: 'comp', model: 'Proximity sensing suite (360° LiDAR + mmWave radar)', massG: 600, powerW: 20, dragM2: 0.005, usd: 4500, q: 'drone 360 obstacle avoidance lidar radar module', notes: 'Holds stand-off distance to blade and tower; required for close-proximity and contact work.' }),
  E({ id: 'eq-lps-probe', kind: 'tool', model: 'Lightning-protection (LPS) test probe on boom', massG: 1800, powerW: 15, dragM2: 0.02, usd: 9000, q: 'drone lightning protection system receptor resistance test', notes: 'Contact measurement of receptor-to-ground continuity; replaces rope-access LPS tests.' }),
  E({ id: 'eq-repair-arm', kind: 'tool', model: 'Blade repair end-effector (stabilised arm, sander, filler & coating dispenser)', massG: 9000, powerW: 250, dragM2: 0.06, usd: 45000, q: 'drone robotic arm wind turbine blade repair leading edge', notes: 'Contact tool for leading-edge erosion repair: abrade, fill, coat. Materials (≈ 2–5 kg) count as mission payload. Power is the average over a work cycle.' }),
  E({ id: 'eq-winch-30', kind: 'hook', model: 'Delivery winch 30 kg (20 m line, auto-release hook)', massG: 2300, powerW: 40, dragM2: 0.02, usd: 2400, maxLoadKg: 30, q: 'drone delivery winch 30kg', notes: 'Average power over a mission; peak ~400 W while winching.' }),
  E({ id: 'eq-hook-200', kind: 'hook', model: 'Electric cargo hook 200 kg (load cell)', massG: 3200, powerW: 10, dragM2: 0.01, usd: 1600, maxLoadKg: 200, q: 'drone cargo release hook 200kg', notes: 'Sling-load release with load cell.' }),
  E({ id: 'eq-hook-1000', kind: 'hook', model: 'Electric cargo hook 1000 kg (load cell, swivel)', massG: 9000, powerW: 15, dragM2: 0.02, usd: 4800, maxLoadKg: 1000, q: 'electric cargo hook 1000kg helicopter', notes: 'Helicopter-style cargo hook for external loads.' }),
  E({ id: 'eq-cargo-box', kind: 'box', model: 'Aerodynamic cargo pod 60 L', massG: 2600, powerW: 0, dragM2: 0.06, usd: 650, q: 'drone delivery cargo box', notes: 'Fairing reduces payload drag in cruise (drag area already included).' }),
  E({ id: 'eq-chute-25', kind: 'chute', model: 'Parachute recovery system (≤ 25 kg MTOW)', massG: 950, powerW: 2, dragM2: 0.005, usd: 1300, maxMtowKg: 25, q: 'drone parachute recovery system 25kg ASTM F3322', notes: 'Look for ASTM F3322 compliance; credited as a ground-risk mitigation (M2) in SORA.' }),
  E({ id: 'eq-chute-150', kind: 'chute', model: 'Parachute recovery system (≤ 150 kg MTOW)', massG: 4800, powerW: 3, dragM2: 0.01, usd: 5200, maxMtowKg: 150, q: 'drone parachute system 150kg', notes: 'Ballistic deployment, independent trigger and FTS.' }),
  E({ id: 'eq-chute-700', kind: 'chute', model: 'Ballistic parachute system (≤ 700 kg MTOW)', massG: 17000, powerW: 5, dragM2: 0.03, usd: 16000, maxMtowKg: 700, q: 'ballistic recovery parachute 700kg', notes: 'Light-aircraft-class ballistic recovery system.' }),
  E({ id: 'eq-chute-1800', kind: 'chute', model: 'Ballistic parachute system (≤ 1800 kg MTOW)', massG: 30000, powerW: 5, dragM2: 0.04, usd: 26000, maxMtowKg: 1800, q: 'ballistic recovery parachute system 1800kg', notes: 'Light-aircraft / eVTOL-class ballistic recovery system.' }),
  E({ id: 'eq-searchlight', kind: 'light', model: 'LED searchlight 30 000 lm (zoomable)', massG: 1200, powerW: 160, dragM2: 0.01, usd: 3200, q: 'drone searchlight 30000 lumen', notes: 'Night SAR / public safety. Power counted continuously.' }),
  E({ id: 'eq-speaker', kind: 'light', model: 'Long-range loudspeaker (≥ 120 dB @ 1 m)', massG: 800, powerW: 50, dragM2: 0.01, usd: 1500, q: 'drone loudspeaker long range', notes: 'Public announcements for SAR / crowd safety.' }),
  E({ id: 'eq-companion', kind: 'comp', model: 'Companion computer (edge-AI module + enclosure)', massG: 300, powerW: 25, dragM2: 0, usd: 1000, q: 'Jetson Orin NX drone companion computer', notes: 'Onboard detection/tracking, autonomy.' }),
  E({ id: 'eq-lte', kind: 'comp', model: '4G/5G modem + antennas (BVLOS C2 link)', massG: 150, powerW: 6, dragM2: 0, usd: 450, q: 'drone 4G 5G LTE modem', notes: 'Redundant command-and-control for BVLOS.' }),
  E({ id: 'eq-remoteid', kind: 'comp', model: 'Remote ID broadcast module + ADS-B In', massG: 40, powerW: 1.5, dragM2: 0, usd: 280, q: 'drone remote ID module ADS-B receiver', notes: 'Direct Remote ID (EU 2019/945 / FAA Part 89) and traffic awareness.' }),
];


/* ======================================================== POWER SOURCES (Phase 4)
   Alternative power next to the battery, which then acts as buffer / backup
   pack and sets the bus voltage. contW = rated continuous electrical output,
   sfc = specific fuel consumption (g/kWh electrical), outV = output voltage.
   Prices are estimates (not publicly listed) unless stated.                  */
const powerSources = [
  // ---- Hybrid gensets (engine/turbine + generator)
  { id: 'gen-lowental-gh02', cat: 'genset', brand: 'Lowental Hybrid', model: 'GH-02 parallel-hybrid genset 2.5 kW', fuel: 'gasoline', contW: 2500, peakW: 2700, massG: 4600, sfc: 700, outV: [44, 52], tboH: 250, mtowKg: [15, 25], usd: 9500,
    url: 'https://www.unmannedsystemstechnology.com/company/lowental-hybrid/gh-02/', q: 'Lowental GH-02 hybrid', est: ['usd', 'outV'], notes: '2-stroke, 0.7 kg/kWh nominal (datasheet), full system 4.6 kg, TBO 250 h. For 15–25 kg MTOW.' },
  { id: 'gen-loweheiser-hybgen32', cat: 'genset', brand: 'Löweheiser', model: 'HYBGEN 32RE range extender 2.4 kW', fuel: 'gasoline', contW: 2400, peakW: 2500, massG: 3750, sfc: 650, outV: [46, 50], tboH: 300, mtowKg: [20, 25], usd: 8500,
    url: 'https://www.loweheiser.com/hybrid-drone-generators/', q: 'Loweheiser HYBGEN 32', est: ['sfc', 'usd', 'tboH'], notes: '32 cc 2-stroke, 48 V output, ArduPilot integration. Fuel consumption not published – 650 g/kWh assumed (est.).' },
  { id: 'gen-quaternium-hybrix', cat: 'genset', brand: 'Quaternium', model: 'HYBRiX range extender 2.6 kW (EFI)', fuel: 'gasoline', contW: 2600, peakW: 2600, massG: 3500, sfc: 350, outV: [44, 52], tboH: 300, mtowKg: [20, 25], usd: 9000,
    url: 'https://ust-media.com/ust-magazine/UST031/60', q: 'Quaternium HYBRiX', est: ['usd', 'tboH', 'outV'], notes: 'Modified 32 cc Zenoah 2-stroke with fuel injection; 350 g/kWh is developer-reported (520 g/kWh before EFI).' },
  { id: 'gen-fusionflight-arc', cat: 'genset', brand: 'FusionFlight', model: 'ARC micro-turbine generator 8 kW', fuel: 'jet', contW: 8000, peakW: 8000, massG: 7700, sfc: 900, outV: [25, 84], tboH: 1000, mtowKg: [40, 90], usd: 38000,
    url: 'https://fusionflight.com/arc/', q: 'FusionFlight ARC turbine generator', est: ['sfc', 'usd', 'tboH', 'mtowKg'], notes: 'Kerosene / Jet-A / diesel with 5 % turbine oil; 7.7 kg frame version. Fuel economy described as poor – 900 g/kWh assumed (est.).' },
  { id: 'gen-nex-15kw', cat: 'genset', brand: 'NEX Power', model: 'GenSet micro-turbine 15 kW', fuel: 'jet', contW: 15000, peakW: 15000, massG: 10000, sfc: 900, outV: [400, 850], tboH: 1000, mtowKg: [80, 160], usd: 60000,
    url: 'https://www.uncrewed-systems.com/nex-power-15-kw-genset-gas-micro-generator/', q: 'NEX Power 15 kW GenSet', est: ['sfc', 'usd', 'tboH', 'mtowKg'], notes: '10 kg dry, up to 850 V DC output (HV bus). Fuel consumption not published – 900 g/kWh assumed (est.).' },
  // ---- Hydrogen PEM fuel cells
  { id: 'fc-ie-soar-12', cat: 'fuelcell', brand: 'Intelligent Energy', model: 'IE-SOAR 1.2 kW fuel cell module', contW: 1200, peakW: 4000, massG: 2700, regG: 315, eff: 0.5, outV: [44, 52], lifeH: 2000, usd: 18000,
    url: 'https://www.intelligent-energy.com/our-products/ie-soar-fuel-cells-for-uavs/', q: 'Intelligent Energy IE-SOAR 1.2', est: ['eff', 'usd', 'lifeH', 'outV'], notes: 'Module 2.7 kg; peak with hybrid battery. Regulator 315 g extra.' },
  { id: 'fc-ie-soar-24', cat: 'fuelcell', brand: 'Intelligent Energy', model: 'IE-SOAR 2.4 kW fuel cell module', contW: 2400, peakW: 8000, massG: 4800, regG: 315, eff: 0.5, outV: [44, 52], lifeH: 2000, usd: 30000,
    url: 'https://www.intelligent-energy.com/our-products/ie-soar/ie-soar-2-4kw/', q: 'Intelligent Energy IE-SOAR 2.4', est: ['eff', 'usd', 'lifeH', 'outV'], notes: '4.8 kg, 128×442×233 mm, 2.4 kW continuous, up to 8 kW system peak with hybrid battery; typical 90 min rotary-wing integration.' },
  { id: 'fc-doosan-dp30', cat: 'fuelcell', brand: 'Doosan Mobility Innovation', model: 'DP30 fuel-cell power pack 2.6 kW (incl. 10.8 L tank)', contW: 2600, peakW: 5000, massG: 12340, regG: 0, eff: 0.5, outV: [44, 52], lifeH: 2000, usd: 35000,
    tankIncl: { L: 10.8, bar: 350, h2G: 250 },
    url: 'https://v3-origin-doosanmobility.doosan.com/en/products/powerpack', q: 'Doosan Mobility DP30 power pack', est: ['eff', 'usd', 'lifeH', 'outV'], notes: '12.34 kg including the 10.8 L 350 bar cylinder (DP30, per Digi-Key); 2.6 kW, 5 kW peak. ≈ 250 g H₂ by real-gas density (vendor material says up to 300 g).' },
  // ---- Hydrogen cylinders (composite)
  { id: 'h2-cts-68-300', cat: 'h2tank', brand: 'Composite Technical Systems', model: 'H2CY6.8 6.8 L 300 bar (Type 4)', L: 6.8, bar: 300, massG: 3100, h2G: 140.3, usd: 2200,
    url: 'https://www.intelligent-energy.com/wp-content/uploads/2022/11/Cylinder-Guide-1.pdf', q: 'hydrogen cylinder 6.8L 300 bar composite', est: ['usd'], notes: 'TPED/EN12245; 140.3 g H₂ (4.3 wt%) per Intelligent Energy cylinder guide.' },
  { id: 'h2-hypercomp-68-350', cat: 'h2tank', brand: 'HyPerComp', model: '6.8 L 350 bar (Type 4)', L: 6.8, bar: 350, massG: 1600, h2G: null, usd: 2600,
    url: 'https://www.intelligent-energy.com/wp-content/uploads/2026/04/IE-SOAR-Techical-Brochure-digital.pdf', q: 'HyPerComp hydrogen cylinder 6.8L 350 bar', est: ['usd'], notes: '1.6 kg, 2650 Wh electrical per IE-SOAR brochure; H₂ mass from real-gas density.' },
  { id: 'h2-ams-5-350', cat: 'h2tank', brand: 'AMS Composite Cylinders', model: '5 L 350 bar', L: 5, bar: 350, massG: 1650, h2G: 120, usd: 2000,
    url: 'https://www.spacedaily.com/reports/Europes_First_Hydrogen_Drone_Doubles_Flying_Times_with_AMS_Cylinders_999.html', q: 'AMS composite hydrogen cylinder 5L 350 bar', est: ['usd'], notes: '1.65 kg, 120 g H₂ (manufacturer brochure).' },
  { id: 'h2-ie-93-350', cat: 'h2tank', brand: 'Intelligent Energy (option)', model: '9.3 L 350 bar composite', L: 9.3, bar: 350, massG: 3500, h2G: null, usd: 2900,
    url: 'https://www.intelligent-energy.com/wp-content/uploads/2026/04/IE-SOAR-Techical-Brochure-digital.pdf', q: 'hydrogen cylinder 9L 350 bar UAV', est: ['usd'], notes: '3.5 kg (IE-SOAR brochure cylinder option); H₂ mass from real-gas density.' },
  // ---- Tether power systems (ground station + air module + cable)
  { id: 'teth-rosefinch-3', cat: 'tether', brand: 'Rosefinch Technology', model: 'Universal tethered power system 3.0 kW', contW: 3000, airG: 1000, cableGpm: 13, maxLenM: 130, outV: [48, 52], eff: 0.92, groundKg: 25, usd: 14000,
    url: 'https://www.unmannedsystemstechnology.com/wp-content/uploads/2026/04/3.0KW-Universal-Tethered-Power-System-55-130M-Ver.-4.0-20261010.pdf', q: 'Rosefinch 3kW tethered power system', est: ['airG', 'eff', 'groundKg', 'usd'], notes: 'Cable Ø3.5 mm, 13 g/m, 55–130 m (datasheet). Air-module mass not published (est.).' },
  { id: 'teth-rosefinch-12', cat: 'tether', brand: 'Rosefinch Technology', model: 'Tethered power system 12 kW', contW: 12000, airG: 4200, cableGpm: 29, maxLenM: 330, outV: [50, 58.5], eff: 0.92, groundKg: 38, usd: 30000,
    url: 'https://www.unmannedsystemstechnology.com/wp-content/uploads/2026/04/12.0KW-Tethered-Power-System-Ver.-3.0-20261010.pdf', q: 'Rosefinch 12kW tethered power system', est: ['eff', 'usd'], notes: '700–900 V DC on the tether, air module 4.2 kg with 50 / 58.5 V output, cable 29 g/m, 110 / 220 / 330 m.' },
];

export const LIBRARY = [...motors, ...props, ...escs, ...batteries, ...tubes, ...plates, ...gear, ...fcs, ...gps, ...links, ...power, ...equipment, ...powerSources];

// Version of the built-in library (bump on every data change; packs record the
// library version they were made against).
export const LIBRARY_META = { version: '2026.12.2', date: '2026-12-17', priceBasis: 'indicative US street prices, Dec 2026' };

export function byId(lib, id) { return lib.find((c) => c.id === id); }
export function byCat(lib, cat) { return lib.filter((c) => c.cat === cat); }

/* ================================================= AIRFRAME CONFIGURATIONS
   arms = number of arm positions; rotors = total rotors; coax = stacked pairs. */
export const CONFIGS = {
  'quad-x':  { name: 'Quad X',          arms: 4, rotors: 4,  coax: false },
  'hexa-x':  { name: 'Hexa X',          arms: 6, rotors: 6,  coax: false },
  'octo-x':  { name: 'Octo X',          arms: 8, rotors: 8,  coax: false },
  'y6':      { name: 'Y6 (coaxial)',    arms: 3, rotors: 6,  coax: true },
  'x8':      { name: 'X8 (coaxial quad)', arms: 4, rotors: 8, coax: true },
  'x12':     { name: 'X12 (coaxial hexa)', arms: 6, rotors: 12, coax: true },
  'x16':     { name: 'X16 (coaxial octo)', arms: 8, rotors: 16, coax: true },
};

export const PROP_SIZES_IN = [...new Set(props.map((p) => p.diaIn))].sort((a, b) => a - b);
