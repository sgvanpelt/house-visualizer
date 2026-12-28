import * as THREE from 'three';
import { getCachedStandardMaterial, getMaterial } from '../../materials/proceduralMaterials.js';
import {
  addBox,
  addContactShadow,
  addRounded,
  hasFiniteRange,
  makeRotatedCollisionBox,
  renderSimplePlanRect,
  resolveCtx,
  resolveSvgHelpers,
  validateBaseFixture
} from './_shared.js';

export const kind = 'seating_table';

const ALLOWED_VARIANTS = new Set([
  'sofa',
  'wicker_sofa',
  'sectional_sofa',
  'armchair',
  'accent_armchair',
  'swivel_armchair',
  'dining_set',
  'dining_table_set',
  'terrace_dining_set',
  'coffee_table',
  'glass_coffee_table',
  'desk_triple_monitor',
  'table_with_legs',
  'bar_stool',
  'oil_drum_table',
  'modern_bed',
  'lay_z_spa',
  'fireplace_mantel',
  'pouf'
]);

export const schema = {
  kind,
  variants: [...ALLOWED_VARIANTS]
};

export function validate(fx) {
  const errors = validateBaseFixture(fx, { allowedVariants: ALLOWED_VARIANTS });
  const p = fx?.params || {};
  if (p.radius !== undefined && !hasFiniteRange(p.radius, 0.05, 5.0)) {
    errors.push('Invalid seating_table radius');
  }
  if (p.seatH !== undefined && !hasFiniteRange(p.seatH, 0.1, 2.0)) {
    errors.push('Invalid seating_table seatH');
  }
  if (p.mainLen !== undefined && !hasFiniteRange(p.mainLen, 0.5, 15.0)) {
    errors.push('Invalid seating_table mainLen');
  }
  if (p.chaiseLen !== undefined && !hasFiniteRange(p.chaiseLen, 0.4, 10.0)) {
    errors.push('Invalid seating_table chaiseLen');
  }
  return { errors };
}

function buildSectionalSofaGroup(g, opts) {
  const mainLen = opts.mainLen ?? 3.05;
  const mainD = opts.mainD ?? 0.96;
  const chaiseLen = opts.chaiseLen ?? 1.98;
  const chaiseW = opts.chaiseW ?? 0.98;
  const chaiseSide = opts.chaiseSide === 'south' ? 1 : -1;
  const sofaMat = opts.material || 'sofa_black';
  const pillowMat = opts.pillowMat || 'cushion_cream';

  addRounded(g, mainD, 0.34, mainLen, -mainD / 2, 0.21, 0, sofaMat, 0.035);
  addRounded(g, 0.22, 0.72, mainLen, -0.11, 0.42, 0, sofaMat, 0.045);
  addRounded(
    g,
    mainD,
    0.56,
    0.2,
    -mainD / 2,
    0.32,
    -chaiseSide * (mainLen / 2 - 0.1),
    sofaMat,
    0.035
  );

  const seatCount = 3;
  const segLen = (mainLen - 0.24) / seatCount;
  for (let i = 0; i < seatCount; i++) {
    const czAdj =
      chaiseSide === -1
        ? -mainLen / 2 + segLen * (i + 0.5)
        : -mainLen / 2 + 0.22 + segLen * (i + 0.5);
    addRounded(g, mainD - 0.24, 0.14, segLen - 0.03, -mainD / 2 - 0.08, 0.4, czAdj, sofaMat, 0.045);
    const backC = addRounded(g, 0.18, 0.38, segLen - 0.06, -0.26, 0.62, czAdj, sofaMat, 0.05);
    backC.rotation.z = 0.14;
  }

  const chaiseZ = chaiseSide * (mainLen / 2 - chaiseW / 2);
  addRounded(g, chaiseLen, 0.34, chaiseW, -chaiseLen / 2, 0.21, chaiseZ, sofaMat, 0.04);
  addRounded(
    g,
    chaiseLen - 0.22,
    0.14,
    chaiseW - 0.04,
    -chaiseLen / 2 - 0.08,
    0.4,
    chaiseZ,
    sofaMat,
    0.045
  );
  addRounded(
    g,
    chaiseLen * 0.52,
    0.72,
    0.18,
    -chaiseLen * 0.26,
    0.42,
    chaiseSide * (mainLen / 2 - 0.09),
    sofaMat,
    0.045
  );

  const p1 = addRounded(
    g,
    0.14,
    0.36,
    0.38,
    -0.44,
    0.59,
    chaiseSide * (mainLen / 2 - 0.45),
    pillowMat,
    0.05
  );
  p1.rotation.z = 0.3;
  p1.rotation.y = 0.22;
  const p2 = addRounded(
    g,
    0.14,
    0.34,
    0.36,
    -0.4,
    0.59,
    chaiseSide * (mainLen / 2 - 0.92),
    'grey_fabric',
    0.05
  );
  p2.rotation.z = 0.28;
  addContactShadow(g, -mainD * 0.62, 0, 0, chaiseLen * 1.05, mainLen * 1.12, 0.85);
}

function buildDiningTableSetGroup(g, w, d) {
  const oak = getMaterial('oak_wood');
  const legMat = getMaterial('dark_metal');
  const fabric = getMaterial('grey_fabric');
  addRounded(g, w, 0.06, d, 0, 0.74, 0, oak, 0.012);
  [
    [-w / 2 + 0.08, -d / 2 + 0.08],
    [w / 2 - 0.08, -d / 2 + 0.08],
    [-w / 2 + 0.08, d / 2 - 0.08],
    [w / 2 - 0.08, d / 2 - 0.08]
  ].forEach(([lx, lz]) => {
    addBox(g, 0.085, 0.72, 0.085, lx, 0.36, lz, oak, true);
  });

  [-1, 1].forEach(side => {
    [-0.64, 0, 0.64].forEach(cz => {
      const ch = new THREE.Group();
      addRounded(ch, 0.44, 0.08, 0.44, 0, 0.45, 0, fabric, 0.025);
      const back = addRounded(ch, 0.08, 0.4, 0.44, side * 0.19, 0.68, 0, fabric, 0.025);
      back.rotation.z = -side * 0.12;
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
}

function buildTerraceDiningSetGroup(g) {
  const topMat = getMaterial('weathered_table_wood');
  const legMat = getMaterial('white_plaster');
  const wickerMat = getMaterial('wicker');
  const binMat = getCachedStandardMaterial(0xb8bec2, { roughness: 0.42, metalness: 0.18 });
  const greenGlass = getCachedStandardMaterial(0x1e6b3a, {
    roughness: 0.18,
    metalness: 0.08,
    transparent: true,
    opacity: 0.86
  });
  const amberGlass = getCachedStandardMaterial(0x6d3b14, {
    roughness: 0.22,
    metalness: 0.06,
    transparent: true,
    opacity: 0.88
  });
  const purplePot = getMaterial('armchair_plum');
  const herbMat = getCachedStandardMaterial(0x3f6b34, { roughness: 0.86, flatShading: true });

  const tw = 2.02;
  const td = 0.88;
  const th = 0.75;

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

  const addWickerChair = (cx, cz, chRotY) => {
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
    ch.rotation.y = chRotY;
    g.add(ch);
  };
  addWickerChair(-0.46, -0.48, 0.08);
  addWickerChair(0.46, -0.48, -0.06);
  addWickerChair(-0.42, 0.48, Math.PI - 0.1);
  addWickerChair(0.48, 0.48, Math.PI + 0.12);

  addRounded(g, 0.34, 0.56, 0.3, -tw / 2 + 0.24, 0.28, 0.14, binMat, 0.04, true);
  addRounded(g, 0.35, 0.05, 0.31, -tw / 2 + 0.24, 0.57, 0.14, getMaterial('dark_grey_resin'), 0.02, false);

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
}

export function build3D(fx, ctx = {}) {
  const { unitCeil, baseY, x, z, w, h, d, matKey, mats, p, variant, rotY } = resolveCtx(fx, ctx);
  const g = new THREE.Group();
  const v = variant || 'sofa';

  if (v === 'wicker_sofa' || v === 'sofa') {
    const sw = w || 1.62;
    const sd = d || 0.8;
    const frameMat = mats.frame || (v === 'wicker_sofa' ? 'wicker_dark' : matKey || 'sofa_charcoal');
    const cushMat = mats.cushion || 'cushion_cream';
    addRounded(g, sw, 0.3, sd, 0, 0.152, 0, frameMat, 0.035);
    addRounded(g, 0.12, 0.54, sd, -sw / 2 + 0.06, 0.272, 0, frameMat, 0.035);
    addRounded(g, 0.12, 0.54, sd, sw / 2 - 0.06, 0.272, 0, frameMat, 0.035);
    addRounded(g, sw, 0.58, 0.1, 0, 0.292, -sd / 2 + 0.05, frameMat, 0.035);
    const cw = (sw - 0.28) / 2;
    addRounded(g, cw - 0.02, 0.13, sd - 0.16, -cw / 2, 0.365, 0.03, cushMat, 0.045);
    addRounded(g, cw - 0.02, 0.13, sd - 0.16, cw / 2, 0.365, 0.03, cushMat, 0.045);
    const bw = (sw - 0.3) / 3;
    [-bw, 0, bw].forEach(bx => {
      const bc = addRounded(g, bw - 0.02, 0.38, 0.16, bx, 0.62, -sd / 2 + 0.18, cushMat, 0.05);
      bc.rotation.x = -0.14;
    });
    const tp = addRounded(g, 0.28, 0.26, 0.1, -sw * 0.34, 0.54, 0.04, mats.pillow || 'armchair_plum', 0.04);
    tp.rotation.z = 0.24;
    tp.rotation.y = 0.2;
    addContactShadow(g, 0, 0, 0, sw * 1.18, sd * 1.24, 0.85);
  } else if (v === 'sectional_sofa') {
    buildSectionalSofaGroup(g, {
      mainLen: p.mainLen ?? d ?? 3.05,
      mainD: p.mainD ?? w ?? 0.96,
      chaiseLen: p.chaiseLen ?? 1.92,
      chaiseW: p.chaiseW ?? 0.96,
      chaiseSide: p.chaiseSide ?? 'north',
      material: mats.sofa || matKey,
      pillowMat: mats.pillow || 'cushion_cream'
    });
  } else if (v === 'accent_armchair' || v === 'armchair') {
    const armMat = mats.body || (v === 'accent_armchair' ? 'armchair_plum' : matKey || 'armchair_plum');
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
    addRounded(g, 0.5, 0.14, 0.52, 0, 0.26, 0, armMat, 0.045);
    const back = addRounded(g, 0.5, 0.58, 0.14, 0, 0.58, -0.2, armMat, 0.05);
    back.rotation.x = -0.15;
    addRounded(g, 0.09, 0.24, 0.44, -0.24, 0.42, -0.02, armMat, 0.035);
    addRounded(g, 0.09, 0.24, 0.44, 0.24, 0.42, -0.02, armMat, 0.035);
    addContactShadow(g, 0, 0, 0, 0.78, 0.78, 0.82);
  } else if (v === 'swivel_armchair') {
    const metal = getMaterial('dark_metal');
    const cMat = mats.body || matKey || 'leather_olive';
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
    addRounded(g, 0.68, 0.12, 0.62, 0, 0.33, 0.04, cMat, 0.045);
    const back = addRounded(g, 0.66, 0.68, 0.13, 0, 0.66, -0.24, cMat, 0.05);
    back.rotation.x = -0.24;
    addRounded(g, 0.09, 0.22, 0.44, -0.31, 0.46, -0.02, cMat, 0.035);
    addRounded(g, 0.09, 0.22, 0.44, 0.31, 0.46, -0.02, cMat, 0.035);
    addContactShadow(g, 0, 0, 0, 0.92, 0.92, 0.78);
  } else if (v === 'dining_table_set' || v === 'dining_set') {
    buildDiningTableSetGroup(g, w || 1.0, d || 2.15);
  } else if (v === 'terrace_dining_set') {
    buildTerraceDiningSetGroup(g);
  } else if (v === 'glass_coffee_table' || v === 'coffee_table') {
    const metal = getMaterial('dark_metal');
    const glassMat = getMaterial('smoked_glass');
    const top1 = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.022, 28), glassMat);
    top1.scale.set(1.25, 1, 0.78);
    top1.position.set(-0.22, 0.34, 0.14);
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
  } else if (v === 'desk_triple_monitor') {
    const dw = w || 1.44;
    const dd = d || 0.68;
    const deskMat = mats.desk || 'dark_metal';
    const kbMat = mats.keyboard || 'chrome';
    const legOffX = dw / 2 - 0.05;
    addRounded(g, dw, 0.045, dd, 0, 0.74, 0, deskMat, 0.012);
    addContactShadow(g, 0, 0, 0, dw + 0.22, dd + 0.18, 0.8);
    addBox(g, 0.05, 0.72, dd - 0.04, -legOffX, 0.362, 0, deskMat);
    addBox(g, 0.05, 0.72, dd - 0.04, legOffX, 0.362, 0, deskMat);
    addRounded(g, 0.52, 0.34, 0.04, 0, 1.06, 0.26, deskMat, 0.01);
    addRounded(g, 0.44, 0.34, 0.04, -0.51, 1.06, 0.23, deskMat, 0.01);
    addRounded(g, 0.44, 0.34, 0.04, 0.51, 1.06, 0.23, deskMat, 0.01);
    addBox(g, 0.42, 0.016, 0.14, 0, 0.77, -0.1, kbMat, false);
  } else if (v === 'table_with_legs') {
    const tw = w || 0.55;
    const th = h || 0.55;
    const td = d || 0.55;
    const topThick = 0.04;
    const legH = th - 0.03;
    const offX = tw / 2 - 0.04;
    const offZ = td / 2 - 0.04;
    addRounded(g, tw, topThick, td, 0, th - topThick / 2, 0, matKey, 0.01);
    [
      [-offX, -offZ],
      [offX, -offZ],
      [-offX, offZ],
      [offX, offZ]
    ].forEach(([lx, lz]) => {
      addBox(g, 0.035, legH, 0.035, lx, legH / 2, lz, matKey);
    });
  } else if (v === 'bar_stool') {
    const seatH = p.seatH ?? 0.62;
    const seatR = p.seatR ?? 0.18;
    const cushionH = p.cushionH ?? 0.1;
    const seatMat = mats.seat || 'oak_wood';
    const legMat = getMaterial(mats.leg || 'dark_metal');
    const seat = new THREE.Mesh(
      new THREE.CylinderGeometry(seatR, seatR * 0.96, cushionH, 20),
      getMaterial(seatMat)
    );
    seat.position.y = seatH;
    seat.castShadow = true;
    seat.receiveShadow = true;
    g.add(seat);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.01, seatH, 8), legMat);
      const rx = Math.cos(a);
      const rz = Math.sin(a);
      leg.position.set(rx * 0.115, seatH * 0.48, rz * 0.115);
      leg.rotation.z = rx * 0.12;
      leg.rotation.x = -rz * 0.12;
      leg.castShadow = true;
      leg.receiveShadow = true;
      g.add(leg);
    }
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.135, 0.01, 8, 20), legMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = seatH * 0.34;
    g.add(ring);
    addContactShadow(g, 0, 0, 0, seatR * 2.5, seatR * 2.5, 0.78);
  } else if (v === 'oil_drum_table') {
    const r = p.radius ?? 0.28;
    const drumH = p.height ?? 0.88;
    const drumCyl = new THREE.Mesh(
      new THREE.CylinderGeometry(r, r, drumH, 22),
      getMaterial(mats.body || 'dark_metal')
    );
    drumCyl.position.y = drumH / 2 + 0.002;
    drumCyl.castShadow = true;
    const drumTray = new THREE.Mesh(
      new THREE.CylinderGeometry(r - 0.01, r - 0.01, 0.02, 22),
      getMaterial(mats.top || 'chrome')
    );
    drumTray.position.y = drumH + 0.01;
    g.add(drumCyl, drumTray);
    addContactShadow(g, 0, 0, 0, 0.78, 0.78, 0.88);
  } else if (v === 'modern_bed') {
    const bw = w || 1.4;
    const bd = d || 1.94;
    const s = (p.headSide ?? 'south') === 'south' ? 1 : -1;
    const isSingle = p.isSingle ?? true;
    [
      [-bw / 2 + 0.08, -bd / 2 + 0.08],
      [bw / 2 - 0.08, -bd / 2 + 0.08],
      [-bw / 2 + 0.08, bd / 2 - 0.08],
      [bw / 2 - 0.08, bd / 2 - 0.08]
    ].forEach(([lx, lz]) => {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.02, 0.14, 10), getMaterial('oak_wood'));
      leg.position.set(lx, 0.07, lz);
      leg.castShadow = true;
      g.add(leg);
    });
    addRounded(g, bw, 0.14, bd, 0, 0.18, 0, 'oak_wood', 0.02);
    addRounded(g, bw - 0.05, 0.18, bd - 0.05, 0, 0.34, 0, 'bed_linen', 0.045);
    addRounded(g, bw - 0.02, 0.1, bd * 0.66, 0, 0.425, -s * bd * 0.14, 'navy_accent_wall', 0.04);
    addRounded(g, bw + 0.01, 0.045, bd * 0.16, 0, 0.46, -s * bd * 0.34, 'cushion_cream', 0.02);
    if (isSingle) {
      addRounded(g, bw * 0.72, 0.13, 0.38, 0, 0.48, s * (bd / 2 - 0.28), 'ceramic_white', 0.055);
    } else {
      addRounded(g, bw * 0.4, 0.13, 0.38, -bw * 0.22, 0.48, s * (bd / 2 - 0.28), 'ceramic_white', 0.055);
      addRounded(g, bw * 0.4, 0.13, 0.38, bw * 0.22, 0.48, s * (bd / 2 - 0.28), 'ceramic_white', 0.055);
    }
    addRounded(g, bw, 0.56, 0.08, 0, 0.54, s * (bd / 2 - 0.02), 'sofa_charcoal', 0.03);
    addContactShadow(g, 0, 0, 0, bw * 1.28, bd * 1.15, 0.9);
  } else if (v === 'lay_z_spa') {
    const r = p.radius ?? 0.74;
    const shell = new THREE.Mesh(
      new THREE.CylinderGeometry(r, r * 0.98, 0.56, 28),
      getMaterial('spa_shell')
    );
    shell.position.y = 0.28;
    shell.castShadow = true;
    shell.receiveShadow = true;
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(r - 0.08, 0.095, 14, 28),
      getMaterial('spa_shell')
    );
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.55;
    rim.castShadow = true;
    const cover = new THREE.Mesh(
      new THREE.CylinderGeometry(r - 0.14, r - 0.14, 0.05, 24),
      getMaterial('spa_cover')
    );
    cover.position.y = 0.57;
    g.add(shell, rim, cover);
    addContactShadow(g, 0, 0, 0, r * 2.35, r * 2.35, 0.92);
  } else if (v === 'fireplace_mantel') {
    const fw = w || 0.4;
    const fd = d || 1.6;
    const ceilH = unitCeil;
    addBox(g, fw, ceilH - 0.004, fd, 0, ceilH / 2, 0, 'white_plaster', true);
    addBox(g, fw + 0.34, 0.06, fd * 0.78, 0.16, 0.03, 0, 'dark_metal', true);
    addBox(g, 0.08, 0.76, fd * 0.56, fw / 2 + 0.02, 0.48, 0, 'dark_metal', false);
    addBox(g, 0.04, 0.52, fd * 0.4, fw / 2 + 0.05, 0.5, 0, 'tv_screen_dark', false);
    addRounded(g, 0.24, 0.11, fd * 0.82, fw / 2 + 0.1, 1.14, 0, 'rustic_wood_plank', 0.015);
    [-0.36, -0.1, 0.28].forEach(cz => {
      const c = new THREE.Mesh(
        new THREE.CylinderGeometry(0.038, 0.038, 0.1, 10),
        getMaterial('sofa_charcoal')
      );
      c.position.set(fw / 2 + 0.1, 1.24, cz);
      g.add(c);
    });
  } else if (v === 'pouf') {
    const rTop = p.radiusTop ?? p.radius ?? 0.23;
    const rBot = p.radiusBottom ?? rTop;
    const ch = p.height ?? h ?? 0.42;
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(rTop, rBot, ch, 20),
      getMaterial(matKey || 'sofa_black')
    );
    mesh.position.y = ch / 2;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    g.add(mesh);
  }

  g.position.set(x, baseY, z);
  if (rotY) g.rotation.y = rotY;
  return { group: g };
}

export function render2D(fx, tx, ty, scale, svgHelpers) {
  if (fx.plan?.show === 'none') return null;
  const h = resolveSvgHelpers(svgHelpers);
  const v = fx.variant || fx.params?.variant || 'sofa';
  const [px, pz] = fx.plan?.pos || fx.pos || [0, 0];
  const pw = fx.plan?.size?.[0] ?? fx.size?.[0] ?? 1.0;
  const pd = fx.plan?.size?.[1] ?? fx.size?.[2] ?? 0.8;
  const x0 = px - pw / 2;
  const z0 = pz - pd / 2;

  if (v === 'wicker_sofa' || v === 'sofa') {
    const fill = h.sanitizeSvgPaint(fx.plan?.fill, '#fef3c7');
    const stroke = h.sanitizeSvgPaint(fx.plan?.stroke, '#78350f');
    let out = `<rect x="${tx(x0)}" y="${ty(z0)}" width="${pw * scale}" height="${pd * scale}" rx="4" fill="${fill}" stroke="${stroke}" stroke-width="1.2"/>`;
    for (const frac of [1 / 3, 2 / 3]) {
      const sx = tx(x0 + pw * frac);
      out += `<line x1="${sx}" y1="${ty(z0 + 0.04)}" x2="${sx}" y2="${ty(z0 + pd - 0.04)}" stroke="#b45309" stroke-width="0.9"/>`;
    }
    return out;
  }

  if (v === 'lay_z_spa') {
    const r = fx.plan?.radius ?? fx.params?.radius ?? 0.74;
    let out = `<circle cx="${tx(px)}" cy="${ty(pz)}" r="${r * scale}" fill="#dbeafe" stroke="#1d4ed8" stroke-width="1.4"/>`;
    out += `<circle cx="${tx(px)}" cy="${ty(pz)}" r="${r * 0.78 * scale}" fill="none" stroke="#60a5fa" stroke-width="1.1"/>`;
    if (fx.plan?.label) {
      out += `<text x="${tx(px)}" y="${ty(pz) + 3.5}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#1e40af">${h.escapeXml(fx.plan.label)}</text>`;
    }
    return out;
  }

  if (v === 'modern_bed') {
    const headSouth = fx.params?.headSide !== 'north';
    let out = `<rect x="${tx(x0)}" y="${ty(z0)}" width="${pw * scale}" height="${pd * scale}" rx="4" fill="#fff" stroke="#475569" stroke-width="1.2"/>`;
    const blanketZ = headSouth ? z0 + pd * 0.65 : z0 + pd * 0.35;
    out += `<line x1="${tx(x0)}" y1="${ty(blanketZ)}" x2="${tx(x0 + pw)}" y2="${ty(blanketZ)}" stroke="#94a3b8" stroke-width="1.1"/>`;
    const pilW = pw * 0.71;
    const pilH = Math.min(0.34, pd * 0.18);
    const pilZ = headSouth ? z0 + pd - pilH - 0.05 : z0 + 0.05;
    out += `<rect x="${tx(px - pilW / 2)}" y="${ty(pilZ)}" width="${pilW * scale}" height="${pilH * scale}" rx="3" fill="#f1f5f9" stroke="#64748b" stroke-width="1"/>`;
    return out;
  }

  if (v === 'desk_triple_monitor') {
    let out = `<rect x="${tx(x0)}" y="${ty(z0)}" width="${pw * scale}" height="${pd * scale}" fill="#fff" stroke="#64748b" stroke-width="1.2"/>`;
    const zEdge = z0 + pd - 0.18;
    const zMid = z0 + pd - 0.12;
    out += `<line x1="${tx(x0 + 0.11)}" y1="${ty(zEdge)}" x2="${tx(x0 + 0.48)}" y2="${ty(zMid - 0.03)}" stroke="#0f172a" stroke-width="2.2"/>`;
    out += `<line x1="${tx(x0 + 0.51)}" y1="${ty(zMid)}" x2="${tx(x0 + 0.93)}" y2="${ty(zMid)}" stroke="#0f172a" stroke-width="2.2"/>`;
    out += `<line x1="${tx(x0 + 0.96)}" y1="${ty(zMid - 0.03)}" x2="${tx(x0 + 1.33)}" y2="${ty(zEdge)}" stroke="#0f172a" stroke-width="2.2"/>`;
    return out;
  }

  if (v === 'bar_stool' || v === 'oil_drum_table' || v === 'glass_coffee_table' || v === 'coffee_table' || v === 'swivel_armchair' || v === 'pouf') {
    const r = fx.plan?.radius ?? fx.params?.radius ?? Math.min(pw, pd) / 2;
    const effR = r > 0 ? r : 0.25;
    const fill = h.sanitizeSvgPaint(fx.plan?.fill, '#fff');
    const stroke = h.sanitizeSvgPaint(fx.plan?.stroke, '#475569');
    return `<circle cx="${tx(px)}" cy="${ty(pz)}" r="${effR * scale}" fill="${fill}" stroke="${stroke}" stroke-width="1.1"/>`;
  }

  return renderSimplePlanRect(fx, tx, ty, scale, svgHelpers, {
    fill: '#f8fafc',
    stroke: '#475569',
    rx: 3,
    defaultW: pw,
    defaultD: pd
  });
}

export function getCollisionBoxes(fx) {
  if (fx.collision === false) return [];
  const v = fx.variant || fx.params?.variant || 'sofa';
  const [x, z] = fx.pos || [0, 0];
  const [w, , d] = fx.size || [0, 0, 0];
  const p = fx.params || {};

  if (v === 'sectional_sofa') {
    const mainLen = p.mainLen ?? d ?? 3.05;
    const mainD = p.mainD ?? w ?? 0.96;
    const chaiseLen = p.chaiseLen ?? 1.92;
    const chaiseW = p.chaiseW ?? 0.96;
    const chaiseSide = p.chaiseSide === 'south' ? 1 : -1;
    const rotY = fx.rotY ?? 0;
    const c = Math.cos(rotY);
    const s = Math.sin(rotY);
    const toWorld = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];

    const [mx, mz] = toWorld(-mainD / 2, 0);
    const [cx, cz] = toWorld(-chaiseLen / 2, chaiseSide * (mainLen / 2 - chaiseW / 2));
    const boxes = [];
    const b1 = makeRotatedCollisionBox(mx, mz, mainD, mainLen, rotY, fx, false);
    const b2 = makeRotatedCollisionBox(cx, cz, chaiseLen, chaiseW, rotY, fx, false);
    if (b1) boxes.push(b1);
    if (b2) boxes.push(b2);
    return boxes;
  }

  if (v === 'lay_z_spa') {
    const r = p.radius ?? 0.74;
    const box = makeRotatedCollisionBox(x, z, r * 2, r * 2, 0, fx, false);
    return box ? [box] : [];
  }

  if (v === 'bar_stool' || v === 'oil_drum_table' || v === 'pouf') {
    const r = p.seatR ?? p.radius ?? 0.24;
    const box = makeRotatedCollisionBox(x, z, r * 2, r * 2, 0, fx, false);
    return box ? [box] : [];
  }

  const defaults = {
    wicker_sofa: [1.62, 0.8],
    sofa: [1.62, 0.8],
    accent_armchair: [0.6, 0.6],
    armchair: [0.6, 0.6],
    swivel_armchair: [0.72, 0.72],
    dining_table_set: [1.4, 2.15],
    dining_set: [1.4, 2.15],
    terrace_dining_set: [2.02, 1.3],
    glass_coffee_table: [1.2, 0.85],
    coffee_table: [1.2, 0.85],
    desk_triple_monitor: [1.44, 0.68],
    table_with_legs: [0.55, 0.55],
    modern_bed: [1.4, 1.94],
    fireplace_mantel: [0.5, 1.6]
  };
  const [dw, dd] = defaults[v] || [0.8, 0.8];
  const box = makeRotatedCollisionBox(x, z, w || dw, d || dd, fx.rotY ?? 0, fx, false);
  return box ? [box] : [];
}
