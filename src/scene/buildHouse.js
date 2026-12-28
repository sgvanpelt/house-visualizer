import * as THREE from 'three';
import { getCachedStandardMaterial, getMaterial } from '../materials/proceduralMaterials.js';
import { buildWallMesh, resolveWallMaterials } from './wallBuilder.js';
import { batchFloorLayerGroups, createInstancedGroup } from './geometryBatcher.js';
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
  buildBottleCluster,
  buildSectionalSofa,
  buildSwivelArmchair,
  buildGlassCoffeeTable,
  buildArchedFloorLamp,
  buildTvGlassStand,
  buildFireplaceMantel,
  buildDiningTableSet,
  buildWineRackGrid,
  buildAmericanFridge,
  buildKitchenEastRun,
  buildKitchenWestGalley,
  buildCeilingFandelier,
  buildLinearPendant,
  buildWallClock,
  buildHallway1aStairsUp,
  buildHallway1aStairwellDown,
  buildHallway1aNorthStorage,
  buildHallway1aWallShelves,
  buildCordlessVacuumDock,
  buildTechRoomStorage,
  buildHallway1aCeiling,
  buildKitchen1cEastRun,
  buildShower1cEnclosure,
  buildCv1cBoiler,
  buildWallACUnit,
  buildStair1cTrim,
  buildStair1cBalustrade2F,
  buildTerraceDormerRoof,
  buildTerraceGreenAwning,
  buildTerraceDiningSet,
  buildTerraceOliveTree,
  buildTerraceTrellisWall,
  buildTerraceFenceDetails,
  buildTerraceBarExterior,
  buildVerk302Details,
  buildVerk301Stairwell,
  buildLiving1cWallDetails,
  buildLiving1cCeilingDetails,
  buildLoft1c306Architecture,
  buildLoft1c306CeilingDetails,
  buildLoft1c307Details
} from './furnitureFactory.js';

const WORLD_TILED_MATS = new Set([
  'dutch_red_brick',
  'dutch_brown_brick',
  'painted_cream_brick',
  'painted_grey_brick',
  'cream_ashlar_stucco',
  'weathered_vertical_slats'
]);

function applyWorldUVs(geo, w, h, d, tileSize = 1.0) {
  const uv = geo.attributes.uv;
  const norm = geo.attributes.normal;
  for (let i = 0; i < uv.count; i++) {
    const nx = Math.abs(norm.getX(i));
    const ny = Math.abs(norm.getY(i));
    if (nx > 0.5) {
      // ±X face: u = Z (d), v = Y (h)
      uv.setXY(i, uv.getX(i) * (d / tileSize), uv.getY(i) * (h / tileSize));
    } else if (ny > 0.5) {
      // ±Y face: u = X (w), v = Z (d)
      uv.setXY(i, uv.getX(i) * (w / tileSize), uv.getY(i) * (d / tileSize));
    } else {
      // ±Z face: u = X (w), v = Y (h)
      uv.setXY(i, uv.getX(i) * (w / tileSize), uv.getY(i) * (h / tileSize));
    }
  }
  uv.needsUpdate = true;
}

function addBox(parent, w, h, d, x, y, z, matKey, cast = true) {
  const key = typeof matKey === 'string' ? matKey : null;
  const mat = key ? getMaterial(key) : matKey;
  const geo = new THREE.BoxGeometry(w, h, d);
  if (key && WORLD_TILED_MATS.has(key)) {
    applyWorldUVs(geo, w, h, d, key === 'cream_ashlar_stucco' ? 3.2 : 1.0);
  }
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = cast;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function getFloorMap(house) {
  const map = Object.create(null);
  for (const f of house.floors) {
    map[f.id] = f;
  }
  return map;
}

function getRoomMap(house) {
  const map = Object.create(null);
  for (const f of house.floors) {
    for (const r of f.rooms || []) {
      map[r.id] = r;
    }
  }
  return map;
}

function isActiveInPreset(item, preset) {
  return !item.presetOnly || item.presetOnly === preset;
}

function resolveMaterial(item, preset, fallback = 'white_plaster') {
  return item.materialByPreset?.[preset] || item.material || fallback;
}

export function resolveUnitElevation(item, floorData, roomMap) {
  return item?.unitElevation ?? roomMap?.[item?.roomId]?.unitElevation ?? floorData?.elevation;
}

export function resolveUnitCeilingHeight(item, floorData, roomMap) {
  return item?.unitCeilingHeight ?? roomMap?.[item?.roomId]?.unitCeilingHeight ?? floorData?.ceilingHeight;
}

function resolveAnchorY(item, floorData, roomMap) {
  const room = roomMap?.[item.roomId];
  const fElev = resolveUnitElevation(item, floorData, roomMap);
  const fCeil = resolveUnitCeilingHeight(item, floorData, roomMap);
  const base =
    item.anchorY === 'ceiling'
      ? fElev + fCeil
      : fElev + (room?.floorOffset || 0);
  return base + (item.yOffset || 0);
}

function createPolygonExtrude(points, depth, matKey, yBottom, cast = true, receive = true) {
  const mat = typeof matKey === 'string' ? getMaterial(matKey) : matKey;
  const shape = new THREE.Shape();
  points.forEach(([px, pz], idx) => {
    if (idx === 0) shape.moveTo(px, -pz);
    else shape.lineTo(px, -pz);
  });
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = yBottom;
  mesh.castShadow = cast;
  mesh.receiveShadow = receive;
  return mesh;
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

function buildStairFromSchema(stair, layers, floorsById, roomMap, preset, overrides) {
  if (!isActiveInPreset(stair, preset)) return;
  if (stair.render3D === false) return;

  const fromFloor = floorsById[stair.fromFloor];
  const toFloor = floorsById[stair.toFloor || stair.fromFloor];
  if (!fromFloor || !toFloor) return;

  const fixFrom = layers[stair.fromFloor]?.fixtures;
  if (!fixFrom) return;

  const yFrom = stair.fromElevation ?? resolveUnitElevation(stair, fromFloor, roomMap);
  const yTo = stair.toElevation ?? toFloor.elevation;
  const stairMatKey =
    overrides[stair.roomId]?.stairsMaterial ||
    resolveMaterial(stair, preset, 'ribbed_beige_carpet');

  if (stair.kind === 'straight') {
    const steps = Math.max(1, Math.min(100, Math.floor(Number(stair.steps) || 13)));
    const rise = (yTo - yFrom) / steps;
    const sx0 = stair.start?.x ?? 1.72;
    const ex0 = stair.end?.x ?? 3.92;
    const sz0 = stair.start?.z ?? 0.7;
    const ez0 = stair.end?.z ?? sz0;
    const sw0 = stair.width ?? stair.stepWidth ?? 0.86;
    const isZ = stair.direction === 'z' || Math.abs(ez0 - sz0) > Math.abs(ex0 - sx0);
    const treadD = stair.treadDepth ?? (isZ ? Math.abs(ez0 - sz0) / Math.max(1, steps - 1) : 0.19);

    const treadMatrices = [];
    for (let i = 0; i < steps; i++) {
      const t = i / Math.max(1, steps - 1);
      const sx = sx0 + t * (ex0 - sx0);
      const sz = sz0 + t * (ez0 - sz0);
      const sy = yFrom + (i + 0.5) * rise;
      treadMatrices.push(new THREE.Matrix4().makeTranslation(sx, sy, sz));
    }
    if (treadMatrices.length > 0) {
      const treadW = isZ ? sw0 : treadD;
      const treadDVal = isZ ? treadD : sw0;
      const treadGeo = new THREE.BoxGeometry(treadW, rise, treadDVal);
      if (WORLD_TILED_MATS.has(stairMatKey)) {
        applyWorldUVs(treadGeo, treadW, rise, treadDVal, 1.0);
      }
      fixFrom.add(
        createInstancedGroup(treadGeo, getMaterial(stairMatKey), treadMatrices, {
          castShadow: true,
          receiveShadow: true,
          name: `stair_treads_${stair.id || 'straight'}`
        })
      );
    }

    const tl = stair.topLanding;
    if (tl) {
      const tlLayer = layers[tl.floor || stair.fromFloor]?.fixtures || fixFrom;
      const [tw, th, td] = tl.size;
      addBox(
        tlLayer,
        tw,
        th,
        td,
        tl.pos[0],
        yTo + (tl.yOffset ?? -th / 2),
        tl.pos[1],
        tl.material || 'hallway_vinyl_beige'
      );
    }

    const ll = stair.lowerLanding;
    if (ll?.polygon) {
      const llLayer = layers[ll.floor || stair.toFloor]?.fixtures || fixFrom;
      const depth = ll.thickness ?? 0.14;
      llLayer.add(
        createPolygonExtrude(
          ll.polygon,
          depth,
          ll.material || stairMatKey,
          yTo - depth - 0.002,
          false,
          true
        )
      );
    }

    const up = stair.upperPreview;
    if (up) {
      const upLayer = layers[up.floor || stair.toFloor]?.fixtures || fixFrom;
      const count = Math.max(0, Math.min(100, Math.floor(Number(up.count) || 0)));
      const upMatrices = [];
      for (let i = 0; i < count; i++) {
        const sx = up.startX + i * up.stepDx;
        const stepTop = yTo - (i + 1) * rise;
        upMatrices.push(new THREE.Matrix4().makeTranslation(sx, stepTop + rise / 2 - 0.002, up.z));
      }
      if (upMatrices.length > 0) {
        upLayer.add(
          createInstancedGroup(
            new THREE.BoxGeometry(up.treadDepth, rise, up.width),
            getMaterial(up.material || stairMatKey),
            upMatrices,
            { castShadow: true, receiveShadow: true, name: `stair_upper_preview_${stair.id || 'straight'}` }
          )
        );
      }
      if (up.northLedge) {
        const nl = up.northLedge;
        const [nw, nh, nd] = nl.size;
        addBox(
          upLayer,
          nw,
          nh,
          nd,
          nl.pos[0],
          yTo - nh / 2 - 0.002,
          nl.pos[1],
          nl.material || 'white_plaster',
          false
        );
      }
      if (up.southLedgePolygon) {
        upLayer.add(
          createPolygonExtrude(
            up.southLedgePolygon,
            0.14,
            'white_plaster',
            yTo - 0.142,
            false,
            false
          )
        );
      }
      if (up.wellBase) {
        const wb = up.wellBase;
        const [bw, bh, bd] = wb.size;
        addBox(
          upLayer,
          bw,
          bh,
          bd,
          wb.pos[0],
          yTo - count * rise - 0.05,
          wb.pos[1],
          wb.material || 'entry_mat_tile',
          false
        );
      }
    }
    return;
  }

  if (stair.kind === 'quarter_turn_winder') {
    const totalSteps = Math.max(1, Math.min(100, Math.floor(Number(stair.steps) || 14)));
    const rise = (yTo - yFrom) / totalSteps;
    const carpetMat = getMaterial(stairMatKey);
    const runs = stair.runs || {};
    let stepCursor = 0;

    if (runs.lowerStraight) {
      const ls = runs.lowerStraight;
      const lsCount = Math.max(0, Math.min(100, Math.floor(Number(ls.count) || 0)));
      for (let i = 0; i < lsCount; i++) {
        const sz = ls.startZ + i * ls.stepDz;
        addBox(
          fixFrom,
          ls.width,
          rise,
          ls.treadDepth,
          ls.x,
          yFrom + (i + 0.5) * rise,
          sz,
          carpetMat
        );
      }
      stepCursor += lsCount;
    }

    if (runs.winders) {
      runs.winders.slice(0, 50).forEach((pts, idx) => {
        const stepIdx = stepCursor + idx;
        fixFrom.add(
          createPolygonExtrude(pts, rise, carpetMat, yFrom + stepIdx * rise, true, true)
        );
      });
      stepCursor += Math.min(50, runs.winders.length);
    }

    if (runs.upperStraight) {
      const us = runs.upperStraight;
      const usCount = Math.max(0, Math.min(100, Math.floor(Number(us.count) || 0)));
      for (let j = 0; j < usCount; j++) {
        const stepIdx = stepCursor + j;
        const sx = us.startX + j * us.stepDx;
        addBox(
          fixFrom,
          us.treadDepth,
          rise,
          us.width,
          sx,
          yFrom + (stepIdx + 0.5) * rise,
          us.z,
          carpetMat
        );
      }
    }

    const lt = stair.lowerTrim;
    if (lt) {
      const ltMat = lt.material || 'white_trim';
      if (lt.newel) {
        const [nw, nh, nd] = lt.newel.size;
        addBox(fixFrom, nw, nh, nd, lt.newel.pos[0], yFrom + nh / 2, lt.newel.pos[1], ltMat);
      }
      if (lt.cheekPanel) {
        const [cw, ch, cd] = lt.cheekPanel.size;
        addBox(
          fixFrom,
          cw,
          ch,
          cd,
          lt.cheekPanel.pos[0],
          yFrom + ch / 2,
          lt.cheekPanel.pos[1],
          ltMat
        );
      }
      if (lt.handrail) {
        const hr = lt.handrail;
        const [hw, hh, hd] = hr.size;
        const rail = addBox(fixFrom, hw, hh, hd, hr.pos[0], yFrom + hr.yOffset, hr.pos[1], ltMat);
        if (hr.rotX) rail.rotation.x = hr.rotX;
      }
    }

    const uw = stair.upperWell;
    if (uw) {
      const uwFloorId = uw.floor || stair.toFloor;
      const uwFloor = floorsById[uwFloorId];
      const uwFix = layers[uwFloorId]?.fixtures;
      const uwCeil = layers[uwFloorId]?.ceilings;
      if (!uwFloor || !uwFix || !uwCeil) return;

      const uwUnitRoom =
        (uw.roomId && roomMap?.[uw.roomId]) ||
        (uwFloor.rooms || []).find(r => r.id === stair.roomId || (stair.unitId && r.unitId === stair.unitId));
      const hTo = resolveUnitCeilingHeight(
        uw.roomId || !uwUnitRoom ? uw : { ...uw, roomId: uwUnitRoom.id },
        uwFloor,
        roomMap
      );
      const b = uw.bounds;
      const uwW = b.x2 - b.x1;
      const uwD = b.z2 - b.z1;
      const uwCx = (b.x1 + b.x2) / 2;
      const uwCz = (b.z1 + b.z2) / 2;
      const wallMat = uw.wellWallMaterial || 'white_plaster';
      const baseMat = uw.wellBaseMaterial || 'entry_mat_tile';

      // North stairwell ceiling slab + flush round ceiling light
      addBox(uwCeil, uwW, 0.08, uwD, uwCx, yTo + hTo + 0.04, uwCz, wallMat, false);
      if (uw.ceilingLamp) {
        const cl = uw.ceilingLamp;
        const r = cl.radius ?? 0.14;
        const ceilLamp = new THREE.Mesh(
          new THREE.CylinderGeometry(r, r, 0.05, 20),
          getMaterial(cl.material || 'led_warm')
        );
        ceilLamp.position.set(cl.pos[0], yTo + hTo - 0.025, cl.pos[1]);
        uwCeil.add(ceilLamp);
      }

      // Open stairwell descending steps (uses stair.steps = 14)
      const ps = uw.previewSteps;
      const riseDown = (yTo - yFrom) / totalSteps;
      if (ps) {
        const psCount = Math.max(0, Math.min(100, Math.floor(Number(ps.count) || 0)));
        for (let i = 0; i < psCount; i++) {
          const sx = ps.startX + i * ps.stepDx;
          const stepTop = yTo - (i + 1) * riseDown;
          addBox(
            uwFix,
            ps.treadDepth,
            riseDown,
            ps.width,
            sx,
            stepTop + riseDown / 2 - 0.002,
            ps.z,
            ps.material || stairMatKey
          );
        }
      }

      if (uw.northHandrail) {
        const nh = uw.northHandrail;
        const [hw, hh, hd] = nh.size;
        const northRail = addBox(
          uwFix,
          hw,
          hh,
          hd,
          nh.pos[0],
          yTo + nh.yOffset,
          nh.pos[1],
          nh.material || 'white_trim',
          false
        );
        if (nh.rotZ) northRail.rotation.z = nh.rotZ;
      }

      // Enclosed stairwell side walls & dark base beneath yTo
      const wellDepth = (ps?.count || 7) * riseDown + 0.06;
      const wellW = uwW - 0.03;
      const wellD = uwD - 0.02;
      const wellCx = uwCx - 0.005;
      addBox(uwFix, wellW, wellDepth + 0.025, 0.04, wellCx, yTo - wellDepth / 2 + 0.005, b.z1 + 0.02, wallMat, false);
      addBox(uwFix, 0.08, wellDepth, wellD, b.x2 - 0.02, yTo - wellDepth / 2 - 0.02, uwCz, wallMat, false);
      addBox(uwFix, 0.08, wellDepth, wellD, b.x1 + 0.03, yTo - wellDepth / 2 - 0.02, uwCz, wallMat, false);
      addBox(uwFix, wellW, wellDepth, 0.08, wellCx, yTo - wellDepth / 2 - 0.02, b.z2, wallMat, false);
      addBox(uwFix, wellW, 0.06, wellD, wellCx, yTo - wellDepth - 0.04, uwCz, baseMat, false);

      const bal = uw.balustrade;
      if (bal) {
        const bMat = bal.material || 'white_trim';
        const [nw, nh, nd] = bal.newelSize;
        addBox(uwFix, nw, nh, nd, bal.newelPos[0], yTo + nh / 2, bal.newelPos[1], bMat);
        const railLen = bal.x2 - bal.x1 + 0.02;
        const railCx = (bal.x1 + bal.x2) / 2;
        addBox(uwFix, railLen, 0.055, 0.07, railCx, yTo + bal.topRailY, bal.z, bMat);
        addBox(uwFix, railLen, 0.04, 0.06, railCx, yTo + bal.bottomRailY, bal.z, bMat);
        const spindleStep = Math.max(0.02, Number(bal.spindleStep) || 0.12);
        let spindleIter = 0;
        const spindleMatrices = [];
        for (let sx = bal.spindleStartX; sx <= bal.spindleEndX + 1e-4 && spindleIter < 200; sx += spindleStep) {
          spindleMatrices.push(new THREE.Matrix4().makeTranslation(sx, yTo + 0.48, bal.z));
          spindleIter++;
        }
        if (spindleMatrices.length > 0) {
          uwFix.add(
            createInstancedGroup(
              new THREE.BoxGeometry(0.028, 0.86, 0.028),
              getMaterial(bMat),
              spindleMatrices,
              { castShadow: true, receiveShadow: true, name: `stair_spindles_${stair.id || 'winder'}` }
            )
          );
        }
      }
    }
    return;
  }

  if (stair.kind === 'threshold_steps') {
    const yBase = yFrom + (roomMap[stair.roomId]?.floorOffset || 0);
    const matKey = resolveMaterial(stair, preset, 'beech_wood');
    for (const step of stair.stepsList || []) {
      const [x, z] = step.pos;
      const [w, h, d] = step.size;
      if (matKey === 'clean_oak_white_risers') {
        const treadH = step.treadHeight ?? 0.03;
        const riserH = h - treadH;
        addBox(fixFrom, w, riserH, d, x, yBase + riserH / 2 + 0.002, z, 'white_trim');
        addBox(
          fixFrom,
          w + 0.02,
          treadH,
          d + 0.02,
          x,
          yBase + riserH + treadH / 2 + 0.002,
          z,
          'oak_wood'
        );
      } else {
        addBox(fixFrom, w, h, d, x, yBase + h / 2 + 0.002, z, matKey);
      }
    }
  }
}

function buildFixtureFromSchema(fx, layers, floorsById, roomMap, preset) {
  if (!isActiveInPreset(fx, preset)) return;

  const floorData = floorsById[fx.floor];
  const floorLayers = layers[fx.floor];
  if (!floorData || !floorLayers) return;

  const layerKey = fx.params?.mountLayer || fx.layer || 'fixtures';
  const target = floorLayers[layerKey] || floorLayers.fixtures;

  const unitElev = resolveUnitElevation(fx, floorData, roomMap);
  const unitCeil = resolveUnitCeilingHeight(fx, floorData, roomMap);
  const baseY = resolveAnchorY(fx, floorData, roomMap);
  const roomBaseY = unitElev + (roomMap[fx.roomId]?.floorOffset || 0);
  const [x, z] = fx.pos || [0, 0];
  const sz = fx.size || [0, 0, 0];
  const [w, hRaw, d] = sz;
  const h = fx.heightMode === 'full_height' ? unitCeil - 0.004 : hRaw;
  const matKey = resolveMaterial(fx, preset, 'white_plaster');
  const mats = fx.materials || {};
  const p = fx.params || {};

  switch (fx.kind) {
    case 'box': {
      addBox(target, w, h, d, x, baseY + h / 2, z, matKey, p.castShadow ?? true);
      break;
    }

    case 'rounded_box': {
      addRounded(target, w, h, d, x, baseY + h / 2, z, matKey, p.radius ?? 0.012, p.castShadow ?? true);
      if (p.contactShadow) {
        const [cw, cd, op] = p.contactShadow;
        addContactShadow(target, x, roomBaseY, z, cw, cd, op);
      }
      break;
    }

    case 'cylinder': {
      const rTop = p.radiusTop ?? 0.2;
      const rBot = p.radiusBottom ?? rTop;
      const ch = p.height ?? h;
      const mesh = new THREE.Mesh(
        new THREE.CylinderGeometry(rTop, rBot, ch, p.segments ?? 20),
        getMaterial(matKey)
      );
      mesh.position.set(x, baseY + ch / 2, z);
      mesh.castShadow = p.castShadow ?? true;
      mesh.receiveShadow = p.receiveShadow ?? true;
      target.add(mesh);
      break;
    }

    case 'wall_disc': {
      const r = p.radius ?? 0.14;
      const t = p.thickness ?? 0.04;
      const mesh = new THREE.Mesh(
        new THREE.CylinderGeometry(r, r, t, p.segments ?? 20),
        getMaterial(matKey)
      );
      if (p.axis === 'x') mesh.rotation.z = Math.PI / 2;
      else if (p.axis === 'z') mesh.rotation.x = Math.PI / 2;
      mesh.position.set(x, baseY, z);
      mesh.receiveShadow = true;
      target.add(mesh);
      break;
    }

    case 'floor_bridge': {
      addBox(target, w, h, d, x, baseY, z, matKey, p.castShadow ?? false);
      break;
    }

    case 'passage_header': {
      const yBottom = p.yBottom ?? 2.04;
      const hdrH = Math.max(0.2, unitCeil - (yBottom + 0.004));
      addBox(
        target,
        w,
        hdrH,
        d,
        x,
        unitElev + yBottom + hdrH / 2,
        z,
        matKey,
        p.castShadow ?? false
      );
      break;
    }

    case 'pipe_group': {
      const pipeH = fx.heightMode === 'full_height' ? unitCeil : h || unitCeil;
      const t = p.thickness ?? 0.03;
      const zs = Array.isArray(p.positionsZ) ? p.positionsZ.slice(0, 100) : [z];
      if (zs.length > 1) {
        const matrices = zs.map(pz => new THREE.Matrix4().makeTranslation(x, baseY + pipeH / 2, pz));
        target.add(
          createInstancedGroup(new THREE.BoxGeometry(t, pipeH, t), getMaterial(matKey), matrices, {
            castShadow: false,
            receiveShadow: true,
            name: `pipe_group_${fx.id || 'pipes'}`
          })
        );
      } else {
        zs.forEach(pz => {
          addBox(target, t, pipeH, t, x, baseY + pipeH / 2, pz, matKey, false);
        });
      }
      break;
    }

    case 'closet_alcove': {
      addBox(target, w, h, d, x, baseY + h / 2 + 0.002, z, mats.step || 'dark_wood_laminate');
      const [dw, dh, dd] = p.doorSize || [0.82, 2.04, 0.06];
      addBox(target, dw, dh, dd, x, baseY + (p.doorY ?? 1.12), p.doorZ ?? z + 0.08, mats.door || 'white_trim');
      break;
    }

    case 'cubby_with_mirror': {
      const frameMat = mats.frame || 'white_trim';
      const basketMat = mats.basket || 'wicker';
      const mirrorFrameMat = mats.mirrorFrame || 'gold_frame';
      const mirrorMat = mats.mirror || 'chrome';
      addBox(target, w, h, d, x, baseY + h / 2 + 0.002, z, frameMat);
      addBox(target, 0.28, 0.28, 0.3, x - 0.17, baseY + 0.2, z - 0.04, basketMat);
      addBox(target, 0.28, 0.28, 0.3, x + 0.17, baseY + 0.2, z - 0.04, basketMat);
      addBox(target, 0.28, 0.28, 0.3, x - 0.17, baseY + 0.52, z - 0.04, basketMat);
      addBox(target, 0.28, 0.28, 0.3, x + 0.17, baseY + 0.52, z - 0.04, basketMat);
      addBox(target, 0.62, 0.86, 0.04, x, baseY + 1.48, z + 0.17, mirrorFrameMat);
      addBox(target, 0.52, 0.76, 0.05, x, baseY + 1.48, z + 0.16, mirrorMat);
      break;
    }

    case 'ceiling_fan': {
      addBox(target, 0.06, h, 0.06, x, baseY + 0.1, z, matKey, false);
      addBox(target, w, 0.02, 0.14, x, baseY, z, matKey, false);
      addBox(target, 0.14, 0.02, d, x, baseY, z, matKey, false);
      break;
    }

    case 'potted_plant': {
      buildPottedPlant(target, x, baseY, z, p.scale ?? 1.0, matKey);
      break;
    }

    case 'framed_art': {
      buildFramedArt(
        target,
        x,
        baseY,
        z,
        fx.rotY ?? 0,
        w,
        h,
        mats.art || 'sunset_art',
        mats.frame || 'oak_wood'
      );
      break;
    }

    case 'toilet_wc': {
      buildToiletWC(target, x, baseY, z, fx.rotY ?? 0);
      break;
    }

    case 'cv_boiler': {
      const pipeMat = mats.pipe || 'chrome';
      addBox(target, w, h, d, x, baseY + h / 2, z, mats.body || 'ceramic_white');
      addBox(target, 0.03, 1.15, 0.03, x - 0.06, roomBaseY + 0.62, z, pipeMat, false);
      addBox(target, 0.03, 1.15, 0.03, x + 0.06, roomBaseY + 0.62, z, pipeMat, false);
      break;
    }

    case 'built_in_tub': {
      addBox(target, w, h, d, x, baseY + h / 2, z, mats.apron || 'cream_marble_tile_with_border');
      addBox(target, w - 0.12, 0.06, d - 0.12, x, baseY + h + 0.01, z, mats.basin || 'ceramic_white');
      addBox(target, 0.24, 0.06, 0.1, x, baseY + 0.92, z - d / 2 + 0.05, mats.mixer || 'chrome');
      break;
    }

    case 'beech_vanity_canopy': {
      const cabMat = mats.cabinet || 'beech_wood';
      addBox(target, w, h, d, x, baseY + h / 2, z, cabMat);
      addBox(target, 0.5, 0.08, 0.74, x - 0.01, baseY + 0.86, z, mats.sink || 'ceramic_white');
      addBox(target, 0.05, 0.92, 0.98, x + 0.22, baseY + 1.55, z, mats.mirror || 'chrome');
      addBox(target, 0.24, 0.08, d, x + 0.12, baseY + 2.04, z, cabMat);
      break;
    }

    case 'quarter_round_shower': {
      addBox(target, w, h, d, x, baseY + h / 2, z, 'ceramic_white');
      const [ax, az] = p.arcCenter || [x + w / 2, z + d / 2];
      const r = p.radius ?? 0.88;
      const gh = p.glassHeight ?? 1.92;
      const cyl = new THREE.Mesh(
        new THREE.CylinderGeometry(r, r, gh, 18, 1, true, Math.PI, Math.PI / 2),
        getMaterial('glass')
      );
      cyl.position.set(ax, baseY + h + gh / 2 - 0.02, az);
      target.add(cyl);
      break;
    }

    case 'rain_shower_drain': {
      const chromeMat = resolveMaterial(fx, preset, 'chrome');
      addBox(target, 0.03, 1.32, 0.03, x + 0.11, baseY + 1.56, z, chromeMat);
      addBox(target, 0.3, 0.03, 0.03, x - 0.04, baseY + 2.22, z, chromeMat);
      addBox(target, 0.26, 0.025, 0.26, x - 0.18, baseY + 2.19, z, chromeMat);
      addBox(target, 0.08, 0.05, 0.26, x + 0.08, baseY + 1.08, z, chromeMat);
      addBox(target, w, h, d, x, baseY + 0.01, z, chromeMat, false);
      break;
    }

    case 'floating_vanity': {
      addRounded(target, w, h, d, x, baseY + h / 2, z, mats.cabinet || 'oak_wood', 0.015);
      addBox(target, 0.012, 0.015, d - 0.02, x - w / 2 - 0.005, baseY + h / 2, z, mats.trim || 'dark_metal', false);
      addRounded(target, w + 0.02, 0.09, d + 0.02, x - 0.01, baseY + h + 0.045, z, mats.counter || 'ceramic_white', 0.02);
      const [fxPosX, fxPosZ] = p.faucetPos || [x + 0.14, z];
      buildFaucet(target, fxPosX, baseY + h + 0.085, fxPosZ, p.faucetRotY ?? Math.PI, p.faucetHeight ?? 0.19);
      addRounded(target, 0.12, 0.44, 0.05, x - 0.08, baseY + 0.21, z - d / 2 - 0.03, mats.towel || 'navy_accent_wall', 0.015);
      break;
    }

    case 'led_mirror': {
      const ledMat = mats.led || 'led_warm';
      addRounded(target, w, h, d, x, baseY + h / 2, z, mats.glass || 'chrome', 0.01);
      addBox(target, 0.025, 0.56, 0.035, x - 0.025, baseY + h / 2, z - d / 2 + 0.06, ledMat, false);
      addBox(target, 0.025, 0.56, 0.035, x - 0.025, baseY + h / 2, z + d / 2 - 0.06, ledMat, false);
      break;
    }

    case 'stacked_washer_dryer': {
      const bodyMat = mats.body || 'ceramic_white';
      const bezelMat = mats.bezel || 'chrome';
      const drumMat = mats.drum || 'dark_metal';
      const unitH = 0.85;
      addRounded(target, w, unitH, d, x, baseY + 0.427, z, bodyMat, 0.025);
      addRounded(target, w, unitH, d, x, baseY + 1.287, z, bodyMat, 0.025);
      [baseY + 0.46, baseY + 1.32].forEach(dy => {
        const bezel = new THREE.Mesh(
          new THREE.TorusGeometry(0.19, 0.022, 10, 24),
          getMaterial(bezelMat)
        );
        bezel.position.set(x, dy, z + d / 2 + 0.005);
        target.add(bezel);
        const drum = new THREE.Mesh(
          new THREE.CylinderGeometry(0.18, 0.18, 0.024, 20),
          getMaterial(drumMat)
        );
        drum.rotation.x = Math.PI / 2;
        drum.position.set(x, dy, z + d / 2);
        target.add(drum);
      });
      break;
    }

    case 'wall_base_and_upper_cabinet': {
      const cabMat = mats.cabinet || 'oak_wood';
      addBox(target, w, h, d, x, baseY + h / 2 + 0.002, z, cabMat);
      if (p.upperSize && p.upperPos) {
        const [uw, uh, ud] = p.upperSize;
        const [ux, uz] = p.upperPos;
        const uy = baseY + (p.upperY ?? 1.5);
        addBox(target, uw, uh, ud, ux, uy, uz, cabMat);
        addBox(target, 0.015, uh - 0.04, 0.015, ux, uy, uz + ud / 2 + 0.005, mats.trim || 'dark_metal', false);
      }
      break;
    }

    case 'base_and_upper_cabinet': {
      addBox(target, w, h, d, x, baseY + h / 2 + 0.002, z, matKey);
      if (p.upperSize) {
        const [uw, uh, ud] = p.upperSize;
        addBox(target, uw, uh, ud, p.upperX ?? x, baseY + (p.upperY ?? 1.88), z, matKey);
      }
      break;
    }

    case 'bar_roof': {
      addBox(target, w, h, d, x, baseY, z, mats.underside || 'canopy_green', false);
      if (p.topSize && p.topPos) {
        const [tw, th, td] = p.topSize;
        const [tx, tz] = p.topPos;
        addBox(target, tw, th, td, tx, baseY + (p.topYOffset ?? 0.06), tz, mats.top || 'roof_dark', false);
      }
      break;
    }

    case 'oil_drum_table': {
      const r = p.radius ?? 0.28;
      const drumH = p.height ?? 0.88;
      const drumCyl = new THREE.Mesh(
        new THREE.CylinderGeometry(r, r, drumH, 22),
        getMaterial(mats.body || 'dark_metal')
      );
      drumCyl.position.set(x, baseY + drumH / 2 + 0.002, z);
      drumCyl.castShadow = true;
      target.add(drumCyl);
      const drumTray = new THREE.Mesh(
        new THREE.CylinderGeometry(r - 0.01, r - 0.01, 0.02, 22),
        getMaterial(mats.top || 'chrome')
      );
      drumTray.position.set(x, baseY + drumH + 0.01, z);
      target.add(drumTray);
      addContactShadow(target, x, baseY, z, 0.78, 0.78, 0.88);
      break;
    }

    case 'bar_stool': {
      buildBarStool(
        target,
        x,
        baseY,
        z,
        mats.seat || 'oak_wood',
        mats.leg || 'dark_metal',
        p.seatH ?? 0.62,
        p.seatR ?? 0.18,
        p.cushionH ?? 0.1
      );
      break;
    }

    case 'mini_fridge_stand': {
      addRounded(target, w, h, d, x, baseY + h / 2 + 0.002, z, mats.stand || 'dark_wood_laminate', 0.015);
      addRounded(target, w, 0.72, d, x, baseY + 0.922, z, mats.body || 'chrome', 0.015);
      addBox(target, 0.03, 0.6, d - 0.08, x + w / 2 + 0.005, baseY + 0.922, z, mats.glass || 'dark_metal', false);
      break;
    }

    case 'sideboard_tv_bottles': {
      const cabMat = mats.cabinet || 'dark_wood_laminate';
      const tvMat = mats.tv || 'dark_metal';
      addRounded(target, w, h, d, x, baseY + h / 2 + 0.002, z, cabMat, 0.015);
      addRounded(target, 0.05, 0.44, 0.72, x - 0.11, baseY + 1.06, z + 0.12, tvMat, 0.012);
      addBox(target, 0.2, 0.03, 1.02, x - 0.11, baseY + 1.48, z, cabMat, false);
      addBox(target, 0.2, 0.03, 1.02, x - 0.11, baseY + 1.82, z, cabMat, false);
      const westBottles1 = buildBottleCluster(target, x - 0.09, baseY + 1.495, z, 0.88, 7);
      westBottles1.rotation.y = Math.PI / 2;
      const westBottles2 = buildBottleCluster(target, x - 0.09, baseY + 1.835, z, 0.88, 6);
      westBottles2.rotation.y = Math.PI / 2;
      break;
    }

    case 'bottle_shelf': {
      addBox(target, w, h, d, x, baseY + h / 2, z, matKey, false);
      buildBottleCluster(target, x, baseY + h, z, p.bottleWidth ?? w - 0.12, p.bottleCount ?? 8);
      break;
    }

    case 'dartboard': {
      const surround = new THREE.Mesh(
        new THREE.CylinderGeometry(0.32, 0.32, 0.03, 24),
        getMaterial(mats.surround || 'dark_metal')
      );
      surround.rotation.x = Math.PI / 2;
      surround.position.set(x, baseY, z);
      target.add(surround);
      const board = new THREE.Mesh(
        new THREE.CylinderGeometry(0.24, 0.24, 0.04, 24),
        getMaterial(mats.board || 'dartboard')
      );
      board.rotation.x = Math.PI / 2;
      board.position.set(x, baseY, z + 0.015);
      target.add(board);
      break;
    }

    case 'kitchen_peninsula': {
      const cabMat = mats.cabinet || 'oak_wood';
      const counterMat = mats.counter || 'ceramic_white';
      const boardMat = mats.board || 'beech_wood';
      addRounded(target, w, h, d, x, baseY + h / 2 + 0.002, z, cabMat, 0.015);
      addContactShadow(target, x, baseY, z, 0.84, 1.32, 0.72);
      addRounded(target, w + 0.08, 0.045, d + 0.06, x - 0.02, baseY + 0.9, z, counterMat, 0.012);
      addRounded(target, 0.28, 0.02, 0.38, x, baseY + 0.935, z - 0.3, boardMat, 0.008, false);
      buildFruitBowl(target, x - 0.02, baseY + 0.922, z + 0.22);
      break;
    }

    case 'kitchen_south_run': {
      const cabMat = mats.cabinet || 'navy_accent_wall';
      const counterMat = mats.counter || 'ceramic_white';
      const accentMat = mats.accent || 'oak_wood';
      const metalMat = mats.metal || 'dark_metal';
      const ledMat = mats.led || 'led_warm';
      addRounded(target, w, h, d, x, baseY + h / 2 + 0.002, z, cabMat, 0.012);
      addRounded(target, w + 0.04, 0.045, d + 0.04, x, baseY + 0.9, z, counterMat, 0.012);
      addBox(target, 0.44, 0.012, 0.34, x - 0.38, baseY + 0.926, z - 0.02, metalMat, false);
      buildFaucet(target, x - 0.38, baseY + 0.922, z + 0.18, Math.PI / 2, 0.25);
      addRounded(target, 0.54, 0.016, 0.42, x + 0.16, baseY + 0.926, z, metalMat, 0.006, false);
      addRounded(target, 0.86, 0.72, 0.38, x - 0.48, baseY + 1.84, z + 0.1, accentMat, 0.012);
      addRounded(target, 0.82, 0.68, 0.04, x - 0.48, baseY + 1.84, z - 0.1, cabMat, 0.008, false);
      addBox(target, 0.82, 0.015, 0.04, x - 0.48, baseY + 1.475, z + 0.06, ledMat, false);
      // Intentionally kept out of interiorLights to match prior lighting behavior
      const underCabLight = new THREE.PointLight(0xffdfb0, 1.35, 3.2, 1.8);
      underCabLight.position.set(x - 0.48, baseY + 1.4, z - 0.02);
      floorLayers.lights.add(underCabLight);
      addRounded(target, 0.5, 0.72, 0.34, x + 0.24, baseY + 1.98, z + 0.12, metalMat, 0.02);
      break;
    }

    case 'kitchen_tall_wall': {
      const cabMat = mats.cabinet || 'navy_accent_wall';
      const counterMat = mats.counter || 'ceramic_white';
      const shelfMat = mats.shelf || 'oak_wood';
      const metalMat = mats.metal || 'dark_metal';
      const chromeMat = mats.chrome || 'chrome';
      addRounded(target, w, h, 0.58, x, baseY + h / 2 + 0.002, z - 0.61, cabMat, 0.014);
      addRounded(target, w - 0.02, 0.88, 0.62, x + 0.01, baseY + 0.442, z, cabMat, 0.014);
      addRounded(target, w, 0.04, 0.64, x, baseY + 0.9, z, counterMat, 0.01);
      addBox(target, 0.28, 0.04, 0.6, x + 0.14, baseY + 1.4, z, shelfMat, false);
      addBox(target, 0.28, 0.04, 0.6, x + 0.14, baseY + 1.76, z, shelfMat, false);
      addRounded(target, w, h, 0.58, x, baseY + h / 2 + 0.002, z + 0.61, cabMat, 0.014);
      addRounded(target, 0.035, 0.48, 0.48, x - 0.31, baseY + 1.32, z + 0.61, metalMat, 0.01, false);
      addBox(target, 0.04, 0.02, 0.38, x - 0.32, baseY + 1.54, z + 0.61, chromeMat, false);
      break;
    }

    case 'hallway_cupboard': {
      addBox(target, w, h, d, x, baseY + h / 2, z, mats.body || 'white_plaster');
      addBox(target, 0.02, 1.94, d - 0.12, x + w / 2 + 0.005, baseY + 0.98, z, mats.door || 'white_trim', false);
      break;
    }

    case 'upright_fridge': {
      addBox(target, w, h, d, x, baseY + h / 2 + 0.002, z, mats.body || 'ceramic_white');
      addBox(target, 0.04, 0.24, 0.05, x + w / 2 + 0.02, baseY + 1.18, z + d / 2 - 0.1, mats.handle || 'white_trim', false);
      break;
    }

    case 'sunroom_frame': {
      const y2 = unitElev;
      const h2 = unitCeil;
      const gapH = Math.max(0.12, h2 - 1.78);
      const gapY = y2 + 1.78 + gapH / 2;
      addBox(target, 0.07, gapH, 0.07, 6.08, gapY, 0.12, matKey, true);
      addBox(target, 0.07, gapH, 0.07, 5.16, gapY, 0.12, matKey, true);
      addBox(target, 0.07, gapH, 0.07, 6.08, gapY, 1.35, matKey, true);
      addBox(target, 1.9, 0.06, 0.08, 5.16, y2 + h2 - 0.03, 0.12, matKey, true);
      addBox(target, 0.08, 0.06, 2.52, 6.08, y2 + h2 - 0.03, 1.35, matKey, true);
      break;
    }

    case 'sunroom_pergola_roof': {
      const yTop = baseY;
      const rafterMatrices = [];
      for (let pz = 0.36; pz <= 4.18 + 1e-4; pz += 0.64) {
        rafterMatrices.push(new THREE.Matrix4().makeTranslation(5.14, yTop - 0.04, pz));
      }
      if (rafterMatrices.length > 0) {
        target.add(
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
      target.add(sunGlass);
      addBox(target, 1.8, 0.02, 2.22, 5.14, yTop - 0.015, 1.24, 'canopy_green', false);
      addBox(target, 1.76, 0.28, 0.015, 5.15, yTop - 0.18, 0.22, 'striped_valance', false);
      addBox(target, 0.015, 0.24, 2.18, 5.99, yTop - 0.16, 1.35, 'striped_valance', false);
      addBox(target, 1.76, 0.03, 1.9, 5.14, yTop - 0.02, 3.29, 'reed_ceiling', false);
      addBox(target, 1.74, 0.14, 0.03, 5.14, yTop - 0.09, 4.21, 'white_trim', false);
      addBox(target, 0.03, 0.14, 1.88, 5.99, yTop - 0.09, 3.29, 'white_trim', false);
      break;
    }

    case 'wicker_sofa': {
      buildWickerSofa(target, x, baseY, z, w, d);
      break;
    }

    case 'accent_armchair': {
      buildAccentArmchair(target, x, baseY, z, fx.rotY ?? 0);
      break;
    }

    case 'lay_z_spa': {
      buildLayZSpa(target, x, baseY, z, p.radius ?? 0.74);
      break;
    }

    case 'beam_array': {
      const beamMatrices = [];
      for (let bz = p.startZ; bz <= p.endZ + 1e-4; bz += p.stepZ) {
        beamMatrices.push(new THREE.Matrix4().makeTranslation(x, baseY, bz));
      }
      if (beamMatrices.length > 0) {
        target.add(
          createInstancedGroup(new THREE.BoxGeometry(w, h, d), getMaterial(matKey), beamMatrices, {
            castShadow: false,
            receiveShadow: true,
            name: `beam_array_${fx.id || 'beams'}`
          })
        );
      }
      break;
    }

    case 'beam_grid': {
      const bs = p.beamSize ?? 0.08;
      const mat = getMaterial(matKey);
      const xMatrices = [];
      for (let bx = p.xStart; bx <= p.xEnd + 1e-4; bx += p.xStep) {
        xMatrices.push(new THREE.Matrix4().makeTranslation(bx, baseY, p.xCenterZ));
      }
      if (xMatrices.length > 0) {
        target.add(
          createInstancedGroup(new THREE.BoxGeometry(bs, bs, p.xLen), mat, xMatrices, {
            castShadow: false,
            receiveShadow: true,
            name: `beam_grid_x_${fx.id || 'grid'}`
          })
        );
      }
      const zMatrices = [];
      for (let bz = p.zStart; bz <= p.zEnd + 1e-4; bz += p.zStep) {
        zMatrices.push(new THREE.Matrix4().makeTranslation(p.zCenterX, baseY, bz));
      }
      if (zMatrices.length > 0) {
        target.add(
          createInstancedGroup(new THREE.BoxGeometry(p.zLen, bs, bs), mat, zMatrices, {
            castShadow: false,
            receiveShadow: true,
            name: `beam_grid_z_${fx.id || 'grid'}`
          })
        );
      }
      break;
    }

    case 'modern_bed': {
      buildModernBed(target, x, baseY, z, w, d, p.headSide ?? 'south', p.isSingle ?? true);
      break;
    }

    case 'table_with_legs': {
      const topThick = 0.04;
      const legH = h - 0.03;
      const offX = w / 2 - 0.04;
      const offZ = d / 2 - 0.04;
      addRounded(target, w, topThick, d, x, baseY + h - topThick / 2, z, matKey, 0.01);
      [
        [-offX, -offZ],
        [offX, -offZ],
        [-offX, offZ],
        [offX, offZ]
      ].forEach(([lx, lz]) => {
        addBox(target, 0.035, legH, 0.035, x + lx, baseY + legH / 2, z + lz, matKey);
      });
      break;
    }

    case 'desk_lamp': {
      buildDeskLamp(target, x, baseY, z, fx.rotY ?? 0);
      break;
    }

    case 'desk_triple_monitor': {
      const deskMat = mats.desk || 'dark_metal';
      const kbMat = mats.keyboard || 'chrome';
      const legOffX = w / 2 - 0.05;
      addRounded(target, w, 0.045, d, x, baseY + 0.74, z, deskMat, 0.012);
      addContactShadow(target, x, baseY, z, w + 0.22, d + 0.18, 0.8);
      addBox(target, 0.05, 0.72, d - 0.04, x - legOffX, baseY + 0.362, z, deskMat);
      addBox(target, 0.05, 0.72, d - 0.04, x + legOffX, baseY + 0.362, z, deskMat);
      addRounded(target, 0.52, 0.34, 0.04, x, baseY + 1.06, z + 0.26, deskMat, 0.01);
      addRounded(target, 0.44, 0.34, 0.04, x - 0.51, baseY + 1.06, z + 0.23, deskMat, 0.01);
      addRounded(target, 0.44, 0.34, 0.04, x + 0.51, baseY + 1.06, z + 0.23, deskMat, 0.01);
      addBox(target, 0.42, 0.016, 0.14, x, baseY + 0.77, z - 0.1, kbMat, false);
      break;
    }

    case 'sectional_sofa': {
      buildSectionalSofa(target, x, baseY, z, fx.rotY ?? 0, {
        mainLen: p.mainLen ?? d,
        mainD: p.mainD ?? w,
        chaiseLen: p.chaiseLen ?? 1.92,
        chaiseW: p.chaiseW ?? 0.96,
        chaiseSide: p.chaiseSide ?? 'north',
        material: mats.sofa || matKey,
        pillowMat: mats.pillow || 'cushion_cream'
      });
      break;
    }

    case 'swivel_armchair': {
      buildSwivelArmchair(target, x, baseY, z, fx.rotY ?? 0, matKey);
      break;
    }

    case 'glass_coffee_table': {
      buildGlassCoffeeTable(target, x, baseY, z, fx.rotY ?? 0);
      break;
    }

    case 'arched_floor_lamp': {
      buildArchedFloorLamp(target, x, baseY, z, fx.rotY ?? 0);
      break;
    }

    case 'tv_glass_stand': {
      buildTvGlassStand(target, x, baseY, z, fx.rotY ?? 0, p.tvWidth ?? d);
      break;
    }

    case 'fireplace_mantel': {
      buildFireplaceMantel(target, x, baseY, z, w, d, unitCeil, fx.rotY ?? 0);
      break;
    }

    case 'dining_table_set': {
      buildDiningTableSet(target, x, baseY, z, w, d, fx.rotY ?? 0);
      break;
    }

    case 'wine_rack_grid': {
      buildWineRackGrid(target, x, baseY, z, w, h, d, fx.rotY ?? 0);
      break;
    }

    case 'american_fridge': {
      buildAmericanFridge(target, x, baseY, z, w, h, d, fx.rotY ?? 0);
      break;
    }

    case 'kitchen_east_run': {
      buildKitchenEastRun(target, x, baseY, z, d, w);
      break;
    }

    case 'kitchen_west_galley': {
      buildKitchenWestGalley(target, x, baseY, z, d, w);
      break;
    }

    case 'ceiling_fandelier': {
      buildCeilingFandelier(target, x, baseY, z, p.radius ?? 0.26);
      break;
    }

    case 'linear_pendant': {
      buildLinearPendant(target, x, baseY, z, p.length ?? 1.05, p.drop ?? 0.92);
      break;
    }

    case 'wall_clock': {
      buildWallClock(target, x, baseY, z, fx.rotY ?? 0, p.radius ?? 0.17);
      break;
    }

    case 'hallway_1a_stairs_up': {
      buildHallway1aStairsUp(target, x, baseY, z, unitCeil);
      break;
    }

    case 'hallway_1a_stairwell_down': {
      buildHallway1aStairwellDown(target, x, baseY, z);
      break;
    }

    case 'hallway_1a_north_storage': {
      buildHallway1aNorthStorage(target, x, baseY, z);
      break;
    }

    case 'hallway_1a_wall_shelves': {
      buildHallway1aWallShelves(target, x, baseY, z);
      break;
    }

    case 'cordless_vacuum_dock': {
      buildCordlessVacuumDock(target, x, baseY, z);
      break;
    }

    case 'tech_room_storage': {
      buildTechRoomStorage(target, x, baseY, z);
      break;
    }

    case 'hallway_1a_ceiling': {
      buildHallway1aCeiling(target, x, baseY, z);
      break;
    }

    case 'kitchen_1c_east_run': {
      buildKitchen1cEastRun(target, x, baseY, z);
      break;
    }

    case 'shower_1c_enclosure': {
      buildShower1cEnclosure(target, x, baseY, z);
      break;
    }

    case 'cv_1c_boiler': {
      buildCv1cBoiler(target, x, baseY, z);
      break;
    }

    case 'wall_ac_unit': {
      buildWallACUnit(target, x, baseY, z, fx.rotY ?? 0);
      break;
    }

    case 'stair_1c_trim': {
      buildStair1cTrim(target, x, baseY, z, p.totalRise ?? 2.95);
      break;
    }

    case 'stair_1c_balustrade_2f': {
      buildStair1cBalustrade2F(target, x, baseY, z);
      break;
    }

    case 'terrace_dormer_roof': {
      buildTerraceDormerRoof(target, x, baseY, z);
      break;
    }

    case 'terrace_green_awning': {
      buildTerraceGreenAwning(target, x, baseY, z);
      break;
    }

    case 'terrace_dining_set': {
      buildTerraceDiningSet(target, x, baseY, z);
      break;
    }

    case 'terrace_olive_tree': {
      buildTerraceOliveTree(target, x, baseY, z);
      break;
    }

    case 'terrace_trellis_wall': {
      buildTerraceTrellisWall(target, x, baseY, z);
      break;
    }

    case 'terrace_fence_details': {
      buildTerraceFenceDetails(target, x, baseY, z);
      break;
    }

    case 'verk_302_details': {
      buildVerk302Details(target, x, baseY, z);
      break;
    }

    case 'verk_301_stairwell': {
      buildVerk301Stairwell(target, x, baseY, z);
      break;
    }

    case 'living_1c_wall_details': {
      buildLiving1cWallDetails(target, x, baseY, z);
      break;
    }

    case 'living_1c_ceiling_details': {
      buildLiving1cCeilingDetails(target, x, baseY, z);
      break;
    }

    case 'loft_1c_306_architecture': {
      buildLoft1c306Architecture(target, x, baseY, z);
      break;
    }

    case 'loft_1c_306_ceiling_details': {
      buildLoft1c306CeilingDetails(target, x, baseY, z);
      break;
    }

    case 'loft_1c_307_details': {
      buildLoft1c307Details(target, x, baseY, z);
      break;
    }

    case 'terrace_bar_exterior': {
      buildTerraceBarExterior(target, x, baseY, z);
      break;
    }

    case 'roof_rafter': {
      const mesh = addBox(target, w, h, d, x, baseY, z, matKey, false);
      if (p.rotZ) mesh.rotation.z = p.rotZ;
      if (p.rotX) mesh.rotation.x = p.rotX;
      break;
    }

    default:
      break;
  }
}

function addWallSconce(parent, exteriorLights, x, y, z, outX, outZ) {
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.24, 0.09), getMaterial('dark_metal'));
  body.position.set(x, y, z);
  body.receiveShadow = true;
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
  const barkMat = getCachedStandardMaterial(0x4e3c2e, { roughness: 0.94 });
  const greens = [0x3b5e36, 0x4a6f3f];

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
    const b = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05 * scale, 0.08 * scale, 1.2 * scale, 7),
      barkMat
    );
    b.position.set(bx * scale, by * scale, bz * scale);
    b.rotation.set(rx, 0, rz);
    b.castShadow = true;
    b.receiveShadow = true;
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
    const mat = getCachedStandardMaterial(greens[idx % greens.length], {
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

function addPlanterBed(
  parent,
  x,
  z,
  w,
  d,
  boxMaterial = 'painted_grey_brick',
  soilMaterial = 'dark_timber_plank'
) {
  addBox(parent, w, 0.32, d, x, 0.14, z, boxMaterial, true);
  addBox(parent, w - 0.12, 0.08, d - 0.12, x, 0.28, z, soilMaterial, false);
  const shrubMat = getCachedStandardMaterial(0x3b5e36, {
    roughness: 0.86,
    flatShading: true
  });
  const count = Math.max(2, Math.min(50, Math.round(Math.max(w, d) / 0.62)));
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0 : i / (count - 1) - 0.5;
    const sx = w >= d ? x + t * (w - 0.55) : x;
    const sz = d > w ? z + t * (d - 0.55) : z;
    const s = new THREE.Mesh(new THREE.DodecahedronGeometry(0.24 + (i % 2) * 0.05, 0), shrubMat);
    s.position.set(sx, 0.42, sz);
    s.scale.set(1.15, 0.78, 1.05);
    s.castShadow = true;
    s.receiveShadow = true;
    parent.add(s);
  }
}

function addBollardLight(parent, exteriorLights, x, z) {
  const post = new THREE.Mesh(
    new THREE.CylinderGeometry(0.055, 0.06, 0.68, 10),
    getMaterial('dark_metal')
  );
  post.position.set(x, 0.32, z);
  post.castShadow = true;
  post.receiveShadow = true;
  const glow = new THREE.Mesh(
    new THREE.CylinderGeometry(0.056, 0.056, 0.1, 10),
    getMaterial('led_warm')
  );
  glow.position.set(x, 0.58, z);
  parent.add(post, glow);
  const pl = new THREE.PointLight(0xffcf94, 0.9, 4.2, 1.8);
  pl.position.set(x, 0.64, z);
  parent.add(pl);
  exteriorLights.push(pl);
}

/**
 * Dispose deduplicated geometries, explicitly disposable materials, and lights inside a group
 * before clearing it. Cached materials/textures (proceduralMaterials.js, contactShadowMat) are untouched.
 */
function disposeGroupResources(group) {
  if (!group) return;
  const geometries = new Set();
  const materials = new Set();

  group.traverse(obj => {
    if (obj.geometry) geometries.add(obj.geometry);
    if (obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (mat?.userData?.disposable === true) materials.add(mat);
      }
    }
    if (obj.isLight && typeof obj.dispose === 'function') {
      obj.dispose();
    }
  });

  for (const geo of geometries) geo.dispose();
  for (const mat of materials) mat.dispose();
}

function buildExteriorEnvironment(exteriorEnvGroup, exteriorLights, exterior = {}, floorsById = {}) {
  disposeGroupResources(exteriorEnvGroup);
  exteriorEnvGroup.clear();

  if (exterior.ground) {
    const g = exterior.ground;
    const [gw, gd] = g.size;
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(gw, gd),
      getMaterial(g.material || 'ground_pavement')
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(g.pos[0], g.y ?? -0.02, g.pos[1]);
    ground.receiveShadow = true;
    exteriorEnvGroup.add(ground);
  }

  for (const item of exterior.street || []) {
    const [w, h, d] = item.size;
    addBox(exteriorEnvGroup, w, h, d, item.pos[0], item.y, item.pos[1], item.material, item.castShadow ?? false);
  }

  for (const item of exterior.neighbors || []) {
    const [w, h, d] = item.size;
    addBox(exteriorEnvGroup, w, h, d, item.pos[0], item.y, item.pos[1], item.material, item.castShadow ?? true);
  }

  for (const item of exterior.foundation || []) {
    const [w, h, d] = item.size;
    addBox(exteriorEnvGroup, w, h, d, item.pos[0], item.y, item.pos[1], item.material, item.castShadow ?? true);
  }

  if (exterior.spandrelBands) {
    const sb = exterior.spandrelBands;
    const bandKey = sb.material || 'dutch_brown_brick';
    const bh = sb.height ?? 0.192;
    const bt = sb.thickness ?? 0.194;
    const elevations = sb.elevations || [
      floorsById['1F'] ? floorsById['1F'].elevation - 0.102 : 2.798,
      floorsById['2F'] ? floorsById['2F'].elevation - 0.102 : 5.748
    ];
    elevations.forEach(by => {
      addBox(exteriorEnvGroup, bt, bh, 6.4, 0.09, by, 3.2, bandKey, true);
      addBox(exteriorEnvGroup, bt, bh, 6.4, 6.11, by, 3.2, bandKey, true);
      addBox(exteriorEnvGroup, 6.0, bh, bt, 3.1, by, 0.09, bandKey, true);
      addBox(exteriorEnvGroup, 6.0, bh, bt, 3.1, by, 6.31, bandKey, true);
    });
  }

  for (const p of exterior.planters || []) {
    addPlanterBed(
      exteriorEnvGroup,
      p.pos[0],
      p.pos[1],
      p.size[0],
      p.size[1],
      p.boxMaterial,
      p.soilMaterial
    );
  }

  if (exterior.courtyard) {
    const { lawn, steppingStones, fence } = exterior.courtyard;
    if (lawn) {
      const [w, h, d] = lawn.size;
      addBox(exteriorEnvGroup, w, h, d, lawn.pos[0], lawn.y, lawn.pos[1], lawn.material, lawn.castShadow ?? false);
    }
    if (steppingStones) {
      const ss = steppingStones;
      const [w, h, d] = ss.size;
      const ssCount = Math.max(0, Math.min(200, Math.floor(Number(ss.count) || 0)));
      const stoneMatrices = [];
      for (let i = 0; i < ssCount; i++) {
        stoneMatrices.push(new THREE.Matrix4().makeTranslation(ss.startX + i * ss.stepX, ss.y, ss.z));
      }
      if (stoneMatrices.length > 0) {
        exteriorEnvGroup.add(
          createInstancedGroup(new THREE.BoxGeometry(w, h, d), getMaterial(ss.material), stoneMatrices, {
            castShadow: ss.castShadow ?? false,
            receiveShadow: true,
            name: 'courtyard_stepping_stones'
          })
        );
      }
    }
    if (fence) {
      const [w, h, d] = fence.size;
      addBox(exteriorEnvGroup, w, h, d, fence.pos[0], fence.y, fence.pos[1], fence.material, fence.castShadow ?? true);
    }
  }

  for (const t of exterior.trees || []) {
    buildStreetTree(exteriorEnvGroup, t.pos[0], t.pos[1], t.scale ?? 1.0);
  }

  for (const b of exterior.bollards || []) {
    addBollardLight(exteriorEnvGroup, exteriorLights, b.pos[0], b.pos[1]);
  }

  for (const s of exterior.sconces || []) {
    addWallSconce(
      exteriorEnvGroup,
      exteriorLights,
      s.pos[0],
      s.y,
      s.pos[1],
      s.normal[0],
      s.normal[1]
    );
  }

  if (exterior.streetFacade) {
    buildStreetFacadeDetails(exteriorEnvGroup, exteriorLights, exterior.streetFacade);
  }
}

function addStreetLantern(parent, exteriorLights, x, y, z) {
  const ironMat = getMaterial('dark_metal');
  const glassMat = getMaterial('led_warm');
  // Ornate angled wall bracket
  addBox(parent, 0.36, 0.035, 0.035, x + 0.18, y - 0.32, z, ironMat, true);
  const strut = addBox(parent, 0.42, 0.028, 0.028, x + 0.16, y - 0.16, z, ironMat, false);
  strut.rotation.z = 0.68;
  addBox(parent, 0.04, 0.36, 0.04, x + 0.35, y - 0.24, z, ironMat, false);
  // Classic hexagonal tapered Dutch lantern cage + cap
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.095, 0.34, 4), glassMat);
  body.position.set(x, y, z);
  body.rotation.y = Math.PI / 4;
  parent.add(body);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.16, 4), ironMat);
  cap.position.set(x, y + 0.22, z);
  cap.rotation.y = Math.PI / 4;
  cap.castShadow = true;
  cap.receiveShadow = true;
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.03, 4), ironMat);
  collar.position.set(x, y + 0.15, z);
  collar.rotation.y = Math.PI / 4;
  collar.castShadow = true;
  collar.receiveShadow = true;
  parent.add(cap, collar);
  const pl = new THREE.PointLight(0xffcf94, 1.3, 6.2, 1.7);
  pl.position.set(x - 0.08, y - 0.05, z);
  parent.add(pl);
  exteriorLights.push(pl);
}

function buildStreetFacadeDetails(parent, exteriorLights, sf) {
  const trimMat = getMaterial('exterior_white_trim');
  const stoneMat = getMaterial('dark_stone_sill');
  const ironMat = getMaterial('dark_metal');
  const brownMat = getMaterial('dutch_brown_brick');
  const doorGreen = getMaterial('front_door_green');
  const zincMat = getMaterial('chrome');

  // 1. Projecting white Dutch wooden cornice (daklijst) + carved corbel brackets (klossen)
  if (sf.cornice) {
    const c = sf.cornice;
    addBox(parent, 0.32, 0.22, c.depth, c.x, c.y, c.z, trimMat, true);
    addBox(parent, 0.4, 0.08, c.depth + 0.04, c.x - 0.03, c.y + 0.14, c.z, trimMat, true);
    const n = Math.max(0, Math.min(100, Math.floor(Number(c.bracketCount ?? 6) || 0)));
    const bracketMatrices = [];
    for (let i = 0; i < n; i++) {
      const bz = c.z - c.depth / 2 + 0.32 + (i / Math.max(1, n - 1)) * (c.depth - 0.64);
      bracketMatrices.push(new THREE.Matrix4().makeTranslation(c.x + 0.06, c.y - 0.16, bz));
    }
    if (bracketMatrices.length > 0) {
      parent.add(
        createInstancedGroup(new THREE.BoxGeometry(0.22, 0.18, 0.09), trimMat, bracketMatrices, {
          castShadow: true,
          receiveShadow: true,
          name: 'street_cornice_brackets'
        })
      );
    }
  }

  // 2. Two stone entry steps outside 0F residence front door
  if (sf.frontSteps) {
    const fs = sf.frontSteps;
    addBox(parent, 0.46, 0.12, fs.width + 0.1, fs.x, 0.06, fs.z, stoneMat, true);
    addBox(parent, 0.28, 0.11, fs.width + 0.04, fs.x + 0.09, 0.175, fs.z, stoneMat, true);
  }

  // 3. Ground-floor blind cream 4-pane shuttered window (Photo 1 middle bay) — real 3D recessed frame
  if (sf.blindWindow) {
    const bw = sf.blindWindow;
    const cy = bw.sillY + bw.height / 2;
    const fx = bw.x;
    const fT = 0.085;
    // Recessed cream shutter panel behind white timber frame
    addBox(parent, 0.04, bw.height - 0.06, bw.width - 0.06, fx + 0.04, cy, bw.z, getMaterial('white_plaster'), false);
    // Proud outer perimeter frame (top, bottom, left, right)
    addBox(parent, 0.09, fT, bw.width + 0.08, fx, bw.sillY + bw.height, bw.z, trimMat, true);
    addBox(parent, 0.09, fT, bw.width + 0.08, fx, bw.sillY + 0.02, bw.z, trimMat, true);
    addBox(parent, 0.09, bw.height, fT, fx, cy, bw.z - bw.width / 2, trimMat, true);
    addBox(parent, 0.09, bw.height, fT, fx, cy, bw.z + bw.width / 2, trimMat, true);
    // Center vertical mullion + horizontal transom bar (4 crisp recessed panels)
    addBox(parent, 0.075, bw.height - 0.04, 0.055, fx + 0.008, cy, bw.z, trimMat, true);
    addBox(parent, 0.075, 0.055, bw.width - 0.04, fx + 0.008, bw.sillY + bw.height * 0.64, bw.z, trimMat, true);
    // Thick weathered stone sill + brown brick soldier-course lintel
    addBox(parent, 0.18, 0.09, bw.width + 0.18, fx - 0.04, bw.sillY - 0.035, bw.z, stoneMat, true);
    addBox(parent, 0.03, 0.14, bw.width + 0.08, fx + 0.02, bw.sillY + bw.height + 0.11, bw.z, brownMat, false);
  }

  // 4. Ground-floor 4-pane shop display window (Photo 1 right bay) — clean dark tinted glazing, zero z-fighting
  if (sf.shopWindow) {
    const sw = sf.shopWindow;
    const cy = sw.sillY + sw.height / 2;
    const fx = sw.x;
    const fT = 0.09;
    // Wall face is at x = -0.01; keep backing ([-0.028..-0.016]) and glass ([-0.044..-0.036]) well clear
    addBox(parent, 0.012, sw.height - 0.06, sw.width - 0.06, fx + 0.018, cy, sw.z, getMaterial('exterior_window_dark'), false);
    addBox(parent, 0.008, sw.height - 0.06, sw.width - 0.06, fx, cy, sw.z, getMaterial('glass'), false);
    // Proud outer perimeter frame + center mullion + upper transom bar (front face at x = -0.092)
    addBox(parent, 0.08, fT, sw.width + 0.1, fx - 0.012, sw.sillY + sw.height, sw.z, trimMat, true);
    addBox(parent, 0.08, fT, sw.width + 0.1, fx - 0.012, sw.sillY + 0.02, sw.z, trimMat, true);
    addBox(parent, 0.08, sw.height, fT, fx - 0.012, cy, sw.z - sw.width / 2, trimMat, true);
    addBox(parent, 0.08, sw.height, fT, fx - 0.012, cy, sw.z + sw.width / 2, trimMat, true);
    addBox(parent, 0.065, sw.height - 0.04, 0.06, fx - 0.008, cy, sw.z, trimMat, true);
    addBox(parent, 0.065, 0.055, sw.width - 0.04, fx - 0.008, sw.sillY + sw.height * 0.66, sw.z, trimMat, true);
    // Thick weathered stone sill + brown brick soldier-course lintel
    addBox(parent, 0.18, 0.095, sw.width + 0.18, fx - 0.04, sw.sillY - 0.035, sw.z, stoneMat, true);
    addBox(parent, 0.03, 0.14, sw.width + 0.1, fx + 0.02, sw.sillY + sw.height + 0.11, sw.z, brownMat, false);
  }

  // 5. North extension ground-floor recessed shop door (INGANG) + brick ledge under 1.05b timber slats
  if (sf.extensionDoor) {
    const ed = sf.extensionDoor;
    const fx = ed.x;
    const fT = 0.075;
    // Recessed dark doorway depth
    addBox(parent, 0.08, ed.height - 0.02, ed.width - 0.02, fx + 0.03, ed.height / 2 + 0.02, ed.z, getMaterial('black_blind'), false);
    // Dark green/black outer door casing (top, left, right)
    addBox(parent, 0.13, fT, ed.width + 0.12, fx - 0.015, ed.height + 0.02, ed.z, doorGreen, true);
    addBox(parent, 0.13, ed.height + 0.04, fT, fx - 0.015, ed.height / 2 + 0.02, ed.z - ed.width / 2, doorGreen, true);
    addBox(parent, 0.13, ed.height + 0.04, fT, fx - 0.015, ed.height / 2 + 0.02, ed.z + ed.width / 2, doorGreen, true);
    // Subtle silver door handle + warm transom hint inside ajar shop entrance
    addBox(parent, 0.04, 0.025, 0.09, fx + 0.005, 1.02, ed.z + ed.width * 0.28, zincMat, false);
    addBox(parent, 0.02, 0.14, 0.42, fx + 0.01, ed.height - 0.28, ed.z - 0.1, getMaterial('led_warm'), false);
    // Small stone threshold step
    addBox(parent, 0.16, 0.05, ed.width + 0.08, fx - 0.03, 0.025, ed.z, stoneMat, false);
    // Small intercom bell beside doorway
    addBox(parent, 0.05, 0.11, 0.08, fx - 0.06, 1.38, ed.z - ed.width / 2 - 0.18, trimMat, false);
    addBox(parent, 0.055, 0.07, 0.05, fx - 0.065, 1.38, ed.z - ed.width / 2 - 0.18, ironMat, false);
  }
  if (sf.extensionLedge) {
    const el = sf.extensionLedge;
    addBox(parent, 0.22, 0.14, el.depth, el.x, el.y, el.z, brownMat, true);
    // Horizontal rain gutter across top of 1.05b vertical slats
    const gut = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, el.depth + 0.06, 10), zincMat);
    gut.rotation.x = Math.PI / 2;
    gut.position.set(el.x - 0.09, el.y + 2.48, el.z);
    parent.add(gut);
  }

  // 6. Zinc vertical downspouts
  for (const dp of sf.downspouts || []) {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, dp.height, 10), zincMat);
    pipe.position.set(dp.x, dp.height / 2, dp.z);
    pipe.castShadow = true;
    pipe.receiveShadow = true;
    parent.add(pipe);
  }

  // 7. Vintage black wrought-iron Dutch street lanterns
  for (const ln of sf.streetLanterns || []) {
    addStreetLantern(parent, exteriorLights, ln.pos[0], ln.y, ln.pos[1]);
  }

  // 8. South neighbor windows & wrought-iron wall anchors (muurankers) — recessed dark glass frames
  for (const nw of sf.southNeighborWindows || []) {
    const fT = 0.07;
    addBox(parent, 0.012, nw.h - 0.06, nw.w - 0.06, nw.x + 0.006, nw.y, nw.z, getMaterial('exterior_window_dark'), false);
    addBox(parent, 0.008, nw.h - 0.06, nw.w - 0.06, nw.x - 0.01, nw.y, nw.z, getMaterial('glass'), false);
    addBox(parent, 0.075, fT, nw.w + 0.06, nw.x - 0.02, nw.y + nw.h / 2, nw.z, trimMat, false);
    addBox(parent, 0.075, fT, nw.w + 0.06, nw.x - 0.02, nw.y - nw.h / 2, nw.z, trimMat, false);
    addBox(parent, 0.075, nw.h, fT, nw.x - 0.02, nw.y, nw.z - nw.w / 2, trimMat, false);
    addBox(parent, 0.075, nw.h, fT, nw.x - 0.02, nw.y, nw.z + nw.w / 2, trimMat, false);
    addBox(parent, 0.065, nw.h, 0.04, nw.x - 0.016, nw.y, nw.z, trimMat, false);
    addBox(parent, 0.065, 0.04, nw.w, nw.x - 0.016, nw.y + nw.h * 0.2, nw.z, trimMat, false);
    addBox(parent, 0.16, 0.08, nw.w + 0.16, nw.x - 0.04, nw.y - nw.h / 2 - 0.02, nw.z, stoneMat, true);
  }
  [
    [2.65, 6.9],
    [5.85, 6.9],
    [3.05, 10.65],
    [5.45, 10.65],
    [3.2, 13.5],
    [5.3, 13.5],
    [3.4, 15.1],
    [4.95, 15.1]
  ].forEach(([ay, az]) => {
    addBox(parent, 0.04, 0.42, 0.042, -0.02, ay, az, ironMat, false);
  });

  // 8b. 1a / 135 West street South-West corner details (Photos 2 & 3)
  // Grey utility box right at the 1b/135 seam
  addBox(parent, 0.24, 0.72, 0.52, -0.13, 0.36, 6.68, getMaterial('zinc_metal'), true);
  // South-West downspout & vintage Dutch corner lantern
  const cornerPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 4.95, 10), zincMat);
  cornerPipe.position.set(-0.06, 2.475, 15.25);
  cornerPipe.castShadow = true;
  cornerPipe.receiveShadow = true;
  parent.add(cornerPipe);
  addStreetLantern(parent, exteriorLights, -0.44, 4.72, 15.42);
  // Cream ashlar SW corner pilaster / stepped gable trim
  addBox(parent, 0.14, 7.62, 0.22, -0.06, 3.81, 17.82, getMaterial('cream_ashlar_stucco'), true);
  addBox(parent, 0.34, 0.14, 0.42, -0.12, 7.62, 17.82, trimMat, true);

  // 8c. 1c West street facade details (Photo 1): dark brown eaves cornice + corbels, vent pipe, green shutters & planting bed
  addBox(parent, 0.36, 0.14, 8.9, -0.16, 5.72, -6.1, 'dark_timber_plank', true);
  addBox(parent, 0.16, 0.1, 8.9, -0.08, 5.56, -6.1, 'dark_timber_plank', true);
  for (let i = 0; i < 6; i++) {
    const cz = -9.9 + i * 1.5;
    addBox(parent, 0.24, 0.22, 0.1, -0.12, 5.54, cz, 'dark_timber_plank', true);
  }
  // Small galvanized roof vent pipe on 1c South-West edge
  const vent1c = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.72, 10), zincMat);
  vent1c.position.set(-0.05, 6.08, -2.55);
  vent1c.receiveShadow = true;
  parent.add(vent1c);
  // Dark forest-green wooden flanking shutters on 1c 1F South tall glass door (world z = -6.39..-5.45)
  addBox(parent, 0.05, 2.28, 0.36, -0.035, 4.13, -6.61, doorGreen, true);
  addBox(parent, 0.05, 2.28, 0.36, -0.035, 4.13, -5.23, doorGreen, true);

  // 9. Low brick-edged street planting strips + ornamental grass tufts + slender arching sapling (Photo 2 & 1c Photo 1)
  const grassMat = getCachedStandardMaterial(0x3b5e36, { roughness: 0.86, flatShading: true });
  [
    [-0.24, -1.25, 0.44, 0.8],
    [-0.24, 0.02, 0.42, 0.62],
    [-0.24, 1.85, 0.42, 1.1],
    [-0.24, -5.5, 0.46, 5.4]
  ].forEach(([bx, bz, bw, bd]) => {
    addBox(parent, bw, 0.08, bd, bx, 0.04, bz, brownMat, false);
    addBox(parent, bw - 0.06, 0.06, bd - 0.06, bx, 0.055, bz, 'dark_timber_plank', false);
    const tuftCount = bd > 2 ? 3 : 1;
    for (let t = 0; t < tuftCount; t++) {
      const tz = bz + (tuftCount === 1 ? 0 : (t - 1) * (bd * 0.32));
      const tuft = new THREE.Mesh(new THREE.DodecahedronGeometry(0.16, 0), grassMat);
      tuft.position.set(bx, 0.15, tz);
      tuft.scale.set(1.0, 0.68, tuftCount === 1 ? bd * 1.15 : 1.5);
      parent.add(tuft);
    }
  });

  if (sf.sapling) {
    const barkMat = getCachedStandardMaterial(0x6b6355, { roughness: 0.94 });
    const leafMat = getCachedStandardMaterial(0x456235, { roughness: 0.82, side: THREE.DoubleSide });
    const sx = sf.sapling.x;
    const sz = sf.sapling.z;
    // Slender curving trunk + arching upper twig spanning gently across the front door transom
    const trunkCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx, 0.06, sz),
      new THREE.Vector3(sx - 0.02, 0.85, sz + 0.04),
      new THREE.Vector3(sx - 0.03, 1.55, sz + 0.12),
      new THREE.Vector3(sx - 0.02, 1.98, sz + 0.42),
      new THREE.Vector3(sx - 0.01, 1.94, sz + 0.88)
    ]);
    parent.add(new THREE.Mesh(new THREE.TubeGeometry(trunkCurve, 16, 0.013, 6, false), barkMat));
    const leftTwig = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx - 0.03, 1.62, sz + 0.14),
      new THREE.Vector3(sx - 0.02, 1.76, sz - 0.18),
      new THREE.Vector3(sx - 0.02, 1.7, sz - 0.42)
    ]);
    parent.add(new THREE.Mesh(new THREE.TubeGeometry(leftTwig, 10, 0.008, 5, false), barkMat));
    // Delicate small leaf blades attached directly along the branches
    const ls = new THREE.Shape();
    ls.moveTo(0, 0);
    ls.quadraticCurveTo(0.032, 0.04, 0, 0.1);
    ls.quadraticCurveTo(-0.032, 0.04, 0, 0);
    const leafGeo = new THREE.ShapeGeometry(ls, 3);
    const leafSpots = [
      [0.02, 1.72, -0.34, 0.4, 0.5],
      [-0.02, 1.75, -0.2, -0.5, 0.2],
      [0.01, 1.68, -0.05, 0.3, -0.3],
      [-0.03, 1.88, 0.28, 0.5, 0.4],
      [0.01, 1.97, 0.48, -0.4, 0.6],
      [-0.02, 1.95, 0.64, 0.4, -0.4],
      [0.02, 1.92, 0.8, -0.3, 0.3],
      [-0.02, 1.88, 0.92, 0.6, 0.2]
    ];
    leafSpots.forEach(([dx, ly, dz, rx, rz]) => {
      const leaf = new THREE.Mesh(leafGeo, leafMat);
      leaf.position.set(sx + dx, ly, sz + dz);
      leaf.rotation.set(rx, Math.PI / 2, rz);
      parent.add(leaf);
    });
  }
}

/**
 * Rebuild the entire 3D house hierarchy from houseData.json (v1.2.0+).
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
  disposeGroupResources(houseRoot);
  houseRoot.clear();

  const layers = {};
  const floorRoots = {};
  const wallHitMeshes = [];
  const collisionSegments = [];
  const interiorLights = [];
  const exteriorLights = [];
  const unitObjects = [];
  const skipObjects = new WeakSet();

  const tagUnit = (obj, unitId, presetTag = 'both') => {
    const uid = unitId || '1b';
    obj.userData.unitId = uid;
    if (!obj.userData.presetTag) obj.userData.presetTag = presetTag;
    if (!obj.userData.presetScope) obj.userData.presetScope = presetTag;
    unitObjects.push({ obj, unitId: uid });
    return obj;
  };

  const overrides = house.renovationPresets?.[preset]?.roomOverrides || {};
  const floorsById = getFloorMap(house);
  const roomMap = getRoomMap(house);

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
      const uid = room.unitId || '1b';
      const roomElev = resolveUnitElevation(room, floorData, roomMap);
      const roomCeilH = resolveUnitCeilingHeight(room, floorData, roomMap);
      const yBase = roomElev + (room.floorOffset || 0);
      const effectiveFloorMat = (Object.hasOwn(overrides, room.id) && overrides[room.id]?.floorMaterial) || room.floorMaterial;

      if (room.hasFloorSlab !== false) {
        const floorSlab = createRoomSlab(room, 0.14, yBase - 0.07, effectiveFloorMat, true);
        tagUnit(floorSlab, uid);
        groupSet.floors.add(floorSlab);
      }

      if (room.hasCeilingSlab !== false) {
        const ceilSlab = createRoomSlab(
          room,
          0.08,
          roomElev + roomCeilH + 0.04,
          room.ceilingMaterial || 'white_plaster',
          false
        );
        tagUnit(ceilSlab, uid);
        groupSet.ceilings.add(ceilSlab);
      }

      if (room.ceilingLight?.enabled) {
        const cl = room.ceilingLight;
        const [cx, cz] = getRoomCenter(room);
        const pl = new THREE.PointLight(
          0xffe6bd,
          cl.intensity ?? 2.5,
          cl.distance ?? 9.2,
          cl.decay ?? 1.5
        );
        pl.position.set(cx, roomElev + roomCeilH + (cl.yOffset ?? -0.28), cz);
        tagUnit(pl, uid);
        groupSet.lights.add(pl);
        interiorLights.push(pl);

        if (cl.disc !== false) {
          const disc = new THREE.Mesh(
            new THREE.CylinderGeometry(0.11, 0.11, 0.025, 16),
            getMaterial('led_warm')
          );
          disc.position.set(cx, roomElev + roomCeilH - 0.014, cz);
          tagUnit(disc, uid);
          groupSet.ceilings.add(disc);
        }
      }
    }
  }

  // Build all walls active in the current preset
  const wallSelectionMap = new Map();
  const wallContext = {
    house,
    preset,
    selectedWallId,
    allowSelectionHighlight,
    wallHitMeshes,
    collisionSegments
  };
  for (const wall of house.walls) {
    if (!isActiveInPreset(wall, preset)) continue;
    const floorData = floorsById[wall.floor];
    if (!floorData || !layers[wall.floor]) continue;
    const beforeHitIdx = wallHitMeshes.length;
    const wallGroup = buildWallMesh(wall, floorData, wallContext);
    tagUnit(wallGroup, wall.unitId, wall.presetOnly || 'both');
    layers[wall.floor].walls.add(wallGroup);

    const meshes = wallHitMeshes.slice(beforeHitIdx);
    for (const mesh of meshes) {
      skipObjects.add(mesh);
    }
    wallGroup.traverse(child => {
      if (child.userData?.isInteractiveDoor || child.userData?.interactiveDoor) {
        skipObjects.add(child);
      }
    });
    const isRemoved = !!wall.removed;
    const { matA: matAKey, matB: matBKey } = resolveWallMaterials(wall, house, preset);
    const origMats = meshes.map((mesh, idx) => {
      if (isRemoved) return getMaterial('removed_ghost');
      if (selectedWallId === wall.id && allowSelectionHighlight) {
        return getMaterial(idx === 0 ? matAKey : matBKey);
      }
      return mesh.material;
    });
    wallSelectionMap.set(wall.id, {
      wallId: wall.id,
      meshes,
      origMats
    });
  }

  // Roof caps for Exterior mode (mounted inside houseRoot so roofGroup.visible = isExt works)
  const roofGroup = new THREE.Group();
  roofGroup.name = 'roof_cap';
  for (const rc of house.exterior?.roofCaps || []) {
    const floorData = floorsById[rc.floor];
    if (!floorData) continue;
    const rcElev = resolveUnitElevation(rc, floorData, roomMap);
    const ceilH = resolveUnitCeilingHeight(rc, floorData, roomMap);
    const yBase =
      rc.anchorY === 'floor'
        ? rcElev + (rc.yOffset || 0)
        : rcElev + ceilH + (rc.yOffset || 0);
    const [rw, rh, rd] = rc.size;
    const cap = addBox(roofGroup, rw, rh, rd, rc.pos[0], yBase, rc.pos[1], rc.material || 'roof_dark');
    if (rc.rotX) cap.rotation.x = rc.rotX;
    if (rc.rotZ) cap.rotation.z = rc.rotZ;
    tagUnit(cap, rc.unitId);
  }
  houseRoot.add(roofGroup);

  // Helper to tag all newly appended children across any layer during stair/fixture builds
  const snapshotLayerCounts = () => {
    const counts = {};
    for (const [fid, gs] of Object.entries(layers)) {
      counts[fid] = {
        floors: gs.floors.children.length,
        walls: gs.walls.children.length,
        ceilings: gs.ceilings.children.length,
        fixtures: gs.fixtures.children.length,
        furniture: gs.furniture.children.length,
        lights: gs.lights.children.length
      };
    }
    return counts;
  };
  const tagNewLayerChildren = (before, unitId, presetTag = 'both', fixtureId = null) => {
    for (const [fid, gs] of Object.entries(layers)) {
      for (const lk of ['floors', 'walls', 'ceilings', 'fixtures', 'furniture', 'lights']) {
        const layerGrp = gs[lk];
        const arr = layerGrp.children;
        const startIdx = before[fid][lk];
        const addedCount = arr.length - startIdx;
        if (addedCount <= 0) continue;

        if (fixtureId && addedCount > 1 && lk !== 'lights') {
          const fxGroup = new THREE.Group();
          fxGroup.name = `fixture_${fixtureId}`;
          const moved = arr.slice(startIdx);
          for (const child of moved) {
            layerGrp.remove(child);
            fxGroup.add(child);
          }
          layerGrp.add(fxGroup);
          tagUnit(fxGroup, unitId, presetTag);
          fxGroup.userData.fixtureId = fixtureId;
          continue;
        }

        for (let i = startIdx; i < arr.length; i++) {
          const obj = arr[i];
          tagUnit(obj, unitId, presetTag);
          if (fixtureId) {
            obj.userData.fixtureId = fixtureId;
          }
        }
      }
    }
  };

  // Build stairs, fixtures/furniture, and exterior environment from houseData/estate
  for (const stair of house.stairs || []) {
    const before = snapshotLayerCounts();
    buildStairFromSchema(stair, layers, floorsById, roomMap, preset, overrides);
    tagNewLayerChildren(before, stair.unitId, stair.presetOnly || 'both');
  }
  for (const fx of house.fixtures || []) {
    const before = snapshotLayerCounts();
    buildFixtureFromSchema(fx, layers, floorsById, roomMap, preset);
    const isEditableFurniture = (fx.params?.mountLayer || fx.layer) === 'furniture' || fx.editable === true;
    tagNewLayerChildren(
      before,
      fx.unitId,
      fx.presetOnly || 'both',
      isEditableFurniture ? fx.id : null
    );
  }
  buildExteriorEnvironment(exteriorEnvGroup, exteriorLights, house.exterior || {}, floorsById);

  batchFloorLayerGroups({
    layers,
    unitObjects,
    skipObjects,
    exteriorEnvGroup
  });

  return {
    layers,
    floorRoots,
    roofGroup,
    wallHitMeshes,
    wallSelectionMap,
    collisionSegments,
    interiorLights,
    exteriorLights,
    unitObjects
  };
}
