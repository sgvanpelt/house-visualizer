import { resolveWallMaterials } from '../scene/wallBuilder.js';

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function matchesActiveUnit(item, activeUnit) {
  if (!activeUnit || activeUnit === 'all') return true;
  return (item?.unitId || '1b') === activeUnit;
}

function isWallActiveInScenario(wall, scenarioId, { ignoreGlobalRemoved = false } = {}) {
  if (!wall || typeof wall !== 'object') return false;
  const ov =
    scenarioId && wall.presetOverrides && Object.hasOwn(wall.presetOverrides, scenarioId)
      ? wall.presetOverrides[scenarioId]
      : null;
  if (ov && typeof ov.removed === 'boolean') {
    return !ov.removed && (!wall.presetOnly || wall.presetOnly === scenarioId);
  }
  if (!ignoreGlobalRemoved && wall.removed) return false;
  if (Array.isArray(wall.removedInScenarios) && wall.removedInScenarios.includes(scenarioId)) {
    return false;
  }
  if (wall.presetOnly && wall.presetOnly !== scenarioId) return false;
  return true;
}

function resolveWallHeight(wall, house, scenarioId) {
  const overrideH = wall.presetOverrides?.[scenarioId]?.height;
  if (Number.isFinite(overrideH) && overrideH > 0) return overrideH;
  if (Number.isFinite(wall.height) && wall.height > 0) return wall.height;
  const floor = (house?.floors || []).find(f => f.id === wall.floor);
  if (floor) {
    const unitId = wall.unitId || '1b';
    const room = (floor.rooms || []).find(r => (r.unitId || '1b') === unitId);
    if (Number.isFinite(room?.unitCeilingHeight) && room.unitCeilingHeight > 0) {
      return room.unitCeilingHeight;
    }
    if (Number.isFinite(floor.ceilingHeight) && floor.ceilingHeight > 0) {
      return floor.ceilingHeight;
    }
  }
  return 2.75;
}

function resolveOpeningForScenario(op, scenarioId) {
  if (!op || typeof op !== 'object') return null;
  if (op.removed) return null;
  if (Array.isArray(op.removedInScenarios) && op.removedInScenarios.includes(scenarioId)) {
    return null;
  }
  if (op.presetOverrides?.[scenarioId]?.removed) return null;
  if (op.presetOnly && op.presetOnly !== scenarioId) return null;

  const scOv = op.presetOverrides?.[scenarioId];
  const isDes = scenarioId === 'desired';

  const width =
    scOv?.width !== undefined
      ? scOv.width
      : isDes && op.desiredWidth !== undefined
        ? op.desiredWidth
        : op.width;
  const height =
    scOv?.height !== undefined
      ? scOv.height
      : isDes && op.desiredHeight !== undefined
        ? op.desiredHeight
        : op.height;

  return { width, height };
}

function resolveScenarioWallMaterials(wall, house, scenarioId) {
  const base = resolveWallMaterials(wall, house, scenarioId);
  const scOv = wall.presetOverrides?.[scenarioId];
  if (!scOv) return base;
  return {
    matA: scOv.manualMatA || scOv.sideA || base.matA,
    matB: scOv.manualMatB || scOv.sideB || base.matB
  };
}

/**
 * Compute exact floor area in m² for a room.
 * Uses the shoelace formula when `room.polygon` has >= 3 points,
 * otherwise falls back to rectangular `room.bounds`.
 */
export function computeFloorAreaSqM(room) {
  if (!room || typeof room !== 'object') return 0;

  if (Array.isArray(room.polygon) && room.polygon.length >= 3) {
    let sum = 0;
    const pts = room.polygon;
    for (let i = 0; i < pts.length; i++) {
      const p1 = pts[i];
      const p2 = pts[(i + 1) % pts.length];
      if (!Array.isArray(p1) || !Array.isArray(p2)) return 0;
      const x1 = Number(p1[0]);
      const z1 = Number(p1[1]);
      const x2 = Number(p2[0]);
      const z2 = Number(p2[1]);
      if (!Number.isFinite(x1) || !Number.isFinite(z1) || !Number.isFinite(x2) || !Number.isFinite(z2)) {
        return 0;
      }
      sum += x1 * z2 - x2 * z1;
    }
    return Math.abs(sum) * 0.5;
  }

  if (room.bounds && typeof room.bounds === 'object') {
    const x1 = Number(room.bounds.x1);
    const x2 = Number(room.bounds.x2);
    const z1 = Number(room.bounds.z1);
    const z2 = Number(room.bounds.z2);
    if (!Number.isFinite(x1) || !Number.isFinite(x2) || !Number.isFinite(z1) || !Number.isFinite(z2)) {
      return 0;
    }
    return Math.max(0, (x2 - x1) * (z2 - z1));
  }

  return 0;
}

/**
 * Compute net wall surface area (one side) in m² for a wall in a given scenario.
 * Subtracts active openings' `width * height`, returning 0 if the wall is removed or inactive.
 */
export function computeNetWallAreaSqM(wall, house, scenarioId = 'current') {
  if (!isWallActiveInScenario(wall, scenarioId)) return 0;

  const len = Math.hypot((wall.x2 ?? 0) - (wall.x1 ?? 0), (wall.z2 ?? 0) - (wall.z1 ?? 0));
  if (!Number.isFinite(len) || len <= 0) return 0;

  const wallHeight = Math.max(0, resolveWallHeight(wall, house, scenarioId));
  const grossArea = len * wallHeight;

  let openingArea = 0;
  for (const op of wall.openings || []) {
    const resolved = resolveOpeningForScenario(op, scenarioId);
    if (!resolved) continue;
    const ow = Math.max(0, Number(resolved.width) || 0);
    const oh = Math.max(0, Math.min(wallHeight, Number(resolved.height) || 0));
    openingArea += ow * oh;
  }

  return Math.max(0, grossArea - openingArea);
}

/**
 * Compute room areas, paintable/tileable wall areas by material, and demolished/added
 * wall lengths comparing `activeScenarioId` against `baseScenarioId`.
 */
export function computeScenarioTakeoff(
  house,
  activeScenarioId = 'current',
  baseScenarioId = 'current',
  activeUnit = 'all'
) {
  const rooms = [];
  let rawTotalFloor = 0;

  for (const floor of house?.floors || []) {
    for (const room of floor.rooms || []) {
      if (!matchesActiveUnit(room, activeUnit)) continue;
      if (room.presetOnly && room.presetOnly !== activeScenarioId) continue;
      if (Array.isArray(room.hiddenInScenarios) && room.hiddenInScenarios.includes(activeScenarioId)) {
        continue;
      }

      const rawArea = computeFloorAreaSqM(room);
      rawTotalFloor += rawArea;
      rooms.push({
        id: room.id,
        label: room.name || room.label || room.id,
        floor: floor.id,
        unitId: room.unitId || '1b',
        areaSqM: round2(rawArea)
      });
    }
  }

  const paintableRaw = Object.create(null);
  let rawTotalWall = 0;
  let rawDemolished = 0;
  let rawAdded = 0;

  for (const wall of house?.walls || []) {
    if (!matchesActiveUnit(wall, activeUnit)) continue;
    const len = Math.hypot((wall.x2 ?? 0) - (wall.x1 ?? 0), (wall.z2 ?? 0) - (wall.z1 ?? 0));
    if (!Number.isFinite(len) || len <= 0) continue;

    const activeNow = isWallActiveInScenario(wall, activeScenarioId);
    const activeInBase = isWallActiveInScenario(wall, baseScenarioId, {
      ignoreGlobalRemoved: true
    });

    if (wall.removed && !activeNow && activeInBase) {
      rawDemolished += len;
    } else if (activeInBase && !activeNow) {
      rawDemolished += len;
    } else if (!activeInBase && activeNow) {
      rawAdded += len;
    }

    if (!activeNow) continue;

    const netArea = computeNetWallAreaSqM(wall, house, activeScenarioId);
    rawTotalWall += netArea;

    const { matA, matB } = resolveScenarioWallMaterials(wall, house, activeScenarioId);
    if (!(wall.exterior && !wall.sideARoom) && matA && matA !== 'removed_ghost') {
      paintableRaw[matA] = (paintableRaw[matA] || 0) + netArea;
    }
    if (!(wall.exterior && !wall.sideBRoom) && matB && matB !== 'removed_ghost') {
      paintableRaw[matB] = (paintableRaw[matB] || 0) + netArea;
    }
  }

  const paintableByMaterial = {};
  for (const [matKey, area] of Object.entries(paintableRaw)) {
    paintableByMaterial[matKey] = round2(area);
  }

  return {
    totalFloorSqM: round2(rawTotalFloor),
    rooms,
    paintableByMaterial,
    totalWallSqM: round2(rawTotalWall),
    demolishedWallMeters: round2(rawDemolished),
    addedWallMeters: round2(rawAdded)
  };
}
