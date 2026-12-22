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
