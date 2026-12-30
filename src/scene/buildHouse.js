import * as THREE from 'three';
import {
  applyWorldMetricUVs,
  getCachedStandardMaterial,
  getMaterial,
  getMaterialTileSize
} from '../materials/proceduralMaterials.js';
import {
  buildWallMesh,
  resolveOpeningDescriptor,
  resolveWallMaterials
} from './wallBuilder.js';
import { batchFloorLayerGroups, createInstancedGroup } from './geometryBatcher.js';
import { addContactShadow, addRounded } from './primitives/_shared.js';
import {
  buildPrimitive3D,
  getPrimitiveCollisionBoxes,
  isPrimitiveKind
} from './primitives/index.js';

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
  const tileSize = getMaterialTileSize(matKey);

  if (room.polygon && room.polygon.length >= 3) {
    const shape = new THREE.Shape();
    room.polygon.forEach(([px, pz], idx) => {
      if (idx === 0) shape.moveTo(px, -pz);
      else shape.lineTo(px, -pz);
    });
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
    applyWorldMetricUVs(geo, tileSize);

    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = yCenter - thickness / 2;
    mesh.receiveShadow = receiveShadow;
    return mesh;
  }

  const { x1, z1, x2, z2 } = room.bounds;
  const rw = x2 - x1;
  const rd = z2 - z1;
  const geo = new THREE.BoxGeometry(rw, thickness, rd);
  applyWorldMetricUVs(geo, tileSize);
  const mesh = new THREE.Mesh(geo, mat);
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
  if (!isActiveInPreset(fx, preset)) return null;

  const floorData = floorsById[fx.floor];
  const floorLayers = layers[fx.floor];
  if (!floorData || !floorLayers) return null;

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
  const p = fx.params || {};

  if (isPrimitiveKind(fx.kind)) {
    const res = buildPrimitive3D(fx, {
      preset,
      floorData,
      floorsById,
      roomMap,
      unitElev,
      unitCeil,
      roomBaseY,
      baseY
    });
    if (res?.group) {
      target.add(res.group);
    }
    if (Array.isArray(res?.lights)) {
      for (const light of res.lights) {
        floorLayers.lights.add(light);
      }
    }
    return res;
  }

  switch (fx.kind) {
    case 'box': {
      const mesh = addBox(target, w, h, d, x, baseY + h / 2, z, matKey, p.castShadow ?? true);
      if (fx.rotY) mesh.rotation.y = fx.rotY;
      break;
    }

    case 'rounded_box': {
      const mesh = addRounded(target, w, h, d, x, baseY + h / 2, z, matKey, p.radius ?? 0.012, p.castShadow ?? true);
      if (fx.rotY) mesh.rotation.y = fx.rotY;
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
      if (fx.rotY) mesh.rotation.y = fx.rotY;
      mesh.castShadow = p.castShadow ?? true;
      mesh.receiveShadow = p.receiveShadow ?? true;
      target.add(mesh);
      break;
    }

    case 'floor_bridge': {
      const mesh = addBox(target, w, h, d, x, baseY, z, matKey, p.castShadow ?? false);
      if (fx.rotY) mesh.rotation.y = fx.rotY;
      break;
    }

    default:
      break;
  }
  return null;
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
      if (by > 5.0) {
        // Leave open passage gap (x=3.12..3.90) between 1b 1.09 Loft Room and 1a 2.06 Fitness Room
        addBox(exteriorEnvGroup, 3.02, bh, bt, 1.61, by, 6.31, bandKey, true);
        addBox(exteriorEnvGroup, 2.2, bh, bt, 5.0, by, 6.31, bandKey, true);
      } else {
        addBox(exteriorEnvGroup, 6.0, bh, bt, 3.1, by, 6.31, bandKey, true);
      }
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

function isWallActiveInPreset(wall, preset) {
  if (!isActiveInPreset(wall, preset)) return false;
  return true;
}

function isWallRemovedInPreset(wall, preset) {
  if (!wall) return false;
  const ov =
    preset && wall.presetOverrides && Object.hasOwn(wall.presetOverrides, preset)
      ? wall.presetOverrides[preset]
      : null;
  if (ov && typeof ov.removed === 'boolean') return ov.removed;
  if (wall.removed) return true;
  if (preset && Array.isArray(wall.removedInScenarios) && wall.removedInScenarios.includes(preset)) return true;
  return false;
}

function resolveWallForPreset(wall, preset) {
  const removed = isWallRemovedInPreset(wall, preset);
  const scOv =
    preset && wall.presetOverrides && Object.hasOwn(wall.presetOverrides, preset)
      ? wall.presetOverrides[preset]
      : null;
  if (!removed && !scOv) return wall;
  return {
    ...wall,
    ...(scOv || {}),
    removed
  };
}

function isOpeningActiveInPreset(op, preset) {
  if (!op) return false;
  if (op.removed) return false;
  if (op.presetOnly && op.presetOnly !== preset) return false;
  if (preset && Array.isArray(op.removedInScenarios) && op.removedInScenarios.includes(preset)) {
    return false;
  }
  const scOv =
    preset && op.presetOverrides && Object.hasOwn(op.presetOverrides, preset)
      ? op.presetOverrides[preset]
      : null;
  if (scOv?.removed) return false;
  return true;
}

function wallOpeningSignature(op, house, preset) {
  if (!isOpeningActiveInPreset(op, preset)) return 'REMOVED';
  const isDes = preset === 'desired';
  const scOv =
    preset && op.presetOverrides && Object.hasOwn(op.presetOverrides, preset)
      ? op.presetOverrides[preset]
      : null;
  const type = scOv?.type || (isDes && op.desiredType ? op.desiredType : op.type);
  const offset = scOv?.offset !== undefined ? scOv.offset : (isDes && op.desiredOffset !== undefined ? op.desiredOffset : op.offset);
  const width = scOv?.width !== undefined ? scOv.width : (isDes && op.desiredWidth !== undefined ? op.desiredWidth : op.width);
  const height = scOv?.height !== undefined ? scOv.height : (isDes && op.desiredHeight !== undefined ? op.desiredHeight : op.height);
  const sill = scOv?.sill !== undefined ? scOv.sill : (isDes && op.desiredSill !== undefined ? op.desiredSill : op.sill);
  const desc = resolveOpeningDescriptor(op, house, preset);
  return JSON.stringify({ id: op.id, type, offset, width, height, sill, desc });
}

function wallDiffersBetweenPresets(wall, house, presetA, presetB) {
  const activeA = isWallActiveInPreset(wall, presetA);
  const activeB = isWallActiveInPreset(wall, presetB);
  if (activeA !== activeB) return true;
  if (!activeA && !activeB) return false;

  if (isWallRemovedInPreset(wall, presetA) !== isWallRemovedInPreset(wall, presetB)) return true;

  const effA = resolveWallForPreset(wall, presetA);
  const effB = resolveWallForPreset(wall, presetB);
  if (
    effA.height !== effB.height ||
    effA.thickness !== effB.thickness ||
    effA.x1 !== effB.x1 ||
    effA.z1 !== effB.z1 ||
    effA.x2 !== effB.x2 ||
    effA.z2 !== effB.z2
  ) {
    return true;
  }

  const matsA = resolveWallMaterials(effA, house, presetA);
  const matsB = resolveWallMaterials(effB, house, presetB);
  if (matsA.matA !== matsB.matA || matsA.matB !== matsB.matB) return true;

  const opsA = (wall.openings || []).filter(o => isOpeningActiveInPreset(o, presetA));
  const opsB = (wall.openings || []).filter(o => isOpeningActiveInPreset(o, presetB));
  if (opsA.length !== opsB.length) return true;
  for (let i = 0; i < opsA.length; i++) {
    if (wallOpeningSignature(opsA[i], house, presetA) !== wallOpeningSignature(opsB[i], house, presetB)) {
      return true;
    }
  }

  const nichesA = (wall.niches || []).filter(n => isActiveInPreset(n, presetA));
  const nichesB = (wall.niches || []).filter(n => isActiveInPreset(n, presetB));
  if (nichesA.length !== nichesB.length) return true;
  for (let i = 0; i < nichesA.length; i++) {
    if (nichesA[i].id !== nichesB[i].id) return true;
  }

  return false;
}

function isFixtureVisibleInPreset(fx, preset) {
  if (!fx || !isActiveInPreset(fx, preset)) return false;
  if (Array.isArray(fx.hiddenInScenarios) && fx.hiddenInScenarios.includes(preset)) return false;
  if (fx.fixtureOverrides?.[preset]?.hidden === true) return false;
  return true;
}

function resolveFixtureForPreset(fx, preset) {
  const ov = fx?.fixtureOverrides?.[preset];
  if (!ov || typeof ov !== 'object') return fx;
  const next = { ...fx };
  if (Array.isArray(ov.pos) && ov.pos.length >= 2) {
    next.pos = [ov.pos[0], ov.pos[1]];
  }
  if (Number.isFinite(ov.rotY)) {
    next.rotY = ov.rotY;
  }
  if (Number.isFinite(ov.yOffset)) {
    next.yOffset = ov.yOffset;
  }
  if (typeof ov.mat === 'string' && ov.mat.trim()) {
    next.material = ov.mat;
    next.materialByPreset = { ...(fx.materialByPreset || {}), [preset]: ov.mat };
  }
  return next;
}

function fixtureSignature(fx, preset) {
  if (!isFixtureVisibleInPreset(fx, preset)) return 'HIDDEN';
  const rfx = resolveFixtureForPreset(fx, preset);
  const mat = resolveMaterial(rfx, preset, 'white_plaster');
  return JSON.stringify({
    pos: rfx.pos || [0, 0],
    rotY: rfx.rotY ?? 0,
    yOffset: rfx.yOffset ?? 0,
    mat
  });
}

function addStairwellVoidCollisionSegments(stair, collisionSegments) {
  const uw = stair?.upperWell;
  const b = uw?.bounds;
  if (!uw || !b) return;
  const uwFloorId = uw.floor || stair.toFloor;
  if (!uwFloorId) return;
  const { x1, z1, x2, z2 } = b;
  if (![x1, z1, x2, z2].every(Number.isFinite) || x2 - x1 < 0.1 || z2 - z1 < 0.1) return;

  const bal = uw.balustrade;
  let arrivalEdge = uw.entryEdge || null;
  if (!arrivalEdge && bal) {
    if (Math.abs((bal.z ?? Infinity) - z2) < 0.08) arrivalEdge = 'south';
    else if (Math.abs((bal.z ?? Infinity) - z1) < 0.08) arrivalEdge = 'north';
  }
  if (!arrivalEdge) {
    const cue = stair.plan?.down?.arrowFrom;
    const ps = uw.previewSteps;
    const px = Array.isArray(cue) ? cue[0] : (ps?.startX ?? (x1 + x2) / 2);
    const pz = Array.isArray(cue) ? cue[1] : (ps?.z ?? (z1 + z2) / 2);
    const dists = [
      ['north', Math.abs(pz - z1)],
      ['south', Math.abs(pz - z2)],
      ['west', Math.abs(px - x1)],
      ['east', Math.abs(px - x2)]
    ];
    dists.sort((a, bDist) => a[1] - bDist[1]);
    arrivalEdge = dists[0][0];
  }

  if (arrivalEdge !== 'north') {
    collisionSegments.push({ floor: uwFloorId, x1, z1, x2, z2: z1 });
  } else if (bal && Math.abs((bal.z ?? Infinity) - z1) < 0.08) {
    const bx1 = Math.max(x1, Math.min(x2, bal.x1));
    const bx2 = Math.max(x1, Math.min(x2, bal.x2));
    if (bx1 - x1 < x2 - bx2) {
      collisionSegments.push({ floor: uwFloorId, x1, z1, x2: bx2, z2: z1 });
    } else {
      collisionSegments.push({ floor: uwFloorId, x1: bx1, z1, x2, z2: z1 });
    }
  }

  if (arrivalEdge !== 'south') {
    collisionSegments.push({ floor: uwFloorId, x1, z1: z2, x2, z2 });
  } else if (bal && Math.abs((bal.z ?? Infinity) - z2) < 0.08) {
    const bx1 = Math.max(x1, Math.min(x2, bal.x1));
    const bx2 = Math.max(x1, Math.min(x2, bal.x2));
    if (bx1 - x1 < x2 - bx2) {
      collisionSegments.push({ floor: uwFloorId, x1, z1: z2, x2: bx2, z2 });
    } else {
      collisionSegments.push({ floor: uwFloorId, x1: bx1, z1: z2, x2, z2 });
    }
  }

  if (arrivalEdge !== 'west') {
    collisionSegments.push({ floor: uwFloorId, x1, z1, x2: x1, z2 });
  }

  if (arrivalEdge !== 'east') {
    collisionSegments.push({ floor: uwFloorId, x1: x2, z1, x2, z2 });
  }
}

function subtractCoveredSpans(totalLen, intervals) {
  if (!intervals.length) return [[0, totalLen]];
  const sorted = intervals
    .map(([a, b]) => [Math.max(0, a), Math.min(totalLen, b)])
    .filter(([a, b]) => b > a)
    .sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const seg of sorted) {
    if (!merged.length || seg[0] > merged[merged.length - 1][1]) {
      merged.push([...seg]);
    } else {
      merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], seg[1]);
    }
  }
  const gaps = [];
  let cursor = 0;
  for (const [s, e] of merged) {
    if (s - cursor >= 0.12) gaps.push([cursor, s]);
    cursor = Math.max(cursor, e);
  }
  if (totalLen - cursor >= 0.12) gaps.push([cursor, totalLen]);
  return gaps;
}

function addTerracePerimeterCollisionSegments(house, preset, collisionSegments) {
  const wallsByFloor = new Map();
  for (const w of house?.walls || []) {
    if (!isWallActiveInPreset(w, preset) || isWallRemovedInPreset(w, preset)) continue;
    if (!wallsByFloor.has(w.floor)) wallsByFloor.set(w.floor, []);
    wallsByFloor.get(w.floor).push(w);
  }

  for (const floorData of house?.floors || []) {
    const floorWalls = wallsByFloor.get(floorData.id) || [];
    for (const room of floorData.rooms || []) {
      if (!isActiveInPreset(room, preset)) continue;
      if (Array.isArray(room.hiddenInScenarios) && room.hiddenInScenarios.includes(preset)) continue;
      const isTerrace =
        room.id === '1.08' ||
        room.id === '1c_1f_308' ||
        /terrace|buitenruimte|sunroom|platdak/i.test(room.name || '');
      if (!isTerrace) continue;

      let pts = null;
      if (Array.isArray(room.polygon) && room.polygon.length >= 3) {
        pts = room.polygon;
      } else if (room.bounds) {
        const { x1, z1, x2, z2 } = room.bounds;
        pts = [
          [x1, z1],
          [x2, z1],
          [x2, z2],
          [x1, z2]
        ];
      }
      if (!pts) continue;

      for (let i = 0; i < pts.length; i++) {
        const [ax, az] = pts[i];
        const [bx, bz] = pts[(i + 1) % pts.length];
        const dx = bx - ax;
        const dz = bz - az;
        const edgeLen = Math.hypot(dx, dz);
        if (edgeLen < 0.12) continue;
        const ux = dx / edgeLen;
        const uz = dz / edgeLen;

        const covered = [];
        for (const w of floorWalls) {
          const wdx = w.x2 - w.x1;
          const wdz = w.z2 - w.z1;
          const wLen = Math.hypot(wdx, wdz);
          if (wLen < 0.05) continue;
          const wux = wdx / wLen;
          const wuz = wdz / wLen;
          const dot = Math.abs(ux * wux + uz * wuz);
          if (dot < 0.92) continue;
          const perp1 = Math.abs((w.x1 - ax) * (-uz) + (w.z1 - az) * ux);
          const perp2 = Math.abs((w.x2 - ax) * (-uz) + (w.z2 - az) * ux);
          if (Math.max(perp1, perp2) > 0.3) continue;
          const t1 = (w.x1 - ax) * ux + (w.z1 - az) * uz;
          const t2 = (w.x2 - ax) * ux + (w.z2 - az) * uz;
          const lo = Math.min(t1, t2) - 0.12;
          const hi = Math.max(t1, t2) + 0.12;
          if (hi > 0 && lo < edgeLen) {
            covered.push([lo, hi]);
          }
        }

        const uncovered = subtractCoveredSpans(edgeLen, covered);
        for (const [s0, s1] of uncovered) {
          collisionSegments.push({
            floor: floorData.id,
            x1: ax + ux * s0,
            z1: az + uz * s0,
            x2: ax + ux * s1,
            z2: az + uz * s1
          });
        }
      }
    }
  }
}

/**
 * Rebuild the entire 3D house hierarchy from houseData.json (v1.2.0+).
 * Returns layered groups per floor (`floors`, `walls`, `ceilings`, `fixtures`, `furniture`, `lights`),
 * plus hit meshes, wall/fixture selection maps, interactive doors, collision segments, and practical lights.
 */
export function buildHouseScene({
  house,
  preset,
  comparePreset = null,
  selectedWallId,
  selectedFixtureId = null,
  allowSelectionHighlight = true,
  houseRoot,
  exteriorEnvGroup
}) {
  disposeGroupResources(houseRoot);
  houseRoot.clear();

  const hasCompare = Boolean(comparePreset && comparePreset !== preset);
  const layers = {};
  const floorRoots = {};
  const wallHitMeshes = [];
  const collisionSegments = [];
  const interiorLights = [];
  const exteriorLights = [];
  const unitObjects = [];
  const skipObjects = new WeakSet();
  const fixtureSelectionMap = new Map();
  const interactiveDoors = new Map();

  const tagUnit = (obj, unitId, presetTag = 'both') => {
    const uid = unitId || '1b';
    obj.userData.unitId = uid;
    obj.userData.presetTag = presetTag;
    obj.userData.presetScope = presetTag;
    unitObjects.push({ obj, unitId: uid });
    return obj;
  };

  const overrides = house.renovationPresets?.[preset]?.roomOverrides || {};
  const compareOverrides = hasCompare
    ? (house.renovationPresets?.[comparePreset]?.roomOverrides || {})
    : overrides;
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
      const visA = isActiveInPreset(room, preset) && !(Array.isArray(room.hiddenInScenarios) && room.hiddenInScenarios.includes(preset));
      const visB = hasCompare
        ? (isActiveInPreset(room, comparePreset) && !(Array.isArray(room.hiddenInScenarios) && room.hiddenInScenarios.includes(comparePreset)))
        : false;
      const effectiveFloorMatA = (Object.hasOwn(overrides, room.id) && overrides[room.id]?.floorMaterial) || room.floorMaterial;
      const effectiveFloorMatB = hasCompare
        ? ((Object.hasOwn(compareOverrides, room.id) && compareOverrides[room.id]?.floorMaterial) || room.floorMaterial)
        : effectiveFloorMatA;

      if (room.hasFloorSlab !== false) {
        if (!hasCompare) {
          if (visA) {
            const floorSlab = createRoomSlab(room, 0.14, yBase - 0.07, effectiveFloorMatA, true);
            tagUnit(floorSlab, uid, 'both');
            groupSet.floors.add(floorSlab);
          }
        } else if (visA && visB && effectiveFloorMatA === effectiveFloorMatB) {
          const floorSlab = createRoomSlab(room, 0.14, yBase - 0.07, effectiveFloorMatA, true);
          tagUnit(floorSlab, uid, 'both');
          groupSet.floors.add(floorSlab);
        } else {
          if (visA) {
            const slabA = createRoomSlab(room, 0.14, yBase - 0.07, effectiveFloorMatA, true);
            tagUnit(slabA, uid, 'A');
            groupSet.floors.add(slabA);
          }
          if (visB) {
            const slabB = createRoomSlab(room, 0.14, yBase - 0.07, effectiveFloorMatB, true);
            tagUnit(slabB, uid, 'B');
            groupSet.floors.add(slabB);
          }
        }
      }

      if (room.hasCeilingSlab !== false && (visA || visB)) {
        const ceilScope = !hasCompare ? 'both' : visA && visB ? 'both' : visA ? 'A' : 'B';
        const ceilSlab = createRoomSlab(
          room,
          0.08,
          roomElev + roomCeilH + 0.04,
          room.ceilingMaterial || 'white_plaster',
          false
        );
        tagUnit(ceilSlab, uid, ceilScope);
        groupSet.ceilings.add(ceilSlab);
      }

      if (room.ceilingLight?.enabled && (visA || visB)) {
        const lightScope = !hasCompare ? 'both' : visA && visB ? 'both' : visA ? 'A' : 'B';
        const cl = room.ceilingLight;
        const [cx, cz] = getRoomCenter(room);
        const pl = new THREE.PointLight(
          0xffe6bd,
          cl.intensity ?? 2.5,
          cl.distance ?? 9.2,
          cl.decay ?? 1.5
        );
        pl.position.set(cx, roomElev + roomCeilH + (cl.yOffset ?? -0.28), cz);
        tagUnit(pl, uid, lightScope);
        groupSet.lights.add(pl);
        interiorLights.push(pl);

        if (cl.disc !== false) {
          const disc = new THREE.Mesh(
            new THREE.CylinderGeometry(0.11, 0.11, 0.025, 16),
            getMaterial('led_warm')
          );
          disc.position.set(cx, roomElev + roomCeilH - 0.014, cz);
          tagUnit(disc, uid, lightScope);
          groupSet.ceilings.add(disc);
        }
      }
    }
  }

  // Build all walls active in preset (and comparePreset if dual-preset comparison is enabled)
  const wallSelectionMap = new Map();
  const buildWallPass = (wall, floorData, passPreset, passScope, collectCollision) => {
    const effWall = resolveWallForPreset(wall, passPreset);
    const beforeHitIdx = wallHitMeshes.length;
    const passCollision = collectCollision ? collisionSegments : [];
    const wallGroup = buildWallMesh(effWall, floorData, {
      house,
      preset: passPreset,
      comparePreset: null,
      presetScope: passScope,
      selectedWallId,
      allowSelectionHighlight,
      wallHitMeshes,
      collisionSegments: passCollision
    });
    tagUnit(wallGroup, wall.unitId, passScope);
    layers[wall.floor].walls.add(wallGroup);

    const meshes = wallHitMeshes.slice(beforeHitIdx);
    for (const mesh of meshes) {
      skipObjects.add(mesh);
    }
    wallGroup.traverse(child => {
      if (child.userData?.isInteractiveDoor || child.userData?.interactiveDoor) {
        skipObjects.add(child);
        const doorMeta = child.userData.interactiveDoor;
        if (doorMeta?.wallId && doorMeta?.openingId) {
          const key = `${doorMeta.wallId}::${doorMeta.openingId}`;
          if (!interactiveDoors.has(key) || passScope === 'A' || passScope === 'both') {
            interactiveDoors.set(key, {
              wallId: doorMeta.wallId,
              openingId: doorMeta.openingId,
              key,
              pivotGroup: child,
              baseAngle: doorMeta.baseAngle ?? 0,
              openAngle: doorMeta.openAngle ?? Math.PI * 0.5,
              isOpen: Boolean(doorMeta.isOpen),
              alwaysPassable: Boolean(doorMeta.alwaysPassable)
            });
          }
        }
      }
    });

    const isRemoved = !!effWall.removed;
    const { matA: matAKey, matB: matBKey } = resolveWallMaterials(effWall, house, passPreset);
    const origMats = meshes.map((mesh, idx) => {
      if (isRemoved) return getMaterial('removed_ghost');
      if (selectedWallId === wall.id && allowSelectionHighlight) {
        return getMaterial(idx === 0 ? matAKey : matBKey);
      }
      return mesh.material;
    });

    const existingSel = wallSelectionMap.get(wall.id);
    if (existingSel) {
      existingSel.meshes.push(...meshes);
      existingSel.origMats.push(...origMats);
    } else {
      wallSelectionMap.set(wall.id, {
        wallId: wall.id,
        meshes,
        origMats
      });
    }
  };

  for (const wall of house.walls) {
    const floorData = floorsById[wall.floor];
    if (!floorData || !layers[wall.floor]) continue;

    if (!hasCompare) {
      if (!isWallActiveInPreset(wall, preset)) continue;
      buildWallPass(wall, floorData, preset, 'both', true);
    } else {
      const activeA = isWallActiveInPreset(wall, preset);
      const activeB = isWallActiveInPreset(wall, comparePreset);
      if (!activeA && !activeB) continue;

      if (wallDiffersBetweenPresets(wall, house, preset, comparePreset)) {
        if (activeA) {
          buildWallPass(wall, floorData, preset, 'A', true);
        }
        if (activeB) {
          buildWallPass(wall, floorData, comparePreset, 'B', false);
        }
      } else {
        buildWallPass(wall, floorData, preset, 'both', true);
      }
    }
  }

  // Add open terrace/roof perimeter collision segments where no wall exists
  addTerracePerimeterCollisionSegments(house, preset, collisionSegments);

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
  const tagNewLayerChildren = (before, unitId, presetTag = 'both', fxMeta = null, registerPrimary = true) => {
    const uid = unitId || '1b';
    for (const [fid, gs] of Object.entries(layers)) {
      for (const lk of ['floors', 'walls', 'ceilings', 'fixtures', 'furniture', 'lights']) {
        const layerGrp = gs[lk];
        const arr = layerGrp.children;
        const startIdx = before[fid][lk];
        const addedCount = arr.length - startIdx;
        if (addedCount <= 0) continue;

        if (fxMeta?.id && addedCount > 1 && lk !== 'lights') {
          const fxGroup = new THREE.Group();
          fxGroup.name = `fixture_${fxMeta.id}`;
          const moved = arr.slice(startIdx);
          for (const child of moved) {
            layerGrp.remove(child);
            fxGroup.add(child);
          }
          layerGrp.add(fxGroup);
          tagUnit(fxGroup, uid, presetTag);
          fxGroup.userData.fixtureId = fxMeta.id;
          fxGroup.userData.roomId = fxMeta.roomId || null;
          fxGroup.userData.floor = fxMeta.floor || fid;
          if (registerPrimary || !fixtureSelectionMap.has(fxMeta.id)) {
            fixtureSelectionMap.set(fxMeta.id, {
              fixtureId: fxMeta.id,
              group: fxGroup,
              unitId: uid,
              floor: fxMeta.floor || fid
            });
          }
          continue;
        }

        for (let i = startIdx; i < arr.length; i++) {
          const obj = arr[i];
          tagUnit(obj, uid, presetTag);
          if (fxMeta?.id && lk !== 'lights') {
            obj.userData.fixtureId = fxMeta.id;
            obj.userData.roomId = fxMeta.roomId || null;
            obj.userData.floor = fxMeta.floor || fid;
            if (registerPrimary || !fixtureSelectionMap.has(fxMeta.id)) {
              fixtureSelectionMap.set(fxMeta.id, {
                fixtureId: fxMeta.id,
                group: obj,
                unitId: uid,
                floor: fxMeta.floor || fid
              });
            }
          }
        }
      }
    }
  };

  // Build stairs, fixtures/furniture, and exterior environment from houseData/estate
  for (const stair of house.stairs || []) {
    if (!hasCompare) {
      if (!isActiveInPreset(stair, preset)) continue;
      const before = snapshotLayerCounts();
      buildStairFromSchema(stair, layers, floorsById, roomMap, preset, overrides);
      tagNewLayerChildren(before, stair.unitId, 'both');
      addStairwellVoidCollisionSegments(stair, collisionSegments);
    } else {
      const actA = isActiveInPreset(stair, preset);
      const actB = isActiveInPreset(stair, comparePreset);
      if (!actA && !actB) continue;
      const fallbackMat = stair.kind === 'threshold_steps' ? 'beech_wood' : 'ribbed_beige_carpet';
      const matA = overrides[stair.roomId]?.stairsMaterial || resolveMaterial(stair, preset, fallbackMat);
      const matB = compareOverrides[stair.roomId]?.stairsMaterial || resolveMaterial(stair, comparePreset, fallbackMat);
      if (actA && actB && matA === matB) {
        const before = snapshotLayerCounts();
        buildStairFromSchema(stair, layers, floorsById, roomMap, preset, overrides);
        tagNewLayerChildren(before, stair.unitId, 'both');
      } else {
        if (actA) {
          const before = snapshotLayerCounts();
          buildStairFromSchema(stair, layers, floorsById, roomMap, preset, overrides);
          tagNewLayerChildren(before, stair.unitId, 'A');
        }
        if (actB) {
          const before = snapshotLayerCounts();
          buildStairFromSchema(stair, layers, floorsById, roomMap, comparePreset, compareOverrides);
          tagNewLayerChildren(before, stair.unitId, 'B');
        }
      }
      if (actA) {
        addStairwellVoidCollisionSegments(stair, collisionSegments);
      }
    }
  }

  const runFixtureBuild = (rawFx, passPreset, passScope, isPrimaryPass) => {
    const resolvedFx = resolveFixtureForPreset(rawFx, passPreset);
    const before = snapshotLayerCounts();
    const floorLightsGroup = layers[resolvedFx.floor]?.lights;
    const prevLightsCount = floorLightsGroup ? floorLightsGroup.children.length : 0;
    buildFixtureFromSchema(resolvedFx, layers, floorsById, roomMap, passPreset);
    tagNewLayerChildren(
      before,
      resolvedFx.unitId,
      passScope,
      { id: resolvedFx.id, roomId: resolvedFx.roomId, floor: resolvedFx.floor },
      isPrimaryPass
    );
    if (floorLightsGroup && floorLightsGroup.children.length > prevLightsCount) {
      for (let i = prevLightsCount; i < floorLightsGroup.children.length; i++) {
        const lObj = floorLightsGroup.children[i];
        if (lObj.isLight) interiorLights.push(lObj);
      }
    }
    if (isPrimaryPass && isPrimitiveKind(resolvedFx.kind)) {
      const floorData = floorsById[resolvedFx.floor];
      if (floorData) {
        const boxes = getPrimitiveCollisionBoxes(resolvedFx, {
          preset: passPreset,
          floorData,
          floorsById,
          roomMap
        });
        for (const box of boxes) {
          if (!box || box.passable) continue;
          const fId = box.floor || resolvedFx.floor;
          collisionSegments.push(
            { floor: fId, x1: box.x1, z1: box.z1, x2: box.x2, z2: box.z1 },
            { floor: fId, x1: box.x2, z1: box.z1, x2: box.x2, z2: box.z2 },
            { floor: fId, x1: box.x2, z1: box.z2, x2: box.x1, z2: box.z2 },
            { floor: fId, x1: box.x1, z1: box.z2, x2: box.x1, z2: box.z1 }
          );
        }
      }
    }
  };

  for (const fx of house.fixtures || []) {
    if (!hasCompare) {
      if (!isFixtureVisibleInPreset(fx, preset)) continue;
      runFixtureBuild(fx, preset, 'both', true);
    } else {
      const visA = isFixtureVisibleInPreset(fx, preset);
      const visB = isFixtureVisibleInPreset(fx, comparePreset);
      if (!visA && !visB) continue;
      if (fixtureSignature(fx, preset) === fixtureSignature(fx, comparePreset)) {
        runFixtureBuild(fx, preset, 'both', true);
      } else {
        if (visA) {
          runFixtureBuild(fx, preset, 'A', true);
        }
        if (visB) {
          runFixtureBuild(fx, comparePreset, 'B', !visA);
        }
      }
    }
  }
  buildExteriorEnvironment(exteriorEnvGroup, exteriorLights, house.exterior || {}, floorsById);

  batchFloorLayerGroups({
    layers,
    unitObjects,
    skipObjects,
    exteriorEnvGroup
  });

  if (selectedFixtureId && allowSelectionHighlight) {
    const selFx = fixtureSelectionMap.get(selectedFixtureId);
    if (selFx?.group) {
      const selMat = getMaterial('selected_cyan');
      selFx.group.traverse(child => {
        if (child.isMesh || child.isInstancedMesh) {
          if (child.userData._origMat === undefined) {
            child.userData._origMat = child.material;
          }
          child.material = selMat;
        }
      });
    }
  }

  return {
    layers,
    floorRoots,
    roofGroup,
    wallHitMeshes,
    wallSelectionMap,
    fixtureSelectionMap,
    interactiveDoors,
    collisionSegments,
    interiorLights,
    exteriorLights,
    unitObjects
  };
}
