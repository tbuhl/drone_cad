// 3D viewport: builds a parametric airframe model from an evaluation result.
// World axes: X forward, Y up, Z right. Units: metres.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { STLExporter } from 'three/addons/exporters/STLExporter.js';

const MAT = {
  carbon: new THREE.MeshStandardMaterial({ color: 0x1b1e23, roughness: 0.42, metalness: 0.25 }),
  carbonPlate: new THREE.MeshStandardMaterial({ color: 0x23272e, roughness: 0.38, metalness: 0.25 }),
  alu: new THREE.MeshStandardMaterial({ color: 0x9aa3ad, roughness: 0.32, metalness: 0.85 }),
  aluDark: new THREE.MeshStandardMaterial({ color: 0x4a525c, roughness: 0.35, metalness: 0.8 }),
  bell: new THREE.MeshStandardMaterial({ color: 0x2b3038, roughness: 0.3, metalness: 0.75 }),
  accent: new THREE.MeshStandardMaterial({ color: 0x338ced, roughness: 0.35, metalness: 0.4 }),
  prop: new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.25, metalness: 0.3, side: THREE.DoubleSide }),
  battery: new THREE.MeshStandardMaterial({ color: 0x353b45, roughness: 0.6, metalness: 0.1 }),
  batteryLabel: new THREE.MeshStandardMaterial({ color: 0xd9a21b, roughness: 0.5 }),
  esc: new THREE.MeshStandardMaterial({ color: 0x3d4450, roughness: 0.4, metalness: 0.5 }),
  gear: new THREE.MeshStandardMaterial({ color: 0x202328, roughness: 0.4, metalness: 0.3 }),
  avionics: new THREE.MeshStandardMaterial({ color: 0x6b7480, roughness: 0.5, metalness: 0.3 }),
  disc: new THREE.MeshBasicMaterial({ color: 0x338ced, transparent: true, opacity: 0.07, side: THREE.DoubleSide, depthWrite: false }),
  discEdge: new THREE.LineBasicMaterial({ color: 0x338ced, transparent: true, opacity: 0.55 }),
  payload: new THREE.MeshStandardMaterial({ color: 0xe76624, roughness: 0.7, transparent: true, opacity: 0.35, depthWrite: false }),
  payloadEdge: new THREE.LineBasicMaterial({ color: 0xe76624 }),
  dim: new THREE.LineDashedMaterial({ color: 0xc7ced8, dashSize: 0.03, gapSize: 0.02, transparent: true, opacity: 0.75 }),
};

export class Viewer {
  constructor(host, overlay) {
    this.host = host;
    this.overlay = overlay;
    this.opts = { discs: true, dims: true, spin: false, wire: false };
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    host.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(35, 1, 0.01, 200);
    this.camera.position.set(2.5, 1.8, 2.5);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;

    this.scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x1a1d22, 1.1));
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(3, 6, 2);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    this.key = key;
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x9cc4ff, 0.8);
    rim.position.set(-4, 2, -3);
    this.scene.add(rim);

    this.root = new THREE.Group();
    this.scene.add(this.root);
    this.envGroup = new THREE.Group();
    this.scene.add(this.envGroup);
    this.props = [];
    this.labels = [];
    this.size = 2;

    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
    const loop = () => {
      requestAnimationFrame(loop);
      if (this.opts.spin) this.props.forEach((p) => { p.rotation.y += p.userData.dir * 0.35; });
      this.controls.update();
      this.renderer.render(this.scene, this.camera);
      this.updateLabels();
    };
    loop();
  }

  resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  set(opt, value) {
    this.opts[opt] = value;
    if (opt === 'discs') this.root.traverse((o) => { if (o.userData.disc) o.visible = value; });
    if (opt === 'dims') { this.root.traverse((o) => { if (o.userData.dim) o.visible = value; }); this.overlay.style.display = value ? '' : 'none'; }
    if (opt === 'wire') Object.values(MAT).forEach((m) => { if (m.isMeshStandardMaterial) m.wireframe = value; });
  }

  clear() {
    this.root.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    this.root.clear();
    this.envGroup.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    this.envGroup.clear();
    this.props = [];
    this.labels = [];
    this.overlay.innerHTML = '';
  }

  mesh(geo, mat, parent = this.root, shadow = true) {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = shadow; m.receiveShadow = shadow;
    parent.add(m);
    return m;
  }

  // Thin-blade propeller: tapered planform, twisted root-to-tip.
  bladeGeometry(R) {
    const seg = 10, shape = new THREE.Shape();
    const chord = (t) => R * (0.15 - 0.09 * t);
    const pts = [];
    for (let i = 0; i <= seg; i++) { const t = i / seg; pts.push([0.12 * R + t * 0.88 * R, chord(t) * 0.42]); }
    for (let i = seg; i >= 0; i--) { const t = i / seg; pts.push([0.12 * R + t * 0.88 * R, -chord(t) * 0.58]); }
    shape.moveTo(pts[0][0], pts[0][1]);
    pts.slice(1).forEach(([x, y]) => shape.lineTo(x, y));
    const geo = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.003, R * 0.012), bevelEnabled: false, steps: 1 });
    geo.rotateX(-Math.PI / 2);
    // Twist: rotate vertices about the radial axis, more at the root.
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const a = 0.42 - 0.3 * (x / R);
      p.setXYZ(i, x, y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a));
    }
    geo.computeVertexNormals();
    return geo;
  }

  rotor(parent, r, y, dir) {
    const R = r.geom.D / 2;
    const g = new THREE.Group();
    g.position.y = y;
    g.userData.dir = dir;
    const blade = this.bladeGeometry(R);
    for (const k of [0, 1]) {
      const b = this.mesh(blade, MAT.prop, g);
      b.rotation.y = k * Math.PI;
      if (dir < 0) b.scale.z = -1;
    }
    this.mesh(new THREE.CylinderGeometry(R * 0.07, R * 0.07, R * 0.05, 24), MAT.aluDark, g);
    parent.add(g);
    this.props.push(g);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(R, 72), MAT.disc);
    disc.rotation.x = -Math.PI / 2; disc.position.y = y + 0.002; disc.userData.disc = true;
    parent.add(disc);
    const ring = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(
      Array.from({ length: 96 }, (_, i) => new THREE.Vector3(Math.cos((i / 96) * 2 * Math.PI) * R, y + 0.002, Math.sin((i / 96) * 2 * Math.PI) * R))), MAT.discEdge);
    ring.userData.disc = true;
    parent.add(ring);
  }

  dimension(a, b, text, offset = new THREE.Vector3()) {
    const pa = a.clone().add(offset), pb = b.clone().add(offset);
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([pa, pb]), MAT.dim);
    line.computeLineDistances();
    line.userData.dim = true;
    this.root.add(line);
    for (const [p, q] of [[a, pa], [b, pb]]) {
      if (offset.lengthSq() > 0) {
        const ext = new THREE.Line(new THREE.BufferGeometry().setFromPoints([p, q]), MAT.dim);
        ext.computeLineDistances(); ext.userData.dim = true; this.root.add(ext);
      }
    }
    const div = document.createElement('div');
    div.className = 'dim-label';
    div.textContent = text;
    this.overlay.appendChild(div);
    this.labels.push({ div, pos: pa.clone().add(pb).multiplyScalar(0.5) });
  }

  updateLabels() {
    if (!this.opts.dims) return;
    const w = this.host.clientWidth, h = this.host.clientHeight;
    for (const l of this.labels) {
      const v = l.pos.clone().project(this.camera);
      const hidden = v.z > 1;
      l.div.style.display = hidden ? 'none' : '';
      l.div.style.transform = `translate(-50%,-50%) translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px)`;
    }
  }

  build(r, design) {
    this.clear();
    if (!r?.ok) return;
    const { R, hubR, D, nArms, coax } = r.geom;
    const P = r.P;
    const arm = P.arm;
    const outer = (arm.shape === 'square' ? arm.b : arm.od) / 1000;
    const plateT = (P.plate?.tMm || 3) / 1000;
    const plateGap = outer + 0.004;
    const armY = 0;
    const motorKg = P.motor.massG / 1000;
    const motorD = 0.055 + 0.065 * Math.cbrt(motorKg);
    const motorH = motorD * 0.5;

    // Center plates (polygon with 2N sides for a machined look).
    const plateGeo = new THREE.CylinderGeometry(hubR, hubR, plateT, nArms * 2, 1);
    const top = this.mesh(plateGeo, MAT.carbonPlate); top.position.y = armY + plateGap / 2 + plateT / 2; top.rotation.y = Math.PI / (nArms * 2);
    const bot = this.mesh(plateGeo, MAT.carbonPlate); bot.position.y = armY - plateGap / 2 - plateT / 2; bot.rotation.y = Math.PI / (nArms * 2);

    // Arms
    const off = Math.PI / nArms;
    const tipY = [];
    for (let i = 0; i < nArms; i++) {
      const th = off + (2 * Math.PI * i) / nArms;
      const dir = new THREE.Vector3(Math.cos(th), 0, Math.sin(th));
      const r0 = hubR * 0.35, r1 = R + motorD * 0.15;
      const len = r1 - r0;
      const mid = dir.clone().multiplyScalar((r0 + r1) / 2);
      const geo = arm.shape === 'square' ? new THREE.BoxGeometry(len, outer, outer) : new THREE.CylinderGeometry(outer / 2, outer / 2, len, 28).rotateZ(Math.PI / 2);
      const a = this.mesh(geo, MAT.carbon);
      a.position.copy(mid); a.position.y = armY;
      a.rotation.y = -th;
      // Hub clamps (2 per arm)
      for (const rr of [hubR * 0.55, hubR * 0.92]) {
        const c = this.mesh(new THREE.BoxGeometry(outer * 0.9, plateGap, outer * 1.6), MAT.alu);
        c.position.copy(dir.clone().multiplyScalar(rr)); c.rotation.y = -th;
      }
      // Motor station
      const station = new THREE.Group();
      station.position.copy(dir.clone().multiplyScalar(R));
      this.root.add(station);
      const mount = this.mesh(new THREE.BoxGeometry(motorD * 0.9, outer * 1.3, motorD * 0.9), P.motor.integrated ? MAT.aluDark : MAT.alu, station);
      mount.rotation.y = -th;
      const levels = coax ? [1, -1] : [1];
      levels.forEach((s, k) => {
        const baseY = s * (outer * 0.65 + motorH / 2);
        const m = this.mesh(new THREE.CylinderGeometry(motorD / 2, motorD / 2, motorH, 40), MAT.bell, station);
        m.position.y = baseY;
        const band = this.mesh(new THREE.CylinderGeometry(motorD / 2 + 0.001, motorD / 2 + 0.001, motorH * 0.18, 40), MAT.accent, station);
        band.position.y = baseY + s * motorH * 0.22;
        const propY = baseY + s * (motorH / 2 + 0.012);
        const spin = ((i + k) % 2 === 0 ? 1 : -1);
        this.rotor(station, r, propY, spin);
        tipY.push(propY);
      });
      // ESC pod under the arm (discrete) or integrated drive housing
      const esc = this.mesh(new THREE.BoxGeometry(motorD * 0.8, outer * 0.6, outer * 1.2), MAT.esc);
      esc.position.copy(dir.clone().multiplyScalar(R - motorD * 0.95)); esc.position.y = armY - outer * 0.8; esc.rotation.y = -th;
    }

    // Batteries on top plate
    const packs = r.elec.series * r.elec.parallel;
    const packKg = P.battery.massG / 1000;
    const vol = packKg / 1600;                                  // m³ (≈1.6 kg/L)
    const bl = Math.cbrt(vol * 2.2), bw = Math.cbrt(vol) * 0.85, bh = vol / (bl * bw);
    const cols = Math.ceil(Math.sqrt(packs));
    const rows = Math.ceil(packs / cols);
    const by0 = top.position.y + plateT / 2;
    // Pack position from the balance layout: on the top plate or hung under the hub, slid fore/aft.
    const lay = r.mp?.layout || {}, under = lay.batteryPos === 'bottom', bx0 = (lay.batteryX || 0) / 1000;
    const byB = bot.position.y - plateT / 2;
    for (let k = 0; k < packs; k++) {
      const cx = bx0 + ((k % cols) - (cols - 1) / 2) * (bw + 0.01);
      const cz = (Math.floor(k / cols) - (rows - 1) / 2) * (bl + 0.01);
      const b = this.mesh(new THREE.BoxGeometry(bw, bh, bl), MAT.battery);
      b.position.set(cx, under ? byB - bh / 2 - 0.006 : by0 + bh / 2 + 0.003, cz);
      const lab = this.mesh(new THREE.BoxGeometry(bw * 1.002, bh * 0.22, bl * 0.6), MAT.batteryLabel, b);
      lab.position.y = 0;
    }
    // Avionics: FC + GNSS mast at the front/back
    const fc = this.mesh(new THREE.BoxGeometry(0.09, 0.03, 0.05), MAT.avionics);
    fc.position.set(hubR * 0.6, by0 + 0.02, 0);
    const mastH = 0.12 + hubR * 0.4;
    const mast = this.mesh(new THREE.CylinderGeometry(0.006, 0.006, mastH, 12), MAT.carbon);
    mast.position.set(-hubR * 0.65, by0 + mastH / 2, 0);
    const puck = this.mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.018, 24), MAT.avionics);
    puck.position.set(-hubR * 0.65, by0 + mastH, 0);

    // Landing gear (two skids) sized by gear class.
    const gearH = { 'lg-light': 0.22, 'lg-medium': 0.32, 'lg-heavy': 0.45, 'lg-xl': 0.62, 'lg-500': 0.85, 'lg-1200': 1.1, 'lg-2000': 1.25 }[P.gear?.id] || 0.3;
    const gTube = Math.max(0.012, outer * 0.55);
    const yBot = bot.position.y - plateT / 2;
    const skidZ = hubR * 1.05, skidL = hubR * 2.6, yS = yBot - gearH;
    for (const s of [-1, 1]) {
      const skid = this.mesh(new THREE.CylinderGeometry(gTube / 2, gTube / 2, skidL, 20).rotateZ(Math.PI / 2), MAT.gear);
      skid.position.set(0, yS, s * skidZ);
      for (const fx of [-1, 1]) {
        const p0 = new THREE.Vector3(fx * hubR * 0.55, yBot, s * hubR * 0.45);
        const p1 = new THREE.Vector3(fx * hubR * 0.75, yS, s * skidZ);
        const len = p0.distanceTo(p1);
        const leg = this.mesh(new THREE.CylinderGeometry(gTube / 2, gTube / 2, len, 16), MAT.gear);
        leg.position.copy(p0.clone().add(p1).multiplyScalar(0.5));
        leg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), p1.clone().sub(p0).normalize());
      }
    }
    // Mission equipment (class-representative shapes, scaled by mass).
    const items = r.equip?.items || [];
    const find = (k) => items.find((e) => e.kind === k);
    const kgOf = (e) => (e.massG || 0) / 1000;
    let frontX = hubR * 0.7;
    for (const e of items.filter((x) => x.kind === 'camera' || x.kind === 'lidar')) {
      const rad = 0.04 + 0.05 * Math.cbrt(kgOf(e));
      const yoke = this.mesh(new THREE.BoxGeometry(rad * 0.5, rad * 1.1, rad * 2.3), MAT.aluDark);
      yoke.position.set(frontX, yBot - rad * 0.55, 0);
      const head = e.kind === 'lidar'
        ? this.mesh(new THREE.CylinderGeometry(rad * 0.9, rad * 0.9, rad * 1.6, 28), MAT.avionics)
        : this.mesh(new THREE.SphereGeometry(rad, 28, 18), MAT.avionics);
      head.position.set(frontX, yBot - rad * 1.5, 0);
      const lens = this.mesh(new THREE.CylinderGeometry(rad * 0.35, rad * 0.35, rad * 0.25, 20).rotateZ(Math.PI / 2), MAT.accent);
      lens.position.set(frontX + rad * (e.kind === 'lidar' ? 0.9 : 0.95), yBot - rad * 1.5, 0);
      frontX -= rad * 2.6;
    }
    for (const e of items.filter((x) => x.kind === 'light')) {
      const sz = 0.05 + 0.05 * Math.cbrt(kgOf(e));
      const box = this.mesh(new THREE.BoxGeometry(sz * 1.2, sz, sz * 1.4), MAT.esc);
      box.position.set(-hubR * 0.45, yBot - sz / 2, (items.indexOf(e) % 2 ? 1 : -1) * hubR * 0.4);
    }
    // Contact tools: a boom above the top plate reaching past the rotor tips, end-effector at its tip.
    items.filter((x) => x.kind === 'tool').forEach((e, k) => {
      const reach = R + D / 2 + 0.12, sz = 0.05 + 0.06 * Math.cbrt(kgOf(e)), yB = by0 + 0.06 + k * sz * 1.6;
      const z = (k % 2 ? 1 : -1) * k * sz;
      const boom = this.mesh(new THREE.CylinderGeometry(0.014, 0.014, reach, 12).rotateZ(Math.PI / 2), MAT.aluDark);
      boom.position.set(reach / 2, yB, z);
      const mount = this.mesh(new THREE.BoxGeometry(sz * 1.4, sz * 0.8, sz * 1.4), MAT.aluDark);
      mount.position.set(0, yB - sz * 0.2, z);
      const eff = this.mesh(new THREE.BoxGeometry(sz * 0.9, sz, sz * 1.2), MAT.esc);
      eff.position.set(reach + sz * 0.45, yB, z);
      const pad = this.mesh(new THREE.CylinderGeometry(sz * 0.45, sz * 0.45, sz * 0.18, 20).rotateZ(Math.PI / 2), MAT.accent);
      pad.position.set(reach + sz * 0.95, yB, z);
    });
    const chute = find('chute');
    if (chute) {
      const rad = 0.04 + 0.06 * Math.cbrt(kgOf(chute)), h = rad * 1.8;
      const can = this.mesh(new THREE.CylinderGeometry(rad, rad, h, 24), MAT.accent);
      can.position.set(-hubR * 0.3, by0 + h / 2, -hubR * 0.45);
    }
    const spray = find('spray');
    if (spray) {
      const vol = (spray.tankL || 10) / 1000;
      const rad = Math.cbrt(vol / (Math.PI * 1.6)), h = rad * 1.6;
      const tank = this.mesh(new THREE.CylinderGeometry(rad, rad * 0.85, h, 32), MAT.payload, this.root, false);
      tank.position.set(0, yBot - h / 2 - 0.01, 0);
      const boomL = Math.min(R * 1.6, skidL * 1.4);
      const boom = this.mesh(new THREE.CylinderGeometry(0.008, 0.008, boomL, 8).rotateX(Math.PI / 2), MAT.aluDark);
      boom.position.set(0, yS + 0.04, 0);
      for (let k = -2; k <= 2; k++) {
        const nz = this.mesh(new THREE.ConeGeometry(0.012, 0.035, 10).rotateX(Math.PI), MAT.accent);
        nz.position.set(0, yS + 0.02, (k * boomL) / 5);
      }
    }
    const hook = find('hook');
    const pay = design.mission.payloadKg;
    // Payload envelope (≈0.5 kg/L): sling load on the hook line, liquid in the tank, else under the hub.
    if (pay > 0 && !spray) {
      const px0 = (r.mp?.layout?.payloadX || 0) / 1000;
      const side = hook ? Math.cbrt(pay / 500) : Math.min(Math.cbrt(pay / 500), gearH * 0.8, skidZ * 1.6);
      const lineLen = hook ? Math.max(0.6, R * 0.6) : 0;
      if (hook) {
        const line = this.mesh(new THREE.CylinderGeometry(0.004, 0.004, (yBot - yS) + lineLen, 6), MAT.aluDark, this.root, false);
        line.position.set(px0, (yBot + yS - lineLen) / 2, 0);
        const blk = this.mesh(new THREE.BoxGeometry(0.06, 0.09, 0.04), MAT.accent);
        blk.position.set(px0, yS - lineLen + 0.045, 0);
      }
      const geo = find('box') ? new THREE.CapsuleGeometry(side * 0.42, side * 0.7, 6, 18).rotateZ(Math.PI / 2) : new THREE.BoxGeometry(side * 1.2, side * 0.8, side);
      const box = this.mesh(geo, MAT.payload, this.root, false);
      box.position.set(px0, hook ? yS - lineLen - side * 0.4 : yBot - 0.02 - side * 0.4, 0);
      const e = new THREE.LineSegments(new THREE.EdgesGeometry(geo), MAT.payloadEdge);
      e.position.copy(box.position); this.root.add(e);
    }

    // Alternative power: generator / fuel-cell stack, fuel tank or H₂ cylinders and
    // the tether, hung under the hub (sizes from mass and volume, indicative).
    const ps = r.power;
    if (ps && ps.type !== 'battery') {
      const unitKg = ps.items[0]?.kg || 0;
      if (ps.type === 'tether') {
        const am = Math.cbrt(unitKg / 900);
        const mod = this.mesh(new THREE.BoxGeometry(am * 1.3, am * 0.6, am), MAT.esc);
        mod.position.set(-hubR * 0.15, yBot - am * 0.3 - 0.01, 0);
        const drop = Math.max(0.8, R * 1.2);
        const cable = this.mesh(new THREE.CylinderGeometry(0.0035, 0.0035, drop, 6), MAT.batteryLabel, this.root, false);
        cable.position.set(-hubR * 0.15, yBot - am * 0.6 - drop / 2, 0);
        cable.userData.noExport = true;
      } else {
        const dens = ps.type === 'hybrid' ? 1100 : 700;            // kg/m³ of the packaged unit
        const v = unitKg / dens, ul = Math.cbrt(v * 1.6), uw = Math.cbrt(v) * 0.9, uh = v / (ul * uw);
        const unit = this.mesh(new THREE.BoxGeometry(ul, uh, uw), ps.type === 'hybrid' ? MAT.aluDark : MAT.esc);
        unit.position.set(-hubR * 0.15 - ul * 0.25, yBot - uh / 2 - 0.006, 0);
        if (ps.type === 'hybrid') {
          const tv = Math.max(0.5, ps.fuelL) / 1000, td = Math.cbrt(tv * 4 / (Math.PI * 2.2)), tl = td * 2.2;
          const tank = this.mesh(new THREE.CapsuleGeometry(td / 2, Math.max(0.001, tl - td), 6, 18).rotateZ(Math.PI / 2), MAT.avionics);
          tank.position.set(hubR * 0.15 + tl * 0.2, yBot - td / 2 - 0.006, uw / 2 + td / 2 + 0.01);
        } else {
          const t = ps.tank, n = ps.tanks || 0;
          const L = t ? t.L : ps.unit?.tankIncl?.L || 0;
          const cnt = t ? n : ps.unit?.tankIncl ? 1 : 0;
          for (let k = 0; k < cnt; k++) {
            const td = Math.cbrt(L / 1000 * 4 / (Math.PI * 3)) * 1.15, tl = td * 3;   // type-IV cylinder L/D ≈ 3, wall included
            const cyl = this.mesh(new THREE.CapsuleGeometry(td / 2, tl - td, 8, 24).rotateZ(Math.PI / 2), MAT.alu);
            cyl.position.set(hubR * 0.15, yBot - td / 2 - 0.006 - (k >> 1) * (td + 0.01), (k % 2 ? -1 : 1) * (uw / 2 + td / 2 + 0.01));
          }
        }
      }
    }

    // Centre of gravity: checkered sphere, drawn on top of the airframe.
    if (r.mp) {
      const cg = new THREE.Group(), rad = 0.018 + hubR * 0.06;
      for (let o = 0; o < 8; o++) {
        const g = new THREE.SphereGeometry(rad, 10, 6, (o % 4) * Math.PI / 2, Math.PI / 2, o < 4 ? 0 : Math.PI / 2, Math.PI / 2);
        const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: (o + (o < 4 ? 0 : 1)) % 2 ? 0x0d0f13 : 0xf2f4f7, depthTest: false }));
        m.renderOrder = 20; m.userData.noExport = true; cg.add(m);
      }
      cg.position.set(r.mp.cg.x, r.mp.cg.y, r.mp.cg.z);
      cg.userData.cog = true;
      this.root.add(cg);
    }

    // Dimensions (wheelbase across diagonal, rotor Ø, arm length, height)
    const th0 = off, th2 = off + Math.PI;
    const pA = new THREE.Vector3(Math.cos(th0) * R, 0, Math.sin(th0) * R);
    const yTop = Math.max(...tipY) + 0.02;
    if (nArms % 2 === 0) {
      const pB = new THREE.Vector3(Math.cos(th2) * R, 0, Math.sin(th2) * R);
      this.dimension(pA, pB, `Wheelbase ${(r.geom.wheelbase * 1000).toFixed(0)} mm`, new THREE.Vector3(0, yTop + 0.05, 0));
    } else {
      this.dimension(new THREE.Vector3(), pA, `R ${(R * 1000).toFixed(0)} mm`, new THREE.Vector3(0, yTop + 0.05, 0));
    }
    const c1 = new THREE.Vector3(Math.cos(off + 2 * Math.PI / nArms) * R, yTop, Math.sin(off + 2 * Math.PI / nArms) * R);
    const radial = new THREE.Vector3(Math.cos(off + 2 * Math.PI / nArms), 0, Math.sin(off + 2 * Math.PI / nArms));
    const tang = new THREE.Vector3(-radial.z, 0, radial.x);
    this.dimension(c1.clone().addScaledVector(tang, -D / 2), c1.clone().addScaledVector(tang, D / 2), `Rotor Ø ${(D * 1000).toFixed(0)} mm (${P.prop.diaIn}")`);
    this.dimension(new THREE.Vector3(r.geom.span / 2 * 0 + 0, yS, -skidZ - 0.08), new THREE.Vector3(0, yTop, -skidZ - 0.08),
      `H ≈ ${((yTop - yS) * 1000).toFixed(0)} mm`, new THREE.Vector3(0, 0, -R * 0.0));

    // Ground grid sized to span
    this.size = r.geom.span;
    const gs = Math.ceil(this.size * 1.6 * 2) / 2;
    const grid = new THREE.GridHelper(gs, Math.round(gs / 0.1), 0x2c333d, 0x20252c);
    grid.position.y = yS - gTube / 2;
    this.envGroup.add(grid);
    const shadowPlane = new THREE.Mesh(new THREE.PlaneGeometry(gs, gs), new THREE.ShadowMaterial({ opacity: 0.35 }));
    shadowPlane.rotation.x = -Math.PI / 2; shadowPlane.position.y = grid.position.y + 0.001; shadowPlane.receiveShadow = true;
    this.envGroup.add(shadowPlane);
    const cam = this.key.shadow.camera; const e = this.size;
    cam.left = -e; cam.right = e; cam.top = e; cam.bottom = -e; cam.near = 0.1; cam.far = 20; cam.updateProjectionMatrix();
    this.key.position.set(e * 1.2, e * 3, e * 0.8);

    this.set('discs', this.opts.discs);
    this.set('dims', this.opts.dims);
    if (!this._framed || this._lastSize !== Math.round(this.size * 20)) { this.view('iso'); this._framed = true; this._lastSize = Math.round(this.size * 20); }
  }

  view(name) {
    const d = this.size * 1.25 + 0.4;
    const t = new THREE.Vector3(0, 0, 0);
    const pos = {
      iso: new THREE.Vector3(d * 0.75, d * 0.55, d * 0.75),
      top: new THREE.Vector3(0.0001, d * 1.25, 0),
      front: new THREE.Vector3(d * 1.15, 0.05, 0),
      side: new THREE.Vector3(0, 0.05, d * 1.15),
    }[name];
    this.camera.position.copy(pos);
    this.controls.target.copy(t);
    this.camera.up.set(name === 'top' ? -1 : 0, name === 'top' ? 0 : 1, 0);
    this.camera.lookAt(t);
    this.controls.update();
  }

  exportSTL(filename) {
    const g = new THREE.Group();
    this.root.traverse((o) => {
      if (o.isMesh && !o.userData.disc && !o.userData.noExport && o.material !== MAT.payload) {
        const c = new THREE.Mesh(o.geometry, o.material);
        o.updateWorldMatrix(true, false);
        c.applyMatrix4(o.matrixWorld);
        // Convert Y-up metres to Z-up millimetres for CAD import.
        g.add(c);
      }
    });
    g.rotation.x = Math.PI / 2; g.scale.setScalar(1000); g.updateMatrixWorld(true);
    const data = new STLExporter().parse(g, { binary: true });
    download(new Blob([data], { type: 'model/stl' }), filename);
  }

  exportPNG(filename) {
    this.renderer.render(this.scene, this.camera);
    this.renderer.domElement.toBlob((b) => download(b, filename));
  }
}

export function download(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
