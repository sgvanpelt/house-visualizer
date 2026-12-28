/**
 * Validation and output-encoding helpers for untrusted imported JSON snapshots
 * and HTML/SVG sinks.
 */

export const MAX_IMPORT_BYTES = 5 * 1024 * 1024; // 5 MB

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const ALLOWED_OPENING_TYPES = new Set(['door', 'window', 'passage']);
const ALLOWED_NICHE_SIDES = new Set(['A', 'B']);
const ALLOWED_PRESET_KEYS = new Set(['current', 'desired']);
const ALLOWED_STAIR_KINDS = new Set(['straight', 'quarter_turn_winder', 'threshold_steps']);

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
  presets: 200,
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

function validateFixture(fx) {
  if (!isPlainObject(fx)) return 'Invalid fixture entry';
  if (fx.pos !== undefined && !isFiniteVec2(fx.pos)) return 'Invalid fixture position';
  if (fx.size !== undefined && !isFiniteVec3(fx.size, 0.001, 200)) return 'Invalid fixture size';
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
      if (!Array.isArray(parsed.cameraPresets) || parsed.cameraPresets.length > LIMITS.presets) {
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
      }
    }

    if (parsed.exteriorPresets !== undefined) {
      if (!Array.isArray(parsed.exteriorPresets) || parsed.exteriorPresets.length > LIMITS.presets) {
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

    if (parsed.activePreset !== undefined && !ALLOWED_PRESET_KEYS.has(parsed.activePreset)) {
      return { ok: false, error: 'Invalid activePreset value' };
    }

    return { ok: true, data: parsed };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Invalid house JSON' };
  }
}
