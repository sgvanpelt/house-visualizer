import * as THREE from 'three';
import { getCachedStandardMaterial, getMaterial } from '../../materials/proceduralMaterials.js';
import { createInstancedGroup } from '../geometryBatcher.js';
import {
  addBox,
  addContactShadow,
  hasFiniteRange,
  makeRotatedCollisionBox,
  renderSimplePlanRect,
  resolveCtx,
  resolveSvgHelpers,
  validateBaseFixture
} from './_shared.js';

export const kind = 'outdoor_feature';

const ALLOWED_VARIANTS = new Set([
  'potted_plant',
  'olive_tree',
  'terrace_olive_tree',
  'street_tree',
  'trellis_wall',
  'terrace_trellis_wall',
  'fence',
  'terrace_fence_details',
  'sunroom_frame',
  'pergola_roof',
  'sunroom_pergola_roof',
  'planter_bed',
  'terrace_bar_exterior',
  'deck_strip'
]);

export const schema = {
  kind,
  variants: [...ALLOWED_VARIANTS]
};

export function validate(fx) {
  const errors = validateBaseFixture(fx, { allowedVariants: ALLOWED_VARIANTS });
  const p = fx?.params || {};
  if (p.scale !== undefined && !hasFiniteRange(p.scale, 0.1, 10.0)) {
    errors.push('Invalid outdoor_feature scale');
  }
  return { errors };
}

function buildPottedPlantGroup(g, scale = 1.0, potMat = 'ceramic_white') {
  const potProfile = [
    new THREE.Vector2(0.01, 0),
    new THREE.Vector2(0.1 * scale, 0),
    new THREE.Vector2(0.135 * scale, 0.22 * scale),
    new THREE.Vector2(0.145 * scale, 0.24 * scale),
    new THREE.Vector2(0.125 * scale, 0.24 * scale)
  ];
  const pot = new THREE.Mesh(new THREE.LatheGeometry(potProfile, 16), getMaterial(potMat));
  pot.castShadow = true;
  pot.receiveShadow = true;
  g.add(pot);

  const soil = new THREE.Mesh(
    new THREE.CylinderGeometry(0.122 * scale, 0.12 * scale, 0.02 * scale, 14),
    getMaterial('dark_timber_plank')
  );
  soil.position.y = 0.215 * scale;
  g.add(soil);

  const leafMat = getCachedStandardMaterial(0x356b38, { roughness: 0.68, side: THREE.DoubleSide });
  const leafDarkMat = getCachedStandardMaterial(0x265229, { roughness: 0.72, side: THREE.DoubleSide });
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
}

function buildTerraceOliveTreeGroup(g) {
  const potMat = getMaterial('dark_grey_resin');
  const barkMat = getCachedStandardMaterial(0x615644, { roughness: 0.95 });
  const soilMat = getCachedStandardMaterial(0x3a2e23, { roughness: 0.98 });
  const oliveGreens = [0x607352, 0x4f6142];

  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.17, 0.38, 16), potMat);
  pot.position.y = 0.19;
  pot.castShadow = true;
  pot.receiveShadow = true;
  const soil = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.03, 14), soilMat);
  soil.position.y = 0.365;
  soil.receiveShadow = true;
  g.add(pot, soil);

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
}

function buildTerraceTrellisWallGroup(g) {
  const trellisWood = getMaterial('oak_wood');
  const resinMat = getMaterial('dark_grey_resin');
  const zinc = getMaterial('zinc_metal');
  const darkMetal = getMaterial('dark_metal');
  const warmLed = getMaterial('led_warm');
  const greyBox = getMaterial('hallway_vinyl_beige');
  const terraMat = getCachedStandardMaterial(0x9a4636, { roughness: 0.8 });
  const canMat = getCachedStandardMaterial(0x6ea88b, { roughness: 0.52 });
  const foliageMat = getCachedStandardMaterial(0x3f6b34, { roughness: 0.86, flatShading: true });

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

  const hp = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.06, 0.13, 10), terraMat);
  hp.position.set(-0.78, 2.02, -0.14);
  hp.rotation.x = -0.35;
  hp.receiveShadow = true;
  const solar = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), warmLed);
  solar.position.set(-0.78, 1.84, -0.12);
  g.add(hp, solar);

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

  addBox(g, 0.18, 0.11, 0.075, -1.68, 0.44, -0.05, greyBox, false);
  addBox(g, 0.024, 1.75, 0.024, -1.72, 1.32, -0.03, greyBox, false);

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

  const wcBody = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.11, 0.22, 12), canMat);
  wcBody.position.set(1.42, 0.11, -0.58);
  wcBody.receiveShadow = true;
  const wcSpout = addBox(g, 0.18, 0.026, 0.026, 1.29, 0.16, -0.58, canMat, false);
  wcSpout.rotation.z = -0.52;
  g.add(wcBody, wcSpout);
}

function buildTerraceFenceDetailsGroup(g) {
  const woodMat = getMaterial('weathered_fence_wood');
  const netMat = getMaterial('cat_netting');
  const resinMat = getMaterial('dark_grey_resin');
  const mirrorMat = getMaterial('chrome');
  const birdMat = getMaterial('oak_wood');
  const foliageMat = getCachedStandardMaterial(0x3f6b34, { roughness: 0.86, flatShading: true });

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

  const northNet = new THREE.Mesh(new THREE.PlaneGeometry(1.4, netH), netMat);
  northNet.position.set(-0.68, 1.9 + netH / 2, -fenceD / 2 + 0.02);
  northNet.receiveShadow = true;
  g.add(northNet);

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
  addBox(g, 0.24, 0.22, 1.12, -0.13, 0.11, 0.8, resinMat, true);
  [0.42, 0.78, 1.12].forEach(pz => {
    const lf = new THREE.Mesh(new THREE.DodecahedronGeometry(0.14, 0), foliageMat);
    lf.position.set(-0.14, 0.26, pz);
    lf.scale.set(0.85, 0.75, 1.15);
    lf.receiveShadow = true;
    g.add(lf);
  });

  addBox(g, 0.14, 0.22, 0.14, -0.09, 1.46, 0.08, birdMat, false);
  const bhRoof = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.09, 4), resinMat);
  bhRoof.position.set(-0.09, 1.6, 0.08);
  bhRoof.rotation.y = Math.PI / 4;
  bhRoof.castShadow = true;
  bhRoof.receiveShadow = true;
  g.add(bhRoof);

  addBox(g, 0.04, 0.42, 0.42, -0.03, 1.24, -0.42, resinMat, true);
  addBox(g, 0.048, 0.24, 0.24, -0.034, 1.24, -0.42, mirrorMat, false);
}

function buildTerraceBarExteriorGroup(g) {
  const fasciaMat = getMaterial('weathered_fence_wood');
  const aluMat = getMaterial('chrome');
  const warmLed = getMaterial('led_warm');
  const darkMetal = getMaterial('dark_metal');

  addBox(g, 0.08, 0.36, 3.34, 0.02, 2.54, 0, fasciaMat, true);
  addBox(g, 0.11, 0.045, 3.36, 0.04, 2.73, 0, aluMat, false);

  const scarfColors = [0x1d4ed8, 0xf8fafc, 0xfacc15, 0xdc2626];
  scarfColors.forEach((col, idx) => {
    const sm = getCachedStandardMaterial(col, { roughness: 0.9, side: THREE.DoubleSide });
    addBox(g, 0.012, 0.88, 0.11, -0.1, 1.54, -1.06 + idx * 0.14, sm, false);
  });
  addBox(g, 0.012, 0.44, 0.34, -0.1, 1.62, -0.26, getMaterial('stained_glass_bright'), false);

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

  addBox(g, 0.76, 0.02, 0.46, 0.68, 0.01, -1.38, getMaterial('entry_mat_tile'), false);
  addBox(g, 0.012, 0.012, 3.25, 0.08, 2.34, 0, darkMetal, false);
  for (let bz = -1.45; bz <= 1.45; bz += 0.48) {
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), warmLed);
    b.position.set(0.09, 2.31, bz);
    g.add(b);
  }
}

export function build3D(fx, ctx = {}) {
  const { unitElev, unitCeil, baseY, x, z, w, h, d, matKey, mats, p, variant, rotY } = resolveCtx(fx, ctx);
  const g = new THREE.Group();
  const v = variant || 'potted_plant';

  if (v === 'potted_plant') {
    buildPottedPlantGroup(g, p.scale ?? 1.0, matKey || 'ceramic_white');
  } else if (v === 'olive_tree' || v === 'terrace_olive_tree') {
    buildTerraceOliveTreeGroup(g);
  } else if (v === 'street_tree') {
    const scale = p.scale ?? 1.0;
    const barkMat = getCachedStandardMaterial(0x4e3c2e, { roughness: 0.94 });
    const greens = [0x3b5e36, 0x4a6f3f];
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11 * scale, 0.18 * scale, 2.6 * scale, 10),
      barkMat
    );
    trunk.position.y = 1.3 * scale;
    trunk.castShadow = true;
    g.add(trunk);
    [
      [0, 3.3, 0, 1.05],
      [0.72, 2.85, 0.36, 0.78],
      [-0.68, 2.9, -0.28, 0.82]
    ].forEach(([px, py, pz, r], idx) => {
      const puff = new THREE.Mesh(
        new THREE.DodecahedronGeometry(r * scale, 1),
        getCachedStandardMaterial(greens[idx % greens.length], { roughness: 0.86, flatShading: true })
      );
      puff.position.set(px * scale, py * scale, pz * scale);
      puff.scale.set(1.08, 0.86, 1.02);
      puff.castShadow = true;
      g.add(puff);
    });
  } else if (v === 'trellis_wall' || v === 'terrace_trellis_wall') {
    buildTerraceTrellisWallGroup(g);
  } else if (v === 'fence' || v === 'terrace_fence_details') {
    buildTerraceFenceDetailsGroup(g);
  } else if (v === 'terrace_bar_exterior') {
    buildTerraceBarExteriorGroup(g);
  } else if (v === 'sunroom_frame') {
    const gapH = Math.max(0.12, unitCeil - 1.78);
    const gapY = unitElev + 1.78 + gapH / 2;
    addBox(g, 0.07, gapH, 0.07, 6.08, gapY, 0.12, matKey, true);
    addBox(g, 0.07, gapH, 0.07, 5.16, gapY, 0.12, matKey, true);
    addBox(g, 0.07, gapH, 0.07, 6.08, gapY, 1.35, matKey, true);
    addBox(g, 1.9, 0.06, 0.08, 5.16, unitElev + unitCeil - 0.03, 0.12, matKey, true);
    addBox(g, 0.08, 0.06, 2.52, 6.08, unitElev + unitCeil - 0.03, 1.35, matKey, true);
    return { group: g };
  } else if (v === 'sunroom_pergola_roof' || v === 'pergola_roof') {
    const yTop = baseY;
    const rafterMatrices = [];
    for (let pz = 0.36; pz <= 4.18 + 1e-4; pz += 0.64) {
      rafterMatrices.push(new THREE.Matrix4().makeTranslation(5.14, yTop - 0.04, pz));
    }
    if (rafterMatrices.length > 0) {
      g.add(
        createInstancedGroup(
          new THREE.BoxGeometry(1.84, 0.08, 0.07),
          getMaterial('oak_wood'),
          rafterMatrices,
          { castShadow: false, receiveShadow: true, name: 'sunroom_pergola_rafters' }
        )
      );
    }
    const sunGlass = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.03, 4.2), getMaterial('glass'));
    sunGlass.position.set(5.15, yTop + 0.02, 2.2);
    g.add(sunGlass);
    addBox(g, 1.8, 0.02, 2.22, 5.14, yTop - 0.015, 1.24, 'canopy_green', false);
    addBox(g, 1.76, 0.28, 0.015, 5.15, yTop - 0.18, 0.22, 'striped_valance', false);
    addBox(g, 0.015, 0.24, 2.18, 5.99, yTop - 0.16, 1.35, 'striped_valance', false);
    addBox(g, 1.76, 0.03, 1.9, 5.14, yTop - 0.02, 3.29, 'reed_ceiling', false);
    addBox(g, 1.74, 0.14, 0.03, 5.14, yTop - 0.09, 4.21, 'white_trim', false);
    addBox(g, 0.03, 0.14, 1.88, 5.99, yTop - 0.09, 3.29, 'white_trim', false);
    return { group: g };
  } else if (v === 'planter_bed') {
    const pw = w || 1.2;
    const pd = d || 0.5;
    addBox(g, pw, 0.32, pd, 0, 0.16, 0, mats.box || matKey || 'painted_grey_brick', true);
    addBox(g, pw - 0.12, 0.08, pd - 0.12, 0, 0.3, 0, mats.soil || 'dark_timber_plank', false);
    const shrubMat = getCachedStandardMaterial(0x3b5e36, { roughness: 0.86, flatShading: true });
    const count = Math.max(2, Math.min(20, Math.round(Math.max(pw, pd) / 0.62)));
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0 : i / (count - 1) - 0.5;
      const sx = pw >= pd ? t * (pw - 0.55) : 0;
      const sz = pd > pw ? t * (pd - 0.55) : 0;
      const s = new THREE.Mesh(new THREE.DodecahedronGeometry(0.24 + (i % 2) * 0.05, 0), shrubMat);
      s.position.set(sx, 0.44, sz);
      s.scale.set(1.15, 0.78, 1.05);
      s.castShadow = true;
      g.add(s);
    }
  } else if (v === 'deck_strip') {
    addBox(g, w || 0.36, h || 0.012, d || 3.12, 0, (h || 0.012) / 2, 0, matKey || 'oak_wood', false);
  }

  g.position.set(x, baseY, z);
  if (rotY) g.rotation.y = rotY;
  return { group: g };
}

export function render2D(fx, tx, ty, scale, svgHelpers) {
  if (fx.plan?.show === 'none') return null;
  const h = resolveSvgHelpers(svgHelpers);
  const v = fx.variant || fx.params?.variant || 'potted_plant';
  const [px, pz] = fx.plan?.pos || fx.pos || [0, 0];

  if (v === 'potted_plant') {
    const r = (fx.plan?.radius || 0.22) * scale;
    const cx = tx(px);
    const cy = ty(pz);
    let s = '<g stroke="#15803d" fill="#dcfce7" stroke-width="1">';
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const lx = cx + Math.cos(a) * r * 0.45;
      const ly = cy + Math.sin(a) * r * 0.45;
      s += `<ellipse cx="${lx}" cy="${ly}" rx="${r * 0.5}" ry="${r * 0.24}" transform="rotate(${(a * 180) / Math.PI} ${lx} ${ly})"/>`;
    }
    return `${s}<circle cx="${cx}" cy="${cy}" r="${r * 0.2}" fill="#15803d"/></g>`;
  }

  if (v === 'olive_tree' || v === 'terrace_olive_tree' || v === 'street_tree') {
    const r = (fx.plan?.radius ?? (v === 'street_tree' ? 0.85 : 0.35)) * scale;
    const stroke = h.sanitizeSvgPaint(fx.plan?.stroke, '#15803d');
    const fill = h.sanitizeSvgPaint(fx.plan?.fill, '#dcfce7');
    return `<circle cx="${tx(px)}" cy="${ty(pz)}" r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="1.2"/>`;
  }

  if (v === 'sunroom_pergola_roof' || v === 'pergola_roof' || v === 'sunroom_frame') {
    if (!fx.plan?.show) return null;
    return renderSimplePlanRect(fx, tx, ty, scale, svgHelpers, {
      fill: 'none',
      stroke: '#64748b',
      dash: '6 4',
      defaultW: 1.8,
      defaultD: 4.0
    });
  }

  if (v === 'planter_bed' || v === 'deck_strip' || fx.plan?.show) {
    return renderSimplePlanRect(fx, tx, ty, scale, svgHelpers, {
      fill: '#dcfce7',
      stroke: '#15803d',
      defaultW: fx.size?.[0] || 0.8,
      defaultD: fx.size?.[2] || 0.5
    });
  }
  return null;
}

export function getCollisionBoxes(fx) {
  if (fx.collision === false) return [];
  const v = fx.variant || fx.params?.variant || 'potted_plant';
  const [x, z] = fx.pos || [0, 0];
  const [w, , d] = fx.size || [0, 0, 0];
  const p = fx.params || {};

  if (v === 'sunroom_pergola_roof' || v === 'pergola_roof' || v === 'deck_strip') return [];
  if (v === 'potted_plant') {
    const sc = p.scale ?? 1.0;
    if (sc < 0.7 && fx.collision !== true) return [];
    const box = makeRotatedCollisionBox(x, z, 0.36 * sc, 0.36 * sc, 0, fx, false);
    return box ? [box] : [];
  }
  if (v === 'olive_tree' || v === 'terrace_olive_tree') {
    const box = makeRotatedCollisionBox(x, z, 0.54, 0.54, 0, fx, false);
    return box ? [box] : [];
  }
  if (v === 'street_tree') {
    const sc = p.scale ?? 1.0;
    const box = makeRotatedCollisionBox(x, z, 0.45 * sc, 0.45 * sc, 0, fx, false);
    return box ? [box] : [];
  }
  if (v === 'planter_bed' || v === 'fence' || v === 'terrace_fence_details') {
    const box = makeRotatedCollisionBox(x, z, w || 0.5, d || 1.2, fx.rotY ?? 0, fx, false);
    return box ? [box] : [];
  }
  if (v === 'trellis_wall' || v === 'terrace_trellis_wall') {
    const box = makeRotatedCollisionBox(x - 0.3, z - 0.22, 2.5, 0.36, 0, fx, false);
    return box ? [box] : [];
  }
  return [];
}
