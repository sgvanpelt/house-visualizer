import * as THREE from 'three';
import { getCachedStandardMaterial, getMaterial } from '../../materials/proceduralMaterials.js';
import {
  addBox,
  addRounded,
  hasFiniteRange,
  isFiniteVec2,
  isFiniteVec3,
  makeRotatedCollisionBox,
  renderSimplePlanRect,
  resolveCtx,
  resolveSvgHelpers,
  validateBaseFixture
} from './_shared.js';

export const kind = 'sloped_roof_plane';

const ALLOWED_VARIANTS = new Set([
  'sloped_eaves',
  'pitched_roof',
  'bar_roof',
  'dormer_roof',
  'terrace_dormer_roof',
  'awning',
  'terrace_green_awning',
  'gable_end',
  'mansard'
]);

export const schema = {
  kind,
  variants: [...ALLOWED_VARIANTS]
};

export function validate(fx) {
  const errors = validateBaseFixture(fx, { allowedVariants: ALLOWED_VARIANTS });
  const p = fx?.params || {};
  if (p.angle !== undefined && !hasFiniteRange(p.angle, -Math.PI, Math.PI)) {
    errors.push('Invalid sloped_roof_plane angle');
  }
  if (p.tiltAxis !== undefined && p.tiltAxis !== 'x' && p.tiltAxis !== 'z') {
    errors.push('Invalid sloped_roof_plane tiltAxis');
  }
  if (p.topSize !== undefined && !isFiniteVec3(p.topSize, 0.001, 200)) {
    errors.push('Invalid sloped_roof_plane topSize');
  }
  if (p.topPos !== undefined && !isFiniteVec2(p.topPos, -500, 500)) {
    errors.push('Invalid sloped_roof_plane topPos');
  }
  if (p.topYOffset !== undefined && !hasFiniteRange(p.topYOffset, -50, 50)) {
    errors.push('Invalid sloped_roof_plane topYOffset');
  }
  if (p.slopeW !== undefined && !hasFiniteRange(p.slopeW, 0.05, 50)) {
    errors.push('Invalid sloped_roof_plane slopeW');
  }
  if (p.slopeH !== undefined && !hasFiniteRange(p.slopeH, 0.05, 50)) {
    errors.push('Invalid sloped_roof_plane slopeH');
  }
  if (p.roofD !== undefined && !hasFiniteRange(p.roofD, 0.05, 50)) {
    errors.push('Invalid sloped_roof_plane roofD');
  }
  if (p.postHeight !== undefined && !hasFiniteRange(p.postHeight, 0.05, 50)) {
    errors.push('Invalid sloped_roof_plane postHeight');
  }
  return { errors };
}

function buildTerraceDormerRoofGroup(g, x, y, z) {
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

  const tileDeck = addBox(
    g,
    0.085,
    slopeLen + 0.08,
    roofD + 0.08,
    slopeW / 2 + 0.03,
    slopeH / 2 + 0.02,
    -roofD / 2 + 0.02,
    pantile,
    true
  );
  tileDeck.rotation.z = slopeAng;
  tileDeck.receiveShadow = true;

  const lead = addBox(
    g,
    0.06,
    slopeLen + 0.08,
    0.07,
    slopeW / 2 + 0.035,
    slopeH / 2 + 0.02,
    0.055,
    zinc,
    false
  );
  lead.rotation.z = slopeAng;

  const barge = addBox(
    g,
    0.11,
    slopeLen + 0.16,
    0.09,
    slopeW / 2 + 0.015,
    slopeH / 2 + 0.04,
    0.085,
    greenTrim,
    true
  );
  barge.rotation.z = slopeAng;

  addBox(g, 1.46, 0.19, 0.1, -0.68, slopeH + 0.07, 0.08, greenTrim, true);
  addBox(g, 1.46, 0.07, 0.16, -0.68, slopeH + 0.17, 0.07, greenTrim, true);

  const cord = addBox(g, 0.01, 0.18, 0.01, -0.58, slopeH - 0.07, 0.12, darkMetal, false);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 8), warmLed);
  bulb.position.set(-0.58, slopeH - 0.17, 0.12);
  g.add(cord, bulb);

  addBox(g, 0.24, 2.68, 0.12, -1.28, 1.34, 0.05, rawWood, true);
  for (let ry = 0.2; ry < 2.65; ry += 0.18) {
    addBox(g, 0.25, 0.014, 0.128, -1.28, ry, 0.05, darkMetal, false);
  }
  addBox(g, 0.34, 0.22, 0.14, -1.25, slopeH - 0.04, 0.08, getMaterial('weathered_table_wood'), true);

  const panel = addBox(g, 0.035, 1.05, 0.62, slopeW - 0.06, 0.48, -0.45, whiteTrim, true);
  panel.rotation.z = 0.34;

  const acGroup = new THREE.Group();
  const acW = 0.78;
  const acH = 0.56;
  const acD = 0.29;
  addRounded(acGroup, acW, acH, acD, 0, acH / 2 + 0.05, 0, whiteTrim, 0.018, true);
  addBox(acGroup, 0.08, 0.05, acD + 0.04, -0.26, 0.025, 0, darkMetal, false);
  addBox(acGroup, 0.08, 0.05, acD + 0.04, 0.26, 0.025, 0, darkMetal, false);
  const fanBg = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.025, 18), darkMetal);
  fanBg.rotation.x = Math.PI / 2;
  fanBg.position.set(-0.14, acH / 2 + 0.05, acD / 2 + 0.005);
  fanBg.receiveShadow = true;
  acGroup.add(fanBg);
  for (let gy = -0.15; gy <= 0.15; gy += 0.045) {
    addBox(acGroup, 0.36, 0.012, 0.028, -0.14, acH / 2 + 0.05 + gy, acD / 2 + 0.012, whiteTrim, false);
  }
  addBox(acGroup, 0.13, 0.032, 0.012, 0.22, acH - 0.04, acD / 2 + 0.008, getMaterial('spa_water'), false);
  acGroup.position.set(-0.34, slopeH + 0.27, -0.52);
  g.add(acGroup);

  addBox(g, 0.055, 0.055, 0.26, 0.25, slopeH + 0.25, -0.88, whiteTrim, false);
  addBox(g, 1.9, 0.042, 0.042, 1.05, slopeH - 0.08, -0.96, whiteTrim, false);
  addBox(g, 0.042, 0.65, 0.042, 2.0, slopeH - 0.4, -0.96, whiteTrim, false);
  const diagPipe = addBox(g, 0.09, 1.52, 0.07, 0.42, slopeH + 1.05, -0.94, whiteTrim, false);
  diagPipe.rotation.z = -0.16;
  addBox(g, 0.12, 0.12, 0.09, 0.16, slopeH + 0.36, -0.94, getMaterial('hallway_vinyl_beige'), false);

  g.position.set(x, y, z);
}

function buildTerraceGreenAwningGroup(g, x, y, z) {
  const awningMat = getMaterial('green_corrugated_roof');
  const resinMat = getMaterial('dark_grey_resin');
  const handleMat = getMaterial('hallway_vinyl_beige');
  const woodMat = getMaterial('weathered_fence_wood');
  const darkMetal = getMaterial('dark_metal');
  const hoseMat = getCachedStandardMaterial(0xeab308, { roughness: 0.45 });
  const redFabric = getCachedStandardMaterial(0xb91c1c, { roughness: 0.85 });
  const blueFabric = getMaterial('navy_accent_wall');

  const awning = addBox(g, 1.72, 0.045, 0.98, 0, 1.98, 0.02, awningMat, true);
  awning.rotation.x = 0.24;
  addBox(g, 1.66, 0.06, 0.06, 0, 1.9, 0.4, woodMat, true);
  addBox(g, 0.055, 1.9, 0.055, -0.78, 0.95, -0.34, woodMat, true);
  addBox(g, 0.055, 1.9, 0.055, 0.78, 0.95, -0.34, woodMat, true);

  for (let i = 0; i < 2; i++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.15 - i * 0.02, 0.014, 8, 20), hoseMat);
    ring.rotation.x = Math.PI / 2 + 0.24;
    ring.position.set(-0.42 + i * 0.03, 2.04 + i * 0.016, -0.02 + i * 0.015);
    ring.receiveShadow = true;
    g.add(ring);
  }

  addBox(g, 0.76, 0.09, 0.46, -0.36, 0.045, -0.1, woodMat, true);

  const cabW = 0.7;
  const cabH = 1.72;
  const cabD = 0.42;
  const cabX = -0.36;
  const cabZ = -0.1;
  addRounded(g, cabW, cabH, cabD, cabX, 0.09 + cabH / 2, cabZ, resinMat, 0.016, true);
  addBox(g, 0.014, cabH - 0.04, 0.016, cabX, 0.09 + cabH / 2, cabZ + cabD / 2 + 0.004, darkMetal, false);
  addBox(g, cabW - 0.02, 0.018, 0.016, cabX, 0.09 + cabH * 0.52, cabZ + cabD / 2 + 0.004, darkMetal, false);
  addBox(g, 0.024, 0.18, 0.032, cabX - 0.055, 0.09 + cabH * 0.52, cabZ + cabD / 2 + 0.02, handleMat, false);
  addBox(g, 0.024, 0.18, 0.032, cabX + 0.055, 0.09 + cabH * 0.52, cabZ + cabD / 2 + 0.02, handleMat, false);

  addBox(g, 0.76, 0.035, 0.3, 0.42, 1.38, -0.22, woodMat, true);
  addBox(g, 0.76, 0.035, 0.3, 0.42, 0.88, -0.22, woodMat, true);
  addBox(g, 0.08, 0.22, 0.08, 0.16, 1.5, -0.2, getMaterial('white_trim'), false);
  addBox(g, 0.16, 0.18, 0.16, 0.42, 1.48, -0.2, darkMetal, false);
  const bucket = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.085, 0.24, 12), darkMetal);
  bucket.position.set(0.2, 0.12, -0.05);
  bucket.receiveShadow = true;
  g.add(bucket);

  const redChair = addBox(g, 0.08, 0.88, 0.52, 0.62, 0.44, 0.22, redFabric, true);
  redChair.rotation.z = -0.14;
  const blueChair = addBox(g, 0.09, 0.96, 0.58, 0.74, 0.48, 0.32, blueFabric, true);
  blueChair.rotation.z = -0.1;

  g.position.set(x, y, z);
}

export function build3D(fx, ctx = {}) {
  const { baseY, x, z, w, h, d, matKey, mats, p, variant, rotY } = resolveCtx(fx, ctx);
  const g = new THREE.Group();
  const v = variant || 'sloped_eaves';

  if (v === 'terrace_dormer_roof' || v === 'dormer_roof') {
    buildTerraceDormerRoofGroup(g, x, baseY, z);
  } else if (v === 'terrace_green_awning') {
    buildTerraceGreenAwningGroup(g, x, baseY, z);
  } else if (v === 'bar_roof' || v === 'pitched_roof' || v === 'mansard') {
    const underMat = mats.underside || matKey || 'canopy_green';
    const topMat = mats.top || 'roof_dark';
    const plane = addBox(g, w || 2.0, h || 0.04, d || 3.3, 0, 0, 0, underMat, false);
    if (p.angle) {
      if (p.tiltAxis === 'x') plane.rotation.x = p.angle;
      else plane.rotation.z = p.angle;
    }
    if (p.topSize && p.topPos) {
      const [tw, th, td] = p.topSize;
      const [tx, tz] = p.topPos;
      addBox(g, tw, th, td, tx - x, p.topYOffset ?? 0.06, tz - z, topMat, false);
    }
    g.position.set(x, baseY, z);
    if (rotY) g.rotation.y = rotY;
  } else if (v === 'awning') {
    const ew = w || 1.72;
    const eh = h || 0.045;
    const ed = d || 0.98;
    const awning = addBox(g, ew, eh, ed, 0, 0, 0, mats.roof || matKey || 'green_corrugated_roof', true);
    awning.rotation.x = p.angle ?? 0.24;
    if (p.postHeight) {
      const ph = p.postHeight;
      const postMat = mats.post || 'weathered_fence_wood';
      addBox(g, 0.055, ph, 0.055, -ew / 2 + 0.06, -ph / 2, -ed / 2 + 0.06, postMat, true);
      addBox(g, 0.055, ph, 0.055, ew / 2 - 0.06, -ph / 2, -ed / 2 + 0.06, postMat, true);
    }
    g.position.set(x, baseY, z);
    if (rotY) g.rotation.y = rotY;
  } else if (v === 'gable_end') {
    const gw = w || 0.88;
    const gh = h || 2.66;
    const gd = d || 0.14;
    const triShape = new THREE.Shape();
    triShape.moveTo(-gw / 2, 0);
    triShape.lineTo(gw / 2, 0);
    triShape.lineTo(0, gh);
    triShape.closePath();
    const mesh = new THREE.Mesh(
      new THREE.ExtrudeGeometry(triShape, { depth: gd, bevelEnabled: false }),
      getMaterial(matKey)
    );
    mesh.position.z = -gd / 2;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    g.add(mesh);
    g.position.set(x, baseY, z);
    if (rotY) g.rotation.y = rotY;
  } else {
    // sloped_eaves (e.g. loft sloped roof lining)
    const ew = w || 0.04;
    const eh = h || 1.86;
    const ed = d || 2.79;
    const slopeTilt = p.angle ?? -0.4;
    const slopeMesh = addBox(g, ew, eh, ed, 0, eh / 2, 0, matKey, p.castShadow ?? true);
    if (p.tiltAxis === 'x') slopeMesh.rotation.x = slopeTilt;
    else slopeMesh.rotation.z = slopeTilt;
    if (p.baseboard) {
      addBox(g, 0.025, 0.075, ed, p.baseboardOffsetX ?? -0.34, 0.038, 0, 'white_trim', false);
    }
    g.position.set(x, baseY, z);
    if (rotY) g.rotation.y = rotY;
  }

  return { group: g };
}

export function render2D(fx, tx, ty, scale, svgHelpers) {
  if (fx.plan?.show === 'none') return null;
  const v = fx.variant || fx.params?.variant || 'sloped_eaves';
  if (fx.plan?.show) {
    return renderSimplePlanRect(fx, tx, ty, scale, svgHelpers, {
      fill: fx.plan.fill || '#dcfce7',
      stroke: fx.plan.stroke || '#15803d',
      dash: fx.plan.dash || '4 3',
      defaultW: v === 'terrace_green_awning' ? 1.72 : 1.0,
      defaultD: v === 'terrace_green_awning' ? 0.98 : 1.0
    });
  }
  if (v === 'terrace_green_awning' || v === 'awning') {
    const h = resolveSvgHelpers(svgHelpers);
    const [px, pz] = fx.pos || [0, 0];
    const ew = fx.size?.[0] || 1.72;
    const ed = fx.size?.[2] || 0.98;
    return `<rect x="${tx(px - ew / 2)}" y="${ty(pz - ed / 2)}" width="${ew * scale}" height="${ed * scale}" fill="${h.sanitizeSvgPaint('#dcfce7', '#dcfce7')}" stroke="#15803d" stroke-width="1.1" stroke-dasharray="4 3"/>`;
  }
  return null;
}

export function getCollisionBoxes(fx) {
  if (fx.collision === false || fx.layer === 'ceilings') return [];
  const v = fx.variant || fx.params?.variant || 'sloped_eaves';
  const [x, z] = fx.pos || [0, 0];
  if (v === 'terrace_green_awning') {
    // Ground storage cabinet + pallet + chairs under the awning
    const box = makeRotatedCollisionBox(x - 0.15, z - 0.05, 1.35, 0.75, fx.rotY ?? 0, fx, false);
    return box ? [box] : [];
  }
  if (v === 'terrace_dormer_roof') {
    const box = makeRotatedCollisionBox(x + 0.44, z - 0.5, 0.88, 1.06, 0, fx, false);
    return box ? [box] : [];
  }
  return [];
}
