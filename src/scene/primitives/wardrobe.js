import * as THREE from 'three';
import { getCachedStandardMaterial, getMaterial } from '../../materials/proceduralMaterials.js';
import { createInstancedGroup } from '../geometryBatcher.js';
import {
  addBox,
  addContactShadow,
  addRounded,
  makeRotatedCollisionBox,
  renderSimplePlanRect,
  resolveCtx,
  resolveSvgHelpers,
  validateBaseFixture
} from './_shared.js';

export const kind = 'wardrobe';

const ALLOWED_VARIANTS = new Set([
  'hinged_closet',
  'sliding_closet',
  'open_niche',
  'hallway_1a_north_storage',
  'tech_room_storage',
  'loft_1c_306_kast',
  'loft_1c_306_architecture',
  'loft_1c_306_architecture_desired'
]);

export const schema = {
  kind,
  variants: [...ALLOWED_VARIANTS]
};

export function validate(fx) {
  const errors = validateBaseFixture(fx, { allowedVariants: ALLOWED_VARIANTS });
  return { errors };
}

function buildHallway1aNorthStorageGroup(g) {
  const shiplap = getMaterial('white_horizontal_shiplap');
  const trim = getMaterial('white_trim');
  const chrome = getMaterial('chrome');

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

  const nicheBackMat = getCachedStandardMaterial(0xd9d6ce, { roughness: 0.9 });
  addBox(g, 0.56, 1.9, 0.015, -0.37, 0.95, -0.028, nicheBackMat, false);
  addBox(g, 0.045, 1.98, 0.06, -0.67, 0.99, -0.008, trim, false);
  addBox(g, 0.045, 1.98, 0.06, -0.07, 0.99, -0.008, trim, false);
  addBox(g, 0.65, 0.05, 0.06, -0.37, 1.97, -0.008, trim, false);
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.56, 10), chrome);
  rod.rotation.z = Math.PI / 2;
  rod.position.set(-0.37, 1.78, 0.02);
  g.add(rod);
}

function buildTechRoomStorageGroup(g) {
  const trim = getMaterial('white_trim');
  const wood = getMaterial('beech_wood');
  const metal = getMaterial('dark_metal');
  const curtain = getCachedStandardMaterial(0x262930, { roughness: 0.92, side: THREE.DoubleSide });
  const curtainLight = getCachedStandardMaterial(0x525864, { roughness: 0.92, side: THREE.DoubleSide });
  const boxMat = getCachedStandardMaterial(0xb79066, { roughness: 0.86 });

  addBox(g, 0.56, 0.04, 2.04, 0.2, 0.88, 0, wood, true);
  addBox(g, 0.54, 0.032, 2.04, 0.2, 2.16, 0, trim, true);
  [-0.98, -0.32, 0.34, 0.98].forEach(dz => {
    addBox(g, 0.52, 1.28, 0.03, 0.2, 1.52, dz, trim, true);
  });
  addRounded(g, 0.34, 0.28, 0.36, 0.2, 2.32, -0.64, metal, 0.015, false, 2);
  addBox(g, 0.44, 0.28, 0.52, 0.16, 1.04, 0.62, boxMat, false);

  const wheelGeo = new THREE.TorusGeometry(0.24, 0.024, 8, 18);
  const w1 = new THREE.Mesh(wheelGeo, metal);
  w1.position.set(0.18, 0.3, 0.52);
  const w2 = new THREE.Mesh(wheelGeo, metal);
  w2.position.set(0.16, 0.34, 0.72);
  w2.rotation.y = 0.28;
  g.add(w1, w2);

  const curtainRod = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.86, 10), metal);
  curtainRod.rotation.z = Math.PI / 2;
  curtainRod.position.set(-1.46, 1.94, 1.07);
  g.add(curtainRod);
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
}

function buildLoft1c306ArchitectureGroup(g, { includeCupboard = true } = {}) {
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

  const slopeRun = 0.72;
  const slopeLen = Math.hypot(slopeRun, ceilH);
  const slopeTiltZ = -Math.atan2(slopeRun, ceilH);
  const slopeMidX = (0.2 + 0.92) / 2;
  const slopeMidY = ceilH / 2;

  const alcD = 5.08 - 2.29;
  const alcSlope = addBox(
    g,
    0.04,
    slopeLen + 0.02,
    alcD,
    lx(slopeMidX),
    slopeMidY,
    lz((2.29 + 5.08) / 2),
    creamPanel,
    true
  );
  alcSlope.rotation.z = slopeTiltZ;
  addBox(g, 0.025, 0.075, alcD, lx(0.225), 0.038, lz((2.29 + 5.08) / 2), whiteTrim, false);
  [2.68, 4.58].forEach(wz => {
    addBox(g, 0.032, 0.068, 0.068, lx(0.275), 0.14, lz(wz), whiteTrim, false);
  });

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

  if (includeCupboard) {
    addBox(g, 0.76, ceilH, 0.045, lx(0.55), ceilH / 2, lz(5.08), plaster, true);
    addBox(g, 0.075, 0.068, wardD + 0.04, lx(0.92), ceilH - 0.034, lz(5.78), creamPanel, true);
    addBox(g, 0.055, 0.014, wardD + 0.02, lx(0.92), 0.007, lz(5.78), chrome, false);
    const doorW = 0.68;
    const doorH = ceilH - 0.068;
    addBox(g, 0.028, doorH, doorW, lx(0.925), 0.014 + doorH / 2, lz(6.13), creamPanel, true);
    addBox(g, 0.034, doorH, 0.022, lx(0.925), 0.014 + doorH / 2, lz(5.79), navyTrim, false);
    addBox(g, 0.034, doorH, 0.022, lx(0.925), 0.014 + doorH / 2, lz(6.47), navyTrim, false);
    addBox(g, 0.034, 0.018, doorW, lx(0.925), 0.018, lz(6.13), navyTrim, false);

    const rail = new THREE.Mesh(
      new THREE.CylinderGeometry(0.014, 0.014, fullKastD - 0.08, 12),
      chrome
    );
    rail.rotation.x = Math.PI / 2;
    rail.position.set(lx(0.68), 1.44, lz((5.08 + 7.51) / 2));
    rail.receiveShadow = true;
    g.add(rail);
    addBox(g, 0.055, 0.085, 0.065, lx(0.84), 0.22, lz(5.14), whiteTrim, false);
  } else {
    addBox(g, 0.025, 0.075, fullKastD, lx(0.225), 0.038, lz((5.08 + 7.51) / 2), whiteTrim, false);
  }

  addBox(g, 2.38, 0.24, 0.14, lx(2.08), 1.6, lz(5.08), greyBeam, true);
  addBox(g, 0.13, ceilH, 0.15, lx(3.25), ceilH / 2, lz(5.08), greyBeam, true);
  addBox(g, 0.075, ceilH, 0.09, lx(0.92), ceilH / 2, lz(5.08), greyBeam, true);
  const rafter = addBox(
    g,
    0.1,
    slopeLen - 0.02,
    0.1,
    lx(slopeMidX + 0.03),
    slopeMidY,
    lz(5.08),
    greyBeam,
    true
  );
  rafter.rotation.z = slopeTiltZ;
  const bx1 = 0.54;
  const by1 = 0.82;
  const bx2 = 1.36;
  const by2 = 1.56;
  const braceLen = Math.hypot(bx2 - bx1, by2 - by1);
  const brace = addBox(
    g,
    braceLen,
    0.13,
    0.1,
    lx((bx1 + bx2) / 2),
    (by1 + by2) / 2,
    lz(5.08),
    greyBeam,
    true
  );
  brace.rotation.z = Math.atan2(by2 - by1, bx2 - bx1);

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

  const addWindowCurtainSet = (xStart, xEnd, bottomY) => {
    const pelW = xEnd - xStart;
    const pelCx = (xStart + xEnd) / 2;
    addBox(g, pelW, 0.145, 0.022, lx(pelCx), 1.645, lz(7.37), whiteTrim, false);
    addBox(g, pelW, 0.02, 0.15, lx(pelCx), 1.71, lz(7.44), whiteTrim, false);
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
  addWindowCurtainSet(1.0, 2.74, 0.58);
  addWindowCurtainSet(4.28, 6.0, 0.44);

  const radW = 1.16;
  const radH = 0.48;
  const radX = 1.88;
  const radGroove = getMaterial('zinc_metal');
  addBox(g, radW, radH, 0.068, lx(radX), 0.12 + radH / 2, lz(7.44), whiteTrim, true);
  addBox(g, radW + 0.01, 0.024, 0.074, lx(radX), 0.12 + radH, lz(7.44), radGroove, false);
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
  addBox(g, 0.075, 0.15, 0.024, lx(2.12), 0.36, lz(7.395), plaster, false);

  addBox(g, 0.026, ceilH, 0.014, lx(3.25), ceilH / 2, lz(7.502), whiteTrim, false);
  addBox(g, 0.068, 0.068, 0.02, lx(3.12), 0.94, lz(7.5), whiteTrim, false);
  addBox(g, 0.065, 0.065, 0.022, lx(2.96), 0.24, lz(7.5), whiteTrim, false);

  addBox(g, 0.014, ceilH, 0.024, lx(6.012), ceilH / 2, lz(6.32), whiteTrim, false);
  addBox(g, 0.018, 0.072, 2.31, lx(6.01), 0.036, lz(6.355), whiteTrim, false);
  addBox(g, 0.022, 0.075, 0.14, lx(6.008), 0.84, lz(6.74), whiteTrim, false);
}

export function build3D(fx, ctx = {}) {
  const { baseY, x, z, w, h, d, matKey, mats, p, variant, rotY } = resolveCtx(fx, ctx);
  const g = new THREE.Group();
  const v = variant || 'hinged_closet';

  if (v === 'hallway_1a_north_storage') {
    buildHallway1aNorthStorageGroup(g);
  } else if (v === 'tech_room_storage') {
    buildTechRoomStorageGroup(g);
  } else if (v === 'loft_1c_306_architecture') {
    buildLoft1c306ArchitectureGroup(g, { includeCupboard: true });
  } else if (v === 'loft_1c_306_architecture_desired') {
    buildLoft1c306ArchitectureGroup(g, { includeCupboard: false });
  } else if (v === 'sliding_closet' || v === 'loft_1c_306_kast') {
    const ww = w || 0.74;
    const wh = h || 1.72;
    const wd = d || 1.4;
    const panelMat = mats.door || matKey || 'cream_wood_grain_panel';
    const trimMat = mats.trim || 'navy_accent_wall';
    const trackMat = mats.track || 'chrome';
    addBox(g, 0.075, 0.068, wd, ww / 2, wh - 0.034, 0, panelMat, true);
    addBox(g, 0.055, 0.014, wd, ww / 2, 0.007, 0, trackMat, false);
    const doorD = wd / 2 - 0.02;
    addBox(g, 0.028, wh - 0.07, doorD, ww / 2 + 0.005, wh / 2, wd / 4, panelMat, true);
    addBox(g, 0.034, wh - 0.07, 0.022, ww / 2 + 0.005, wh / 2, 0.01, trimMat, false);
    addBox(g, 0.034, wh - 0.07, 0.022, ww / 2 + 0.005, wh / 2, wd / 2 - 0.01, trimMat, false);
    const rail = new THREE.Mesh(
      new THREE.CylinderGeometry(0.014, 0.014, wd - 0.08, 12),
      getMaterial(trackMat)
    );
    rail.rotation.x = Math.PI / 2;
    rail.position.set(0, Math.min(wh - 0.25, 1.44), 0);
    g.add(rail);
  } else if (v === 'open_niche') {
    const ww = w || 0.56;
    const wh = h || 1.9;
    const wd = d || 0.34;
    const trimMat = mats.trim || 'white_trim';
    addBox(g, ww, wh, 0.02, 0, wh / 2, -wd / 2, mats.back || 'white_plaster', false);
    addBox(g, 0.045, wh, wd, -ww / 2, wh / 2, 0, trimMat, false);
    addBox(g, 0.045, wh, wd, ww / 2, wh / 2, 0, trimMat, false);
    addBox(g, ww + 0.09, 0.05, wd, 0, wh, 0, trimMat, false);
    const rod = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.012, ww - 0.04, 10),
      getMaterial(mats.rail || 'chrome')
    );
    rod.rotation.z = Math.PI / 2;
    rod.position.set(0, wh - 0.16, 0);
    g.add(rod);
  } else {
    // hinged_closet
    const ww = w || 0.82;
    const wh = h || 1.92;
    const wd = d || 0.52;
    addRounded(g, ww, wh, wd, 0, wh / 2, 0, mats.body || matKey || 'beech_wood', p.radius ?? 0.015, true);
    addBox(g, ww - 0.08, 0.012, 0.01, 0, wh / 2, wd / 2 + 0.004, mats.seam || 'dark_metal', false);
    if (p.contactShadow) {
      const [cw, cd, op] = p.contactShadow;
      addContactShadow(g, 0, 0, 0, cw, cd, op);
    }
  }

  g.position.set(x, baseY, z);
  if (rotY) g.rotation.y = rotY;
  return { group: g };
}

export function render2D(fx, tx, ty, scale, svgHelpers) {
  if (fx.plan?.show === 'none') return null;
  const v = fx.variant || fx.params?.variant || 'hinged_closet';
  if (v === 'loft_1c_306_architecture_desired') {
    return null;
  }
  if (v === 'loft_1c_306_architecture') {
    const h = resolveSvgHelpers(svgHelpers);
    const [fxX, fxZ] = fx.pos || [3.1, 4.9];
    const [px, pz] = fx.plan?.pos || [fxX - 2.55, fxZ + 1.39];
    const pw = fx.plan?.size?.[0] ?? 0.74;
    const pd = fx.plan?.size?.[1] ?? 2.43;
    const x0 = px - pw / 2;
    const z0 = pz - pd / 2;
    return `<rect x="${tx(x0)}" y="${ty(z0)}" width="${pw * scale}" height="${pd * scale}" fill="${h.sanitizeSvgPaint(fx.plan?.fill, '#fef3c7')}" stroke="${h.sanitizeSvgPaint(fx.plan?.stroke, '#64748b')}" stroke-width="1"/>`;
  }
  const res = renderSimplePlanRect(fx, tx, ty, scale, svgHelpers, {
    fill: '#fef3c7',
    stroke: '#78350f',
    defaultW: fx.size?.[0] || 0.82,
    defaultD: fx.size?.[2] || 0.52
  });
  if (!res) return null;
  const [px, pz] = fx.plan?.pos || fx.pos || [0, 0];
  const pw = fx.plan?.size?.[0] ?? fx.size?.[0] ?? 0.82;
  return (
    res +
    `<line x1="${tx(px - pw * 0.4)}" y1="${ty(pz)}" x2="${tx(px + pw * 0.4)}" y2="${ty(pz)}" stroke="#94a3b8" stroke-width="0.9" stroke-dasharray="3 2"/>`
  );
}

export function getCollisionBoxes(fx) {
  if (fx.collision === false) return [];
  const [x, z] = fx.pos || [0, 0];
  const [w, , d] = fx.size || [0, 0, 0];
  const v = fx.variant || fx.params?.variant || 'hinged_closet';
  if (v === 'loft_1c_306_architecture_desired') {
    return [];
  }
  if (v === 'loft_1c_306_architecture') {
    const [fxX, fxZ] = fx.pos || [3.1, 4.9];
    const box = makeRotatedCollisionBox(fxX - 2.55, fxZ + 1.39, 0.74, 2.43, fx.rotY ?? 0, fx, false);
    return box ? [box] : [];
  }
  const box = makeRotatedCollisionBox(x, z, w || 0.82, d || 0.52, fx.rotY ?? 0, fx, false);
  return box ? [box] : [];
}
