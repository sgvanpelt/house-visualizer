import * as THREE from 'three';
import { getCachedBasicMaterial, getMaterial } from '../../materials/proceduralMaterials.js';
import {
  addBox,
  addContactShadow,
  addRounded,
  buildFruitBowl,
  buildFaucet,
  buildBottleCluster,
  hasFiniteRange,
  isFiniteVec2,
  isFiniteVec3,
  makeRotatedCollisionBox,
  renderSimplePlanRect,
  resolveCtx,
  resolveSvgHelpers,
  validateBaseFixture
} from './_shared.js';

export const kind = 'cabinet_run';

const ALLOWED_VARIANTS = new Set([
  'base_cabinet',
  'base_and_upper',
  'wall_base_and_upper',
  'kitchen_south_run',
  'kitchen_peninsula',
  'kitchen_tall_wall',
  'kitchen_east_run',
  'kitchen_west_galley',
  'kitchen_1c_east_run',
  'sideboard_tv_bottles',
  'mini_fridge_stand',
  'upright_fridge',
  'american_fridge',
  'hallway_cupboard',
  'pantry_run'
]);

export const schema = {
  kind,
  variants: [...ALLOWED_VARIANTS]
};

export function validate(fx) {
  const errors = validateBaseFixture(fx, { allowedVariants: ALLOWED_VARIANTS });
  const p = fx?.params || {};
  if (p.upperSize !== undefined && !isFiniteVec3(p.upperSize, 0.001, 200)) {
    errors.push('Invalid cabinet_run upperSize');
  }
  if (p.upperPos !== undefined && !isFiniteVec2(p.upperPos, -500, 500)) {
    errors.push('Invalid cabinet_run upperPos');
  }
  if (p.upperX !== undefined && !hasFiniteRange(p.upperX, -500, 500)) {
    errors.push('Invalid cabinet_run upperX');
  }
  if (p.upperY !== undefined && !hasFiniteRange(p.upperY, -50, 50)) {
    errors.push('Invalid cabinet_run upperY');
  }
  return { errors };
}

function buildAmericanFridgeGroup(g, w, h, d) {
  const ss = getMaterial('stainless_steel');
  const chrome = getMaterial('chrome');
  const dark = getMaterial('dark_metal');
  addRounded(g, w, h, d, 0, h / 2, 0, ss, 0.025);
  addBox(g, 0.02, h - 0.06, 0.02, -w / 2 - 0.005, h / 2, 0, dark, false);
  [-0.08, 0.08].forEach(hz => {
    const hnd = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.78, 10), chrome);
    hnd.position.set(-w / 2 - 0.045, 1.05, hz);
    hnd.receiveShadow = true;
    g.add(hnd);
  });
  addBox(g, 0.03, 0.34, 0.2, -w / 2 - 0.002, 1.18, d * 0.24, dark, false);
  const led = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.05, 0.1), getCachedBasicMaterial(0x4ade80));
  led.position.set(-w / 2 - 0.02, 1.29, d * 0.24);
  g.add(led);
  addContactShadow(g, 0, 0, 0, w + 0.22, d + 0.16, 0.85);
}

function buildKitchenEastRunGroup(g, len, depth) {
  const whiteCab = getMaterial('ceramic_white');
  const darkTop = getMaterial('kitchen_dark_counter');
  const darkBack = getMaterial('kitchen_dark_backsplash');
  const ss = getMaterial('stainless_steel');
  const chrome = getMaterial('chrome');
  const dark = getMaterial('dark_metal');

  const zStart = -len / 2;
  const towerD = 0.64;
  const towerZ = zStart + towerD / 2;
  addRounded(g, depth, 2.22, towerD, 0, 1.11, towerZ, whiteCab, 0.012);
  addBox(g, 0.03, 0.36, 0.5, -depth / 2 - 0.008, 1.38, towerZ, dark, false);
  addBox(g, 0.02, 0.28, 0.34, -depth / 2 - 0.016, 1.38, towerZ - 0.04, ss, false);

  const rangeD = 0.9;
  const rangeZ = zStart + towerD + rangeD / 2;
  addRounded(g, depth + 0.02, 0.9, rangeD, -0.01, 0.45, rangeZ, ss, 0.012);
  addBox(g, 0.02, 0.52, rangeD - 0.14, -depth / 2 - 0.022, 0.44, rangeZ, dark, false);
  const ovenHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, rangeD - 0.16, 8), chrome);
  ovenHandle.rotation.x = Math.PI / 2;
  ovenHandle.position.set(-depth / 2 - 0.055, 0.72, rangeZ);
  g.add(ovenHandle);
  addBox(g, depth - 0.1, 0.03, rangeD - 0.08, 0, 0.915, rangeZ, dark, false);
  addBox(g, 0.02, 0.68, rangeD, depth / 2 - 0.02, 1.26, rangeZ, ss, false);
  addBox(g, 0.54, 0.1, rangeD, 0.04, 1.62, rangeZ, ss, true);
  addBox(g, 0.28, 0.64, 0.32, 0.16, 1.98, rangeZ, ss, true);
  addBox(g, 0.14, 0.014, rangeD - 0.22, -0.1, 1.568, rangeZ, 'led_warm', false);

  const runStart = zStart + towerD + rangeD;
  const runD = len - towerD - rangeD;
  const runZ = runStart + runD / 2;
  addRounded(g, depth, 0.88, runD, 0, 0.44, runZ, whiteCab, 0.01);
  addBox(g, 0.02, 0.09, 0.58, -depth / 2 - 0.008, 0.82, runStart + 0.32, ss, false);
  addBox(g, depth + 0.03, 0.04, runD + 0.02, -0.015, 0.9, runZ, darkTop, true);
  const sinkZ = runStart + runD * 0.55;
  addBox(g, 0.42, 0.016, 0.5, -0.02, 0.922, sinkZ, dark, false);
  buildFaucet(g, 0.16, 0.92, sinkZ, Math.PI, 0.24);
  addBox(g, 0.02, 0.62, runD, depth / 2 - 0.02, 1.22, runZ, darkBack, false);
  addRounded(g, 0.36, 0.72, runD, depth / 2 - 0.18, 1.9, runZ, whiteCab, 0.01);
  addBox(g, 0.38, 0.025, runD, depth / 2 - 0.18, 1.53, runZ, dark, false);
}

function buildKitchenWestGalleyGroup(g, len, depth) {
  const whiteCab = getMaterial('ceramic_white');
  const darkDraw = getMaterial('drawer_espresso');
  const darkTop = getMaterial('kitchen_dark_counter');
  const dark = getMaterial('dark_metal');
  const chrome = getMaterial('chrome');

  const zStart = -len / 2;
  addRounded(g, 0.32, 0.62, 0.34, 0, 0.31, zStart + 0.18, dark, 0.025);
  const cabLen = 1.62;
  const cabZ = zStart + 0.42 + cabLen / 2;
  addBox(g, depth, 0.86, cabLen, 0, 0.43, cabZ, whiteCab, true);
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
  const fryer = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.15, 0.31, 16), dark);
  fryer.position.set(0.02, 1.05, cabZ - 0.48);
  g.add(fryer);
  addBox(g, 0.26, 0.038, cabLen, -0.07, 1.48, cabZ, whiteCab, true);
  const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.92, 6), dark);
  cord.position.set(0.14, 2.24, cabZ - 0.56);
  const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.11, 0.2, 16), dark);
  bell.position.set(0.14, 1.72, cabZ - 0.56);
  const pBulb = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), getMaterial('led_warm'));
  pBulb.position.set(0.14, 1.62, cabZ - 0.56);
  g.add(cord, bell, pBulb);
  if (len > 2.2) {
    addRounded(g, depth, 0.86, 0.46, 0, 0.43, cabZ + cabLen / 2 + 0.25, whiteCab, 0.01);
  }
}

function buildKitchen1cEastRunGroup(g) {
  const cab = getMaterial('white_cabinet');
  const trim = getMaterial('white_trim');
  const counter = getMaterial('large_warm_grey_concrete_tile');
  const metal = getMaterial('dark_metal');
  const chrome = getMaterial('chrome');

  addRounded(g, 0.6, 2.12, 0.6, 0, 1.06, -0.96, cab, 0.012);
  addBox(g, 0.012, 0.016, 0.56, -0.304, 0.88, -0.96, metal, false);
  addBox(g, 0.025, 0.16, 0.022, -0.312, 1.18, -0.74, chrome, false);
  addBox(g, 0.025, 0.14, 0.022, -0.312, 0.68, -0.74, chrome, false);

  addRounded(g, 0.6, 0.86, 1.92, 0, 0.43, 0.3, cab, 0.01);
  addBox(g, 0.04, 0.1, 2.52, -0.27, 0.05, 0, metal, false);
  addRounded(g, 0.63, 0.042, 1.94, -0.015, 0.881, 0.3, counter, 0.008);

  [-0.08, 0.52, 0.92].forEach(sz => {
    addBox(g, 0.008, 0.72, 0.01, -0.302, 0.49, sz, metal, false);
  });
  [-0.36, 0.22, 0.72, 1.08].forEach(hz => {
    addBox(g, 0.022, 0.018, 0.12, -0.312, 0.76, hz, chrome, false);
  });

  addBox(g, 0.44, 0.014, 0.54, -0.02, 0.906, -0.05, chrome, false);
  addBox(g, 0.38, 0.016, 0.46, -0.02, 0.909, -0.05, metal, false);
  buildFaucet(g, 0.22, 0.902, -0.05, Math.PI, 0.24);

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

  addRounded(g, 0.46, 0.14, 0.62, 0.06, 1.68, 0.95, chrome, 0.01);
  addBox(g, 0.24, 0.92, 0.26, 0.16, 2.22, 0.95, chrome, true);
  addBox(g, 0.06, 0.012, 0.46, 0.12, 1.605, 0.95, 'led_warm', false);

  addRounded(g, 0.58, 0.72, 0.34, -0.56, 1.92, 1.1, trim, 0.01);
  addBox(g, 0.012, 0.68, 0.012, -0.56, 1.92, 0.925, metal, false);
}

export function build3D(fx, ctx = {}) {
  const { baseY, x, z, w, h, d, matKey, mats, p, variant, rotY } = resolveCtx(fx, ctx);
  const g = new THREE.Group();
  const lights = [];
  const v = variant || 'base_cabinet';

  if (v === 'wall_base_and_upper') {
    const cabMat = mats.cabinet || matKey || 'oak_wood';
    addBox(g, w, h, d, 0, h / 2 + 0.002, 0, cabMat);
    if (p.upperSize && p.upperPos) {
      const [uw, uh, ud] = p.upperSize;
      const [ux, uz] = p.upperPos;
      const uy = p.upperY ?? 1.5;
      addBox(g, uw, uh, ud, ux - x, uy, uz - z, cabMat);
      addBox(g, 0.015, uh - 0.04, 0.015, ux - x, uy, uz - z + ud / 2 + 0.005, mats.trim || 'dark_metal', false);
    }
  } else if (v === 'base_and_upper') {
    addBox(g, w, h, d, 0, h / 2 + 0.002, 0, matKey);
    if (p.upperSize) {
      const [uw, uh, ud] = p.upperSize;
      addBox(g, uw, uh, ud, (p.upperX ?? x) - x, p.upperY ?? 1.88, 0, matKey);
    }
  } else if (v === 'kitchen_south_run') {
    const cabMat = mats.cabinet || 'navy_accent_wall';
    const counterMat = mats.counter || 'ceramic_white';
    const accentMat = mats.accent || 'oak_wood';
    const metalMat = mats.metal || 'dark_metal';
    const ledMat = mats.led || 'led_warm';
    addRounded(g, w, h, d, 0, h / 2 + 0.002, 0, cabMat, 0.012);
    addRounded(g, w + 0.04, 0.045, d + 0.04, 0, 0.9, 0, counterMat, 0.012);
    addBox(g, 0.44, 0.012, 0.34, -0.38, 0.926, -0.02, metalMat, false);
    buildFaucet(g, -0.38, 0.922, 0.18, Math.PI / 2, 0.25);
    addRounded(g, 0.54, 0.016, 0.42, 0.16, 0.926, 0, metalMat, 0.006, false);
    addRounded(g, 0.86, 0.72, 0.38, -0.48, 1.84, 0.1, accentMat, 0.012);
    addRounded(g, 0.82, 0.68, 0.04, -0.48, 1.84, -0.1, cabMat, 0.008, false);
    addBox(g, 0.82, 0.015, 0.04, -0.48, 1.475, 0.06, ledMat, false);
    const underCabLight = new THREE.PointLight(0xffdfb0, 1.35, 3.2, 1.8);
    underCabLight.position.set(x - 0.48, baseY + 1.4, z - 0.02);
    lights.push(underCabLight);
    addRounded(g, 0.5, 0.72, 0.34, 0.24, 1.98, 0.12, metalMat, 0.02);
  } else if (v === 'kitchen_peninsula') {
    const cabMat = mats.cabinet || 'oak_wood';
    const counterMat = mats.counter || 'ceramic_white';
    const boardMat = mats.board || 'beech_wood';
    addRounded(g, w, h, d, 0, h / 2 + 0.002, 0, cabMat, 0.015);
    addContactShadow(g, 0, 0, 0, 0.84, 1.32, 0.72);
    addRounded(g, w + 0.08, 0.045, d + 0.06, -0.02, 0.9, 0, counterMat, 0.012);
    addRounded(g, 0.28, 0.02, 0.38, 0, 0.935, -0.3, boardMat, 0.008, false);
    buildFruitBowl(g, -0.02, 0.922, 0.22);
  } else if (v === 'kitchen_tall_wall') {
    const cabMat = mats.cabinet || 'navy_accent_wall';
    const counterMat = mats.counter || 'ceramic_white';
    const shelfMat = mats.shelf || 'oak_wood';
    const metalMat = mats.metal || 'dark_metal';
    const chromeMat = mats.chrome || 'chrome';
    addRounded(g, w, h, 0.58, 0, h / 2 + 0.002, -0.61, cabMat, 0.014);
    addRounded(g, w - 0.02, 0.88, 0.62, 0.01, 0.442, 0, cabMat, 0.014);
    addRounded(g, w, 0.04, 0.64, 0, 0.9, 0, counterMat, 0.01);
    addBox(g, 0.28, 0.04, 0.6, 0.14, 1.4, 0, shelfMat, false);
    addBox(g, 0.28, 0.04, 0.6, 0.14, 1.76, 0, shelfMat, false);
    addRounded(g, w, h, 0.58, 0, h / 2 + 0.002, 0.61, cabMat, 0.014);
    addRounded(g, 0.035, 0.48, 0.48, -0.31, 1.32, 0.61, metalMat, 0.01, false);
    addBox(g, 0.04, 0.02, 0.38, -0.32, 1.54, 0.61, chromeMat, false);
  } else if (v === 'kitchen_east_run') {
    buildKitchenEastRunGroup(g, d || 3.68, w || 0.62);
  } else if (v === 'kitchen_west_galley') {
    buildKitchenWestGalleyGroup(g, d || 2.6, w || 0.4);
  } else if (v === 'kitchen_1c_east_run') {
    buildKitchen1cEastRunGroup(g);
  } else if (v === 'sideboard_tv_bottles') {
    const cabMat = mats.cabinet || 'dark_wood_laminate';
    const tvMat = mats.tv || 'dark_metal';
    addRounded(g, w, h, d, 0, h / 2 + 0.002, 0, cabMat, 0.015);
    addRounded(g, 0.05, 0.44, 0.72, -0.11, 1.06, 0.12, tvMat, 0.012);
    addBox(g, 0.2, 0.03, 1.02, -0.11, 1.48, 0, cabMat, false);
    addBox(g, 0.2, 0.03, 1.02, -0.11, 1.82, 0, cabMat, false);
    const b1 = buildBottleCluster(g, -0.09, 1.495, 0, 0.88, 7);
    b1.rotation.y = Math.PI / 2;
    const b2 = buildBottleCluster(g, -0.09, 1.835, 0, 0.88, 6);
    b2.rotation.y = Math.PI / 2;
  } else if (v === 'mini_fridge_stand') {
    addRounded(g, w, h, d, 0, h / 2 + 0.002, 0, mats.stand || 'dark_wood_laminate', 0.015);
    addRounded(g, w, 0.72, d, 0, 0.922, 0, mats.body || 'chrome', 0.015);
    addBox(g, 0.03, 0.6, d - 0.08, w / 2 + 0.005, 0.922, 0, mats.glass || 'dark_metal', false);
  } else if (v === 'upright_fridge') {
    addBox(g, w, h, d, 0, h / 2 + 0.002, 0, mats.body || 'ceramic_white');
    addBox(g, 0.04, 0.24, 0.05, w / 2 + 0.02, 1.18, d / 2 - 0.1, mats.handle || 'white_trim', false);
  } else if (v === 'american_fridge') {
    buildAmericanFridgeGroup(g, w || 0.72, h || 1.82, d || 0.92);
  } else if (v === 'hallway_cupboard') {
    addBox(g, w, h, d, 0, h / 2, 0, mats.body || 'white_plaster');
    addBox(g, 0.02, 1.94, d - 0.12, w / 2 + 0.005, 0.98, 0, mats.door || 'white_trim', false);
  } else {
    // base_cabinet / pantry_run (with optional counter, sink, hob, hood, upper, LED)
    const bw = w || 1.6;
    const bh = h || 0.88;
    const bd = d || 0.62;
    const cabMat = mats.cabinet || matKey || 'light_oak_cabinet';
    addRounded(g, bw, bh, bd, 0, bh / 2 + 0.002, 0, cabMat, 0.012);
    if (p.hasCounter || mats.counter) {
      addRounded(g, bw + 0.04, 0.04, bd + 0.04, 0, bh + 0.02, 0, mats.counter || 'ceramic_white', 0.01);
    }
    if (p.hasSink) {
      addBox(g, 0.44, 0.014, 0.36, -bw * 0.22, bh + 0.042, 0, 'dark_metal', false);
      buildFaucet(g, -bw * 0.22, bh + 0.042, bd * 0.32, Math.PI / 2, 0.24);
    }
    if (p.hasHob) {
      addRounded(g, 0.54, 0.016, 0.42, bw * 0.22, bh + 0.042, 0, 'dark_metal', 0.006, false);
    }
    if (p.hasHood) {
      addRounded(g, 0.6, 0.14, 0.46, bw * 0.22, bh + 0.82, 0, mats.metal || 'chrome', 0.01);
    }
    if (p.upperSize) {
      const [uw, uh, ud] = p.upperSize;
      addBox(g, uw, uh, ud, p.upperOffsetX ?? 0, p.upperY ?? bh + 0.95, p.upperOffsetZ ?? 0, cabMat);
    }
  }

  g.position.set(x, baseY, z);
  if (rotY) g.rotation.y = rotY;
  return lights.length ? { group: g, lights } : { group: g };
}

export function render2D(fx, tx, ty, scale, svgHelpers) {
  if (fx.plan?.show === 'none') return null;
  const v = fx.variant || fx.params?.variant || 'base_cabinet';
  const h = resolveSvgHelpers(svgHelpers);
  const [px, pz] = fx.plan?.pos || fx.pos || [0, 0];
  const pw = fx.plan?.size?.[0] ?? fx.size?.[0] ?? 0.62;
  const pd = fx.plan?.size?.[1] ?? fx.size?.[2] ?? 0.62;
  const x0 = px - pw / 2;
  const z0 = pz - pd / 2;

  if (v === 'kitchen_south_run' || v === 'kitchen_1c_east_run' || (fx.params?.hasSink && fx.params?.hasHob)) {
    const fill = h.sanitizeSvgPaint(fx.plan?.fill, '#dbeafe');
    const stroke = h.sanitizeSvgPaint(fx.plan?.stroke, '#1e3a8a');
    let out = `<rect x="${tx(x0)}" y="${ty(z0)}" width="${pw * scale}" height="${pd * scale}" fill="${fill}" stroke="${stroke}" stroke-width="1.1"/>`;
    out += `<rect x="${tx(x0 + 0.03)}" y="${ty(z0 + 0.11)}" width="${Math.min(0.36, pw * 0.4) * scale}" height="${Math.min(0.3, pd * 0.5) * scale}" rx="2" fill="#f8fafc" stroke="#475569" stroke-width="1"/>`;
    const hobOffsets = [
      [x0 + pw * 0.6, z0 + pd * 0.33],
      [x0 + pw * 0.81, z0 + pd * 0.33],
      [x0 + pw * 0.6, z0 + pd * 0.66],
      [x0 + pw * 0.81, z0 + pd * 0.66]
    ];
    for (const [bx, bz] of hobOffsets) {
      out += `<circle cx="${tx(bx)}" cy="${ty(bz)}" r="${0.065 * scale}" fill="none" stroke="#1e293b" stroke-width="1.1"/>`;
    }
    return out;
  }

  return renderSimplePlanRect(fx, tx, ty, scale, svgHelpers, {
    fill: '#f1f5f9',
    stroke: '#475569',
    rx: v === 'mini_fridge_stand' || v === 'sideboard_tv_bottles' ? 2 : 0,
    defaultW: pw,
    defaultD: pd
  });
}

export function getCollisionBoxes(fx) {
  if (fx.collision === false) return [];
  const [x, z] = fx.pos || [0, 0];
  const [w, , d] = fx.size || [0, 0, 0];
  const v = fx.variant || fx.params?.variant || 'base_cabinet';
  const ew = w || (v === 'kitchen_1c_east_run' ? 0.63 : 0.62);
  const ed = d || (v === 'kitchen_1c_east_run' ? 2.52 : 0.62);
  const box = makeRotatedCollisionBox(x, z, ew, ed, fx.rotY ?? 0, fx, false);
  return box ? [box] : [];
}
