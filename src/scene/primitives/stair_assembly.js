import * as THREE from 'three';
import { getCachedStandardMaterial, getMaterial } from '../../materials/proceduralMaterials.js';
import { createInstancedGroup } from '../geometryBatcher.js';
import {
  addBox,
  addRounded,
  addWorldBox,
  hasFiniteRange,
  hasIntRange,
  makeBoundsCollisionBox,
  makeRotatedCollisionBox,
  resolveCtx,
  resolveSvgHelpers,
  validateBaseFixture
} from './_shared.js';

export const kind = 'stair_assembly';

const ALLOWED_VARIANTS = new Set([
  'straight',
  'quarter_turn_winder',
  'return_180',
  'winder_landing',
  'hallway_1a_stairs_up',
  'hallway_1a_stairwell_down',
  'threshold_steps',
  'balustrade',
  'stair_1c_balustrade_2f',
  'stair_1c_trim',
  'verk_301_stairwell',
  'loft_ladder',
  'vlizotrap',
  'loft_1c_307_details'
]);

export const schema = {
  kind,
  variants: [...ALLOWED_VARIANTS]
};

export function validate(fx) {
  const errors = validateBaseFixture(fx, { allowedVariants: ALLOWED_VARIANTS });
  const p = fx?.params || {};
  if (p.steps !== undefined && !hasIntRange(p.steps, 1, 100)) {
    errors.push('Invalid stair_assembly steps');
  }
  if (p.totalRise !== undefined && !hasFiniteRange(p.totalRise, 0.05, 15.0)) {
    errors.push('Invalid stair_assembly totalRise');
  }
  if (p.width !== undefined && !hasFiniteRange(p.width, 0.2, 10.0)) {
    errors.push('Invalid stair_assembly width');
  }
  if (p.run !== undefined && !hasFiniteRange(p.run, 0.2, 30.0)) {
    errors.push('Invalid stair_assembly run');
  }
  if (p.rungs !== undefined && !hasIntRange(p.rungs, 1, 40)) {
    errors.push('Invalid stair_assembly rungs');
  }
  if (p.spindleStep !== undefined && !hasFiniteRange(p.spindleStep, 0.02, 5.0)) {
    errors.push('Invalid stair_assembly spindleStep');
  }
  if (p.length !== undefined && !hasFiniteRange(p.length, 0.1, 50.0)) {
    errors.push('Invalid stair_assembly length');
  }
  if (p.tilt !== undefined && !hasFiniteRange(p.tilt, -Math.PI, Math.PI)) {
    errors.push('Invalid stair_assembly tilt');
  }
  return { errors };
}

function buildHallway1aStairsUpGroup(g, ceilH = 2.75) {
  const carpet = getMaterial('charcoal_ribbed_carpet');
  const trim = getMaterial('white_trim');
  const plaster = getMaterial('white_plaster');
  const creamDoor = getMaterial('cream_door_leaf');
  const chrome = getMaterial('chrome');
  const metal = getMaterial('dark_metal');
  const woodSoffit = getMaterial('honey_wood_plank_ceiling');

  const addWinderStep = (pts, yBot, yTop, stepMat) => {
    const sh = new THREE.Shape();
    pts.forEach(([px, pz], idx) => {
      if (idx === 0) sh.moveTo(px, -pz);
      else sh.lineTo(px, -pz);
    });
    sh.closePath();
    const mesh = new THREE.Mesh(
      new THREE.ExtrudeGeometry(sh, { depth: Math.max(0.01, yTop - yBot), bevelEnabled: false }),
      stepMat
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = yBot;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    g.add(mesh);
  };

  const rise = 0.19;
  const turnCount = 4;
  const straightCount = 2;
  const treadD = 0.26;
  const landingY = (turnCount + straightCount + 1) * rise;
  const landingZStart = -straightCount * treadD;
  const landingZEnd = -1.94;
  const landingLen = landingZStart - landingZEnd;
  const landingCenterZ = (landingZStart + landingZEnd) / 2;

  const winderFans = [
    [[0, 0], [0, 0.88], [0.48, 0.88]],
    [[0, 0], [0.48, 0.88], [0.9, 0.88]],
    [[0, 0], [0.9, 0.88], [0.9, 0.46]],
    [[0, 0], [0.9, 0.46], [0.9, 0]]
  ];
  winderFans.forEach((pts, i) => {
    const topY = (i + 1) * rise;
    addWinderStep(pts, 0, Math.max(0.02, topY - 0.036), plaster);
    addWinderStep(pts, topY - 0.036, topY, carpet);
  });

  for (let i = 0; i < straightCount; i++) {
    const topY = (turnCount + i + 1) * rise;
    const sz = -(i + 0.5) * treadD;
    addBox(g, 0.88, topY - 0.03, treadD, 0.45, (topY - 0.03) / 2, sz, plaster, true);
    addBox(g, 0.86, 0.04, treadD + 0.02, 0.45, topY - 0.018, sz + 0.004, carpet, true);
    addBox(g, 0.86, rise - 0.02, 0.022, 0.45, topY - rise / 2, sz + treadD / 2 + 0.004, carpet, false);
  }

  addBox(g, 0.9, 0.14, landingLen, 0.45, landingY - 0.07, landingCenterZ, trim, true);
  addBox(g, 0.88, 0.032, landingLen - 0.02, 0.45, landingY - 0.014, landingCenterZ, carpet, false);
  addBox(g, 0.88, 0.04, landingLen - 0.24, 0.45, landingY - 0.16, landingCenterZ - 0.12, woodSoffit, false);

  const runBotY = turnCount * rise;
  const runLen = straightCount * treadD;
  const runRise = (straightCount + 1) * rise;
  const slopeLen = Math.hypot(runLen, runRise);
  const slopeAngle = Math.atan2(runRise, runLen);
  const stringer = addBox(
    g,
    0.06,
    0.22,
    slopeLen + 0.06,
    0.02,
    (runBotY + landingY) / 2 - 0.04,
    -runLen / 2,
    trim,
    true
  );
  stringer.rotation.x = slopeAngle;
  addBox(g, 0.06, 0.22, landingLen + 0.04, 0.02, landingY - 0.04, landingCenterZ, trim, true);

  addBox(g, 0.09, 1.04, 0.09, 0.02, 0.52, 0.0, trim, true);
  addBox(g, 0.11, 0.04, 0.11, 0.02, 1.05, 0.0, trim, false);

  addBox(g, 0.065, 0.045, Math.abs(landingZEnd) + 0.08, 0.02, ceilH - 0.025, landingZEnd / 2, trim, false);
  for (let lz = -0.06; lz >= landingZStart; lz -= 0.13) {
    const t = Math.min(1, -lz / runLen);
    const botY = runBotY + t * runRise - 0.02;
    const sh = Math.max(0.2, ceilH - botY);
    addBox(g, 0.028, sh, 0.028, 0.02, botY + sh / 2, lz, trim, true);
  }
  for (let lz = landingZStart - 0.12; lz >= landingZEnd + 0.06; lz -= 0.13) {
    const sh = ceilH - (landingY + 0.04);
    addBox(g, 0.028, sh, 0.028, 0.02, landingY + 0.04 + sh / 2, lz, trim, true);
  }

  const hrLen = Math.hypot(0.88 + runLen, landingY);
  const hrAngle = Math.atan2(landingY - 0.25, 0.88 + runLen);
  const hr = addBox(g, 0.036, 0.04, hrLen * 0.86, 0.86, 1.38, 0.12, trim, false);
  hr.rotation.x = hrAngle;

  addBox(g, 0.03, 0.025, 1.36, 0.03, 1.02, landingCenterZ, metal, false);
  [-0.68, -1.23, -1.78].forEach(pz => {
    addBox(g, 0.022, 0.18, 0.022, 0.03, 1.11, pz, metal, false);
  });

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

  const alcoveH = ceilH + 0.24 - landingY;
  addBox(g, 0.06, alcoveH, 1.04, 0.02, landingY + alcoveH / 2, -2.44, plaster, false);
  addBox(g, 0.96, 0.08, 2.52, 0.47, ceilH + 0.03, -0.76, plaster, false);
  addBox(g, 0.96, 0.08, 1.06, 0.47, ceilH + 0.03, -2.44, plaster, false);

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
  upperBulkhead.receiveShadow = true;
  g.add(upperBulkhead);
  const triW = 1.55;
  const triH = ceilH + 0.04 - (landingY - 0.24);
  const diagLen = Math.hypot(triW, triH);
  const diagAngle = Math.atan2(triH, triW);
  const soffitTrim = addBox(
    g,
    diagLen - 0.14,
    0.032,
    0.055,
    -0.78,
    (ceilH + 0.04 + landingY - 0.24) / 2 + 0.04,
    -1.96,
    woodSoffit,
    false
  );
  soffitTrim.rotation.z = -diagAngle;

  addRounded(g, 0.42, 0.56, 0.26, 0.24, 2.34, 0.72, trim, 0.01, true, 2);
  addBox(g, 0.012, 0.48, 0.016, 0.24, 2.34, 0.585, metal, false);
  addBox(g, 0.016, 0.1, 0.028, 0.33, 2.32, 0.575, chrome, false);
}

function buildHallway1aStairwellDownGroup(g) {
  const darkWood = getMaterial('dark_espresso_wood');
  const plaster = getMaterial('white_plaster');
  const floorMat = getMaterial('cream_square_tile');
  const balusterMetal = getMaterial('dark_metal');

  const wellD = 2.14;
  const wallH = wellD - 0.015;
  const f1DropY = 1.26;

  addBox(g, 0.05, wallH, 3.0, -0.435, -0.015 - wallH / 2, -0.44, plaster, false);
  addBox(g, 0.05, wallH, 3.6, 1.33, -0.015 - wallH / 2, -0.14, plaster, false);
  addBox(g, 1.82, wallH, 0.05, 0.45, -0.015 - wallH / 2, -1.94, plaster, false);
  addBox(g, 1.82, 0.06, 3.6, 0.45, -wellD - 0.02, -0.14, floorMat, false);

  const f1TopZ = 1.02;
  const f1BotZ = -0.86;
  const f1SpanZ = f1TopZ - f1BotZ;
  const f1Treads = 6;
  const f1Rise = f1DropY / (f1Treads + 1);
  const f1StepDz = f1SpanZ / f1Treads;

  for (let i = 0; i < f1Treads; i++) {
    const ty = -(i + 1) * f1Rise;
    const tz = f1TopZ - (i + 0.5) * f1StepDz;
    addBox(g, 0.78, 0.044, 0.33, 0, ty - 0.022, tz, darkWood, true);
    const railYAtTread = 0.88 - ((f1TopZ - tz) / f1SpanZ) * f1DropY;
    const balH = Math.max(0.45, railYAtTread - ty);
    addBox(g, 0.02, balH, 0.02, -0.37, ty + balH / 2, tz, balusterMetal, false);
    addBox(g, 0.042, 0.01, 0.042, -0.37, ty + 0.005, tz, balusterMetal, false);
  }

  const f1Len = Math.hypot(f1SpanZ, f1DropY);
  const f1Angle = -Math.atan2(f1DropY, f1SpanZ);
  [-0.37, 0.37].forEach(sx => {
    const str = addBox(
      g,
      0.048,
      0.19,
      f1Len + 0.08,
      sx,
      -f1DropY / 2 - 0.07,
      (f1TopZ + f1BotZ) / 2,
      darkWood,
      true
    );
    str.rotation.x = f1Angle;
  });

  const f1Rail = addBox(
    g,
    0.062,
    0.052,
    f1Len + 0.14,
    -0.37,
    0.88 - f1DropY / 2,
    (f1TopZ + f1BotZ) / 2,
    darkWood,
    true
  );
  f1Rail.rotation.x = f1Angle;

  addBox(g, 1.74, 0.052, 1.08, 0.45, -f1DropY - 0.026, -1.39, darkWood, true);
  [-1.9, -1.39, -0.88].forEach(bz => {
    addBox(g, 1.74, 0.06, 0.05, 0.45, -f1DropY - 0.08, bz, darkWood, false);
  });

  const f2CenterX = 0.88;
  const f2TopZ = -0.86;
  const f2BotZ = 0.94;
  const f2SpanZ = f2BotZ - f2TopZ;
  const f2DropY = wellD - f1DropY;
  const f2Treads = 5;
  const f2Rise = f2DropY / (f2Treads + 1);
  const f2StepDz = f2SpanZ / f2Treads;

  for (let j = 0; j < f2Treads; j++) {
    const ty = -f1DropY - (j + 1) * f2Rise;
    const tz = f2TopZ + (j + 0.5) * f2StepDz;
    addBox(g, 0.84, 0.044, 0.34, f2CenterX, ty - 0.022, tz, darkWood, true);
  }
  const f2Len = Math.hypot(f2SpanZ, f2DropY);
  const f2Angle = Math.atan2(f2DropY, f2SpanZ);
  [f2CenterX - 0.4, f2CenterX + 0.4].forEach(sx => {
    const str2 = addBox(
      g,
      0.046,
      0.15,
      f2Len - 0.08,
      sx,
      -f1DropY - f2DropY / 2 - 0.04,
      (f2TopZ + f2BotZ) / 2,
      darkWood,
      true
    );
    str2.rotation.x = f2Angle;
  });

  const eRailY = -f1DropY + 0.86;
  const eRailX = 0.46;
  addBox(g, 0.054, 0.88, 0.054, eRailX, -f1DropY + 0.44, -0.86, darkWood, false);
  addBox(g, 0.048, 0.88, 0.048, eRailX, -wellD + 0.44, f2BotZ, darkWood, false);
  addBox(g, 0.052, 0.05, 0.82, 1.26, eRailY, -1.39, darkWood, false);
  const eOuterSlope = addBox(
    g,
    0.05,
    0.052,
    f2Len + 0.06,
    1.26,
    eRailY - f2DropY / 2,
    (f2TopZ + f2BotZ) / 2,
    darkWood,
    false
  );
  eOuterSlope.rotation.x = f2Angle;
  const eInnerSlope = addBox(
    g,
    0.05,
    0.052,
    f2Len + 0.04,
    eRailX,
    eRailY - f2DropY / 2,
    (f2TopZ + f2BotZ) / 2,
    darkWood,
    false
  );
  eInnerSlope.rotation.x = f2Angle;

  addBox(g, 0.088, 0.96, 0.088, -0.41, 0.48, 1.02, darkWood, true);
  addBox(g, 0.09, 0.052, 2.34, -0.41, 0.9, -0.15, darkWood, true);
  addBox(g, 0.072, 0.045, 2.34, -0.41, 0.06, -0.15, darkWood, false);
  const picketMatrices = [];
  for (let lz = 0.86; lz >= -1.24; lz -= 0.16) {
    picketMatrices.push(new THREE.Matrix4().makeTranslation(-0.41, 0.48, lz));
  }
  if (picketMatrices.length > 0) {
    g.add(
      createInstancedGroup(new THREE.BoxGeometry(0.026, 0.84, 0.026), darkWood, picketMatrices, {
        castShadow: true,
        receiveShadow: true,
        name: 'hallway_1a_balustrade_pickets'
      })
    );
  }
  addBox(g, 0.84, 0.036, 0.14, 0, 0.018, 1.9, darkWood, false);
}

function buildStair1cTrimGroup(g, totalRise = 2.95) {
  const trim = getMaterial('white_trim');
  const plaster = getMaterial('white_plaster');
  const run = 1.95;
  const diagLen = Math.hypot(run, totalRise);
  const slopeAngle = Math.atan2(totalRise, run);

  const northStringer = addBox(g, diagLen + 0.08, 0.22, 0.05, 0, totalRise / 2 - 0.02, -0.44, trim, true);
  northStringer.rotation.z = slopeAngle;
  const southStringer = addBox(g, diagLen + 0.08, 0.22, 0.04, 0, totalRise / 2 - 0.02, 0.43, trim, true);
  southStringer.rotation.z = slopeAngle;

  const rail = addBox(g, diagLen * 0.72, 0.055, 0.06, -0.18, 0.92 + totalRise * 0.34, -0.44, trim, true);
  rail.rotation.z = slopeAngle;
  addBox(g, 0.075, 0.96, 0.075, -0.975, 0.48, -0.44, trim, true);

  const soffit = addBox(g, diagLen, 0.06, 0.88, 0, totalRise / 2 - 0.16, 0, plaster, false);
  soffit.rotation.z = slopeAngle;
}

function buildStair1cBalustrade2FGroup(g) {
  const greyWood = getMaterial('pale_grey_beam');
  const lampGlow = getMaterial('led_warm');
  const darkLine = getMaterial('dark_metal');
  const balH = 0.86;

  addBox(g, 0.095, balH + 0.05, 0.095, 0.975, (balH + 0.05) / 2, -0.44, greyWood, true);
  addBox(g, 0.072, balH, 0.072, 0.02, balH / 2, -0.44, greyWood, true);
  addBox(g, 0.09, balH + 0.03, 0.09, -0.975, (balH + 0.03) / 2, -0.44, greyWood, true);
  addBox(g, 2.02, 0.052, 0.095, 0, balH, -0.44, greyWood, true);
  addBox(g, 1.94, 0.055, 0.048, 0, 0.44, -0.44, greyWood, true);
  addBox(g, 2.02, 0.055, 0.08, 0, 0.028, -0.44, greyWood, false);

  const innerRail = addBox(g, 1.48, 0.042, 0.045, 0.2, -0.18, -0.37, greyWood, false);
  innerRail.rotation.z = 0.72;

  const grooveMat = getMaterial('zinc_metal');
  addBox(g, 0.095, 0.052, 0.94, -0.975, balH, 0.005, greyWood, true);
  addBox(g, 0.042, balH - 0.04, 0.89, -0.975, balH / 2, 0.005, greyWood, true);
  for (let bz = -0.36; bz <= 0.38; bz += 0.115) {
    addBox(g, 0.046, balH - 0.08, 0.006, -0.975, balH / 2, bz, grooveMat, false);
  }
  addBox(g, 0.045, 0.055, 0.88, -0.942, 0.44, 0.005, greyWood, false);
  addBox(g, 0.045, 0.06, 0.88, -0.942, 0.06, 0.005, greyWood, false);
  addBox(g, 0.045, 0.055, 0.88, -0.942, balH - 0.06, 0.005, greyWood, false);
  addBox(g, 0.028, 0.048, 0.88, -1.005, 0.44, 0.005, greyWood, false);
  addBox(g, 0.028, 0.052, 0.88, -1.005, 0.04, 0.005, greyWood, false);

  addBox(g, 0.06, 0.68, 0.92, -0.975, -0.34, 0.005, greyWood, false);
  const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.095, 0.04, 18), greyWood);
  lampBase.rotation.z = Math.PI / 2;
  lampBase.position.set(-0.935, -0.22, 0.02);
  const lampGlass = new THREE.Mesh(new THREE.SphereGeometry(0.072, 16, 12), lampGlow);
  lampGlass.scale.set(0.62, 1, 1);
  lampGlass.position.set(-0.915, -0.22, 0.02);
  const cageV = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.165, 0.012), darkLine);
  cageV.position.set(-0.905, -0.22, 0.02);
  const cageH = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.012, 0.165), darkLine);
  cageH.position.set(-0.905, -0.22, 0.02);
  g.add(lampBase, lampGlass, cageV, cageH);
  addBox(g, 1.98, 0.14, 0.035, 0, -0.07, 0.44, greyWood, false);
}

function buildVerk301StairwellGroup(g) {
  const slatKey = 'weathered_wood_decking';
  const brickKey = 'dutch_brown_brick';
  const honeyKey = 'honey_wood_plank_ceiling';
  const darkMetal = getMaterial('dark_metal');
  const zinc = getMaterial('zinc_metal');
  const railMat = getMaterial('dark_wood_laminate');

  addBox(g, 0.32, 0.04, 0.92, 0.64, -0.04, 0, darkMetal, false);
  for (let sz = -0.42; sz <= 0.42; sz += 0.084) {
    addWorldBox(g, 0.32, 0.025, 0.072, 0.64, -0.012, sz, slatKey, 0.8, true);
  }

  const straightSteps = 8;
  const rise = 0.207;
  for (let i = 0; i < straightSteps; i++) {
    const sx = 0.44 - i * 0.1;
    const topY = -i * rise;
    addWorldBox(g, 0.14, rise, 0.92, sx, topY - rise / 2, 0, slatKey, 0.8, true);
  }

  addWorldBox(g, 0.66, 0.21, 0.46, -0.48, -1.765, -0.23, slatKey, 0.8, true);
  addWorldBox(g, 0.74, 0.21, 0.46, -0.44, -1.975, 0.23, slatKey, 0.8, true);

  for (let j = 0; j < 4; j++) {
    const stepH = 0.205;
    const topY = -2.08 - j * stepH;
    const tz = 0.56 + j * 0.2;
    addWorldBox(g, 0.75, stepH, 0.21, -0.435, topY - stepH / 2, tz, slatKey, 0.8, true);
  }

  addWorldBox(g, 0.17, 2.9, 1.27, -0.91, -1.45, -0.005, brickKey, 1.0, true);
  addWorldBox(g, 0.17, 2.76, 0.72, -0.91, -1.52, 0.99, brickKey, 1.0, true);
  addWorldBox(g, 1.72, 2.9, 0.18, 0.05, -1.45, -0.55, brickKey, 1.0, true);
  addWorldBox(g, 0.12, 2.9, 1.01, 0.85, -1.45, 0.045, brickKey, 1.0, true);

  addWorldBox(g, 0.89, 2.9, 0.08, 0.465, -1.45, 0.59, brickKey, 1.0, true);
  addWorldBox(g, 0.77, 2.9, 0.08, 0.405, -1.45, 0.51, honeyKey, 1.0, true);
  addWorldBox(g, 0.83, 0.75, 0.08, -0.395, -0.375, 0.59, brickKey, 1.0, true);
  addWorldBox(g, 0.83, 0.75, 0.08, -0.395, -0.375, 0.51, honeyKey, 1.0, true);

  addWorldBox(g, 0.08, 2.76, 0.72, 0.06, -1.52, 0.99, brickKey, 1.0, true);
  addWorldBox(g, 0.08, 2.76, 0.72, -0.02, -1.52, 0.99, honeyKey, 1.0, true);
  addWorldBox(g, 0.91, 0.08, 0.72, -0.355, -0.18, 0.99, brickKey, 1.0, false);

  addBox(g, 1.82, 0.06, 1.1, -0.03, -2.93, 0, getMaterial('entry_mat_tile'), false);
  addBox(g, 0.96, 0.06, 0.8, -0.43, -2.93, 0.95, getMaterial('entry_mat_tile'), false);

  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 5.6, 14), zinc);
  pipe.position.set(-0.74, -0.1, -0.41);
  pipe.castShadow = true;
  pipe.receiveShadow = true;
  g.add(pipe);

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

  const globe = new THREE.Mesh(new THREE.SphereGeometry(0.09, 14, 10), getMaterial('led_warm'));
  globe.position.set(-0.35, 2.63, 0);
  g.add(globe);
}

function buildLoft1c307DetailsGroup(g) {
  const ox = 4.28;
  const oz = 3.7;
  const lx = wx => wx - ox;
  const lz = wz => wz - oz;

  const whiteTrim = getMaterial('white_trim');
  const chrome = getMaterial('chrome');
  const zinc = getMaterial('zinc_metal');
  const redTab = getCachedStandardMaterial(0xb92b27, { roughness: 0.45 });
  const ceilH = 1.72;

  [2.56, 3.06, 3.72, 4.38, 4.82].forEach(wz => {
    const isWindowZone = wz > 3.1 && wz < 4.35;
    if (isWindowZone) {
      addBox(g, 0.012, 0.85, 0.018, lx(6.012), 0.425, lz(wz), whiteTrim, false);
      addBox(g, 0.012, 0.21, 0.018, lx(6.012), 1.615, lz(wz), whiteTrim, false);
    } else {
      addBox(g, 0.012, ceilH, 0.018, lx(6.012), ceilH / 2, lz(wz), whiteTrim, false);
    }
  });
  addBox(g, 0.012, 0.018, 0.5, lx(6.012), 0.86, lz(2.81), whiteTrim, false);
  addBox(g, 0.012, 0.018, 0.48, lx(6.012), 0.86, lz(4.62), whiteTrim, false);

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

  addBox(g, 0.46, 0.24, 0.32, lx(5.79), ceilH - 0.12, lz(4.98), whiteTrim, false);

  const ladder = new THREE.Group();
  const lLen = 1.92;
  const lW = 0.38;
  addBox(ladder, 0.028, lLen, 0.068, -lW / 2, 0, 0, zinc, true);
  addBox(ladder, 0.028, lLen, 0.068, lW / 2, 0, 0, zinc, true);
  const rungMatrices = [];
  for (let i = 0; i < 7; i++) {
    const ry = -lLen / 2 + 0.18 + i * 0.26;
    rungMatrices.push(new THREE.Matrix4().makeTranslation(0, ry, 0));
  }
  ladder.add(
    createInstancedGroup(new THREE.BoxGeometry(lW - 0.02, 0.032, 0.038), chrome, rungMatrices, {
      castShadow: true,
      receiveShadow: true,
      name: 'loft_ladder_rungs'
    })
  );
  [-lW / 2, lW / 2].forEach(rx => {
    addBox(ladder, 0.036, 0.11, 0.082, rx, -0.22, 0.006, redTab, false);
    addBox(ladder, 0.036, 0.045, 0.082, rx, 0.34, 0.006, redTab, false);
  });
  ladder.position.set(lx(5.05), 0.85, lz(4.62));
  ladder.rotation.order = 'YXZ';
  ladder.rotation.y = -1.18;
  ladder.rotation.x = 0.38;
  g.add(ladder);
}

export function build3D(fx, ctx = {}) {
  const { unitCeil, baseY, x, z, w, h, d, matKey, mats, p, variant, rotY } = resolveCtx(fx, ctx);
  const g = new THREE.Group();
  const v = variant || 'straight';

  if (v === 'hallway_1a_stairs_up' || v === 'winder_landing') {
    buildHallway1aStairsUpGroup(g, unitCeil);
  } else if (v === 'hallway_1a_stairwell_down' || v === 'return_180') {
    buildHallway1aStairwellDownGroup(g);
  } else if (v === 'stair_1c_trim') {
    buildStair1cTrimGroup(g, p.totalRise ?? 2.95);
  } else if (v === 'stair_1c_balustrade_2f') {
    buildStair1cBalustrade2FGroup(g);
  } else if (v === 'verk_301_stairwell') {
    buildVerk301StairwellGroup(g);
  } else if (v === 'loft_1c_307_details') {
    buildLoft1c307DetailsGroup(g);
  } else if (v === 'loft_ladder' || v === 'vlizotrap') {
    const lLen = p.length ?? 1.92;
    const lW = p.width ?? w ?? 0.38;
    const rungs = p.rungs ?? 7;
    const stileMat = mats.stile || 'zinc_metal';
    const rungMat = mats.rung || 'chrome';
    const ladder = new THREE.Group();
    addBox(ladder, 0.028, lLen, 0.068, -lW / 2, 0, 0, stileMat, true);
    addBox(ladder, 0.028, lLen, 0.068, lW / 2, 0, 0, stileMat, true);
    const rungMatrices = [];
    for (let i = 0; i < rungs; i++) {
      const ry = -lLen / 2 + 0.16 + (i / Math.max(1, rungs - 1)) * (lLen - 0.32);
      rungMatrices.push(new THREE.Matrix4().makeTranslation(0, ry, 0));
    }
    ladder.add(
      createInstancedGroup(new THREE.BoxGeometry(lW - 0.02, 0.032, 0.038), getMaterial(rungMat), rungMatrices, {
        castShadow: true,
        receiveShadow: true,
        name: `loft_ladder_rungs_${fx.id || 'vlizo'}`
      })
    );
    ladder.position.y = lLen * 0.44;
    ladder.rotation.x = p.tilt ?? 0.38;
    g.add(ladder);
  } else if (v === 'balustrade') {
    const bw = w || 2.0;
    const bh = h || 0.88;
    const bMat = mats.rail || matKey || 'white_trim';
    addBox(g, bw, 0.05, 0.07, 0, bh, 0, bMat, true);
    addBox(g, bw, 0.04, 0.06, 0, 0.06, 0, bMat, false);
    const step = p.spindleStep ?? 0.14;
    const matrices = [];
    for (let sx = -bw / 2 + 0.06; sx <= bw / 2 - 0.06 && matrices.length < 150; sx += step) {
      matrices.push(new THREE.Matrix4().makeTranslation(sx, bh / 2, 0));
    }
    if (matrices.length > 0) {
      g.add(
        createInstancedGroup(new THREE.BoxGeometry(0.028, bh - 0.06, 0.028), getMaterial(bMat), matrices, {
          castShadow: true,
          receiveShadow: true,
          name: `balustrade_spindles_${fx.id || 'bal'}`
        })
      );
    }
  } else if (v === 'threshold_steps') {
    const steps = p.steps ?? 2;
    const sw = w || 0.86;
    const totalH = h || 0.34;
    const sd = d || 0.52;
    const rise = totalH / steps;
    const treadD = sd / steps;
    const stepMat = mats.tread || matKey || 'beech_wood';
    for (let i = 0; i < steps; i++) {
      const sh = (i + 1) * rise;
      const sz = -sd / 2 + (i + 0.5) * treadD;
      addBox(g, sw, sh, treadD, 0, sh / 2, sz, stepMat, true);
    }
  } else {
    // parametric straight or quarter_turn_winder
    const steps = p.steps ?? 12;
    const sw = w || 0.86;
    const totalRise = p.totalRise ?? unitCeil;
    const run = p.run ?? d ?? 2.4;
    const rise = totalRise / steps;
    const treadD = run / steps;
    const matrices = [];
    for (let i = 0; i < steps; i++) {
      matrices.push(
        new THREE.Matrix4().makeTranslation(0, (i + 0.5) * rise, -run / 2 + (i + 0.5) * treadD)
      );
    }
    g.add(
      createInstancedGroup(
        new THREE.BoxGeometry(sw, rise, treadD),
        getMaterial(matKey || 'ribbed_beige_carpet'),
        matrices,
        { castShadow: true, receiveShadow: true, name: `stair_treads_${fx.id || 'stair'}` }
      )
    );
  }

  g.position.set(x, baseY, z);
  if (rotY) g.rotation.y = rotY;
  return { group: g };
}

export function render2D(fx, tx, ty, scale, svgHelpers) {
  if (fx.plan?.show === 'none') return null;
  const h = resolveSvgHelpers(svgHelpers);
  const v = fx.variant || fx.params?.variant || 'straight';
  const [px, pz] = fx.plan?.pos || fx.pos || [0, 0];
  const pw = fx.plan?.size?.[0] ?? fx.size?.[0] ?? 0.9;
  const pd = fx.plan?.size?.[1] ?? fx.size?.[2] ?? 1.8;

  if (v === 'loft_ladder' || v === 'vlizotrap' || v === 'loft_1c_307_details') {
    if (!fx.plan?.show) return null;
    return `<rect x="${tx(px - pw / 2)}" y="${ty(pz - pd / 2)}" width="${pw * scale}" height="${pd * scale}" fill="none" stroke="${h.sanitizeSvgPaint(fx.plan?.stroke, '#475569')}" stroke-width="1.3" stroke-dasharray="5 3"/>`;
  }
  if (v === 'balustrade' || v === 'stair_1c_balustrade_2f') {
    if (!fx.plan?.show) return null;
    return `<line x1="${tx(px - pw / 2)}" y1="${ty(pz)}" x2="${tx(px + pw / 2)}" y2="${ty(pz)}" stroke="#0f172a" stroke-width="2.5"/>`;
  }

  const x0 = px - pw / 2;
  const z0 = pz - pd / 2;
  const steps = Math.max(2, Math.min(20, fx.params?.steps ?? 8));
  let out = `<rect x="${tx(x0)}" y="${ty(z0)}" width="${pw * scale}" height="${pd * scale}" fill="#f8fafc" stroke="#64748b" stroke-width="1"/>`;
  if (pd >= pw) {
    for (let i = 1; i < steps; i++) {
      const sy = ty(z0 + (i / steps) * pd);
      out += `<line x1="${tx(x0)}" y1="${sy}" x2="${tx(x0 + pw)}" y2="${sy}" stroke="#64748b" stroke-width="1.1"/>`;
    }
  } else {
    for (let i = 1; i < steps; i++) {
      const sx = tx(x0 + (i / steps) * pw);
      out += `<line x1="${sx}" y1="${ty(z0)}" x2="${sx}" y2="${ty(z0 + pd)}" stroke="#64748b" stroke-width="1.1"/>`;
    }
  }
  return out;
}

export function getCollisionBoxes(fx) {
  if (fx.collision === false) return [];
  const v = fx.variant || fx.params?.variant || 'straight';
  const [x, z] = fx.pos || [0, 0];
  if (v === 'stair_1c_balustrade_2f') {
    const b1 = makeBoundsCollisionBox(x - 1.0, z - 0.48, x + 1.0, z - 0.4, fx, false);
    const b2 = makeBoundsCollisionBox(x - 1.02, z - 0.48, x - 0.93, z + 0.45, fx, false);
    return [b1, b2].filter(Boolean);
  }
  if (v === 'balustrade') {
    const box = makeRotatedCollisionBox(x, z, fx.size?.[0] || 2.0, fx.size?.[2] || 0.08, fx.rotY ?? 0, fx, false);
    return box ? [box] : [];
  }
  if (v === 'hallway_1a_stairwell_down' || v === 'return_180') {
    // Open stairwell drop guard edges
    const box = makeBoundsCollisionBox(x - 0.45, z - 1.94, x + 1.33, z + 1.02, fx, false);
    return box ? [box] : [];
  }
  if (v === 'threshold_steps') {
    return [];
  }
  if (fx.collision === true) {
    const box = makeRotatedCollisionBox(x, z, fx.size?.[0] || 0.9, fx.size?.[2] || 1.6, fx.rotY ?? 0, fx, false);
    return box ? [box] : [];
  }
  return [];
}
