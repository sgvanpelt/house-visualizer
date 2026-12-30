import * as THREE from 'three';
import { getCachedStandardMaterial, getMaterial } from '../../materials/proceduralMaterials.js';
import {
  addBox,
  addContactShadow,
  addRounded,
  buildFaucet,
  hasFiniteRange,
  isFiniteVec2,
  makeRotatedCollisionBox,
  renderSimplePlanRect,
  resolveCtx,
  resolveSvgHelpers,
  validateBaseFixture
} from './_shared.js';

export const kind = 'sanitary_fixture';

const ALLOWED_VARIANTS = new Set([
  'toilet_wc',
  'wc_cistern_wall_unit',
  'built_in_tub',
  'quarter_round_shower',
  'rain_shower_drain',
  'shower_1c_enclosure',
  'walkin_shower_glass',
  'beech_vanity_canopy',
  'floating_vanity',
  'vanity_double_drawer',
  'cv_boiler',
  'cv_1c_boiler',
  'stacked_washer_dryer'
]);

export const schema = {
  kind,
  variants: [...ALLOWED_VARIANTS]
};

export function validate(fx) {
  const errors = validateBaseFixture(fx, { allowedVariants: ALLOWED_VARIANTS });
  const p = fx?.params || {};
  if (p.arcCenter !== undefined && !isFiniteVec2(p.arcCenter, -500, 500)) {
    errors.push('Invalid sanitary_fixture arcCenter');
  }
  if (p.radius !== undefined && !hasFiniteRange(p.radius, 0.1, 5.0)) {
    errors.push('Invalid sanitary_fixture radius');
  }
  if (p.glassHeight !== undefined && !hasFiniteRange(p.glassHeight, 0.2, 5.0)) {
    errors.push('Invalid sanitary_fixture glassHeight');
  }
  if (p.faucetPos !== undefined && !isFiniteVec2(p.faucetPos, -500, 500)) {
    errors.push('Invalid sanitary_fixture faucetPos');
  }
  if (p.faucetRotY !== undefined && !hasFiniteRange(p.faucetRotY, -100, 100)) {
    errors.push('Invalid sanitary_fixture faucetRotY');
  }
  if (p.faucetHeight !== undefined && !hasFiniteRange(p.faucetHeight, 0.05, 1.5)) {
    errors.push('Invalid sanitary_fixture faucetHeight');
  }
  return { errors };
}

function buildToiletWCGroup(g) {
  const ceramic = getMaterial('ceramic_white');
  addRounded(g, 0.38, 0.44, 0.16, 0, 0.62, 0.22, ceramic, 0.025);
  addBox(g, 0.12, 0.055, 0.012, 0, 0.72, 0.135, 'chrome', false);
  const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.12, 0.36, 16), ceramic);
  ped.scale.set(1.0, 1.0, 1.3);
  ped.position.set(0, 0.18, -0.02);
  ped.castShadow = true;
  ped.receiveShadow = true;
  g.add(ped);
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
}

function buildWcCisternWallUnitGroup(g, cw, ch, cd, mats) {
  const tileKey = mats.tile || 'warm_beige_marble_tile';
  const trimMat = getMaterial(mats.trim || 'chrome');
  const ceramic = getMaterial('ceramic_white');
  const metal = getMaterial('zinc_metal');
  const darkMetal = getMaterial('dark_metal');
  const potMat = getCachedStandardMaterial(0xd8d3c8, { roughness: 0.55 });
  const potBaseMat = getCachedStandardMaterial(0xa89279, { roughness: 0.82 });
  const leafMat = getCachedStandardMaterial(0x2d6428, { roughness: 0.52, side: THREE.DoubleSide });
  const leafDarkMat = getCachedStandardMaterial(0x1f4b1d, { roughness: 0.56, side: THREE.DoubleSide });

  // Tiled concealed cistern wall box (back face sits at z = -cd/2, front at z = +cd/2)
  addBox(g, cw, ch, cd, 0, ch / 2, 0, tileKey, true);

  // Sleek brushed chrome corner trim beads around front & top perimeter
  const bead = 0.012;
  addBox(g, bead, ch + bead, bead, -cw / 2, ch / 2, cd / 2, trimMat, false);
  addBox(g, bead, ch + bead, bead, cw / 2, ch / 2, cd / 2, trimMat, false);
  addBox(g, cw + bead, bead, bead, 0, ch, cd / 2, trimMat, false);
  addBox(g, bead, bead, cd, -cw / 2, ch, 0, trimMat, false);
  addBox(g, bead, bead, cd, cw / 2, ch, 0, trimMat, false);
  addBox(g, cw + bead, bead, bead, 0, ch, -cd / 2, trimMat, false);

  // Brushed stainless dual-flush plate on front (+Z) face
  const plateY = ch * 0.72;
  addBox(g, 0.23, 0.145, 0.012, 0, plateY, cd / 2 + 0.006, metal, false);
  addBox(g, 0.195, 0.11, 0.008, 0, plateY, cd / 2 + 0.011, trimMat, false);
  addBox(g, 0.1, 0.092, 0.008, -0.042, plateY, cd / 2 + 0.014, metal, false);
  addBox(g, 0.072, 0.056, 0.008, 0.052, plateY + 0.018, cd / 2 + 0.014, metal, false);

  // Wall-hung rimless white ceramic toilet projecting forward (+Z), sleek single-piece tapered D-pan
  const panTopY = 0.405;
  const panBackZ = cd / 2;
  const panLen = 0.5;
  const panSideShape = new THREE.Shape();
  panSideShape.moveTo(panBackZ, panTopY);
  panSideShape.lineTo(panBackZ + panLen - 0.05, panTopY);
  panSideShape.quadraticCurveTo(panBackZ + panLen + 0.015, panTopY, panBackZ + panLen, panTopY - 0.11);
  panSideShape.quadraticCurveTo(panBackZ + panLen - 0.03, panTopY - 0.25, panBackZ + 0.2, panTopY - 0.27);
  panSideShape.quadraticCurveTo(panBackZ + 0.06, panTopY - 0.275, panBackZ, panTopY - 0.26);
  panSideShape.closePath();
  const panW = 0.33;
  const panGeo = new THREE.ExtrudeGeometry(panSideShape, {
    depth: panW - 0.06,
    bevelEnabled: true,
    bevelThickness: 0.03,
    bevelSize: 0.025,
    bevelSegments: 5
  });
  // ExtrudeGeometry uses XY plane (shape X -> world +Z, shape Y -> world +Y, depth -> world X)
  panGeo.rotateY(-Math.PI / 2);
  panGeo.translate((panW - 0.06) / 2, 0, 0);
  const panMesh = new THREE.Mesh(panGeo, ceramic);
  panMesh.castShadow = true;
  panMesh.receiveShadow = true;
  g.add(panMesh);

  // Flat slim soft-close white seat & lid resting flush on the pan rim
  const bowlCenterZ = panBackZ + panLen * 0.52;
  const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.168, 0.168, 0.016, 22), ceramic);
  seat.scale.set(0.96, 1.0, 1.32);
  seat.position.set(0, panTopY + 0.018, bowlCenterZ);
  seat.castShadow = true;
  seat.receiveShadow = true;
  g.add(seat);
  const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.164, 0.164, 0.016, 22), ceramic);
  lid.scale.set(0.95, 1.0, 1.29);
  lid.position.set(0, panTopY + 0.032, bowlCenterZ - 0.008);
  lid.castShadow = true;
  lid.receiveShadow = true;
  g.add(lid);
  addContactShadow(g, 0, 0.002, bowlCenterZ - 0.02, 0.44, 0.56, 0.42);

  // Brushed stainless steel toilet brush holder standing on the left-front side of the bowl
  const bx = -cw / 2 + 0.095;
  const bz = cd / 2 + 0.13;
  const brushCup = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.042, 0.22, 16), metal);
  brushCup.position.set(bx, 0.11, bz);
  brushCup.castShadow = true;
  brushCup.receiveShadow = true;
  const brushLid = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.012, 16), trimMat);
  brushLid.position.set(bx, 0.222, bz);
  const brushHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.15, 10), trimMat);
  brushHandle.position.set(bx, 0.295, bz);
  g.add(brushCup, brushLid, brushHandle);

  // Ceramic two-tone planter pot with connected stems & cascading pothos leaves
  const px = -0.06;
  const pz = 0.0;
  const stemMat = getCachedStandardMaterial(0x284e22, { roughness: 0.72 });
  const potLow = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.072, 0.062, 18), potBaseMat);
  potLow.position.set(px, ch + 0.031, pz);
  potLow.castShadow = true;
  const potTop = new THREE.Mesh(new THREE.CylinderGeometry(0.092, 0.088, 0.068, 18), potMat);
  potTop.position.set(px, ch + 0.096, pz);
  potTop.castShadow = true;
  const soil = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.01, 14), darkMetal);
  soil.position.set(px, ch + 0.126, pz);
  g.add(potLow, potTop, soil);

  // Heart/teardrop pothos leaf geometry
  const leafShape = new THREE.Shape();
  leafShape.moveTo(0, -0.032);
  leafShape.quadraticCurveTo(0.034, -0.01, 0.024, 0.022);
  leafShape.quadraticCurveTo(0.008, 0.042, 0, 0.05);
  leafShape.quadraticCurveTo(-0.008, 0.042, -0.024, 0.022);
  leafShape.quadraticCurveTo(-0.034, -0.01, 0, -0.032);
  const leafGeo = new THREE.ShapeGeometry(leafShape, 6);
  leafGeo.rotateX(Math.PI / 2);

  // Crown stems + leaves radiating from pot soil
  const crownStems = [
    [[-0.02, 0.13, 0], [-0.07, 0.2, 0.03], [0.4, 0.7, 0.35], true],
    [[0.02, 0.13, 0], [0.06, 0.21, -0.02], [-0.3, -0.4, -0.35], false],
    [[0, 0.13, 0.02], [0.02, 0.23, 0.06], [0.55, 0.2, 0.15], true],
    [[-0.01, 0.13, -0.02], [-0.05, 0.22, -0.06], [-0.5, 1.1, 0.3], false],
    [[0.03, 0.13, 0.02], [0.09, 0.18, 0.06], [0.7, -0.7, -0.4], true],
    [[-0.03, 0.13, 0.02], [-0.09, 0.17, 0.08], [0.65, 0.9, 0.5], false],
    [[0.01, 0.13, -0.03], [0.04, 0.19, -0.08], [-0.6, 0.2, -0.2], true],
    [[0, 0.13, 0], [-0.01, 0.25, -0.01], [0.15, 0.6, 0.2], false],
    [[0.03, 0.13, 0.01], [0.12, 0.15, 0.04], [0.45, -1.1, -0.65], false],
    [[-0.03, 0.13, 0], [-0.11, 0.16, -0.02], [0.2, 1.4, 0.75], true]
  ];
  for (const [s0, s1, rot, isDark] of crownStems) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(px + s0[0], ch + s0[1], pz + s0[2]),
      new THREE.Vector3(px + (s0[0] + s1[0]) * 0.5, ch + Math.max(s0[1], s1[1]) + 0.015, pz + (s0[2] + s1[2]) * 0.5),
      new THREE.Vector3(px + s1[0], ch + s1[1], pz + s1[2])
    ]);
    g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 6, 0.004, 6, false), stemMat));
    const lf = new THREE.Mesh(leafGeo, isDark ? leafDarkMat : leafMat);
    lf.position.set(px + s1[0], ch + s1[1], pz + s1[2]);
    lf.rotation.set(rot[0], rot[1], rot[2]);
    lf.castShadow = true;
    g.add(lf);
  }
  // Two graceful trailing vines with connected stems draping down the front-right edge of the cistern
  const vines = [
    [
      new THREE.Vector3(px + 0.04, ch + 0.13, pz + 0.05),
      new THREE.Vector3(px + 0.11, ch + 0.11, pz + 0.12),
      new THREE.Vector3(px + 0.16, ch - 0.01, pz + 0.14),
      new THREE.Vector3(px + 0.19, ch - 0.14, pz + 0.138)
    ],
    [
      new THREE.Vector3(px + 0.02, ch + 0.13, pz + 0.06),
      new THREE.Vector3(px + 0.05, ch + 0.08, pz + 0.135),
      new THREE.Vector3(px + 0.06, ch - 0.04, pz + 0.142)
    ]
  ];
  vines.forEach((pts, vi) => {
    const vc = new THREE.CatmullRomCurve3(pts);
    g.add(new THREE.Mesh(new THREE.TubeGeometry(vc, 12, 0.004, 6, false), stemMat));
    for (let t = 0.35; t <= 1.0; t += 0.25) {
      const p = vc.getPoint(Math.min(1, t));
      const lf = new THREE.Mesh(leafGeo, (vi + Math.round(t * 4)) % 2 ? leafDarkMat : leafMat);
      lf.position.copy(p);
      lf.rotation.set(1.15, (t - 0.5) * 0.9, vi ? 0.2 : -0.35);
      lf.scale.setScalar(0.92 - t * 0.12);
      lf.castShadow = true;
      g.add(lf);
    }
  });
}

function buildWalkinShowerGlassGroup(g, sw, sh, sd, mats) {
  // Local origin (0, 0, 0) = NW inner corner of the shower; +X goes East to East wall, +Z goes South
  const glass = getMaterial(mats.glass || 'glass');
  const chrome = getMaterial(mats.chrome || 'chrome');
  const metal = getMaterial('zinc_metal');
  const darkSlot = getMaterial('dark_metal');

  // Frameless clear tempered glass screen on the West side (x = 0, z = 0..sd)
  const pane = new THREE.Mesh(new THREE.BoxGeometry(0.012, sh, sd), glass);
  pane.position.set(0, sh / 2, sd / 2);
  g.add(pane);

  // Subtle vertical chrome U-channel on North wall & thin floor track
  addBox(g, 0.024, sh, 0.02, 0, sh / 2, 0.01, chrome, false);
  addBox(g, 0.018, 0.014, sd, 0, 0.007, sd / 2, metal, false);

  // Top-South corner clamp + horizontal stabilizer bar running East straight to the East wall (x = sw)
  const barY = sh - 0.035;
  const barZ = sd - 0.02;
  addBox(g, 0.032, 0.044, 0.048, 0, barY, barZ, chrome, false);
  addBox(g, sw, 0.02, 0.02, sw / 2, barY, barZ, chrome, true);
  const wallFlange = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.014, 14), chrome);
  wallFlange.rotation.z = Math.PI / 2;
  wallFlange.position.set(sw - 0.007, barY, barZ);
  g.add(wallFlange);

  // Rain shower column mounted on the North wall (z = 0) facing South (+Z)
  const colX = Math.min(sw * 0.4, 0.46);
  const mixerY = Math.min(sh * 0.5, 0.78);
  const riserTopY = Math.max(mixerY + 0.45, sh - 0.08);

  [-0.08, 0.08].forEach(ox => {
    const ros = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.016, 14), chrome);
    ros.rotation.x = Math.PI / 2;
    ros.position.set(colX + ox, mixerY, 0.008);
    g.add(ros);
  });
  const mixerBar = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.25, 16), chrome);
  mixerBar.rotation.z = Math.PI / 2;
  mixerBar.position.set(colX, mixerY, 0.068);
  mixerBar.castShadow = true;
  g.add(mixerBar);

  const riserH = riserTopY - mixerY;
  const riser = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, riserH, 12), chrome);
  riser.position.set(colX, mixerY + riserH / 2, 0.068);
  riser.castShadow = true;
  addBox(g, 0.022, 0.022, 0.072, colX, riserTopY - 0.14, 0.036, chrome, false);
  g.add(riser);

  const armLen = 0.3;
  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, armLen, 12), chrome);
  arm.rotation.x = Math.PI / 2;
  arm.position.set(colX, riserTopY, 0.068 + armLen / 2);
  arm.castShadow = true;
  const headDrop = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.055, 10), chrome);
  headDrop.position.set(colX, riserTopY - 0.028, 0.068 + armLen);
  const rainHead = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.014, 24), chrome);
  rainHead.position.set(colX, riserTopY - 0.055, 0.068 + armLen);
  rainHead.castShadow = true;
  g.add(arm, headDrop, rainHead);

  const wandY = mixerY + 0.34;
  addBox(g, 0.038, 0.044, 0.038, colX, wandY, 0.075, chrome, false);
  const wandHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.011, 0.14, 10), chrome);
  wandHandle.position.set(colX, wandY + 0.03, 0.115);
  wandHandle.rotation.x = 0.35;
  const wandHead = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.036, 0.016, 16), chrome);
  wandHead.position.set(colX, wandY + 0.1, 0.148);
  wandHead.rotation.x = 0.95;
  g.add(wandHandle, wandHead);

  const hoseCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(colX + 0.04, mixerY - 0.018, 0.068),
    new THREE.Vector3(colX + 0.06, mixerY - 0.24, 0.085),
    new THREE.Vector3(colX + 0.02, mixerY - 0.32, 0.105),
    new THREE.Vector3(colX - 0.01, mixerY - 0.14, 0.112),
    new THREE.Vector3(colX, wandY - 0.04, 0.092)
  ]);
  const hose = new THREE.Mesh(new THREE.TubeGeometry(hoseCurve, 18, 0.006, 8, false), chrome);
  g.add(hose);

  // Linear stainless steel floor drain parallel to North wall inside the shower
  const drainLen = Math.max(0.5, sw - 0.18);
  const drainX = sw / 2;
  const drainZ = 0.11;
  addBox(g, drainLen + 0.02, 0.008, 0.072, drainX, 0.004, drainZ, metal, false);
  addBox(g, drainLen - 0.01, 0.009, 0.044, drainX, 0.0045, drainZ, darkSlot, false);
}

function buildVanityDoubleDrawerGroup(g, vw, vh, vd, mats) {
  // Back edge against wall at +vd/2; front faces -Z (North) by default
  const cabMat = getMaterial(mats.cabinet || 'white_cabinet');
  const ceramic = getMaterial(mats.counter || 'ceramic_white');
  const chrome = getMaterial('chrome');
  const grooveMat = getCachedStandardMaterial(0xc8cdd2, { roughness: 0.72 });
  const drainMat = getMaterial('dark_metal');

  const drawerGap = 0.018;
  const drawerH = (vh - drawerGap) / 2;
  addBox(g, vw - 0.01, vh - 0.01, vd - 0.022, 0, vh / 2, 0.011, grooveMat, true);
  addRounded(g, vw, drawerH, 0.024, 0, drawerH / 2, -vd / 2 + 0.012, cabMat, 0.005);
  addRounded(g, vw, drawerH, 0.024, 0, drawerH + drawerGap + drawerH / 2, -vd / 2 + 0.012, cabMat, 0.005);
  addBox(g, 0.018, vh, vd, -vw / 2 + 0.009, vh / 2, 0, cabMat, true);
  addBox(g, 0.018, vh, vd, vw / 2 - 0.009, vh / 2, 0, cabMat, true);

  const topY = vh;
  const topH = 0.036;
  const basinW = vw * 0.6;
  const basinD = vd * 0.62;
  const rimSideW = (vw + 0.016 - basinW) / 2;
  const rimFrontD = 0.065;
  const rimBackD = vd + 0.012 - basinD - rimFrontD;
  addBox(g, basinW + 0.02, 0.016, basinD + 0.02, 0, topY + 0.008, -vd / 2 + rimFrontD + basinD / 2, ceramic, false);
  addBox(g, vw + 0.016, topH, rimFrontD, 0, topY + topH / 2, -vd / 2 - 0.006 + rimFrontD / 2, ceramic, true);
  addBox(g, vw + 0.016, topH, rimBackD, 0, topY + topH / 2, vd / 2 + 0.006 - rimBackD / 2, ceramic, true);
  addBox(g, rimSideW, topH, basinD, -(basinW / 2 + rimSideW / 2), topY + topH / 2, -vd / 2 - 0.006 + rimFrontD + basinD / 2, ceramic, true);
  addBox(g, rimSideW, topH, basinD, basinW / 2 + rimSideW / 2, topY + topH / 2, -vd / 2 - 0.006 + rimFrontD + basinD / 2, ceramic, true);

  const drain = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.006, 16), drainMat);
  drain.position.set(0, topY + 0.018, -vd / 2 + rimFrontD + basinD * 0.56);
  const drainRing = new THREE.Mesh(new THREE.TorusGeometry(0.026, 0.005, 8, 16), chrome);
  drainRing.rotation.x = Math.PI / 2;
  drainRing.position.set(0, topY + 0.02, -vd / 2 + rimFrontD + basinD * 0.56);
  g.add(drain, drainRing);

  const fx = 0;
  const fz = vd / 2 - Math.max(0.055, rimBackD * 0.52);
  const fy = topY + topH;
  addBox(g, 0.036, 0.145, 0.038, fx, fy + 0.072, fz, chrome, true);
  addBox(g, 0.028, 0.016, 0.115, fx, fy + 0.125, fz - 0.058, chrome, true);
  addBox(g, 0.024, 0.012, 0.068, fx, fy + 0.156, fz - 0.022, chrome, false);
}

function buildShower1cEnclosureGroup(g) {
  const ceramic = getMaterial('ceramic_white');
  const trim = getMaterial('white_trim');
  const glass = getMaterial('glass');
  const chrome = getMaterial('chrome');

  const w = 0.84;
  const d = 1.12;
  const trayH = 0.09;
  const wallH = 1.94;

  addRounded(g, w, trayH, d, 0, trayH / 2, 0, ceramic, 0.018);
  const drain = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.01, 16), chrome);
  drain.position.set(0.12, trayH + 0.004, 0);
  drain.receiveShadow = true;
  g.add(drain);

  const fx = -w / 2 + 0.02;
  addBox(g, 0.036, 0.042, d, fx, trayH + wallH, 0, trim, true);
  addBox(g, 0.036, 0.036, d, fx, trayH + 0.018, 0, trim, true);
  addBox(g, 0.038, wallH, 0.042, fx, trayH + wallH / 2, -d / 2 + 0.021, trim, true);
  addBox(g, 0.038, wallH, 0.042, fx, trayH + wallH / 2, d / 2 - 0.021, trim, true);
  addBox(g, 0.032, wallH, 0.032, fx, trayH + wallH / 2, -0.06, trim, true);
  addBox(g, 0.012, wallH - 0.06, d * 0.46, fx, trayH + wallH / 2, 0.25, glass, false);
  addBox(g, 0.012, wallH - 0.06, d * 0.44, fx, trayH + wallH / 2, -0.31, glass, false);
  addRounded(g, 0.045, 0.24, 0.022, fx - 0.028, 1.06, -0.14, trim, 0.008, false, 2);

  addBox(g, 0.24, 0.055, 0.07, 0.08, 1.12, d / 2 - 0.04, chrome, false);
  const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.86, 10), chrome);
  rail.position.set(0.08, 1.66, d / 2 - 0.045);
  rail.receiveShadow = true;
  const head = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.042, 0.035, 16), chrome);
  head.rotation.x = 0.55;
  head.position.set(0.08, 2.02, d / 2 - 0.14);
  head.receiveShadow = true;
  g.add(rail, head);
  addBox(g, 0.18, 0.14, 0.025, 0.26, 2.38, -d / 2 + 0.02, trim, false);
}

function buildCv1cBoilerGroup(g) {
  const bodyMat = getMaterial('ceramic_white');
  const trim = getMaterial('white_trim');
  const chrome = getMaterial('chrome');
  const metal = getMaterial('dark_metal');

  addRounded(g, 0.46, 0.78, 0.34, 0, 1.64, 0, bodyMat, 0.02);
  addBox(g, 0.16, 0.07, 0.014, 0, 1.4, 0.172, metal, false);
  [-0.12, -0.04, 0.04, 0.12].forEach(px => {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.25, 8), chrome);
    pipe.position.set(px, 0.625, -0.04);
    pipe.receiveShadow = true;
    g.add(pipe);
  });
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
}

export function build3D(fx, ctx = {}) {
  const { roomBaseY, baseY, x, z, w, h, d, matKey, mats, p, variant, rotY } = resolveCtx(fx, ctx);
  const g = new THREE.Group();
  const v = variant || 'toilet_wc';

  if (v === 'toilet_wc') {
    buildToiletWCGroup(g);
  } else if (v === 'wc_cistern_wall_unit') {
    buildWcCisternWallUnitGroup(g, w || 0.68, h || 0.92, d || 0.22, mats);
  } else if (v === 'walkin_shower_glass') {
    buildWalkinShowerGlassGroup(g, w || 1.12, h || 1.56, d || 0.78, mats);
  } else if (v === 'vanity_double_drawer') {
    buildVanityDoubleDrawerGroup(g, w || 0.96, h || 0.44, d || 0.44, mats);
  } else if (v === 'built_in_tub') {
    const tw = w || 1.68;
    const th = h || 0.58;
    const td = d || 0.78;
    addBox(g, tw, th, td, 0, th / 2, 0, mats.apron || 'cream_marble_tile_with_border');
    addBox(g, tw - 0.12, 0.06, td - 0.12, 0, th + 0.01, 0, mats.basin || 'ceramic_white');
    addBox(g, 0.24, 0.06, 0.1, 0, 0.92, -td / 2 + 0.05, mats.mixer || 'chrome');
  } else if (v === 'quarter_round_shower') {
    const sw = w || 0.88;
    const sh = h || 0.08;
    const sd = d || 0.88;
    addBox(g, sw, sh, sd, 0, sh / 2, 0, 'ceramic_white');
    const [ax, az] = p.arcCenter || [x + sw / 2, z + sd / 2];
    const r = p.radius ?? 0.88;
    const gh = p.glassHeight ?? 1.92;
    const cyl = new THREE.Mesh(
      new THREE.CylinderGeometry(r, r, gh, 18, 1, true, Math.PI, Math.PI / 2),
      getMaterial('glass')
    );
    cyl.position.set(ax - x, sh + gh / 2 - 0.02, az - z);
    g.add(cyl);
  } else if (v === 'rain_shower_drain') {
    const chromeMat = matKey || 'chrome';
    addBox(g, 0.03, 1.32, 0.03, 0.11, 1.56, 0, chromeMat);
    addBox(g, 0.3, 0.03, 0.03, -0.04, 2.22, 0, chromeMat);
    addBox(g, 0.26, 0.025, 0.26, -0.18, 2.19, 0, chromeMat);
    addBox(g, 0.08, 0.05, 0.26, 0.08, 1.08, 0, chromeMat);
    addBox(g, w || 0.08, h || 0.015, d || 0.72, 0, 0.01, 0, chromeMat, false);
  } else if (v === 'shower_1c_enclosure') {
    buildShower1cEnclosureGroup(g);
  } else if (v === 'beech_vanity_canopy') {
    const cabMat = mats.cabinet || 'beech_wood';
    addBox(g, w || 0.5, h || 0.82, d || 0.94, 0, (h || 0.82) / 2, 0, cabMat);
    addBox(g, 0.5, 0.08, 0.74, -0.01, 0.86, 0, mats.sink || 'ceramic_white');
    addBox(g, 0.05, 0.92, 0.98, 0.22, 1.55, 0, mats.mirror || 'chrome');
    addBox(g, 0.24, 0.08, d || 0.94, 0.12, 2.04, 0, cabMat);
  } else if (v === 'floating_vanity') {
    const vw = w || 0.48;
    const vh = h || 0.52;
    const vd = d || 0.86;
    addRounded(g, vw, vh, vd, 0, vh / 2, 0, mats.cabinet || 'oak_wood', 0.015);
    addBox(g, 0.012, 0.015, vd - 0.02, -vw / 2 - 0.005, vh / 2, 0, mats.trim || 'dark_metal', false);
    addRounded(g, vw + 0.02, 0.09, vd + 0.02, -0.01, vh + 0.045, 0, mats.counter || 'ceramic_white', 0.02);
    const [fxPosX, fxPosZ] = p.faucetPos || [x + 0.14, z];
    buildFaucet(g, fxPosX - x, vh + 0.085, fxPosZ - z, p.faucetRotY ?? Math.PI, p.faucetHeight ?? 0.19);
    addRounded(g, 0.12, 0.44, 0.05, -0.08, 0.21, -vd / 2 - 0.03, mats.towel || 'navy_accent_wall', 0.015);
  } else if (v === 'cv_boiler') {
    const pipeMat = mats.pipe || 'chrome';
    const bw = w || 0.44;
    const bh = h || 0.78;
    const bd = d || 0.34;
    addBox(g, bw, bh, bd, 0, bh / 2, 0, mats.body || 'ceramic_white');
    addBox(g, 0.03, 1.15, 0.03, -0.06, roomBaseY - baseY + 0.62, 0, pipeMat, false);
    addBox(g, 0.03, 1.15, 0.03, 0.06, roomBaseY - baseY + 0.62, 0, pipeMat, false);
  } else if (v === 'cv_1c_boiler') {
    buildCv1cBoilerGroup(g);
  } else if (v === 'stacked_washer_dryer') {
    const bodyMat = mats.body || 'ceramic_white';
    const bezelMat = mats.bezel || 'chrome';
    const drumMat = mats.drum || 'dark_metal';
    const sw = w || 0.6;
    const sd = d || 0.6;
    const unitH = 0.85;
    addRounded(g, sw, unitH, sd, 0, 0.427, 0, bodyMat, 0.025);
    addRounded(g, sw, unitH, sd, 0, 1.287, 0, bodyMat, 0.025);
    [0.46, 1.32].forEach(dy => {
      const bezel = new THREE.Mesh(
        new THREE.TorusGeometry(0.19, 0.022, 10, 24),
        getMaterial(bezelMat)
      );
      bezel.position.set(0, dy, sd / 2 + 0.005);
      g.add(bezel);
      const drum = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.18, 0.024, 20),
        getMaterial(drumMat)
      );
      drum.rotation.x = Math.PI / 2;
      drum.position.set(0, dy, sd / 2);
      g.add(drum);
    });
  }

  g.position.set(x, baseY, z);
  if (rotY) g.rotation.y = rotY;
  return { group: g };
}

export function render2D(fx, tx, ty, scale, svgHelpers) {
  if (fx.plan?.show === 'none') return null;
  const h = resolveSvgHelpers(svgHelpers);
  const v = fx.variant || fx.params?.variant || 'toilet_wc';
  const [px, pz] = fx.plan?.pos || fx.pos || [0, 0];
  const pw = fx.plan?.size?.[0] ?? fx.size?.[0] ?? 0.6;
  const pd = fx.plan?.size?.[1] ?? fx.size?.[2] ?? 0.6;
  const x0 = px - pw / 2;
  const z0 = pz - pd / 2;

  if (v === 'wc_cistern_wall_unit') {
    const cw = pw || 0.68;
    const cd = pd || 0.22;
    const deg = fx.rotY ? Math.round((-fx.rotY * 180) / Math.PI) : 0;
    const rotAttr = deg ? ` transform="rotate(${deg} ${tx(px)} ${ty(pz)})"` : '';
    let out = `<g${rotAttr}>`;
    out += `<rect x="${tx(px - cw / 2)}" y="${ty(pz - cd / 2)}" width="${cw * scale}" height="${cd * scale}" fill="#e7e0d6" stroke="#475569" stroke-width="1.2"/>`;
    out += `<ellipse cx="${tx(px)}" cy="${ty(pz + cd / 2 + 0.24)}" rx="${0.18 * scale}" ry="${0.22 * scale}" fill="#fff" stroke="#475569" stroke-width="1.1"/>`;
    out += '</g>';
    return out;
  }

  if (v === 'walkin_shower_glass') {
    const sw = fx.plan?.size?.[0] ?? fx.size?.[0] ?? 1.12;
    const sd = fx.plan?.size?.[1] ?? fx.size?.[2] ?? 0.78;
    const ox = fx.pos?.[0] ?? px;
    const oz = fx.pos?.[1] ?? pz;
    let out = `<rect x="${tx(ox)}" y="${ty(oz)}" width="${sw * scale}" height="${sd * scale}" fill="rgba(224,242,254,0.35)" stroke="#64748b" stroke-width="1" stroke-dasharray="4 3"/>`;
    out += `<line x1="${tx(ox)}" y1="${ty(oz)}" x2="${tx(ox)}" y2="${ty(oz + sd)}" stroke="#0284c7" stroke-width="2.6"/>`;
    out += `<rect x="${tx(ox + 0.08)}" y="${ty(oz + 0.08)}" width="${Math.max(0.2, sw - 0.16) * scale}" height="${0.06 * scale}" fill="#cbd5e1" stroke="#475569" stroke-width="0.9"/>`;
    return out;
  }

  if (v === 'vanity_double_drawer') {
    const fill = h.sanitizeSvgPaint(fx.plan?.fill, '#f8fafc');
    const stroke = h.sanitizeSvgPaint(fx.plan?.stroke, '#475569');
    let out = `<rect x="${tx(x0)}" y="${ty(z0)}" width="${pw * scale}" height="${pd * scale}" fill="${fill}" stroke="${stroke}" stroke-width="1.2"/>`;
    out += `<rect x="${tx(px - pw * 0.3)}" y="${ty(pz - pd * 0.3)}" width="${pw * 0.6 * scale}" height="${pd * 0.6 * scale}" rx="3" fill="#fff" stroke="#94a3b8" stroke-width="1"/>`;
    return out;
  }

  if (v === 'toilet_wc') {
    const deg = fx.rotY ? Math.round((-fx.rotY * 180) / Math.PI) : 0;
    const rotAttr = deg ? ` transform="rotate(${deg} ${tx(px)} ${ty(pz)})"` : '';
    let out = `<g${rotAttr}>`;
    out += `<rect x="${tx(px - 0.19)}" y="${ty(pz + 0.14)}" width="${0.38 * scale}" height="${0.16 * scale}" rx="2" fill="#fff" stroke="#475569" stroke-width="1.1"/>`;
    out += `<ellipse cx="${tx(px)}" cy="${ty(pz - 0.06)}" rx="${0.18 * scale}" ry="${0.22 * scale}" fill="#fff" stroke="#475569" stroke-width="1.1"/>`;
    out += '</g>';
    return out;
  }

  if (v === 'built_in_tub') {
    const bw = pw || 1.68;
    const bd = pd || 0.78;
    const bx0 = px - bw / 2;
    const bz0 = pz - bd / 2;
    let out = `<rect x="${tx(bx0)}" y="${ty(bz0)}" width="${bw * scale}" height="${bd * scale}" rx="5" fill="#fff" stroke="#64748b" stroke-width="1.3"/>`;
    out += `<rect x="${tx(bx0 + 0.08)}" y="${ty(bz0 + 0.07)}" width="${Math.max(0.1, bw - 0.16) * scale}" height="${Math.max(0.1, bd - 0.14) * scale}" rx="12" fill="none" stroke="#94a3b8" stroke-width="1"/>`;
    out += `<circle cx="${tx(bx0 + 0.23)}" cy="${ty(pz)}" r="2.8" fill="#94a3b8"/>`;
    return out;
  }

  if (v === 'quarter_round_shower') {
    const r = fx.params?.radius || 0.88;
    const [cx, cz] = fx.params?.arcCenter || [px + pw / 2, pz + pd / 2];
    return (
      `<path d="M ${tx(cx)} ${ty(cz - r)} A ${r * scale} ${r * scale} 0 0 0 ${tx(cx - r)} ${ty(cz)} L ${tx(cx)} ${ty(cz)} Z" fill="#fff" stroke="#64748b" stroke-width="1.3"/>` +
      `<circle cx="${tx(cx - r * 0.28)}" cy="${ty(cz - r * 0.35)}" r="2.8" fill="#94a3b8"/>`
    );
  }

  if (v === 'rain_shower_drain') {
    const dw = fx.plan?.size?.[0] ?? fx.size?.[0] ?? 0.08;
    const dd = fx.plan?.size?.[1] ?? fx.size?.[2] ?? 0.72;
    let out = `<rect x="${tx(px - dw / 2)}" y="${ty(pz - dd / 2)}" width="${dw * scale}" height="${dd * scale}" fill="#cbd5e1" stroke="#64748b" stroke-width="0.9"/>`;
    if (fx.plan?.label) {
      out += `<text x="${tx(px - 0.44)}" y="${ty(pz + 0.04)}" text-anchor="middle" font-size="8" fill="#475569">${h.escapeXml(fx.plan.label)}</text>`;
    }
    return out;
  }

  if (v === 'beech_vanity_canopy') {
    let out = `<rect x="${tx(x0)}" y="${ty(z0)}" width="${pw * scale}" height="${pd * scale}" fill="#fff" stroke="#64748b" stroke-width="1.2"/>`;
    out += `<ellipse cx="${tx(px - 0.01)}" cy="${ty(pz)}" rx="${pw * 0.3 * scale}" ry="${pd * 0.22 * scale}" fill="#f8fafc" stroke="#94a3b8" stroke-width="1"/>`;
    return out;
  }

  if (v === 'floating_vanity') {
    const fill = h.sanitizeSvgPaint(fx.plan?.fill, '#fef3c7');
    const stroke = h.sanitizeSvgPaint(fx.plan?.stroke, '#92400e');
    let out = `<rect x="${tx(x0)}" y="${ty(z0)}" width="${pw * scale}" height="${pd * scale}" fill="${fill}" stroke="${stroke}" stroke-width="1.2"/>`;
    out += `<rect x="${tx(x0 + pw * 0.17)}" y="${ty(z0 + pd * 0.17)}" width="${pw * 0.62 * scale}" height="${pd * 0.65 * scale}" rx="4" fill="#fff" stroke="#64748b" stroke-width="1"/>`;
    return out;
  }

  if (v === 'stacked_washer_dryer') {
    const drumR = Math.min(pw, pd) * 0.31;
    let out = `<rect x="${tx(x0)}" y="${ty(z0)}" width="${pw * scale}" height="${pd * scale}" rx="3" fill="#fff" stroke="#475569" stroke-width="1.3"/>`;
    out += `<circle cx="${tx(px)}" cy="${ty(pz)}" r="${drumR * scale}" fill="none" stroke="#94a3b8" stroke-width="1"/>`;
    if (fx.plan?.label) {
      out += `<text x="${tx(px)}" y="${ty(pz) + 3}" text-anchor="middle" font-size="7.5" font-weight="700" fill="#475569">${h.escapeXml(fx.plan.label)}</text>`;
    }
    return out;
  }

  return renderSimplePlanRect(fx, tx, ty, scale, svgHelpers, {
    fill: '#f1f5f9',
    stroke: '#475569',
    label: v === 'cv_boiler' || v === 'cv_1c_boiler' ? 'CV' : undefined,
    defaultW: pw,
    defaultD: pd
  });
}

export function getCollisionBoxes(fx) {
  if (fx.collision === false) return [];
  const v = fx.variant || fx.params?.variant || 'toilet_wc';
  if (v === 'rain_shower_drain') return [];
  if (v === 'cv_boiler' && (fx.yOffset ?? 0) > 1.0 && !fx.params?.hasFloorPipes) return [];
  const [x, z] = fx.pos || [0, 0];
  const [w, , d] = fx.size || [0, 0, 0];
  if (v === 'walkin_shower_glass') {
    const sd = d || 0.78;
    const box = makeRotatedCollisionBox(x, z + sd / 2, 0.06, sd, 0, fx, false);
    return box ? [box] : [];
  }
  if (v === 'wc_cistern_wall_unit') {
    const cw = w || 0.68;
    const cd = d || 0.22;
    const box = makeRotatedCollisionBox(x, z + 0.22, cw, cd + 0.44, fx.rotY ?? 0, fx, false);
    return box ? [box] : [];
  }
  const defaults = {
    toilet_wc: [0.42, 0.66],
    built_in_tub: [1.68, 0.78],
    quarter_round_shower: [0.88, 0.88],
    shower_1c_enclosure: [0.84, 1.12],
    beech_vanity_canopy: [0.5, 0.94],
    floating_vanity: [0.48, 0.86],
    vanity_double_drawer: [0.96, 0.44],
    stacked_washer_dryer: [0.6, 0.6],
    cv_boiler: [0.44, 0.34],
    cv_1c_boiler: [0.46, 0.34]
  };
  const [dw, dd] = defaults[v] || [0.5, 0.5];
  const box = makeRotatedCollisionBox(x, z, w || dw, d || dd, fx.rotY ?? 0, fx, false);
  return box ? [box] : [];
}
