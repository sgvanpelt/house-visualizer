import estateManifest from './estate.json';
import meta1b from './houses/1b/meta.json';
import floor1b0F from './houses/1b/0F.json';
import floor1b1F from './houses/1b/1F.json';
import floor1b2F from './houses/1b/2F.json';
import exterior1b from './houses/1b/exterior.json';

function assembleSplitUnit(meta, floorPayloads, exteriorPayload = null) {
  const floorById = new Map((floorPayloads || []).map(fp => [fp.floorId, fp]));
  const floors = (meta.floors || []).map(f => ({
    ...f,
    rooms: floorById.get(f.id)?.rooms || []
  }));
  const walls = [];
  const stairs = [];
  const fixtures = [];
  const planOverlays = {};

  for (const fp of floorPayloads || []) {
    if (!fp) continue;
    if (Array.isArray(fp.walls)) walls.push(...fp.walls);
    if (Array.isArray(fp.stairs)) stairs.push(...fp.stairs);
    if (Array.isArray(fp.fixtures)) fixtures.push(...fp.fixtures);
    if (fp.floorId && fp.planOverlays) {
      planOverlays[fp.floorId] = fp.planOverlays;
    }
  }

  return {
    ...meta,
    floors,
    walls,
    stairs,
    fixtures,
    planOverlays,
    ...(exteriorPayload?.exterior ? { exterior: exteriorPayload.exterior } : {}),
    ...(exteriorPayload?.exteriorPresets ? { exteriorPresets: exteriorPayload.exteriorPresets } : {})
  };
}

const UNIT_DATA = {
  '1b': assembleSplitUnit(meta1b, [floor1b0F, floor1b1F, floor1b2F], exterior1b)
};

const UNIT_LOADERS = {
  '135': async () => {
    const [meta, fB1, f0F] = await Promise.all([
      import('./houses/135/meta.json').then(m => m.default || m),
      import('./houses/135/-1F.json').then(m => m.default || m),
      import('./houses/135/0F.json').then(m => m.default || m)
    ]);
    return assembleSplitUnit(meta, [fB1, f0F]);
  },
  '1a': async () => {
    const [meta, f1F, f2F, f3F] = await Promise.all([
      import('./houses/1a/meta.json').then(m => m.default || m),
      import('./houses/1a/1F.json').then(m => m.default || m),
      import('./houses/1a/2F.json').then(m => m.default || m),
      import('./houses/1a/3F.json').then(m => m.default || m)
    ]);
    return assembleSplitUnit(meta, [f1F, f2F, f3F]);
  },
  '1c': async () => {
    const [meta, f1F, f2F] = await Promise.all([
      import('./houses/1c/meta.json').then(m => m.default || m),
      import('./houses/1c/1F.json').then(m => m.default || m),
      import('./houses/1c/2F.json').then(m => m.default || m)
    ]);
    return assembleSplitUnit(meta, [f1F, f2F]);
  }
};

const inFlightUnitLoads = new Map();

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function shiftPt(pt, ox, oz) {
  if (!Array.isArray(pt) || pt.length < 2) return pt;
  return [Number((pt[0] + ox).toFixed(4)), Number((pt[1] + oz).toFixed(4))];
}

function shiftPos3(pt, ox, oz) {
  if (!Array.isArray(pt) || pt.length < 3) return pt;
  return [Number((pt[0] + ox).toFixed(4)), pt[1], Number((pt[2] + oz).toFixed(4))];
}

function shiftBounds(b, ox, oz) {
  if (!b) return b;
  return {
    x1: Number((b.x1 + ox).toFixed(4)),
    z1: Number((b.z1 + oz).toFixed(4)),
    x2: Number((b.x2 + ox).toFixed(4)),
    z2: Number((b.z2 + oz).toFixed(4))
  };
}

function shiftRoom(room, ox, oz, unitId) {
  const r = deepClone(room);
  r.unitId = unitId;
  if (r.bounds) r.bounds = shiftBounds(r.bounds, ox, oz);
  if (r.polygon) r.polygon = r.polygon.map(p => shiftPt(p, ox, oz));
  if (r.labelPos) r.labelPos = shiftPt(r.labelPos, ox, oz);
  if (r.secondaryLabel?.pos) r.secondaryLabel.pos = shiftPt(r.secondaryLabel.pos, ox, oz);
  if (r.smokeDetector) {
    r.smokeDetector = {
      x: Number((r.smokeDetector.x + ox).toFixed(4)),
      z: Number((r.smokeDetector.z + oz).toFixed(4))
    };
  }
  return r;
}

function shiftWall(wall, ox, oz, unitId) {
  const w = deepClone(wall);
  w.unitId = unitId;
  w.x1 = Number((w.x1 + ox).toFixed(4));
  w.z1 = Number((w.z1 + oz).toFixed(4));
  w.x2 = Number((w.x2 + ox).toFixed(4));
  w.z2 = Number((w.z2 + oz).toFixed(4));
  return w;
}

function shiftStair(stair, ox, oz, unitId) {
  const s = deepClone(stair);
  s.unitId = unitId;
  if (s.start) s.start = { x: s.start.x + ox, z: s.start.z + oz };
  if (s.end) s.end = { x: s.end.x + ox, z: s.end.z + oz };
  if (s.topLanding?.pos) s.topLanding.pos = shiftPt(s.topLanding.pos, ox, oz);
  if (s.lowerLanding?.polygon) s.lowerLanding.polygon = s.lowerLanding.polygon.map(p => shiftPt(p, ox, oz));
  if (s.upperPreview) {
    s.upperPreview.startX += ox;
    s.upperPreview.z += oz;
    if (s.upperPreview.northLedge?.pos) s.upperPreview.northLedge.pos = shiftPt(s.upperPreview.northLedge.pos, ox, oz);
    if (s.upperPreview.southLedgePolygon) s.upperPreview.southLedgePolygon = s.upperPreview.southLedgePolygon.map(p => shiftPt(p, ox, oz));
    if (s.upperPreview.wellBase?.pos) s.upperPreview.wellBase.pos = shiftPt(s.upperPreview.wellBase.pos, ox, oz);
  }
  if (s.runs?.lowerStraight) {
    s.runs.lowerStraight.x += ox;
    s.runs.lowerStraight.startZ += oz;
  }
  if (s.runs?.winders) s.runs.winders = s.runs.winders.map(poly => poly.map(p => shiftPt(p, ox, oz)));
  if (s.runs?.upperStraight) {
    s.runs.upperStraight.startX += ox;
    s.runs.upperStraight.z += oz;
  }
  if (s.lowerTrim) {
    if (s.lowerTrim.newel?.pos) s.lowerTrim.newel.pos = shiftPt(s.lowerTrim.newel.pos, ox, oz);
    if (s.lowerTrim.cheekPanel?.pos) s.lowerTrim.cheekPanel.pos = shiftPt(s.lowerTrim.cheekPanel.pos, ox, oz);
    if (s.lowerTrim.handrail?.pos) s.lowerTrim.handrail.pos = shiftPt(s.lowerTrim.handrail.pos, ox, oz);
  }
  if (s.upperWell) {
    if (s.upperWell.bounds) s.upperWell.bounds = shiftBounds(s.upperWell.bounds, ox, oz);
    if (s.upperWell.ceilingLamp?.pos) s.upperWell.ceilingLamp.pos = shiftPt(s.upperWell.ceilingLamp.pos, ox, oz);
    if (s.upperWell.previewSteps) {
      s.upperWell.previewSteps.startX += ox;
      s.upperWell.previewSteps.z += oz;
    }
    if (s.upperWell.northHandrail?.pos) s.upperWell.northHandrail.pos = shiftPt(s.upperWell.northHandrail.pos, ox, oz);
    if (s.upperWell.balustrade) {
      s.upperWell.balustrade.x1 += ox;
      s.upperWell.balustrade.x2 += ox;
      s.upperWell.balustrade.z += oz;
      s.upperWell.balustrade.newelPos = shiftPt(s.upperWell.balustrade.newelPos, ox, oz);
      s.upperWell.balustrade.spindleStartX += ox;
      s.upperWell.balustrade.spindleEndX += ox;
    }
  }
  if (s.stepsList) {
    s.stepsList = s.stepsList.map(st => ({ ...st, pos: shiftPt(st.pos, ox, oz) }));
  }
  if (s.plan?.bounds) s.plan.bounds = shiftBounds(s.plan.bounds, ox, oz);
  if (s.plan?.dividerX !== undefined) s.plan.dividerX += ox;
  for (const dir of ['up', 'down']) {
    const cue = s.plan?.[dir];
    if (!cue) continue;
    if (cue.arrowFrom) cue.arrowFrom = shiftPt(cue.arrowFrom, ox, oz);
    if (cue.arrowTo) cue.arrowTo = shiftPt(cue.arrowTo, ox, oz);
    if (cue.labelPos) cue.labelPos = shiftPt(cue.labelPos, ox, oz);
  }
  return s;
}

function shiftFixture(fx, ox, oz, unitId) {
  const f = deepClone(fx);
  f.unitId = unitId;
  if (f.pos) f.pos = shiftPt(f.pos, ox, oz);
  if (f.params) {
    if (f.params.faucetPos) f.params.faucetPos = shiftPt(f.params.faucetPos, ox, oz);
    if (f.params.arcCenter) f.params.arcCenter = shiftPt(f.params.arcCenter, ox, oz);
    if (f.params.upperPos) f.params.upperPos = shiftPt(f.params.upperPos, ox, oz);
    if (f.params.upperX !== undefined) f.params.upperX += ox;
    if (f.params.doorZ !== undefined) f.params.doorZ += oz;
    if (f.params.topPos) f.params.topPos = shiftPt(f.params.topPos, ox, oz);
    if (f.params.positionsZ) f.params.positionsZ = f.params.positionsZ.map(z => z + oz);
    if (f.params.startZ !== undefined) f.params.startZ += oz;
    if (f.params.endZ !== undefined) f.params.endZ += oz;
    if (f.params.xStart !== undefined) f.params.xStart += ox;
    if (f.params.xEnd !== undefined) f.params.xEnd += ox;
    if (f.params.xCenterZ !== undefined) f.params.xCenterZ += oz;
    if (f.params.zStart !== undefined) f.params.zStart += oz;
    if (f.params.zEnd !== undefined) f.params.zEnd += oz;
    if (f.params.zCenterX !== undefined) f.params.zCenterX += ox;
  }
  if (f.plan?.pos) f.plan.pos = shiftPt(f.plan.pos, ox, oz);
  if (f.fixtureOverrides && typeof f.fixtureOverrides === 'object') {
    for (const ov of Object.values(f.fixtureOverrides)) {
      if (ov && typeof ov === 'object' && Array.isArray(ov.pos)) {
        ov.pos = shiftPt(ov.pos, ox, oz);
      }
    }
  }
  return f;
}

function shiftOverlay(ov, ox, oz, unitId) {
  return {
    infills: (ov?.infills || []).map(inf => ({
      ...deepClone(inf),
      unitId,
      ...(inf.points ? { points: inf.points.map(p => shiftPt(p, ox, oz)) } : {}),
      ...(inf.bounds ? { bounds: shiftBounds(inf.bounds, ox, oz) } : {})
    })),
    annotations: (ov?.annotations || []).map(ann => ({
      ...deepClone(ann),
      unitId,
      pos: shiftPt(ann.pos, ox, oz)
    })),
    dashedLines: (ov?.dashedLines || []).map(dl => ({
      ...deepClone(dl),
      unitId,
      ...(dl.from ? { from: shiftPt(dl.from, ox, oz) } : {}),
      ...(dl.to ? { to: shiftPt(dl.to, ox, oz) } : {})
    }))
  };
}

function ensureLoadedUnitsSet(house) {
  if (!house) return new Set();
  if (!(house.loadedUnits instanceof Set)) {
    const initialIds = Array.isArray(house.unitsMeta) ? house.unitsMeta.map(u => u.id) : [];
    Object.defineProperty(house, 'loadedUnits', {
      value: new Set(initialIds),
      writable: true,
      enumerable: false,
      configurable: true
    });
  }
  return house.loadedUnits;
}

function recomputeEstateBounds(house) {
  if (!house?.unitsMeta?.length) return;
  house.estateBounds = {
    x1: Math.min(...house.unitsMeta.map(u => u.bounds.x1)),
    z1: Math.min(...house.unitsMeta.map(u => u.bounds.z1)),
    x2: Math.max(...house.unitsMeta.map(u => u.bounds.x2)),
    z2: Math.max(...house.unitsMeta.map(u => u.bounds.z2))
  };
}

export function mergeUnitIntoHouse(house, unitId, unitData, manifest = estateManifest) {
  if (!house || !unitData) return false;
  const entry = (manifest.houses || []).find(h => h.id === unitId);
  if (!entry) return false;

  const loadedSet = ensureLoadedUnitsSet(house);
  const hasMeta = (house.unitsMeta || []).some(u => u.id === unitId);
  if (loadedSet.has(unitId) && hasMeta) {
    return false;
  }

  const [ox, oz] = entry.offset || [0, 0];
  const floorIds = (unitData.floors || []).map(f => f.id);
  const fw = unitData.footprint?.width ?? 6.2;
  const fd = unitData.footprint?.depth ?? 5.6;
  const zMin = entry.bounds?.z1 ?? unitData.footprint?.zMin ?? oz;
  const zMax = entry.bounds?.z2 ?? (unitData.footprint?.zMax ?? (zMin + fd));
  const xMin = entry.bounds?.x1 ?? ox;
  const xMax = entry.bounds?.x2 ?? (ox + fw);

  house.unitsMeta = house.unitsMeta || [];
  if (!hasMeta) {
    house.unitsMeta.push({
      id: entry.id,
      label: entry.label || entry.id,
      role: entry.role || '',
      status: entry.status || unitData.status || 'placeholder',
      offset: [ox, oz],
      floors: floorIds,
      bounds: { x1: xMin, z1: zMin, x2: xMax, z2: zMax },
      center: [(xMin + xMax) / 2, (zMin + zMax) / 2]
    });
    const order = new Map((manifest.houses || []).map((h, idx) => [h.id, idx]));
    house.unitsMeta.sort((a, b) => (order.get(a.id) ?? 99) - (order.get(b.id) ?? 99));
  }

  house.floors = house.floors || [];
  const floorById = new Map(house.floors.map(f => [f.id, f]));
  for (const f of unitData.floors || []) {
    let targetFloor = floorById.get(f.id);
    if (!targetFloor) {
      targetFloor = {
        id: f.id,
        label: f.label,
        elevation: f.elevation,
        ceilingHeight: f.ceilingHeight,
        slabThickness: f.slabThickness ?? 0.2,
        rooms: []
      };
      floorById.set(f.id, targetFloor);
      house.floors.push(targetFloor);
    } else if (f.ceilingHeight > targetFloor.ceilingHeight) {
      // Keep tallest unit ceiling height (so 1b's 2.15m 2F is never lowered by 1a/1c)
      targetFloor.ceilingHeight = f.ceilingHeight;
    }

    targetFloor.rooms = targetFloor.rooms || [];
    const existingRoomIds = new Set(targetFloor.rooms.map(r => r.id));
    for (const room of f.rooms || []) {
      if (existingRoomIds.has(room.id)) continue;
      const shifted = shiftRoom(room, ox, oz, entry.id);
      shifted.unitCeilingHeight = f.ceilingHeight;
      shifted.unitElevation = f.elevation;
      targetFloor.rooms.push(shifted);
      existingRoomIds.add(shifted.id);
    }
  }
  house.floors.sort((a, b) => a.elevation - b.elevation);

  const unitFloorH = Object.fromEntries((unitData.floors || []).map(f => [f.id, f.ceilingHeight]));
  const unitFloorE = Object.fromEntries((unitData.floors || []).map(f => [f.id, f.elevation]));

  house.walls = house.walls || [];
  const existingWallIds = new Set(house.walls.map(w => w.id));
  for (const w of unitData.walls || []) {
    if (existingWallIds.has(w.id)) continue;
    const shifted = shiftWall(w, ox, oz, entry.id);
    if (shifted.height === undefined && unitFloorH[shifted.floor] !== undefined) {
      shifted.height = unitFloorH[shifted.floor];
    }
    if (shifted.unitElevation === undefined && unitFloorE[shifted.floor] !== undefined) {
      shifted.unitElevation = unitFloorE[shifted.floor];
    }
    house.walls.push(shifted);
    existingWallIds.add(shifted.id);
  }

  house.stairs = house.stairs || [];
  const existingStairIds = new Set(house.stairs.map(s => s.id));
  for (const s of unitData.stairs || []) {
    if (existingStairIds.has(s.id)) continue;
    const shifted = shiftStair(s, ox, oz, entry.id);
    if (shifted.fromElevation === undefined && unitFloorE[shifted.fromFloor] !== undefined) {
      shifted.fromElevation = unitFloorE[shifted.fromFloor];
    }
    if (shifted.toElevation === undefined && unitFloorE[shifted.toFloor] !== undefined) {
      shifted.toElevation = unitFloorE[shifted.toFloor];
    }
    house.stairs.push(shifted);
    existingStairIds.add(shifted.id);
  }

  house.fixtures = house.fixtures || [];
  const existingFixtureIds = new Set(house.fixtures.map(fx => fx.id));
  for (const fx of unitData.fixtures || []) {
    if (existingFixtureIds.has(fx.id)) continue;
    const shifted = shiftFixture(fx, ox, oz, entry.id);
    if (shifted.unitElevation === undefined && unitFloorE[shifted.floor] !== undefined) {
      shifted.unitElevation = unitFloorE[shifted.floor];
    }
    house.fixtures.push(shifted);
    existingFixtureIds.add(shifted.id);
  }

  house.planOverlays = house.planOverlays || {};
  for (const [fid, ov] of Object.entries(unitData.planOverlays || {})) {
    if (!house.planOverlays[fid]) {
      house.planOverlays[fid] = { infills: [], annotations: [], dashedLines: [] };
    }
    const targetOv = house.planOverlays[fid];
    const alreadyHasOverlay =
      targetOv.infills.some(i => i.unitId === unitId) ||
      targetOv.annotations.some(a => a.unitId === unitId) ||
      targetOv.dashedLines.some(d => d.unitId === unitId);
    if (!alreadyHasOverlay) {
      const shifted = shiftOverlay(ov, ox, oz, entry.id);
      targetOv.infills.push(...shifted.infills);
      targetOv.annotations.push(...shifted.annotations);
      targetOv.dashedLines.push(...shifted.dashedLines);
    }
  }

  house.renovationPresets = house.renovationPresets || {
    current: { label: 'Current Reality', roomOverrides: {} },
    desired: { label: 'Desired Renovation', roomOverrides: {} }
  };
  for (const [pk, pval] of Object.entries(unitData.renovationPresets || {})) {
    if (!house.renovationPresets[pk]) {
      house.renovationPresets[pk] = { label: pval.label || pk, roomOverrides: {} };
    }
    Object.assign(house.renovationPresets[pk].roomOverrides, deepClone(pval.roomOverrides || {}));
  }

  house.cameraPresets = house.cameraPresets || [];
  const existingCamIds = new Set(house.cameraPresets.map(c => c.id));
  for (const cam of unitData.cameraPresets || []) {
    if (existingCamIds.has(cam.id)) continue;
    house.cameraPresets.push({
      ...deepClone(cam),
      unitId: entry.id,
      pos: shiftPos3(cam.pos, ox, oz),
      lookAt: shiftPos3(cam.lookAt, ox, oz)
    });
    existingCamIds.add(cam.id);
  }

  house.exterior = house.exterior || {
    roofCaps: [],
    street: [],
    neighbors: [],
    foundation: [],
    planters: [],
    trees: [],
    bollards: [],
    sconces: []
  };
  if (entry.id === '1b' && unitData.exterior) {
    const extCopy = deepClone(unitData.exterior);
    delete extCopy.roofCaps;
    house.exterior = { ...house.exterior, ...extCopy };
  }
  house.exterior.roofCaps = house.exterior.roofCaps || [];
  const hasUnitRoofCaps = house.exterior.roofCaps.some(rc => rc.unitId === unitId);
  if (!hasUnitRoofCaps) {
    for (const rc of unitData.exterior?.roofCaps || []) {
      house.exterior.roofCaps.push({
        ...deepClone(rc),
        unitId: entry.id,
        unitCeilingHeight: unitFloorH[rc.floor],
        unitElevation: unitFloorE[rc.floor],
        pos: shiftPt(rc.pos, ox, oz)
      });
    }
  }

  loadedSet.add(unitId);
  recomputeEstateBounds(house);
  return true;
}

async function fetchUnitData(unitId) {
  if (UNIT_DATA[unitId]) return UNIT_DATA[unitId];
  const loader = UNIT_LOADERS[unitId];
  if (!loader) return null;

  if (inFlightUnitLoads.has(unitId)) {
    return inFlightUnitLoads.get(unitId);
  }

  const p = Promise.resolve()
    .then(() => loader())
    .then(data => {
      UNIT_DATA[unitId] = data;
      return data;
    })
    .finally(() => {
      inFlightUnitLoads.delete(unitId);
    });

  inFlightUnitLoads.set(unitId, p);
  return p;
}

/**
 * Synchronously compose the initial estate world object (1b + estate.json manifest metadata).
 * Additional units (135, 1a, 1c) are lazy-loaded via ensureUnitLoaded / ensureAllUnitsLoaded.
 */
export function composeEstate(manifest = estateManifest, unitMap = UNIT_DATA) {
  const house = {
    schemaVersion: manifest.schemaVersion || '2.0.0',
    name: manifest.name,
    activePreset: manifest.activePreset || 'current',
    defaultUnit: manifest.defaultUnit || '1b',
    units: manifest.units || 'meters',
    footprint: { width: 6.2, depth: 6.4, northBarExtensionDepth: 1.8 },
    estateBounds: { x1: 0, z1: -12, x2: 6.2, z2: 17.9 },
    unitCatalog: (manifest.houses || []).map(h => ({
      id: h.id,
      label: h.label || h.id,
      role: h.role || '',
      offset: h.offset || [0, 0],
      status: h.status || 'placeholder'
    })),
    unitsMeta: [],
    floors: [],
    walls: [],
    stairs: [],
    fixtures: [],
    planOverlays: {},
    exterior: {
      roofCaps: [],
      street: [],
      neighbors: [],
      foundation: [],
      planters: [],
      trees: [],
      bollards: [],
      sconces: []
    },
    renovationPresets: {
      current: { label: 'Current Reality', roomOverrides: {} },
      desired: { label: 'Desired Renovation', roomOverrides: {} }
    },
    cameraPresets: [],
    exteriorPresets: deepClone(manifest.exteriorPresets || [])
  };

  Object.defineProperty(house, 'loadedUnits', {
    value: new Set(),
    writable: true,
    enumerable: false,
    configurable: true
  });

  for (const entry of manifest.houses || []) {
    const unitData = unitMap[entry.id];
    if (!unitData) continue;
    mergeUnitIntoHouse(house, entry.id, unitData, manifest);
  }

  return house;
}

function normalizeTargets(houseOrTargets, extraTargets) {
  const targets = [];
  const pushTarget = t => {
    if (!t || typeof t !== 'object') return;
    if (Array.isArray(t)) {
      t.forEach(pushTarget);
    } else if ('stateHouse' in t || 'baselineHouse' in t) {
      if (t.stateHouse) targets.push({ house: t.stateHouse, preserveUserEdits: true });
      if (t.baselineHouse) targets.push({ house: t.baselineHouse, preserveUserEdits: false });
    } else {
      targets.push({ house: t, preserveUserEdits: false });
    }
  };
  pushTarget(houseOrTargets);
  pushTarget(extraTargets);
  return targets;
}

/**
 * Dynamically load a single unit (or 'all') and idempotently merge it into target house object(s).
 * Supports both `ensureUnitLoaded(house, unitId, baselineHouse)` and
 * `ensureUnitLoaded(unitId, { stateHouse, baselineHouse })`.
 */
export async function ensureUnitLoaded(arg1, arg2, arg3) {
  let unitId;
  let targets;
  if (typeof arg1 === 'string') {
    unitId = arg1;
    targets = normalizeTargets(arg2, arg3);
  } else {
    unitId = arg2;
    targets = normalizeTargets(arg1, arg3);
  }

  if (!unitId) return false;
  if (unitId === 'all') {
    return ensureAllUnitsLoaded(targets.map(t => t.house));
  }

  const unitData = await fetchUnitData(unitId);
  if (!unitData) return false;

  let mergedAny = false;
  for (const { house, preserveUserEdits } of targets) {
    if (preserveUserEdits && (house.unitsMeta || []).some(u => u.id === unitId)) {
      ensureLoadedUnitsSet(house).add(unitId);
      continue;
    }
    if (mergeUnitIntoHouse(house, unitId, unitData, estateManifest)) {
      mergedAny = true;
    }
  }
  return mergedAny;
}

/**
 * Ensure all units in estate.json are loaded and merged into target house object(s).
 */
export async function ensureAllUnitsLoaded(houseOrTargets, extraTargets) {
  const targets = normalizeTargets(houseOrTargets, extraTargets);
  const unitIds = (estateManifest.houses || []).map(h => h.id);
  const unitPayloads = await Promise.all(unitIds.map(async id => [id, await fetchUnitData(id)]));

  let mergedAny = false;
  for (const [id, data] of unitPayloads) {
    if (!data) continue;
    for (const { house, preserveUserEdits } of targets) {
      if (preserveUserEdits && (house.unitsMeta || []).some(u => u.id === id)) {
        ensureLoadedUnitsSet(house).add(id);
        continue;
      }
      if (mergeUnitIntoHouse(house, id, data, estateManifest)) {
        mergedAny = true;
      }
    }
  }
  return mergedAny;
}

/**
 * Synchronize a dynamically loaded unit into baselineHouse.
 */
export async function mergeLoadedUnitIntoBaseline(baselineHouse, unitId) {
  if (!baselineHouse || !unitId) return false;
  return ensureUnitLoaded(baselineHouse, unitId);
}

/**
 * Async full-estate composition for tests and full-row operations.
 */
export async function composeFullEstate(manifest = estateManifest) {
  const house = composeEstate(manifest, UNIT_DATA);
  await ensureAllUnitsLoaded(house);
  return house;
}

export function getUnitMeta(house, unitId) {
  if (!unitId || unitId === 'all') return null;
  return (house?.unitsMeta || []).find(u => u.id === unitId) || null;
}

export function getUnitCatalogEntry(house, unitId) {
  if (!unitId || unitId === 'all') return null;
  return (
    getUnitMeta(house, unitId) ||
    (house?.unitCatalog || estateManifest.houses || []).find(u => u.id === unitId) ||
    null
  );
}

export { estateManifest, UNIT_DATA, inFlightUnitLoads };
