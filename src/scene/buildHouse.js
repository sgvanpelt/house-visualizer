import * as THREE from 'three';
import { getMaterial } from '../materials/proceduralMaterials.js';
import { buildWallMesh } from './wallBuilder.js';
import {
  addRounded,
  addContactShadow,
  buildFaucet,
  buildPottedPlant,
  buildFramedArt,
  buildBarStool,
  buildDeskLamp,
  buildToiletWC,
  buildModernBed,
  buildWickerSofa,
  buildAccentArmchair,
  buildLayZSpa,
  buildFruitBowl,
  buildBottleCluster
} from './furnitureFactory.js';

function addBox(parent, w, h, d, x, y, z, matKey, cast = true) {
  const mat = typeof matKey === 'string' ? getMaterial(matKey) : matKey;
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = cast;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function getFloorMap(house) {
  const map = {};
  for (const f of house.floors) {
    map[f.id] = f;
  }
  return map;
}

/**
 * Create a horizontal floor or ceiling slab for either a rectangular `bounds` room
 * or an L-shaped `polygon` room (from houseData.json).
 */
function createRoomSlab(room, thickness, yCenter, matKey, receiveShadow = true) {
  const mat = getMaterial(matKey);

  if (room.polygon && room.polygon.length >= 3) {
    const shape = new THREE.Shape();
    room.polygon.forEach(([px, pz], idx) => {
      if (idx === 0) shape.moveTo(px, -pz);
      else shape.lineTo(px, -pz);
    });
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
    // Normalize UV scale so plank/tile textures match BoxGeometry rooms
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, uv.getX(i) / 3.4, uv.getY(i) / 3.4);
    }
    uv.needsUpdate = true;

    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = yCenter - thickness / 2;
    mesh.receiveShadow = receiveShadow;
    return mesh;
  }

  const { x1, z1, x2, z2 } = room.bounds;
  const rw = x2 - x1;
  const rd = z2 - z1;
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(rw, thickness, rd), mat);
  mesh.position.set((x1 + x2) / 2, yCenter, (z1 + z2) / 2);
  mesh.receiveShadow = receiveShadow;
  return mesh;
}

function getRoomCenter(room) {
  if (room.labelPos) return room.labelPos;
  if (room.bounds) {
    return [(room.bounds.x1 + room.bounds.x2) / 2, (room.bounds.z1 + room.bounds.z2) / 2];
  }
  const pts = room.polygon || [[0, 0]];
  const sx = pts.reduce((a, p) => a + p[0], 0) / pts.length;
  const sz = pts.reduce((a, p) => a + p[1], 0) / pts.length;
  return [sx, sz];
}

function buildStairsAndFixtures(layers, house, preset) {
  const floors = getFloorMap(house);
  const y0 = floors['0F'].elevation;
  const y1 = floors['1F'].elevation;
  const h1 = floors['1F'].ceilingHeight;
  const y2 = floors['2F'].elevation;
  const h2 = floors['2F'].ceilingHeight;

  const overrides = house.renovationPresets?.[preset]?.roomOverrides || {};
  const bathFixtures = new Set(overrides['1.04']?.fixtures || []);
  const hall2Fixtures = new Set(overrides['1.07']?.fixtures || []);
  const steps2Mat = overrides['1.07']?.sunroomStepsMaterial || 'beech_wood';

  // --- 0F Entry Stair & Meterkast ---
  const fix0 = layers['0F'].fixtures;
  const furn0 = layers['0F'].furniture;

  const stair0 = house.stairs?.find(s => s.id === 'stair_0f_to_1f');
  const steps0 = stair0?.steps || 13;
  const rise0 = (y1 - y0) / steps0;
  const sx0 = stair0?.start?.x ?? 1.72;
  const ex0 = stair0?.end?.x ?? 3.92;
  const sz0 = stair0?.start?.z ?? 0.7;
  const sw0 = stair0?.width ?? 0.86;
  for (let i = 0; i < steps0; i++) {
    const t = i / Math.max(1, steps0 - 1);
    const sx = sx0 + t * (ex0 - sx0);
    const sy = y0 + (i + 0.5) * rise0;
    addBox(fix0, 0.19, rise0, sw0, sx, sy, sz0, stair0?.material || 'ribbed_beige_carpet');
  }
  // Top landing step behind 1.02 flush white street-stair door (x=3.92..4.18)
  addBox(fix0, 0.26, 0.12, 0.96, 4.05, y1 - 0.06, sz0, 'hallway_vinyl_beige');
  // Meterkast (MK) utility cupboard on North wall right inside West street door + entry mat
  addBox(furn0, 0.78, 2.08, 0.34, 0.76, y0 + 1.04, 0.36, 'white_trim');
  addBox(fix0, 0.58, 0.015, 0.74, 0.58, y0 + 0.01, 0.76, 'entry_mat_tile', false);

  // --- 1F Fixtures & Furniture ---
  const fix1 = layers['1F'].fixtures;
  const furn1 = layers['1F'].furniture;
  const ceil1 = layers['1F'].ceilings;

  // 1.02 Clean 14-step quarter-turn winder staircase climbing UP to 2F (beige carpet in Current, dark wood in Desired)
  const totalSteps1 = 14;
  const rise1 = (y2 - y1) / totalSteps1;
  const stair1MatKey =
    overrides['1.02']?.stairsMaterial ||
    house.stairs?.find(s => s.id === 'stair_1f_to_2f')?.material ||
    'ribbed_beige_carpet';
  const carpetMat = getMaterial(stair1MatKey);

  // Steps 0..6: straight North run along West side (x=2.19..3.01, z=1.40 -> 0.68)
  for (let i = 0; i < 7; i++) {
    const sz = 1.4 - i * 0.12;
    addBox(fix1, 0.82, rise1, 0.13, 2.6, y1 + (i + 0.5) * rise1, sz, carpetMat);
  }

  // Steps 7..9: exact triangular/quad winder wedges inside NW corner [2.19..3.01] x [0.19..0.62]
  const winderPolys = [
    [[3.01, 0.62], [2.19, 0.62], [2.19, 0.34]],
    [[3.01, 0.62], [2.19, 0.34], [2.19, 0.19], [2.6, 0.19]],
    [[3.01, 0.62], [2.6, 0.19], [3.01, 0.19]]
  ];
  winderPolys.forEach((pts, idx) => {
    const stepIdx = 7 + idx;
    const s = new THREE.Shape();
    pts.forEach(([px, pz], k) => {
      if (k === 0) s.moveTo(px, -pz);
      else s.lineTo(px, -pz);
    });
    s.closePath();
    const geo = new THREE.ExtrudeGeometry(s, { depth: rise1, bevelEnabled: false });
    const mesh = new THREE.Mesh(geo, carpetMat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = y1 + stepIdx * rise1;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    fix1.add(mesh);
  });

  // Steps 10..13: straight East top run along North wall (z=0.19..1.01, x=3.14 -> 3.92) arriving at 2F stairwell opening
  for (let j = 0; j < 4; j++) {
    const stepIdx = 10 + j;
    const sx = 3.14 + j * 0.26;
    addBox(fix1, 0.27, rise1, 0.82, sx, y1 + (stepIdx + 0.5) * rise1, 0.6, carpetMat);
  }
  // White newel post, sloped handrail & solid white stair-side cheek panel meeting the diagonal 0F door wall at (x=3.04, z=1.18)
  addBox(fix1, 0.08, 1.06, 0.08, 3.04, y1 + 0.53, 1.44, 'white_trim');
  addBox(fix1, 0.08, 1.56, 0.26, 3.04, y1 + 0.78, 1.31, 'white_trim');
  const rail = addBox(fix1, 0.05, 0.05, 0.62, 3.04, y1 + 1.24, 1.22, 'white_trim');
  rail.rotation.x = 0.68;

  // Fill behind diagonal 0F entry door (x=3.04..4.20, z=0.18..1.48): top landing + descending carpeted stairs toward 0F
  // Closed triangular/rectangular landing behind the diagonal door (east side x=3.74..4.16)
  const landingShape = new THREE.Shape();
  landingShape.moveTo(3.74, -0.2);
  landingShape.lineTo(4.16, -0.2);
  landingShape.lineTo(4.16, -1.44);
  landingShape.lineTo(3.74, -1.33);
  landingShape.closePath();
  const landingGeo = new THREE.ExtrudeGeometry(landingShape, { depth: 0.14, bevelEnabled: false });
  const landingMesh = new THREE.Mesh(landingGeo, getMaterial('ribbed_beige_carpet'));
  landingMesh.rotation.x = -Math.PI / 2;
  landingMesh.position.y = y1 - 0.142;
  landingMesh.receiveShadow = true;
  fix1.add(landingMesh);

  // Descending carpeted steps going West (-X) down toward 0F so 1F-only 3D view clearly shows the staircase down
  const downSteps = 5;
  for (let i = 0; i < downSteps; i++) {
    const sx = 3.65 - i * 0.175;
    const stepTop = y1 - (i + 1) * rise0;
    const stepH = rise0;
    addBox(fix1, 0.185, stepH, 0.85, sx, stepTop + stepH / 2 - 0.002, 0.7, 'ribbed_beige_carpet');
  }
  // Enclosed stairwell side ledges & stairwell base beneath descending steps (eliminates white void in 1F 3D view)
  addBox(fix1, 0.72, 0.14, 0.09, 3.4, y1 - 0.072, 0.23, 'white_plaster', false);
  const southLedgeShape = new THREE.Shape();
  southLedgeShape.moveTo(3.04, -1.13);
  southLedgeShape.lineTo(3.76, -1.13);
  southLedgeShape.lineTo(3.76, -1.35);
  southLedgeShape.lineTo(3.04, -1.16);
  southLedgeShape.closePath();
  const southLedgeGeo = new THREE.ExtrudeGeometry(southLedgeShape, { depth: 0.14, bevelEnabled: false });
  const southLedge = new THREE.Mesh(southLedgeGeo, getMaterial('white_plaster'));
  southLedge.rotation.x = -Math.PI / 2;
  southLedge.position.y = y1 - 0.142;
  fix1.add(southLedge);
  // Dark stairwell base floor below descending steps (spans cleanly under stairwell with zero white gap)
  addBox(fix1, 1.94, 0.08, 1.0, 3.19, y1 - downSteps * rise0 - 0.05, 0.7, 'entry_mat_tile', false);

  // Solid structural infill behind compact 1.03 Toilet (z=3.56..4.17) — both presets
  addBox(fix1, 0.88, h1 - 0.004, 0.6, 3.72, y1 + (h1 - 0.004) / 2, 3.89, 'white_plaster', false);

  if (preset === 'current') {
    // Current: solid L-shaped wall block between 1.02 SW niche and 1.05 wine-fridge alcove
    addBox(fix1, 1.06, h1 - 0.004, 0.66, 2.7, y1 + (h1 - 0.004) / 2, 3.53, 'white_plaster', false);
    addBox(fix1, 0.29, h1 - 0.004, 0.39, 2.315, y1 + (h1 - 0.004) / 2, 4.035, 'white_plaster', false);

    // 1.02 SW 4-cubby wicker cabinet + ornate gold-framed mirror (against z=3.18 niche wall) + dark W-E runner mat
    addBox(furn1, 0.72, 0.72, 0.34, 2.7, y1 + 0.362, 2.94, 'white_trim');
    addBox(furn1, 0.28, 0.28, 0.3, 2.53, y1 + 0.2, 2.9, 'wicker');
    addBox(furn1, 0.28, 0.28, 0.3, 2.87, y1 + 0.2, 2.9, 'wicker');
    addBox(furn1, 0.28, 0.28, 0.3, 2.53, y1 + 0.52, 2.9, 'wicker');
    addBox(furn1, 0.28, 0.28, 0.3, 2.87, y1 + 0.52, 2.9, 'wicker');
    addBox(furn1, 0.62, 0.86, 0.04, 2.7, y1 + 1.48, 3.11, 'gold_frame');
    addBox(furn1, 0.52, 0.76, 0.05, 2.7, y1 + 1.48, 3.1, 'chrome');
    addBox(furn1, 1.18, 0.015, 0.56, 3.34, y1 + 0.01, 1.98, 'entry_mat_tile', false);
  } else {
    // Desired: left solid structural pier (x=2.15..2.48, z=3.18..4.25) + open frameless walkthrough passage (x=2.48..3.25)
    addBox(fix1, 0.29, h1 - 0.004, 1.03, 2.315, y1 + (h1 - 0.004) / 2, 3.715, 'white_plaster', false);
    // Continuous dark wood laminate floor slab bridging the newly opened South passage into 1.02 Hallway
    addBox(layers['1F'].floors, 0.77, 0.14, 0.7, 2.865, y1 - 0.07, 3.53, 'dark_wood_laminate', false);
    // Full-depth white plastered ceiling header/soffit over the entire new passage (y=2.04..h1, z=3.18..4.25)
    const passHeaderH = Math.max(0.2, h1 - 2.044);
    addBox(fix1, 0.82, passHeaderH, 1.14, 2.865, y1 + 2.04 + passHeaderH / 2, 3.715, 'white_plaster', false);
  }
  // Light switch beside 1.03 Toilet door
  addBox(fix1, 0.08, 0.12, 0.02, 3.24, y1 + 1.18, 2.4, 'white_trim', false);

  // 1.03 Toilet WC (sculpted rounded ceramic bowl, lid, slim cistern, chrome flush plate)
  buildToiletWC(furn1, 3.72, y1, 3.22, 0);

  // 1.05 Living Room: continuous white sill/radiator boxing + heating pipes + recessed wine-fridge alcove top fill + 2 steps up to Bar Lounge
  addBox(fix1, 0.28, 0.64, 5.95, 0.32, y1 + 0.322, 3.18, 'white_trim');
  [1.75, 3.15, 4.55].forEach(pz => {
    addBox(fix1, 0.03, h1, 0.03, 0.24, y1 + h1 / 2, pz, 'white_trim', false);
  });
  if (preset === 'current') {
    // Narrow black bookcase in 1.05 Living North between Bar Lounge steps and hallway door (Current)
    addBox(furn1, 0.24, 1.78, 0.78, 1.97, y1 + 0.892, 1.02, 'dark_metal');
    // Full-depth solid wall cap above the recessed wine-fridge alcove (Current)
    const alcoveCapH = Math.max(0.2, h1 - 2.024);
    addBox(fix1, 0.82, alcoveCapH, 0.44, 2.865, y1 + 2.02 + alcoveCapH / 2, 4.08, 'white_plaster', false);
  }
  // Recessed white closet/door alcove with raised step on South wall of 1.05 (IMG_105_kitchen_entry_alcove.jpg)
  addBox(fix1, 0.92, 0.12, 0.24, 2.52, y1 + 0.062, 6.1, 'dark_wood_laminate');
  addBox(fix1, 0.82, 2.04, 0.06, 2.52, y1 + 1.12, 6.18, 'white_trim');
  // 2 dark steps up into North Bar Lounge
  addBox(fix1, 0.96, 0.17, 0.28, 1.15, y1 + 0.087, 0.34, 'dark_wood_laminate');
  addBox(fix1, 0.96, 0.34, 0.26, 1.15, y1 + 0.172, 0.14, 'dark_wood_laminate');

  // 1.05 Ceiling Fan + 3-spot linear rail + Lounge sofa + Wine fridge, Wine rack, Display cabinet + Bar Lounge counter
  const fanY = y1 + h1 - 0.22;
  addBox(ceil1, 0.06, 0.22, 0.06, 1.45, fanY + 0.1, 5.1, 'white_trim', false);
  addBox(ceil1, 1.15, 0.02, 0.14, 1.45, fanY, 5.1, 'white_trim', false);
  addBox(ceil1, 0.14, 0.02, 1.15, 1.45, fanY, 5.1, 'white_trim', false);
  // 3-spot linear ceiling light in North window corridor
  addBox(ceil1, 0.08, 0.04, 0.72, 1.15, y1 + h1 - 0.04, 2.15, 'chrome', false);

  // 1.05 Living Room: couch removed per user request; subtle potted plant & framed art instead
  buildPottedPlant(furn1, 0.62, y1, 5.78, 1.35, 'ceramic_white');
  buildFramedArt(furn1, 1.32, y1 + 1.56, 6.19, Math.PI, 0.88, 0.64, 'sunset_art', 'oak_wood');
  // Wine fridge, wine rack & glass display cabinet (Current only; clean open kitchen entrance in Desired)
  if (preset === 'current') {
    addBox(furn1, 0.56, 1.62, 0.34, 2.86, y1 + 0.812, 4.08, 'dark_metal');
    addBox(furn1, 0.3, 0.84, 0.42, 3.58, y1 + 0.422, 4.54, 'dark_metal');
    addBox(furn1, 0.4, 1.78, 0.48, 3.52, y1 + 0.892, 5.95, 'oak_wood');
  }
  // 1.05b Enclosed Outdoor Bar Lounge (+34cm): custom roof (green pub canopy + weatherproof dark top),
  // East timber deck strip, PVC threshold sill, center oil-drum pub table + 3 sheepskin stools,
  // West bar cabinet + TV + mini wine fridge, North dartboard + scoreboard + bottle shelf + PA speaker
  const barY = y1 + 0.34;
  // East wood decking edge alongside green sports turf + solid timber sill under East PVC strip curtain
  addBox(fix1, 0.36, 0.012, 1.52, 1.9, barY + 0.006, -0.78, 'oak_wood', false);
  addBox(fix1, 0.14, 0.34, 0.96, 2.15, y1 + 0.17, -0.47, 'dark_timber_plank');
  // South brick wall clock (West of green door) + round outdoor bulkhead light (East of green door)
  const barClock = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.14, 0.035, 18),
    getMaterial('ceramic_white')
  );
  barClock.rotation.x = Math.PI / 2;
  barClock.position.set(0.42, barY + 1.62, -0.03);
  fix1.add(barClock);
  const barLamp = new THREE.Mesh(
    new THREE.CylinderGeometry(0.1, 0.1, 0.05, 16),
    getMaterial('led_warm')
  );
  barLamp.rotation.x = Math.PI / 2;
  barLamp.position.set(1.74, barY + 1.68, -0.035);
  fix1.add(barLamp);
  // Bar Lounge custom ceiling/roof at y1 + 2.55 (green pub canopy underside + dark flat roof cap)
  addBox(ceil1, 1.92, 0.03, 1.54, 1.12, y1 + 2.53, -0.78, 'canopy_green', false);
  addBox(ceil1, 2.18, 0.08, 1.8, 1.12, y1 + 2.59, -0.76, 'roof_dark', false);

  // Center black oil-drum standing pub table with silver tray top
  const drumCyl = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.28, 0.88, 22),
    getMaterial('dark_metal')
  );
  drumCyl.position.set(1.18, barY + 0.442, -0.78);
  drumCyl.castShadow = true;
  furn1.add(drumCyl);
  const drumTray = new THREE.Mesh(
    new THREE.CylinderGeometry(0.27, 0.27, 0.02, 22),
    getMaterial('chrome')
  );
  drumTray.position.set(1.18, barY + 0.89, -0.78);
  furn1.add(drumTray);
  addContactShadow(furn1, 1.18, barY, -0.78, 0.78, 0.78, 0.88);

  // 3 wooden pub bar stools with rounded fluffy white & dusty-pink sheepskin seats + footrest rings
  buildBarStool(furn1, 0.9, barY, -0.42, 'cushion_cream', 'oak_wood', 0.62, 0.18, 0.13);
  buildBarStool(furn1, 1.46, barY, -0.42, 'stool_pink', 'oak_wood', 0.62, 0.18, 0.13);
  buildBarStool(furn1, 1.18, barY, -1.16, 'cushion_cream', 'oak_wood', 0.62, 0.18, 0.13);

  // West wall: mini glass-door wine fridge on stand (SW) + dark wood bar sideboard + flat-screen TV + liquor shelves + bottles
  addRounded(furn1, 0.4, 0.56, 0.42, 0.36, barY + 0.282, -0.24, 'dark_wood_laminate', 0.015);
  addRounded(furn1, 0.4, 0.72, 0.42, 0.36, barY + 0.922, -0.24, 'chrome', 0.015);
  addBox(furn1, 0.03, 0.6, 0.34, 0.565, barY + 0.922, -0.24, 'dark_metal', false);
  addRounded(furn1, 0.42, 0.82, 1.04, 0.37, barY + 0.412, -1.0, 'dark_wood_laminate', 0.015);
  addRounded(furn1, 0.05, 0.44, 0.72, 0.26, barY + 1.06, -0.88, 'dark_metal', 0.012);
  addBox(furn1, 0.2, 0.03, 1.02, 0.26, barY + 1.48, -1.0, 'dark_wood_laminate', false);
  addBox(furn1, 0.2, 0.03, 1.02, 0.26, barY + 1.82, -1.0, 'dark_wood_laminate', false);
  const westBottles1 = buildBottleCluster(furn1, 0.28, barY + 1.495, -1.0, 0.88, 7);
  westBottles1.rotation.y = Math.PI / 2;
  const westBottles2 = buildBottleCluster(furn1, 0.28, barY + 1.835, -1.0, 0.88, 6);
  westBottles2.rotation.y = Math.PI / 2;

  // North wall: liquor bottle shelf + colored bottles + bristle dartboard + scoreboard + NE PA speaker
  addBox(furn1, 1.18, 0.04, 0.18, 1.16, barY + 0.98, -1.45, 'oak_wood', false);
  buildBottleCluster(furn1, 1.16, barY + 1.0, -1.45, 1.06, 9);
  const surround = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 0.32, 0.03, 24),
    getMaterial('dark_metal')
  );
  surround.rotation.x = Math.PI / 2;
  surround.position.set(1.4, barY + 1.48, -1.53);
  furn1.add(surround);
  const board = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.24, 0.04, 24),
    getMaterial('dartboard')
  );
  board.rotation.x = Math.PI / 2;
  board.position.set(1.4, barY + 1.48, -1.515);
  furn1.add(board);
  addBox(furn1, 0.28, 0.42, 0.02, 0.88, barY + 1.44, -1.535, 'dark_metal', false);
  addBox(furn1, 0.34, 0.5, 0.28, 1.84, barY + 0.252, -1.36, 'dark_metal');

  // 1.06 Kitchen (Current: East white counters; Desired: Open navy + oak kitchen with peninsula breakfast bar)
  if (preset === 'current') {
    addBox(furn1, 0.6, 0.9, 1.8, 5.7, y1 + 0.452, 5.26, 'white_trim');
    addBox(furn1, 0.36, 0.72, 1.8, 5.82, y1 + 1.88, 5.26, 'white_trim');
  } else {
    // Peninsula breakfast bar protruding North from South wall at open kitchen cutout (x=4.05, z=5.06..6.18)
    addRounded(furn1, 0.58, 0.88, 1.12, 4.08, y1 + 0.442, 5.64, 'oak_wood', 0.015);
    addContactShadow(furn1, 4.08, y1, 5.64, 0.84, 1.32, 0.72);
    addRounded(furn1, 0.66, 0.045, 1.18, 4.06, y1 + 0.9, 5.64, 'ceramic_white', 0.012);
    // Decorative wood cutting board & fruit bowl on peninsula counter
    addRounded(furn1, 0.28, 0.02, 0.38, 4.08, y1 + 0.935, 5.34, 'beech_wood', 0.008, false);
    buildFruitBowl(furn1, 4.06, y1 + 0.922, 5.86);
    // 2 sculpted bar stools with tapered splayed legs + footrest rings on West (Living) side of peninsula
    buildBarStool(furn1, 3.6, y1, 5.36, 'oak_wood', 'dark_metal', 0.66, 0.175, 0.048);
    buildBarStool(furn1, 3.6, y1, 5.9, 'oak_wood', 'dark_metal', 0.66, 0.175, 0.048);
    // South wall counter run (recessed sink + curved chrome faucet + induction cooktop)
    addRounded(furn1, 1.18, 0.88, 0.58, 4.94, y1 + 0.442, 5.9, 'navy_accent_wall', 0.012);
    addRounded(furn1, 1.22, 0.045, 0.62, 4.94, y1 + 0.9, 5.9, 'ceramic_white', 0.012);
    // Undermount dark sink basin + curved gooseneck chrome faucet
    addBox(furn1, 0.44, 0.012, 0.34, 4.56, y1 + 0.926, 5.88, 'dark_metal', false);
    buildFaucet(furn1, 4.56, y1 + 0.922, 6.08, Math.PI / 2, 0.25);
    // Induction cooktop glass plate
    addRounded(furn1, 0.54, 0.016, 0.42, 5.1, y1 + 0.926, 5.9, 'dark_metal', 0.006, false);
    // Upper navy/oak cabinets along South wall + warm under-cabinet LED strip
    addRounded(furn1, 0.86, 0.72, 0.38, 4.46, y1 + 1.84, 6.0, 'oak_wood', 0.012);
    addRounded(furn1, 0.82, 0.68, 0.04, 4.46, y1 + 1.84, 5.8, 'navy_accent_wall', 0.008, false);
    addBox(furn1, 0.82, 0.015, 0.04, 4.46, y1 + 1.475, 5.96, 'led_warm', false);
    const underCabLight = new THREE.PointLight(0xffdfb0, 1.35, 3.2, 1.8);
    underCabLight.position.set(4.46, y1 + 1.4, 5.88);
    layers['1F'].lights.add(underCabLight);
    addRounded(furn1, 0.5, 0.72, 0.34, 5.18, y1 + 1.98, 6.02, 'dark_metal', 0.02); // angled black range hood
    // East back wall: tall built-in navy fridge tower (NE) + oak open coffee shelving (center) + tall navy oven tower (SE)
    addRounded(furn1, 0.6, 2.18, 0.58, 5.7, y1 + 1.092, 4.65, 'navy_accent_wall', 0.014);
    addRounded(furn1, 0.58, 0.88, 0.62, 5.71, y1 + 0.442, 5.26, 'navy_accent_wall', 0.014);
    addRounded(furn1, 0.6, 0.04, 0.64, 5.7, y1 + 0.9, 5.26, 'ceramic_white', 0.01);
    addBox(furn1, 0.28, 0.04, 0.6, 5.84, y1 + 1.4, 5.26, 'oak_wood', false);
    addBox(furn1, 0.28, 0.04, 0.6, 5.84, y1 + 1.76, 5.26, 'oak_wood', false);
    addRounded(furn1, 0.6, 2.18, 0.58, 5.7, y1 + 1.092, 5.87, 'navy_accent_wall', 0.014);
    addRounded(furn1, 0.035, 0.48, 0.48, 5.39, y1 + 1.32, 5.87, 'dark_metal', 0.01, false);
    addBox(furn1, 0.04, 0.02, 0.38, 5.38, y1 + 1.54, 5.87, 'chrome', false);
  }

  // === 1.04 BATHROOM: CV BOILER (SW CORNER IN CURRENT) + PRESET FIXTURES ===
  if (preset === 'current') {
    addBox(fix1, 0.44, 0.72, 0.32, 4.5, y1 + 1.56, 3.98, 'ceramic_white');
    addBox(fix1, 0.03, 1.15, 0.03, 4.44, y1 + 0.62, 3.98, 'chrome', false);
    addBox(fix1, 0.03, 1.15, 0.03, 4.56, y1 + 0.62, 3.98, 'chrome', false);
  }
  if (bathFixtures.has('builtin_tub_north')) {
    addBox(fix1, 1.78, 0.56, 0.82, 5.11, y1 + 0.28, 0.6, 'cream_marble_tile_with_border');
    addBox(fix1, 1.66, 0.06, 0.7, 5.11, y1 + 0.57, 0.6, 'ceramic_white');
    // Chrome thermostatic mixer + handheld shower bar
    addBox(fix1, 0.24, 0.06, 0.1, 5.11, y1 + 0.92, 0.24, 'chrome');
  }
  if (bathFixtures.has('white_ladder_radiator_ne')) {
    addBox(fix1, 0.08, 1.55, 0.55, 5.95, y1 + 1.48, 1.25, 'ceramic_white');
  }
  if (bathFixtures.has('beech_vanity_canopy_east')) {
    addBox(furn1, 0.48, 0.84, 1.05, 5.76, y1 + 0.42, 2.28, 'beech_wood');
    addBox(furn1, 0.5, 0.08, 0.74, 5.75, y1 + 0.86, 2.28, 'ceramic_white');
    addBox(furn1, 0.05, 0.92, 0.98, 5.98, y1 + 1.55, 2.28, 'chrome');
    addBox(furn1, 0.24, 0.08, 1.05, 5.88, y1 + 2.04, 2.28, 'beech_wood');
  }
  if (bathFixtures.has('quarter_round_shower_se')) {
    addBox(fix1, 0.92, 0.14, 0.92, 5.54, y1 + 0.07, 3.7, 'ceramic_white');
    const cyl = new THREE.Mesh(
      new THREE.CylinderGeometry(0.88, 0.88, 1.92, 18, 1, true, Math.PI, Math.PI / 2),
      getMaterial('glass')
    );
    cyl.position.set(6.0, y1 + 1.08, 4.16);
    fix1.add(cyl);
  }
  if (bathFixtures.has('printed_curtain_alcove_sw')) {
    addBox(furn1, 0.58, 2.1, 0.04, 4.56, y1 + 1.052, 3.7, 'curtain_fabric');
  }
  if (bathFixtures.has('beech_glass_cabinet_west')) {
    addBox(furn1, 0.36, 1.65, 0.56, 4.42, y1 + 0.822, 3.12, 'beech_wood');
  }
  if (bathFixtures.has('bamboo_shelf_west')) {
    addBox(furn1, 0.32, 0.95, 0.36, 4.4, y1 + 0.477, 2.6, 'oak_wood');
  }

  // DESIRED 1.04 Bathroom fixtures (IMG_5159 looking East & IMG_5165 looking West)
  if (bathFixtures.has('walkin_shower_partition_wall')) {
    // Full-height concrete partition running East->West at z=3.06 (separating SE walk-in shower from vanity)
    addBox(fix1, 1.12, h1 - 0.004, 0.14, 5.45, y1 + h1 / 2, 3.06, 'large_warm_grey_concrete_tile');
  }
  if (bathFixtures.has('white_ladder_radiator_on_partition')) {
    // White vertical ladder towel radiator on North (vanity-facing) side of shower partition
    addBox(fix1, 0.54, 1.56, 0.06, 5.36, y1 + 1.25, 2.95, 'ceramic_white');
  }
  if (bathFixtures.has('rain_shower_linear_drain')) {
    // Rain showerhead + handheld wand + mixer mounted on East wall in SE shower bay, projecting West
    addBox(fix1, 0.03, 1.32, 0.03, 5.95, y1 + 1.56, 3.6, 'chrome');
    addBox(fix1, 0.3, 0.03, 0.03, 5.8, y1 + 2.22, 3.6, 'chrome');
    addBox(fix1, 0.26, 0.025, 0.26, 5.66, y1 + 2.19, 3.6, 'chrome');
    addBox(fix1, 0.08, 0.05, 0.26, 5.92, y1 + 1.08, 3.6, 'chrome');
    // Linear stainless floor drain along East floor edge inside walk-in shower
    addBox(fix1, 0.06, 0.015, 0.78, 5.84, y1 + 0.01, 3.6, 'chrome', false);
  }
  if (bathFixtures.has('floating_oak_vanity_2drawer')) {
    // Floating 2-drawer oak vanity on East wall facing West (directly opposite West entrance door at z=1.54..2.38)
    addRounded(fix1, 0.46, 0.5, 0.92, 5.76, y1 + 0.62, 1.96, 'oak_wood', 0.015);
    addBox(fix1, 0.012, 0.015, 0.9, 5.525, y1 + 0.62, 1.96, 'dark_metal', false);
    addRounded(fix1, 0.48, 0.09, 0.94, 5.75, y1 + 0.915, 1.96, 'ceramic_white', 0.02);
    buildFaucet(fix1, 5.9, y1 + 0.955, 1.96, Math.PI, 0.19);
    addRounded(fix1, 0.12, 0.44, 0.05, 5.68, y1 + 0.58, 1.47, 'navy_accent_wall', 0.015);
  }
  if (bathFixtures.has('backlit_led_mirror_vertical_bars')) {
    // Backlit LED mirror with vertical light bars on East wall above vanity
    addRounded(fix1, 0.04, 0.68, 0.9, 5.99, y1 + 1.54, 1.96, 'chrome', 0.01);
    addBox(fix1, 0.025, 0.56, 0.035, 5.965, y1 + 1.54, 1.57, 'led_warm', false);
    addBox(fix1, 0.025, 0.56, 0.035, 5.965, y1 + 1.54, 2.35, 'led_warm', false);
  }
  if (bathFixtures.has('stacked_washer_dryer_left')) {
    // Stacked white front-loading washer & dryer in NE corner, front-loading doors facing South (+Z)
    addRounded(furn1, 0.62, 0.85, 0.62, 5.66, y1 + 0.427, 0.56, 'ceramic_white', 0.025);
    addRounded(furn1, 0.62, 0.85, 0.62, 5.66, y1 + 1.287, 0.56, 'ceramic_white', 0.025);
    [y1 + 0.46, y1 + 1.32].forEach(dy => {
      const bezel = new THREE.Mesh(
        new THREE.TorusGeometry(0.19, 0.022, 10, 24),
        getMaterial('chrome')
      );
      bezel.position.set(5.66, dy, 0.875);
      furn1.add(bezel);
      const drum = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.18, 0.024, 20),
        getMaterial('dark_metal')
      );
      drum.rotation.x = Math.PI / 2;
      drum.position.set(5.66, dy, 0.87);
      furn1.add(drum);
    });
  }
  if (bathFixtures.has('oak_open_shelf_and_upper_cabinet_left')) {
    // Oak open-shelf base cabinet & 2-door wall upper cabinet along North wall beneath Desired high window
    addBox(furn1, 0.96, 0.84, 0.44, 4.78, y1 + 0.422, 0.44, 'oak_wood');
    addBox(furn1, 0.96, 0.58, 0.34, 4.78, y1 + 1.5, 0.38, 'oak_wood');
    addBox(furn1, 0.015, 0.54, 0.015, 4.78, y1 + 1.5, 0.555, 'dark_metal', false);
  }

  // --- 2F Fixtures & Furniture ---
  const fix2 = layers['2F'].fixtures;
  const furn2 = layers['2F'].furniture;
  const ceil2 = layers['2F'].ceilings;

  // 1.07 North Stairwell ceiling slab (covers open stairwell z=0.18..1.22) + flush round ceiling light
  addBox(ceil2, 2.05, 0.08, 1.04, 3.175, y2 + h2 + 0.04, 0.7, 'white_plaster', false);
  const ceilLamp = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.14, 0.05, 20),
    getMaterial('led_warm')
  );
  ceilLamp.position.set(3.25, y2 + h2 - 0.025, 1.05);
  ceil2.add(ceilLamp);

  // 1.07 Open Stairwell descending Westward down to 1F (x=2.15..4.20, z=0.18..1.22)
  const down2Steps = 7;
  const rise2Down = (y2 - y1) / 13;
  for (let i = 0; i < down2Steps; i++) {
    const sx = 3.96 - i * 0.22;
    const stepTop = y2 - (i + 1) * rise2Down;
    addBox(fix2, 0.24, rise2Down, 0.96, sx, stepTop + rise2Down / 2 - 0.002, 0.69, 'ribbed_beige_carpet');
  }
  // Curved/sloped white handrail along North stairwell wall (z=0.22) descending down to 1F
  const northRail = addBox(fix2, 1.38, 0.045, 0.05, 3.45, y2 + 0.18, 0.23, 'white_trim', false);
  northRail.rotation.z = 0.54;
  // Enclosed stairwell side walls & dark base beneath y2 (flush to y2+0.005 on North wall to seal exterior brick spandrel)
  const wellDepth = down2Steps * rise2Down + 0.06;
  addBox(fix2, 2.02, wellDepth + 0.025, 0.04, 3.17, y2 - wellDepth / 2 + 0.005, 0.2, 'white_plaster', false);
  addBox(fix2, 0.08, wellDepth, 1.02, 4.18, y2 - wellDepth / 2 - 0.02, 0.7, 'white_plaster', false);
  addBox(fix2, 0.08, wellDepth, 1.02, 2.18, y2 - wellDepth / 2 - 0.02, 0.7, 'white_plaster', false);
  addBox(fix2, 2.02, wellDepth, 0.08, 3.17, y2 - wellDepth / 2 - 0.02, 1.22, 'white_plaster', false);
  addBox(fix2, 2.02, 0.06, 1.02, 3.17, y2 - wellDepth - 0.04, 0.7, 'entry_mat_tile', false);

  // 1.07 Protruding built-in white hallway cupboard on West wall (z=1.24..2.22, x=2.15..2.52, right next to balustrade)
  addBox(fix2, 0.36, h2 - 0.004, 0.96, 2.34, y2 + (h2 - 0.004) / 2, 1.73, 'white_plaster');
  addBox(fix2, 0.02, 1.94, 0.84, 2.525, y2 + 0.98, 1.73, 'white_trim', false);

  // 1.07 White turned-spindle stair balustrade (running from built-in cupboard NE corner x=2.52 to newel post x=3.18 at z=1.22)
  if (hall2Fixtures.has('white_balustrade')) {
    addBox(fix2, 0.1, 1.04, 0.1, 3.18, y2 + 0.52, 1.22, 'white_trim');
    addBox(fix2, 0.68, 0.055, 0.07, 2.85, y2 + 0.92, 1.22, 'white_trim');
    addBox(fix2, 0.68, 0.04, 0.06, 2.85, y2 + 0.04, 1.22, 'white_trim');
    for (let sx = 2.62; sx <= 3.08; sx += 0.15) {
      addBox(fix2, 0.028, 0.86, 0.028, sx, y2 + 0.48, 1.22, 'white_trim');
    }
  }
  if (hall2Fixtures.has('cat_bed')) {
    // Oval/round grey cat bed nestled directly in front of the white balustrade (IMG_107_hallway_north_stairs.jpg)
    const bedOuter = new THREE.Mesh(
      new THREE.CylinderGeometry(0.26, 0.28, 0.14, 20),
      getMaterial('cat_bed')
    );
    bedOuter.position.set(2.88, y2 + 0.072, 1.44);
    bedOuter.castShadow = true;
    furn2.add(bedOuter);
  }
  if (hall2Fixtures.has('upright_fridge') || hall2Fixtures.has('upright_fridge_alcove')) {
    // Upright white Liebherr fridge tucked in niche South of built-in cupboard, right in front of 1.10 bedroom door
    addBox(furn2, 0.58, 1.72, 0.6, 2.48, y2 + 0.862, 2.74, 'ceramic_white');
    addBox(furn2, 0.04, 0.24, 0.05, 2.79, y2 + 1.18, 2.94, 'white_trim', false);
  }

  // 2 Steps up from 1.07 Hallway to 1.08 Sunroom (aligned with open_107_108 at z=1.36..2.86)
  if (steps2Mat === 'clean_oak_white_risers') {
    addBox(fix2, 0.34, 0.13, 1.48, 3.88, y2 + 0.067, 2.11, 'white_trim');
    addBox(fix2, 0.36, 0.03, 1.5, 3.88, y2 + 0.147, 2.11, 'oak_wood');
    addBox(fix2, 0.24, 0.29, 1.48, 4.04, y2 + 0.147, 2.11, 'white_trim');
    addBox(fix2, 0.26, 0.03, 1.5, 4.04, y2 + 0.307, 2.11, 'oak_wood');
  } else {
    addBox(fix2, 0.34, 0.16, 1.48, 3.88, y2 + 0.082, 2.11, 'beech_wood');
    addBox(fix2, 0.24, 0.32, 1.48, 4.04, y2 + 0.162, 2.11, 'beech_wood');
  }

  // 1.08 Semi-Enclosed Rooftop Sunroom: open-air gap posts above windows (y=1.78..2.15),
  // green canopy over North lounge + reed mat ceiling over South spa bay, wicker sofa (North),
  // burgundy armchair (West-mid), blue Lay-Z-Spa Milan hot tub (South in front of 1.09 window)
  const sunY = y2 + 0.32;
  // Thin white structural corner/mullion posts rising through the open-air gap (y=1.78..2.15)
  const gapH = Math.max(0.12, h2 - 1.78);
  const gapY = y2 + 1.78 + gapH / 2;
  addBox(fix2, 0.07, gapH, 0.07, 6.08, gapY, 0.12, 'white_trim');
  addBox(fix2, 0.07, gapH, 0.07, 5.16, gapY, 0.12, 'white_trim');
  addBox(fix2, 0.07, gapH, 0.07, 6.08, gapY, 1.35, 'white_trim');
  // Top roof fascia rail framing the open-air gap
  addBox(fix2, 1.9, 0.06, 0.08, 5.16, y2 + h2 - 0.03, 0.12, 'white_trim', false);
  addBox(fix2, 0.08, 0.06, 2.52, 6.08, y2 + h2 - 0.03, 1.35, 'white_trim', false);
  // Black infrared patio heater on North center post behind wicker sofa
  addBox(fix2, 0.46, 0.13, 0.1, 5.16, y2 + 1.66, 0.24, 'dark_metal');
  // Small white windowsill shelf + 2 potted leaf-card plants in front of 1.09 window
  addBox(fix2, 0.94, 0.03, 0.16, 5.14, y2 + 1.04, 4.14, 'white_trim', false);
  buildPottedPlant(furn2, 4.8, y2 + 1.055, 4.14, 0.52, 'armchair_plum');
  buildPottedPlant(furn2, 5.48, y2 + 1.055, 4.14, 0.52, 'armchair_plum');

  // Ceilings (visible in Interior & Exterior, hidden in 3D dollhouse):
  // Pergola timber framing + clear sky sheet + North green canopy & striped valance + South reed mat ceiling
  for (let pz = 0.36; pz <= 4.18; pz += 0.64) {
    addBox(ceil2, 1.84, 0.08, 0.07, 5.14, y2 + h2 - 0.04, pz, 'oak_wood', false);
  }
  const sunGlass = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.03, 4.2), getMaterial('glass'));
  sunGlass.position.set(5.15, y2 + h2 + 0.02, 2.2);
  ceil2.add(sunGlass);
  // North half overhead green canopy tarp + hanging dark-green/cream striped valance along top of open gap
  addBox(ceil2, 1.8, 0.02, 2.22, 5.14, y2 + h2 - 0.015, 1.24, 'canopy_green', false);
  addBox(ceil2, 1.76, 0.28, 0.015, 5.15, y2 + h2 - 0.18, 0.22, 'striped_valance', false);
  addBox(ceil2, 0.015, 0.24, 2.18, 5.99, y2 + h2 - 0.16, 1.35, 'striped_valance', false);
  // South half natural bamboo/reed ceiling mat over hot tub bay + white fascia trim
  addBox(ceil2, 1.76, 0.03, 1.9, 5.14, y2 + h2 - 0.02, 3.29, 'reed_ceiling', false);
  addBox(ceil2, 1.74, 0.14, 0.03, 5.14, y2 + h2 - 0.09, 4.21, 'white_trim', false);
  addBox(ceil2, 0.03, 0.14, 1.88, 5.99, y2 + h2 - 0.09, 3.29, 'white_trim', false);

  // North Lounge Bay: rounded wicker sofa with cream cushions + throw pillow against North enclosure wall
  buildWickerSofa(furn2, 5.15, sunY, 0.6, 1.62, 0.8);

  // Middle West brick wall: white round wall clock (North of French doors) + rounded burgundy armchair (South)
  const clockMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.18, 0.04, 20),
    getMaterial('ceramic_white')
  );
  clockMesh.rotation.z = Math.PI / 2;
  clockMesh.position.set(4.31, y2 + 1.46, 0.98);
  furn2.add(clockMesh);

  buildAccentArmchair(furn2, 4.56, sunY, 2.48, Math.PI / 2);

  // South Hot Tub Bay: inflatable torus-rimmed blue Lay-Z-Spa hot tub in front of 1.09 window
  buildLayZSpa(furn2, 5.15, sunY, 3.44, 0.74);

  // Framed sunset artwork on East grey-painted brick extension wall + small white fan beside 1.09 window
  buildFramedArt(furn2, 5.99, y2 + 1.54, 3.35, -Math.PI / 2, 0.92, 0.6, 'sunset_art', 'dark_metal');
  const fanMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.15, 0.15, 0.06, 16),
    getMaterial('ceramic_white')
  );
  fanMesh.rotation.x = Math.PI / 2;
  fanMesh.position.set(5.74, y2 + 1.72, 4.12);
  furn2.add(fanMesh);

  // 1.09 Loft-Hatch Room (3.00m x 1.90m x 2.15m): SE corner column + centered ceiling loft hatch (dakl.)
  addBox(fix2, 0.26, h2 - 0.004, 0.26, 5.88, y2 + h2 / 2, 6.08, 'white_plaster');
  addBox(ceil2, 0.72, 0.04, 0.72, 4.58, y2 + h2 - 0.025, 5.25, 'white_trim', false);

  // 1.10 Bedroom (NW): exposed white transverse ceiling beams + real photo-matched bed & side table placement
  for (let bz = 0.55; bz <= 3.15; bz += 0.65) {
    addBox(ceil2, 1.98, 0.08, 0.09, 1.16, y2 + h2 - 0.042, bz, 'white_trim', false);
  }
  // Single bed (0.90 × 1.94m) positioned right next to narrow black side table (East) with South pillow against white shelf/partition
  buildModernBed(furn2, 1.21, y2, 2.28, 0.9, 1.94, 'south', true);
  // Narrow black side table tucked neatly against East door wall & South partition (no overlap with bed) + warm desk lamp
  addRounded(furn2, 0.36, 0.04, 0.92, 1.9, y2 + 0.72, 2.82, 'dark_metal', 0.01);
  [
    [-0.14, -0.42],
    [0.14, -0.42],
    [-0.14, 0.42],
    [0.14, 0.42]
  ].forEach(([lx, lz]) => {
    addBox(furn2, 0.035, 0.71, 0.035, 1.9 + lx, y2 + 0.355, 2.82 + lz, 'dark_metal');
  });
  buildDeskLamp(furn2, 1.92, y2 + 0.74, 3.04, -Math.PI * 0.65);
  // Tall white shelf against alcove West face + ceramic plant in NW corner by navy wall
  addRounded(furn2, 0.34, 1.82, 0.72, 1.06, y2 + 0.912, 3.74, 'white_trim', 0.01);
  buildPottedPlant(furn2, 0.48, y2, 0.56, 0.85, 'ceramic_white');

  // 1.10 Home Office (SW): white coffered grid ceiling + SE corner column + alcove pine wardrobe + South-wall desk
  for (let bx = 0.65; bx <= 2.65; bx += 0.66) {
    addBox(ceil2, 0.08, 0.08, 2.74, bx, y2 + h2 - 0.042, 4.84, 'white_trim', false);
  }
  for (let bz = 3.95; bz <= 5.85; bz += 0.64) {
    addBox(ceil2, 2.86, 0.08, 0.08, 1.62, y2 + h2 - 0.042, bz, 'white_trim', false);
  }
  // SE structural column (with 3-gang outlet near floor) + light switch next to office navy door
  addBox(fix2, 0.26, h2 - 0.004, 0.26, 2.88, y2 + h2 / 2, 6.08, 'white_plaster');
  addBox(fix2, 0.02, 0.08, 0.2, 2.74, y2 + 0.26, 6.08, 'white_trim', false);
  addBox(fix2, 0.03, 0.12, 0.07, 2.99, y2 + 1.12, 3.6, 'white_trim', false);
  // Solid white structural infill for the 1.10 Bedroom/Office alcove box (x=1.30..2.15, z=3.35..4.12)
  addBox(fix2, 0.81, h2 - 0.004, 0.73, 1.725, y2 + (h2 - 0.004) / 2, 3.735, 'white_plaster', false);
  // Pine wardrobe against South face of 1.10 alcove wall (IMG_110_office_door_alcove.jpg)
  addRounded(furn2, 0.82, 1.92, 0.52, 1.72, y2 + 0.962, 4.46, 'beech_wood', 0.015);
  addContactShadow(furn2, 1.72, y2, 4.46, 1.04, 0.72, 0.75);
  // Home Office desk + triple monitors + compact keyboard + framed world map against deep navy South wall
  addRounded(furn2, 1.44, 0.045, 0.76, 1.56, y2 + 0.74, 5.76, 'dark_metal', 0.012);
  addContactShadow(furn2, 1.56, y2, 5.76, 1.66, 0.94, 0.8);
  addBox(furn2, 0.05, 0.72, 0.72, 0.89, y2 + 0.362, 5.76, 'dark_metal');
  addBox(furn2, 0.05, 0.72, 0.72, 2.23, y2 + 0.362, 5.76, 'dark_metal');
  addRounded(furn2, 0.52, 0.34, 0.04, 1.56, y2 + 1.06, 6.02, 'dark_metal', 0.01);
  addRounded(furn2, 0.44, 0.34, 0.04, 1.05, y2 + 1.06, 5.99, 'dark_metal', 0.01);
  addRounded(furn2, 0.44, 0.34, 0.04, 2.07, y2 + 1.06, 5.99, 'dark_metal', 0.01);
  addBox(furn2, 0.42, 0.016, 0.14, 1.56, y2 + 0.77, 5.66, 'chrome', false); // keyboard
  // Framed world map poster above monitors on South navy wall
  buildFramedArt(furn2, 1.56, y2 + 1.62, 6.19, Math.PI, 1.12, 0.68, 'bed_linen', 'oak_wood');
}

function addWallSconce(parent, exteriorLights, x, y, z, outX, outZ) {
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.24, 0.09), getMaterial('dark_metal'));
  body.position.set(x, y, z);
  parent.add(body);
  const topGlow = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.016, 0.065), getMaterial('led_warm'));
  topGlow.position.set(x, y + 0.125, z);
  const botGlow = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.016, 0.065), getMaterial('led_warm'));
  botGlow.position.set(x, y - 0.125, z);
  parent.add(topGlow, botGlow);

  // Local warm wash light pulled slightly outward off the brick face
  const wash = new THREE.PointLight(0xffcf94, 1.4, 5.5, 1.8);
  wash.position.set(x + outX * 0.22, y, z + outZ * 0.22);
  parent.add(wash);
  exteriorLights.push(wash);
}

function buildStreetTree(parent, x, z, scale = 1.0) {
  const g = new THREE.Group();
  const barkMat = new THREE.MeshStandardMaterial({ color: 0x4e3c2e, roughness: 0.94 });
  const greens = [0x3b5e36, 0x4a6f3f, 0x2f4d2c, 0x567a47];

  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11 * scale, 0.18 * scale, 2.6 * scale, 10),
    barkMat
  );
  trunk.position.y = 1.3 * scale;
  trunk.castShadow = true;
  trunk.receiveShadow = true;
  g.add(trunk);

  // Multi-branch angled boughs
  [
    [0.25, 2.1, 0.15, -0.35, 0.25],
    [-0.22, 2.2, -0.18, 0.38, -0.28],
    [0.12, 2.3, -0.26, -0.2, -0.38]
  ].forEach(([bx, by, bz, rz, rx]) => {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.05 * scale, 0.08 * scale, 1.2 * scale, 7), barkMat);
    b.position.set(bx * scale, by * scale, bz * scale);
    b.rotation.set(rx, 0, rz);
    b.castShadow = true;
    g.add(b);
  });

  // Layered organic canopy clusters (natural olive/forest tones, never a single sphere)
  const puffs = [
    [0, 3.3, 0, 1.05],
    [0.72, 2.85, 0.36, 0.78],
    [-0.68, 2.9, -0.28, 0.82],
    [0.25, 3.05, -0.68, 0.74],
    [-0.35, 3.65, 0.42, 0.76],
    [0.42, 3.75, -0.15, 0.68]
  ];
  puffs.forEach(([px, py, pz, r], idx) => {
    const geo = new THREE.DodecahedronGeometry(r * scale, 1);
    const mat = new THREE.MeshStandardMaterial({
      color: greens[idx % greens.length],
      roughness: 0.86,
      flatShading: true
    });
    const puff = new THREE.Mesh(geo, mat);
    puff.position.set(px * scale, py * scale, pz * scale);
    puff.scale.set(1.08, 0.86, 1.02);
    puff.castShadow = true;
    puff.receiveShadow = true;
    g.add(puff);
  });

  g.position.set(x, -0.02, z);
  parent.add(g);
}

function addPlanterBed(parent, x, z, w, d) {
  addBox(parent, w, 0.32, d, x, 0.14, z, 'painted_grey_brick', true);
  addBox(parent, w - 0.12, 0.08, d - 0.12, x, 0.28, z, 'dark_timber_plank', false);
  const shrubMat = new THREE.MeshStandardMaterial({ color: 0x3f6838, roughness: 0.88, flatShading: true });
  const count = Math.max(2, Math.round(Math.max(w, d) / 0.62));
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0 : i / (count - 1) - 0.5;
    const sx = w >= d ? x + t * (w - 0.55) : x;
    const sz = d > w ? z + t * (d - 0.55) : z;
    const s = new THREE.Mesh(new THREE.DodecahedronGeometry(0.24 + (i % 2) * 0.05, 0), shrubMat);
    s.position.set(sx, 0.42, sz);
    s.scale.set(1.15, 0.78, 1.05);
    s.castShadow = true;
    parent.add(s);
  }
}

function addBollardLight(parent, exteriorLights, x, z) {
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.68, 10), getMaterial('dark_metal'));
  post.position.set(x, 0.32, z);
  post.castShadow = true;
  const glow = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.1, 10), getMaterial('led_warm'));
  glow.position.set(x, 0.58, z);
  parent.add(post, glow);
  const pl = new THREE.PointLight(0xffcf94, 0.9, 4.2, 1.8);
  pl.position.set(x, 0.64, z);
  parent.add(pl);
  exteriorLights.push(pl);
}

function buildExteriorEnvironment(exteriorEnvGroup, exteriorLights) {
  exteriorEnvGroup.clear();

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(70, 70),
    getMaterial('ground_pavement')
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(3.1, -0.02, 3.2);
  ground.receiveShadow = true;
  exteriorEnvGroup.add(ground);

  // Asphalt street + raised concrete curb along West side
  addBox(exteriorEnvGroup, 5.2, 0.03, 36, -4.2, 0.0, 3.2, 'asphalt', false);
  addBox(exteriorEnvGroup, 0.22, 0.11, 36, -1.52, 0.035, 3.2, 'large_warm_grey_concrete_tile', false);

  // Neighboring Dutch townhouse silhouettes (South & North)
  addBox(exteriorEnvGroup, 6.2, 8.6, 5.6, 3.1, 4.3, 9.28, 'neighbor_ghost', true);
  addBox(exteriorEnvGroup, 6.2, 8.6, 5.6, 3.1, 4.3, -4.6, 'neighbor_ghost', true);

  // Ground-floor brick massing under 1F (leaving 1.01 West-to-East street entry corridor open)
  const brickBand = getMaterial('dutch_red_brick');
  addBox(exteriorEnvGroup, 6.18, 2.88, 5.06, 3.1, 1.44, 3.87, brickBand, true);
  addBox(exteriorEnvGroup, 1.9, 2.88, 1.32, 5.24, 1.44, 0.68, brickBand, true);
  // Perimeter floor-slab spandrel bands strictly between slabs (no overlap with walls/floors)
  [2.798, 5.748].forEach(by => {
    addBox(exteriorEnvGroup, 0.194, 0.192, 6.4, 0.09, by, 3.2, brickBand, true);
    addBox(exteriorEnvGroup, 0.194, 0.192, 6.4, 6.11, by, 3.2, brickBand, true);
    addBox(exteriorEnvGroup, 6.0, 0.192, 0.194, 3.1, by, 0.09, brickBand, true);
    addBox(exteriorEnvGroup, 6.0, 0.192, 0.194, 3.1, by, 6.31, brickBand, true);
  });

  // Raised planter beds flanking street entrance & rear courtyard garden
  addPlanterBed(exteriorEnvGroup, -0.45, 3.9, 0.72, 3.4);
  addPlanterBed(exteriorEnvGroup, 6.85, 5.4, 0.9, 1.65);

  // Rear East courtyard grass strip, stepping stones & low timber fence
  addBox(exteriorEnvGroup, 4.2, 0.025, 11.4, 9.6, -0.005, 3.2, 'bar_turf_green', false);
  for (let i = 0; i < 4; i++) {
    addBox(exteriorEnvGroup, 0.62, 0.04, 0.44, 7.6 + i * 0.85, 0.008, 2.6, 'large_warm_grey_concrete_tile', false);
  }
  addBox(exteriorEnvGroup, 0.1, 1.55, 11.4, 11.75, 0.76, 3.2, 'dark_timber_plank', true);

  // Branching trees framing street curb & rear courtyard (clear of Front Street Facade camera)
  buildStreetTree(exteriorEnvGroup, -2.35, -3.3, 1.05);
  buildStreetTree(exteriorEnvGroup, -1.9, 8.2, 1.05);
  buildStreetTree(exteriorEnvGroup, 10.2, 0.8, 1.1);
  buildStreetTree(exteriorEnvGroup, 10.4, 5.9, 0.95);

  // Warm front entrance path bollards + architectural brick up/down sconces
  addBollardLight(exteriorEnvGroup, exteriorLights, -1.12, 0.12);
  addBollardLight(exteriorEnvGroup, exteriorLights, -1.12, 1.58);
  addWallSconce(exteriorEnvGroup, exteriorLights, -0.05, 1.75, 1.36, -1, 0); // beside 0F street front door
  addWallSconce(exteriorEnvGroup, exteriorLights, -0.05, 4.35, 1.82, -1, 0); // 1F West facade pier
  addWallSconce(exteriorEnvGroup, exteriorLights, -0.05, 4.35, 4.6, -1, 0);  // 1F West facade pier
  addWallSconce(exteriorEnvGroup, exteriorLights, 6.24, 4.35, 4.25, 1, 0);   // Rear East wall junction
  addWallSconce(exteriorEnvGroup, exteriorLights, 6.24, 7.1, 3.55, 1, 0);    // 2F Sunroom brick wall
}

/**
 * Rebuild the entire 3D house hierarchy from houseData.json.
 * Returns layered groups per floor (`floors`, `walls`, `ceilings`, `fixtures`, `furniture`, `lights`),
 * plus hit meshes, collision segments, and interior/exterior practical lights.
 */
export function buildHouseScene({
  house,
  preset,
  selectedWallId,
  allowSelectionHighlight = true,
  houseRoot,
  exteriorEnvGroup
}) {
  houseRoot.clear();

  const layers = {};
  const floorRoots = {};
  const wallHitMeshes = [];
  const collisionSegments = [];
  const interiorLights = [];
  const exteriorLights = [];

  const overrides = house.renovationPresets?.[preset]?.roomOverrides || {};
  const floorsById = getFloorMap(house);

  // Create layered THREE.Group hierarchy per floor
  for (const floorData of house.floors) {
    const fid = floorData.id;
    const root = new THREE.Group();
    root.name = `floor_${fid}`;

    const groupSet = {
      root,
      floors: new THREE.Group(),
      walls: new THREE.Group(),
      ceilings: new THREE.Group(),
      fixtures: new THREE.Group(),
      furniture: new THREE.Group(),
      lights: new THREE.Group()
    };

    groupSet.floors.name = `${fid}_floors`;
    groupSet.walls.name = `${fid}_walls`;
    groupSet.ceilings.name = `${fid}_ceilings`;
    groupSet.fixtures.name = `${fid}_fixtures`;
    groupSet.furniture.name = `${fid}_furniture`;
    groupSet.lights.name = `${fid}_lights`;

    root.add(
      groupSet.floors,
      groupSet.walls,
      groupSet.ceilings,
      groupSet.fixtures,
      groupSet.furniture,
      groupSet.lights
    );
    houseRoot.add(root);

    layers[fid] = groupSet;
    floorRoots[fid] = root;

    // Build room floor slabs, ceiling slabs, and practical interior lights
    for (const room of floorData.rooms) {
      const yBase = floorData.elevation + (room.floorOffset || 0);
      const effectiveFloorMat = overrides[room.id]?.floorMaterial || room.floorMaterial;

      const floorSlab = createRoomSlab(room, 0.14, yBase - 0.07, effectiveFloorMat, true);
      groupSet.floors.add(floorSlab);

      // Ceiling slab (skip solid slab over open/pergola 1.08 Sunroom and custom-roofed 1.05b Bar Lounge)
      if (room.id !== '1.08' && room.id !== '1.05b') {
        const ceilSlab = createRoomSlab(
          room,
          0.08,
          floorData.elevation + floorData.ceilingHeight + 0.04,
          'white_plaster',
          false
        );
        groupSet.ceilings.add(ceilSlab);
      }

      // Warm practical interior point light + recessed ceiling LED trim disc per major room
      if (['0.01', '1.02', '1.04', '1.05', '1.05b', '1.06', '1.07', '1.09', '1.10a', '1.10b'].includes(room.id)) {
        const [cx, cz] = getRoomCenter(room);
        const pl = new THREE.PointLight(0xffe6bd, 2.5, 9.2, 1.5);
        const lightH = room.id === '1.05b' ? 2.28 : floorData.ceilingHeight - 0.28;
        pl.position.set(cx, floorData.elevation + lightH, cz);
        groupSet.lights.add(pl);
        interiorLights.push(pl);

        if (room.id !== '1.05b') {
          const disc = new THREE.Mesh(
            new THREE.CylinderGeometry(0.11, 0.11, 0.025, 16),
            getMaterial('led_warm')
          );
          disc.position.set(cx, floorData.elevation + floorData.ceilingHeight - 0.014, cz);
          groupSet.ceilings.add(disc);
        }
      }
    }
  }

  // Build all walls active in the current preset
  const wallContext = {
    house,
    preset,
    selectedWallId,
    allowSelectionHighlight,
    wallHitMeshes,
    collisionSegments
  };
  for (const wall of house.walls) {
    if (wall.presetOnly && wall.presetOnly !== preset) continue;
    const floorData = floorsById[wall.floor];
    if (!floorData || !layers[wall.floor]) continue;
    const wallGroup = buildWallMesh(wall, floorData, wallContext);
    layers[wall.floor].walls.add(wallGroup);
  }

  // Roof cap for Exterior mode
  const roofGroup = new THREE.Group();
  roofGroup.name = 'roof_cap';
  const topY = floorsById['2F'].elevation + floorsById['2F'].ceilingHeight + 0.14;
  addBox(roofGroup, 4.3, 0.24, 6.42, 2.15, topY, 3.2, 'roof_dark');
  addBox(roofGroup, 2.02, 0.24, 2.12, 5.2, topY, 5.35, 'roof_dark');
  // Bar Lounge roof cap (flush with 2.55m timber cabin walls)
  const barTopY = floorsById['1F'].elevation + 2.61;
  addBox(roofGroup, 2.18, 0.12, 1.8, 1.12, barTopY, -0.76, 'roof_dark');
  houseRoot.add(roofGroup);

  // Build architectural stairs, fixtures, and furniture
  buildStairsAndFixtures(layers, house, preset);
  buildExteriorEnvironment(exteriorEnvGroup, exteriorLights);

  return {
    layers,
    floorRoots,
    roofGroup,
    wallHitMeshes,
    collisionSegments,
    interiorLights,
    exteriorLights
  };
}
