import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { getMaterial } from '../materials/proceduralMaterials.js';

function mat(key) {
  return typeof key === 'string' ? getMaterial(key) : key;
}

// Cached soft radial contact shadow texture (zero-cost grounding AO for mobile & desktop)
let contactShadowMat = null;
function getContactShadowMaterial() {
  if (contactShadowMat) return contactShadowMat;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(size / 2, size / 2, size * 0.08, size / 2, size / 2, size * 0.49);
  grad.addColorStop(0, 'rgba(15, 18, 22, 0.42)');
  grad.addColorStop(0.55, 'rgba(15, 18, 22, 0.16)');
  grad.addColorStop(1, 'rgba(15, 18, 22, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  contactShadowMat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  return contactShadowMat;
}

export function addContactShadow(parent, x, y, z, w, d, opacity = 1.0) {
  const m = getContactShadowMaterial();
  const useMat = opacity < 0.99 ? m.clone() : m;
  if (opacity < 0.99) {
    useMat.opacity = opacity;
    useMat.userData = { disposable: true };
  }
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(w, d), useMat);
  plane.rotation.x = -Math.PI / 2;
  plane.position.set(x, y + 0.004, z);
  parent.add(plane);
  return plane;
}

export function addRounded(parent, w, h, d, x, y, z, matKey, radius = 0.03, cast = true, segs = 3) {
  const r = Math.min(radius, w * 0.45, h * 0.45, d * 0.45);
  const mesh = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, segs, r), mat(matKey));
  mesh.position.set(x, y, z);
  mesh.castShadow = cast;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

export function addBox(parent, w, h, d, x, y, z, matKey, cast = true) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(matKey));
  mesh.position.set(x, y, z);
  mesh.castShadow = cast;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

/**
 * Curved gooseneck chrome faucet using TubeGeometry.
 */
export function buildFaucet(parent, x, y, z, rotY = 0, height = 0.22) {
  const g = new THREE.Group();
  const chrome = getMaterial('chrome');
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, height * 0.85, 0),
    new THREE.Vector3(0.02, height, 0),
    new THREE.Vector3(0.11, height * 0.96, 0),
    new THREE.Vector3(0.13, height * 0.72, 0)
  ]);
  const spout = new THREE.Mesh(new THREE.TubeGeometry(curve, 14, 0.011, 8, false), chrome);
  spout.castShadow = true;
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.025, 0.03, 12), chrome);
  base.position.y = 0.015;
  const lever = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.012, 0.065), chrome);
  lever.position.set(0, 0.055, 0.032);
  g.add(spout, base, lever);
  g.position.set(x, y, z);
  g.rotation.y = rotY;
  parent.add(g);
  return g;
}

/**
 * Realistic ceramic pot + soil + arching stems + layered green leaf cards.
 */
export function buildPottedPlant(parent, x, y, z, scale = 1.0, potMat = 'ceramic_white') {
  const g = new THREE.Group();
  const potProfile = [
    new THREE.Vector2(0.01, 0),
    new THREE.Vector2(0.1 * scale, 0),
    new THREE.Vector2(0.135 * scale, 0.22 * scale),
    new THREE.Vector2(0.145 * scale, 0.24 * scale),
    new THREE.Vector2(0.125 * scale, 0.24 * scale)
  ];
  const pot = new THREE.Mesh(new THREE.LatheGeometry(potProfile, 16), mat(potMat));
  pot.castShadow = true;
  pot.receiveShadow = true;
  g.add(pot);

  const soil = new THREE.Mesh(
    new THREE.CylinderGeometry(0.122 * scale, 0.12 * scale, 0.02 * scale, 14),
    getMaterial('dark_timber_plank')
  );
  soil.position.y = 0.215 * scale;
  g.add(soil);

  const leafMat = new THREE.MeshStandardMaterial({
    color: 0x356b38,
    roughness: 0.68,
    side: THREE.DoubleSide
  });
  leafMat.userData = { disposable: true };
  const leafDarkMat = new THREE.MeshStandardMaterial({
    color: 0x265229,
    roughness: 0.72,
    side: THREE.DoubleSide
  });
  leafDarkMat.userData = { disposable: true };

  // Curved leaf blade shape
  const ls = new THREE.Shape();
  ls.moveTo(0, 0);
  ls.quadraticCurveTo(0.075 * scale, 0.1 * scale, 0, 0.28 * scale);
  ls.quadraticCurveTo(-0.075 * scale, 0.1 * scale, 0, 0);
  const leafGeo = new THREE.ShapeGeometry(ls, 5);

  const count = 9;
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + (i % 2) * 0.2;
    const tilt = 0.32 + (i % 3) * 0.22;
    const leaf = new THREE.Mesh(leafGeo, i % 2 === 0 ? leafMat : leafDarkMat);
    leaf.position.set(
      Math.cos(angle) * 0.03 * scale,
      (0.24 + (i % 3) * 0.08) * scale,
      Math.sin(angle) * 0.03 * scale
    );
    leaf.rotation.order = 'YXZ';
    leaf.rotation.y = -angle + Math.PI / 2;
    leaf.rotation.x = tilt;
    leaf.scale.setScalar(0.85 + (i % 3) * 0.18);
    leaf.castShadow = true;
    g.add(leaf);
  }

  if (scale >= 0.7) {
    addContactShadow(g, 0, 0, 0, 0.42 * scale, 0.42 * scale, 0.85);
  }
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

/**
 * Framed canvas print with crisp outer border.
 */
export function buildFramedArt(parent, x, y, z, rotY, w, h, artMatKey, frameMatKey = 'dark_metal') {
  const g = new THREE.Group();
  const fw = 0.03;
  const fd = 0.032;
  addBox(g, w + fw * 2, fw, fd, 0, h / 2 + fw / 2, 0, frameMatKey, false);
  addBox(g, w + fw * 2, fw, fd, 0, -h / 2 - fw / 2, 0, frameMatKey, false);
  addBox(g, fw, h, fd, -w / 2 - fw / 2, 0, 0, frameMatKey, false);
  addBox(g, fw, h, fd, w / 2 + fw / 2, 0, 0, frameMatKey, false);
  addBox(g, w, h, 0.015, 0, 0, -0.005, artMatKey, false);
  g.position.set(x, y, z);
  g.rotation.y = rotY;
  parent.add(g);
  return g;
}

/**
 * Bar stool with rounded cushion, 4 tapered splayed legs, and metallic footrest ring.
 */
export function buildBarStool(parent, x, y, z, seatMat = 'oak_wood', legMat = 'dark_metal', seatH = 0.66, seatR = 0.175, cushionH = 0.055) {
  const g = new THREE.Group();
  const seat = new THREE.Mesh(
    new THREE.CylinderGeometry(seatR, seatR * 0.96, cushionH, 20),
    mat(seatMat)
  );
  seat.position.y = seatH;
  seat.castShadow = true;
  seat.receiveShadow = true;
  g.add(seat);

  const lMat = mat(legMat);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const leg = new THREE.Mesh(
      new THREE.CylinderGeometry(0.013, 0.01, seatH, 8),
      lMat
    );
    const rx = Math.cos(a);
    const rz = Math.sin(a);
    leg.position.set(rx * 0.115, seatH * 0.48, rz * 0.115);
    leg.rotation.z = rx * 0.12;
    leg.rotation.x = -rz * 0.12;
    leg.castShadow = true;
    g.add(leg);
  }

  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.135, 0.01, 8, 20), lMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = seatH * 0.34;
  g.add(ring);

  addContactShadow(g, 0, 0, 0, seatR * 2.5, seatR * 2.5, 0.78);

  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

/**
 * Small warm desk lamp with circular base, angled arm, and glowing cone shade.
 */
export function buildDeskLamp(parent, x, y, z, rotY = 0) {
  const g = new THREE.Group();
  const metal = getMaterial('dark_metal');
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.072, 0.02, 16), metal);
  base.position.y = 0.01;
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.009, 0.28, 8), metal);
  stem.position.set(-0.02, 0.15, 0);
  stem.rotation.z = -0.18;
  const shade = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.11, 16, 1, true), metal);
  shade.position.set(0.03, 0.26, 0);
  shade.rotation.z = 0.45;
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.028, 12, 10), getMaterial('led_warm'));
  bulb.position.set(0.04, 0.24, 0);
  g.add(base, stem, shade, bulb);
  g.position.set(x, y, z);
  g.rotation.y = rotY;
  parent.add(g);
  return g;
}

/**
 * Modern sculpted toilet WC (rounded ceramic bowl, seat lid, slim cistern, chrome flush plate).
 */
export function buildToiletWC(parent, x, y, z, rotY = 0) {
  const g = new THREE.Group();
  const ceramic = getMaterial('ceramic_white');
  // Cistern
  addRounded(g, 0.38, 0.44, 0.16, 0, 0.62, 0.22, ceramic, 0.025);
  // Chrome dual-flush button plate
  addBox(g, 0.12, 0.055, 0.012, 0, 0.72, 0.135, 'chrome', false);
  // Pedestal base
  const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.12, 0.36, 16), ceramic);
  ped.scale.set(1.0, 1.0, 1.3);
  ped.position.set(0, 0.18, -0.02);
  ped.castShadow = true;
  g.add(ped);
  // Rounded bowl + lid
  const bowl = new THREE.Mesh(new THREE.SphereGeometry(0.19, 18, 12), ceramic);
  bowl.scale.set(0.95, 0.55, 1.25);
  bowl.position.set(0, 0.34, -0.08);
  bowl.castShadow = true;
  g.add(bowl);
  const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.175, 0.032, 18), ceramic);
  lid.scale.set(0.98, 1.0, 1.22);
  lid.position.set(0, 0.425, -0.075);
  g.add(lid);

  addContactShadow(g, 0, 0, 0.02, 0.56, 0.72, 0.85);

  g.position.set(x, y, z);
  g.rotation.y = rotY;
  parent.add(g);
  return g;
}

/**
 * Modern platform bed with rounded mattress, folded duvet, accent throw, and two pillows.
 * headSide: 'north' (-Z) | 'south' (+Z)
 */
export function buildModernBed(parent, x, y, z, w = 1.4, d = 1.94, headSide = 'south', isSingle = false) {
  const g = new THREE.Group();
  const s = headSide === 'south' ? 1 : -1;

  // Oak bed frame + 4 short legs
  [
    [-w / 2 + 0.08, -d / 2 + 0.08],
    [w / 2 - 0.08, -d / 2 + 0.08],
    [-w / 2 + 0.08, d / 2 - 0.08],
    [w / 2 - 0.08, d / 2 - 0.08]
  ].forEach(([lx, lz]) => {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.02, 0.14, 10), getMaterial('oak_wood'));
    leg.position.set(lx, 0.07, lz);
    leg.castShadow = true;
    g.add(leg);
  });
  addRounded(g, w, 0.14, d, 0, 0.18, 0, 'oak_wood', 0.02);

  // Plush rounded white mattress
  addRounded(g, w - 0.05, 0.18, d - 0.05, 0, 0.34, 0, 'bed_linen', 0.045);

  // Folded navy-accented duvet & cream runner blanket
  addRounded(g, w - 0.02, 0.1, d * 0.66, 0, 0.425, -s * d * 0.14, 'navy_accent_wall', 0.04);
  addRounded(g, w + 0.01, 0.045, d * 0.16, 0, 0.46, -s * d * 0.34, 'cushion_cream', 0.02);

  // Single centered plush pillow (single bed) or two pillows (double bed)
  if (isSingle) {
    addRounded(g, w * 0.72, 0.13, 0.38, 0, 0.48, s * (d / 2 - 0.28), 'ceramic_white', 0.055);
  } else {
    addRounded(g, w * 0.4, 0.13, 0.38, -w * 0.22, 0.48, s * (d / 2 - 0.28), 'ceramic_white', 0.055);
    addRounded(g, w * 0.4, 0.13, 0.38, w * 0.22, 0.48, s * (d / 2 - 0.28), 'ceramic_white', 0.055);
  }

  // Subtle low upholstered headboard
  addRounded(g, w, 0.56, 0.08, 0, 0.54, s * (d / 2 - 0.02), 'sofa_charcoal', 0.03);

  addContactShadow(g, 0, 0, 0, w * 1.28, d * 1.15, 0.9);

  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

/**
 * Rounded wicker lounge sofa with cream seat/back cushions + throw pillows.
 */
export function buildWickerSofa(parent, x, y, z, w = 1.62, d = 0.8) {
  const g = new THREE.Group();
  // Woven dark wicker base & arms
  addRounded(g, w, 0.3, d, 0, 0.152, 0, 'wicker_dark', 0.035);
  addRounded(g, 0.12, 0.54, d, -w / 2 + 0.06, 0.272, 0, 'wicker_dark', 0.035);
  addRounded(g, 0.12, 0.54, d, w / 2 - 0.06, 0.272, 0, 'wicker_dark', 0.035);
  addRounded(g, w, 0.58, 0.1, 0, 0.292, -d / 2 + 0.05, 'wicker_dark', 0.035);

  // 2 plush cream seat cushions
  const cw = (w - 0.28) / 2;
  addRounded(g, cw - 0.02, 0.13, d - 0.16, -cw / 2, 0.365, 0.03, 'cushion_cream', 0.045);
  addRounded(g, cw - 0.02, 0.13, d - 0.16, cw / 2, 0.365, 0.03, 'cushion_cream', 0.045);

  // 3 soft angled back cushions
  const bw = (w - 0.3) / 3;
  [-bw, 0, bw].forEach(bx => {
    const bc = addRounded(g, bw - 0.02, 0.38, 0.16, bx, 0.62, -d / 2 + 0.18, 'cushion_cream', 0.05);
    bc.rotation.x = -0.14;
  });

  // Accent throw pillow
  const tp = addRounded(g, 0.28, 0.26, 0.1, -w * 0.34, 0.54, 0.04, 'armchair_plum', 0.04);
  tp.rotation.z = 0.24;
  tp.rotation.y = 0.2;

  addContactShadow(g, 0, 0, 0, w * 1.18, d * 1.24, 0.85);

  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

/**
 * Burgundy wingback armchair with angled oak legs.
 */
export function buildAccentArmchair(parent, x, y, z, rotY = 0) {
  const g = new THREE.Group();
  [
    [-0.19, -0.19],
    [0.19, -0.19],
    [-0.19, 0.19],
    [0.19, 0.19]
  ].forEach(([lx, lz]) => {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.013, 0.2, 8), getMaterial('oak_wood'));
    leg.position.set(lx, 0.1, lz);
    leg.castShadow = true;
    g.add(leg);
  });
  addRounded(g, 0.5, 0.14, 0.52, 0, 0.26, 0, 'armchair_plum', 0.045);
  const back = addRounded(g, 0.5, 0.58, 0.14, 0, 0.58, -0.2, 'armchair_plum', 0.05);
  back.rotation.x = -0.15;
  addRounded(g, 0.09, 0.24, 0.44, -0.24, 0.42, -0.02, 'armchair_plum', 0.035);
  addRounded(g, 0.09, 0.24, 0.44, 0.24, 0.42, -0.02, 'armchair_plum', 0.035);

  addContactShadow(g, 0, 0, 0, 0.78, 0.78, 0.82);

  g.position.set(x, y, z);
  g.rotation.y = rotY;
  parent.add(g);
  return g;
}

/**
 * Sculpted inflatable Lay-Z-Spa hot tub with rounded torus rim + padded inset cover.
 */
export function buildLayZSpa(parent, x, y, z, radius = 0.74) {
  const g = new THREE.Group();
  const shell = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius * 0.98, 0.56, 28),
    getMaterial('spa_shell')
  );
  shell.position.y = 0.28;
  shell.castShadow = true;
  shell.receiveShadow = true;
  g.add(shell);

  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(radius - 0.08, 0.095, 14, 28),
    getMaterial('spa_shell')
  );
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.55;
  rim.castShadow = true;
  g.add(rim);

  const cover = new THREE.Mesh(
    new THREE.CylinderGeometry(radius - 0.14, radius - 0.14, 0.05, 24),
    getMaterial('spa_cover')
  );
  cover.position.y = 0.57;
  g.add(cover);

  addContactShadow(g, 0, 0, 0, radius * 2.35, radius * 2.35, 0.92);

  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

/**
 * Countertop decorative fruit bowl with ceramic bowl + spheres (oranges/apples/limes).
 */
export function buildFruitBowl(parent, x, y, z) {
  const g = new THREE.Group();
  const bowlProfile = [
    new THREE.Vector2(0.01, 0),
    new THREE.Vector2(0.06, 0),
    new THREE.Vector2(0.135, 0.065),
    new THREE.Vector2(0.125, 0.072),
    new THREE.Vector2(0.055, 0.015)
  ];
  const bowl = new THREE.Mesh(new THREE.LatheGeometry(bowlProfile, 16), getMaterial('dark_timber_plank'));
  bowl.castShadow = true;
  g.add(bowl);

  const fruits = [
    [0, 0.055, 0, 0xea580c],
    [0.055, 0.05, 0.025, 0xdc2626],
    [-0.05, 0.052, 0.03, 0x84cc16],
    [0.01, 0.05, -0.055, 0xfacc15],
    [-0.035, 0.09, -0.01, 0xf97316]
  ];
  fruits.forEach(([fx, fy, fz, col]) => {
    const fm = new THREE.MeshStandardMaterial({ color: col, roughness: 0.42 });
    fm.userData = { disposable: true };
    const f = new THREE.Mesh(
      new THREE.SphereGeometry(0.034, 10, 10),
      fm
    );
    f.position.set(fx, fy, fz);
    g.add(f);
  });

  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

/**
 * Colorful glass liquor bottles arrayed neatly on a bar shelf.
 */
export function buildBottleCluster(parent, x, y, z, width = 1.0, count = 8) {
  const g = new THREE.Group();
  const colors = [0x15803d, 0x92400e, 0xd97706, 0x0ea5e9, 0xbe123c, 0x1e293b, 0x166534, 0xb45309];
  for (let i = 0; i < count; i++) {
    const bx = -width / 2 + 0.08 + (i / Math.max(1, count - 1)) * (width - 0.16);
    const bh = 0.16 + (i % 3) * 0.045;
    const bm = new THREE.MeshStandardMaterial({
      color: colors[i % colors.length],
      roughness: 0.18,
      metalness: 0.12
    });
    bm.userData = { disposable: true };
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.028, bh, 10), bm);
    body.position.set(bx, bh / 2, (i % 2 === 0 ? -0.02 : 0.02));
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.016, 0.07, 8), bm);
    neck.position.set(bx, bh + 0.03, (i % 2 === 0 ? -0.02 : 0.02));
    g.add(body, neck);
  }
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

/**
 * L-shaped sectional sofa (main back along -X or +X wall, chaise extending forward).
 * Local coords: back along +X (against East wall when rotY=0), seat faces -X (West).
 * chaiseSide: 'north' (-Z) | 'south' (+Z).
 */
export function buildSectionalSofa(parent, x, y, z, rotY = 0, opts = {}) {
  const g = new THREE.Group();
  const mainLen = opts.mainLen ?? 3.05;
  const mainD = opts.mainD ?? 0.96;
  const chaiseLen = opts.chaiseLen ?? 1.98;
  const chaiseW = opts.chaiseW ?? 0.98;
  const chaiseSide = opts.chaiseSide === 'south' ? 1 : -1;
  const sofaMat = opts.material || 'sofa_black';
  const pillowMat = opts.pillowMat || 'cushion_cream';

  // Main sofa body along X = [0..-mainD], Z = [-mainLen/2..mainLen/2]
  addRounded(g, mainD, 0.34, mainLen, -mainD / 2, 0.21, 0, sofaMat, 0.035);
  // Continuous low backrest along X ≈ -0.11
  addRounded(g, 0.22, 0.72, mainLen, -0.11, 0.42, 0, sofaMat, 0.045);
  // Wide arm on far end (opposite chaise)
  addRounded(g, mainD, 0.56, 0.2, -mainD / 2, 0.32, -chaiseSide * (mainLen / 2 - 0.1), sofaMat, 0.035);

  // Plush seat cushions (3 along main run)
  const seatCount = 3;
  const segLen = (mainLen - 0.24) / seatCount;
  for (let i = 0; i < seatCount; i++) {
    const cz = -mainLen / 2 + 0.2 + segLen * (i + 0.5) - (chaiseSide === -1 ? 0.14 : 0);
    const czAdj = chaiseSide === -1
      ? -mainLen / 2 + segLen * (i + 0.5)
      : -mainLen / 2 + 0.22 + segLen * (i + 0.5);
    void cz;
    addRounded(g, mainD - 0.24, 0.14, segLen - 0.03, -mainD / 2 - 0.08, 0.4, czAdj, sofaMat, 0.045);
    const backC = addRounded(g, 0.18, 0.38, segLen - 0.06, -0.26, 0.62, czAdj, sofaMat, 0.05);
    backC.rotation.z = 0.14;
  }

  // Chaise lounge extending forward (-X) on chaiseSide end
  const chaiseZ = chaiseSide * (mainLen / 2 - chaiseW / 2);
  addRounded(g, chaiseLen, 0.34, chaiseW, -chaiseLen / 2, 0.21, chaiseZ, sofaMat, 0.04);
  addRounded(g, chaiseLen - 0.22, 0.14, chaiseW - 0.04, -chaiseLen / 2 - 0.08, 0.4, chaiseZ, sofaMat, 0.045);
  // Corner backrest extending partway along outer edge of chaise
  addRounded(g, chaiseLen * 0.52, 0.72, 0.18, -chaiseLen * 0.26, 0.42, chaiseSide * (mainLen / 2 - 0.09), sofaMat, 0.045);

  // Subtle cream & grey throw pillows matching Photo 2
  const p1 = addRounded(g, 0.14, 0.36, 0.38, -0.44, 0.59, chaiseSide * (mainLen / 2 - 0.45), pillowMat, 0.05);
  p1.rotation.z = 0.3;
  p1.rotation.y = 0.22;
  const p2 = addRounded(g, 0.14, 0.34, 0.36, -0.4, 0.59, chaiseSide * (mainLen / 2 - 0.92), 'grey_fabric', 0.05);
  p2.rotation.z = 0.28;

  // Low dark legs/feet shadow base
  addContactShadow(g, -mainD * 0.62, 0, 0, chaiseLen * 1.05, mainLen * 1.12, 0.85);

  g.position.set(x, y, z);
  g.rotation.y = rotY;
  parent.add(g);
  return g;
}

/**
 * Curved olive/brown leather swivel lounge armchair on black 4-star base.
 */
export function buildSwivelArmchair(parent, x, y, z, rotY = 0, matKey = 'leather_olive') {
  const g = new THREE.Group();
  const metal = getMaterial('dark_metal');
  // 4-star pedestal base
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.04, 0.28, 12), metal);
  stem.position.y = 0.16;
  g.add(stem);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.03, 0.04), metal);
    leg.position.set(Math.cos(a) * 0.16, 0.035, Math.sin(a) * 0.16);
    leg.rotation.y = -a;
    g.add(leg);
  }
  // Curved shell seat + tall reclined backrest
  addRounded(g, 0.68, 0.12, 0.62, 0, 0.33, 0.04, matKey, 0.045);
  const back = addRounded(g, 0.66, 0.68, 0.13, 0, 0.66, -0.24, matKey, 0.05);
  back.rotation.x = -0.24;
  // Side bolsters
  addRounded(g, 0.09, 0.22, 0.44, -0.31, 0.46, -0.02, matKey, 0.035);
  addRounded(g, 0.09, 0.22, 0.44, 0.31, 0.46, -0.02, matKey, 0.035);
  addContactShadow(g, 0, 0, 0, 0.92, 0.92, 0.78);
  g.position.set(x, y, z);
  g.rotation.y = rotY;
  parent.add(g);
  return g;
}

/**
 * Organic double-oval smoked black glass coffee table on slender black metal legs.
 */
export function buildGlassCoffeeTable(parent, x, y, z, rotY = 0) {
  const g = new THREE.Group();
  const metal = getMaterial('dark_metal');
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x16181d,
    roughness: 0.08,
    metalness: 0.35,
    reflectivity: 0.95
  });
  glassMat.userData = { disposable: true };

  // Lower smaller oval
  const top1 = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.022, 28), glassMat);
  top1.scale.set(1.25, 1, 0.78);
  top1.position.set(-0.22, 0.34, 0.14);
  // Higher larger oval
  const top2 = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.54, 0.022, 28), glassMat);
  top2.scale.set(1.3, 1, 0.8);
  top2.position.set(0.18, 0.41, -0.06);
  g.add(top1, top2);

  [
    [-0.5, -0.02, 0.34],
    [0.02, 0.36, 0.34],
    [-0.12, -0.28, 0.41],
    [0.58, -0.18, 0.41],
    [0.34, 0.24, 0.41]
  ].forEach(([lx, lz, lh]) => {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.01, lh, 8), metal);
    leg.position.set(lx, lh / 2, lz);
    g.add(leg);
  });
  addContactShadow(g, 0, 0, 0, 1.55, 1.05, 0.65);
  g.position.set(x, y, z);
  g.rotation.y = rotY;
  parent.add(g);
  return g;
}

/**
 * Arched black floor lamp with wide cylindrical taupe drum shade.
 */
export function buildArchedFloorLamp(parent, x, y, z, rotY = 0) {
  const g = new THREE.Group();
  const metal = getMaterial('dark_metal');
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.035, 18), metal);
  base.position.y = 0.018;
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.03, 0),
    new THREE.Vector3(0, 1.35, 0),
    new THREE.Vector3(0.08, 1.88, 0),
    new THREE.Vector3(0.38, 2.02, 0),
    new THREE.Vector3(0.62, 1.9, 0),
    new THREE.Vector3(0.66, 1.7, 0)
  ]);
  const arc = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.012, 8, false), metal);
  const shade = new THREE.Mesh(
    new THREE.CylinderGeometry(0.26, 0.26, 0.28, 24, 1, true),
    getMaterial('lamp_shade_taupe')
  );
  shade.position.set(0.66, 1.58, 0);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), getMaterial('led_warm'));
  bulb.position.set(0.66, 1.58, 0);
  g.add(base, arc, shade, bulb);
  g.position.set(x, y, z);
  g.rotation.y = rotY;
  parent.add(g);
  return g;
}

/**
 * Clear glass-and-chrome TV media console + flat-screen TV (facing +X local).
 */
export function buildTvGlassStand(parent, x, y, z, rotY = 0, tvW = 1.36) {
  const g = new THREE.Group();
  const chrome = getMaterial('chrome');
  const glassMat = getMaterial('glass');
  const sw = tvW + 0.06;
  // 3 clear glass shelves
  [0.12, 0.34, 0.56].forEach(sy => {
    addBox(g, 0.42, 0.018, sw, 0, sy, 0, glassMat, false);
  });
  // 4 chrome corner tubes
  [
    [-0.17, -sw / 2 + 0.06],
    [0.17, -sw / 2 + 0.06],
    [-0.17, sw / 2 - 0.06],
    [0.17, sw / 2 - 0.06]
  ].forEach(([px, pz]) => {
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.56, 10), chrome);
    col.position.set(px, 0.28, pz);
    g.add(col);
  });
  // Subtle books row on lower shelf
  addBox(g, 0.24, 0.18, 0.65, 0.02, 0.22, -0.1, 'sofa_charcoal', false);
  // Thin flat-screen TV standing on top shelf
  addBox(g, 0.04, 0.78, tvW, -0.02, 1.0, 0, 'dark_metal', true);
  addBox(g, 0.014, 0.73, tvW - 0.05, 0.004, 1.0, 0, 'tv_screen_dark', false);
  addBox(g, 0.22, 0.05, 0.24, -0.02, 0.59, 0, 'dark_metal', false);
  addContactShadow(g, 0, 0, 0, 0.58, sw + 0.16, 0.7);
  g.position.set(x, y, z);
  g.rotation.y = rotY;
  parent.add(g);
  return g;
}

/**
 * Full-height plastered chimney breast with dark cast-iron stove insert, hearth slab, and chunky oak mantel.
 * Front face points +X local.
 */
export function buildFireplaceMantel(parent, x, y, z, w = 0.4, d = 1.6, ceilH = 2.75, rotY = 0) {
  const g = new THREE.Group();
  // Full-height plastered pier (back at -w/2, front at +w/2)
  addBox(g, w, ceilH - 0.004, d, 0, ceilH / 2, 0, 'white_plaster', true);
  // Raised black hearth base slab
  addBox(g, w + 0.34, 0.06, d * 0.78, 0.16, 0.03, 0, 'dark_metal', true);
  // Dark cast-iron fireplace surround & glass firebox door
  addBox(g, 0.08, 0.76, d * 0.56, w / 2 + 0.02, 0.48, 0, 'dark_metal', false);
  addBox(g, 0.04, 0.52, d * 0.4, w / 2 + 0.05, 0.5, 0, 'tv_screen_dark', false);
  // Chunky weathered rustic oak mantel beam
  addRounded(g, 0.24, 0.11, d * 0.82, w / 2 + 0.1, 1.14, 0, 'rustic_wood_plank', 0.015);
  // Small glowing candle cylinders on mantel
  [-0.36, -0.1, 0.28].forEach(cz => {
    const c = new THREE.Mesh(
      new THREE.CylinderGeometry(0.038, 0.038, 0.1, 10),
      getMaterial('sofa_charcoal')
    );
    c.position.set(w / 2 + 0.1, 1.24, cz);
    g.add(c);
  });
  g.position.set(x, y, z);
  g.rotation.y = rotY;
  parent.add(g);
  return g;
}

/**
 * Oak rectangular dining table + 6 upholstered grey chairs with black angled legs.
 * Table length runs along Z local.
 */
export function buildDiningTableSet(parent, x, y, z, w = 1.0, d = 2.15, rotY = 0) {
  const g = new THREE.Group();
  const oak = getMaterial('oak_wood');
  const legMat = getMaterial('dark_metal');
  const fabric = getMaterial('grey_fabric');
  // Thick oak tabletop + 4 sturdy square corner legs
  addRounded(g, w, 0.06, d, 0, 0.74, 0, oak, 0.012);
  [
    [-w / 2 + 0.08, -d / 2 + 0.08],
    [w / 2 - 0.08, -d / 2 + 0.08],
    [-w / 2 + 0.08, d / 2 - 0.08],
    [w / 2 - 0.08, d / 2 - 0.08]
  ].forEach(([lx, lz]) => {
    addBox(g, 0.085, 0.72, 0.085, lx, 0.36, lz, oak, true);
  });

  // 6 grey upholstered chairs (3 per side)
  [-1, 1].forEach(side => {
    [-0.64, 0, 0.64].forEach(cz => {
      const ch = new THREE.Group();
      addRounded(ch, 0.44, 0.08, 0.44, 0, 0.45, 0, fabric, 0.025);
      const back = addRounded(ch, 0.08, 0.4, 0.44, side * 0.19, 0.68, 0, fabric, 0.025);
      back.rotation.z = -side * 0.12;
      // 4 angled black spider legs
      [
        [-0.14, -0.14],
        [0.14, -0.14],
        [-0.14, 0.14],
        [0.14, 0.14]
      ].forEach(([lx, lz]) => {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.009, 0.46, 6), legMat);
        leg.position.set(lx, 0.22, lz);
        leg.rotation.z = lx > 0 ? 0.12 : -0.12;
        leg.rotation.x = lz > 0 ? -0.12 : 0.12;
        ch.add(leg);
      });
      ch.position.set(side * (w / 2 + 0.22), 0, cz);
      g.add(ch);
    });
  });

  addContactShadow(g, 0, 0, 0, w + 0.95, d + 0.35, 0.75);
  g.position.set(x, y, z);
  g.rotation.y = rotY;
  parent.add(g);
  return g;
}

/**
 * White open grid wine-rack / bar shelving unit with warm backlit lower cubbies & bottles on top.
 * Front faces +Z local.
 */
export function buildWineRackGrid(parent, x, y, z, w = 1.65, h = 1.62, d = 0.36, rotY = 0) {
  const g = new THREE.Group();
  const trim = getMaterial('white_trim');
  const cols = 4;
  const rows = 4;
  const t = 0.032;
  // Back panel + outer box dividers
  addBox(g, w, h, 0.02, 0, h / 2, -d / 2 + 0.01, 'white_plaster', false);
  for (let c = 0; c <= cols; c++) {
    const cx = -w / 2 + (c / cols) * w;
    addBox(g, t, h, d, cx, h / 2, 0, trim, true);
  }
  for (let r = 0; r <= rows; r++) {
    const ry = (r / rows) * h + (r === 0 ? 0.02 : 0);
    addBox(g, w, t, d, 0, Math.min(ry, h), 0, trim, true);
  }
  // Warm glow strip in bottom-middle cubbies matching Photo 3
  addBox(g, w * 0.85, 0.04, 0.04, 0, h * 0.42, -d / 2 + 0.06, 'led_warm', false);
  // Liquor bottles clustered on top shelf
  buildBottleCluster(g, 0, h + 0.016, 0, w - 0.14, 12);
  // Horizontal wine bottles inside upper-middle cubbies
  const darkGlass = getMaterial('dark_metal');
  for (let c = 0; c < cols; c++) {
    const cx = -w / 2 + ((c + 0.5) / cols) * w;
    const b1 = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.24, 8), darkGlass);
    b1.rotation.x = Math.PI / 2;
    b1.position.set(cx - 0.06, h * 0.62, 0);
    const b2 = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.24, 8), darkGlass);
    b2.rotation.x = Math.PI / 2;
    b2.position.set(cx + 0.06, h * 0.86, 0);
    g.add(b1, b2);
  }
  addContactShadow(g, 0, 0, 0.04, w + 0.16, d + 0.22, 0.78);
  g.position.set(x, y, z);
  g.rotation.y = rotY;
  parent.add(g);
  return g;
}

/**
 * Wide stainless-steel side-by-side double-door American fridge with ice/water dispenser.
 * Front faces -X local (West).
 */
export function buildAmericanFridge(parent, x, y, z, w = 0.72, h = 1.82, d = 0.92, rotY = 0) {
  const g = new THREE.Group();
  const ss = getMaterial('stainless_steel');
  const chrome = getMaterial('chrome');
  const dark = getMaterial('dark_metal');
  addRounded(g, w, h, d, 0, h / 2, 0, ss, 0.025);
  // Vertical center door seam facing -X
  addBox(g, 0.02, h - 0.06, 0.02, -w / 2 - 0.005, h / 2, 0, dark, false);
  // Vertical bar handles
  [-0.08, 0.08].forEach(hz => {
    const hnd = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.78, 10), chrome);
    hnd.position.set(-w / 2 - 0.045, 1.05, hz);
    g.add(hnd);
  });
  // Recessed ice/water dispenser + subtle green digital display on South (left-facing-camera) door
  addBox(g, 0.03, 0.34, 0.2, -w / 2 - 0.002, 1.18, d * 0.24, dark, false);
  const led = new THREE.Mesh(
    new THREE.BoxGeometry(0.01, 0.05, 0.1),
    new THREE.MeshBasicMaterial({ color: 0x4ade80 })
  );
  led.material.userData = { disposable: true };
  led.position.set(-w / 2 - 0.02, 1.29, d * 0.24);
  g.add(led);
  addContactShadow(g, 0, 0, 0, w + 0.22, d + 0.16, 0.85);
  g.position.set(x, y, z);
  g.rotation.y = rotY;
  parent.add(g);
  return g;
}

/**
 * Complete East-wall galley kitchen run for 1a (2.05) running along Z local.
 * Front faces -X local (West, into galley aisle).
 * Runs from z = -len/2 (North doorway side, tall microwave tower) to z = +len/2 (South window side, sink).
 */
export function buildKitchenEastRun(parent, x, y, z, len = 3.68, depth = 0.62) {
  const g = new THREE.Group();
  const whiteCab = getMaterial('ceramic_white');
  const darkTop = getMaterial('kitchen_dark_counter');
  const darkBack = getMaterial('kitchen_dark_backsplash');
  const ss = getMaterial('stainless_steel');
  const chrome = getMaterial('chrome');
  const dark = getMaterial('dark_metal');

  const zStart = -len / 2;
  // 1. Tall white cabinet tower with built-in microwave (North 0.64 m)
  const towerD = 0.64;
  const towerZ = zStart + towerD / 2;
  addRounded(g, depth, 2.22, towerD, 0, 1.11, towerZ, whiteCab, 0.012);
  addBox(g, 0.03, 0.36, 0.5, -depth / 2 - 0.008, 1.38, towerZ, dark, false);
  addBox(g, 0.02, 0.28, 0.34, -depth / 2 - 0.016, 1.38, towerZ - 0.04, ss, false);

  // 2. Wide stainless steel 5-burner gas range & oven + backsplash + hood (0.90 m)
  const rangeD = 0.9;
  const rangeZ = zStart + towerD + rangeD / 2;
  addRounded(g, depth + 0.02, 0.9, rangeD, -0.01, 0.45, rangeZ, ss, 0.012);
  addBox(g, 0.02, 0.52, rangeD - 0.14, -depth / 2 - 0.022, 0.44, rangeZ, dark, false);
  const ovenHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, rangeD - 0.16, 8), chrome);
  ovenHandle.rotation.x = Math.PI / 2;
  ovenHandle.position.set(-depth / 2 - 0.055, 0.72, rangeZ);
  g.add(ovenHandle);
  // Dark burner grates
  addBox(g, depth - 0.1, 0.03, rangeD - 0.08, 0, 0.915, rangeZ, dark, false);
  // Stainless backsplash & range hood
  addBox(g, 0.02, 0.68, rangeD, depth / 2 - 0.02, 1.26, rangeZ, ss, false);
  addBox(g, 0.54, 0.1, rangeD, 0.04, 1.62, rangeZ, ss, true);
  addBox(g, 0.28, 0.64, 0.32, 0.16, 1.98, rangeZ, ss, true);
  addBox(g, 0.14, 0.014, rangeD - 0.22, -0.1, 1.568, rangeZ, 'led_warm', false);

  // 3. Lower white cabinets + dishwasher + dark countertop (remaining South run)
  const runStart = zStart + towerD + rangeD;
  const runD = len - towerD - rangeD;
  const runZ = runStart + runD / 2;
  addRounded(g, depth, 0.88, runD, 0, 0.44, runZ, whiteCab, 0.01);
  // Dishwasher dark control strip near range
  addBox(g, 0.02, 0.09, 0.58, -depth / 2 - 0.008, 0.82, runStart + 0.32, ss, false);
  // Dark stone countertop
  addBox(g, depth + 0.03, 0.04, runD + 0.02, -0.015, 0.9, runZ, darkTop, true);
  // Recessed sink & chrome gooseneck faucet
  const sinkZ = runStart + runD * 0.55;
  addBox(g, 0.42, 0.016, 0.5, -0.02, 0.922, sinkZ, dark, false);
  buildFaucet(g, 0.16, 0.92, sinkZ, Math.PI, 0.24);
  // Dark grey backsplash
  addBox(g, 0.02, 0.62, runD, depth / 2 - 0.02, 1.22, runZ, darkBack, false);
  // White upper cabinets with dark bottom trim rail
  addRounded(g, 0.36, 0.72, runD, depth / 2 - 0.18, 1.9, runZ, whiteCab, 0.01);
  addBox(g, 0.38, 0.025, runD, depth / 2 - 0.18, 1.53, runZ, dark, false);

  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

/**
 * Secondary West-wall galley counter for 1a (2.05) facing +X (East).
 * Includes dark trash bin, white-framed Kallax-style drawer cabinet with dark espresso drawers,
 * black countertop, black air fryer, floating white wall shelf, and coiled black pendant lamp.
 */
export function buildKitchenWestGalley(parent, x, y, z, len = 2.6, depth = 0.4) {
  const g = new THREE.Group();
  const whiteCab = getMaterial('ceramic_white');
  const darkDraw = getMaterial('drawer_espresso');
  const darkTop = getMaterial('kitchen_dark_counter');
  const dark = getMaterial('dark_metal');
  const chrome = getMaterial('chrome');

  const zStart = -len / 2;
  // Dark trash bin at North doorway end
  addRounded(g, 0.32, 0.62, 0.34, 0, 0.31, zStart + 0.18, dark, 0.025);
  // White-framed cabinet with dark espresso drawers (1.62 m)
  const cabLen = 1.62;
  const cabZ = zStart + 0.42 + cabLen / 2;
  addBox(g, depth, 0.86, cabLen, 0, 0.43, cabZ, whiteCab, true);
  // 2 rows × 4 columns of dark drawer fronts
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 4; c++) {
      const dz = cabZ - cabLen / 2 + (c + 0.5) * (cabLen / 4);
      const dy = 0.24 + r * 0.39;
      addBox(g, 0.022, 0.34, cabLen / 4 - 0.04, depth / 2 + 0.004, dy, dz, darkDraw, false);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 8), chrome);
      knob.position.set(depth / 2 + 0.025, dy, dz);
      g.add(knob);
    }
  }
  addBox(g, depth + 0.04, 0.036, cabLen + 0.02, 0.02, 0.88, cabZ, darkTop, true);
  // Black rounded air fryer on countertop
  const fryer = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.15, 0.31, 16), dark);
  fryer.position.set(0.02, 1.05, cabZ - 0.48);
  g.add(fryer);
  // Floating white wall shelf above cabinet
  addBox(g, 0.26, 0.038, cabLen, -0.07, 1.48, cabZ, whiteCab, true);
  // Coiled black hanging pendant lamp (near doorway)
  const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.92, 6), dark);
  cord.position.set(0.14, 2.24, cabZ - 0.56);
  const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.11, 0.2, 16), dark);
  bell.position.set(0.14, 1.72, cabZ - 0.56);
  const pBulb = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), getMaterial('led_warm'));
  pBulb.position.set(0.14, 1.62, cabZ - 0.56);
  g.add(cord, bell, pBulb);

  // Narrow white end cabinet toward South window
  if (len > 2.2) {
    addRounded(g, depth, 0.86, 0.46, 0, 0.43, cabZ + cabLen / 2 + 0.25, whiteCab, 0.01);
  }
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

/**
 * Modern white flush circular caged ceiling fan/light ("fandelier").
 */
export function buildCeilingFandelier(parent, x, y, z, radius = 0.26) {
  const g = new THREE.Group();
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(radius, 0.032, 12, 28),
    getMaterial('ceramic_white')
  );
  ring.rotation.x = Math.PI / 2;
  const glow = new THREE.Mesh(
    new THREE.TorusGeometry(radius - 0.02, 0.014, 8, 28),
    getMaterial('led_warm')
  );
  glow.rotation.x = Math.PI / 2;
  glow.position.y = -0.02;
  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(0.05, 0.05, 0.04, 12),
    getMaterial('ceramic_white')
  );
  g.add(ring, glow, hub);
  for (let i = 0; i < 5; i++) {
    const blade = new THREE.Mesh(
      new THREE.BoxGeometry(radius * 1.4, 0.012, 0.048),
      getMaterial('white_trim')
    );
    blade.rotation.y = (i / 5) * Math.PI;
    g.add(blade);
  }
  g.position.set(x, y - 0.06, z);
  parent.add(g);
  return g;
}

/**
 * Brushed-steel linear pendant light with 4 suspended warm glass cylinder shades.
 */
export function buildLinearPendant(parent, x, y, z, length = 1.05, drop = 0.92) {
  const g = new THREE.Group();
  const chrome = getMaterial('chrome');
  addBox(g, 0.07, 0.03, 0.36, 0, -0.015, 0, chrome, false);
  [-0.14, 0.14].forEach(wz => {
    const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, drop, 6), chrome);
    wire.position.set(0, -drop / 2, wz);
    g.add(wire);
  });
  addBox(g, 0.05, 0.035, length, 0, -drop, 0, chrome, false);
  for (let i = 0; i < 4; i++) {
    const sz = -length / 2 + 0.15 + (i / 3) * (length - 0.3);
    const shade = new THREE.Mesh(
      new THREE.CylinderGeometry(0.042, 0.042, 0.12, 12),
      getMaterial('led_warm')
    );
    shade.position.set(0, -drop - 0.09, sz);
    g.add(shade);
  }
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

/**
 * Round white wall clock with dark rim & painted clock face.
 */
export function buildWallClock(parent, x, y, z, rotY = 0, radius = 0.17) {
  const g = new THREE.Group();
  const rim = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, 0.032, 24),
    getMaterial('ceramic_white')
  );
  rim.rotation.x = Math.PI / 2;
  const face = new THREE.Mesh(
    new THREE.CircleGeometry(radius * 0.9, 24),
    getMaterial('wall_clock_face')
  );
  face.position.z = 0.018;
  g.add(rim, face);
  g.position.set(x, y, z);
  g.rotation.y = rotY;
  parent.add(g);
  return g;
}

/**
 * 1a 1F 2.02 accessible bottom winder turn (4 dark-carpeted turning steps entering
 * West->East off the 2.03 landing, z = 3.12..4.00) leading into the straight flight
 * climbing South->North along the East wall to the mid-landing (+1.33m) + cream flush
 * door to the upper 2F flight, white vertical balustrade, honey-wood soffit, clean bare
 * black coat rail, white upper cabinet, and sloped white upper-stair bulkhead.
 */
export function buildHallway1aStairsUp(parent, x, y, z, ceilH = 2.75) {
  const g = new THREE.Group();
  const carpet = getMaterial('charcoal_ribbed_carpet');
  const trim = getMaterial('white_trim');
  const plaster = getMaterial('white_plaster');
  const creamDoor = getMaterial('cream_door_leaf');
  const chrome = getMaterial('chrome');
  const metal = getMaterial('dark_metal');
  const woodSoffit = getMaterial('honey_wood_plank_ceiling');

  // Helper: extrude a horizontal winder polygon in local (lx, lz) coordinates from ly = yBot to yTop
  const addWinderStep = (pts, yBot, yTop, mat) => {
    const sh = new THREE.Shape();
    pts.forEach(([px, pz], idx) => {
      if (idx === 0) sh.moveTo(px, -pz);
      else sh.lineTo(px, -pz);
    });
    sh.closePath();
    const mesh = new THREE.Mesh(
      new THREE.ExtrudeGeometry(sh, { depth: Math.max(0.01, yTop - yBot), bevelEnabled: false }),
      mat
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = yBot;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    g.add(mesh);
  };

  // Anchor is inner turn corner (x = 5.12, z = 3.12):
  //   South wall (2.03) = lz +0.88 | North wall (1b) = lz -2.94 | East wall = lx +0.90
  const rise = 0.19;
  const turnCount = 4;
  const straightCount = 2;
  const treadD = 0.26;
  const landingY = (turnCount + straightCount + 1) * rise; // 1.33m
  const landingZStart = -straightCount * treadD; // -0.52
  const landingZEnd = -1.94;
  const landingLen = landingZStart - landingZEnd; // 1.42m
  const landingCenterZ = (landingZStart + landingZEnd) / 2;

  // 4 accessible winder steps turning 90° from West entry (open to landing!) -> North flight
  const winderFans = [
    [[0, 0], [0, 0.88], [0.48, 0.88]],      // Step 1: full 0.88m wide open West entry (0.19m)
    [[0, 0], [0.48, 0.88], [0.9, 0.88]],    // Step 2: 0.38m
    [[0, 0], [0.9, 0.88], [0.9, 0.46]],     // Step 3: 0.57m
    [[0, 0], [0.9, 0.46], [0.9, 0]]         // Step 4: 0.76m
  ];
  winderFans.forEach((pts, i) => {
    const topY = (i + 1) * rise;
    // Solid white structural base + crisp dark charcoal carpet cap
    addWinderStep(pts, 0, Math.max(0.02, topY - 0.036), plaster);
    addWinderStep(pts, topY - 0.036, topY, carpet);
  });

  // 2 straight dark-carpeted steps climbing South -> North (lz = 0 -> -0.52)
  for (let i = 0; i < straightCount; i++) {
    const topY = (turnCount + i + 1) * rise;
    const sz = -(i + 0.5) * treadD;
    addBox(g, 0.88, topY - 0.03, treadD, 0.45, (topY - 0.03) / 2, sz, plaster, true);
    addBox(g, 0.86, 0.04, treadD + 0.02, 0.45, topY - 0.018, sz + 0.004, carpet, true);
    addBox(g, 0.86, rise - 0.02, 0.022, 0.45, topY - rise / 2, sz + treadD / 2 + 0.004, carpet, false);
  }

  // Flat mid-landing deck (top at landingY = 1.33m, lz = -0.52..-1.94)
  addBox(g, 0.9, 0.14, landingLen, 0.45, landingY - 0.07, landingCenterZ, trim, true);
  addBox(g, 0.88, 0.032, landingLen - 0.02, 0.45, landingY - 0.014, landingCenterZ, carpet, false);

  // Honey-wood plank soffit strictly tucked behind Step 6 riser (zero front bleed!)
  addBox(g, 0.88, 0.04, landingLen - 0.24, 0.45, landingY - 0.16, landingCenterZ - 0.12, woodSoffit, false);

  // White sloped stringer along straight run (lx = 0.02, lz = 0..-0.52) + horizontal landing fascia
  const runBotY = turnCount * rise; // 0.76m
  const runLen = straightCount * treadD;
  const runRise = (straightCount + 1) * rise; // 0.57m
  const slopeLen = Math.hypot(runLen, runRise);
  const slopeAngle = Math.atan2(runRise, runLen);
  const stringer = addBox(g, 0.06, 0.22, slopeLen + 0.06, 0.02, (runBotY + landingY) / 2 - 0.04, -runLen / 2, trim, true);
  stringer.rotation.x = slopeAngle;
  addBox(g, 0.06, 0.22, landingLen + 0.04, 0.02, landingY - 0.04, landingCenterZ, trim, true);

  // White newel post at inner corner of turn (x = 5.14, z = 3.14) — leaves ENTIRE z=3.12..4.00 entry open!
  addBox(g, 0.09, 1.04, 0.09, 0.02, 0.52, 0.0, trim, true);
  addBox(g, 0.11, 0.04, 0.11, 0.02, 1.05, 0.0, trim, false);

  // White vertical square-slat balustrade reaching ceiling along straight run & flat landing ONLY
  addBox(g, 0.065, 0.045, Math.abs(landingZEnd) + 0.08, 0.02, ceilH - 0.025, landingZEnd / 2, trim, false);
  for (let lz = -0.06; lz >= landingZStart; lz -= 0.13) {
    const t = Math.min(1, (-lz) / runLen);
    const botY = runBotY + t * runRise - 0.02;
    const sh = Math.max(0.2, ceilH - botY);
    addBox(g, 0.028, sh, 0.028, 0.02, botY + sh / 2, lz, trim, true);
  }
  for (let lz = landingZStart - 0.12; lz >= landingZEnd + 0.06; lz -= 0.13) {
    const sh = ceilH - (landingY + 0.04);
    addBox(g, 0.028, sh, 0.028, 0.02, landingY + 0.04 + sh / 2, lz, trim, true);
  }

  // White wall-mounted sloped handrail along East wall (lx = 0.86)
  const hrLen = Math.hypot(0.88 + runLen, landingY);
  const hrAngle = Math.atan2(landingY - 0.25, 0.88 + runLen);
  const hr = addBox(g, 0.036, 0.04, hrLen * 0.86, 0.86, 1.38, 0.12, trim, false);
  hr.rotation.x = hrAngle;

  // Open space beneath the straight run & flat landing (NO blocking white wall!)
  // Coat rail suspended neatly beneath the flat landing edge via upward mounting brackets
  addBox(g, 0.03, 0.025, 1.36, 0.03, 1.02, landingCenterZ, metal, false);
  [-0.68, -1.23, -1.78].forEach(pz => {
    addBox(g, 0.022, 0.18, 0.022, 0.03, 1.11, pz, metal, false);
  });

  // Cream flush door + frame on North edge of mid-landing (lz = -1.94, leading to upper 2F flight)
  const doorH = 1.54;
  const doorBot = landingY;
  const wallTop = ceilH + 0.18;
  addBox(g, 0.9, wallTop - doorBot, 0.06, 0.45, doorBot + (wallTop - doorBot) / 2, landingZEnd, plaster, true);
  const doorGapMat = new THREE.MeshStandardMaterial({ color: 0x9b9589, roughness: 0.75 });
  doorGapMat.userData = { disposable: true };
  addBox(g, 0.77, doorH + 0.02, 0.02, 0.45, doorBot + doorH / 2, landingZEnd + 0.032, doorGapMat, false);
  addBox(g, 0.055, doorH + 0.02, 0.09, 0.05, doorBot + doorH / 2, landingZEnd + 0.02, trim, false);
  addBox(g, 0.055, doorH + 0.02, 0.09, 0.85, doorBot + doorH / 2, landingZEnd + 0.02, trim, false);
  addBox(g, 0.86, 0.055, 0.09, 0.45, doorBot + doorH + 0.01, landingZEnd + 0.02, trim, false);
  addBox(g, 0.73, doorH - 0.02, 0.04, 0.45, doorBot + doorH / 2, landingZEnd + 0.04, creamDoor, true);
  addBox(g, 0.11, 0.024, 0.065, 0.18, doorBot + 0.88, landingZEnd + 0.072, chrome, false);
  addBox(g, 0.035, 0.12, 0.014, 0.14, doorBot + 0.84, landingZEnd + 0.064, metal, false);

  // Alcove wall behind cream door ONLY above landing level (leaves stairwell landing wide open below!)
  const alcoveH = ceilH + 0.24 - landingY;
  addBox(g, 0.06, alcoveH, 1.04, 0.02, landingY + alcoveH / 2, -2.44, plaster, false);
  addBox(g, 0.96, 0.08, 2.52, 0.47, ceilH + 0.03, -0.76, plaster, false);
  addBox(g, 0.96, 0.08, 1.06, 0.47, ceilH + 0.03, -2.44, plaster, false);

  // Sloped white triangular upper-stair soffit bulkhead over North wall (hides 100% of upper stair treads!)
  const upperTri = new THREE.Shape();
  upperTri.moveTo(-1.52, ceilH + 0.04);
  upperTri.lineTo(0.03, ceilH + 0.04);
  upperTri.lineTo(0.03, landingY - 0.24);
  upperTri.closePath();
  const upperBulkhead = new THREE.Mesh(
    new THREE.ExtrudeGeometry(upperTri, { depth: 1.02, bevelEnabled: false }),
    plaster
  );
  upperBulkhead.position.set(0, 0, -2.94);
  upperBulkhead.castShadow = false;
  upperBulkhead.receiveShadow = true;
  g.add(upperBulkhead);
  const triW = 1.55;
  const triH = (ceilH + 0.04) - (landingY - 0.24);
  const diagLen = Math.hypot(triW, triH);
  const diagAngle = Math.atan2(triH, triW);
  const soffitTrim = addBox(g, diagLen - 0.14, 0.032, 0.055, -0.78, (ceilH + 0.04 + landingY - 0.24) / 2 + 0.04, -1.96, woodSoffit, false);
  soffitTrim.rotation.z = -diagAngle;

  // High white wall-mounted upper cabinet on South wall above turn (leaves full headroom!)
  addRounded(g, 0.42, 0.56, 0.26, 0.24, 2.34, 0.72, trim, 0.01, true, 2);
  addBox(g, 0.012, 0.48, 0.016, 0.24, 2.34, 0.585, metal, false);
  addBox(g, 0.016, 0.1, 0.028, 0.33, 2.32, 0.575, chrome, false);

  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

/**
 * 1a 1F 2.02 clean side-by-side 180° dog-leg open-riser dark espresso wood stairs down to 135:
 * - Upper Flight 1 (West bay x = 4.30..5.12): 6 open-riser treads descending South->North
 *   (z = 3.12 -> 1.24) to the wide mid-landing (-1.26m) with twin stringers & West per-tread balusters.
 * - Wide Mid-Landing (spans BOTH West & East bays: x = 4.30..6.02, z = 0.18..1.24, -1.26m).
 * - Lower Flight 2 (East bay x = 5.12..6.02, under 1a stairs up landing): 180° turn descending
 *   North->South (z = 1.24 -> 3.04) down to 135 (-2.14m), with inner dark espresso bent handrail.
 * - Centered 2.03 dark wood threshold bar (no clothing, boxes, or clutter).
 */
export function buildHallway1aStairwellDown(parent, x, y, z) {
  const g = new THREE.Group();
  const darkWood = getMaterial('dark_espresso_wood');
  const plaster = getMaterial('white_plaster');
  const floorMat = getMaterial('cream_square_tile');
  const balusterMetal = getMaterial('dark_metal');

  // Anchor is (4.71, 2.74, 2.10):
  //   West wall (x=4.30) = lx -0.41 | Divider (x=5.12) = lx +0.41 | East wall (x=6.02) = lx +1.31
  //   North wall (z=0.18) = lz -1.92 | Mid-landing edge (z=1.24) = lz -0.86 | Top (z=3.12) = lz +1.02
  const wellD = 2.14;
  const wallH = wellD - 0.015;
  const f1DropY = 1.26; // wide mid-landing top at ly = -1.26m

  // Outer perimeter stairwell enclosure walls (cleanly opened between West & East bays at mid-landing!)
  addBox(g, 0.05, wallH, 3.0, -0.435, -0.015 - wallH / 2, -0.44, plaster, false); // West wall
  addBox(g, 0.05, wallH, 3.6, 1.33, -0.015 - wallH / 2, -0.14, plaster, false);   // East outer wall
  addBox(g, 1.82, wallH, 0.05, 0.45, -0.015 - wallH / 2, -1.94, plaster, false);  // North wall (spans both bays!)
  addBox(g, 1.82, 0.06, 3.6, 0.45, -wellD - 0.02, -0.14, floorMat, false);        // 135 floor base below both bays

  // Open view between West bay (Flight 1) and East bay (Flight 2) — NO blocking center wall!

  // --- Flight 1: Upper open-riser dark espresso wood stair (West bay, South z=3.12 -> North z=1.24) ---
  const f1TopZ = 1.02;
  const f1BotZ = -0.86;
  const f1SpanZ = f1TopZ - f1BotZ; // 1.88m
  const f1Treads = 6;
  const f1Rise = f1DropY / (f1Treads + 1); // 0.18m (7 drops onto mid-landing)
  const f1StepDz = f1SpanZ / f1Treads; // 0.313m

  for (let i = 0; i < f1Treads; i++) {
    const ty = -(i + 1) * f1Rise;
    const tz = f1TopZ - (i + 0.5) * f1StepDz;
    addBox(g, 0.78, 0.044, 0.33, 0, ty - 0.022, tz, darkWood, true);

    // Per-tread square baluster rising to the sloped West handrail
    const railYAtTread = 0.88 - ((f1TopZ - tz) / f1SpanZ) * f1DropY;
    const balH = Math.max(0.45, railYAtTread - ty);
    addBox(g, 0.02, balH, 0.02, -0.37, ty + balH / 2, tz, balusterMetal, false);
    addBox(g, 0.042, 0.01, 0.042, -0.37, ty + 0.005, tz, balusterMetal, false);
  }

  // Twin sloped dark espresso wood side stringers flanking Flight 1
  const f1Len = Math.hypot(f1SpanZ, f1DropY);
  const f1Angle = -Math.atan2(f1DropY, f1SpanZ);
  [-0.37, 0.37].forEach(sx => {
    const str = addBox(g, 0.048, 0.19, f1Len + 0.08, sx, -f1DropY / 2 - 0.07, (f1TopZ + f1BotZ) / 2, darkWood, true);
    str.rotation.x = f1Angle;
  });

  // Sloped dark espresso handrail above Flight 1 West balusters
  const f1Rail = addBox(g, 0.062, 0.052, f1Len + 0.14, -0.37, 0.88 - f1DropY / 2, (f1TopZ + f1BotZ) / 2, darkWood, true);
  f1Rail.rotation.x = f1Angle;

  // --- Wide Mid-Landing at North end (spans BOTH West & East bays: x = 4.30..6.02, z = 0.18..1.24) ---
  addBox(g, 1.74, 0.052, 1.08, 0.45, -f1DropY - 0.026, -1.39, darkWood, true);
  [-1.9, -1.39, -0.88].forEach(bz => {
    addBox(g, 1.74, 0.06, 0.05, 0.45, -f1DropY - 0.08, bz, darkWood, false);
  });

  // --- Flight 2: Lower open-riser return flight (East bay x=5.12..6.02, North z=1.24 -> South z=3.04) ---
  const f2CenterX = 0.88; // world x = 4.71 + 0.88 = 5.59 (centered in East bay 5.14..6.02)
  const f2TopZ = -0.86;
  const f2BotZ = 0.94;
  const f2SpanZ = f2BotZ - f2TopZ; // 1.80m
  const f2DropY = wellD - f1DropY; // 0.88m
  const f2Treads = 5;
  const f2Rise = f2DropY / (f2Treads + 1); // ~0.147m
  const f2StepDz = f2SpanZ / f2Treads; // 0.36m

  for (let j = 0; j < f2Treads; j++) {
    const ty = -f1DropY - (j + 1) * f2Rise;
    const tz = f2TopZ + (j + 0.5) * f2StepDz;
    addBox(g, 0.84, 0.044, 0.34, f2CenterX, ty - 0.022, tz, darkWood, true);
  }
  const f2Len = Math.hypot(f2SpanZ, f2DropY);
  const f2Angle = Math.atan2(f2DropY, f2SpanZ);
  [f2CenterX - 0.4, f2CenterX + 0.4].forEach(sx => {
    const str2 = addBox(g, 0.046, 0.15, f2Len - 0.08, sx, -f1DropY - f2DropY / 2 - 0.04, (f2TopZ + f2BotZ) / 2, darkWood, true);
    str2.rotation.x = f2Angle;
  });

  // Dark espresso inner handrail along East bay (horizontal at mid-landing -> bends down South along Flight 2!)
  const eRailY = -f1DropY + 0.86;
  const eRailX = 0.46;
  // Vertical support posts anchoring inner Flight 2 handrail cleanly to landing & bottom
  addBox(g, 0.054, 0.88, 0.054, eRailX, -f1DropY + 0.44, -0.86, darkWood, false);
  addBox(g, 0.048, 0.88, 0.048, eRailX, -wellD + 0.44, f2BotZ, darkWood, false);
  // Horizontal rail running across North-East landing
  addBox(g, 0.052, 0.05, 0.82, 1.26, eRailY, -1.39, darkWood, false);
  // Sloped rail along East outer wall descending South alongside Flight 2
  const eOuterSlope = addBox(g, 0.05, 0.052, f2Len + 0.06, 1.26, eRailY - f2DropY / 2, (f2TopZ + f2BotZ) / 2, darkWood, false);
  eOuterSlope.rotation.x = f2Angle;
  // Sloped inner rail descending South alongside Flight 2 (open-air view straight through!)
  const eInnerSlope = addBox(g, 0.05, 0.052, f2Len + 0.04, eRailX, eRailY - f2DropY / 2, (f2TopZ + f2BotZ) / 2, darkWood, false);
  eInnerSlope.rotation.x = f2Angle;

  // --- West floor-level balustrade along 1a 1F hallway edge (lx = -0.41) ---
  addBox(g, 0.088, 0.96, 0.088, -0.41, 0.48, 1.02, darkWood, true);
  addBox(g, 0.09, 0.052, 2.34, -0.41, 0.9, -0.15, darkWood, true);
  addBox(g, 0.072, 0.045, 2.34, -0.41, 0.06, -0.15, darkWood, false);
  for (let lz = 0.86; lz >= -1.24; lz -= 0.16) {
    addBox(g, 0.026, 0.84, 0.026, -0.41, 0.48, lz, darkWood, true);
  }

  // Dark brown wood threshold bar centered on the 2.03 tech. ruimte doorway (straight across from 135↓!)
  addBox(g, 0.84, 0.036, 0.14, 0, 0.018, 1.9, darkWood, false);

  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

/**
 * 1a 1F 2.02 North wall clean white horizontal shiplap cladding and bare NW framed
 * coat wardrobe recess (no folders, boxes, jackets, or purses clutter).
 */
export function buildHallway1aNorthStorage(parent, x, y, z) {
  const g = new THREE.Group();
  const shiplap = getMaterial('white_horizontal_shiplap');
  const trim = getMaterial('white_trim');
  const chrome = getMaterial('chrome');

  // White horizontal shiplap facing South into 2.02 (keeps 1b & 2.04 party wall unchanged)
  const panelGeo = new THREE.BoxGeometry(2.47, 2.75, 0.022);
  const uv = panelGeo.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * 2.47, uv.getY(i) * 2.75);
  }
  uv.needsUpdate = true;
  const panel = new THREE.Mesh(panelGeo, shiplap);
  panel.position.set(0.485, 1.375, -0.045);
  panel.receiveShadow = true;
  g.add(panel);

  // Clean empty NW coat wardrobe niche (proud white frame + chrome hanging rod)
  const nicheBackMat = new THREE.MeshStandardMaterial({ color: 0xd9d6ce, roughness: 0.9 });
  nicheBackMat.userData = { disposable: true };
  addBox(g, 0.56, 1.9, 0.015, -0.37, 0.95, -0.028, nicheBackMat, false);
  addBox(g, 0.045, 1.98, 0.06, -0.67, 0.99, -0.008, trim, false);
  addBox(g, 0.045, 1.98, 0.06, -0.07, 0.99, -0.008, trim, false);
  addBox(g, 0.65, 0.05, 0.06, -0.37, 1.97, -0.008, trim, false);
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.56, 10), chrome);
  rod.rotation.z = Math.PI / 2;
  rod.position.set(-0.37, 1.78, 0.02);
  g.add(rod);

  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

/**
 * 1a 1F 2.02 West wall bare black twin-track wall shelving (clean wood shelves, no clutter).
 */
export function buildHallway1aWallShelves(parent, x, y, z) {
  const g = new THREE.Group();
  const metal = getMaterial('dark_metal');
  const wood = getMaterial('beech_wood');

  // Vertical black twin-track rails on West wall
  [-0.54, 0.54].forEach(rz => {
    addBox(g, 0.022, 1.88, 0.03, 0.015, 1.12, rz, metal, false);
  });
  // Clean light birch/oak shelves + bracket arms
  [0.24, 0.54, 0.9, 1.88].forEach(sy => {
    addBox(g, 0.28, 0.026, 1.38, 0.15, sy, 0, wood, true);
    [-0.54, 0.54].forEach(rz => {
      addBox(g, 0.26, 0.024, 0.022, 0.14, sy - 0.024, rz, metal, false);
    });
  });

  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

/**
 * 1a 1F 2.02 South wall light switch plate and high round vent (vacuum removed).
 */
export function buildCordlessVacuumDock(parent, x, y, z) {
  const g = new THREE.Group();
  const trim = getMaterial('white_trim');

  // Light switch plates flanking the centered 2.03 doorway
  [0.24, -0.78].forEach(sx => {
    addBox(g, 0.08, 0.08, 0.018, sx, 1.12, 0.05, trim, false);
  });
  // Round white wall vent cover high above 2.03 doorway
  const vent = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.02, 16), trim);
  vent.rotation.x = Math.PI / 2;
  vent.position.set(-0.24, 2.48, 0.05);
  g.add(vent);

  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

/**
 * 1a 1F 2.03 tech. ruimte storage shelving, wood counter, stereo stack, folding bike,
 * and dark hanging curtain along the SW wall (NO CV boiler).
 */
export function buildTechRoomStorage(parent, x, y, z) {
  const g = new THREE.Group();
  const trim = getMaterial('white_trim');
  const wood = getMaterial('beech_wood');
  const metal = getMaterial('dark_metal');
  const curtain = new THREE.MeshStandardMaterial({ color: 0x262930, roughness: 0.92, side: THREE.DoubleSide });
  curtain.userData = { disposable: true };
  const boxMat = new THREE.MeshStandardMaterial({ color: 0xb79066, roughness: 0.86 });
  boxMat.userData = { disposable: true };

  // Built-in East wall white shelving + wood countertop/lower shelf (Photos 1 & 3)
  addBox(g, 0.56, 0.04, 2.04, 0.2, 0.88, 0, wood, true);
  addBox(g, 0.54, 0.032, 2.04, 0.2, 2.16, 0, trim, true);
  [-0.98, -0.32, 0.34, 0.98].forEach(dz => {
    addBox(g, 0.52, 1.28, 0.03, 0.2, 1.52, dz, trim, true);
  });
  // Vintage black stereo deck on top shelf (Photo 3)
  addRounded(g, 0.34, 0.28, 0.36, 0.2, 2.32, -0.64, metal, 0.015, false, 2);
  // Cardboard boxes & folding bike silhouette tucked neatly underneath counter (Photos 1 & 3)
  addBox(g, 0.44, 0.28, 0.52, 0.16, 1.04, 0.62, boxMat, false);
  const wheelGeo = new THREE.TorusGeometry(0.24, 0.024, 8, 18);
  const w1 = new THREE.Mesh(wheelGeo, metal);
  w1.position.set(0.18, 0.3, 0.52);
  const w2 = new THREE.Mesh(wheelGeo, metal);
  w2.position.set(0.16, 0.34, 0.72);
  w2.rotation.y = 0.28;
  g.add(w1, w2);

  // Soft pleated charcoal-grey fabric curtain hanging on South wall corner (Photos 1 & 3)
  const curtainRod = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.86, 10), metal);
  curtainRod.rotation.z = Math.PI / 2;
  curtainRod.position.set(-1.46, 1.94, 1.07);
  g.add(curtainRod);
  const curtainLight = new THREE.MeshStandardMaterial({ color: 0x525864, roughness: 0.92, side: THREE.DoubleSide });
  curtainLight.userData = { disposable: true };
  for (let i = 0; i < 6; i++) {
    const fx = -1.8 + i * 0.136;
    const pleat = new THREE.Mesh(
      new THREE.CylinderGeometry(0.048, 0.056, 1.9, 10),
      i % 2 === 0 ? curtainLight : curtain
    );
    pleat.scale.set(1.45, 1, 0.48);
    pleat.position.set(fx, 0.98, 1.08 + (i % 2 === 0 ? 0.012 : -0.01));
    g.add(pleat);
  }

  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

/**
 * 1a 1F 2.02 honey-wood tongue-and-groove ceiling with white-slatted ceiling section
 * above the upper stair landing and flush round white LED ceiling lamp (Photos 2 & 5).
 */
export function buildHallway1aCeiling(parent, x, y, z) {
  const g = new THREE.Group();
  const woodCeil = getMaterial('honey_wood_plank_ceiling');
  const whiteSlats = getMaterial('white_horizontal_shiplap');

  // Main South honey-wood plank ceiling strip (x=3.55..6.02, z=2.25..4.00)
  addBox(g, 2.47, 0.06, 1.75, 0, 0.03, 1.035, woodCeil, false);
  // West honey-wood plank ceiling strip (x=3.55..4.35, z=0.18..2.25)
  addBox(g, 0.8, 0.06, 2.07, -0.835, 0.03, -0.875, woodCeil, false);
  // White wood-slat ceiling panel above stairwell/landing edge (x=4.35..5.14, z=0.18..2.25, Photo 5)
  addBox(g, 0.79, 0.06, 2.07, -0.04, 0.03, -0.875, whiteSlats, false);

  // Flush round white LED ceiling lamp on honey-wood ceiling (Photo 5)
  const lamp = new THREE.Mesh(
    new THREE.CylinderGeometry(0.19, 0.19, 0.04, 24),
    getMaterial('led_warm')
  );
  lamp.position.set(-0.76, -0.015, -0.58);
  g.add(lamp);

  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

/**
 * 1c 1F 3.03 East-wall built-in kitchen (matching 1c walkthrough video 00:26–00:32):
 * - Tall white built-in fridge/pantry cabinet in NE corner
 * - Continuous white base cabinets & light stone countertop under the East window
 * - Inset stainless steel sink & chrome gooseneck faucet centered under the window
 * - 4-burner dark hob, wall-mounted range hood (afzuigkap), and white upper wall cabinet on SE end
 * Local origin at center of East kitchen run (x = 5.70, z = 3.55); front faces West (-X).
 */
export function buildKitchen1cEastRun(parent, x, y, z) {
  const g = new THREE.Group();
  const cab = getMaterial('white_cabinet');
  const trim = getMaterial('white_trim');
  const counter = getMaterial('large_warm_grey_concrete_tile');
  const metal = getMaterial('dark_metal');
  const chrome = getMaterial('chrome');

  // 1. Tall white built-in fridge/pantry housing in NE corner (lz = -1.26..-0.66)
  addRounded(g, 0.6, 2.12, 0.6, 0, 1.06, -0.96, cab, 0.012);
  addBox(g, 0.012, 0.016, 0.56, -0.304, 0.88, -0.96, metal, false); // fridge/freezer split seam
  addBox(g, 0.025, 0.16, 0.022, -0.312, 1.18, -0.74, chrome, false);
  addBox(g, 0.025, 0.14, 0.022, -0.312, 0.68, -0.74, chrome, false);

  // 2. Main East base cabinet run under window + hob (lz = -0.66..+1.26, len = 1.92m)
  addRounded(g, 0.6, 0.86, 1.92, 0, 0.43, 0.3, cab, 0.01);
  // Subtle recessed dark toe-kick plinth along base
  addBox(g, 0.04, 0.1, 2.52, -0.27, 0.05, 0, metal, false);
  // Continuous light grey countertop (y = 0.86..0.90)
  addRounded(g, 0.63, 0.042, 1.94, -0.015, 0.881, 0.3, counter, 0.008);

  // Cabinet door vertical seam lines & chrome bar pulls
  [-0.08, 0.52, 0.92].forEach(sz => {
    addBox(g, 0.008, 0.72, 0.01, -0.302, 0.49, sz, metal, false);
  });
  [-0.36, 0.22, 0.72, 1.08].forEach(hz => {
    addBox(g, 0.022, 0.018, 0.12, -0.312, 0.76, hz, chrome, false);
  });

  // 3. Inset stainless sink + chrome gooseneck faucet centered under East window (lz = -0.05)
  addBox(g, 0.44, 0.014, 0.54, -0.02, 0.906, -0.05, chrome, false);
  addBox(g, 0.38, 0.016, 0.46, -0.02, 0.909, -0.05, metal, false);
  buildFaucet(g, 0.22, 0.902, -0.05, Math.PI, 0.24);

  // 4. 4-burner black cooktop on SE end of counter (lz = +0.95)
  addRounded(g, 0.5, 0.016, 0.58, -0.02, 0.908, 0.95, metal, 0.004, false, 2);
  [
    [-0.12, 0.82],
    [0.09, 0.82],
    [-0.12, 1.08],
    [0.09, 1.08]
  ].forEach(([bx, bz]) => {
    const burner = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.01, 8, 16), chrome);
    burner.rotation.x = Math.PI / 2;
    burner.position.set(bx, 0.92, bz);
    g.add(burner);
  });

  // 5. Wall-mounted range hood (afzuigkap) above cooktop + chimney flue to ceiling (lz = +0.95)
  addRounded(g, 0.46, 0.14, 0.62, 0.06, 1.68, 0.95, chrome, 0.01);
  addBox(g, 0.24, 0.92, 0.26, 0.16, 2.22, 0.95, chrome, true);
  // Subtle under-hood light strip
  addBox(g, 0.06, 0.012, 0.46, 0.12, 1.605, 0.95, 'led_warm', false);

  // 6. White upper wall cabinet flanking the range hood on the South kitchen wall return (lz = +1.10)
  addRounded(g, 0.58, 0.72, 0.34, -0.56, 1.92, 1.1, trim, 0.01);
  addBox(g, 0.012, 0.68, 0.012, -0.56, 1.92, 0.925, metal, false);

  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

/**
 * 1c 1F 3.04 East-end enclosed shower cubicle (matching video 00:48–00:49):
 * - White acrylic shower tray
 * - White-framed glass shower screen & entry door along West face with vertical white handle
 * - Chrome thermostatic mixer, vertical riser bar, showerhead, drain, and high NE vent grille
 * Local origin at floor center of shower tray (x = 3.50, z = 1.55); entry faces West (-X).
 */
export function buildShower1cEnclosure(parent, x, y, z) {
  const g = new THREE.Group();
  const ceramic = getMaterial('ceramic_white');
  const trim = getMaterial('white_trim');
  const glass = getMaterial('glass');
  const chrome = getMaterial('chrome');

  const w = 0.84;
  const d = 1.12;
  const trayH = 0.09;
  const wallH = 1.94;

  // White acrylic shower tray + chrome floor drain
  addRounded(g, w, trayH, d, 0, trayH / 2, 0, ceramic, 0.018);
  const drain = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.01, 16), chrome);
  drain.position.set(0.12, trayH + 0.004, 0);
  g.add(drain);

  // West white-framed glass shower enclosure & entry door (lx = -w/2)
  const fx = -w / 2 + 0.02;
  // Perimeter white frame rails (top, bottom, North jamb, South jamb, center mullion)
  addBox(g, 0.036, 0.042, d, fx, trayH + wallH, 0, trim, true);
  addBox(g, 0.036, 0.036, d, fx, trayH + 0.018, 0, trim, false);
  addBox(g, 0.038, wallH, 0.042, fx, trayH + wallH / 2, -d / 2 + 0.021, trim, true);
  addBox(g, 0.038, wallH, 0.042, fx, trayH + wallH / 2, d / 2 - 0.021, trim, true);
  addBox(g, 0.032, wallH, 0.032, fx, trayH + wallH / 2, -0.06, trim, false);
  // Fixed South glass panel + hinged/sliding North door glass panel
  addBox(g, 0.012, wallH - 0.06, d * 0.46, fx, trayH + wallH / 2, 0.25, glass, false);
  addBox(g, 0.012, wallH - 0.06, d * 0.44, fx, trayH + wallH / 2, -0.31, glass, false);
  // White vertical shower door handle (seen at 00:48)
  addRounded(g, 0.045, 0.24, 0.022, fx - 0.028, 1.06, -0.14, trim, 0.008, false, 2);

  // Chrome thermostatic mixer, vertical riser rail & showerhead on South-East wall (00:49)
  addBox(g, 0.24, 0.055, 0.07, 0.08, 1.12, d / 2 - 0.04, chrome, false);
  const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.86, 10), chrome);
  rail.position.set(0.08, 1.66, d / 2 - 0.045);
  const head = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.042, 0.035, 16), chrome);
  head.rotation.x = 0.55;
  head.position.set(0.08, 2.02, d / 2 - 0.14);
  g.add(rail, head);

  // High white exhaust vent grille in NE shower corner (00:48–00:49)
  addBox(g, 0.18, 0.14, 0.025, 0.26, 2.38, -d / 2 + 0.02, trim, false);

  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

/**
 * 1c 1F 3.05 wall-mounted CV boiler with vertical plumbing risers and twin horizontal
 * white & grey exhaust flue pipes running beneath the honey-wood ceiling (video 01:17–01:18).
 * Local origin at floor beneath boiler center on North wall (x = 5.45, z = 5.14); faces South (+Z).
 */
export function buildCv1cBoiler(parent, x, y, z) {
  const g = new THREE.Group();
  const bodyMat = getMaterial('ceramic_white');
  const trim = getMaterial('white_trim');
  const chrome = getMaterial('chrome');
  const metal = getMaterial('dark_metal');

  // Main white CV boiler cabinet mounted high on North wall (y = 1.25..2.03)
  addRounded(g, 0.46, 0.78, 0.34, 0, 1.64, 0, bodyMat, 0.02);
  // Subtle front control display & status strip
  addBox(g, 0.16, 0.07, 0.014, 0, 1.4, 0.172, metal, false);
  // Vertical chrome supply/return pipes beneath boiler
  [-0.12, -0.04, 0.04, 0.12].forEach(px => {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.25, 8), chrome);
    pipe.position.set(px, 0.625, -0.04);
    g.add(pipe);
  });
  // Top vertical concentric flue riser into horizontal twin flues running East along North wall
  const vFlue = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.56, 12), trim);
  vFlue.position.set(0, 2.28, -0.02);
  const hWhiteFlue = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 1.25, 12), trim);
  hWhiteFlue.rotation.z = Math.PI / 2;
  hWhiteFlue.position.set(0.58, 2.52, -0.02);
  const hGreyFlue = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 1.15, 12), chrome);
  hGreyFlue.rotation.z = Math.PI / 2;
  hGreyFlue.position.set(0.54, 2.4, 0.02);
  g.add(vFlue, hWhiteFlue, hGreyFlue);

  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

/**
 * Sleek wall-mounted white split-system air conditioning indoor unit + wall remote holder
 * (matching 1c 2F 3.06 South wall above stairwell, video 01:50–01:51).
 * Local front faces +Z (rotate rotY = Math.PI to mount on South wall facing North).
 */
export function buildWallACUnit(parent, x, y, z, rotY = 0) {
  const g = new THREE.Group();
  const casing = getMaterial('ceramic_white');
  const trim = getMaterial('white_trim');
  const dark = getMaterial('dark_metal');

  // Main curved indoor split AC housing
  addRounded(g, 0.86, 0.27, 0.2, 0, 0, 0, casing, 0.032);
  // Horizontal dark air-discharge louver recess along bottom front
  addBox(g, 0.76, 0.042, 0.022, 0, -0.088, 0.095, dark, false);
  // Adjustable white louver vane
  addBox(g, 0.74, 0.016, 0.028, 0, -0.098, 0.105, trim, false);
  // Subtle top intake grille slot & status indicator
  addBox(g, 0.74, 0.012, 0.07, 0, 0.135, -0.01, dark, false);
  addBox(g, 0.045, 0.018, 0.01, 0.26, -0.02, 0.101, dark, false);
  // Wall-mounted AC remote control cradle directly underneath unit (01:50–01:51)
  addRounded(g, 0.068, 0.155, 0.028, 0.04, -0.44, -0.08, trim, 0.008, false, 2);
  addBox(g, 0.044, 0.042, 0.008, 0.04, -0.4, -0.064, dark, false);

  g.position.set(x, y, z);
  g.rotation.y = rotY;
  parent.add(g);
  return g;
}

/**
 * 1c 1F->2F straight staircase 1F architectural trim climbing West->East along the South wall:
 * - Sloped white North & South outer stringers + North handrail + West foot newel post
 * - Sloped white stair soffit underside visible inside 3.05 tech. ruimte
 * Local origin at 1F floor level centered under the flight at (x = 4.225, z = 7.06).
 */
export function buildStair1cTrim(parent, x, y, z, totalRise = 2.95) {
  const g = new THREE.Group();
  const trim = getMaterial('white_trim');
  const plaster = getMaterial('white_plaster');

  // Stair flight spans local x = -0.975 (bottom West, world x=3.25) -> +0.975 (top East, world x=5.20)
  const run = 1.95;
  const diagLen = Math.hypot(run, totalRise);
  // Positive rotation around Z raises the +X (East) end toward 2F
  const slopeAngle = Math.atan2(totalRise, run);

  // 1. Sloped white North stringer (lz = -0.44, facing 3.03 / 3.05) & South wall stringer (lz = +0.43)
  const northStringer = addBox(g, diagLen + 0.08, 0.22, 0.05, 0, totalRise / 2 - 0.02, -0.44, trim, true);
  northStringer.rotation.z = slopeAngle;
  const southStringer = addBox(g, diagLen + 0.08, 0.22, 0.04, 0, totalRise / 2 - 0.02, 0.43, trim, true);
  southStringer.rotation.z = slopeAngle;

  // 2. Sloped white North handrail + bottom West newel post at foot of stairs
  const rail = addBox(g, diagLen * 0.72, 0.055, 0.06, -0.18, 0.92 + totalRise * 0.34, -0.44, trim, true);
  rail.rotation.z = slopeAngle;
  addBox(g, 0.075, 0.96, 0.075, -0.975, 0.48, -0.44, trim, true);

  // 3. Sloped white underside stair soffit visible inside 3.05 tech. ruimte
  const soffit = addBox(g, diagLen, 0.06, 0.88, 0, totalRise / 2 - 0.16, 0, plaster, false);
  soffit.rotation.z = slopeAngle;

  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

/**
 * 1c 2F L-shaped white paneled wooden stairwell balustrade + square white newel posts
 * guarding the North and West edges of the South-wall stairwell cutout (East side stays open
 * onto the 2F arrival landing x = 5.20..6.02).
 * Local origin at 2F floor level centered over the stairwell at (x = 4.225, z = 7.06).
 */
export function buildStair1cBalustrade2F(parent, x, y, z) {
  const g = new THREE.Group();
  const trim = getMaterial('white_trim');
  const balH = 0.86;
  const midY = balH / 2;

  // Square white newel posts at NE arrival corner & NW corner of stairwell cutout
  addBox(g, 0.095, balH + 0.06, 0.095, 0.975, (balH + 0.06) / 2, -0.44, trim, true);
  addBox(g, 0.095, balH + 0.06, 0.095, -0.975, (balH + 0.06) / 2, -0.44, trim, true);

  // North balustrade leg (lx = -0.975..+0.975, lz = -0.44)
  addBox(g, 1.98, 0.055, 0.08, 0, balH, -0.44, trim, true);
  addBox(g, 1.98, 0.045, 0.06, 0, 0.04, -0.44, trim, false);
  addBox(g, 1.92, balH - 0.08, 0.036, 0, midY, -0.44, trim, true);
  for (let bx = -0.7; bx <= 0.72; bx += 0.28) {
    addBox(g, 0.036, balH - 0.08, 0.056, bx, midY, -0.44, trim, false);
  }

  // West balustrade return leg (lx = -0.975, lz = -0.44..+0.45) meeting the South exterior wall
  addBox(g, 0.08, 0.055, 0.92, -0.975, balH, 0.005, trim, true);
  addBox(g, 0.06, 0.045, 0.92, -0.975, 0.04, 0.005, trim, false);
  addBox(g, 0.036, balH - 0.08, 0.88, -0.975, midY, 0.005, trim, true);
  for (let bz = -0.18; bz <= 0.22; bz += 0.26) {
    addBox(g, 0.056, balH - 0.08, 0.036, -0.975, midY, bz, trim, false);
  }

  g.position.set(x, y, z);
  parent.add(g);
  return g;
}
