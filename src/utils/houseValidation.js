import { isPrimitiveKind, validatePrimitiveFixture } from '../scene/primitives/index.js';

/**
 * Validation and output-encoding helpers for untrusted imported JSON snapshots
 * and HTML/SVG sinks.
 */

export const MAX_IMPORT_BYTES = 5 * 1024 * 1024; // 5 MB

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const ALLOWED_OPENING_TYPES = new Set(['door', 'window', 'passage']);
const ALLOWED_NICHE_SIDES = new Set(['A', 'B']);
const SCENARIO_KEY_RE = /^[A-Za-z0-9_-]{1,40}$/;
const SAFE_MAT_KEY_RE = /^[A-Za-z0-9_-]{1,80}$/;
const ALLOWED_STAIR_KINDS = new Set(['straight', 'quarter_turn_winder', 'threshold_steps']);
const ALLOWED_HANDLE_SIDES = new Set(['left', 'right']);
const ALLOWED_GLAZING_TYPES = new Set([
  'clear',
  'frosted',
  'frosted_lower',
  'stained_top',
  'stained_kitchen',
  'stained_bright',
  'dark_store',
  'none'
]);
const ALLOWED_BLIND_TYPES = new Set(['black_venetian', 'cream_roller', 'anthracite_screen', 'none']);
const ALLOWED_CURTAIN_TYPES = new Set(['black_string', 'pvc_strip', 'none']);
const LEGACY_FIXTURE_KINDS = new Set([
  'box',
  'rounded_box',
  'cylinder',
  'wall_disc',
  'floor_bridge',
  'passage_header',
  'pipe_group',
  'closet_alcove',
  'cubby_with_mirror',
  'ceiling_fan',
  'potted_plant',
  'framed_art',
  'toilet_wc',
  'cv_boiler',
  'built_in_tub',
  'beech_vanity_canopy',
  'quarter_round_shower',
  'rain_shower_drain',
  'floating_vanity',
  'led_mirror',
  'stacked_washer_dryer',
  'wall_base_and_upper_cabinet',
  'base_and_upper_cabinet',
  'bar_roof',
  'oil_drum_table',
  'bar_stool',
  'mini_fridge_stand',
  'sideboard_tv_bottles',
  'bottle_shelf',
  'dartboard',
  'kitchen_peninsula',
  'kitchen_south_run',
  'kitchen_tall_wall',
  'hallway_cupboard',
  'upright_fridge',
  'sunroom_frame',
  'sunroom_pergola_roof',
  'wicker_sofa',
  'accent_armchair',
  'lay_z_spa',
  'beam_array',
  'beam_grid',
  'modern_bed',
  'table_with_legs',
  'desk_lamp',
  'desk_triple_monitor',
  'sectional_sofa',
  'swivel_armchair',
  'glass_coffee_table',
  'arched_floor_lamp',
  'tv_glass_stand',
  'fireplace_mantel',
  'dining_table_set',
  'wine_rack_grid',
  'american_fridge',
  'kitchen_east_run',
  'kitchen_west_galley',
  'ceiling_fandelier',
  'linear_pendant',
  'wall_clock',
  'hallway_1a_stairs_up',
  'hallway_1a_stairwell_down',
  'hallway_1a_north_storage',
  'hallway_1a_wall_shelves',
  'cordless_vacuum_dock',
  'tech_room_storage',
  'hallway_1a_ceiling',
  'kitchen_1c_east_run',
  'shower_1c_enclosure',
  'cv_1c_boiler',
  'wall_ac_unit',
  'stair_1c_trim',
  'stair_1c_balustrade_2f',
  'terrace_dormer_roof',
  'terrace_green_awning',
  'terrace_dining_set',
  'terrace_olive_tree',
  'terrace_trellis_wall',
  'terrace_fence_details',
  'verk_302_details',
  'verk_301_stairwell',
  'living_1c_wall_details',
  'living_1c_ceiling_details',
  'loft_1c_306_architecture',
  'loft_1c_306_ceiling_details',
  'loft_1c_307_details',
  'terrace_bar_exterior',
  'roof_rafter'
]);

const LIMITS = {
  floors: 20,
  roomsPerFloor: 100,
  walls: 1000,
  openingsPerWall: 50,
  nichesPerWall: 50,
  stairs: 100,
  stairSteps: 100,
  stairWinders: 50,
  stairBalustradeSpan: 50,
  fixtures: 1500,
  fixturePositions: 100,
  presets: 20,
  cameraPresets: 200,
  polygonPoints: 100,
  overlayItems: 200,
  exteriorItems: 200,
  steppingStones: 200,
  corniceBrackets: 100
};

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isPlainObject(val) {
  return val !== null && typeof val === 'object' && !Array.isArray(val);
}

function hasFiniteRange(v, min, max) {
  return typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
}

function hasIntRange(v, min, max) {
  return Number.isInteger(v) && v >= min && v <= max;
}

function isFiniteVec2(v, min = -500, max = 500) {
  return Array.isArray(v) && v.length === 2 && v.every(n => hasFiniteRange(n, min, max));
}

function isFiniteVec3(v, min = -500, max = 500) {
  return Array.isArray(v) && v.length === 3 && v.every(n => hasFiniteRange(n, min, max));
}

function isValidScenarioKey(key) {
  return typeof key === 'string' && SCENARIO_KEY_RE.test(key);
}

function isSafeMaterialKey(val) {
  return typeof val === 'string' && SAFE_MAT_KEY_RE.test(val);
}

/**
 * Parse JSON text while rejecting prototype-pollution keys (__proto__, constructor, prototype).
 * Throws an Error with a user-safe message on malformed JSON or forbidden keys.
 */
export function parseSafeJson(text) {
  if (typeof text !== 'string') {
    throw new Error('Invalid JSON input');
  }
  let forbiddenKey = null;
  const parsed = JSON.parse(text, (key, value) => {
    if (DANGEROUS_KEYS.has(key)) {
      forbiddenKey = key;
      return undefined;
    }
    return value;
  });
  if (forbiddenKey) {
    throw new Error('Forbidden property in JSON file');
  }
  return parsed;
}

/**
 * Check recursively for prototype-pollution keys in an already-parsed object.
 */
function assertNoDangerousKeys(node, depth = 0) {
  if (depth > 25) {
    throw new Error('JSON nesting depth limit exceeded');
  }
  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i++) {
      assertNoDangerousKeys(node[i], depth + 1);
    }
    return;
  }
  if (isPlainObject(node)) {
    for (const key of Object.keys(node)) {
      if (DANGEROUS_KEYS.has(key)) {
        throw new Error('Forbidden property in JSON file');
      }
      assertNoDangerousKeys(node[key], depth + 1);
    }
  }
}

function validateStair(s, floorIds) {
  if (!isPlainObject(s)) return 'Invalid stair entry';
  if (s.kind !== undefined && !ALLOWED_STAIR_KINDS.has(s.kind)) {
    return 'Invalid stair kind';
  }
  if (s.fromFloor !== undefined && (typeof s.fromFloor !== 'string' || !floorIds.has(s.fromFloor))) {
    return 'Stair references unknown fromFloor';
  }
  if (s.toFloor !== undefined && (typeof s.toFloor !== 'string' || !floorIds.has(s.toFloor))) {
    return 'Stair references unknown toFloor';
  }
  if (s.steps !== undefined && !hasIntRange(s.steps, 1, LIMITS.stairSteps)) {
    return 'Invalid stair step count';
  }
  if (s.upperPreview !== undefined) {
    if (!isPlainObject(s.upperPreview)) return 'Invalid stair upperPreview';
    if (s.upperPreview.count !== undefined && !hasIntRange(s.upperPreview.count, 0, LIMITS.stairSteps)) {
      return 'Invalid stair upperPreview count';
    }
  }
  if (s.runs !== undefined) {
    if (!isPlainObject(s.runs)) return 'Invalid stair runs';
    if (s.runs.lowerStraight !== undefined) {
      if (!isPlainObject(s.runs.lowerStraight)) return 'Invalid stair lowerStraight';
      if (s.runs.lowerStraight.count !== undefined && !hasIntRange(s.runs.lowerStraight.count, 0, LIMITS.stairSteps)) {
        return 'Invalid stair lowerStraight count';
      }
    }
    if (s.runs.upperStraight !== undefined) {
      if (!isPlainObject(s.runs.upperStraight)) return 'Invalid stair upperStraight';
      if (s.runs.upperStraight.count !== undefined && !hasIntRange(s.runs.upperStraight.count, 0, LIMITS.stairSteps)) {
        return 'Invalid stair upperStraight count';
      }
    }
    if (s.runs.winders !== undefined) {
      if (!Array.isArray(s.runs.winders) || s.runs.winders.length > LIMITS.stairWinders) {
        return 'Invalid stair winders';
      }
      for (const poly of s.runs.winders) {
        if (!Array.isArray(poly) || poly.length < 3 || poly.length > LIMITS.polygonPoints) {
          return 'Invalid stair winder polygon';
        }
        for (const pt of poly) {
          if (!isFiniteVec2(pt)) return 'Invalid stair winder coordinate';
        }
      }
    }
  }
  if (s.upperWell !== undefined) {
    if (!isPlainObject(s.upperWell)) return 'Invalid stair upperWell';
    if (s.upperWell.previewSteps !== undefined) {
      if (!isPlainObject(s.upperWell.previewSteps)) return 'Invalid stair previewSteps';
      if (
        s.upperWell.previewSteps.count !== undefined &&
        !hasIntRange(s.upperWell.previewSteps.count, 0, LIMITS.stairSteps)
      ) {
        return 'Invalid stair previewSteps count';
      }
    }
    if (s.upperWell.balustrade !== undefined) {
      const bal = s.upperWell.balustrade;
      if (!isPlainObject(bal)) return 'Invalid stair balustrade';
      if (!hasFiniteRange(bal.spindleStep, 0.02, 5.0)) {
        return 'Invalid balustrade spindleStep';
      }
      if (
        !hasFiniteRange(bal.spindleStartX, -500, 500) ||
        !hasFiniteRange(bal.spindleEndX, -500, 500) ||
        Math.abs(bal.spindleEndX - bal.spindleStartX) > LIMITS.stairBalustradeSpan
      ) {
        return 'Invalid balustrade spindle range';
      }
    }
  }
  if (s.stepsList !== undefined) {
    if (!Array.isArray(s.stepsList) || s.stepsList.length > LIMITS.stairSteps) {
      return 'Invalid stair stepsList';
    }
    for (const st of s.stepsList) {
      if (!isPlainObject(st) || !isFiniteVec2(st.pos) || !isFiniteVec3(st.size, 0.01, 50)) {
        return 'Invalid threshold step entry';
      }
    }
  }
  return null;
}

function validateBovenkastSpec(bk) {
  if (typeof bk === 'boolean') return null;
  if (!isPlainObject(bk)) return 'Invalid opening descriptor bovenkast';
  if (bk.height !== undefined && !hasFiniteRange(bk.height, 0.05, 3.0)) {
    return 'Invalid opening descriptor bovenkast height';
  }
  if (bk.depth !== undefined && !hasFiniteRange(bk.depth, 0.05, 2.0)) {
    return 'Invalid opening descriptor bovenkast depth';
  }
  if (bk.doors !== undefined && !hasIntRange(bk.doors, 1, 10)) {
    return 'Invalid opening descriptor bovenkast doors';
  }
  if (bk.material !== undefined && (typeof bk.material !== 'string' || !bk.material.trim())) {
    return 'Invalid opening descriptor bovenkast material';
  }
  return null;
}

function validateOpeningLeaf(leaf, label) {
  if (!isPlainObject(leaf)) return `Invalid opening descriptor ${label}`;
  if (leaf.material !== undefined && (typeof leaf.material !== 'string' || !leaf.material.trim())) {
    return `Invalid opening descriptor ${label}.material`;
  }
  if (leaf.lowerMat !== undefined && (typeof leaf.lowerMat !== 'string' || !leaf.lowerMat.trim())) {
    return `Invalid opening descriptor ${label}.lowerMat`;
  }
  if (leaf.lowerRatio !== undefined && !hasFiniteRange(leaf.lowerRatio, 0, 1)) {
    return `Invalid opening descriptor ${label}.lowerRatio`;
  }
  if (leaf.archRise !== undefined && !hasFiniteRange(leaf.archRise, 0, 5)) {
    return `Invalid opening descriptor ${label}.archRise`;
  }
  if (leaf.openAngle !== undefined && !hasFiniteRange(leaf.openAngle, -Math.PI * 2, Math.PI * 2)) {
    return `Invalid opening descriptor ${label}.openAngle`;
  }
  if (leaf.catFlap !== undefined && typeof leaf.catFlap !== 'boolean') {
    return `Invalid opening descriptor ${label}.catFlap`;
  }
  if (leaf.handleSide !== undefined && !ALLOWED_HANDLE_SIDES.has(leaf.handleSide)) {
    return `Invalid opening descriptor ${label}.handleSide`;
  }
  if (leaf.louvers !== undefined && !hasIntRange(leaf.louvers, 0, 20)) {
    return `Invalid opening descriptor ${label}.louvers`;
  }
  if (
    leaf.panelMoldings !== undefined &&
    typeof leaf.panelMoldings !== 'boolean' &&
    typeof leaf.panelMoldings !== 'string'
  ) {
    return `Invalid opening descriptor ${label}.panelMoldings`;
  }
  return null;
}

function validateOpeningDescriptor(desc) {
  if (!isPlainObject(desc)) return 'Invalid opening descriptor';
  if (desc.archRise !== undefined && !hasFiniteRange(desc.archRise, 0, 5)) {
    return 'Invalid opening descriptor archRise';
  }
  if (desc.openAngle !== undefined && !hasFiniteRange(desc.openAngle, -Math.PI * 2, Math.PI * 2)) {
    return 'Invalid opening descriptor openAngle';
  }
  if (desc.handleSide !== undefined && !ALLOWED_HANDLE_SIDES.has(desc.handleSide)) {
    return 'Invalid opening descriptor handleSide';
  }
  if (desc.catFlap !== undefined && typeof desc.catFlap !== 'boolean') {
    return 'Invalid opening descriptor catFlap';
  }
  if (desc.bovenkast !== undefined) {
    const err = validateBovenkastSpec(desc.bovenkast);
    if (err) return err;
  }
  if (desc.frame !== undefined) {
    const fr = desc.frame;
    if (!isPlainObject(fr)) return 'Invalid opening descriptor frame';
    if (fr.material !== undefined && (typeof fr.material !== 'string' || !fr.material.trim())) {
      return 'Invalid opening descriptor frame.material';
    }
    if (fr.thickness !== undefined && !hasFiniteRange(fr.thickness, 0.01, 2.0)) {
      return 'Invalid opening descriptor frame.thickness';
    }
    if (fr.lintelBrick !== undefined && typeof fr.lintelBrick !== 'boolean') {
      return 'Invalid opening descriptor frame.lintelBrick';
    }
    if (fr.stoneSill !== undefined && typeof fr.stoneSill !== 'boolean') {
      return 'Invalid opening descriptor frame.stoneSill';
    }
    if (fr.bovenkast !== undefined) {
      const err = validateBovenkastSpec(fr.bovenkast);
      if (err) return err;
    }
  }
  if (desc.leafA !== undefined) {
    const err = validateOpeningLeaf(desc.leafA, 'leafA');
    if (err) return err;
  }
  if (desc.leafB !== undefined) {
    const err = validateOpeningLeaf(desc.leafB, 'leafB');
    if (err) return err;
  }
  if (desc.glazing !== undefined) {
    const gl = desc.glazing;
    if (gl === null || gl === false) {
      // explicit clear/disable shortcut
    } else if (typeof gl === 'string') {
      if (!ALLOWED_GLAZING_TYPES.has(gl)) {
        return 'Invalid opening descriptor glazing.type';
      }
    } else if (isPlainObject(gl)) {
      if (gl.type !== undefined && !ALLOWED_GLAZING_TYPES.has(gl.type)) {
        return 'Invalid opening descriptor glazing.type';
      }
      if (gl.splitRatio !== undefined && !hasFiniteRange(gl.splitRatio, 0, 1)) {
        return 'Invalid opening descriptor glazing.splitRatio';
      }
    } else {
      return 'Invalid opening descriptor glazing';
    }
  }
  if (desc.muntins !== undefined) {
    const mn = desc.muntins;
    if (mn === null || mn === false) {
      // explicit disable shortcut
    } else if (isPlainObject(mn)) {
      if (mn.cols !== undefined && !hasIntRange(mn.cols, 0, 20)) {
        return 'Invalid opening descriptor muntins.cols';
      }
      if (mn.rows !== undefined && !hasIntRange(mn.rows, 0, 20)) {
        return 'Invalid opening descriptor muntins.rows';
      }
      if (mn.material !== undefined && (typeof mn.material !== 'string' || !mn.material.trim())) {
        return 'Invalid opening descriptor muntins.material';
      }
    } else {
      return 'Invalid opening descriptor muntins';
    }
  }
  if (desc.blinds !== undefined) {
    const bl = desc.blinds;
    if (bl === null || bl === false) {
      // explicit disable shortcut
    } else if (typeof bl === 'string') {
      if (!ALLOWED_BLIND_TYPES.has(bl)) {
        return 'Invalid opening descriptor blinds.type';
      }
    } else if (isPlainObject(bl)) {
      if (bl.type !== undefined && !ALLOWED_BLIND_TYPES.has(bl.type)) {
        return 'Invalid opening descriptor blinds.type';
      }
    } else {
      return 'Invalid opening descriptor blinds';
    }
  }
  if (desc.curtain !== undefined) {
    const ct = desc.curtain;
    if (ct === null || ct === false) {
      // explicit disable shortcut
    } else if (typeof ct === 'string') {
      if (!ALLOWED_CURTAIN_TYPES.has(ct)) {
        return 'Invalid opening descriptor curtain.type';
      }
    } else if (isPlainObject(ct)) {
      if (ct.type !== undefined && !ALLOWED_CURTAIN_TYPES.has(ct.type)) {
        return 'Invalid opening descriptor curtain.type';
      }
    } else {
      return 'Invalid opening descriptor curtain';
    }
  }
  return null;
}

function validateWallPresetOverrides(presetOverrides) {
  if (!isPlainObject(presetOverrides)) {
    return 'Invalid wall presetOverrides';
  }
  const entries = Object.entries(presetOverrides);
  if (entries.length > LIMITS.presets) {
    return 'Oversized wall presetOverrides';
  }
  for (const [scenarioKey, ov] of entries) {
    if (!isValidScenarioKey(scenarioKey) || !isPlainObject(ov)) {
      return 'Invalid wall presetOverride entry';
    }
    for (const matField of ['matA', 'matB', 'manualMatA', 'manualMatB', 'sideA', 'sideB']) {
      if (ov[matField] !== undefined && !isSafeMaterialKey(ov[matField])) {
        return `Invalid wall presetOverride ${matField}`;
      }
    }
    if (ov.removed !== undefined && typeof ov.removed !== 'boolean') {
      return 'Invalid wall presetOverride removed';
    }
    if (ov.height !== undefined && !hasFiniteRange(ov.height, 0.1, 15.0)) {
      return 'Invalid wall presetOverride height';
    }
  }
  return null;
}

function validateOpeningPresetOverrides(presetOverrides) {
  if (!isPlainObject(presetOverrides)) {
    return 'Invalid opening presetOverrides';
  }
  const entries = Object.entries(presetOverrides);
  if (entries.length > LIMITS.presets) {
    return 'Oversized opening presetOverrides';
  }
  for (const [scenarioKey, ov] of entries) {
    if (!isValidScenarioKey(scenarioKey) || !isPlainObject(ov)) {
      return 'Invalid opening presetOverride entry';
    }
    if (ov.offset !== undefined && !hasFiniteRange(ov.offset, 0, 500)) {
      return 'Invalid opening presetOverride offset';
    }
    if (ov.width !== undefined && !hasFiniteRange(ov.width, 0.05, 50)) {
      return 'Invalid opening presetOverride width';
    }
    if (ov.height !== undefined && !hasFiniteRange(ov.height, 0.05, 15)) {
      return 'Invalid opening presetOverride height';
    }
    if (ov.sill !== undefined && !hasFiniteRange(ov.sill, 0, 10)) {
      return 'Invalid opening presetOverride sill';
    }
    if (ov.type !== undefined && !ALLOWED_OPENING_TYPES.has(ov.type)) {
      return 'Invalid opening presetOverride type';
    }
    if (ov.style !== undefined && !isSafeMaterialKey(ov.style)) {
      return 'Invalid opening presetOverride style';
    }
    if (ov.removed !== undefined && typeof ov.removed !== 'boolean') {
      return 'Invalid opening presetOverride removed';
    }
    if (ov.descriptor !== undefined) {
      const descErr = validateOpeningDescriptor(ov.descriptor);
      if (descErr) return descErr;
    }
  }
  return null;
}

function validateFixture(fx) {
  if (!isPlainObject(fx)) return 'Invalid fixture entry';
  if (fx.kind !== undefined) {
    if (typeof fx.kind !== 'string' || !fx.kind.trim() || fx.kind.length > 64) {
      return 'Invalid fixture kind';
    }
    if (isPrimitiveKind(fx.kind)) {
      const res = validatePrimitiveFixture(fx);
      if (!res.valid) {
        return res.errors[0] || 'Invalid primitive fixture';
      }
    } else if (!LEGACY_FIXTURE_KINDS.has(fx.kind)) {
      return `Invalid fixture kind: ${fx.kind}`;
    }
  }
  if (fx.pos !== undefined && !isFiniteVec2(fx.pos)) return 'Invalid fixture position';
  if (fx.size !== undefined && !isFiniteVec3(fx.size, 0.001, 200)) return 'Invalid fixture size';
  if (fx.rotY !== undefined && !hasFiniteRange(fx.rotY, -100, 100)) return 'Invalid fixture rotY';
  if (fx.yOffset !== undefined && !hasFiniteRange(fx.yOffset, -50, 50)) return 'Invalid fixture yOffset';
  if (fx.presetOnly !== undefined && !isValidScenarioKey(fx.presetOnly)) {
    return 'Invalid fixture presetOnly';
  }
  if (fx.hiddenInScenarios !== undefined) {
    if (
      !Array.isArray(fx.hiddenInScenarios) ||
      fx.hiddenInScenarios.length > LIMITS.presets ||
      !fx.hiddenInScenarios.every(isValidScenarioKey)
    ) {
      return 'Invalid fixture hiddenInScenarios';
    }
  }
  if (fx.fixtureOverrides !== undefined) {
    if (!isPlainObject(fx.fixtureOverrides)) {
      return 'Invalid fixture fixtureOverrides';
    }
    const entries = Object.entries(fx.fixtureOverrides);
    if (entries.length > LIMITS.presets) {
      return 'Oversized fixture fixtureOverrides';
    }
    for (const [scenarioKey, ov] of entries) {
      if (!isValidScenarioKey(scenarioKey) || !isPlainObject(ov)) {
        return 'Invalid fixture override entry';
      }
      if (ov.pos !== undefined && !isFiniteVec2(ov.pos)) {
        return 'Invalid fixture override pos';
      }
      if (ov.rotY !== undefined && !hasFiniteRange(ov.rotY, -100, 100)) {
        return 'Invalid fixture override rotY';
      }
      if (ov.yOffset !== undefined && !hasFiniteRange(ov.yOffset, -50, 50)) {
        return 'Invalid fixture override yOffset';
      }
      if (ov.mat !== undefined && !isSafeMaterialKey(ov.mat)) {
        return 'Invalid fixture override mat';
      }
      if (ov.hidden !== undefined && typeof ov.hidden !== 'boolean') {
        return 'Invalid fixture override hidden';
      }
    }
  }
  if (fx.params !== undefined) {
    if (!isPlainObject(fx.params)) return 'Invalid fixture params';
    if (fx.params.positionsZ !== undefined) {
      if (
        !Array.isArray(fx.params.positionsZ) ||
        fx.params.positionsZ.length > LIMITS.fixturePositions ||
        !fx.params.positionsZ.every(n => hasFiniteRange(n, -500, 500))
      ) {
        return 'Invalid fixture positionsZ';
      }
    }
  }
  return null;
}

function validateExterior(ext) {
  if (!isPlainObject(ext)) return 'Invalid exterior object';
  if (ext.planters !== undefined) {
    if (!Array.isArray(ext.planters) || ext.planters.length > LIMITS.exteriorItems) {
      return 'Invalid exterior planters';
    }
    for (const p of ext.planters) {
      if (!isPlainObject(p) || !isFiniteVec2(p.pos) || !isFiniteVec2(p.size, 0.05, 50)) {
        return 'Invalid exterior planter entry';
      }
    }
  }
  if (ext.courtyard !== undefined) {
    if (!isPlainObject(ext.courtyard)) return 'Invalid exterior courtyard';
    const ss = ext.courtyard.steppingStones;
    if (ss !== undefined) {
      if (!isPlainObject(ss) || !hasIntRange(ss.count, 0, LIMITS.steppingStones)) {
        return 'Invalid courtyard steppingStones count';
      }
    }
  }
  if (ext.streetFacade !== undefined) {
    if (!isPlainObject(ext.streetFacade)) return 'Invalid exterior streetFacade';
    const cornice = ext.streetFacade.cornice;
    if (cornice !== undefined) {
      if (
        !isPlainObject(cornice) ||
        (cornice.bracketCount !== undefined && !hasIntRange(cornice.bracketCount, 0, LIMITS.corniceBrackets))
      ) {
        return 'Invalid streetFacade cornice';
      }
    }
  }
  for (const listKey of ['roofCaps', 'street', 'neighbors', 'foundation', 'trees', 'bollards', 'sconces']) {
    if (ext[listKey] !== undefined) {
      if (!Array.isArray(ext[listKey]) || ext[listKey].length > LIMITS.exteriorItems) {
        return `Invalid exterior ${listKey}`;
      }
    }
  }
  return null;
}

/**
 * Validate a parsed houseData snapshot before loading it into application state.
 * Supports both v2.0 composed estate snapshots and legacy v1.1.0 snapshots.
 * Returns { ok: true, data } or { ok: false, error }.
 */
export function validateHouseSnapshot(parsed) {
  try {
    if (!isPlainObject(parsed)) {
      return { ok: false, error: 'JSON root must be an object' };
    }
    assertNoDangerousKeys(parsed);

    if (!Array.isArray(parsed.floors) || parsed.floors.length === 0 || parsed.floors.length > LIMITS.floors) {
      return { ok: false, error: 'Invalid or oversized floors array' };
    }
    if (!Array.isArray(parsed.walls) || parsed.walls.length > LIMITS.walls) {
      return { ok: false, error: 'Invalid or oversized walls array' };
    }

    const floorIds = new Set();
    for (const f of parsed.floors) {
      if (!isPlainObject(f) || typeof f.id !== 'string' || !f.id.trim() || f.id.length > 32) {
        return { ok: false, error: 'Invalid floor id' };
      }
      if (floorIds.has(f.id)) {
        return { ok: false, error: 'Duplicate floor id' };
      }
      floorIds.add(f.id);

      if (!hasFiniteRange(f.elevation, -50, 100)) {
        return { ok: false, error: 'Invalid floor elevation' };
      }
      if (!hasFiniteRange(f.ceilingHeight, 1.0, 10.0)) {
        return { ok: false, error: 'Invalid floor ceilingHeight' };
      }
      if (f.rooms !== undefined) {
        if (!Array.isArray(f.rooms) || f.rooms.length > LIMITS.roomsPerFloor) {
          return { ok: false, error: 'Invalid or oversized rooms array' };
        }
        for (const r of f.rooms) {
          if (!isPlainObject(r) || typeof r.id !== 'string' || !r.id.trim()) {
            return { ok: false, error: 'Invalid room entry' };
          }
          if (r.bounds !== undefined) {
            if (
              !isPlainObject(r.bounds) ||
              !hasFiniteRange(r.bounds.x1, -500, 500) ||
              !hasFiniteRange(r.bounds.z1, -500, 500) ||
              !hasFiniteRange(r.bounds.x2, -500, 500) ||
              !hasFiniteRange(r.bounds.z2, -500, 500)
            ) {
              return { ok: false, error: 'Invalid room bounds' };
            }
          }
          if (r.polygon !== undefined) {
            if (!Array.isArray(r.polygon) || r.polygon.length > LIMITS.polygonPoints) {
              return { ok: false, error: 'Invalid room polygon' };
            }
            for (const pt of r.polygon) {
              if (!isFiniteVec2(pt)) {
                return { ok: false, error: 'Invalid room polygon coordinate' };
              }
            }
          }
        }
      }
    }

    const wallIds = new Set();
    for (const w of parsed.walls) {
      if (!isPlainObject(w) || typeof w.id !== 'string' || !w.id.trim() || w.id.length > 128) {
        return { ok: false, error: 'Invalid wall id' };
      }
      if (wallIds.has(w.id)) {
        return { ok: false, error: 'Duplicate wall id' };
      }
      wallIds.add(w.id);

      if (typeof w.floor !== 'string' || !floorIds.has(w.floor)) {
        return { ok: false, error: 'Wall references unknown floor' };
      }
      if (
        !hasFiniteRange(w.x1, -500, 500) ||
        !hasFiniteRange(w.z1, -500, 500) ||
        !hasFiniteRange(w.x2, -500, 500) ||
        !hasFiniteRange(w.z2, -500, 500)
      ) {
        return { ok: false, error: 'Invalid wall coordinates' };
      }
      if (w.thickness !== undefined && !hasFiniteRange(w.thickness, 0.01, 2.0)) {
        return { ok: false, error: 'Invalid wall thickness' };
      }
      if (w.height !== undefined && !hasFiniteRange(w.height, 0.1, 15.0)) {
        return { ok: false, error: 'Invalid wall height' };
      }
      if (w.removedInScenarios !== undefined) {
        if (
          !Array.isArray(w.removedInScenarios) ||
          w.removedInScenarios.length > LIMITS.presets ||
          !w.removedInScenarios.every(isValidScenarioKey)
        ) {
          return { ok: false, error: 'Invalid wall removedInScenarios' };
        }
      }
      if (w.presetOverrides !== undefined) {
        const err = validateWallPresetOverrides(w.presetOverrides);
        if (err) return { ok: false, error: err };
      }

      if (w.openings !== undefined) {
        if (!Array.isArray(w.openings) || w.openings.length > LIMITS.openingsPerWall) {
          return { ok: false, error: 'Invalid or oversized openings array' };
        }
        for (const op of w.openings) {
          if (!isPlainObject(op) || !ALLOWED_OPENING_TYPES.has(op.type)) {
            return { ok: false, error: 'Invalid opening type' };
          }
          if (op.desiredType !== undefined && !ALLOWED_OPENING_TYPES.has(op.desiredType)) {
            return { ok: false, error: 'Invalid desired opening type' };
          }
          if (
            !hasFiniteRange(op.offset, 0, 500) ||
            !hasFiniteRange(op.width, 0.05, 50) ||
            !hasFiniteRange(op.height, 0.05, 15)
          ) {
            return { ok: false, error: 'Invalid opening dimensions' };
          }
          if (op.sill !== undefined && !hasFiniteRange(op.sill, 0, 10)) {
            return { ok: false, error: 'Invalid opening sill' };
          }
          if (op.desiredOffset !== undefined && !hasFiniteRange(op.desiredOffset, 0, 500)) {
            return { ok: false, error: 'Invalid desired opening offset' };
          }
          if (op.desiredWidth !== undefined && !hasFiniteRange(op.desiredWidth, 0.05, 50)) {
            return { ok: false, error: 'Invalid desired opening width' };
          }
          if (op.desiredHeight !== undefined && !hasFiniteRange(op.desiredHeight, 0.05, 15)) {
            return { ok: false, error: 'Invalid desired opening height' };
          }
          if (op.desiredSill !== undefined && !hasFiniteRange(op.desiredSill, 0, 10)) {
            return { ok: false, error: 'Invalid desired opening sill' };
          }
          if (op.archRise !== undefined && !hasFiniteRange(op.archRise, 0, 5)) {
            return { ok: false, error: 'Invalid opening archRise' };
          }
          if (op.descriptor !== undefined) {
            const descErr = validateOpeningDescriptor(op.descriptor);
            if (descErr) return { ok: false, error: descErr };
          }
          if (op.desiredDescriptor !== undefined) {
            const descErr = validateOpeningDescriptor(op.desiredDescriptor);
            if (descErr) return { ok: false, error: descErr };
          }
          if (op.removedInScenarios !== undefined) {
            if (
              !Array.isArray(op.removedInScenarios) ||
              op.removedInScenarios.length > LIMITS.presets ||
              !op.removedInScenarios.every(isValidScenarioKey)
            ) {
              return { ok: false, error: 'Invalid opening removedInScenarios' };
            }
          }
          if (op.presetOverrides !== undefined) {
            const err = validateOpeningPresetOverrides(op.presetOverrides);
            if (err) return { ok: false, error: err };
          }
        }
      }

      if (w.niches !== undefined) {
        if (!Array.isArray(w.niches) || w.niches.length > LIMITS.nichesPerWall) {
          return { ok: false, error: 'Invalid or oversized niches array' };
        }
        for (const n of w.niches) {
          if (!isPlainObject(n) || (n.side !== undefined && !ALLOWED_NICHE_SIDES.has(n.side))) {
            return { ok: false, error: 'Invalid wall niche' };
          }
          if (
            !hasFiniteRange(n.offset, 0, 500) ||
            !hasFiniteRange(n.width, 0.05, 50) ||
            !hasFiniteRange(n.height, 0.05, 15)
          ) {
            return { ok: false, error: 'Invalid wall niche dimensions' };
          }
        }
      }
    }

    if (parsed.stairs !== undefined) {
      if (!Array.isArray(parsed.stairs) || parsed.stairs.length > LIMITS.stairs) {
        return { ok: false, error: 'Invalid or oversized stairs array' };
      }
      for (const s of parsed.stairs) {
        const err = validateStair(s, floorIds);
        if (err) return { ok: false, error: err };
      }
    }

    if (parsed.fixtures !== undefined) {
      if (!Array.isArray(parsed.fixtures) || parsed.fixtures.length > LIMITS.fixtures) {
        return { ok: false, error: 'Invalid or oversized fixtures array' };
      }
      for (const fx of parsed.fixtures) {
        const err = validateFixture(fx);
        if (err) return { ok: false, error: err };
      }
    }

    if (parsed.exterior !== undefined) {
      const err = validateExterior(parsed.exterior);
      if (err) return { ok: false, error: err };
    }

    if (parsed.planOverlays !== undefined) {
      if (!isPlainObject(parsed.planOverlays)) {
        return { ok: false, error: 'Invalid planOverlays object' };
      }
      for (const ov of Object.values(parsed.planOverlays)) {
        if (!isPlainObject(ov)) return { ok: false, error: 'Invalid planOverlay entry' };
        for (const k of ['infills', 'annotations', 'dashedLines']) {
          if (ov[k] !== undefined && (!Array.isArray(ov[k]) || ov[k].length > LIMITS.overlayItems)) {
            return { ok: false, error: `Invalid planOverlays.${k}` };
          }
        }
      }
    }

    if (parsed.cameraPresets !== undefined) {
      if (!Array.isArray(parsed.cameraPresets) || parsed.cameraPresets.length > LIMITS.cameraPresets) {
        return { ok: false, error: 'Invalid or oversized cameraPresets array' };
      }
      for (const cam of parsed.cameraPresets) {
        if (
          !isPlainObject(cam) ||
          typeof cam.label !== 'string' ||
          typeof cam.floor !== 'string' ||
          !floorIds.has(cam.floor) ||
          !isFiniteVec3(cam.pos) ||
          !isFiniteVec3(cam.lookAt)
        ) {
          return { ok: false, error: 'Invalid camera preset entry' };
        }
        if (cam.fov !== undefined && !hasFiniteRange(cam.fov, 15, 120)) {
          return { ok: false, error: 'Invalid camera preset fov' };
        }
        if (cam.referencePhoto !== undefined) {
          const ref = cam.referencePhoto;
          let decodedRef = null;
          if (typeof ref === 'string') {
            try {
              decodedRef = decodeURIComponent(ref);
            } catch {
              decodedRef = null;
            }
          }
          if (
            typeof ref !== 'string' ||
            ref.length === 0 ||
            ref.length > 260 ||
            ref.startsWith('/') ||
            ref.includes('\0') ||
            ref.includes('\\') ||
            /%(?:2e|2f|5c)/i.test(ref) ||
            ref.split('/').some(seg => seg === '..' || seg === '.' || seg === '') ||
            decodedRef === null ||
            decodedRef.startsWith('/') ||
            decodedRef.includes('\0') ||
            decodedRef.includes('\\') ||
            decodedRef.split('/').some(seg => seg === '..' || seg === '.' || seg === '')
          ) {
            return { ok: false, error: 'Invalid camera preset referencePhoto' };
          }
        }
      }
    }

    if (parsed.exteriorPresets !== undefined) {
      if (!Array.isArray(parsed.exteriorPresets) || parsed.exteriorPresets.length > LIMITS.cameraPresets) {
        return { ok: false, error: 'Invalid or oversized exteriorPresets array' };
      }
      for (const ep of parsed.exteriorPresets) {
        if (
          !isPlainObject(ep) ||
          typeof ep.label !== 'string' ||
          !isFiniteVec3(ep.pos) ||
          !isFiniteVec3(ep.target)
        ) {
          return { ok: false, error: 'Invalid exterior preset entry' };
        }
      }
    }

    if (parsed.renovationPresets !== undefined) {
      if (!isPlainObject(parsed.renovationPresets)) {
        return { ok: false, error: 'Invalid renovationPresets object' };
      }
      const presetEntries = Object.entries(parsed.renovationPresets);
      if (presetEntries.length > LIMITS.presets) {
        return { ok: false, error: 'Oversized renovationPresets object' };
      }
      for (const [scenarioKey, presetVal] of presetEntries) {
        if (!isValidScenarioKey(scenarioKey) || !isPlainObject(presetVal)) {
          return { ok: false, error: 'Invalid renovationPreset entry' };
        }
        if (presetVal.label !== undefined && (typeof presetVal.label !== 'string' || presetVal.label.length > 120)) {
          return { ok: false, error: 'Invalid renovationPreset label' };
        }
        if (presetVal.roomOverrides !== undefined) {
          if (!isPlainObject(presetVal.roomOverrides)) {
            return { ok: false, error: 'Invalid renovationPreset roomOverrides' };
          }
          const ovEntries = Object.entries(presetVal.roomOverrides);
          if (ovEntries.length > LIMITS.roomsPerFloor * LIMITS.floors) {
            return { ok: false, error: 'Oversized renovationPreset roomOverrides' };
          }
          for (const [roomKey, roomOv] of ovEntries) {
            if (typeof roomKey !== 'string' || !roomKey.trim() || roomKey.length > 80 || !isPlainObject(roomOv)) {
              return { ok: false, error: 'Invalid roomOverride entry' };
            }
            for (const matField of ['floorMaterial', 'wallMaterial', 'doorStyle', 'stairsMaterial']) {
              if (roomOv[matField] !== undefined && !isSafeMaterialKey(roomOv[matField])) {
                return { ok: false, error: `Invalid roomOverride ${matField}` };
              }
            }
          }
        }
      }
    }

    if (parsed.activePreset !== undefined && !isValidScenarioKey(parsed.activePreset)) {
      return { ok: false, error: 'Invalid activePreset value' };
    }

    return { ok: true, data: parsed };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Invalid house JSON' };
  }
}
