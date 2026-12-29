import { MATERIAL_OPTIONS, normalizeMaterialKey } from '../materials/proceduralMaterials.js';
import { resolveWallMaterials } from '../scene/wallBuilder.js';
import { getUnitMeta } from '../data/composeEstate.js';
import { MAX_IMPORT_BYTES, parseSafeJson, validateHouseSnapshot } from '../utils/houseValidation.js';
import { computeScenarioTakeoff } from '../utils/takeoff.js';
import { generateGeminiDiff } from '../utils/geminiDiff.js';

const ALLOWED_OPENING_KEYS = new Set(['offset', 'width', 'height', 'sill']);
const DESIRED_OPENING_KEY_MAP = {
  offset: 'desiredOffset',
  width: 'desiredWidth',
  height: 'desiredHeight',
  sill: 'desiredSill'
};

const MATERIAL_LABEL_MAP = new Map(MATERIAL_OPTIONS);

let catalogSeq = 0;

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function attachLoadedUnitsSet(house, fallbackSource = null) {
  if (!house || typeof house !== 'object') return house;
  let loadedIds = null;
  if (house.loadedUnits instanceof Set) {
    loadedIds = [...house.loadedUnits];
  } else if (fallbackSource?.loadedUnits instanceof Set) {
    loadedIds = [...fallbackSource.loadedUnits];
  } else if (Array.isArray(house.unitsMeta) && house.unitsMeta.length > 0) {
    loadedIds = house.unitsMeta.map(u => (typeof u === 'string' ? u : u?.id)).filter(Boolean);
  } else if (house.unitsMeta && typeof house.unitsMeta === 'object') {
    loadedIds = Object.keys(house.unitsMeta);
  } else {
    loadedIds = ['1b'];
  }
  Object.defineProperty(house, 'loadedUnits', {
    value: new Set(loadedIds.length > 0 ? loadedIds : ['1b']),
    writable: true,
    enumerable: false,
    configurable: true
  });
  return house;
}

function cloneHouseWithLoadedUnits(obj, fallbackSource = obj) {
  return attachLoadedUnitsSet(deepClone(obj), fallbackSource);
}

function isWallRemovedInPreset(wall, preset) {
  if (!wall || typeof wall !== 'object') return false;
  const scOv =
    preset && wall.presetOverrides && Object.hasOwn(wall.presetOverrides, preset)
      ? wall.presetOverrides[preset]
      : null;
  if (scOv && typeof scOv.removed === 'boolean') {
    return scOv.removed;
  }
  return Boolean(
    wall.removed ||
      (Array.isArray(wall.removedInScenarios) && wall.removedInScenarios.includes(preset))
  );
}

function isOpeningActiveInPreset(op, preset) {
  if (!op || typeof op !== 'object') return false;
  if (op.removed) return false;
  if (op.presetOnly && op.presetOnly !== preset) return false;
  if (preset && Array.isArray(op.removedInScenarios) && op.removedInScenarios.includes(preset)) {
    return false;
  }
  if (preset && op.presetOverrides?.[preset]?.removed) {
    return false;
  }
  return true;
}

function clampCoord(val, min = -500, max = 500) {
  return Number(Math.max(min, Math.min(max, val)).toFixed(3));
}

function ensureRenovationPresets(house) {
  if (!house || typeof house !== 'object') return {};
  if (!house.renovationPresets || typeof house.renovationPresets !== 'object') {
    house.renovationPresets = {
      current: { label: 'Current', roomOverrides: {} },
      desired: { label: 'Desired', roomOverrides: {} }
    };
  }
  if (!Object.hasOwn(house.renovationPresets, 'current')) {
    house.renovationPresets.current = { label: 'Current', roomOverrides: {} };
  }
  return house.renovationPresets;
}

/**
 * Update floor ceiling height for the active unit (or all units) without lowering
 * the shared floor.ceilingHeight below other units on the same floor.
 */
export function applyFloorCeilingHeight(house, floorId, activeUnit, newHeight) {
  const floor = (house?.floors || []).find(f => f.id === floorId);
  if (!floor) return null;
  const parsed = Number(newHeight);
  if (!Number.isFinite(parsed)) return null;
  const clamped = Math.max(1.0, Math.min(5.0, parsed));
  const isAll = !activeUnit || activeUnit === 'all';

  for (const r of floor.rooms || []) {
    if (isAll || (r.unitId || '1b') === activeUnit) {
      r.unitCeilingHeight = clamped;
    }
  }
  for (const w of house.walls || []) {
    if (w.floor === floorId && (isAll || (w.unitId || '1b') === activeUnit)) {
      w.height = clamped;
    }
  }
  for (const rc of house.exterior?.roofCaps || []) {
    if (rc.floor === floorId && (isAll || (rc.unitId || '1b') === activeUnit)) {
      rc.unitCeilingHeight = clamped;
    }
  }

  const rooms = floor.rooms || [];
  floor.ceilingHeight =
    rooms.length > 0
      ? Math.max(...rooms.map(r => r.unitCeilingHeight ?? floor.ceilingHeight))
      : clamped;
  return clamped;
}

/**
 * Read an opening field respecting preset overrides (`desired*` for 'desired',
 * `presetOverrides[preset]` for custom scenarios).
 */
export function getOpeningFieldValue(op, preset, key) {
  if (!op || !ALLOWED_OPENING_KEYS.has(key)) return undefined;
  if (preset && preset !== 'current') {
    if (op.presetOverrides?.[preset]?.[key] !== undefined) {
      return op.presetOverrides[preset][key];
    }
    if (preset === 'desired') {
      const desKey = DESIRED_OPENING_KEY_MAP[key];
      if (op[desKey] !== undefined) return op[desKey];
    }
  }
  return op[key];
}

/**
 * Write an opening field to `desired*` when preset === 'desired',
 * `presetOverrides[preset]` for custom scenarios, or base field for 'current'.
 */
export function setOpeningFieldValue(op, preset, key, val) {
  if (!op || !ALLOWED_OPENING_KEYS.has(key)) return;
  if (preset && preset !== 'current') {
    if (preset === 'desired') {
      const desKey = DESIRED_OPENING_KEY_MAP[key];
      op[desKey] = val;
    } else {
      if (!op.presetOverrides || typeof op.presetOverrides !== 'object') {
        op.presetOverrides = {};
      }
      if (!op.presetOverrides[preset] || typeof op.presetOverrides[preset] !== 'object') {
        op.presetOverrides[preset] = {};
      }
      op.presetOverrides[preset][key] = val;
    }
  } else {
    op[key] = val;
  }
}

/**
 * Create a new renovation scenario on `house`, optionally cloning overrides from `sourceScenarioId`.
 * Returns the generated scenario ID string, or null if `house` is invalid.
 */
export function createScenario(house, name, sourceScenarioId = null) {
  if (!house || typeof house !== 'object') return null;
  const presets = ensureRenovationPresets(house);
  const cleanName =
    typeof name === 'string' && name.trim() ? name.trim().slice(0, 60) : 'New Scenario';

  let seq = 0;
  let newId = `scenario_${Date.now()}`;
  while (Object.hasOwn(presets, newId)) {
    seq += 1;
    newId = `scenario_${Date.now()}_${seq}`;
  }

  const hasSource =
    typeof sourceScenarioId === 'string' &&
    sourceScenarioId.length > 0 &&
    Object.hasOwn(presets, sourceScenarioId);

  const roomOverrides = hasSource
    ? deepClone(presets[sourceScenarioId]?.roomOverrides || {})
    : {};

  presets[newId] = {
    label: cleanName,
    roomOverrides
  };

  if (hasSource && sourceScenarioId !== newId) {
    const existingWallIds = new Set((house.walls || []).map(w => w?.id).filter(Boolean));
    const existingFixtureIds = new Set((house.fixtures || []).map(f => f?.id).filter(Boolean));
    const makeUniqueId = (baseId, usedSet, maxLen = 128) => {
      const safeBase = String(baseId || 'item').slice(0, Math.max(16, maxLen - newId.length - 8));
      const baseCandidate = `${safeBase}__${newId}`.slice(0, maxLen);
      let candidate = baseCandidate;
      let idx = 1;
      while (usedSet.has(candidate)) {
        const suffix = `_${idx}`;
        candidate = `${baseCandidate.slice(0, maxLen - suffix.length)}${suffix}`;
        idx += 1;
      }
      usedSet.add(candidate);
      return candidate;
    };

    const clonedWalls = [];
    for (const wall of house.walls || []) {
      if (wall.presetOnly === sourceScenarioId) {
        const clonedWall = deepClone(wall);
        clonedWall.id = makeUniqueId(wall.id || 'wall', existingWallIds, 128);
        clonedWall.presetOnly = newId;
        if (Array.isArray(clonedWall.removedInScenarios) && clonedWall.removedInScenarios.includes(sourceScenarioId)) {
          clonedWall.removedInScenarios = clonedWall.removedInScenarios.map(id => (id === sourceScenarioId ? newId : id));
        }
        if (clonedWall.presetOverrides?.[sourceScenarioId]) {
          clonedWall.presetOverrides[newId] = deepClone(clonedWall.presetOverrides[sourceScenarioId]);
        }
        const clonedWallOpIds = new Set((clonedWall.openings || []).map(o => o?.id).filter(Boolean));
        for (const op of clonedWall.openings || []) {
          if (op.presetOnly === sourceScenarioId) {
            op.id = makeUniqueId(op.id || 'op', clonedWallOpIds, 128);
            op.presetOnly = newId;
          }
        }
        clonedWalls.push(clonedWall);
        continue;
      }

      if (Array.isArray(wall.removedInScenarios) && wall.removedInScenarios.includes(sourceScenarioId)) {
        wall.removedInScenarios.push(newId);
      }
      if (wall.presetOverrides?.[sourceScenarioId]) {
        wall.presetOverrides[newId] = deepClone(wall.presetOverrides[sourceScenarioId]);
      }

      const existingOpIds = new Set((wall.openings || []).map(o => o?.id).filter(Boolean));
      const clonedOpenings = [];
      for (const op of wall.openings || []) {
        if (op.presetOnly === sourceScenarioId) {
          const clonedOp = deepClone(op);
          clonedOp.id = makeUniqueId(op.id || 'op', existingOpIds, 128);
          clonedOp.presetOnly = newId;
          if (Array.isArray(clonedOp.removedInScenarios) && clonedOp.removedInScenarios.includes(sourceScenarioId)) {
            clonedOp.removedInScenarios = clonedOp.removedInScenarios.map(id => (id === sourceScenarioId ? newId : id));
          }
          if (clonedOp.presetOverrides?.[sourceScenarioId]) {
            clonedOp.presetOverrides[newId] = deepClone(clonedOp.presetOverrides[sourceScenarioId]);
          }
          clonedOpenings.push(clonedOp);
          continue;
        }
        if (Array.isArray(op.removedInScenarios) && op.removedInScenarios.includes(sourceScenarioId)) {
          op.removedInScenarios.push(newId);
        }
        if (op.presetOverrides?.[sourceScenarioId]) {
          op.presetOverrides = op.presetOverrides || {};
          op.presetOverrides[newId] = deepClone(op.presetOverrides[sourceScenarioId]);
        } else if (sourceScenarioId === 'desired') {
          const desPatch = {};
          if (op.desiredOffset !== undefined) desPatch.offset = op.desiredOffset;
          if (op.desiredWidth !== undefined) desPatch.width = op.desiredWidth;
          if (op.desiredHeight !== undefined) desPatch.height = op.desiredHeight;
          if (op.desiredSill !== undefined) desPatch.sill = op.desiredSill;
          if (op.desiredStyle !== undefined) desPatch.style = op.desiredStyle;
          if (op.desiredType !== undefined) desPatch.type = op.desiredType;
          if (Object.keys(desPatch).length > 0) {
            op.presetOverrides = op.presetOverrides || {};
            op.presetOverrides[newId] = desPatch;
          }
        }
      }
      if (clonedOpenings.length > 0) {
        wall.openings = wall.openings || [];
        wall.openings.push(...clonedOpenings);
      }
    }
    if (clonedWalls.length > 0) {
      house.walls = house.walls || [];
      house.walls.push(...clonedWalls);
    }

    const clonedFixtures = [];
    for (const fx of house.fixtures || []) {
      if (fx.presetOnly === sourceScenarioId) {
        const clonedFx = deepClone(fx);
        clonedFx.id = makeUniqueId(fx.id || 'fx', existingFixtureIds, 128);
        clonedFx.presetOnly = newId;
        if (Array.isArray(clonedFx.hiddenInScenarios) && clonedFx.hiddenInScenarios.includes(sourceScenarioId)) {
          clonedFx.hiddenInScenarios = clonedFx.hiddenInScenarios.map(id => (id === sourceScenarioId ? newId : id));
        }
        if (clonedFx.materialByPreset?.[sourceScenarioId]) {
          clonedFx.materialByPreset[newId] = clonedFx.materialByPreset[sourceScenarioId];
        }
        if (clonedFx.fixtureOverrides?.[sourceScenarioId]) {
          clonedFx.fixtureOverrides[newId] = deepClone(clonedFx.fixtureOverrides[sourceScenarioId]);
        }
        clonedFixtures.push(clonedFx);
        continue;
      }
      if (Array.isArray(fx.hiddenInScenarios) && fx.hiddenInScenarios.includes(sourceScenarioId)) {
        fx.hiddenInScenarios.push(newId);
      }
      if (fx.materialByPreset?.[sourceScenarioId]) {
        fx.materialByPreset[newId] = fx.materialByPreset[sourceScenarioId];
      }
      if (fx.fixtureOverrides?.[sourceScenarioId]) {
        fx.fixtureOverrides = fx.fixtureOverrides || {};
        fx.fixtureOverrides[newId] = deepClone(fx.fixtureOverrides[sourceScenarioId]);
      }
    }
    if (clonedFixtures.length > 0) {
      house.fixtures = house.fixtures || [];
      house.fixtures.push(...clonedFixtures);
    }
  }

  return newId;
}

/**
 * Rename an existing scenario in `house.renovationPresets`.
 */
export function renameScenario(house, scenarioId, newName) {
  if (!house?.renovationPresets || typeof scenarioId !== 'string') return false;
  if (!Object.hasOwn(house.renovationPresets, scenarioId)) return false;
  const cleanName = typeof newName === 'string' ? newName.trim().slice(0, 60) : '';
  if (!cleanName) return false;
  house.renovationPresets[scenarioId].label = cleanName;
  return true;
}

/**
 * Delete a scenario from `house.renovationPresets` and clean up per-scenario overrides.
 * Refuses to delete the baseline `'current'` scenario.
 */
export function deleteScenario(house, scenarioId) {
  if (!house?.renovationPresets || typeof scenarioId !== 'string' || !scenarioId) return false;
  if (scenarioId === 'current') return false;
  if (!Object.hasOwn(house.renovationPresets, scenarioId)) return false;

  delete house.renovationPresets[scenarioId];

  if (Array.isArray(house.walls)) {
    house.walls = house.walls.filter(w => w.presetOnly !== scenarioId);
  }
  for (const wall of house.walls || []) {
    if (Array.isArray(wall.removedInScenarios)) {
      wall.removedInScenarios = wall.removedInScenarios.filter(id => id !== scenarioId);
    }
    if (wall.presetOverrides && Object.hasOwn(wall.presetOverrides, scenarioId)) {
      delete wall.presetOverrides[scenarioId];
    }
    if (Array.isArray(wall.openings)) {
      wall.openings = wall.openings.filter(op => op.presetOnly !== scenarioId);
    }
    for (const op of wall.openings || []) {
      if (Array.isArray(op.removedInScenarios)) {
        op.removedInScenarios = op.removedInScenarios.filter(id => id !== scenarioId);
      }
      if (op.presetOverrides && Object.hasOwn(op.presetOverrides, scenarioId)) {
        delete op.presetOverrides[scenarioId];
      }
    }
  }

  if (Array.isArray(house.fixtures)) {
    house.fixtures = house.fixtures.filter(fx => fx.presetOnly !== scenarioId);
  }
  for (const fx of house.fixtures || []) {
    if (Array.isArray(fx.hiddenInScenarios)) {
      fx.hiddenInScenarios = fx.hiddenInScenarios.filter(id => id !== scenarioId);
    }
    if (fx.materialByPreset && Object.hasOwn(fx.materialByPreset, scenarioId)) {
      delete fx.materialByPreset[scenarioId];
    }
    if (fx.fixtureOverrides && Object.hasOwn(fx.fixtureOverrides, scenarioId)) {
      delete fx.fixtureOverrides[scenarioId];
    }
  }

  if (house.activePreset === scenarioId) {
    house.activePreset = 'current';
  }
  return true;
}

/**
 * Nudge a fixture horizontally in (X, Z) meters, keeping `fx.pos` and `fx.plan.pos` synchronized
 * in `'current'` or when `fx.presetOnly === preset`, and isolating to `fx.fixtureOverrides[preset].pos`
 * in other scenarios.
 */
export function nudgeFixture(fx, dx = 0, dz = 0, preset = 'current') {
  if (!fx || typeof fx !== 'object') return null;
  const ndx = Number(dx) || 0;
  const ndz = Number(dz) || 0;
  const scenarioId = typeof preset === 'string' && preset.trim() ? preset.trim() : 'current';

  if (scenarioId !== 'current' && fx.presetOnly !== scenarioId) {
    fx.fixtureOverrides = fx.fixtureOverrides || {};
    fx.fixtureOverrides[scenarioId] = fx.fixtureOverrides[scenarioId] || {};
    const ov = fx.fixtureOverrides[scenarioId];
    const basePos =
      Array.isArray(ov.pos) && ov.pos.length >= 2
        ? ov.pos
        : Array.isArray(fx.pos)
          ? fx.pos
          : fx.plan?.pos;
    const curX = Number(basePos?.[0]) || 0;
    const curZ = Number(basePos?.[1]) || 0;
    ov.pos = [clampCoord(curX + ndx), clampCoord(curZ + ndz)];
    return ov.pos;
  }

  const curX = Number(fx.pos?.[0]) || 0;
  const curZ = Number(fx.pos?.[1]) || 0;
  fx.pos = [clampCoord(curX + ndx), clampCoord(curZ + ndz)];
  if (fx.plan && Array.isArray(fx.plan.pos)) {
    const px = Number(fx.plan.pos[0]) || 0;
    const pz = Number(fx.plan.pos[1]) || 0;
    fx.plan.pos = [clampCoord(px + ndx), clampCoord(pz + ndz)];
  }
  return fx.pos;
}

/**
 * Rotate a fixture around the vertical Y axis by `deltaDeg` degrees, isolating to
 * `fx.fixtureOverrides[preset].rotY` when `preset !== 'current'` and `fx.presetOnly !== preset`.
 */
export function rotateFixture(fx, deltaDeg = 0, preset = 'current') {
  if (!fx || typeof fx !== 'object') return null;
  const deg = Number(deltaDeg);
  if (!Number.isFinite(deg)) return null;
  const rad = (deg * Math.PI) / 180;
  const twoPi = Math.PI * 2;
  const scenarioId = typeof preset === 'string' && preset.trim() ? preset.trim() : 'current';

  const normalizeAngle = baseRot => {
    let next = ((Number(baseRot) || 0) + rad) % twoPi;
    if (next < 0) next += twoPi;
    if (next > Math.PI) next -= twoPi;
    return Number(next.toFixed(4));
  };

  if (scenarioId !== 'current' && fx.presetOnly !== scenarioId) {
    fx.fixtureOverrides = fx.fixtureOverrides || {};
    fx.fixtureOverrides[scenarioId] = fx.fixtureOverrides[scenarioId] || {};
    const ov = fx.fixtureOverrides[scenarioId];
    const baseRot = Number.isFinite(ov.rotY) ? ov.rotY : fx.rotY;
    ov.rotY = normalizeAngle(baseRot);
    return ov.rotY;
  }

  fx.rotY = normalizeAngle(fx.rotY);
  return fx.rotY;
}

/**
 * Toggle whether a fixture is hidden in the active `preset` via `fx.hiddenInScenarios`.
 * Returns `true` if the fixture is now visible in `preset`, `false` if now hidden.
 */
export function toggleFixtureScenarioVisibility(fx, preset = 'current') {
  if (!fx || typeof fx !== 'object') return null;
  const scenarioId = typeof preset === 'string' && preset.trim() ? preset.trim() : 'current';
  const current = Array.isArray(fx.hiddenInScenarios) ? fx.hiddenInScenarios : [];
  const wasHidden = current.includes(scenarioId) || fx.fixtureOverrides?.[scenarioId]?.hidden === true;
  if (wasHidden) {
    fx.hiddenInScenarios = current.filter(id => id !== scenarioId);
    if (fx.fixtureOverrides?.[scenarioId]?.hidden !== undefined) {
      delete fx.fixtureOverrides[scenarioId].hidden;
    }
    return true;
  }
  fx.hiddenInScenarios = [...new Set([...current, scenarioId])];
  return false;
}

const CATALOG_TEMPLATES = {
  sofa: {
    name: 'Sofa',
    kind: 'seating_table',
    variant: 'sofa',
    layer: 'furniture',
    size: [1.8, 0.8, 0.85],
    material: 'sofa_black',
    plan: { show: 'furniture', icon: 'sofa_3seat', fill: '#fef3c7', stroke: '#78350f' }
  },
  dining_table: {
    name: 'Dining Table',
    kind: 'seating_table',
    variant: 'dining_set',
    layer: 'furniture',
    size: [1.4, 0.76, 2.0],
    material: 'warm_oak_laminate',
    plan: { show: 'furniture', icon: 'rect', fill: '#fef3c7', stroke: '#78350f' }
  },
  bed: {
    name: 'Bed',
    kind: 'seating_table',
    variant: 'modern_bed',
    layer: 'furniture',
    size: [1.4, 0.52, 1.94],
    material: 'cushion_cream',
    plan: { show: 'furniture', icon: 'bed', fill: '#ffffff', stroke: '#475569' }
  },
  desk: {
    name: 'Desk',
    kind: 'seating_table',
    variant: 'desk_triple_monitor',
    layer: 'furniture',
    size: [1.44, 0.75, 0.68],
    material: 'white_trim',
    plan: { show: 'furniture', icon: 'desk_triple_monitor', fill: '#ffffff', stroke: '#64748b' }
  },
  cabinet: {
    name: 'Cabinet',
    kind: 'cabinet_run',
    variant: 'base_cabinet',
    layer: 'furniture',
    size: [1.0, 0.88, 0.52],
    material: 'warm_oak_laminate',
    plan: { show: 'furniture', icon: 'rect', fill: '#f1f5f9', stroke: '#475569' }
  },
  plant: {
    name: 'Potted Plant',
    kind: 'outdoor_feature',
    variant: 'potted_plant',
    layer: 'furniture',
    size: [0.36, 0.65, 0.36],
    material: 'ceramic_white',
    params: { scale: 1.0 },
    plan: { show: 'furniture', icon: 'plant', radius: 0.22 }
  },
  radiator: {
    name: 'Radiator',
    kind: 'radiator',
    variant: 'ribbed_panel',
    layer: 'fixtures',
    size: [0.8, 0.65, 0.08],
    material: 'white_trim',
    yOffset: 0.14,
    plan: { show: 'always', icon: 'rect', fill: '#f8fafc', stroke: '#475569' }
  },
  lamp: {
    name: 'Floor Lamp',
    kind: 'light_fixture',
    variant: 'arched_floor_lamp',
    layer: 'furniture',
    size: [0.38, 1.75, 0.38],
    material: 'chrome',
    plan: { show: 'furniture', icon: 'circle', radius: 0.22, fill: '#fef9c3', stroke: '#334155' }
  }
};

/**
 * Create a schema-validated catalog fixture ready to append to `house.fixtures`.
 */
export function createCatalogFixture(kind, floor = '1F', unitId = '1b', pos = [2, 2], roomId = null) {
  const cleanKind = Object.hasOwn(CATALOG_TEMPLATES, kind) ? kind : 'cabinet';
  const tpl = CATALOG_TEMPLATES[cleanKind];
  catalogSeq += 1;

  const px = clampCoord(Number(pos?.[0]) || 0);
  const pz = clampCoord(Number(pos?.[1]) || 0);

  const fx = {
    id: `fx_${cleanKind}_${Date.now()}_${catalogSeq}`,
    name: tpl.name,
    unitId: typeof unitId === 'string' && unitId ? unitId : '1b',
    floor: typeof floor === 'string' && floor ? floor : '1F',
    kind: tpl.kind,
    variant: tpl.variant,
    layer: tpl.layer,
    anchorY: 'floor',
    pos: [px, pz],
    size: [...tpl.size],
    rotY: 0,
    material: tpl.material,
    editable: true,
    plan: deepClone(tpl.plan)
  };

  if (typeof roomId === 'string' && roomId.trim()) {
    fx.roomId = roomId.trim();
  }
  if (tpl.yOffset !== undefined) {
    fx.yOffset = tpl.yOffset;
  }
  if (tpl.params) {
    fx.params = deepClone(tpl.params);
  }
  return fx;
}

function resolveRoomPlacement(house, floorId, unitId) {
  const floor = (house?.floors || []).find(f => f.id === floorId);
  const rooms = (floor?.rooms || []).filter(
    r => !unitId || unitId === 'all' || (r.unitId || '1b') === unitId
  );
  const room = rooms[0] || null;
  if (room) {
    if (Array.isArray(room.labelPos) && room.labelPos.length >= 2) {
      return { roomId: room.id, pos: [room.labelPos[0], room.labelPos[1]] };
    }
    if (room.bounds) {
      return {
        roomId: room.id,
        pos: [
          (room.bounds.x1 + room.bounds.x2) / 2,
          (room.bounds.z1 + room.bounds.z2) / 2
        ]
      };
    }
    if (Array.isArray(room.polygon) && room.polygon.length >= 3) {
      const sx = room.polygon.reduce((acc, p) => acc + p[0], 0) / room.polygon.length;
      const sz = room.polygon.reduce((acc, p) => acc + p[1], 0) / room.polygon.length;
      return { roomId: room.id, pos: [sx, sz] };
    }
  }
  const um = getUnitMeta(house, unitId);
  if (um?.center) {
    return { roomId: room?.id || null, pos: [...um.center] };
  }
  return { roomId: room?.id || null, pos: [3.1, 3.2] };
}

/**
 * Interactive Renovation Studio: multi-scenario CRUD, live m² takeoff, wall & furniture/fixture
 * editing, floor ceiling heights, undo/redo, JSON import/export, and Gemini semantic diff.
 */
export class RenovationStudio {
  constructor({
    state,
    baselineHouse,
    estate = null,
    onChange,
    onToast,
    onBeforeAfterToggle,
    onScenarioChange
  }) {
    this.state = state;
    this.baselineHouse = baselineHouse;
    this.estate = estate;
    this.onChange = typeof onChange === 'function' ? onChange : () => {};
    this.onToast = typeof onToast === 'function' ? onToast : () => {};
    this.onBeforeAfterToggle =
      typeof onBeforeAfterToggle === 'function' ? onBeforeAfterToggle : null;
    this.onScenarioChange =
      typeof onScenarioChange === 'function' ? onScenarioChange : null;

    this.undoStack = [];
    this.redoStack = [];
    this.maxHistory = 40;

    this.drawerEl = document.getElementById('renovate-drawer');
    this.btnToggle = document.getElementById('btn-renovate');
    this.btnClose = document.getElementById('btn-close-drawer');
    this.btnUndo = document.getElementById('btn-undo');
    this.btnRedo = document.getElementById('btn-redo');

    this.bindUI();
  }

  pushHistory() {
    this.undoStack.push(cloneHouseWithLoadedUnits(this.state.house));
    if (this.undoStack.length > this.maxHistory) this.undoStack.shift();
    this.redoStack.length = 0;
    this.updateHistoryButtons();
  }

  undo() {
    if (!this.undoStack.length) return;
    this.redoStack.push(cloneHouseWithLoadedUnits(this.state.house));
    this.state.house = attachLoadedUnitsSet(this.undoStack.pop(), this.state.house);
    this.ensureValidSelections();
    this.updateHistoryButtons();
    this.onChange();
    this.onToast('Undid last change');
  }

  redo() {
    if (!this.redoStack.length) return;
    this.undoStack.push(cloneHouseWithLoadedUnits(this.state.house));
    this.state.house = attachLoadedUnitsSet(this.redoStack.pop(), this.state.house);
    this.ensureValidSelections();
    this.updateHistoryButtons();
    this.onChange();
    this.onToast('Redid change');
  }

  ensureValidSelections() {
    const presets = ensureRenovationPresets(this.state.house);
    if (!Object.hasOwn(presets, this.state.preset)) {
      this.state.preset = 'current';
    }
    if (
      this.state.selectedWallId &&
      !(this.state.house.walls || []).some(w => w.id === this.state.selectedWallId)
    ) {
      this.state.selectedWallId = null;
    }
    if (
      this.state.selectedFixtureId &&
      !(this.state.house.fixtures || []).some(f => f.id === this.state.selectedFixtureId)
    ) {
      this.state.selectedFixtureId = null;
    }
  }

  updateHistoryButtons() {
    if (this.btnUndo) this.btnUndo.disabled = this.undoStack.length === 0;
    if (this.btnRedo) this.btnRedo.disabled = this.redoStack.length === 0;
  }

  toggleDrawer(force) {
    this.state.renovateOpen = typeof force === 'boolean' ? force : !this.state.renovateOpen;
    this.drawerEl?.classList.toggle('closed', !this.state.renovateOpen);
    this.btnToggle?.classList.toggle('cyan-active', this.state.renovateOpen);
    if (!this.state.renovateOpen && (this.state.selectedWallId || this.state.selectedFixtureId)) {
      this.state.selectedWallId = null;
      this.state.selectedFixtureId = null;
      this.onChange('select');
    } else if (this.state.renovateOpen) {
      this.refreshUI();
    }
  }

  selectWall(wallId) {
    this.state.selectedWallId = wallId || null;
    if (wallId) {
      this.state.selectedFixtureId = null;
      if (!this.state.renovateOpen) {
        this.toggleDrawer(true);
      }
    }
    this.onChange('select');
  }

  selectFixture(fixtureId) {
    this.state.selectedFixtureId = fixtureId || null;
    if (fixtureId) {
      this.state.selectedWallId = null;
      if (!this.state.renovateOpen) {
        this.toggleDrawer(true);
      }
    }
    this.onChange('select');
  }

  getSelectedWall() {
    return (this.state.house.walls || []).find(w => w.id === this.state.selectedWallId) || null;
  }

  getSelectedFixture() {
    return (
      (this.state.house.fixtures || []).find(fx => fx.id === this.state.selectedFixtureId) || null
    );
  }

  switchScenario(scenarioId, { notify = true } = {}) {
    const presets = ensureRenovationPresets(this.state.house);
    if (!scenarioId || !Object.hasOwn(presets, scenarioId)) return;
    this.state.preset = scenarioId;
    this.state.house.activePreset = scenarioId;
    if (this.onScenarioChange) {
      this.onScenarioChange(scenarioId);
    }
    this.onChange('scenario');
    this.refreshUI();
    if (notify) {
      const label = presets[scenarioId]?.label || scenarioId;
      this.onToast(
        scenarioId === 'desired'
          ? `Switched to ${label} (1b: 1.04 Bath, 1.05/1.02 Openings & 1.07 Hall)`
          : `Switched to ${label}`
      );
    }
  }

  syncScenarioControls() {
    const presets = ensureRenovationPresets(this.state.house);
    const entries = Object.entries(presets);
    const activeId = Object.hasOwn(presets, this.state.preset) ? this.state.preset : 'current';
    if (this.state.preset !== activeId) {
      this.state.preset = activeId;
    }

    // 1. Studio scenario dropdown
    const selStudio = document.getElementById('sel-studio-scenario');
    if (selStudio) {
      selStudio.replaceChildren();
      for (const [id, sc] of entries) {
        const opt = document.createElement('option');
        opt.value = id;
        opt.textContent = sc?.label || id;
        if (id === activeId) opt.selected = true;
        selStudio.appendChild(opt);
      }
      selStudio.value = activeId;
    }

    const delBtn = document.getElementById('btn-scenario-del');
    if (delBtn) {
      delBtn.disabled = activeId === 'current';
    }

    // 2. Topbar #preset-seg pills
    const presetSeg = document.getElementById('preset-seg');
    if (presetSeg) {
      const existingBtns = [...presetSeg.querySelectorAll('.btn[data-preset]')];
      const existingIds = existingBtns.map(b => b.dataset.preset);
      const nextIds = entries.map(([id]) => id);
      const sameOrder =
        existingIds.length === nextIds.length &&
        existingIds.every((id, idx) => id === nextIds[idx]);

      if (sameOrder) {
        existingBtns.forEach((btn, idx) => {
          const [id, sc] = entries[idx];
          btn.textContent = sc?.label || id;
          btn.classList.toggle('active', id === activeId);
        });
      } else {
        presetSeg.replaceChildren();
        for (const [id, sc] of entries) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = `btn btn-sm${id === activeId ? ' active' : ''}`;
          btn.dataset.preset = id;
          btn.textContent = sc?.label || id;
          btn.onclick = () => this.switchScenario(id, { notify: true });
          presetSeg.appendChild(btn);
        }
      }
    }

    // 3. Before / After comparison selects
    const syncCompareSelect = (elId, currentVal, fallbackIdx) => {
      const sel = document.getElementById(elId);
      if (!sel) return;
      sel.replaceChildren();
      for (const [id, sc] of entries) {
        const opt = document.createElement('option');
        opt.value = id;
        opt.textContent = sc?.label || id;
        sel.appendChild(opt);
      }
      if (currentVal && Object.hasOwn(presets, currentVal)) {
        sel.value = currentVal;
      } else if (entries.length > 0) {
        sel.value = entries[Math.min(fallbackIdx, entries.length - 1)][0];
      }
    };
    const ba = this.state.beforeAfter;
    syncCompareSelect('ba-scenario-a', ba?.scenarioA || 'current', 0);
    syncCompareSelect('ba-scenario-b', ba?.scenarioB || 'desired', 1);
  }

  renderTakeoffSummary() {
    const summaryEl = document.getElementById('takeoff-summary');
    if (!summaryEl) return;
    summaryEl.replaceChildren();

    const takeoff = computeScenarioTakeoff(
      this.state.house,
      this.state.preset || 'current',
      'current',
      this.state.activeUnit || 'all'
    );

    const metricsGrid = document.createElement('div');
    metricsGrid.className = 'takeoff-metrics';

    const addMetric = (lbl, val) => {
      const box = document.createElement('div');
      box.className = 'takeoff-metric';
      const l = document.createElement('span');
      l.className = 'takeoff-metric-lbl';
      l.textContent = lbl;
      const v = document.createElement('span');
      v.className = 'takeoff-metric-val';
      v.textContent = val;
      box.append(l, v);
      metricsGrid.appendChild(box);
    };

    addMetric(`Floor Area (${takeoff.rooms.length} rooms)`, `${takeoff.totalFloorSqM.toFixed(2)} m²`);
    addMetric('Net Wall Surface', `${takeoff.totalWallSqM.toFixed(2)} m²`);
    addMetric('Demolished vs Current', `${takeoff.demolishedWallMeters.toFixed(2)} m`);
    addMetric('Added vs Current', `${takeoff.addedWallMeters.toFixed(2)} m`);
    summaryEl.appendChild(metricsGrid);

    const matEntries = Object.entries(takeoff.paintableByMaterial || {}).sort(
      (a, b) => b[1] - a[1]
    );
    if (matEntries.length > 0) {
      const matTitle = document.createElement('div');
      matTitle.className = 'section-title';
      matTitle.textContent = 'Wall Finishes (m²)';
      summaryEl.appendChild(matTitle);

      const matList = document.createElement('div');
      matList.className = 'takeoff-list';
      for (const [matKey, area] of matEntries) {
        const row = document.createElement('div');
        row.className = 'takeoff-row';
        const nameSpan = document.createElement('span');
        nameSpan.textContent = MATERIAL_LABEL_MAP.get(normalizeMaterialKey(matKey)) || matKey;
        const valSpan = document.createElement('strong');
        valSpan.textContent = `${Number(area).toFixed(2)} m²`;
        row.append(nameSpan, valSpan);
        matList.appendChild(row);
      }
      summaryEl.appendChild(matList);
    }

    if (takeoff.rooms.length > 0) {
      const roomTitle = document.createElement('div');
      roomTitle.className = 'section-title';
      roomTitle.textContent = 'Room Areas (m²)';
      summaryEl.appendChild(roomTitle);

      const roomList = document.createElement('div');
      roomList.className = 'takeoff-list';
      for (const r of takeoff.rooms) {
        const row = document.createElement('div');
        row.className = 'takeoff-row';
        const nameSpan = document.createElement('span');
        nameSpan.textContent = r.label || r.id;
        const valSpan = document.createElement('strong');
        valSpan.textContent = `${Number(r.areaSqM).toFixed(2)} m²`;
        row.append(nameSpan, valSpan);
        roomList.appendChild(row);
      }
      summaryEl.appendChild(roomList);
    }
  }

  renderFloorCeilings() {
    const ceilList = document.getElementById('floor-ceilings-list');
    if (!ceilList) return;
    ceilList.replaceChildren();
    const um = getUnitMeta(this.state.house, this.state.activeUnit);
    const visibleFloors = (this.state.house?.floors || []).filter(
      f => !um || um.floors.includes(f.id)
    );
    for (const f of visibleFloors) {
      const row = document.createElement('div');
      row.className = 'field-row';
      const lbl = document.createElement('span');
      lbl.textContent = `${f.label || f.id} Height (m)`;
      const inp = document.createElement('input');
      inp.type = 'number';
      inp.step = '0.05';
      inp.min = '1.0';
      inp.max = '5.0';
      inp.id = `inp-ceil-${f.id}`;
      const unitRoom =
        this.state.activeUnit && this.state.activeUnit !== 'all'
          ? (f.rooms || []).find(r => (r.unitId || '1b') === this.state.activeUnit)
          : null;
      const displayVal = unitRoom?.unitCeilingHeight ?? f.ceilingHeight;
      inp.value = Number(displayVal).toFixed(2);
      inp.onchange = () => {
        const val = parseFloat(inp.value);
        if (!Number.isFinite(val)) return;
        this.pushHistory();
        applyFloorCeilingHeight(this.state.house, f.id, this.state.activeUnit, val);
        this.onChange();
      };
      row.append(lbl, inp);
      ceilList.appendChild(row);
    }
  }

  fillMaterialSelect(elId, currentVal) {
    const sel = document.getElementById(elId);
    if (!sel) return;
    const normVal = normalizeMaterialKey(currentVal);
    sel.replaceChildren();
    for (const [k, lbl] of MATERIAL_OPTIONS) {
      const opt = document.createElement('option');
      opt.value = k;
      opt.textContent = lbl;
      if (k === normVal) opt.selected = true;
      sel.appendChild(opt);
    }
  }

  refreshUI() {
    this.updateHistoryButtons();
    this.syncScenarioControls();
    this.renderTakeoffSummary();
    this.renderFloorCeilings();

    const wall = this.getSelectedWall();
    const fx = wall ? null : this.getSelectedFixture();
    const noMsg = document.getElementById('no-wall-msg');
    const wallCtrls = document.getElementById('wall-controls');
    const fxCtrls = document.getElementById('fixture-controls');

    if (noMsg) noMsg.style.display = wall || fx ? 'none' : 'block';
    if (wallCtrls) wallCtrls.style.display = wall ? 'flex' : 'none';
    if (fxCtrls) fxCtrls.style.display = fx ? 'flex' : 'none';

    const preset = this.state.preset || 'current';

    if (wall) {
      const unitTag = wall.unitId ? `[${wall.unitId}] ` : '';
      const wallNameEl = document.getElementById('sel-wall-name');
      if (wallNameEl) {
        wallNameEl.textContent = `${unitTag}${wall.name || wall.id} (${wall.floor})`;
      }

      const isWallRemoved = isWallRemovedInPreset(wall, preset);
      const remBtn = document.getElementById('btn-toggle-wall-removed');
      if (remBtn) {
        remBtn.textContent = isWallRemoved ? 'Restore Wall' : 'Remove Wall';
        remBtn.classList.toggle('danger', !isWallRemoved);
      }

      const x1El = document.getElementById('inp-wall-x1');
      const z1El = document.getElementById('inp-wall-z1');
      const x2El = document.getElementById('inp-wall-x2');
      const z2El = document.getElementById('inp-wall-z2');
      const thickEl = document.getElementById('inp-wall-thick');
      if (x1El) x1El.value = wall.x1.toFixed(2);
      if (z1El) z1El.value = wall.z1.toFixed(2);
      if (x2El) x2El.value = wall.x2.toFixed(2);
      if (z2El) z2El.value = wall.z2.toFixed(2);
      if (thickEl) thickEl.value = (wall.thickness || 0.14).toFixed(2);

      const baseMats = resolveWallMaterials(wall, this.state.house, preset);
      const scOv = wall.presetOverrides?.[preset];
      const matA = scOv?.manualMatA || scOv?.matA || scOv?.sideA || baseMats.matA;
      const matB = scOv?.manualMatB || scOv?.matB || scOv?.sideB || baseMats.matB;
      this.fillMaterialSelect('sel-wall-matA', matA);
      this.fillMaterialSelect('sel-wall-matB', matB);

      const list = document.getElementById('openings-list');
      if (list) {
        list.replaceChildren();
        const activeOpenings = (wall.openings || []).filter(op =>
          isOpeningActiveInPreset(op, preset)
        );
        activeOpenings.forEach((op, idx) => {
          const div = document.createElement('div');
          div.className = 'opening-item';

          const head = document.createElement('div');
          head.className = 'opening-head';
          const titleSpan = document.createElement('span');
          const rawType =
            op.presetOverrides?.[preset]?.type ||
            (preset === 'desired' && op.desiredType ? op.desiredType : op.type);
          const safeType = ['door', 'window', 'passage'].includes(rawType) ? rawType : 'opening';
          titleSpan.textContent = `${safeType.toUpperCase()} #${idx + 1}`;
          const delBtn = document.createElement('button');
          delBtn.className = 'btn btn-sm danger';
          delBtn.textContent = 'Delete';
          delBtn.onclick = () => {
            this.pushHistory();
            if (preset === 'current' || op.presetOnly === preset) {
              const rawIdx = (wall.openings || []).indexOf(op);
              if (rawIdx >= 0) wall.openings.splice(rawIdx, 1);
            } else {
              op.presetOverrides = op.presetOverrides || {};
              op.presetOverrides[preset] = op.presetOverrides[preset] || {};
              op.presetOverrides[preset].removed = true;
            }
            this.onChange();
          };
          head.append(titleSpan, delBtn);

          const grid = document.createElement('div');
          grid.className = 'opening-grid';
          const fields = [
            ['Offset (m)', 'offset', Number(getOpeningFieldValue(op, preset, 'offset'))],
            ['Width (m)', 'width', Number(getOpeningFieldValue(op, preset, 'width'))],
            ['Height (m)', 'height', Number(getOpeningFieldValue(op, preset, 'height'))]
          ];
          if (safeType === 'window') {
            fields.push([
              'Sill (m)',
              'sill',
              Number(getOpeningFieldValue(op, preset, 'sill') ?? 0.85)
            ]);
          }

          for (const [labelText, key, rawVal] of fields) {
            const label = document.createElement('label');
            label.textContent = labelText;
            const inp = document.createElement('input');
            inp.type = 'number';
            inp.step = '0.05';
            inp.min = '0';
            inp.max = '500';
            inp.value = Number.isFinite(rawVal) ? rawVal.toFixed(2) : '0.50';
            inp.dataset.k = key;
            inp.onchange = () => {
              const fieldKey = inp.dataset.k;
              if (!ALLOWED_OPENING_KEYS.has(fieldKey)) return;
              const num = parseFloat(inp.value);
              if (!Number.isFinite(num)) return;
              this.pushHistory();
              const minVal = fieldKey === 'sill' ? 0 : 0.05;
              setOpeningFieldValue(
                op,
                preset,
                fieldKey,
                Math.max(minVal, Math.min(500, num))
              );
              this.onChange();
            };
            label.appendChild(inp);
            grid.appendChild(label);
          }

          div.append(head, grid);
          list.appendChild(div);
        });
      }
    } else if (fx) {
      const fxNameEl = document.getElementById('sel-fixture-name');
      if (fxNameEl) {
        const unitTag = fx.unitId ? `[${fx.unitId}] ` : '';
        fxNameEl.textContent = `${unitTag}${fx.name || fx.variant || fx.kind || fx.id} (${fx.floor})`;
      }

      const visBtn = document.getElementById('btn-toggle-fixture-visible');
      if (visBtn) {
        const isHidden = Boolean(
          (Array.isArray(fx.hiddenInScenarios) && fx.hiddenInScenarios.includes(preset)) ||
            fx.fixtureOverrides?.[preset]?.hidden
        );
        visBtn.textContent = isHidden ? 'Show in Scenario' : 'Hide in Scenario';
        visBtn.classList.toggle('cyan-active', isHidden);
      }

      const fxMat =
        fx.fixtureOverrides?.[preset]?.mat ??
        fx.materialByPreset?.[preset] ??
        fx.material ??
        fx.mat ??
        '';
      this.fillMaterialSelect('sel-fixture-mat', fxMat);
    }
  }

  slideSelectedWall(delta) {
    const wall = this.getSelectedWall();
    if (!wall) return;
    const len = Math.hypot(wall.x2 - wall.x1, wall.z2 - wall.z1);
    if (len < 0.05) return;

    this.pushHistory();
    const nx = -(wall.z2 - wall.z1) / len;
    const nz = (wall.x2 - wall.x1) / len;
    wall.x1 = clampCoord(wall.x1 + nx * delta);
    wall.x2 = clampCoord(wall.x2 + nx * delta);
    wall.z1 = clampCoord(wall.z1 + nz * delta);
    wall.z2 = clampCoord(wall.z2 + nz * delta);
    this.onChange();
  }

  addOpening(type) {
    const wall = this.getSelectedWall();
    if (!wall) return;

    this.pushHistory();
    const len = Math.hypot(wall.x2 - wall.x1, wall.z2 - wall.z1);
    const width = Math.min(0.9, Math.max(0.45, len * 0.4));
    const preset = this.state.preset || 'current';
    wall.openings = wall.openings || [];
    const newOp = {
      id: `op_${Date.now()}`,
      type,
      offset: Number(Math.max(0.15, (len - width) / 2).toFixed(2)),
      width: Number(width.toFixed(2)),
      sill: type === 'window' ? 0.85 : 0,
      height: type === 'window' ? 1.25 : 2.08,
      style: type === 'door' ? 'flush_white' : 'standard'
    };
    if (preset !== 'current') {
      newOp.presetOnly = preset;
    }
    wall.openings.push(newOp);
    this.onChange();
  }

  bindUI() {
    if (this.btnToggle) this.btnToggle.onclick = () => this.toggleDrawer();
    if (this.btnClose) this.btnClose.onclick = () => this.toggleDrawer(false);
    if (this.btnUndo) this.btnUndo.onclick = () => this.undo();
    if (this.btnRedo) this.btnRedo.onclick = () => this.redo();

    // Keyboard shortcuts for Undo/Redo
    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', e => {
        if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
          if (this.undoStack.length) {
            e.preventDefault();
            this.undo();
          }
        } else if (
          (e.ctrlKey || e.metaKey) &&
          (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))
        ) {
          if (this.redoStack.length) {
            e.preventDefault();
            this.redo();
          }
        }
      });
    }

    // Multi-scenario controls
    const selScenario = document.getElementById('sel-studio-scenario');
    if (selScenario) {
      selScenario.onchange = e => this.switchScenario(e.target.value, { notify: true });
    }

    const btnScenarioNew = document.getElementById('btn-scenario-new');
    if (btnScenarioNew) {
      btnScenarioNew.onclick = () => {
        const presets = ensureRenovationPresets(this.state.house);
        const suggested = `Option ${Object.keys(presets).length}`;
        const name =
          typeof window !== 'undefined' && typeof window.prompt === 'function'
            ? window.prompt('New scenario name:', suggested)
            : suggested;
        if (name === null) return;
        const clean = name.trim() || suggested;
        this.pushHistory();
        const newId = createScenario(this.state.house, clean, 'current');
        if (newId) {
          this.switchScenario(newId, { notify: false });
          this.onToast(`Created scenario "${clean}"`);
        }
      };
    }

    const btnScenarioDup = document.getElementById('btn-scenario-dup');
    if (btnScenarioDup) {
      btnScenarioDup.onclick = () => {
        const presets = ensureRenovationPresets(this.state.house);
        const curLabel = presets[this.state.preset]?.label || this.state.preset;
        const suggested = `${curLabel} Copy`;
        const name =
          typeof window !== 'undefined' && typeof window.prompt === 'function'
            ? window.prompt('Duplicate scenario as:', suggested)
            : suggested;
        if (name === null) return;
        const clean = name.trim() || suggested;
        this.pushHistory();
        const newId = createScenario(this.state.house, clean, this.state.preset);
        if (newId) {
          this.switchScenario(newId, { notify: false });
          this.onToast(`Duplicated scenario "${clean}"`);
        }
      };
    }

    const btnScenarioRename = document.getElementById('btn-scenario-rename');
    if (btnScenarioRename) {
      btnScenarioRename.onclick = () => {
        const presets = ensureRenovationPresets(this.state.house);
        const curLabel = presets[this.state.preset]?.label || this.state.preset;
        const name =
          typeof window !== 'undefined' && typeof window.prompt === 'function'
            ? window.prompt('Rename scenario:', curLabel)
            : curLabel;
        if (name === null || !name.trim()) return;
        this.pushHistory();
        if (renameScenario(this.state.house, this.state.preset, name)) {
          this.switchScenario(this.state.preset, { notify: false });
          this.onToast(`Renamed scenario to "${name.trim()}"`);
        }
      };
    }

    const btnScenarioDel = document.getElementById('btn-scenario-del');
    if (btnScenarioDel) {
      btnScenarioDel.onclick = () => {
        if (this.state.preset === 'current') {
          this.onToast('Cannot delete the baseline Current scenario');
          return;
        }
        this.pushHistory();
        if (deleteScenario(this.state.house, this.state.preset)) {
          this.switchScenario('current', { notify: false });
          this.onToast('Deleted scenario');
        }
      };
    }

    // Dynamic floor ceiling heights & initial scenario UI
    this.syncScenarioControls();
    this.renderTakeoffSummary();
    this.renderFloorCeilings();

    // Wall actions
    const btnToggleRemoved = document.getElementById('btn-toggle-wall-removed');
    if (btnToggleRemoved) {
      btnToggleRemoved.onclick = () => {
        const wall = this.getSelectedWall();
        if (!wall) return;
        this.pushHistory();
        const preset = this.state.preset || 'current';
        if (preset === 'current') {
          wall.removed = !wall.removed;
        } else {
          const isCurrentlyRemoved = isWallRemovedInPreset(wall, preset);
          const nextRemoved = !isCurrentlyRemoved;
          const remList = Array.isArray(wall.removedInScenarios) ? wall.removedInScenarios : [];
          if (nextRemoved) {
            if (!remList.includes(preset)) {
              wall.removedInScenarios = [...remList, preset];
            }
          } else if (Array.isArray(wall.removedInScenarios)) {
            wall.removedInScenarios = remList.filter(id => id !== preset);
          }
          wall.presetOverrides = wall.presetOverrides || {};
          wall.presetOverrides[preset] = wall.presetOverrides[preset] || {};
          wall.presetOverrides[preset].removed = nextRemoved;
        }
        this.onChange();
      };
    }

    const btnSlideNeg = document.getElementById('btn-slide-neg');
    if (btnSlideNeg) btnSlideNeg.onclick = () => this.slideSelectedWall(-0.1);
    const btnSlidePos = document.getElementById('btn-slide-pos');
    if (btnSlidePos) btnSlidePos.onclick = () => this.slideSelectedWall(0.1);

    ['x1', 'z1', 'x2', 'z2'].forEach(coord => {
      const inp = document.getElementById(`inp-wall-${coord}`);
      if (!inp) return;
      inp.onchange = e => {
        const wall = this.getSelectedWall();
        const val = parseFloat(e.target.value);
        if (!wall || !Number.isFinite(val)) return;
        this.pushHistory();
        wall[coord] = clampCoord(val);
        this.onChange();
      };
    });

    const inpThick = document.getElementById('inp-wall-thick');
    if (inpThick) {
      inpThick.onchange = e => {
        const wall = this.getSelectedWall();
        if (!wall) return;
        this.pushHistory();
        wall.thickness = Math.max(0.06, Math.min(0.45, parseFloat(e.target.value) || 0.14));
        this.onChange();
      };
    }

    const selMatA = document.getElementById('sel-wall-matA');
    if (selMatA) {
      selMatA.onchange = e => {
        const wall = this.getSelectedWall();
        if (!wall) return;
        this.pushHistory();
        const preset = this.state.preset || 'current';
        if (preset !== 'current') {
          wall.presetOverrides = wall.presetOverrides || {};
          wall.presetOverrides[preset] = wall.presetOverrides[preset] || {};
          wall.presetOverrides[preset].manualMatA = e.target.value;
        } else {
          wall.sideA = e.target.value;
          wall.manualMatA = e.target.value;
        }
        this.onChange();
      };
    }

    const selMatB = document.getElementById('sel-wall-matB');
    if (selMatB) {
      selMatB.onchange = e => {
        const wall = this.getSelectedWall();
        if (!wall) return;
        this.pushHistory();
        const preset = this.state.preset || 'current';
        if (preset !== 'current') {
          wall.presetOverrides = wall.presetOverrides || {};
          wall.presetOverrides[preset] = wall.presetOverrides[preset] || {};
          wall.presetOverrides[preset].manualMatB = e.target.value;
        } else {
          wall.sideB = e.target.value;
          wall.manualMatB = e.target.value;
        }
        this.onChange();
      };
    }

    const btnAddDoor = document.getElementById('btn-add-door');
    if (btnAddDoor) btnAddDoor.onclick = () => this.addOpening('door');
    const btnAddWin = document.getElementById('btn-add-win');
    if (btnAddWin) btnAddWin.onclick = () => this.addOpening('window');
    const btnAddPass = document.getElementById('btn-add-pass');
    if (btnAddPass) btnAddPass.onclick = () => this.addOpening('passage');

    // Fixture / Furniture actions
    const fxControls = document.getElementById('fixture-controls');
    if (fxControls) {
      fxControls.querySelectorAll('[data-nudge-dx]').forEach(btn => {
        btn.onclick = () => {
          const fx = this.getSelectedFixture();
          if (!fx) return;
          this.pushHistory();
          nudgeFixture(
            fx,
            parseFloat(btn.dataset.nudgeDx),
            parseFloat(btn.dataset.nudgeDz),
            this.state.preset
          );
          this.onChange();
        };
      });

      fxControls.querySelectorAll('[data-rot-deg]').forEach(btn => {
        btn.onclick = () => {
          const fx = this.getSelectedFixture();
          if (!fx) return;
          this.pushHistory();
          rotateFixture(fx, parseFloat(btn.dataset.rotDeg), this.state.preset);
          this.onChange();
        };
      });
    }

    const btnToggleFxVis = document.getElementById('btn-toggle-fixture-visible');
    if (btnToggleFxVis) {
      btnToggleFxVis.onclick = () => {
        const fx = this.getSelectedFixture();
        if (!fx) return;
        this.pushHistory();
        const visible = toggleFixtureScenarioVisibility(fx, this.state.preset);
        this.onChange();
        this.onToast(visible ? 'Shown in active scenario' : 'Hidden in active scenario');
      };
    }

    const selFxMat = document.getElementById('sel-fixture-mat');
    if (selFxMat) {
      selFxMat.onchange = e => {
        const fx = this.getSelectedFixture();
        if (!fx) return;
        this.pushHistory();
        const preset = this.state.preset || 'current';
        if (preset !== 'current') {
          fx.materialByPreset = fx.materialByPreset || {};
          fx.materialByPreset[preset] = e.target.value;
          fx.fixtureOverrides = fx.fixtureOverrides || {};
          fx.fixtureOverrides[preset] = fx.fixtureOverrides[preset] || {};
          fx.fixtureOverrides[preset].mat = e.target.value;
          if (fx.presetOnly === preset) {
            fx.material = e.target.value;
          }
        } else {
          fx.material = e.target.value;
        }
        this.onChange();
      };
    }

    const btnDelFx = document.getElementById('btn-delete-fixture');
    if (btnDelFx) {
      btnDelFx.onclick = () => {
        const fx = this.getSelectedFixture();
        if (!fx) return;
        this.pushHistory();
        const preset = this.state.preset || 'current';
        if (preset !== 'current' && fx.presetOnly !== preset) {
          const hidden = Array.isArray(fx.hiddenInScenarios) ? fx.hiddenInScenarios : [];
          if (!hidden.includes(preset)) {
            fx.hiddenInScenarios = [...hidden, preset];
          }
          this.state.selectedFixtureId = null;
          this.onChange();
          this.onToast('Hidden item in active scenario');
        } else {
          this.state.house.fixtures = (this.state.house.fixtures || []).filter(f => f.id !== fx.id);
          this.state.selectedFixtureId = null;
          this.onChange();
          this.onToast('Deleted item');
        }
      };
    }

    // Add catalog furniture / fixture
    const btnAddFx = document.getElementById('btn-add-fixture');
    const selAddFxKind = document.getElementById('sel-add-fixture-kind');
    if (btnAddFx && selAddFxKind) {
      btnAddFx.onclick = () => {
        const kind = selAddFxKind.value || 'sofa';
        const floorId = this.state.floor || '1F';
        const unitId =
          this.state.activeUnit && this.state.activeUnit !== 'all'
            ? this.state.activeUnit
            : '1b';
        const preset = this.state.preset || 'current';
        const { roomId, pos } = resolveRoomPlacement(this.state.house, floorId, unitId);
        const newFx = createCatalogFixture(kind, floorId, unitId, pos, roomId);
        if (preset !== 'current') {
          newFx.presetOnly = preset;
        }
        this.pushHistory();
        this.state.house.fixtures = this.state.house.fixtures || [];
        this.state.house.fixtures.push(newFx);
        this.state.selectedWallId = null;
        this.state.selectedFixtureId = newFx.id;
        this.onChange();
        this.onToast(`Added ${newFx.name} on ${floorId}`);
      };
    }

    // Dual Export: Snapshot JSON & Copy Changes for Gemini
    const btnExportJson = document.getElementById('btn-export-json');
    if (btnExportJson) {
      btnExportJson.onclick = () => {
        const payload = { ...this.state.house, activePreset: this.state.preset };
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'dutch-bovenwoning-design.json';
        a.rel = 'noopener';
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        this.onToast('Exported houseData JSON');
      };
    }

    const btnCopyGeminiDiff = document.getElementById('btn-copy-gemini-diff');
    if (btnCopyGeminiDiff) {
      btnCopyGeminiDiff.onclick = async () => {
        const md = generateGeminiDiff({
          house: this.state.house,
          baselineHouse: this.baselineHouse,
          activeUnit: this.state.activeUnit || 'all',
          activeScenario: this.state.preset || 'current',
          estate: this.estate
        });
        if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
          try {
            await navigator.clipboard.writeText(md);
            this.onToast('Copied Gemini diff patch to clipboard');
            return;
          } catch {
            // Fall through to toast fallback
          }
        }
        this.onToast('Generated Gemini diff patch');
      };
    }

    const fileInp = document.getElementById('file-import-json');
    const btnImportJson = document.getElementById('btn-import-json');
    if (btnImportJson && fileInp) {
      btnImportJson.onclick = () => fileInp.click();
      fileInp.onchange = e => {
        const file = e.target.files?.[0];
        if (!file) return;
        if (file.size > MAX_IMPORT_BYTES) {
          this.onToast('JSON file exceeds 5 MB limit');
          fileInp.value = '';
          return;
        }
        const reader = new FileReader();
        reader.onerror = () => {
          this.onToast('Failed to read JSON file');
          fileInp.value = '';
        };
        reader.onload = () => {
          try {
            const parsed = parseSafeJson(reader.result);
            const check = validateHouseSnapshot(parsed);
            if (!check.ok) {
              this.onToast(`Invalid JSON: ${check.error}`);
              return;
            }
            const validated = check.data;
            this.pushHistory();
            if (!Array.isArray(validated.stairs) || validated.stairs.some(s => !s?.kind)) {
              validated.stairs = deepClone(this.baselineHouse.stairs || []);
            }
            if (!Array.isArray(validated.fixtures)) {
              validated.fixtures = deepClone(this.baselineHouse.fixtures || []);
            }
            if (!validated.planOverlays) {
              validated.planOverlays = deepClone(this.baselineHouse.planOverlays || {});
            }
            if (!validated.exterior) {
              validated.exterior = deepClone(this.baselineHouse.exterior || {});
            }
            if (
              !Array.isArray(validated.exteriorPresets) ||
              validated.exteriorPresets.length === 0
            ) {
              validated.exteriorPresets = deepClone(this.baselineHouse.exteriorPresets || []);
            }
            if (!Array.isArray(validated.cameraPresets) || validated.cameraPresets.length === 0) {
              validated.cameraPresets = deepClone(this.baselineHouse.cameraPresets || []);
            }
            if (!validated.renovationPresets) {
              validated.renovationPresets = deepClone(this.baselineHouse.renovationPresets || {});
            }
            // Backfill v1.2 per-room metadata when importing legacy v1.1.0 snapshots
            const baseRooms = new Map();
            for (const bf of this.baselineHouse.floors || []) {
              for (const br of bf.rooms || []) baseRooms.set(br.id, br);
            }
            for (const f of validated.floors) {
              for (const r of f.rooms || []) {
                const br = baseRooms.get(r.id);
                if (!br) continue;
                if (r.planFill === undefined && br.planFill !== undefined) {
                  r.planFill = deepClone(br.planFill);
                }
                if (r.hasCeilingSlab === undefined && br.hasCeilingSlab !== undefined) {
                  r.hasCeilingSlab = br.hasCeilingSlab;
                }
                if (r.ceilingLight === undefined && br.ceilingLight !== undefined) {
                  r.ceilingLight = deepClone(br.ceilingLight);
                }
              }
            }
            const rawUnitIds = Array.isArray(validated.unitsMeta)
              ? validated.unitsMeta
                  .map(u => (typeof u === 'string' ? u : u?.id))
                  .filter(Boolean)
              : validated.unitsMeta && typeof validated.unitsMeta === 'object'
                ? Object.keys(validated.unitsMeta)
                : [];
            Object.defineProperty(validated, 'loadedUnits', {
              value: new Set(rawUnitIds.length > 0 ? rawUnitIds : ['1b']),
              writable: true,
              enumerable: false,
              configurable: true
            });
            this.state.house = validated;
            const presets = ensureRenovationPresets(this.state.house);
            if (validated.activePreset && Object.hasOwn(presets, validated.activePreset)) {
              this.state.preset = validated.activePreset;
            }
            this.state.selectedWallId = null;
            this.state.selectedFixtureId = null;
            this.onChange();
            this.onToast('Imported houseData JSON');
          } catch (err) {
            this.onToast(
              err instanceof Error && err.message === 'Forbidden property in JSON file'
                ? 'Rejected JSON containing forbidden properties'
                : 'Invalid JSON file'
            );
          }
        };
        reader.readAsText(file);
        fileInp.value = '';
      };
    }

    const btnResetHouse = document.getElementById('btn-reset-house');
    if (btnResetHouse) {
      btnResetHouse.onclick = () => {
        this.pushHistory();
        this.state.house = cloneHouseWithLoadedUnits(this.baselineHouse);
        this.state.selectedWallId = null;
        this.state.selectedFixtureId = null;
        this.ensureValidSelections();
        this.onChange();
        this.onToast('Reset to baseline houseData.json');
      };
    }
  }
}
