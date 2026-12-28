import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {
  getCachedBasicMaterial,
  getCachedStandardMaterial,
  getMaterial
} from '../materials/proceduralMaterials.js';
import { createInstancedGroup } from './geometryBatcher.js';

function mat(key) {
  return typeof key === 'string' ? getMaterial(key) : key;
}

// Cached soft radial contact shadow texture (zero-cost grounding AO for mobile & desktop)
let contactShadowTex = null;
function getContactShadowTexture() {
  if (contactShadowTex) return contactShadowTex;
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
  contactShadowTex = new THREE.CanvasTexture(canvas);
  return contactShadowTex;
}

function getContactShadowMaterial(opacity = 1.0) {
  const clamped = Math.round(Math.max(0, Math.min(1, opacity)) * 100) / 100;
  return getCachedBasicMaterial(0xffffff, {
    map: getContactShadowTexture(),
    opacity: clamped,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
}

export function addContactShadow(parent, x, y, z, w, d, opacity = 1.0) {
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(w, d), getContactShadowMaterial(opacity));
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

function addWorldBox(parent, w, h, d, x, y, z, matKey, tileSize = 1.0, cast = true) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.attributes.uv;
  const norm = geo.attributes.normal;
  for (let i = 0; i < uv.count; i++) {
    const nx = Math.abs(norm.getX(i));
    const ny = Math.abs(norm.getY(i));
    if (nx > 0.5) {
      uv.setXY(i, uv.getX(i) * (d / tileSize), uv.getY(i) * (h / tileSize));
    } else if (ny > 0.5) {
      uv.setXY(i, uv.getX(i) * (w / tileSize), uv.getY(i) * (d / tileSize));
    } else {
      uv.setXY(i, uv.getX(i) * (w / tileSize), uv.getY(i) * (h / tileSize));
    }
  }
  uv.needsUpdate = true;
  const mesh = new THREE.Mesh(geo, mat(matKey));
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
  spout.receiveShadow = true;
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.025, 0.03, 12), chrome);
  base.position.y = 0.015;
  base.castShadow = true;
  base.receiveShadow = true;
  const lever = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.012, 0.065), chrome);
  lever.position.set(0, 0.055, 0.032);
  lever.castShadow = true;
  lever.receiveShadow = true;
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

  const leafMat = getCachedStandardMaterial(0x356b38, {
    roughness: 0.68,
    side: THREE.DoubleSide
  });
  const leafDarkMat = getCachedStandardMaterial(0x265229, {
    roughness: 0.72,
    side: THREE.DoubleSide
  });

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
    leg.receiveShadow = true;
    g.add(leg);
  }

  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.135, 0.01, 8, 20), lMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = seatH * 0.34;
  ring.castShadow = true;
  ring.receiveShadow = true;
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
  ped.receiveShadow = true;
  g.add(ped);
  // Rounded bowl + lid
  const bowl = new THREE.Mesh(new THREE.SphereGeometry(0.19, 18, 12), ceramic);
  bowl.scale.set(0.95, 0.55, 1.25);
  bowl.position.set(0, 0.34, -0.08);
  bowl.castShadow = true;
  bowl.receiveShadow = true;
  g.add(bowl);
  const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.175, 0.032, 18), ceramic);
  lid.scale.set(0.98, 1.0, 1.22);
  lid.position.set(0, 0.425, -0.075);
  lid.castShadow = true;
  lid.receiveShadow = true;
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
    const fm = getCachedStandardMaterial(col, { roughness: 0.42 });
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
  const colors = [0x15803d, 0x92400e, 0xd97706, 0x1e293b];
  for (let i = 0; i < count; i++) {
    const bx = -width / 2 + 0.08 + (i / Math.max(1, count - 1)) * (width - 0.16);
    const bh = 0.16 + (i % 3) * 0.045;
    const bm = getCachedStandardMaterial(colors[i % colors.length], {
      roughness: 0.18,
      metalness: 0.12
    });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.028, bh, 10), bm);
    body.position.set(bx, bh / 2, (i % 2 === 0 ? -0.02 : 0.02));
    body.receiveShadow = true;
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.016, 0.07, 8), bm);
    neck.position.set(bx, bh + 0.03, (i % 2 === 0 ? -0.02 : 0.02));
    neck.receiveShadow = true;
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
  const glassMat = getMaterial('smoked_glass');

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
        leg.receiveShadow = true;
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
    hnd.receiveShadow = true;
    g.add(hnd);
  });
  // Recessed ice/water dispenser + subtle green digital display on South (left-facing-camera) door
  addBox(g, 0.03, 0.34, 0.2, -w / 2 - 0.002, 1.18, d * 0.24, dark, false);
  const led = new THREE.Mesh(
    new THREE.BoxGeometry(0.01, 0.05, 0.1),
    getCachedBasicMaterial(0x4ade80)
  );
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
  ring.receiveShadow = true;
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
  hub.receiveShadow = true;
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
  const doorGapMat = getCachedStandardMaterial(0x9b9589, { roughness: 0.75 });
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
  const picketMatrices = [];
  for (let lz = 0.86; lz >= -1.24; lz -= 0.16) {
    picketMatrices.push(new THREE.Matrix4().makeTranslation(-0.41, 0.48, lz));
  }
  if (picketMatrices.length > 0) {
    g.add(
      createInstancedGroup(
        new THREE.BoxGeometry(0.026, 0.84, 0.026),
        darkWood,
        picketMatrices,
        { castShadow: true, receiveShadow: true, name: 'hallway_1a_balustrade_pickets' }
      )
    );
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
  const nicheBackMat = getCachedStandardMaterial(0xd9d6ce, { roughness: 0.9 });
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
  const curtain = getCachedStandardMaterial(0x262930, { roughness: 0.92, side: THREE.DoubleSide });
  const boxMat = getCachedStandardMaterial(0xb79066, { roughness: 0.86 });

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
  const curtainLight = getCachedStandardMaterial(0x525864, { roughness: 0.92, side: THREE.DoubleSide });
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
    burner.receiveShadow = true;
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
  drain.receiveShadow = true;
  g.add(drain);

  // West white-framed glass shower enclosure & entry door (lx = -w/2)
  const fx = -w / 2 + 0.02;
  // Perimeter white frame rails (top, bottom, North jamb, South jamb, center mullion)
  addBox(g, 0.036, 0.042, d, fx, trayH + wallH, 0, trim, true);
  addBox(g, 0.036, 0.036, d, fx, trayH + 0.018, 0, trim, true);
  addBox(g, 0.038, wallH, 0.042, fx, trayH + wallH / 2, -d / 2 + 0.021, trim, true);
  addBox(g, 0.038, wallH, 0.042, fx, trayH + wallH / 2, d / 2 - 0.021, trim, true);
  addBox(g, 0.032, wallH, 0.032, fx, trayH + wallH / 2, -0.06, trim, true);
  // Fixed South glass panel + hinged/sliding North door glass panel
  addBox(g, 0.012, wallH - 0.06, d * 0.46, fx, trayH + wallH / 2, 0.25, glass, false);
  addBox(g, 0.012, wallH - 0.06, d * 0.44, fx, trayH + wallH / 2, -0.31, glass, false);
  // White vertical shower door handle (seen at 00:48)
  addRounded(g, 0.045, 0.24, 0.022, fx - 0.028, 1.06, -0.14, trim, 0.008, false, 2);

  // Chrome thermostatic mixer, vertical riser rail & showerhead on South-East wall (00:49)
  addBox(g, 0.24, 0.055, 0.07, 0.08, 1.12, d / 2 - 0.04, chrome, false);
  const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.86, 10), chrome);
  rail.position.set(0.08, 1.66, d / 2 - 0.045);
  rail.receiveShadow = true;
  const head = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.042, 0.035, 16), chrome);
  head.rotation.x = 0.55;
  head.position.set(0.08, 2.02, d / 2 - 0.14);
  head.receiveShadow = true;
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
    pipe.receiveShadow = true;
    g.add(pipe);
  });
  // Top vertical concentric flue riser into horizontal twin flues running East along North wall
  const vFlue = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.56, 12), trim);
  vFlue.position.set(0, 2.28, -0.02);
  vFlue.receiveShadow = true;
  const hWhiteFlue = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 1.25, 12), trim);
  hWhiteFlue.rotation.z = Math.PI / 2;
  hWhiteFlue.position.set(0.58, 2.52, -0.02);
  hWhiteFlue.receiveShadow = true;
  const hGreyFlue = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 1.15, 12), chrome);
  hGreyFlue.rotation.z = Math.PI / 2;
  hGreyFlue.position.set(0.54, 2.4, 0.02);
  hGreyFlue.receiveShadow = true;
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

  // Main curved indoor split AC housing (Photo 3 & Photo 6: cream-white Daikin unit)
  addRounded(g, 0.84, 0.26, 0.2, 0, 0, 0, casing, 0.032);
  // Horizontal dark air-discharge louver recess along bottom front
  addBox(g, 0.74, 0.04, 0.022, 0, -0.086, 0.095, dark, false);
  // Adjustable white louver vane
  addBox(g, 0.72, 0.016, 0.028, 0, -0.096, 0.105, trim, false);
  // Subtle top intake grille slot & status indicator
  addBox(g, 0.72, 0.012, 0.07, 0, 0.132, -0.01, dark, false);
  addBox(g, 0.045, 0.016, 0.01, 0.26, -0.02, 0.101, dark, false);
  // Small wall-mounted white AC power outlet box directly underneath right/West end (Photo 6)
  addBox(g, 0.065, 0.075, 0.024, 0.22, -0.19, -0.085, trim, false);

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
 * 1c 2F L-shaped pale-grey painted timber stairwell balustrade matching Photos 1, 3, 6 & 7:
 * - North edge (lz = -0.44): OPEN horizontal-rail railing (East newel post, middle post, West corner post,
 *   flat top handrail, single mid-rail, low floor curb, plus inner sloped stairwell handrail).
 * - West return (lx = -0.975): SOLID vertical tongue-and-groove boarded kneewall with horizontal bracing cleats
 *   on the stairwell side, lower stairwell lining wall, and caged round bulkhead lamp (kooilamp) below floor level.
 * Local origin at 2F floor level centered over the stairwell at (x = 4.225, z = 7.06).
 */
export function buildStair1cBalustrade2F(parent, x, y, z) {
  const g = new THREE.Group();
  const greyWood = getMaterial('pale_grey_beam');
  const lampGlow = getMaterial('led_warm');
  const darkLine = getMaterial('dark_metal');
  const balH = 0.86;

  // 1. North OPEN horizontal-rail balustrade (lx = -0.975..+0.975, lz = -0.44)
  // Three square posts: East arrival newel, center post, West corner post
  addBox(g, 0.095, balH + 0.05, 0.095, 0.975, (balH + 0.05) / 2, -0.44, greyWood, true);
  addBox(g, 0.072, balH, 0.072, 0.02, balH / 2, -0.44, greyWood, true);
  addBox(g, 0.09, balH + 0.03, 0.09, -0.975, (balH + 0.03) / 2, -0.44, greyWood, true);
  // Wide flat top handrail + single open mid-rail + low floor curb around stairwell edge
  addBox(g, 2.02, 0.052, 0.095, 0, balH, -0.44, greyWood, true);
  addBox(g, 1.94, 0.055, 0.048, 0, 0.44, -0.44, greyWood, true);
  addBox(g, 2.02, 0.055, 0.08, 0, 0.028, -0.44, greyWood, false);

  // Inner descending diagonal handrail along North side of stairwell (Photo 1 & Photo 7)
  const innerRail = addBox(g, 1.48, 0.042, 0.045, 0.2, -0.18, -0.37, greyWood, false);
  innerRail.rotation.z = 0.72;

  // 2. West SOLID vertical tongue-and-groove boarded return kneewall (lx = -0.975, lz = -0.44..+0.45)
  const grooveMat = getMaterial('zinc_metal');
  addBox(g, 0.095, 0.052, 0.94, -0.975, balH, 0.005, greyWood, true);
  addBox(g, 0.042, balH - 0.04, 0.89, -0.975, balH / 2, 0.005, greyWood, true);
  // Subtle vertical tongue-and-groove shadow lines on both faces (Photo 3 & Photo 7)
  for (let bz = -0.36; bz <= 0.38; bz += 0.115) {
    addBox(g, 0.046, balH - 0.08, 0.006, -0.975, balH / 2, bz, grooveMat, false);
  }
  // Horizontal framing cleats on the East (stairwell) face of the West return (Photo 7)
  addBox(g, 0.045, 0.055, 0.88, -0.942, 0.44, 0.005, greyWood, false);
  addBox(g, 0.045, 0.06, 0.88, -0.942, 0.06, 0.005, greyWood, false);
  addBox(g, 0.045, 0.055, 0.88, -0.942, balH - 0.06, 0.005, greyWood, false);
  // Horizontal framing cleat on the West (3.06 room) face as well (Photo 3)
  addBox(g, 0.028, 0.048, 0.88, -1.005, 0.44, 0.005, greyWood, false);
  addBox(g, 0.028, 0.052, 0.88, -1.005, 0.04, 0.005, greyWood, false);

  // 3. Lower stairwell West headwall drop + round caged bulkhead lamp (kooilamp, Photo 7)
  addBox(g, 0.06, 0.68, 0.92, -0.975, -0.34, 0.005, greyWood, false);
  const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.095, 0.04, 18), greyWood);
  lampBase.rotation.z = Math.PI / 2;
  lampBase.position.set(-0.935, -0.22, 0.02);
  const lampGlass = new THREE.Mesh(new THREE.SphereGeometry(0.072, 16, 12), lampGlow);
  lampGlass.scale.set(0.62, 1, 1);
  lampGlass.position.set(-0.915, -0.22, 0.02);
  // Subtle protective cross-cage over bulkhead dome
  const cageV = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.165, 0.012), darkLine);
  cageV.position.set(-0.905, -0.22, 0.02);
  const cageH = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.012, 0.165), darkLine);
  cageH.position.set(-0.905, -0.22, 0.02);
  g.add(lampBase, lampGlass, cageV, cageH);

  // Clean stairwell opening trim fascia along South wall inside well (Photo 7 left)
  addBox(g, 1.98, 0.14, 0.035, 0, -0.07, 0.44, greyWood, false);

  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

/**
 * 1c 3.08 Terrace: white-painted brick gable dormer side, dark green fascia & bargeboard,
 * mossy orange-red Dutch clay pantile sloped roof, leaning white panel, raw wood corner strip,
 * rooftop Daikin AC outdoor unit, and white PVC conduit running along 1c's brick wall.
 * Origin at (x = 3.55 East corner of 3.02, y = terrace floor 2.90, z = -3.30 South face of 3.02).
 */
export function buildTerraceDormerRoof(parent, x, y, z) {
  const g = new THREE.Group();
  const whiteBrick = getMaterial('painted_white_brick');
  const greenTrim = getMaterial('front_door_green');
  const pantile = getMaterial('mossy_clay_pantile');
  const rawWood = getMaterial('weathered_fence_wood');
  const whiteTrim = getMaterial('white_trim');
  const darkMetal = getMaterial('dark_metal');
  const zinc = getMaterial('zinc_metal');
  const warmLed = getMaterial('led_warm');

  const slopeW = 0.88;
  const slopeH = 2.66;
  const roofD = 1.06;
  const slopeLen = Math.hypot(slopeW, slopeH);
  const slopeAng = Math.atan2(slopeW, slopeH);

  // 1. White-painted brick gable triangle on South face (z = -0.02..+0.06)
  const triShape = new THREE.Shape();
  triShape.moveTo(0, 0);
  triShape.lineTo(slopeW, 0);
  triShape.lineTo(0, slopeH);
  triShape.closePath();
  const triGeo = new THREE.ExtrudeGeometry(triShape, { depth: 0.14, bevelEnabled: false });
  const triUv = triGeo.attributes.uv;
  for (let i = 0; i < triUv.count; i++) {
    triUv.setXY(i, triUv.getX(i) * 1.1, triUv.getY(i) * 1.1);
  }
  triUv.needsUpdate = true;
  const gableMesh = new THREE.Mesh(triGeo, whiteBrick);
  gableMesh.position.set(0, 0, -0.07);
  gableMesh.castShadow = true;
  gableMesh.receiveShadow = true;
  g.add(gableMesh);

  // Solid backing box hidden under the sloped pantile roof so no daylight leaks through from inside
  const backShape = new THREE.Shape();
  backShape.moveTo(0, 0);
  backShape.lineTo(slopeW - 0.04, 0);
  backShape.lineTo(0, slopeH - 0.06);
  backShape.closePath();
  const backGeo = new THREE.ExtrudeGeometry(backShape, { depth: roofD - 0.06, bevelEnabled: false });
  const backMesh = new THREE.Mesh(backGeo, whiteBrick);
  backMesh.position.set(0, 0, -roofD + 0.04);
  backMesh.receiveShadow = true;
  g.add(backMesh);

  // 2. Steep sloped mossy clay pantile roof deck (faces East/upward, running from brick wall z=-1.06 to South gable z=+0.05)
  const tileDeck = addBox(g, 0.085, slopeLen + 0.08, roofD + 0.08, slopeW / 2 + 0.03, slopeH / 2 + 0.02, -roofD / 2 + 0.02, pantile, true);
  tileDeck.rotation.z = slopeAng;
  tileDeck.receiveShadow = true;

  // Lead flashing strip along South bargeboard edge
  const lead = addBox(g, 0.06, slopeLen + 0.08, 0.07, slopeW / 2 + 0.035, slopeH / 2 + 0.02, 0.055, zinc, false);
  lead.rotation.z = slopeAng;

  // 3. Dark forest-green sloped bargeboard + horizontal roof fascia above 3.02 green door
  const barge = addBox(g, 0.11, slopeLen + 0.16, 0.09, slopeW / 2 + 0.015, slopeH / 2 + 0.04, 0.085, greenTrim, true);
  barge.rotation.z = slopeAng;

  // Horizontal fascia above white-brick door facade (spans West from x=-1.40 to x=0.04)
  addBox(g, 1.46, 0.19, 0.1, -0.68, slopeH + 0.07, 0.08, greenTrim, true);
  addBox(g, 1.46, 0.07, 0.16, -0.68, slopeH + 0.17, 0.07, greenTrim, true);

  // Tiny hanging bulb under green fascia above door (Photo 2)
  const cord = addBox(g, 0.01, 0.18, 0.01, -0.58, slopeH - 0.07, 0.12, darkMetal, false);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 8), warmLed);
  bulb.position.set(-0.58, slopeH - 0.17, 0.12);
  g.add(cord, bulb);

  // 4. Narrow raw horizontal wood cladding strip bridging Bar Lounge corner (x=-1.40) to white brick dormer
  addBox(g, 0.24, 2.68, 0.12, -1.28, 1.34, 0.05, rawWood, true);
  for (let ry = 0.2; ry < 2.65; ry += 0.18) {
    addBox(g, 0.25, 0.014, 0.128, -1.28, ry, 0.05, darkMetal, false);
  }
  // Small dark wood fascia cap over the raw wood strip
  addBox(g, 0.34, 0.22, 0.14, -1.25, slopeH - 0.04, 0.08, getMaterial('weathered_table_wood'), true);

  // 5. Leaning white flat panel resting against the lower East side of the pantile slope (Photos 2 & 5)
  const panel = addBox(g, 0.035, 1.05, 0.62, slopeW - 0.06, 0.48, -0.45, whiteTrim, true);
  panel.rotation.z = 0.34;

  // 6. White Daikin AC outdoor unit sitting on top of 3.02 flat roof (Photo 2 & 4)
  const acGroup = new THREE.Group();
  const acW = 0.78;
  const acH = 0.56;
  const acD = 0.29;
  addRounded(acGroup, acW, acH, acD, 0, acH / 2 + 0.05, 0, whiteTrim, 0.018, true);
  // Rubber mounting feet
  addBox(acGroup, 0.08, 0.05, acD + 0.04, -0.26, 0.025, 0, darkMetal, false);
  addBox(acGroup, 0.08, 0.05, acD + 0.04, 0.26, 0.025, 0, darkMetal, false);
  // Circular dark fan grille on South face
  const fanBg = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.025, 18), darkMetal);
  fanBg.rotation.x = Math.PI / 2;
  fanBg.position.set(-0.14, acH / 2 + 0.05, acD / 2 + 0.005);
  fanBg.receiveShadow = true;
  acGroup.add(fanBg);
  // White horizontal grille slats over fan opening
  for (let gy = -0.15; gy <= 0.15; gy += 0.045) {
    addBox(acGroup, 0.36, 0.012, 0.028, -0.14, acH / 2 + 0.05 + gy, acD / 2 + 0.012, whiteTrim, false);
  }
  // Small Daikin teal badge on top-right
  const badgeMat = getMaterial('spa_water');
  addBox(acGroup, 0.13, 0.032, 0.012, 0.22, acH - 0.04, acD / 2 + 0.008, badgeMat, false);
  acGroup.position.set(-0.34, slopeH + 0.27, -0.52);
  g.add(acGroup);

  // 7. White PVC conduit / refrigerant pipes running East along 1c South brick wall & up toward roof (Photo 3 & 5)
  addBox(g, 0.055, 0.055, 0.26, 0.25, slopeH + 0.25, -0.88, whiteTrim, false);
  addBox(g, 1.9, 0.042, 0.042, 1.05, slopeH - 0.08, -0.96, whiteTrim, false);
  addBox(g, 0.042, 0.65, 0.042, 2.0, slopeH - 0.4, -0.96, whiteTrim, false);
  // Diagonal white pipe trunk going up the brick wall left of the 2F screen window (Photo 3)
  const diagPipe = addBox(g, 0.09, 1.52, 0.07, 0.42, slopeH + 1.05, -0.94, whiteTrim, false);
  diagPipe.rotation.z = -0.16;
  // Small outdoor electrical junction box beside AC unit
  addBox(g, 0.12, 0.12, 0.09, 0.16, slopeH + 0.36, -0.94, getMaterial('hallway_vinyl_beige'), false);

  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

/**
 * 1c 3.08 Terrace NE Storage Alcove: green corrugated awning roof with coiled yellow hose,
 * tall dark grey 2-door resin cabinet on wooden pallet, open shelves, and folded lawn chairs.
 * Origin at (x = 5.26 center of awning, y = terrace floor 2.90, z = -3.86 center depth against 1c brick wall).
 */
export function buildTerraceGreenAwning(parent, x, y, z) {
  const g = new THREE.Group();
  const awningMat = getMaterial('green_corrugated_roof');
  const resinMat = getMaterial('dark_grey_resin');
  const handleMat = getMaterial('hallway_vinyl_beige');
  const woodMat = getMaterial('weathered_fence_wood');
  const darkMetal = getMaterial('dark_metal');
  const hoseMat = getCachedStandardMaterial(0xeab308, { roughness: 0.45 });
  const redFabric = getCachedStandardMaterial(0xb91c1c, { roughness: 0.85 });
  const blueFabric = getMaterial('navy_accent_wall');

  // 1. Sloped green corrugated roof awning (1.68m wide x 0.96m deep)
  const awning = addBox(g, 1.72, 0.045, 0.98, 0, 1.98, 0.02, awningMat, true);
  awning.rotation.x = 0.24;
  // Supporting timber beam & posts
  addBox(g, 1.66, 0.06, 0.06, 0, 1.9, 0.4, woodMat, true);
  addBox(g, 0.055, 1.9, 0.055, -0.78, 0.95, -0.34, woodMat, true);
  addBox(g, 0.055, 1.9, 0.055, 0.78, 0.95, -0.34, woodMat, true);

  // Coiled yellow garden hose resting on top of the green awning (Photos 2, 3, 5)
  for (let i = 0; i < 2; i++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.15 - i * 0.02, 0.014, 8, 20), hoseMat);
    ring.rotation.x = Math.PI / 2 + 0.24;
    ring.position.set(-0.42 + i * 0.03, 2.04 + i * 0.016, -0.02 + i * 0.015);
    ring.receiveShadow = true;
    g.add(ring);
  }

  // 2. Wooden pallet base under storage cabinet
  addBox(g, 0.76, 0.09, 0.46, -0.36, 0.045, -0.1, woodMat, true);

  // 3. Tall dark grey 2-door plastic outdoor storage cabinet (Photo 5)
  const cabW = 0.7;
  const cabH = 1.72;
  const cabD = 0.42;
  const cabX = -0.36;
  const cabZ = -0.1;
  addRounded(g, cabW, cabH, cabD, cabX, 0.09 + cabH / 2, cabZ, resinMat, 0.016, true);
  // Center door seam & horizontal mid-rib
  addBox(g, 0.014, cabH - 0.04, 0.016, cabX, 0.09 + cabH / 2, cabZ + cabD / 2 + 0.004, darkMetal, false);
  addBox(g, cabW - 0.02, 0.018, 0.016, cabX, 0.09 + cabH * 0.52, cabZ + cabD / 2 + 0.004, darkMetal, false);
  // Vertical light-grey handles
  addBox(g, 0.024, 0.18, 0.032, cabX - 0.055, 0.09 + cabH * 0.52, cabZ + cabD / 2 + 0.02, handleMat, false);
  addBox(g, 0.024, 0.18, 0.032, cabX + 0.055, 0.09 + cabH * 0.52, cabZ + cabD / 2 + 0.02, handleMat, false);

  // 4. Open wooden wall shelf alcove to the right of the cabinet
  addBox(g, 0.76, 0.035, 0.3, 0.42, 1.38, -0.22, woodMat, true);
  addBox(g, 0.76, 0.035, 0.3, 0.42, 0.88, -0.22, woodMat, true);
  // Small bottles/bucket props
  addBox(g, 0.08, 0.22, 0.08, 0.16, 1.5, -0.2, getMaterial('white_trim'), false);
  addBox(g, 0.16, 0.18, 0.16, 0.42, 1.48, -0.2, darkMetal, false);
  const bucket = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.085, 0.24, 12), darkMetal);
  bucket.position.set(0.2, 0.12, -0.05);
  bucket.receiveShadow = true;
  g.add(bucket);

  // 5. Folded outdoor lawn chairs leaning in the NE corner (Photo 5)
  const redChair = addBox(g, 0.08, 0.88, 0.52, 0.62, 0.44, 0.22, redFabric, true);
  redChair.rotation.z = -0.14;
  const blueChair = addBox(g, 0.09, 0.96, 0.58, 0.74, 0.48, 0.32, blueFabric, true);
  blueChair.rotation.z = -0.1;

  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

/**
 * Long rustic weathered wooden dining table with white-painted legs, 4 wicker chairs,
 * grey pedal trash bin under West end, and subtle tabletop bottles/herb pot (Photos 1 & 4).
 */
export function buildTerraceDiningSet(parent, x, y, z) {
  const g = new THREE.Group();
  const topMat = getMaterial('weathered_table_wood');
  const legMat = getMaterial('white_plaster');
  const wickerMat = getMaterial('wicker');
  const binMat = getCachedStandardMaterial(0xb8bec2, { roughness: 0.42, metalness: 0.18 });
  const greenGlass = getCachedStandardMaterial(0x1e6b3a, { roughness: 0.18, metalness: 0.08, transparent: true, opacity: 0.86 });
  const amberGlass = getCachedStandardMaterial(0x6d3b14, { roughness: 0.22, metalness: 0.06, transparent: true, opacity: 0.88 });
  const purplePot = getMaterial('armchair_plum');
  const herbMat = getCachedStandardMaterial(0x3f6b34, { roughness: 0.86, flatShading: true });

  const tw = 2.02;
  const td = 0.88;
  const th = 0.75;

  // Table top + white blocky legs & apron
  addRounded(g, tw, 0.045, td, 0, th, 0, topMat, 0.012, true);
  addBox(g, tw - 0.14, 0.09, 0.04, 0, th - 0.06, -td / 2 + 0.06, legMat, false);
  addBox(g, tw - 0.14, 0.09, 0.04, 0, th - 0.06, td / 2 - 0.06, legMat, false);
  [
    [-tw / 2 + 0.08, -td / 2 + 0.08],
    [tw / 2 - 0.08, -td / 2 + 0.08],
    [-tw / 2 + 0.08, td / 2 - 0.08],
    [tw / 2 - 0.08, td / 2 - 0.08]
  ].forEach(([lx, lz]) => {
    addBox(g, 0.085, th - 0.02, 0.085, lx, (th - 0.02) / 2, lz, legMat, true);
  });

  // 4 woven wicker dining chairs (2 North, 2 South)
  const addWickerChair = (cx, cz, rotY) => {
    const ch = new THREE.Group();
    addRounded(ch, 0.44, 0.05, 0.42, 0, 0.44, 0, wickerMat, 0.016, true);
    const back = addRounded(ch, 0.44, 0.44, 0.055, 0, 0.66, -0.19, wickerMat, 0.022, true);
    back.rotation.x = -0.12;
    addBox(ch, 0.04, 0.04, 0.34, -0.21, 0.62, -0.02, wickerMat, false);
    addBox(ch, 0.04, 0.04, 0.34, 0.21, 0.62, -0.02, wickerMat, false);
    [
      [-0.18, -0.17],
      [0.18, -0.17],
      [-0.18, 0.17],
      [0.18, 0.17]
    ].forEach(([lx, lz]) => {
      addBox(ch, 0.036, 0.44, 0.036, lx, 0.22, lz, wickerMat, true);
    });
    ch.position.set(cx, 0, cz);
    ch.rotation.y = rotY;
    g.add(ch);
  };
  addWickerChair(-0.46, -0.48, 0.08);
  addWickerChair(0.46, -0.48, -0.06);
  addWickerChair(-0.42, 0.48, Math.PI - 0.1);
  addWickerChair(0.48, 0.48, Math.PI + 0.12);

  // Grey plastic pedal trash bin tucked under West end of table (Photo 1)
  addRounded(g, 0.34, 0.56, 0.3, -tw / 2 + 0.24, 0.28, 0.14, binMat, 0.04, true);
  addRounded(g, 0.35, 0.05, 0.31, -tw / 2 + 0.24, 0.57, 0.14, getMaterial('dark_grey_resin'), 0.02, false);

  // Tabletop props (green swing-top bottle, 2 brown beer bottles, purple herb pot)
  const gBottle = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.042, 0.24, 10), greenGlass);
  gBottle.position.set(0.28, th + 0.14, 0.12);
  g.add(gBottle);
  [
    [-0.18, -0.14],
    [-0.08, -0.18]
  ].forEach(([bx, bz]) => {
    const ab = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.03, 0.2, 8), amberGlass);
    ab.position.set(bx, th + 0.12, bz);
    g.add(ab);
  });
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.05, 0.11, 10), purplePot);
  pot.position.set(0.08, th + 0.075, -0.04);
  const herb = new THREE.Mesh(new THREE.DodecahedronGeometry(0.08, 0), herbMat);
  herb.position.set(0.08, th + 0.17, -0.04);
  herb.scale.set(1.1, 0.9, 1.1);
  g.add(pot, herb);

  addContactShadow(g, 0, 0, 0, tw + 0.5, td + 0.7, 0.55);
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

/**
 * Large potted Mediterranean olive tree in matte dark pot (Photos 1 & 5).
 */
export function buildTerraceOliveTree(parent, x, y, z) {
  const g = new THREE.Group();
  const potMat = getMaterial('dark_grey_resin');
  const barkMat = getCachedStandardMaterial(0x615644, { roughness: 0.95 });
  const soilMat = getCachedStandardMaterial(0x3a2e23, { roughness: 0.98 });
  const oliveGreens = [0x607352, 0x4f6142];

  // Tapered dark grey/black pot
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.17, 0.38, 16), potMat);
  pot.position.y = 0.19;
  pot.castShadow = true;
  pot.receiveShadow = true;
  const soil = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.03, 14), soilMat);
  soil.position.y = 0.365;
  soil.receiveShadow = true;
  g.add(pot, soil);

  // Thick gnarled trunk + branching upper limbs
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.058, 0.58, 9), barkMat);
  trunk.position.set(0.01, 0.64, 0);
  trunk.rotation.z = -0.06;
  trunk.castShadow = true;
  trunk.receiveShadow = true;
  g.add(trunk);

  [
    [-0.12, 0.98, 0.08, 0.38, 0.22],
    [0.14, 1.02, -0.08, -0.34, -0.2],
    [0.02, 1.08, 0.14, 0.14, 0.38]
  ].forEach(([bx, by, bz, rz, rx]) => {
    const branch = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.028, 0.42, 7), barkMat);
    branch.position.set(bx, by, bz);
    branch.rotation.set(rx, 0, rz);
    branch.castShadow = true;
    branch.receiveShadow = true;
    g.add(branch);
  });

  // Layered airy olive foliage clusters
  const clusters = [
    [0, 1.24, 0, 0.3],
    [-0.24, 1.16, 0.14, 0.24],
    [0.24, 1.18, -0.1, 0.25],
    [0.04, 1.46, 0.06, 0.24],
    [-0.12, 1.38, -0.16, 0.22],
    [0.18, 1.34, 0.18, 0.2],
    [0.06, 1.62, -0.04, 0.16]
  ];
  clusters.forEach(([cx, cy, cz, r], i) => {
    const m = getCachedStandardMaterial(oliveGreens[i % oliveGreens.length], {
      roughness: 0.85,
      flatShading: true
    });
    const puff = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 1), m);
    puff.position.set(cx, cy, cz);
    puff.scale.set(1.05, 1.15, 0.96);
    puff.castShadow = true;
    puff.receiveShadow = true;
    g.add(puff);
  });

  addContactShadow(g, 0, 0, 0, 0.62, 0.62, 0.5);
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

/**
 * 1b North brick wall terrace fixtures (Photo 1 right wall):
 * 2 wooden lattice trellis panels, planter boxes & ivy, hanging terracotta pot,
 * outdoor power outlet + conduit, vintage hanging lantern, downspout pipe, watering can.
 * Origin at (x = 4.10 center of wall, y = terrace floor 2.90, z = -0.02 north brick face of 1b).
 */
export function buildTerraceTrellisWall(parent, x, y, z) {
  const g = new THREE.Group();
  const trellisWood = getMaterial('oak_wood');
  const resinMat = getMaterial('dark_grey_resin');
  const zinc = getMaterial('zinc_metal');
  const darkMetal = getMaterial('dark_metal');
  const warmLed = getMaterial('led_warm');
  const greyBox = getMaterial('hallway_vinyl_beige');
  const terraMat = getCachedStandardMaterial(0x9a4636, { roughness: 0.8 });
  const canMat = getCachedStandardMaterial(0x6ea88b, { roughness: 0.52 });
  const foliageMat = getCachedStandardMaterial(0x3f6b34, { roughness: 0.86, flatShading: true });

  // Two light-wood trellis panels mounted against brick wall
  [-0.95, 0.25].forEach(tx => {
    const pw = 0.84;
    const ph = 1.98;
    const y0 = 0.42;
    for (let sx = -pw / 2; sx <= pw / 2 + 0.01; sx += pw / 3) {
      addBox(g, 0.032, ph, 0.026, tx + sx, y0 + ph / 2, -0.04, trellisWood, false);
    }
    for (let sy = y0; sy <= y0 + ph + 0.01; sy += 0.24) {
      addBox(g, pw + 0.04, 0.026, 0.022, tx, sy, -0.056, trellisWood, false);
    }
  });

  // Small terracotta hanging pot on upper trellis + tiny solar glass bulb
  const hp = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.06, 0.13, 10), terraMat);
  hp.position.set(-0.78, 2.02, -0.14);
  hp.rotation.x = -0.35;
  hp.receiveShadow = true;
  const solar = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), warmLed);
  solar.position.set(-0.78, 1.84, -0.12);
  g.add(hp, solar);

  // Planter boxes & round pot along the base with green plants/climbing ivy
  const rPot = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.14, 0.28, 14), resinMat);
  rPot.position.set(-1.35, 0.14, -0.24);
  rPot.castShadow = true;
  rPot.receiveShadow = true;
  g.add(rPot);
  addBox(g, 0.56, 0.26, 0.3, -0.75, 0.13, -0.22, resinMat, true);
  addBox(g, 0.56, 0.26, 0.3, 0.05, 0.13, -0.22, resinMat, true);
  addBox(g, 0.42, 0.24, 0.28, 0.72, 0.12, -0.22, resinMat, true);

  [
    [-1.35, 0.32, -0.24, 0.14],
    [-0.82, 0.34, -0.22, 0.16],
    [-0.58, 0.32, -0.2, 0.14],
    [-0.02, 0.35, -0.22, 0.18],
    [0.18, 0.34, -0.22, 0.16],
    [0.7, 0.32, -0.22, 0.16],
    [0.32, 0.62, -0.14, 0.17],
    [0.44, 0.92, -0.12, 0.16],
    [0.38, 1.24, -0.12, 0.14]
  ].forEach(([px, py, pz, r]) => {
    const f = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 0), foliageMat);
    f.position.set(px, py, pz);
    f.scale.set(1.15, 0.85, 0.9);
    f.receiveShadow = true;
    g.add(f);
  });

  // Outdoor double grey power outlet box + vertical conduit at West end (Photo 1 bottom right)
  addBox(g, 0.18, 0.11, 0.075, -1.68, 0.44, -0.05, greyBox, false);
  addBox(g, 0.024, 1.75, 0.024, -1.72, 1.32, -0.03, greyBox, false);

  // Vintage hanging lantern near East end + galvanized downspout at corner (Photo 1)
  addBox(g, 0.16, 0.024, 0.18, 1.56, 2.08, -0.14, darkMetal, false);
  const lGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.07, 0.24, 6), warmLed);
  lGlass.position.set(1.56, 1.88, -0.18);
  const lCap = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.09, 6), darkMetal);
  lCap.position.set(1.56, 2.02, -0.18);
  lCap.receiveShadow = true;
  g.add(lGlass, lCap);

  const downspout = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 2.82, 10), zinc);
  downspout.position.set(1.78, 1.41, -0.08);
  downspout.receiveShadow = true;
  g.add(downspout);

  // Light-green watering can sitting near East end of planters
  const wcBody = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.11, 0.22, 12), canMat);
  wcBody.position.set(1.42, 0.11, -0.58);
  wcBody.receiveShadow = true;
  const wcSpout = addBox(g, 0.18, 0.026, 0.026, 1.29, 0.16, -0.58, canMat, false);
  wcSpout.rotation.z = -0.52;
  g.add(wcBody, wcSpout);

  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

/**
 * Inside face of 1c 3.08 East wooden fence (Photo 1 straight ahead):
 * cat-proofing netting above fence with posts, 3-tier black planter boxes, birdhouse,
 * and square weathered-grey mirror frame.
 * Origin at (x = 6.01 inside face of fence, y = terrace floor 2.90, z = -2.18 center Z).
 */
export function buildTerraceFenceDetails(parent, x, y, z) {
  const g = new THREE.Group();
  const woodMat = getMaterial('weathered_fence_wood');
  const netMat = getMaterial('cat_netting');
  const resinMat = getMaterial('dark_grey_resin');
  const mirrorMat = getMaterial('chrome');
  const birdMat = getMaterial('oak_wood');
  const foliageMat = getCachedStandardMaterial(0x3f6b34, { roughness: 0.86, flatShading: true });

  // Cat-proofing netting stretching along top of fence (y = 1.90..2.75) + posts
  const netH = 0.86;
  const fenceD = 4.38;
  [-fenceD / 2 + 0.06, -0.6, 0.9, fenceD / 2 - 0.06].forEach(pz => {
    addBox(g, 0.065, netH + 0.1, 0.065, 0.02, 1.9 + netH / 2, pz, woodMat, true);
  });
  addBox(g, 0.055, 0.055, fenceD, 0.02, 1.9 + netH, 0, woodMat, false);
  const netPlane = new THREE.Mesh(new THREE.PlaneGeometry(fenceD, netH), netMat);
  netPlane.rotation.y = Math.PI / 2;
  netPlane.position.set(0.02, 1.9 + netH / 2, 0);
  netPlane.receiveShadow = true;
  g.add(netPlane);

  // Subtle North return cat netting meeting 1c's brick wall
  const northNet = new THREE.Mesh(new THREE.PlaneGeometry(1.4, netH), netMat);
  northNet.position.set(-0.68, 1.9 + netH / 2, -fenceD / 2 + 0.02);
  northNet.receiveShadow = true;
  g.add(northNet);

  // 3-tier wall-mounted black planter boxes on South half of fence (right half in Photo 1)
  [
    [0.52, 0.92, 0.42],
    [1.06, 0.92, 0.42],
    [0.52, 1.38, 0.4],
    [1.06, 1.38, 0.4],
    [0.52, 1.68, 0.36],
    [1.06, 1.68, 0.36]
  ].forEach(([pz, py, pw]) => {
    addBox(g, 0.18, 0.14, pw, -0.1, py, pz, resinMat, true);
    const leaf = new THREE.Mesh(new THREE.DodecahedronGeometry(0.11, 0), foliageMat);
    leaf.position.set(-0.12, py + 0.11, pz);
    leaf.scale.set(0.9, 0.72, pw * 3.4);
    leaf.receiveShadow = true;
    g.add(leaf);
  });
  // Ground-level planter box along East fence base
  addBox(g, 0.24, 0.22, 1.12, -0.13, 0.11, 0.8, resinMat, true);
  [0.42, 0.78, 1.12].forEach(pz => {
    const lf = new THREE.Mesh(new THREE.DodecahedronGeometry(0.14, 0), foliageMat);
    lf.position.set(-0.14, 0.26, pz);
    lf.scale.set(0.85, 0.75, 1.15);
    lf.receiveShadow = true;
    g.add(lf);
  });

  // Small wooden birdhouse mounted near NE edge of planter shelves
  addBox(g, 0.14, 0.22, 0.14, -0.09, 1.46, 0.08, birdMat, false);
  const bhRoof = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.09, 4), resinMat);
  bhRoof.position.set(-0.09, 1.6, 0.08);
  bhRoof.rotation.y = Math.PI / 4;
  bhRoof.castShadow = true;
  bhRoof.receiveShadow = true;
  g.add(bhRoof);

  // Square weathered-grey framed mirror on fence center
  addBox(g, 0.04, 0.42, 0.42, -0.03, 1.24, -0.42, resinMat, true);
  addBox(g, 0.048, 0.24, 0.24, -0.034, 1.24, -0.42, mirrorMat, false);

  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

/**
 * Exterior terrace dressing on 1b Bar Lounge East facade (Photo 4 left):
 * vertical weathered timber top fascia, scarf/stained-glass window accents inside glass doors,
 * folded silver aluminum step ladder, and string light wire with warm bulbs.
 * Origin at (x = 2.24 east face of Bar Lounge, y = terrace floor 2.90, z = -1.56 center Z).
 */
export function buildTerraceBarExterior(parent, x, y, z) {
  const g = new THREE.Group();
  const fasciaMat = getMaterial('weathered_fence_wood');
  const aluMat = getMaterial('chrome');
  const warmLed = getMaterial('led_warm');
  const darkMetal = getMaterial('dark_metal');

  // Vertical weathered timber fascia across top of Bar Lounge East facade (Photo 4)
  addBox(g, 0.08, 0.36, 3.34, 0.02, 2.54, 0, fasciaMat, true);
  addBox(g, 0.11, 0.045, 3.36, 0.04, 2.73, 0, aluMat, false);

  // Subtle FC Den Bosch blue/white/yellow/red vertical scarf bands just inside right glass panel
  const scarfColors = [0x1d4ed8, 0xf8fafc, 0xfacc15, 0xdc2626];
  scarfColors.forEach((col, idx) => {
    const sm = getCachedStandardMaterial(col, { roughness: 0.9, side: THREE.DoubleSide });
    addBox(g, 0.012, 0.88, 0.11, -0.1, 1.54, -1.06 + idx * 0.14, sm, false);
  });
  // Stained glass panel accent inside left glass bay
  addBox(g, 0.012, 0.44, 0.34, -0.1, 1.62, -0.26, getMaterial('stained_glass_bright'), false);

  // Folded silver aluminum step ladder leaning in front of left/North glass panel (Photos 2 & 4)
  const lad = new THREE.Group();
  [-0.18, 0.18].forEach(lz => {
    addBox(lad, 0.032, 1.24, 0.038, 0, 0.62, lz, aluMat, false);
    addBox(lad, 0.028, 1.22, 0.034, 0.14, 0.61, lz, aluMat, false);
  });
  [0.24, 0.48, 0.72, 0.96].forEach((ly, i) => {
    addBox(lad, 0.09, 0.022, 0.36, 0.015 + i * 0.004, ly, 0, aluMat, false);
  });
  lad.position.set(0.16, 0, -0.56);
  lad.rotation.z = 0.08;
  g.add(lad);

  // Dark rubber doormat in front of 1c's dark green door (x = 2.90, z = -2.92 world -> local x = 0.66, z = -1.36)
  addBox(g, 0.76, 0.02, 0.46, 0.68, 0.01, -1.38, getMaterial('entry_mat_tile'), false);

  // String light cord + warm bulbs running along Bar Lounge fascia
  addBox(g, 0.012, 0.012, 3.25, 0.08, 2.34, 0, darkMetal, false);
  for (let bz = -1.45; bz <= 1.45; bz += 0.48) {
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), warmLed);
    b.position.set(0.09, 2.31, bz);
    g.add(b);
  }

  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

/**
 * 1c 3.02 verk. ruimte details (Photos 2 & 3):
 * East sloped white vertical-paneled wall/soffit, dark-wood 3-hook coat rack,
 * compact black waste bin, dark ceiling perimeter trim, NW globe sconce,
 * switches/outlet, and South exterior weathered wood cladding.
 * Origin at room center (x = 2.70, y = 2.90, z = 8.15 in 1c local).
 */
export function buildVerk302Details(parent, x, y, z) {
  const g = new THREE.Group();
  const whiteTrim = getMaterial('white_trim');
  const darkMetal = getMaterial('dark_metal');
  const woodRack = getMaterial('dark_wood_laminate');
  const brass = getMaterial('gold_frame');
  const grooveMat = getCachedStandardMaterial(0xcbd5e1, { roughness: 0.7 });

  // 1. Sloped white vertical-paneled soffit on East side (lx = +0.22..+0.78, ly = 2.75..0.55)
  const dx = 0.56;
  const dy = 2.2;
  const slopeLen = Math.hypot(dx, dy);
  const slopeAng = Math.atan2(dx, dy);
  const slopePanel = new THREE.Group();
  slopePanel.position.set(0.5, 1.65, 0);
  slopePanel.rotation.z = slopeAng;
  addBox(slopePanel, 0.05, slopeLen, 1.02, 0, 0, 0, whiteTrim, true);
  for (let pz = -0.44; pz <= 0.44; pz += 0.11) {
    addBox(slopePanel, 0.008, slopeLen - 0.04, 0.008, -0.026, 0, pz, grooveMat, false);
  }
  g.add(slopePanel);

  // Dark-wood coat rack with 3 brass hooks mounted horizontally on sloped wall at ly = 1.45
  const rackX = 0.52;
  addBox(g, 0.036, 0.08, 0.58, rackX, 1.45, 0.02, woodRack, true);
  [-0.18, 0.02, 0.22].forEach(hz => {
    addBox(g, 0.035, 0.038, 0.018, rackX - 0.026, 1.44, hz, brass, false);
  });

  // Compact black waste bin tucked under the sloped wall
  addBox(g, 0.25, 0.44, 0.25, 0.62, 0.22, 0.16, darkMetal, true);

  // 2. Dark ceiling perimeter trim along North, West, South edges
  addBox(g, 1.56, 0.035, 0.028, -0.05, 2.72, -0.47, darkMetal, false);
  addBox(g, 0.028, 0.035, 0.96, -0.78, 2.72, 0, darkMetal, false);
  addBox(g, 1.56, 0.035, 0.028, -0.05, 2.72, 0.47, darkMetal, false);

  // 3. NW corner frosted-glass globe sconce light
  addBox(g, 0.06, 0.08, 0.08, -0.76, 2.46, -0.4, whiteTrim, false);
  const globe = new THREE.Mesh(
    new THREE.SphereGeometry(0.075, 14, 10),
    getMaterial('frosted_glass')
  );
  globe.position.set(-0.69, 2.46, -0.4);
  g.add(globe);

  // 4. White surface-mounted outlet/switch on West wall (North of 3.01 door) + North wall switch
  addBox(g, 0.032, 0.11, 0.075, -0.76, 1.15, -0.44, whiteTrim, false);
  addBox(g, 0.018, 1.12, 0.024, -0.77, 0.56, -0.44, whiteTrim, false);
  addBox(g, 0.07, 0.07, 0.022, -0.6, 1.08, -0.46, whiteTrim, false);

  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

/**
 * 1c 3.01 verk.r. stairwell (Photo 1):
 * Slatted wood top landing, matching weathered-wood stairs descending East -> West
 * with an enclosed 90-degree left turn South (+Z) at the bottom, world-tiled Dutch brown
 * brick exterior & North wall, dual-sided honey-wood plank South interior wall,
 * vertical metal flue pipe, dual handrails, and ceiling globe light.
 * Origin at 3.01 center at 1F elevation (x = 1.00, y = 2.90, z = 8.15 in 1c local).
 */
export function buildVerk301Stairwell(parent, x, y, z) {
  const g = new THREE.Group();
  const slatKey = 'weathered_wood_decking';
  const brickKey = 'dutch_brown_brick';
  const honeyKey = 'honey_wood_plank_ceiling';
  const darkMetal = getMaterial('dark_metal');
  const zinc = getMaterial('zinc_metal');
  const railMat = getMaterial('dark_wood_laminate');

  // 1. Wooden slatted top landing right inside 3.01 doorway (lx = +0.50..+0.80)
  addBox(g, 0.32, 0.04, 0.92, 0.64, -0.04, 0, darkMetal, false);
  for (let sz = -0.42; sz <= 0.42; sz += 0.084) {
    addWorldBox(g, 0.32, 0.025, 0.072, 0.64, -0.012, sz, slatKey, 0.8, true);
  }

  // 1b. 8 straight stair treads descending East -> West (lx = +0.44 down to -0.26, ly = 0 down to -1.66)
  const straightSteps = 8;
  const rise = 0.207;
  for (let i = 0; i < straightSteps; i++) {
    const sx = 0.44 - i * 0.1;
    const topY = -i * rise;
    addWorldBox(g, 0.14, rise, 0.92, sx, topY - rise / 2, 0, slatKey, 0.8, true);
  }

  // 1c. Quarter-turn corner landing & winder (lx = -0.81..-0.10, lz = -0.46..+0.46, ly = -1.66..-2.08)
  addWorldBox(g, 0.66, 0.21, 0.46, -0.48, -1.765, -0.23, slatKey, 0.8, true);
  addWorldBox(g, 0.74, 0.21, 0.46, -0.44, -1.975, 0.23, slatKey, 0.8, true);

  // 1d. 4 left-turn steps descending South (+Z) inside enclosed lower bay (ly = -2.08 down to -2.90)
  for (let j = 0; j < 4; j++) {
    const stepH = 0.205;
    const topY = -2.08 - j * stepH;
    const tz = 0.56 + j * 0.2;
    addWorldBox(g, 0.75, stepH, 0.21, -0.435, topY - stepH / 2, tz, slatKey, 0.8, true);
  }

  // 2. Lower 0F stairwell enclosure walls (ly = -2.90..0.00), flush with 1F walls & zero corner overlap
  // West street wall (x = 0.09 -> lx = -0.91, w = 0.17, inset 1.5cm inside 135_w_0f_west_301 to prevent z-fighting)
  // Split at lz = +0.63 (world z = -3.22): full 2.90m under 3.01, capped at 2.76m (ly = -0.14) under 1b Bar Lounge floor slab
  addWorldBox(g, 0.17, 2.9, 1.27, -0.91, -1.45, -0.005, brickKey, 1.0, true);
  addWorldBox(g, 0.17, 2.76, 0.72, -0.91, -1.52, 0.99, brickKey, 1.0, true);
  // North wall (z = 7.60 -> lz = -0.55, d = 0.18, lx = -0.81..+0.91): Dutch brown brick inside & out
  addWorldBox(g, 1.72, 2.9, 0.18, 0.05, -1.45, -0.55, brickKey, 1.0, true);
  // East wall under 3.02 landing (x = 1.85 -> lx = +0.85, w = 0.12, lz = -0.46..+0.55)
  addWorldBox(g, 0.12, 2.9, 1.01, 0.85, -1.45, 0.045, brickKey, 1.0, true);

  // South wall of straight stairwell (z = 8.70 -> lz = +0.55, d = 0.16):
  // Dual-sided: outer Dutch brown brick (+Z), inner honey-wood planks (-Z)
  // East full-height section (outer lx = +0.02..+0.91, inner lx = +0.02..+0.79)
  addWorldBox(g, 0.89, 2.9, 0.08, 0.465, -1.45, 0.59, brickKey, 1.0, true);
  addWorldBox(g, 0.77, 2.9, 0.08, 0.405, -1.45, 0.51, honeyKey, 1.0, true);
  // Header over left-turn passage (lx = -0.81..+0.02, ly = -0.75..0.00)
  addWorldBox(g, 0.83, 0.75, 0.08, -0.395, -0.375, 0.59, brickKey, 1.0, true);
  addWorldBox(g, 0.83, 0.75, 0.08, -0.395, -0.375, 0.51, honeyKey, 1.0, true);

  // Left-turn bay East wall (lx = +0.02, lz = +0.63..+1.35): outer brick, inner honey wood
  // Capped at ly = -0.14 (world y = 2.76) cleanly beneath 1b Bar Lounge's 0.14m floor slab (y = 2.76..2.90)
  addWorldBox(g, 0.08, 2.76, 0.72, 0.06, -1.52, 0.99, brickKey, 1.0, true);
  addWorldBox(g, 0.08, 2.76, 0.72, -0.02, -1.52, 0.99, honeyKey, 1.0, true);
  // Left-turn bay top soffit cap under 1b Bar Lounge (lx = -0.81..+0.10, ly = -0.22..-0.14, cleanly under turf floor slab)
  addWorldBox(g, 0.91, 0.08, 0.72, -0.355, -0.18, 0.99, brickKey, 1.0, false);

  // 0F floor slab inside straight stairwell & left-turn bay
  addBox(g, 1.82, 0.06, 1.1, -0.03, -2.93, 0, getMaterial('entry_mat_tile'), false);
  addBox(g, 0.96, 0.06, 0.8, -0.43, -2.93, 0.95, getMaterial('entry_mat_tile'), false);

  // 3. Vertical metal flue/drain pipe in NW corner
  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 5.6, 14), zinc);
  pipe.position.set(-0.74, -0.1, -0.41);
  pipe.castShadow = true;
  pipe.receiveShadow = true;
  g.add(pipe);

  // 4. Sloped dark-wood handrails along North and South walls of straight flight
  const rDx = 0.82;
  const rDy = 1.66;
  const rLen = Math.hypot(rDx, rDy);
  const rAng = Math.atan2(rDy, rDx);
  [-0.42, 0.42].forEach(rz => {
    const rail = new THREE.Group();
    rail.position.set(0.09, 0.04, rz);
    rail.rotation.z = rAng;
    addBox(rail, rLen, 0.038, 0.042, 0, 0, 0, railMat, true);
    g.add(rail);
  });

  // 5. Round white globe ceiling light in 3.01
  const globe = new THREE.Mesh(new THREE.SphereGeometry(0.09, 14, 10), getMaterial('led_warm'));
  globe.position.set(-0.35, 2.63, 0);
  g.add(globe);

  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

/**
 * 1c 1F 3.03 living room West-wall permanent architectural details (NO movable furniture):
 * - Dark espresso wooden curtain pelmet box (koof) above the NW double window
 * - Subtle white vertical beadboard paneling around the SW tall frosted glass door
 * - Twin white vertical central-heating pipes rising into Beam 5 between the window & door
 * Anchor: (x = 0.19 interior West face, y = 2.90 floor, z = 4.90 midpoint of West wall).
 */
export function buildLiving1cWallDetails(parent, x, y, z) {
  const g = new THREE.Group();
  const darkWood = getMaterial('dark_espresso_wood');
  const trim = getMaterial('white_trim');

  // 1. Dark espresso wooden curtain pelmet box (koof) above NW double window (z = 2.29..4.525 -> lz = -2.61..-0.375)
  const pelmetLen = 2.235;
  const pelmetCz = -1.4925;
  addBox(g, 0.024, 0.21, pelmetLen, 0.17, 2.545, pelmetCz, darkWood, true);
  addBox(g, 0.18, 0.022, pelmetLen, 0.09, 2.64, pelmetCz, darkWood, false);
  addBox(g, 0.18, 0.21, 0.024, 0.09, 2.545, -0.387, darkWood, true);

  // 2. White vertical beadboard cladding on SW West wall section (z = 5.30..7.51 -> lz = +0.40..+2.61)
  // Cleanly frames left, right, and header of tall glass door (lz = +0.71..+1.65, y = 0.06..2.40)
  const beadKey = 'white_vertical_beadboard';
  addWorldBox(g, 0.008, 2.64, 0.28, 0.004, 1.32, 0.54, beadKey, 0.85, false);
  addWorldBox(g, 0.008, 2.64, 0.93, 0.004, 1.32, 2.145, beadKey, 0.85, false);
  addWorldBox(g, 0.008, 0.21, 1.0, 0.004, 2.54, 1.18, beadKey, 0.85, false);

  // 3. Twin white vertical central-heating pipes between tall door & double window (z = 5.26 -> lz = +0.36)
  [0.335, 0.388].forEach((pz, idx) => {
    const mainPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 2.52, 10), trim);
    mainPipe.position.set(0.026, 1.26, pz);
    mainPipe.receiveShadow = true;
    g.add(mainPipe);
    // Subtle top offset bend entering Beam 5
    const topJog = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.075, 10), trim);
    topJog.rotation.x = Math.PI / 2;
    topJog.position.set(0.026, 2.52, pz + (idx === 0 ? 0.025 : 0.032));
    topJog.receiveShadow = true;
    const upperPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.16, 10), trim);
    upperPipe.position.set(0.026, 2.59, pz + (idx === 0 ? 0.055 : 0.062));
    upperPipe.receiveShadow = true;
    g.add(topJog, upperPipe);
  });
  [0.62, 1.45, 2.24].forEach(cy => {
    addBox(g, 0.03, 0.018, 0.095, 0.018, cy, 0.362, trim, false);
  });

  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

/**
 * 1c 1F 3.03 living room ceiling-layer details (hidden cleanly when Ceilings toggle is OFF):
 * - Dark espresso perimeter ceiling cornice strips along West, North, and South walls
 * - Flush round antique-brass rimmed glass dome ceiling light centered between Beams 4 & 5
 * Anchor: (x = 0.19, y = 2.90 + 2.75 ceiling, z = 4.90).
 */
export function buildLiving1cCeilingDetails(parent, x, y, z) {
  const g = new THREE.Group();
  const darkWood = getMaterial('dark_espresso_wood');
  const brass = getMaterial('antique_brass');
  const lampGlass = getMaterial('led_warm');

  // 1. Dark espresso perimeter ceiling cornice trim flush against wall-ceiling junctions (zero overlap with interior beams)
  addBox(g, 0.055, 0.092, 5.1, 0.028, -0.046, 0, darkWood, false);       // West wall
  addBox(g, 3.68, 0.1, 0.07, 1.84, -0.05, -2.575, darkWood, false);      // North wall (Photo 2 top)
  addBox(g, 3.06, 0.1, 0.07, 1.53, -0.05, 2.575, darkWood, false);       // South wall

  // 2. Flush round antique-brass rimmed glass dome ceiling light (between Beams 4 & 5, Photo 1 top-center)
  const lampX = 1.45;
  const lampZ = -0.01;
  const baseRing = new THREE.Mesh(new THREE.CylinderGeometry(0.185, 0.175, 0.024, 24), brass);
  baseRing.position.set(lampX, -0.012, lampZ);
  const rimTorus = new THREE.Mesh(new THREE.TorusGeometry(0.168, 0.014, 10, 28), brass);
  rimTorus.rotation.x = Math.PI / 2;
  rimTorus.position.set(lampX, -0.026, lampZ);
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(0.155, 22, 12, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5),
    lampGlass
  );
  dome.scale.set(1, 0.48, 1);
  dome.position.set(lampX, -0.018, lampZ);
  g.add(baseRing, rimTorus, dome);

  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

/**
 * 1c 2F 3.06 built-in architectural details (NO movable furniture), calibrated from Photos 1, 3, 4, 5, 6 & 7:
 * - Built-in West sliding-door wardrobe (z = 5.08..6.48) with sloped eaves roof back, aluminum tracks,
 *   cream wood-grain sliding door with dark-blue vertical edges (South half) & open clothes-rail closet (North half)
 * - NW alcove sloped West roof lining (x = 0.20 at floor -> 0.92 at ceiling, z = 2.29..5.08) + outlets
 * - Pale-grey structural timber header beam, vertical corner post, sloped rafter & 45° diagonal knee-brace
 * - Two small black wall-mounted reading spotlights inside NW alcove
 * - South wall curtain pelmet boxes & dark navy gathered curtains flanking both South windows (S1 & S2),
 *   horizontal white panel radiator under Window S1, vertical wall trim strips, light switches & outlets
 * - East wall (3.06) center vertical trim strip, baseboard & double wall switch/socket
 * Anchor: (x = 3.10, y = 5.85 floor, z = 4.90) in 1c local coordinates.
 */
export function buildLoft1c306Architecture(parent, x, y, z) {
  const g = new THREE.Group();
  const ox = 3.1;
  const oz = 4.9;
  const lx = wx => wx - ox;
  const lz = wz => wz - oz;

  const creamPanel = getMaterial('cream_wood_grain_panel');
  const greyBeam = getMaterial('pale_grey_beam');
  const whiteTrim = getMaterial('white_trim');
  const plaster = getMaterial('white_plaster');
  const navyTrim = getMaterial('navy_accent_wall');
  const navyCurtain = getMaterial('navy_curtain_fabric');
  const chrome = getMaterial('chrome');
  const darkMetal = getMaterial('dark_metal');
  const ceilH = 1.72;

  // --- 1. Sloped West roof lining spanning NW alcove & behind built-in wardrobe (z = 2.29..6.48) ---
  // Slopes inward from x = 0.20 at y = 0 to x = 0.92 at y = 1.72
  const slopeRun = 0.72;
  const slopeLen = Math.hypot(slopeRun, ceilH);
  const slopeTiltZ = -Math.atan2(slopeRun, ceilH); // tilts top toward +X (East)
  const slopeMidX = (0.2 + 0.92) / 2;
  const slopeMidY = ceilH / 2;

  // NW alcove visible sloped wall (z = 2.29..5.08)
  const alcD = 5.08 - 2.29;
  const alcSlope = addBox(g, 0.04, slopeLen + 0.02, alcD, lx(slopeMidX), slopeMidY, lz((2.29 + 5.08) / 2), creamPanel, true);
  alcSlope.rotation.z = slopeTiltZ;
  // White baseboard + two surface-mounted power outlets along bottom of NW sloped wall (Photo 5)
  addBox(g, 0.025, 0.075, alcD, lx(0.225), 0.038, lz((2.29 + 5.08) / 2), whiteTrim, false);
  [2.68, 4.58].forEach(wz => {
    addBox(g, 0.032, 0.068, 0.068, lx(0.275), 0.14, lz(wz), whiteTrim, false);
  });

  // Wardrobe interior sloped back roof wall running continuously along the entire Kast (z = 5.08..7.51)
  const fullKastD = 7.51 - 5.08;
  const wardD = 6.48 - 5.08;
  const wardSlope = addBox(
    g,
    0.04,
    slopeLen + 0.02,
    fullKastD,
    lx(slopeMidX),
    slopeMidY,
    lz((5.08 + 7.51) / 2),
    plaster,
    false
  );
  wardSlope.rotation.z = slopeTiltZ;

  // --- 2. Built-in continuous Kast (x = 0.18..0.92, z = 5.08..7.51) with sliding doors on North opening (z = 5.08..6.48) ---
  // North interior cheek wall separating Kast from NW alcove (no divider wall at z = 6.48 — entire SW space is one Kast)
  addBox(g, 0.76, ceilH, 0.045, lx(0.55), ceilH / 2, lz(5.08), plaster, true);
  // Top timber track valance & bottom aluminum dual sliding track along x = 0.92 (z = 5.08..6.48)
  addBox(g, 0.075, 0.068, wardD + 0.04, lx(0.92), ceilH - 0.034, lz(5.78), creamPanel, true);
  addBox(g, 0.055, 0.014, wardD + 0.02, lx(0.92), 0.007, lz(5.78), chrome, false);
  // South/left sliding door leaf (z = 5.79..6.47) in cream wood-grain with dark-blue vertical edge trim (Photo 3 & 6)
  const doorW = 0.68;
  const doorH = ceilH - 0.068;
  addBox(g, 0.028, doorH, doorW, lx(0.925), 0.014 + doorH / 2, lz(6.13), creamPanel, true);
  addBox(g, 0.034, doorH, 0.022, lx(0.925), 0.014 + doorH / 2, lz(5.79), navyTrim, false);
  addBox(g, 0.034, doorH, 0.022, lx(0.925), 0.014 + doorH / 2, lz(6.47), navyTrim, false);
  addBox(g, 0.034, 0.018, doorW, lx(0.925), 0.018, lz(6.13), navyTrim, false);
  // Open Kast interior: chrome clothes rail running the full continuous Kast length & lower electrical box
  const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, fullKastD - 0.08, 12), chrome);
  rail.rotation.x = Math.PI / 2;
  rail.position.set(lx(0.68), 1.44, lz((5.08 + 7.51) / 2));
  rail.receiveShadow = true;
  g.add(rail);
  addBox(g, 0.055, 0.085, 0.065, lx(0.84), 0.22, lz(5.14), whiteTrim, false);

  // --- 3. NW Alcove Structural Pale-Grey Timber Truss & Header Beam (z = 5.08, Photos 4, 5 & 6) ---
  // Horizontal overhead header beam spanning x = 0.90..2.55 (y = 1.48..1.72)
  addBox(g, 1.68, 0.24, 0.14, lx(1.73), 1.6, lz(5.08), greyBeam, true);
  // Vertical square structural corner post at SW corner of 3.07 (x = 2.55, z = 5.08)
  addBox(g, 0.13, ceilH, 0.15, lx(2.55), ceilH / 2, lz(5.08), greyBeam, true);
  // Vertical slim stile on wardrobe corner (x = 0.92, z = 5.08)
  addBox(g, 0.075, ceilH, 0.09, lx(0.92), ceilH / 2, lz(5.08), greyBeam, true);
  // Sloped principal roof rafter (spantbeen) running down the West slope at z = 5.08
  const rafter = addBox(g, 0.1, slopeLen - 0.02, 0.1, lx(slopeMidX + 0.03), slopeMidY, lz(5.08), greyBeam, true);
  rafter.rotation.z = slopeTiltZ;
  // Thick 45° diagonal knee-brace strut mortised cleanly from sloped rafter into header beam (z = 5.08)
  const bx1 = 0.54;
  const by1 = 0.82;
  const bx2 = 1.36;
  const by2 = 1.56;
  const braceLen = Math.hypot(bx2 - bx1, by2 - by1);
  const brace = addBox(g, braceLen, 0.13, 0.1, lx((bx1 + bx2) / 2), (by1 + by2) / 2, lz(5.08), greyBeam, true);
  brace.rotation.z = Math.atan2(by2 - by1, bx2 - bx1);

  // Two small black wall-mounted reading spotlights inside NW alcove (Photo 5)
  [
    [0.54, 0.76, 4.94, 0.35],
    [0.54, 0.76, 2.34, -0.35]
  ].forEach(([sx, sy, sz, rotY]) => {
    const sg = new THREE.Group();
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.038, 0.022, 14), darkMetal);
    base.rotation.x = Math.PI / 2;
    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.034, 0.075, 14), darkMetal);
    head.rotation.z = -0.45;
    head.position.set(0.035, -0.01, sz > 3.5 ? -0.042 : 0.042);
    sg.add(base, head);
    sg.position.set(lx(sx), sy, lz(sz));
    sg.rotation.y = rotY;
    g.add(sg);
  });

  // --- 4. South Wall Curtains, Pelmets, Radiator & Trim Details (z = 7.51, Photos 1, 3 & 6) ---
  const addWindowCurtainSet = (xStart, xEnd, bottomY) => {
    const pelW = xEnd - xStart;
    const pelCx = (xStart + xEnd) / 2;
    // Crisp white pelmet fascia box under ceiling (y = 1.56..1.72)
    addBox(g, pelW, 0.145, 0.022, lx(pelCx), 1.645, lz(7.37), whiteTrim, false);
    addBox(g, pelW, 0.02, 0.15, lx(pelCx), 1.71, lz(7.44), whiteTrim, false);
    // Gathered dark navy curtains flanking left & right sides (3 pleated vertical folds each side)
    const curtH = 1.59 - bottomY;
    const curtCy = bottomY + curtH / 2;
    [xStart + 0.14, xEnd - 0.14].forEach(cx => {
      [-0.085, 0, 0.085].forEach((dx, idx) => {
        const fold = new THREE.Mesh(
          new THREE.CylinderGeometry(0.044, 0.048, curtH, 10),
          navyCurtain
        );
        fold.scale.set(1.0, 1.0, 0.72);
        fold.position.set(lx(cx + dx), curtCy, lz(7.42 + (idx % 2 === 0 ? -0.012 : 0.01)));
        fold.castShadow = true;
        g.add(fold);
      });
    });
  };
  // Window S1 (x = 1.34..2.42) & Window S2 (x = 4.57..5.75)
  addWindowCurtainSet(1.0, 2.74, 0.58);
  addWindowCurtainSet(4.28, 6.0, 0.44);

  // Horizontal white ribbed panel radiator under Window S1 (x = 1.30..2.46, y = 0.12..0.60, Photo 6)
  const radW = 1.16;
  const radH = 0.48;
  const radX = 1.88;
  const radGroove = getMaterial('zinc_metal');
  addBox(g, radW, radH, 0.068, lx(radX), 0.12 + radH / 2, lz(7.44), whiteTrim, true);
  addBox(g, radW + 0.01, 0.024, 0.074, lx(radX), 0.12 + radH, lz(7.44), radGroove, false);
  // Crisp vertical rib shadow flutes across radiator face
  const finMatrices = [];
  for (let rx = radX - radW / 2 + 0.05; rx <= radX + radW / 2 - 0.04; rx += 0.055) {
    finMatrices.push(new THREE.Matrix4().makeTranslation(lx(rx), 0.12 + radH / 2, lz(7.44)));
  }
  if (finMatrices.length > 0) {
    g.add(
      createInstancedGroup(
        new THREE.BoxGeometry(0.008, radH - 0.04, 0.072),
        radGroove,
        finMatrices,
        { castShadow: false, receiveShadow: true, name: 'radiator_fins_306' }
      )
    );
  }
  // Small white heat-cost allocator meter on left/East front of radiator (Photo 6)
  addBox(g, 0.075, 0.15, 0.024, lx(2.12), 0.36, lz(7.395), plaster, false);

  // Vertical white wall joiner strip at x = 3.25 + switches/outlets on South wall (Photo 6)
  addBox(g, 0.026, ceilH, 0.014, lx(3.25), ceilH / 2, lz(7.502), whiteTrim, false);
  addBox(g, 0.068, 0.068, 0.02, lx(3.12), 0.94, lz(7.5), whiteTrim, false);
  addBox(g, 0.065, 0.065, 0.022, lx(2.96), 0.24, lz(7.5), whiteTrim, false);

  // --- 5. East Wall (3.06) Vertical Center Strip, Baseboard & Double Switch/Socket (Photo 1) ---
  addBox(g, 0.014, ceilH, 0.024, lx(6.012), ceilH / 2, lz(6.32), whiteTrim, false);
  addBox(g, 0.018, 0.072, 2.31, lx(6.01), 0.036, lz(6.355), whiteTrim, false);
  addBox(g, 0.022, 0.075, 0.14, lx(6.008), 0.84, lz(6.74), whiteTrim, false);

  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

/**
 * 1c 2F 3.06 ceiling-layer assemblies (hidden cleanly when Ceilings toggle is OFF):
 * - Main South zone white beveled slatted ceiling (slats running West->East, Photos 1 & 3)
 * - NW alcove smooth flat off-white ceiling tiles (Photos 4 & 5)
 * - Thin white PVC ceiling conduit running North-South across main ceiling (Photos 1 & 3)
 * - Flush bronze-rimmed frosted glass dome ceiling lamp (Photo 3), smoke-detector base (Photo 1),
 *   and NW alcove semi-flush frosted glass dome light (Photo 4)
 * Anchor: (x = 3.10, y = 5.85 + 1.72 ceiling, z = 4.90) in 1c local coordinates.
 */
export function buildLoft1c306CeilingDetails(parent, x, y, z) {
  const g = new THREE.Group();
  const ox = 3.1;
  const oz = 4.9;
  const lx = wx => wx - ox;
  const lz = wz => wz - oz;

  const slats = getMaterial('white_beveled_ceiling_slats');
  const alcoveTiles = getMaterial('alcove_ceiling_tiles');
  const whiteTrim = getMaterial('white_trim');
  const darkMetal = getMaterial('dark_metal');
  const lampGlow = getMaterial('led_warm');

  // 1. Main South zone slatted ceiling slab (x = 0.90..6.02, z = 5.08..7.52)
  addBox(g, 5.12, 0.08, 2.44, lx(3.46), 0.04, lz(6.3), slats, false);

  // 2. NW alcove flat tiled ceiling slab (x = 0.88..2.56, z = 2.24..5.08)
  addBox(g, 1.68, 0.08, 2.84, lx(1.72), 0.04, lz(3.66), alcoveTiles, false);

  // 3. Slim white PVC ceiling cable conduit running North-South across 3.06 main ceiling (Photos 1 & 3)
  addBox(g, 0.032, 0.022, 2.38, lx(3.88), -0.011, lz(6.3), whiteTrim, false);

  // 4. Main 3.06 flush-mount ceiling dome light with dark bronze/charcoal bezel (Photo 3 top-center)
  const mainRim = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.165, 0.028, 24), darkMetal);
  mainRim.position.set(lx(3.42), -0.014, lz(6.05));
  const mainDome = new THREE.Mesh(
    new THREE.SphereGeometry(0.148, 22, 12, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5),
    lampGlow
  );
  mainDome.scale.set(1, 0.52, 1);
  mainDome.position.set(lx(3.42), -0.02, lz(6.05));
  g.add(mainRim, mainDome);

  // 5. White round smoke-detector mounting base near East end of 3.06 ceiling (Photo 1 top-center)
  const smBase = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.016, 16), whiteTrim);
  smBase.position.set(lx(5.42), -0.008, lz(6.32));
  g.add(smBase);

  // 6. NW alcove semi-flush frosted glass dome ceiling light (Photo 4 top-center)
  const alcDome = new THREE.Mesh(
    new THREE.SphereGeometry(0.115, 18, 10, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5),
    lampGlow
  );
  alcDome.scale.set(1, 0.55, 1);
  alcDome.position.set(lx(1.7), -0.01, lz(2.86));
  g.add(alcDome);

  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

/**
 * 1c 2F 3.07 North-East room built-in details (NO movable furniture), calibrated from Photo 2 & Photo 4:
 * - East wall white plastic H-joiner trim strips framing the cream wood-grain panels around the window
 * - Vertical white ribbed panel radiator under South half of East window + twin vertical heating pipes
 * - White upper SE corner ceiling bulkhead box
 * - Built-in folding aluminum loft-hatch ladder (vlizotrap) descending from SE ceiling loft hatch
 * Anchor: (x = 4.28, y = 5.85 floor, z = 3.70) in 1c local coordinates.
 */
export function buildLoft1c307Details(parent, x, y, z) {
  const g = new THREE.Group();
  const ox = 4.28;
  const oz = 3.7;
  const lx = wx => wx - ox;
  const lz = wz => wz - oz;

  const whiteTrim = getMaterial('white_trim');
  const chrome = getMaterial('chrome');
  const zinc = getMaterial('zinc_metal');
  const redTab = getCachedStandardMaterial(0xb92b27, { roughness: 0.45 });
  const ceilH = 1.72;

  // 1. East wall vertical & horizontal white plastic panel joiner strips (x = 6.01, Photo 2)
  [2.56, 3.06, 3.72, 4.38, 4.82].forEach(wz => {
    const isWindowZone = wz > 3.1 && wz < 4.35;
    if (isWindowZone) {
      addBox(g, 0.012, 0.85, 0.018, lx(6.012), 0.425, lz(wz), whiteTrim, false);
      addBox(g, 0.012, 0.21, 0.018, lx(6.012), 1.615, lz(wz), whiteTrim, false);
    } else {
      addBox(g, 0.012, ceilH, 0.018, lx(6.012), ceilH / 2, lz(wz), whiteTrim, false);
    }
  });
  // Horizontal mid-wall joiner strip aligned with window sill (y = 0.86)
  addBox(g, 0.012, 0.018, 0.5, lx(6.012), 0.86, lz(2.81), whiteTrim, false);
  addBox(g, 0.012, 0.018, 0.48, lx(6.012), 0.86, lz(4.62), whiteTrim, false);

  // 2. Vertical white ribbed panel radiator under South/right half of East window (Photo 2)
  const radW = 0.56;
  const radH = 0.78;
  const radZ = 4.22;
  addBox(g, 0.072, radH, radW, lx(5.96), 0.05 + radH / 2, lz(radZ), whiteTrim, true);
  addBox(g, 0.078, 0.022, radW + 0.01, lx(5.96), 0.05 + radH, lz(radZ), zinc, false);
  const finMatrices = [];
  for (let rz = radZ - radW / 2 + 0.04; rz <= radZ + radW / 2 - 0.03; rz += 0.048) {
    finMatrices.push(new THREE.Matrix4().makeTranslation(lx(5.96), 0.05 + radH / 2, lz(rz)));
  }
  if (finMatrices.length > 0) {
    g.add(
      createInstancedGroup(
        new THREE.BoxGeometry(0.076, radH - 0.04, 0.008),
        zinc,
        finMatrices,
        { castShadow: false, receiveShadow: true, name: 'radiator_fins_307' }
      )
    );
  }
  // Twin vertical central-heating pipes & valve running up South side of radiator (z = 4.58, Photo 2)
  const pPipe1 = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.74, 10), whiteTrim);
  pPipe1.position.set(lx(5.965), 0.37, lz(4.58));
  pPipe1.receiveShadow = true;
  const pPipe2 = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.84, 10), chrome);
  pPipe2.position.set(lx(5.965), 0.42, lz(4.54));
  pPipe2.receiveShadow = true;
  const valve = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.055, 10), whiteTrim);
  valve.rotation.x = Math.PI / 2;
  valve.position.set(lx(5.95), 0.82, lz(4.52));
  valve.receiveShadow = true;
  g.add(pPipe1, pPipe2, valve);

  // 3. White upper-SE corner ceiling bulkhead box (Photo 2 top-right)
  addBox(g, 0.46, 0.24, 0.32, lx(5.79), ceilH - 0.12, lz(4.98), whiteTrim, false);

  // 4. Built-in folding aluminum loft-hatch ladder (vlizotrap) descending from SE ceiling loft hatch (Photo 2 & Photo 4)
  const ladder = new THREE.Group();
  const lLen = 1.92;
  const lW = 0.38;
  // Two aluminum box-section side stiles
  addBox(ladder, 0.028, lLen, 0.068, -lW / 2, 0, 0, zinc, true);
  addBox(ladder, 0.028, lLen, 0.068, lW / 2, 0, 0, zinc, true);
  // 7 ribbed aluminum rungs clearly facing West-North-West toward 3.07 room & Photo 2 camera
  for (let i = 0; i < 7; i++) {
    const ry = -lLen / 2 + 0.18 + i * 0.26;
    addBox(ladder, lW - 0.02, 0.032, 0.038, 0, ry, 0, chrome, true);
  }
  // Signature red plastic folding-hinge clips along mid-stiles (Photo 2 right!)
  [-lW / 2, lW / 2].forEach(rx => {
    addBox(ladder, 0.036, 0.11, 0.082, rx, -0.22, 0.006, redTab, false);
    addBox(ladder, 0.036, 0.045, 0.082, rx, 0.34, 0.006, redTab, false);
  });
  // Angled cleanly down-West-South from loft hatch (5.15, 1.72, 4.35) with rungs visible from West (Photo 2)
  ladder.position.set(lx(5.05), 0.85, lz(4.62));
  ladder.rotation.order = 'YXZ';
  ladder.rotation.y = -1.18;
  ladder.rotation.x = 0.38;
  g.add(ladder);

  g.position.set(x, y, z);
  parent.add(g);
  return g;
}
