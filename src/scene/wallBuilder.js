import * as THREE from 'three';
import {
  applyWorldMetricUVs,
  getCachedBasicMaterial,
  getMaterial,
  getMaterialTileSize
} from '../materials/proceduralMaterials.js';
import { createInstancedGroup } from './geometryBatcher.js';

const BASEBOARD_HEIGHT = 0.08;
const BASEBOARD_DEPTH = 0.014;
const AO_HEIGHT = 0.07;

const BASEBOARD_SKIP_MAT_RE =
  /tile|brick|concrete|terracotta|marble|kitchen|charcoal_tile|ashlar|paving|slats|fence|pantile|corrugated|removed_ghost|selected_cyan/i;

let cachedAoTex = null;

function getAoGradientTexture() {
  if (cachedAoTex) return cachedAoTex;
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 8;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
    grad.addColorStop(0.0, 'rgba(12, 14, 18, 0.0)');
    grad.addColorStop(0.55, 'rgba(12, 14, 18, 0.06)');
    grad.addColorStop(1.0, 'rgba(12, 14, 18, 0.22)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedAoTex = tex;
  return tex;
}

function getAoMaterial() {
  const map = getAoGradientTexture();
  if (map) {
    return getCachedBasicMaterial(0xffffff, {
      map,
      transparent: true,
      opacity: 1.0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1
    });
  }
  return getCachedBasicMaterial(0x0c0e12, {
    transparent: true,
    opacity: 0.08,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
}

function getSkyBounceMaterial() {
  return getCachedBasicMaterial(0xdbeafe, {
    transparent: true,
    opacity: 0.07,
    depthWrite: false,
    side: THREE.DoubleSide
  });
}

function isNonBaseboardMaterial(matKey) {
  return BASEBOARD_SKIP_MAT_RE.test(String(matKey || ''));
}

function subtractIntervals(len, cuts) {
  if (!cuts.length) return [[0, len]];
  const sorted = cuts
    .map(([a, b]) => [Math.max(0, a), Math.min(len, b)])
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

  const out = [];
  let cursor = 0;
  for (const [cStart, cEnd] of merged) {
    if (cStart - cursor >= 0.04) {
      out.push([cursor, cStart]);
    }
    cursor = Math.max(cursor, cEnd);
  }
  if (len - cursor >= 0.04) {
    out.push([cursor, len]);
  }
  return out;
}

function isWallRemovedInPreset(wall, preset) {
  if (!wall) return false;
  const ov =
    preset && wall.presetOverrides && Object.hasOwn(wall.presetOverrides, preset)
      ? wall.presetOverrides[preset]
      : null;
  if (ov && typeof ov.removed === 'boolean') return ov.removed;
  if (wall.removed) return true;
  if (preset && Array.isArray(wall.removedInScenarios) && wall.removedInScenarios.includes(preset)) {
    return true;
  }
  return false;
}

function getOpeningPresetOverride(opening, preset) {
  if (!preset || !opening?.presetOverrides || !Object.hasOwn(opening.presetOverrides, preset)) {
    return null;
  }
  return opening.presetOverrides[preset] || null;
}

function isOpeningActiveInPreset(op, preset) {
  if (!op) return false;
  if (op.removed) return false;
  if (op.presetOnly && op.presetOnly !== preset) return false;
  if (preset && Array.isArray(op.removedInScenarios) && op.removedInScenarios.includes(preset)) {
    return false;
  }
  const scOv = getOpeningPresetOverride(op, preset);
  if (scOv?.removed) return false;
  return true;
}

/**
 * Resolve effective Side A / Side B material keys taking active renovation preset into account.
 * Explicit user overrides (manualMatA / manualMatB) from the Renovation Studio take precedence,
 * and per-scenario `wall.presetOverrides?.[preset]` overrides base & global manual materials.
 */
export function resolveWallMaterials(wall, house, preset) {
  const overrides = house?.renovationPresets?.[preset]?.roomOverrides || {};
  const scOv =
    preset && wall?.presetOverrides && Object.hasOwn(wall.presetOverrides, preset)
      ? wall.presetOverrides[preset]
      : null;

  let matA = wall.manualMatA || wall.sideA || 'white_plaster';
  let matB = wall.manualMatB || wall.sideB || 'white_plaster';

  if (!wall.manualMatA && wall.sideARoom && Object.hasOwn(overrides, wall.sideARoom) && overrides[wall.sideARoom]?.wallMaterial) {
    matA = overrides[wall.sideARoom].wallMaterial;
  }
  if (!wall.manualMatB && wall.sideBRoom && Object.hasOwn(overrides, wall.sideBRoom) && overrides[wall.sideBRoom]?.wallMaterial) {
    matB = overrides[wall.sideBRoom].wallMaterial;
  }

  const scMatA = scOv?.manualMatA ?? scOv?.matA ?? scOv?.sideA;
  if (typeof scMatA === 'string' && scMatA) {
    matA = scMatA;
  }
  const scMatB = scOv?.manualMatB ?? scOv?.matB ?? scOv?.sideB;
  if (typeof scMatB === 'string' && scMatB) {
    matB = scMatB;
  }

  return { matA, matB };
}

/**
 * Resolve effective door/opening style taking preset overrides into account.
 */
export function resolveOpeningStyle(opening, house, preset) {
  const scOv = getOpeningPresetOverride(opening, preset);
  if (scOv?.style !== undefined) {
    return scOv.style;
  }
  if (preset === 'desired' && opening.desiredStyle) {
    return opening.desiredStyle;
  }
  const overrides = house?.renovationPresets?.[preset]?.roomOverrides || {};
  if (opening.roomId && Object.hasOwn(overrides, opening.roomId) && overrides[opening.roomId]?.doorStyle) {
    return overrides[opening.roomId].doorStyle;
  }
  return opening.style || 'flush_white';
}

export function resolveOpeningType(opening, preset) {
  const scOv = getOpeningPresetOverride(opening, preset);
  if (scOv?.type !== undefined) {
    return scOv.type;
  }
  if (preset === 'desired' && opening.desiredType) {
    return opening.desiredType;
  }
  return opening.type;
}

export function resolveOpeningDims(opening, preset) {
  const scOv = getOpeningPresetOverride(opening, preset);
  const isDes = preset === 'desired';
  return {
    offset:
      scOv?.offset !== undefined
        ? scOv.offset
        : isDes && opening.desiredOffset !== undefined
          ? opening.desiredOffset
          : opening.offset,
    width:
      scOv?.width !== undefined
        ? scOv.width
        : isDes && opening.desiredWidth !== undefined
          ? opening.desiredWidth
          : opening.width,
    height:
      scOv?.height !== undefined
        ? scOv.height
        : isDes && opening.desiredHeight !== undefined
          ? opening.desiredHeight
          : opening.height,
    sill:
      scOv?.sill !== undefined
        ? scOv.sill
        : isDes && opening.desiredSill !== undefined
          ? opening.desiredSill
          : opening.sill
  };
}

function normalizeBlindsField(val) {
  if (!val) return null;
  if (typeof val === 'string') return { type: val };
  if (typeof val === 'object' && val.type) return { ...val };
  return null;
}

function normalizeCurtainField(val) {
  if (!val) return null;
  if (typeof val === 'string') return { type: val };
  if (typeof val === 'object' && val.type) return { ...val };
  return null;
}

function normalizeBovenkastField(val) {
  if (!val) return null;
  if (val === true) return { height: 0.64, depth: 0.24, doors: 2 };
  if (typeof val === 'object') {
    return {
      height: val.height ?? 0.64,
      depth: val.depth ?? 0.24,
      doors: val.doors ?? 2
    };
  }
  return null;
}

function buildLegacyStyleDescriptor(opType, style, op) {
  const base = {
    type: opType,
    style,
    frameless: false,
    frame: {
      material: 'white_trim',
      stoneSill: false,
      lintelBrick: false,
      sillMaterial: null,
      backMaterial: null,
      bovenkast: null
    },
    leafA: {
      material: 'white_trim',
      backMaterial: null,
      lowerRatio: 0,
      lowerMat: null,
      recessMat: null,
      panelMoldings: null,
      catFlap: false,
      handleSide: 'right',
      louvers: 0,
      openAngle: 0,
      hingeSide: 'left',
      hingeZ: 'center',
      alwaysPassable: false
    },
    leafB: null,
    glazing: null,
    muntins: null,
    archRise: 0,
    blinds: null,
    catFlap: false,
    bovenkast: null,
    openAngle: 0,
    handleSide: 'right',
    curtain: null,
    ventAbove: false
  };

  if (style === 'frameless_passage') {
    base.frameless = true;
    return base;
  }

  if (opType === 'window') {
    base.glazing = { type: 'clear', splitRatio: 0 };
    if (style === 'pass_through_window') {
      base.glazing = { type: 'none', splitRatio: 0 };
    } else if (style === 'frosted_interior' || style === 'frosted_high') {
      base.glazing = { type: 'frosted', splitRatio: 0 };
    } else if (style === 'kitchen_stained_glass') {
      base.glazing = { type: 'stained_kitchen', splitRatio: 0.72 };
      base.muntins = { cols: 2, rows: 1, material: 'white_trim' };
    } else if (style === 'dutch_stained_glass') {
      base.glazing = { type: 'stained_top', splitRatio: 0.72 };
      base.muntins = { cols: 2, rows: 3, material: 'white_trim' };
    } else if (style === 'dark_store_window') {
      base.frame.material = 'dark_metal';
      base.glazing = { type: 'dark_store', splitRatio: 0.42 };
    } else if (style === 'dark_casement') {
      base.frame.material = 'dark_metal';
      base.muntins = { cols: 2, rows: 1, material: 'dark_metal' };
    } else if (style === 'venetian_black' || style === 'dutch_street_transom') {
      base.blinds = { type: 'black_venetian' };
      if (style === 'dutch_street_transom') {
        base.frame.stoneSill = true;
        base.frame.lintelBrick = true;
        base.muntins = { cols: 2, rows: 1, material: 'white_trim', transomRatio: 0.68 };
      }
    } else if (style === '4pane_oak_sill') {
      base.frame.sillMaterial = 'oak_wood';
      base.muntins = { cols: 2, rows: 2, material: 'white_trim', rowYRatio: 0.56 };
    } else if (style === 'double_casement_white') {
      base.muntins = { cols: 2, rows: 1, material: 'white_trim' };
    } else if (style === 'roller_blind_cream') {
      base.blinds = { type: 'cream_roller' };
      base.muntins = { cols: 2, rows: 1, material: 'white_trim' };
    } else if (style === 'anthracite_screen_casement') {
      base.blinds = { type: 'anthracite_screen' };
      base.muntins = { cols: 2, rows: 1, material: 'dark_metal' };
    } else if (style === 'bar_terrace_doors') {
      base.frame.material = 'dark_espresso_wood';
      base.glazing = { type: 'frosted_lower', splitRatio: 0.44 };
    }
    return base;
  }

  if (opType === 'door') {
    if (style === 'frosted_glass_with_bovenkast') {
      base.leafA.lowerRatio = 0.38;
      base.leafA.lowerMat = 'white_trim';
      base.glazing = { type: 'frosted', splitRatio: 0.38 };
      base.bovenkast = { height: 0.64, depth: 0.24, doors: 2 };
      base.frame.bovenkast = { ...base.bovenkast };
    } else if (style === 'french_8pane_glass') {
      base.glazing = { type: 'clear', splitRatio: 0 };
      base.muntins = { cols: 2, rows: 4, material: 'white_trim' };
    } else if (style === 'front_transom') {
      base.frame.material = 'front_door_green';
      base.leafA.material = 'front_door_green';
      base.leafA.handleSide = 'right';
      base.glazing = { type: 'clear', splitRatio: 0 };
    } else if (style === 'navy_blue_interior' || style === 'navy_paneled') {
      base.leafA.material = 'white_trim';
      base.leafA.backMaterial = 'navy_accent_wall';
    } else if (style === 'solid_white_open_west') {
      base.openAngle = -Math.PI * 0.54;
      base.leafA.openAngle = base.openAngle;
      base.leafA.hingeZ = 'front';
      base.leafA.alwaysPassable = true;
    } else if (style === 'solid_white_open_south') {
      base.openAngle = -Math.PI * 0.49;
      base.leafA.openAngle = base.openAngle;
      base.leafA.hingeZ = 'front';
      base.leafA.alwaysPassable = true;
    } else if (style === 'white_catflap_open') {
      base.catFlap = true;
      base.openAngle = -Math.PI * 0.58;
      base.leafA.catFlap = true;
      base.leafA.openAngle = base.openAngle;
      base.leafA.alwaysPassable = true;
    } else if (style === 'solid_white_catflap') {
      base.catFlap = true;
      base.handleSide = 'left';
      base.leafA.catFlap = true;
      base.leafA.handleSide = 'left';
      base.leafA.hingeSide = 'right';
    } else if (style === 'white_catflap') {
      base.catFlap = true;
      base.frame.backMaterial = 'green_door_trim';
      base.leafA.backMaterial = 'green_door_trim';
      base.leafA.lowerRatio = 0.28;
      base.leafA.catFlap = true;
      base.glazing = { type: 'clear', splitRatio: 0.28 };
    } else if (style === 'terrace_green_glass_door') {
      base.frame.material = 'front_door_green';
      base.leafA.material = 'front_door_green';
      base.leafA.lowerRatio = 0.28;
      base.leafA.louvers = 3;
      base.leafA.handleSide = 'left';
      base.leafA.hingeSide = 'right';
      base.handleSide = 'left';
      base.glazing = { type: 'clear', splitRatio: 0.28 };
    } else if (style === 'frosted_glass_door' || style === 'frosted_glass_green_frame') {
      if (style === 'frosted_glass_green_frame') {
        base.frame.material = 'front_door_green';
      }
      base.leafA.lowerRatio = 0.36;
      base.leafA.handleSide = 'left';
      base.leafA.hingeSide = 'right';
      base.handleSide = 'left';
      base.glazing = { type: 'frosted', splitRatio: 0.36 };
    } else if (style === 'arched_grey_panel' || style === 'arched_white') {
      const isGrey = style === 'arched_grey_panel';
      base.archRise = op.archRise ?? 0.16;
      base.leafA.material = isGrey ? 'arched_grey_door' : 'white_trim';
      base.leafA.recessMat = isGrey ? 'arched_grey_door_recess' : 'white_plaster';
      base.leafA.panelMoldings = isGrey ? 'arched_grey' : 'arched_white';
      base.leafA.handleSide = 'right';
    } else if (style === 'arched_blue_trim') {
      base.leafA.panelMoldings = 'arched_blue_trim';
      base.leafA.handleSide = 'left';
      base.leafA.hingeSide = 'right';
      base.handleSide = 'left';
    } else if (style === 'flush_white_left_handle') {
      base.leafA.handleSide = 'left';
      base.leafA.hingeSide = 'right';
      base.handleSide = 'left';
    } else if (style === 'flush_white_with_vent') {
      base.ventAbove = true;
    }
    return base;
  }

  // Passage styles
  if (style === 'black_string_curtain' || style === 'string_curtain') {
    base.curtain = { type: 'black_string' };
    base.leafA = {
      ...base.leafA,
      material: 'white_trim',
      openAngle: Math.PI * 0.42,
      hingeSide: 'left',
      alwaysPassable: true
    };
    base.leafB = {
      material: 'white_trim',
      openAngle: 0,
      hingeSide: 'right',
      alwaysPassable: true
    };
    base.glazing = { type: 'clear', splitRatio: 0 };
  } else if (style === 'pvc_strip_curtain') {
    base.curtain = { type: 'pvc_strip' };
  }

  return base;
}

/**
 * Resolve a declarative opening descriptor from `op.descriptor` (or top-level composable fields)
 * merged over legacy `op.style` presets for 100% backward compatibility.
 */
export function resolveOpeningDescriptor(op, house, preset) {
  const opType = resolveOpeningType(op, preset);
  const style = resolveOpeningStyle(op, house, preset);
  const desc = buildLegacyStyleDescriptor(opType, style, op);

  const applyLayer = src => {
    if (!src || typeof src !== 'object') return;
    if (src.frameless !== undefined) desc.frameless = Boolean(src.frameless);
    if (src.frame && typeof src.frame === 'object') {
      desc.frame = { ...desc.frame, ...src.frame };
      if (src.frame.bovenkast !== undefined) {
        desc.frame.bovenkast = normalizeBovenkastField(src.frame.bovenkast);
        desc.bovenkast = desc.frame.bovenkast;
      }
    }
    const explicitLeafAHinge = src.leafA?.hingeSide === 'left' || src.leafA?.hingeSide === 'right';
    const explicitLeafAPassable = src.leafA?.alwaysPassable !== undefined;
    if (src.leafA && typeof src.leafA === 'object') {
      desc.leafA = { ...desc.leafA, ...src.leafA };
      if (src.leafA.handleSide === 'left' || src.leafA.handleSide === 'right') {
        desc.handleSide = src.leafA.handleSide;
        if (!explicitLeafAHinge) {
          desc.leafA.hingeSide = src.leafA.handleSide === 'left' ? 'right' : 'left';
        }
      }
      if (src.leafA.openAngle !== undefined && Number.isFinite(src.leafA.openAngle)) {
        desc.openAngle = src.leafA.openAngle;
        if (!explicitLeafAPassable) {
          desc.leafA.alwaysPassable = Math.abs(src.leafA.openAngle) > 0.25;
        }
      }
    }
    if (src.leafB !== undefined) {
      if (src.leafB && typeof src.leafB === 'object') {
        const explicitLeafBHinge = src.leafB.hingeSide === 'left' || src.leafB.hingeSide === 'right';
        const explicitLeafBPassable = src.leafB.alwaysPassable !== undefined;
        desc.leafB = { ...(desc.leafB || {}), ...src.leafB };
        if ((src.leafB.handleSide === 'left' || src.leafB.handleSide === 'right') && !explicitLeafBHinge) {
          desc.leafB.hingeSide = src.leafB.handleSide === 'left' ? 'right' : 'left';
        }
        if (src.leafB.openAngle !== undefined && Number.isFinite(src.leafB.openAngle) && !explicitLeafBPassable) {
          desc.leafB.alwaysPassable = Math.abs(src.leafB.openAngle) > 0.25;
        }
      } else {
        desc.leafB = null;
      }
    }
    if (src.glazing !== undefined) {
      desc.glazing =
        src.glazing && typeof src.glazing === 'object'
          ? { ...(desc.glazing || {}), ...src.glazing }
          : typeof src.glazing === 'string'
            ? { type: src.glazing, splitRatio: 0 }
            : null;
    }
    if (src.muntins !== undefined) {
      desc.muntins =
        src.muntins && typeof src.muntins === 'object'
          ? { ...(desc.muntins || {}), ...src.muntins }
          : null;
    }
    if (src.archRise !== undefined && Number.isFinite(src.archRise)) {
      desc.archRise = src.archRise;
    }
    if (src.blinds !== undefined) {
      desc.blinds = normalizeBlindsField(src.blinds);
    }
    if (src.catFlap !== undefined) {
      desc.catFlap = Boolean(src.catFlap);
      desc.leafA.catFlap = desc.catFlap;
    }
    if (src.bovenkast !== undefined) {
      desc.bovenkast = normalizeBovenkastField(src.bovenkast);
      desc.frame.bovenkast = desc.bovenkast;
    }
    if (src.openAngle !== undefined && Number.isFinite(src.openAngle)) {
      desc.openAngle = src.openAngle;
      desc.leafA.openAngle = src.openAngle;
      if (!explicitLeafAPassable) {
        desc.leafA.alwaysPassable = Math.abs(src.openAngle) > 0.25;
      }
    }
    if (src.handleSide === 'left' || src.handleSide === 'right') {
      desc.handleSide = src.handleSide;
      desc.leafA.handleSide = src.handleSide;
      if (!explicitLeafAHinge) {
        desc.leafA.hingeSide = src.handleSide === 'left' ? 'right' : 'left';
      }
    }
    if (src.curtain !== undefined) {
      desc.curtain = normalizeCurtainField(src.curtain);
    }
    if (src.ventAbove !== undefined) {
      desc.ventAbove = Boolean(src.ventAbove);
    }
  };

  // Top-level composable fields on `op`
  applyLayer({
    frameless: op.frameless,
    frame: op.frame,
    leafA: op.leafA,
    leafB: op.leafB,
    glazing: op.glazing,
    muntins: op.muntins,
    archRise: op.archRise,
    blinds: op.blinds,
    catFlap: op.catFlap,
    bovenkast: op.bovenkast,
    openAngle: op.openAngle,
    handleSide: op.handleSide,
    curtain: op.curtain,
    ventAbove: op.ventAbove
  });

  // Explicit `op.descriptor`, `op.desiredDescriptor`, and `op.presetOverrides?.[preset]?.descriptor`
  applyLayer(op.descriptor);
  if (preset && preset !== 'current' && op.desiredDescriptor) {
    applyLayer(op.desiredDescriptor);
  }
  const scOv = getOpeningPresetOverride(op, preset);
  if (scOv?.descriptor) {
    applyLayer(scOv.descriptor);
  }

  return desc;
}

/**
 * Sample points left-to-right along a smooth circular segmental arch from
 * (xStart, yTop - archRise) through apex (midX, yTop) to (xEnd, yTop - archRise).
 */
function sampleArchPoints(xStart, xEnd, yTop, archRise, segments = 16) {
  const w = xEnd - xStart;
  const hw = w / 2;
  const rise = Math.max(0.01, Math.min(archRise, hw * 0.95));
  const cx = (xStart + xEnd) / 2;
  const r = (hw * hw + rise * rise) / (2 * rise);
  const yCenter = yTop - r;
  const halfTheta = Math.asin(Math.min(1, hw / r));
  const pts = [];
  for (let i = 0; i <= segments; i++) {
    const theta = -halfTheta + (i / segments) * (2 * halfTheta);
    pts.push([cx + r * Math.sin(theta), yCenter + r * Math.cos(theta)]);
  }
  return pts;
}

function makeArchedPanelShape(xStart, xEnd, yBottom, yTop, archRise, segments = 16) {
  const s = new THREE.Shape();
  const pts = sampleArchPoints(xStart, xEnd, yTop, archRise, segments);
  s.moveTo(xStart, yBottom);
  s.lineTo(xEnd, yBottom);
  for (let i = pts.length - 1; i >= 0; i--) {
    s.lineTo(pts[i][0], pts[i][1]);
  }
  s.closePath();
  return s;
}

function buildSlabShape(len, h, floorOpenings, windowOpenings) {
  const sortedFloor = [...floorOpenings].sort((a, b) => a.xStart - b.xStart);

  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  let cursorX = 0;
  let endedOpen = false;
  for (const fo of sortedFloor) {
    if (fo.xStart > cursorX + 0.01) {
      shape.lineTo(fo.xStart, 0);
    }
    if (fo.archRise > 0.01 && fo.xEnd < len - 0.04) {
      const archPts = sampleArchPoints(fo.xStart, fo.xEnd, fo.yTop, fo.archRise, 18);
      for (const [ax, ay] of archPts) {
        shape.lineTo(ax, ay);
      }
      shape.lineTo(fo.xEnd, 0);
      cursorX = fo.xEnd;
    } else {
      shape.lineTo(fo.xStart, fo.yTop);
      if (fo.xEnd >= len - 0.04) {
        shape.lineTo(len, fo.yTop);
        endedOpen = true;
        cursorX = len;
        break;
      } else {
        shape.lineTo(fo.xEnd, fo.yTop);
        shape.lineTo(fo.xEnd, 0);
        cursorX = fo.xEnd;
      }
    }
  }
  if (!endedOpen) {
    shape.lineTo(len, 0);
  }
  shape.lineTo(len, h);
  shape.lineTo(0, h);
  shape.closePath();

  // Strictly-interior window / elevated niche holes (never collinear with outer boundary)
  for (const wo of windowOpenings) {
    const hole = new THREE.Path();
    if (wo.archRise > 0.01) {
      const archPts = sampleArchPoints(wo.xStart, wo.xEnd, wo.yTop, wo.archRise, 18);
      hole.moveTo(wo.xStart, wo.yBottom);
      hole.lineTo(wo.xEnd, wo.yBottom);
      for (let i = archPts.length - 1; i >= 0; i--) {
        hole.lineTo(archPts[i][0], archPts[i][1]);
      }
    } else {
      hole.moveTo(wo.xStart, wo.yBottom);
      hole.lineTo(wo.xEnd, wo.yBottom);
      hole.lineTo(wo.xEnd, wo.yTop);
      hole.lineTo(wo.xStart, wo.yTop);
    }
    hole.closePath();
    shape.holes.push(hole);
  }

  return shape;
}

const ALWAYS_PASSABLE_STYLES = new Set([
  'white_catflap_open',
  'solid_white_open_west',
  'solid_white_open_south',
  'black_string_curtain',
  'string_curtain',
  'pvc_strip_curtain',
  'frameless_passage'
]);

/**
 * Determine whether an opening is modeled/configured as always-passable by default
 * (e.g. passages, curtains, frameless openings, or open-modeled doors).
 */
export function isOpeningAlwaysPassable(op, opType, style, desc) {
  if (!op && !desc) return true;
  if (op?.alwaysPassable === true || desc?.leafA?.alwaysPassable === true) return true;
  if (opType === 'passage' || desc?.frameless === true) return true;
  if (desc?.curtain) return true;
  if (ALWAYS_PASSABLE_STYLES.has(style)) return true;
  if (typeof style === 'string' && /_open(?:_|$)/i.test(style)) return true;
  const angle = desc?.leafA?.openAngle ?? desc?.openAngle ?? op?.openAngle ?? 0;
  if (Math.abs(angle) > 0.25) return true;
  return false;
}

/**
 * Smoothly toggle a hinge-pivoted door group between closed (baseAngle) and open (openAngle).
 * Updates `doorPivotGroup.userData.interactiveDoor.isOpen` immediately and animates `rotation.y`.
 */
export function animateDoorToggle(doorPivotGroup, targetOpen, options = {}) {
  const meta = doorPivotGroup?.userData?.interactiveDoor;
  if (!meta) return false;

  const nextOpen = typeof targetOpen === 'boolean' ? targetOpen : !meta.isOpen;
  meta.isOpen = nextOpen;

  const baseAngle = Number.isFinite(meta.baseAngle) ? meta.baseAngle : 0;
  const openAngle = Number.isFinite(meta.openAngle) ? meta.openAngle : Math.PI * 0.5;
  const targetAngle = nextOpen ? openAngle : baseAngle;
  meta.targetAngle = targetAngle;

  if (meta._rafId && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(meta._rafId);
    meta._rafId = null;
  }

  const durationMs = options.immediate ? 0 : (options.durationMs ?? 220);
  if (durationMs <= 0 || typeof requestAnimationFrame !== 'function') {
    doorPivotGroup.rotation.y = targetAngle;
    options.onFrame?.(doorPivotGroup, nextOpen);
    options.onComplete?.(doorPivotGroup, nextOpen);
    return nextOpen;
  }

  const startAngle = doorPivotGroup.rotation.y;
  const startTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const step = now => {
    const tNow = typeof now === 'number' ? now : (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const rawT = Math.min(1, Math.max(0, (tNow - startTime) / durationMs));
    const ease = 1 - Math.pow(1 - rawT, 3);
    doorPivotGroup.rotation.y = startAngle + (targetAngle - startAngle) * ease;
    options.onFrame?.(doorPivotGroup, nextOpen);
    if (rawT < 1) {
      meta._rafId = requestAnimationFrame(step);
    } else {
      meta._rafId = null;
      doorPivotGroup.rotation.y = targetAngle;
      options.onComplete?.(doorPivotGroup, nextOpen);
    }
  };
  meta._rafId = requestAnimationFrame(step);
  return nextOpen;
}

function openingSignature(op, house, preset) {
  const type = resolveOpeningType(op, preset);
  const style = resolveOpeningStyle(op, house, preset);
  const dims = resolveOpeningDims(op, preset);
  const desc = resolveOpeningDescriptor(op, house, preset);
  return JSON.stringify({ id: op.id, type, style, dims, desc });
}

function computeWallPresetScope(wall, house, preset, comparePreset, presetSide, explicitScope) {
  if (explicitScope === 'A' || explicitScope === 'B' || explicitScope === 'both') {
    return explicitScope;
  }
  if (!comparePreset || comparePreset === preset) {
    return comparePreset ? 'both' : null;
  }
  const activeA = !wall.presetOnly || wall.presetOnly === preset;
  const activeB = !wall.presetOnly || wall.presetOnly === comparePreset;
  if (activeA !== activeB) {
    return activeA ? (presetSide === 'B' ? 'B' : 'A') : 'B';
  }
  if (isWallRemovedInPreset(wall, preset) !== isWallRemovedInPreset(wall, comparePreset)) {
    return presetSide === 'B' ? 'B' : 'A';
  }
  const matsA = resolveWallMaterials(wall, house, preset);
  const matsB = resolveWallMaterials(wall, house, comparePreset);
  if (matsA.matA !== matsB.matA || matsA.matB !== matsB.matB) {
    return presetSide === 'B' ? 'B' : 'A';
  }
  const opsA = (wall.openings || []).filter(o => isOpeningActiveInPreset(o, preset));
  const opsB = (wall.openings || []).filter(o => isOpeningActiveInPreset(o, comparePreset));
  if (opsA.length !== opsB.length) {
    return presetSide === 'B' ? 'B' : 'A';
  }
  for (let i = 0; i < opsA.length; i++) {
    if (openingSignature(opsA[i], house, preset) !== openingSignature(opsB[i], house, comparePreset)) {
      return presetSide === 'B' ? 'B' : 'A';
    }
  }
  const nichesA = (wall.niches || []).filter(n => !n.presetOnly || n.presetOnly === preset);
  const nichesB = (wall.niches || []).filter(n => !n.presetOnly || n.presetOnly === comparePreset);
  if (nichesA.length !== nichesB.length || nichesA.some((n, i) => n.id !== nichesB[i]?.id)) {
    return presetSide === 'B' ? 'B' : 'A';
  }
  return 'both';
}

function getOpeningArchRise(op, style, desc) {
  if (desc?.archRise > 0.01) return desc.archRise;
  if (op.archRise !== undefined) return op.archRise;
  if (style === 'arched_grey_panel' || style === 'arched_white') return 0.16;
  return 0;
}

function createDoorPivot({ wallId, openingId, parentOpeningId, hingeX, hingeZ, hingeSide, initialAngle, alwaysPassable, isOpen: explicitOpen }) {
  const pivot = new THREE.Group();
  const defaultOpenAngle = hingeSide === 'right' ? Math.PI * 0.5 : -Math.PI * 0.5;
  const hasInitialAngle = Math.abs(initialAngle || 0) > 0.05;
  const isAlways = Boolean(alwaysPassable);
  const isOpen = explicitOpen !== undefined ? Boolean(explicitOpen) : (isAlways || hasInitialAngle);
  const effectiveAngle = hasInitialAngle ? initialAngle : (isOpen && !isAlways ? defaultOpenAngle : 0);
  pivot.position.set(hingeX, 0, hingeZ);
  pivot.rotation.y = effectiveAngle;
  pivot.userData.isInteractiveDoor = true;
  pivot.userData.interactiveDoor = {
    wallId,
    openingId,
    parentOpeningId: parentOpeningId || openingId,
    baseAngle: 0,
    openAngle: hasInitialAngle ? initialAngle : defaultOpenAngle,
    isOpen,
    alwaysPassable: isAlways
  };
  return pivot;
}

function addChildToPivot(pivot, mesh, worldX, worldY, worldZ, hingeX, hingeZ) {
  mesh.position.set(worldX - hingeX, worldY, worldZ - hingeZ);
  pivot.add(mesh);
}

/**
 * Build a dual half-thickness ExtrudeGeometry wall with zero z-fighting,
 * metric world UVs, automatic interior baseboards, floor/ceiling AO strips,
 * exterior window sky-bounce, composable opening descriptors, hinge-pivoted
 * interactive doors, recessed wall niches, and passable collision segments.
 *
 * Orientation convention (alpha = -atan2(dz, dx)):
 *   local +X = tangent from (x1,z1) -> (x2,z2)
 *   local -Z (meshA, [-halfT, 0]) = Side A normal (+uz, -ux)
 *   local +Z (meshB, [0, +halfT]) = Side B normal (-uz, +ux)
 */
export function buildWallMesh(wall, floorData, context) {
  const { house, preset, selectedWallId, wallHitMeshes, collisionSegments } = context;

  let roomMap = context._roomMap;
  if (!roomMap && house?.floors) {
    roomMap = Object.create(null);
    for (const f of house.floors) {
      for (const r of f.rooms || []) {
        roomMap[r.id] = r;
      }
    }
    context._roomMap = roomMap;
  }

  const group = new THREE.Group();
  const dx = wall.x2 - wall.x1;
  const dz = wall.z2 - wall.z1;
  const len = Math.hypot(dx, dz);
  if (len < 0.05) return group;

  // Tiny 2mm height offset for N-S walls eliminates corner top-cap z-fighting in 3D dollhouse mode
  const isNorthSouth = Math.abs(dz) > Math.abs(dx);
  const wallScOv =
    preset && wall.presetOverrides && Object.hasOwn(wall.presetOverrides, preset)
      ? wall.presetOverrides[preset]
      : null;
  const baseH = wallScOv?.height ?? wall.height ?? floorData.ceilingHeight;
  const h = baseH - (isNorthSouth ? 0.002 : 0);
  const y0 = wall.unitElevation ?? floorData.elevation;
  const thickness = wall.thickness || 0.14;
  const halfT = thickness / 2;
  const angle = Math.atan2(dz, dx);

  const openings = (wall.openings || []).filter(op => isOpeningActiveInPreset(op, preset));
  const niches = (wall.niches || []).filter(n => !n.presetOnly || n.presetOnly === preset);

  // Separate floor-level openings (doors & passages) from elevated openings (windows)
  const floorOpenings = [];
  const windowOpenings = [];
  const openingEntries = [];

  for (const op of openings) {
    const opType = resolveOpeningType(op, preset);
    const dims = resolveOpeningDims(op, preset);
    const style = resolveOpeningStyle(op, house, preset);
    const desc = resolveOpeningDescriptor(op, house, preset);
    const xStart = Math.max(0.03, Math.min(len - 0.1, dims.offset));
    const rawEnd = xStart + dims.width;
    const xEnd = rawEnd >= len - 0.04 ? len : Math.min(len - 0.03, rawEnd);
    const yBottom = opType === 'window' ? Math.max(0.05, dims.sill ?? 0.85) : 0.0;
    const yTop = Math.min(h - 0.05, yBottom + dims.height);
    if (xEnd - xStart <= 0.08 || yTop - yBottom <= 0.1) continue;

    const archRise = getOpeningArchRise(op, style, desc);
    const alwaysPassable = isOpeningAlwaysPassable(op, opType, style, desc);
    const isOpen = alwaysPassable || Boolean(op.isOpen ?? desc.isOpen) || Math.abs(desc.leafA?.openAngle ?? desc.openAngle ?? 0) > 0.25;
    if (yBottom <= 0.02) {
      floorOpenings.push({ xStart, xEnd, yTop, archRise });
    } else {
      windowOpenings.push({ xStart, xEnd, yBottom, yTop, archRise });
    }
    openingEntries.push({
      op,
      opType,
      dims,
      style,
      desc,
      xStart,
      xEnd,
      yBottom,
      yTop,
      archRise,
      alwaysPassable,
      isOpen
    });
  }

  // Per-side recessed niches carve only Side A or Side B half-slab, leaving opposite side solid
  const floorA = [...floorOpenings];
  const winA = [...windowOpenings];
  const floorB = [...floorOpenings];
  const winB = [...windowOpenings];
  const nichesA = [];
  const nichesB = [];

  for (const n of niches) {
    const xStart = Math.max(0.03, Math.min(len - 0.1, n.offset));
    const xEnd = Math.min(len - 0.03, xStart + n.width);
    const yBottom = Math.max(0, n.sill ?? 0);
    const yTop = Math.min(h - 0.05, yBottom + n.height);
    if (xEnd - xStart <= 0.08 || yTop - yBottom <= 0.1) continue;
    const entry = { xStart, xEnd, yBottom, yTop, archRise: n.archRise ?? 0 };
    const side = n.side || 'B';
    if (side === 'A') {
      if (yBottom <= 0.02) floorA.push(entry);
      else winA.push(entry);
      nichesA.push(entry);
    } else {
      if (yBottom <= 0.02) floorB.push(entry);
      else winB.push(entry);
      nichesB.push(entry);
    }
  }

  const isSelected = selectedWallId === wall.id && (context.allowSelectionHighlight ?? true);
  const isRemoved = isWallRemovedInPreset(wall, preset);
  const { matA: matAKey, matB: matBKey } = resolveWallMaterials(wall, house, preset);

  const mA = isRemoved
    ? getMaterial('removed_ghost')
    : isSelected
      ? getMaterial('selected_cyan')
      : getMaterial(matAKey);
  const mB = isRemoved
    ? getMaterial('removed_ghost')
    : isSelected
      ? getMaterial('selected_cyan')
      : getMaterial(matBKey);

  const effectiveKeyA = isRemoved ? 'removed_ghost' : isSelected ? 'selected_cyan' : matAKey;
  const effectiveKeyB = isRemoved ? 'removed_ghost' : isSelected ? 'selected_cyan' : matBKey;
  const tileA = getMaterialTileSize(effectiveKeyA);
  const tileB = getMaterialTileSize(effectiveKeyB);
  const sameTile = tileA[0] === tileB[0] && tileA[1] === tileB[1];

  const hasSideSpecificNiches = niches.length > 0;
  const canMergeBothSides = !hasSideSpecificNiches && !isRemoved && !isSelected && mA === mB && sameTile;

  if (canMergeBothSides) {
    const extrudeGeo = new THREE.ExtrudeGeometry(buildSlabShape(len, h, floorA, winA), {
      depth: thickness,
      bevelEnabled: false
    });
    applyWorldMetricUVs(extrudeGeo, tileA);
    const mesh = new THREE.Mesh(extrudeGeo, mA);
    mesh.position.z = -halfT;
    mesh.castShadow = !isRemoved;
    mesh.receiveShadow = !isRemoved;
    mesh.userData.wallId = wall.id;
    group.add(mesh);
    wallHitMeshes.push(mesh);
  } else {
    const extrudeGeoA = new THREE.ExtrudeGeometry(buildSlabShape(len, h, floorA, winA), {
      depth: halfT,
      bevelEnabled: false
    });
    applyWorldMetricUVs(extrudeGeoA, tileA);

    let extrudeGeoB;
    if (hasSideSpecificNiches) {
      extrudeGeoB = new THREE.ExtrudeGeometry(buildSlabShape(len, h, floorB, winB), {
        depth: halfT,
        bevelEnabled: false
      });
      applyWorldMetricUVs(extrudeGeoB, tileB);
    } else if (sameTile) {
      extrudeGeoB = extrudeGeoA;
    } else {
      extrudeGeoB = extrudeGeoA.clone();
      applyWorldMetricUVs(extrudeGeoB, tileB);
    }

    // Side A slab (-halfT to 0 in local Z)
    const meshA = new THREE.Mesh(extrudeGeoA, mA);
    meshA.position.z = -halfT;
    meshA.castShadow = !isRemoved;
    meshA.receiveShadow = !isRemoved;
    meshA.userData.wallId = wall.id;

    // Side B slab (0 to +halfT in local Z)
    const meshB = new THREE.Mesh(extrudeGeoB, mB);
    meshB.position.z = 0;
    meshB.castShadow = !isRemoved;
    meshB.receiveShadow = !isRemoved;
    meshB.userData.wallId = wall.id;

    group.add(meshA, meshB);
    wallHitMeshes.push(meshA, meshB);
  }

  // Back wall plaster finish inside recessed niches so opposite-side finish (e.g. bathroom tile) never shows through
  if (!isRemoved && niches.length > 0) {
    for (const n of niches) {
      const xStart = Math.max(0.03, Math.min(len - 0.1, n.offset));
      const xEnd = Math.min(len - 0.03, xStart + n.width);
      const yBottom = Math.max(0, n.sill ?? 0);
      const yTop = Math.min(h - 0.05, yBottom + n.height);
      if (xEnd - xStart <= 0.08 || yTop - yBottom <= 0.1) continue;
      const side = n.side || 'B';
      const backMatKey = n.backMaterial || (side === 'A' ? effectiveKeyA : effectiveKeyB);
      const backMat = n.backMaterial ? getMaterial(n.backMaterial) : side === 'A' ? mA : mB;
      const backShape =
        (n.archRise ?? 0) > 0.01
          ? makeArchedPanelShape(xStart - 0.004, xEnd + 0.004, yBottom, yTop + 0.004, n.archRise, 18)
          : (() => {
              const s = new THREE.Shape();
              s.moveTo(xStart - 0.004, yBottom);
              s.lineTo(xEnd + 0.004, yBottom);
              s.lineTo(xEnd + 0.004, yTop + 0.004);
              s.lineTo(xStart - 0.004, yTop + 0.004);
              s.closePath();
              return s;
            })();
      const backGeo = new THREE.ExtrudeGeometry(backShape, { depth: 0.006, bevelEnabled: false });
      applyWorldMetricUVs(backGeo, getMaterialTileSize(backMatKey));
      const backMesh = new THREE.Mesh(backGeo, backMat);
      backMesh.position.z = side === 'A' ? -0.008 : 0.002;
      backMesh.receiveShadow = true;
      group.add(backMesh);
    }
  }

  // Automatic interior baseboards (plinten) + floor-wall & ceiling-wall AO strips
  if (!isRemoved && !isSelected) {
    const trimMat = getMaterial('white_trim');
    const aoMat = getAoMaterial();

    const sides = [
      { side: 'A', dir: -1, roomId: wall.sideARoom, matKey: effectiveKeyA, sideNiches: nichesA },
      { side: 'B', dir: 1, roomId: wall.sideBRoom, matKey: effectiveKeyB, sideNiches: nichesB }
    ];

    for (const sInfo of sides) {
      // Skip outdoor faces of exterior walls
      if (wall.exterior && !sInfo.roomId) continue;

      const floorOffset = (sInfo.roomId && roomMap?.[sInfo.roomId]?.floorOffset) || 0;
      if (floorOffset >= h - 0.1) continue;

      const floorCuts = [];
      const ceilCuts = [];
      for (const oe of openingEntries) {
        if (oe.yBottom <= floorOffset + 0.12) {
          floorCuts.push([oe.xStart, oe.xEnd]);
        }
        if (oe.yTop >= h - 0.08) {
          ceilCuts.push([oe.xStart, oe.xEnd]);
        }
      }
      for (const ne of sInfo.sideNiches) {
        if (ne.yBottom <= floorOffset + 0.12) {
          floorCuts.push([ne.xStart, ne.xEnd]);
        }
        if (ne.yTop >= h - 0.08) {
          ceilCuts.push([ne.xStart, ne.xEnd]);
        }
      }

      const floorSpans = subtractIntervals(len, floorCuts);
      const ceilSpans = subtractIntervals(len, ceilCuts);
      const needsBaseboard = !isNonBaseboardMaterial(sInfo.matKey);

      if (needsBaseboard) {
        const bbZ = sInfo.dir * (halfT + BASEBOARD_DEPTH / 2);
        const bbY = floorOffset + BASEBOARD_HEIGHT / 2;
        for (const [segA, segB] of floorSpans) {
          const segLen = segB - segA;
          const bbMesh = new THREE.Mesh(
            new THREE.BoxGeometry(segLen, BASEBOARD_HEIGHT, BASEBOARD_DEPTH),
            trimMat
          );
          bbMesh.position.set((segA + segB) / 2, bbY, bbZ);
          bbMesh.castShadow = false;
          bbMesh.receiveShadow = true;
          bbMesh.userData.isBaseboard = true;
          group.add(bbMesh);
        }
      }

      // Floor-wall AO strip
      const floorAoZ = sInfo.dir * (halfT + (needsBaseboard ? BASEBOARD_DEPTH + 0.0015 : 0.0015));
      const floorAoY = floorOffset + AO_HEIGHT / 2;
      for (const [segA, segB] of floorSpans) {
        const segLen = segB - segA;
        const aoMesh = new THREE.Mesh(new THREE.PlaneGeometry(segLen, AO_HEIGHT), aoMat);
        aoMesh.position.set((segA + segB) / 2, floorAoY, floorAoZ);
        aoMesh.rotation.set(0, sInfo.dir < 0 ? Math.PI : 0, 0);
        aoMesh.castShadow = false;
        aoMesh.receiveShadow = false;
        aoMesh.userData.skipBatch = true;
        group.add(aoMesh);
      }

      // Ceiling-wall AO strip
      const ceilAoZ = sInfo.dir * (halfT + 0.0015);
      const ceilAoY = h - AO_HEIGHT / 2;
      for (const [segA, segB] of ceilSpans) {
        const segLen = segB - segA;
        const aoMesh = new THREE.Mesh(new THREE.PlaneGeometry(segLen, AO_HEIGHT), aoMat);
        aoMesh.position.set((segA + segB) / 2, ceilAoY, ceilAoZ);
        aoMesh.rotation.set(0, sInfo.dir < 0 ? Math.PI : 0, Math.PI);
        aoMesh.castShadow = false;
        aoMesh.receiveShadow = false;
        aoMesh.userData.skipBatch = true;
        group.add(aoMesh);
      }
    }
  }

  if (!isRemoved) {
    const trimMat = getMaterial('white_trim');

    for (const oe of openingEntries) {
      const { op, opType, dims, style, desc } = oe;
      const ow = dims.width;
      const oy = opType === 'window' ? (dims.sill ?? 0.85) : 0;
      const oh = Math.min(dims.height, h - oy - 0.04);
      const cx = dims.offset + ow / 2;
      const frameT = thickness + 0.032;
      const archRise = oe.archRise;
      const scDesc = getOpeningPresetOverride(op, preset)?.descriptor;
      const hasCustomDescriptor = Boolean(
        op.descriptor || (preset !== 'current' && op.desiredDescriptor) || scDesc
      );

      // Frameless passage (Desired renovation): clean plastered drywall opening with NO wooden doorframe or door leaf
      if (desc.frameless) {
        continue;
      }

      // Perimeter casing (skipped for real arched plaster-reveal doors which build their own curved inset frame)
      const jambLift = oy === 0 ? 0.004 : 0;
      const jambH = Math.max(0.1, oh - jambLift);
      const isTrueArchedDoor =
        opType === 'door' &&
        archRise > 0.01 &&
        (desc.leafA?.panelMoldings === 'arched_grey' ||
          desc.leafA?.panelMoldings === 'arched_white' ||
          style === 'arched_grey_panel' ||
          style === 'arched_white');

      if (!isTrueArchedDoor) {
        const topBar = new THREE.Mesh(new THREE.BoxGeometry(ow + 0.08, 0.05, frameT), trimMat);
        topBar.position.set(cx, oy + oh, 0);
        const leftBar = new THREE.Mesh(new THREE.BoxGeometry(0.05, jambH, frameT - 0.004), trimMat);
        leftBar.position.set(dims.offset, oy + jambLift + jambH / 2, 0);
        const rightBar = new THREE.Mesh(new THREE.BoxGeometry(0.05, jambH, frameT - 0.004), trimMat);
        rightBar.position.set(dims.offset + ow, oy + jambLift + jambH / 2, 0);
        group.add(topBar, leftBar, rightBar);
      }

      if (opType === 'window') {
        const isExtWest =
          wall.exterior &&
          (style === 'dutch_street_transom' ||
            style === 'double_casement_white' ||
            desc.blinds?.type === 'black_venetian');
        const isDarkFrame =
          desc.frame?.material === 'dark_metal' ||
          style === 'dark_store_window' ||
          style === 'dark_casement';
        const frameMat = desc.frame?.material && desc.frame.material !== 'white_trim'
          ? getMaterial(desc.frame.material)
          : isDarkFrame
            ? getMaterial('dark_metal')
            : trimMat;
        const sillMat = desc.frame?.sillMaterial
          ? getMaterial(desc.frame.sillMaterial)
          : style === '4pane_oak_sill'
            ? getMaterial('oak_wood')
            : isExtWest || desc.frame?.stoneSill
              ? getMaterial('dark_stone_sill')
              : frameMat;
        const sillH = isExtWest ? 0.075 : 0.04;
        const sill = new THREE.Mesh(
          new THREE.BoxGeometry(ow + 0.12, sillH, frameT + (isExtWest ? 0.11 : 0.08)),
          sillMat
        );
        sill.position.set(cx, oy - (isExtWest ? 0.02 : 0), isExtWest ? 0.025 : 0);
        group.add(sill);

        // Exterior brick soldier-course lintel hint above street windows
        if ((isExtWest || desc.frame?.lintelBrick) && style !== 'dutch_stained_glass') {
          const lintel = new THREE.Mesh(
            new THREE.BoxGeometry(ow + 0.1, 0.14, 0.025),
            getMaterial('dutch_brown_brick')
          );
          lintel.position.set(cx, oy + oh + 0.085, halfT + 0.008);
          group.add(lintel);
        }

        const isFrosted =
          desc.glazing?.type === 'frosted' ||
          (!hasCustomDescriptor && (style === 'frosted_interior' || style === 'frosted_high'));
        const isDarkStore =
          desc.glazing?.type === 'dark_store' ||
          (!hasCustomDescriptor && (style === 'dutch_stained_glass' || style === 'dark_store_window'));
        if (isDarkStore) {
          const darkBack = new THREE.Mesh(
            new THREE.BoxGeometry(ow - 0.05, oh - 0.05, 0.012),
            getMaterial('exterior_window_dark')
          );
          darkBack.position.set(cx, oy + oh / 2, -0.012);
          group.add(darkBack);
        }
        const pane = new THREE.Mesh(
          new THREE.BoxGeometry(ow - 0.04, oh - 0.04, 0.016),
          getMaterial(isFrosted ? 'frosted_glass' : 'glass')
        );
        pane.position.set(cx, oy + oh / 2, isDarkStore ? 0.012 : 0);
        if (style !== 'pass_through_window' && desc.glazing?.type !== 'none') {
          group.add(pane);
        }

        // Subtle cool daylight sky-bounce inside exterior window jamb reveals
        if (wall.exterior && style !== 'pass_through_window' && desc.glazing?.type !== 'none') {
          const interiorDir = wall.sideARoom
            ? -1
            : wall.sideBRoom
              ? 1
              : /brick|ashlar|slats/i.test(matAKey)
                ? 1
                : -1;
          const bouncePlane = new THREE.Mesh(
            new THREE.PlaneGeometry(Math.max(0.05, ow - 0.06), Math.max(0.05, oh - 0.06)),
            getSkyBounceMaterial()
          );
          bouncePlane.position.set(cx, oy + oh / 2, interiorDir * Math.max(0.018, halfT * 0.55));
          bouncePlane.castShadow = false;
          bouncePlane.receiveShadow = false;
          bouncePlane.userData.skipBatch = true;
          group.add(bouncePlane);
        }

        if (desc.glazing?.type === 'stained_kitchen' || (!hasCustomDescriptor && style === 'kitchen_stained_glass')) {
          const transomRatio = desc.glazing?.splitRatio || 0.72;
          const transomY = oy + oh * transomRatio;
          const transH = oh * (1 - transomRatio) - 0.03;
          const lowH = oh * transomRatio;
          const frostH = lowH * 0.48;
          const clearH = Math.max(0.1, lowH - frostH - 0.04);

          pane.visible = false;

          const sgPane = new THREE.Mesh(
            new THREE.BoxGeometry(ow - 0.06, transH, 0.022),
            getMaterial('stained_glass_bright')
          );
          sgPane.position.set(cx, transomY + transH / 2 + 0.015, 0);

          const clearPane = new THREE.Mesh(
            new THREE.BoxGeometry(ow - 0.06, clearH, 0.016),
            getMaterial('glass')
          );
          clearPane.position.set(cx, oy + frostH + 0.02 + clearH / 2, 0);

          const frostPane = new THREE.Mesh(
            new THREE.BoxGeometry(ow - 0.06, frostH, 0.02),
            getMaterial('frosted_glass')
          );
          frostPane.position.set(cx, oy + frostH / 2 + 0.02, 0);

          const transBar = new THREE.Mesh(new THREE.BoxGeometry(ow - 0.02, 0.055, frameT), frameMat);
          transBar.position.set(cx, transomY, 0);
          const mv = new THREE.Mesh(new THREE.BoxGeometry(0.05, lowH, 0.055), frameMat);
          mv.position.set(cx, oy + lowH / 2, 0);
          const frostBar = new THREE.Mesh(new THREE.BoxGeometry(ow - 0.04, 0.032, 0.042), frameMat);
          frostBar.position.set(cx, oy + frostH + 0.02, 0);
          group.add(sgPane, clearPane, frostPane, transBar, mv, frostBar);
        } else if (
          desc.glazing?.type === 'stained_top' ||
          desc.glazing?.type === 'stained_bright' ||
          (!hasCustomDescriptor && style === 'dutch_stained_glass')
        ) {
          const transomRatio = desc.glazing?.splitRatio || 0.72;
          const transomY = oy + oh * transomRatio;
          const transH = oh * (1 - transomRatio) - 0.03;
          const sgPane = new THREE.Mesh(
            new THREE.BoxGeometry(ow - 0.06, transH, 0.014),
            getMaterial(desc.glazing?.type === 'stained_bright' ? 'stained_glass_bright' : 'stained_glass_transom')
          );
          sgPane.position.set(cx, transomY + transH / 2 + 0.015, 0.022);
          const transBar = new THREE.Mesh(new THREE.BoxGeometry(ow - 0.02, 0.055, frameT), frameMat);
          transBar.position.set(cx, transomY, 0);
          const mv = new THREE.Mesh(new THREE.BoxGeometry(0.04, oh - 0.04, 0.055), frameMat);
          mv.position.set(cx, oy + oh / 2, 0.012);
          const lowH = oh * transomRatio;
          const mh1 = new THREE.Mesh(new THREE.BoxGeometry(ow - 0.04, 0.034, 0.046), frameMat);
          mh1.position.set(cx, oy + lowH * 0.34, 0.012);
          const mh2 = new THREE.Mesh(new THREE.BoxGeometry(ow - 0.04, 0.034, 0.046), frameMat);
          mh2.position.set(cx, oy + lowH * 0.67, 0.012);
          group.add(sgPane, transBar, mv, mh1, mh2);
        } else if (style === 'dark_store_window') {
          const fBarT = 0.06;
          const topF = new THREE.Mesh(new THREE.BoxGeometry(ow + 0.04, fBarT, frameT + 0.02), frameMat);
          topF.position.set(cx, oy + oh - 0.02, 0);
          const botF = new THREE.Mesh(new THREE.BoxGeometry(ow + 0.04, fBarT, frameT + 0.02), frameMat);
          botF.position.set(cx, oy + 0.02, 0);
          const lF = new THREE.Mesh(new THREE.BoxGeometry(fBarT, oh, frameT + 0.02), frameMat);
          lF.position.set(cx - ow / 2 + 0.02, oy + oh / 2, 0);
          const rF = new THREE.Mesh(new THREE.BoxGeometry(fBarT, oh, frameT + 0.02), frameMat);
          rF.position.set(cx + ow / 2 - 0.02, oy + oh / 2, 0);
          const midBar = new THREE.Mesh(new THREE.BoxGeometry(ow - 0.02, 0.055, frameT + 0.02), frameMat);
          midBar.position.set(cx, oy + oh * 0.42, 0.008);
          group.add(topF, botF, lF, rF, midBar);
        } else if (style === 'dark_casement') {
          const fBarT = 0.055;
          const topF = new THREE.Mesh(new THREE.BoxGeometry(ow + 0.02, fBarT, frameT + 0.01), frameMat);
          topF.position.set(cx, oy + oh - 0.02, 0);
          const botF = new THREE.Mesh(new THREE.BoxGeometry(ow + 0.02, fBarT, frameT + 0.01), frameMat);
          botF.position.set(cx, oy + 0.02, 0);
          const lF = new THREE.Mesh(new THREE.BoxGeometry(fBarT, oh, frameT + 0.01), frameMat);
          lF.position.set(cx - ow / 2 + 0.02, oy + oh / 2, 0);
          const rF = new THREE.Mesh(new THREE.BoxGeometry(fBarT, oh, frameT + 0.01), frameMat);
          rF.position.set(cx + ow / 2 - 0.02, oy + oh / 2, 0);
          const mv = new THREE.Mesh(new THREE.BoxGeometry(0.045, oh - 0.04, frameT + 0.01), frameMat);
          mv.position.set(cx, oy + oh / 2, 0.005);
          group.add(topF, botF, lF, rF, mv);
        } else if (
          desc.blinds?.type === 'black_venetian' ||
          (!hasCustomDescriptor && (style === 'venetian_black' || style === 'dutch_street_transom'))
        ) {
          const blindMat = getMaterial('black_blind');
          const upperLimit = style === 'dutch_street_transom' ? oh * 0.68 : oh - 0.06;
          const slatMatrices = [];
          for (let s = 0.08; s < upperLimit; s += 0.09) {
            slatMatrices.push(new THREE.Matrix4().makeTranslation(cx, oy + s, -0.03));
          }
          if (slatMatrices.length > 0) {
            const slats = createInstancedGroup(
              new THREE.BoxGeometry(ow - 0.06, 0.028, 0.03),
              blindMat,
              slatMatrices,
              { castShadow: false, receiveShadow: false, name: 'venetian_blind_slats' }
            );
            group.add(slats);
          }
          if (style === 'dutch_street_transom') {
            const transomY = oy + oh * 0.68;
            const transBar = new THREE.Mesh(new THREE.BoxGeometry(ow - 0.02, 0.055, frameT - 0.01), trimMat);
            transBar.position.set(cx, transomY, 0);
            const upperH = oh * 0.32 - 0.04;
            const upperV = new THREE.Mesh(new THREE.BoxGeometry(0.035, Math.max(0.1, upperH), 0.04), trimMat);
            upperV.position.set(cx, transomY + upperH / 2 + 0.02, 0);
            group.add(transBar, upperV);
          }
        } else if (style === '4pane_oak_sill' || style === 'double_casement_white') {
          const mullionV = new THREE.Mesh(new THREE.BoxGeometry(0.04, oh - 0.04, 0.046), trimMat);
          mullionV.position.set(cx, oy + oh / 2, 0);
          group.add(mullionV);
          if (style === '4pane_oak_sill') {
            const mullionH = new THREE.Mesh(new THREE.BoxGeometry(ow - 0.04, 0.04, 0.038), trimMat);
            mullionH.position.set(cx, oy + oh * 0.56, 0);
            group.add(mullionH);
          }
          if (desc.glazing?.type === 'frosted_lower') {
            const frostRatio = Math.max(0.1, Math.min(0.9, desc.glazing.splitRatio || 0.44));
            const frostH = Math.max(0.08, (oh - 0.06) * frostRatio);
            const frostPane = new THREE.Mesh(
              new THREE.BoxGeometry(ow - 0.06, frostH, 0.022),
              getMaterial('frosted_glass')
            );
            frostPane.position.set(cx, oy + 0.03 + frostH / 2, 0);
            group.add(frostPane);
          }
        } else if (style === 'double_casement_white_sash') {
          const mullionV = new THREE.Mesh(new THREE.BoxGeometry(0.06, oh - 0.04, frameT - 0.02), trimMat);
          mullionV.position.set(cx, oy + oh / 2, 0);
          group.add(mullionV);
          const sashW = (ow - 0.1) / 2;
          const sashH = oh - 0.08;
          const sashBar = 0.042;
          const sashD = 0.048;
          [-1, 1].forEach(dir => {
            const scx = cx + dir * (sashW / 2 + 0.03);
            const sTop = new THREE.Mesh(new THREE.BoxGeometry(sashW, sashBar, sashD), trimMat);
            sTop.position.set(scx, oy + oh - 0.04 - sashBar / 2, -0.008);
            const sBot = new THREE.Mesh(new THREE.BoxGeometry(sashW, sashBar, sashD), trimMat);
            sBot.position.set(scx, oy + 0.04 + sashBar / 2, -0.008);
            const sL = new THREE.Mesh(new THREE.BoxGeometry(sashBar, sashH, sashD), trimMat);
            sL.position.set(scx - sashW / 2 + sashBar / 2, oy + oh / 2, -0.008);
            const sR = new THREE.Mesh(new THREE.BoxGeometry(sashBar, sashH, sashD), trimMat);
            sR.position.set(scx + sashW / 2 - sashBar / 2, oy + oh / 2, -0.008);
            group.add(sTop, sBot, sL, sR);
          });
          const latch = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.095, 0.045), getMaterial('chrome'));
          latch.position.set(cx - 0.045, oy + oh * 0.28, -0.042);
          group.add(latch);
        } else if (style === 'white_frosted_french_door') {
          pane.visible = false;
          const stileW = 0.085;
          const topRailH = 0.085;
          const botRailH = 0.1;
          const leafD = 0.052;
          const innerW = Math.max(0.2, ow - stileW * 2);
          const glassBot = oy + botRailH;
          const glassTop = oy + oh - topRailH;
          const glassTotalH = Math.max(0.4, glassTop - glassBot);
          const frostRatio = 0.48;
          const frostH = glassTotalH * frostRatio;
          const clearH = Math.max(0.2, glassTotalH - frostH);

          const stL = new THREE.Mesh(new THREE.BoxGeometry(stileW, oh - 0.02, leafD), trimMat);
          stL.position.set(dims.offset + stileW / 2 + 0.015, oy + oh / 2, -0.008);
          const stR = new THREE.Mesh(new THREE.BoxGeometry(stileW, oh - 0.02, leafD), trimMat);
          stR.position.set(dims.offset + ow - stileW / 2 - 0.015, oy + oh / 2, -0.008);
          const rTop = new THREE.Mesh(new THREE.BoxGeometry(ow - 0.03, topRailH, leafD), trimMat);
          rTop.position.set(cx, oy + oh - topRailH / 2 - 0.01, -0.008);
          const rBot = new THREE.Mesh(new THREE.BoxGeometry(ow - 0.03, botRailH, leafD), trimMat);
          rBot.position.set(cx, oy + botRailH / 2 + 0.01, -0.008);

          const frostPane = new THREE.Mesh(
            new THREE.BoxGeometry(innerW + 0.01, frostH, 0.016),
            getMaterial('frosted_glass')
          );
          frostPane.position.set(cx, glassBot + frostH / 2, -0.006);

          const clearPane = new THREE.Mesh(
            new THREE.BoxGeometry(innerW + 0.01, clearH, 0.014),
            getMaterial('glass')
          );
          clearPane.position.set(cx, glassBot + frostH + clearH / 2, -0.006);

          const handlePlate = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.14, 0.016), trimMat);
          handlePlate.position.set(dims.offset + ow - 0.062, oy + 0.96, -0.04);
          const handleLever = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.02, 0.055), trimMat);
          handleLever.position.set(dims.offset + ow - 0.095, oy + 0.98, -0.062);

          group.add(stL, stR, rTop, rBot, frostPane, clearPane, handlePlate, handleLever);
        } else if (desc.blinds?.type === 'cream_roller' || (!hasCustomDescriptor && style === 'roller_blind_cream')) {
          const blindMat = getMaterial('cream_roller_blind');
          const chromeMat = getMaterial('chrome');
          const mullionV = new THREE.Mesh(new THREE.BoxGeometry(0.038, oh - 0.04, 0.036), trimMat);
          mullionV.position.set(cx, oy + oh / 2, -0.015);
          const blindZ = halfT - 0.018;
          const rollerTube = new THREE.Mesh(
            new THREE.CylinderGeometry(0.022, 0.022, ow - 0.02, 14),
            trimMat
          );
          rollerTube.rotation.z = Math.PI / 2;
          rollerTube.position.set(cx, oy + oh - 0.025, blindZ + 0.016);
          [-1, 1].forEach(dir => {
            const br = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.042, 0.038), chromeMat);
            br.position.set(cx + dir * (ow / 2 - 0.012), oy + oh - 0.025, blindZ + 0.012);
            group.add(br);
          });
          const blindH = Math.max(0.18, oh - 0.075);
          const blindSheet = new THREE.Mesh(
            new THREE.BoxGeometry(ow - 0.09, blindH, 0.01),
            blindMat
          );
          blindSheet.position.set(cx, oy + 0.045 + blindH / 2, blindZ + 0.008);
          const hemBar = new THREE.Mesh(new THREE.BoxGeometry(ow - 0.088, 0.022, 0.016), trimMat);
          hemBar.position.set(cx, oy + 0.045, blindZ + 0.01);
          const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, oh * 0.92, 6), trimMat);
          chain.position.set(dims.offset + 0.032, oy + oh * 0.45, blindZ + 0.016);
          group.add(mullionV, rollerTube, blindSheet, hemBar, chain);
        } else if (desc.blinds?.type === 'anthracite_screen' || (!hasCustomDescriptor && style === 'anthracite_screen_casement')) {
          const anthMat = getMaterial('dark_metal');
          const scrMat = getMaterial('anthracite_screen');
          const frameD = frameT + 0.01;
          const border = 0.055;
          const sTop = new THREE.Mesh(new THREE.BoxGeometry(ow - 0.02, border, frameD), anthMat);
          sTop.position.set(cx, oy + oh - border / 2 - 0.01, 0.012);
          const sBot = new THREE.Mesh(new THREE.BoxGeometry(ow - 0.02, border, frameD), anthMat);
          sBot.position.set(cx, oy + border / 2 + 0.01, 0.012);
          const sL = new THREE.Mesh(new THREE.BoxGeometry(border, oh - 0.02, frameD), anthMat);
          sL.position.set(cx - ow / 2 + border / 2 + 0.01, oy + oh / 2, 0.012);
          const sR = new THREE.Mesh(new THREE.BoxGeometry(border, oh - 0.02, frameD), anthMat);
          sR.position.set(cx + ow / 2 - border / 2 - 0.01, oy + oh / 2, 0.012);
          const sMid = new THREE.Mesh(new THREE.BoxGeometry(0.085, oh - 0.04, frameD + 0.008), anthMat);
          sMid.position.set(cx, oy + oh / 2, 0.016);
          const screenL = new THREE.Mesh(
            new THREE.BoxGeometry((ow - 0.2) / 2, oh - 0.14, 0.014),
            scrMat
          );
          screenL.position.set(cx - ow / 4 + 0.01, oy + oh / 2, 0.022);
          const screenR = new THREE.Mesh(
            new THREE.BoxGeometry((ow - 0.2) / 2, oh - 0.14, 0.014),
            scrMat
          );
          screenR.position.set(cx + ow / 4 - 0.01, oy + oh / 2, 0.022);
          group.add(sTop, sBot, sL, sR, sMid, screenL, screenR);
        } else if (!hasCustomDescriptor && style === 'bar_terrace_doors') {
          const woodMat = getMaterial('dark_espresso_wood');
          const frameD = frameT + 0.012;
          const bTop = new THREE.Mesh(new THREE.BoxGeometry(ow + 0.04, 0.075, frameD), woodMat);
          bTop.position.set(cx, oy + oh - 0.02, 0);
          const bBot = new THREE.Mesh(new THREE.BoxGeometry(ow + 0.04, 0.09, frameD), woodMat);
          bBot.position.set(cx, oy + 0.03, 0);
          const bL = new THREE.Mesh(new THREE.BoxGeometry(0.08, oh, frameD), woodMat);
          bL.position.set(cx - ow / 2 + 0.03, oy + oh / 2, 0);
          const bR = new THREE.Mesh(new THREE.BoxGeometry(0.08, oh, frameD), woodMat);
          bR.position.set(cx + ow / 2 - 0.03, oy + oh / 2, 0);
          const bMid = new THREE.Mesh(new THREE.BoxGeometry(0.095, oh - 0.04, frameD + 0.008), woodMat);
          bMid.position.set(cx, oy + oh / 2, 0);
          const frostH = oh * 0.44;
          const frostPane = new THREE.Mesh(
            new THREE.BoxGeometry(ow - 0.12, frostH, 0.022),
            getMaterial('frosted_glass')
          );
          frostPane.position.set(cx, oy + 0.08 + frostH / 2, 0);
          group.add(bTop, bBot, bL, bR, bMid, frostPane);
        } else if (desc.glazing?.type === 'frosted_lower') {
          const frostH = oh * (desc.glazing.splitRatio || 0.44);
          const frostPane = new THREE.Mesh(
            new THREE.BoxGeometry(ow - 0.06, frostH, 0.022),
            getMaterial('frosted_glass')
          );
          frostPane.position.set(cx, oy + frostH / 2 + 0.02, 0);
          group.add(frostPane);
        } else if (desc.muntins) {
          const munMat = getMaterial(desc.muntins.material || 'white_trim');
          const cols = Math.max(1, Math.min(8, Math.floor(desc.muntins.cols || 1)));
          const rows = Math.max(1, Math.min(8, Math.floor(desc.muntins.rows || 1)));
          for (let c = 1; c < cols; c++) {
            const mx = dims.offset + (ow * c) / cols;
            const mv = new THREE.Mesh(new THREE.BoxGeometry(0.04, oh - 0.04, 0.046), munMat);
            mv.position.set(mx, oy + oh / 2, 0);
            group.add(mv);
          }
          for (let r = 1; r < rows; r++) {
            const my = oy + (oh * r) / rows;
            const mh = new THREE.Mesh(new THREE.BoxGeometry(ow - 0.04, 0.04, 0.038), munMat);
            mh.position.set(cx, my, 0);
            group.add(mh);
          }
        }
      } else if (opType === 'door') {
        const leafLift = 0.01;
        const leafH = Math.max(0.2, oh - leafLift - 0.02);
        const leafY = leafLift + leafH / 2;

        const hingeSide = desc.leafA?.hingeSide || (desc.handleSide === 'left' ? 'right' : 'left');
        const initialAngle = desc.leafA?.openAngle ?? desc.openAngle ?? 0;
        const hingeX = hingeSide === 'right' ? dims.offset + ow - 0.02 : dims.offset + 0.02;
        const hingeZ =
          desc.leafA?.hingeZ === 'front'
            ? halfT
            : typeof desc.leafA?.hingeZ === 'number'
              ? desc.leafA.hingeZ
              : 0;

        if (!hasCustomDescriptor && style === 'frosted_glass_with_bovenkast') {
          const pivot = createDoorPivot({
            wallId: wall.id,
            openingId: op.id,
            hingeX,
            hingeZ,
            hingeSide,
            initialAngle,
            alwaysPassable: desc.leafA?.alwaysPassable
          });
          const lowerH = leafH * 0.38;
          const lower = new THREE.Mesh(new THREE.BoxGeometry(ow - 0.04, lowerH, 0.04), trimMat);
          addChildToPivot(pivot, lower, cx, leafLift + lowerH / 2, 0, hingeX, hingeZ);
          const upperH = leafH * 0.58;
          const upper = new THREE.Mesh(
            new THREE.BoxGeometry(ow - 0.08, upperH, 0.02),
            getMaterial('frosted_glass')
          );
          addChildToPivot(pivot, upper, cx, leafLift + lowerH + upperH / 2, 0, hingeX, hingeZ);
          group.add(pivot);

          // Fixed 2-door white overhead cupboard (bovenkast) on 1.02 hallway side
          const bk = desc.bovenkast || { height: 0.64, depth: 0.24, doors: 2 };
          const bovenH = Math.min(bk.height, Math.max(0.24, h - oh - 0.03));
          const bovenY = oh + bovenH / 2 + 0.025;
          const boven = new THREE.Mesh(new THREE.BoxGeometry(ow + 0.06, bovenH, bk.depth), trimMat);
          boven.position.set(cx, bovenY, 0.08);
          const seam = new THREE.Mesh(new THREE.BoxGeometry(0.014, bovenH - 0.06, 0.016), getMaterial('dark_metal'));
          seam.position.set(cx, bovenY, 0.205);
          group.add(boven, seam);
        } else if (!hasCustomDescriptor && style === 'french_8pane_glass') {
          const pivot = createDoorPivot({
            wallId: wall.id,
            openingId: op.id,
            hingeX,
            hingeZ,
            hingeSide,
            initialAngle,
            alwaysPassable: desc.leafA?.alwaysPassable
          });
          const pane = new THREE.Mesh(
            new THREE.BoxGeometry(ow - 0.05, leafH, 0.024),
            getMaterial('glass')
          );
          addChildToPivot(pivot, pane, cx, leafY, 0, hingeX, hingeZ);
          const mv = new THREE.Mesh(new THREE.BoxGeometry(0.04, leafH, 0.048), trimMat);
          addChildToPivot(pivot, mv, cx, leafY, 0, hingeX, hingeZ);
          for (let k = 1; k <= 3; k++) {
            const mh = new THREE.Mesh(new THREE.BoxGeometry(ow - 0.04, 0.035, 0.038), trimMat);
            addChildToPivot(pivot, mh, cx, leafLift + leafH * (k / 4), 0, hingeX, hingeZ);
          }
          group.add(pivot);
        } else if (style === 'front_transom') {
          const doorMat = getMaterial(desc.leafA?.material || 'front_door_green');
          const ironMat = getMaterial('dark_metal');
          const doorH = Math.min(2.0, oh - 0.35);

          // Fixed transom bar & upper glass remain mounted to the wall frame
          const bar = new THREE.Mesh(new THREE.BoxGeometry(ow + 0.02, 0.055, frameT), doorMat);
          bar.position.set(cx, doorH, 0);
          const transomH = Math.max(0.24, oh - doorH - 0.05);
          const transom = new THREE.Mesh(
            new THREE.BoxGeometry(ow - 0.06, transomH, 0.02),
            getMaterial('glass')
          );
          transom.position.set(cx, doorH + 0.03 + transomH / 2, 0);
          const transomV = new THREE.Mesh(
            new THREE.BoxGeometry(0.032, transomH, 0.045),
            doorMat
          );
          transomV.position.set(cx, doorH + 0.03 + transomH / 2, 0);
          group.add(bar, transom, transomV);

          const pivot = createDoorPivot({
            wallId: wall.id,
            openingId: op.id,
            hingeX,
            hingeZ,
            hingeSide,
            initialAngle,
            alwaysPassable: desc.leafA?.alwaysPassable
          });
          const leaf = new THREE.Mesh(
            new THREE.BoxGeometry(ow - 0.04, doorH - leafLift, 0.055),
            doorMat
          );
          addChildToPivot(pivot, leaf, cx, leafLift + (doorH - leafLift) / 2, 0.01, hingeX, hingeZ);
          const grilleY = leafLift + (doorH - leafLift) * 0.56;
          const diagLen = Math.min(ow - 0.18, 0.84);
          const d1 = new THREE.Mesh(new THREE.BoxGeometry(0.02, diagLen, 0.022), ironMat);
          addChildToPivot(pivot, d1, cx, grilleY, 0.045, hingeX, hingeZ);
          d1.rotation.z = 0.64;
          const d2 = new THREE.Mesh(new THREE.BoxGeometry(0.02, diagLen, 0.022), ironMat);
          addChildToPivot(pivot, d2, cx, grilleY, 0.045, hingeX, hingeZ);
          d2.rotation.z = -0.64;
          const rosette = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.024, 12), ironMat);
          rosette.rotation.x = Math.PI / 2;
          addChildToPivot(pivot, rosette, cx, grilleY, 0.048, hingeX, hingeZ);
          const handle = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.022, 0.055), getMaterial('chrome'));
          addChildToPivot(pivot, handle, cx + ow * 0.32, 1.02, 0.055, hingeX, hingeZ);
          group.add(pivot);
        } else if (!hasCustomDescriptor && (style === 'navy_blue_interior' || style === 'navy_paneled')) {
          const pivot = createDoorPivot({
            wallId: wall.id,
            openingId: op.id,
            hingeX,
            hingeZ,
            hingeSide,
            initialAngle,
            alwaysPassable: desc.leafA?.alwaysPassable
          });
          const whiteHalf = new THREE.Mesh(new THREE.BoxGeometry(ow - 0.04, leafH, 0.022), trimMat);
          const navyHalf = new THREE.Mesh(
            new THREE.BoxGeometry(ow - 0.04, leafH, 0.022),
            getMaterial(desc.leafA?.backMaterial || 'navy_accent_wall')
          );
          addChildToPivot(pivot, whiteHalf, cx, leafY, -0.012, hingeX, hingeZ);
          addChildToPivot(pivot, navyHalf, cx, leafY, 0.012, hingeX, hingeZ);
          group.add(pivot);
        } else if (!hasCustomDescriptor && (style === 'solid_white_open_west' || style === 'solid_white_open_south')) {
          const pivot = createDoorPivot({
            wallId: wall.id,
            openingId: op.id,
            hingeX: dims.offset + 0.02,
            hingeZ: halfT,
            hingeSide: 'left',
            initialAngle,
            alwaysPassable: true
          });
          const lw = ow - 0.04;
          const leaf = new THREE.Mesh(new THREE.BoxGeometry(lw, leafH, 0.04), trimMat);
          leaf.position.set(lw / 2, leafY, 0);
          const handle = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.024, 0.085), getMaterial('chrome'));
          handle.position.set(lw - 0.1, 1.02, 0);
          pivot.add(leaf, handle);
          group.add(pivot);
        } else if (!hasCustomDescriptor && style === 'white_catflap_open') {
          const pivot = createDoorPivot({
            wallId: wall.id,
            openingId: op.id,
            hingeX: dims.offset + 0.02,
            hingeZ: 0,
            hingeSide: 'left',
            initialAngle,
            alwaysPassable: true
          });
          const lw = ow - 0.04;
          const leaf = new THREE.Mesh(new THREE.BoxGeometry(lw, leafH, 0.04), trimMat);
          leaf.position.set(lw / 2, leafY, 0);
          const flap = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.22, 0.055), getMaterial('dark_metal'));
          flap.position.set(lw / 2, 0.24, 0);
          const handle = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.025, 0.08), getMaterial('chrome'));
          handle.position.set(lw - 0.1, 1.02, 0);
          pivot.add(leaf, flap, handle);
          group.add(pivot);
        } else if (!hasCustomDescriptor && style === 'solid_white_catflap') {
          const pivot = createDoorPivot({
            wallId: wall.id,
            openingId: op.id,
            hingeX,
            hingeZ,
            hingeSide,
            initialAngle,
            alwaysPassable: desc.leafA?.alwaysPassable
          });
          const threshY = op.thresholdY ?? 0;
          const doorBot = leafLift + threshY;
          const effLeafH = Math.max(0.6, oh - doorBot - 0.02);
          const effLeafY = doorBot + effLeafH / 2;
          const leaf = new THREE.Mesh(new THREE.BoxGeometry(ow - 0.04, effLeafH, 0.042), trimMat);
          addChildToPivot(pivot, leaf, cx, effLeafY, 0, hingeX, hingeZ);
          const flap = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.22, 0.062), getMaterial('dark_metal'));
          addChildToPivot(pivot, flap, cx, doorBot + 0.24, 0, hingeX, hingeZ);
          const handle = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.025, 0.085), getMaterial('chrome'));
          addChildToPivot(pivot, handle, dims.offset + 0.14, doorBot + 1.02, 0, hingeX, hingeZ);
          group.add(pivot);
        } else if (style === 'white_catflap') {
          const greenMat = getMaterial('green_door_trim');
          // Fixed green outer perimeter frame on 1.05b outdoor side (-Z)
          const gTop = new THREE.Mesh(new THREE.BoxGeometry(ow + 0.08, 0.055, 0.04), greenMat);
          gTop.position.set(cx, oy + oh, -halfT - 0.002);
          const gLeft = new THREE.Mesh(new THREE.BoxGeometry(0.055, jambH, 0.04), greenMat);
          gLeft.position.set(dims.offset, oy + jambLift + jambH / 2, -halfT - 0.002);
          const gRight = new THREE.Mesh(new THREE.BoxGeometry(0.055, jambH, 0.04), greenMat);
          gRight.position.set(dims.offset + ow, oy + jambLift + jambH / 2, -halfT - 0.002);
          group.add(gTop, gLeft, gRight);

          const pivot = createDoorPivot({
            wallId: wall.id,
            openingId: op.id,
            hingeX,
            hingeZ,
            hingeSide,
            initialAngle,
            alwaysPassable: desc.leafA?.alwaysPassable
          });
          const threshY = op.thresholdY ?? 0;
          const doorBot = leafLift + threshY;
          const effLeafH = Math.max(0.6, oh - doorBot - 0.02);
          const effLeafY = doorBot + effLeafH / 2;
          const lowerH = 0.56;
          const lw = ow - 0.04;
          const lowerW = new THREE.Mesh(new THREE.BoxGeometry(lw, lowerH, 0.026), trimMat);
          addChildToPivot(pivot, lowerW, cx, doorBot + lowerH / 2, 0.015, hingeX, hingeZ);
          const lowerG = new THREE.Mesh(new THREE.BoxGeometry(lw, lowerH, 0.026), greenMat);
          addChildToPivot(pivot, lowerG, cx, doorBot + lowerH / 2, -0.015, hingeX, hingeZ);
          const flap = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.22, 0.068), getMaterial('dark_metal'));
          addChildToPivot(pivot, flap, cx, doorBot + 0.23, 0, hingeX, hingeZ);

          const glassBot = doorBot + lowerH;
          const glassTop = doorBot + effLeafH - 0.08;
          const glassH = Math.max(0.3, glassTop - glassBot);
          const glassY = glassBot + glassH / 2;
          const pane = new THREE.Mesh(new THREE.BoxGeometry(lw - 0.14, glassH, 0.016), getMaterial('glass'));
          addChildToPivot(pivot, pane, cx, glassY, 0, hingeX, hingeZ);

          [
            [dims.offset + 0.055, effLeafY, 0.075, effLeafH],
            [dims.offset + ow - 0.055, effLeafY, 0.075, effLeafH],
            [cx, doorBot + effLeafH - 0.04, lw, 0.08]
          ].forEach(([px, py, pw, ph]) => {
            const sw = new THREE.Mesh(new THREE.BoxGeometry(pw, ph, 0.026), trimMat);
            addChildToPivot(pivot, sw, px, py, 0.015, hingeX, hingeZ);
            const sg = new THREE.Mesh(new THREE.BoxGeometry(pw, ph, 0.026), greenMat);
            addChildToPivot(pivot, sg, px, py, -0.015, hingeX, hingeZ);
          });
          const handle = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.025, 0.09), getMaterial('chrome'));
          addChildToPivot(pivot, handle, dims.offset + ow - 0.1, doorBot + 0.96, 0, hingeX, hingeZ);
          group.add(pivot);
        } else if (style === 'terrace_green_glass_door') {
          const greenMat = getMaterial('front_door_green');
          const chromeMat = getMaterial('chrome');
          const darkMat = getMaterial('dark_metal');
          const gTop = new THREE.Mesh(new THREE.BoxGeometry(ow + 0.1, 0.065, frameT + 0.016), greenMat);
          gTop.position.set(cx, oy + oh, 0);
          const gLeft = new THREE.Mesh(new THREE.BoxGeometry(0.065, jambH + 0.02, frameT + 0.016), greenMat);
          gLeft.position.set(dims.offset, oy + jambLift + jambH / 2, 0);
          const gRight = new THREE.Mesh(new THREE.BoxGeometry(0.065, jambH + 0.02, frameT + 0.016), greenMat);
          gRight.position.set(dims.offset + ow, oy + jambLift + jambH / 2, 0);
          group.add(gTop, gLeft, gRight);

          const pivot = createDoorPivot({
            wallId: wall.id,
            openingId: op.id,
            hingeX,
            hingeZ,
            hingeSide,
            initialAngle,
            alwaysPassable: desc.leafA?.alwaysPassable
          });
          const lw = ow - 0.04;
          const lowerH = leafH * 0.28;
          const lowerPanel = new THREE.Mesh(new THREE.BoxGeometry(lw, lowerH, 0.046), greenMat);
          addChildToPivot(pivot, lowerPanel, cx, leafLift + lowerH / 2, 0, hingeX, hingeZ);
          for (let i = 0; i < 3; i++) {
            const sy = leafLift + lowerH * (0.24 + i * 0.26);
            const slat = new THREE.Mesh(new THREE.BoxGeometry(lw - 0.14, 0.036, 0.062), greenMat);
            addChildToPivot(pivot, slat, cx, sy, 0, hingeX, hingeZ);
            const groove = new THREE.Mesh(new THREE.BoxGeometry(lw - 0.16, 0.012, 0.064), darkMat);
            addChildToPivot(pivot, groove, cx, sy - 0.024, 0, hingeX, hingeZ);
          }
          const glassBot = leafLift + lowerH;
          const glassH = Math.max(0.5, leafH - lowerH - 0.1);
          const glassY = glassBot + glassH / 2;
          const stileW = 0.095;
          const stL = new THREE.Mesh(new THREE.BoxGeometry(stileW, leafH - lowerH, 0.048), greenMat);
          addChildToPivot(pivot, stL, cx - lw / 2 + stileW / 2, glassBot + (leafH - lowerH) / 2, 0, hingeX, hingeZ);
          const stR = new THREE.Mesh(new THREE.BoxGeometry(stileW, leafH - lowerH, 0.048), greenMat);
          addChildToPivot(pivot, stR, cx + lw / 2 - stileW / 2, glassBot + (leafH - lowerH) / 2, 0, hingeX, hingeZ);
          const rTop = new THREE.Mesh(new THREE.BoxGeometry(lw, 0.1, 0.048), greenMat);
          addChildToPivot(pivot, rTop, cx, leafLift + leafH - 0.05, 0, hingeX, hingeZ);
          const pane = new THREE.Mesh(
            new THREE.BoxGeometry(lw - stileW * 2 + 0.01, glassH + 0.02, 0.016),
            getMaterial('glass')
          );
          addChildToPivot(pivot, pane, cx, glassY, 0, hingeX, hingeZ);
          const lockPlate = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.18, 0.062), chromeMat);
          addChildToPivot(pivot, lockPlate, dims.offset + 0.09, 1.0, 0, hingeX, hingeZ);
          const handle = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.024, 0.1), chromeMat);
          addChildToPivot(pivot, handle, dims.offset + 0.135, 1.02, 0, hingeX, hingeZ);
          [0.24, 1.02, 1.76].forEach(hy => {
            const hinge = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.085, 0.064), darkMat);
            addChildToPivot(pivot, hinge, dims.offset + ow - 0.03, hy, 0, hingeX, hingeZ);
          });
          group.add(pivot);
        } else if (!hasCustomDescriptor && (style === 'frosted_glass_door' || style === 'frosted_glass_green_frame')) {
          if (style === 'frosted_glass_green_frame') {
            const greenMat = getMaterial('front_door_green');
            const gTop = new THREE.Mesh(new THREE.BoxGeometry(ow + 0.1, 0.065, frameT + 0.016), greenMat);
            gTop.position.set(cx, oy + oh, 0);
            const gLeft = new THREE.Mesh(new THREE.BoxGeometry(0.065, jambH + 0.02, frameT + 0.016), greenMat);
            gLeft.position.set(dims.offset, oy + jambLift + jambH / 2, 0);
            const gRight = new THREE.Mesh(new THREE.BoxGeometry(0.065, jambH + 0.02, frameT + 0.016), greenMat);
            gRight.position.set(dims.offset + ow, oy + jambLift + jambH / 2, 0);
            group.add(gTop, gLeft, gRight);
          }
          const pivot = createDoorPivot({
            wallId: wall.id,
            openingId: op.id,
            hingeX,
            hingeZ,
            hingeSide,
            initialAngle,
            alwaysPassable: desc.leafA?.alwaysPassable
          });
          const lowerH = leafH * 0.36;
          const lower = new THREE.Mesh(new THREE.BoxGeometry(ow - 0.04, lowerH, 0.042), trimMat);
          addChildToPivot(pivot, lower, cx, leafLift + lowerH / 2, 0, hingeX, hingeZ);
          const upperH = leafH * 0.6;
          const upper = new THREE.Mesh(
            new THREE.BoxGeometry(ow - 0.14, upperH, 0.018),
            getMaterial('frosted_glass')
          );
          addChildToPivot(pivot, upper, cx, leafLift + lowerH + upperH / 2, 0, hingeX, hingeZ);
          const stL = new THREE.Mesh(new THREE.BoxGeometry(0.055, upperH + 0.04, 0.042), trimMat);
          addChildToPivot(pivot, stL, dims.offset + 0.045, leafLift + lowerH + upperH / 2, 0, hingeX, hingeZ);
          const stR = new THREE.Mesh(new THREE.BoxGeometry(0.055, upperH + 0.04, 0.042), trimMat);
          addChildToPivot(pivot, stR, dims.offset + ow - 0.045, leafLift + lowerH + upperH / 2, 0, hingeX, hingeZ);
          const rTop = new THREE.Mesh(new THREE.BoxGeometry(ow - 0.04, 0.06, 0.042), trimMat);
          addChildToPivot(pivot, rTop, cx, leafLift + leafH - 0.03, 0, hingeX, hingeZ);
          const handle = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.025, 0.085), getMaterial('chrome'));
          addChildToPivot(pivot, handle, dims.offset + 0.12, 1.02, 0, hingeX, hingeZ);
          group.add(pivot);
        } else if (isTrueArchedDoor) {
          const isGrey = desc.leafA?.panelMoldings === 'arched_grey' || style === 'arched_grey_panel';
          const doorMat = getMaterial(desc.leafA?.material || (isGrey ? 'arched_grey_door' : 'white_trim'));
          const recessMat = getMaterial(
            desc.leafA?.recessMat || (isGrey ? 'arched_grey_door_recess' : 'white_plaster')
          );
          const brassMat = getMaterial('antique_brass');
          const chromeMat = getMaterial('chrome');

          const xStart = dims.offset;
          const xEnd = dims.offset + ow;
          const yTop = Math.min(h - 0.05, dims.height);
          const aRise = archRise > 0.01 ? archRise : 0.16;
          const recessZ = op.recessSide === 'B' ? -0.026 : op.recessSide === 'A' ? 0.026 : 0;

          // 1. Fixed curved segmental-arched inset frame band
          const frameW = 0.044;
          const frameDepth = 0.068;
          const outerPts = sampleArchPoints(xStart - 0.002, xEnd + 0.002, yTop + 0.002, aRise, 18);
          const innerW = ow - frameW * 2;
          const innerRise = aRise * (innerW / ow);
          const innerPts = sampleArchPoints(
            xStart + frameW,
            xEnd - frameW,
            yTop - frameW,
            innerRise,
            18
          );
          const frameShape = new THREE.Shape();
          frameShape.moveTo(xStart - 0.002, leafLift);
          for (const [px, py] of outerPts) frameShape.lineTo(px, py);
          frameShape.lineTo(xEnd + 0.002, leafLift);
          frameShape.lineTo(xEnd - frameW, leafLift);
          for (let i = innerPts.length - 1; i >= 0; i--) {
            frameShape.lineTo(innerPts[i][0], innerPts[i][1]);
          }
          frameShape.lineTo(xStart + frameW, leafLift);
          frameShape.closePath();

          const frameMesh = new THREE.Mesh(
            new THREE.ExtrudeGeometry(frameShape, { depth: frameDepth, bevelEnabled: false }),
            doorMat
          );
          frameMesh.position.z = recessZ - frameDepth / 2;
          frameMesh.castShadow = true;
          frameMesh.receiveShadow = true;
          group.add(frameMesh);

          // 2. Curved segmental-arched door leaf inside hinge-edge pivot
          const leafGap = 0.005;
          const lx1 = xStart + frameW + leafGap;
          const lx2 = xEnd - frameW - leafGap;
          const lyTop = yTop - frameW - leafGap;
          const lw = lx2 - lx1;
          const lRise = aRise * (lw / ow);
          const leafThick = 0.04;
          const archHingeX = lx1;
          const archPivot = createDoorPivot({
            wallId: wall.id,
            openingId: op.id,
            hingeX: archHingeX,
            hingeZ: recessZ,
            hingeSide: 'left',
            initialAngle,
            alwaysPassable: desc.leafA?.alwaysPassable
          });

          const leafShape = makeArchedPanelShape(0, lw, leafLift, lyTop, lRise, 18);
          const leafMesh = new THREE.Mesh(
            new THREE.ExtrudeGeometry(leafShape, { depth: leafThick, bevelEnabled: false }),
            doorMat
          );
          leafMesh.position.z = -leafThick / 2;
          leafMesh.castShadow = true;
          leafMesh.receiveShadow = true;
          archPivot.add(leafMesh);

          // 3. Stepped decorative panel moldings on both faces
          const pInset = 0.115;
          const px1 = lx1 + pInset - archHingeX;
          const px2 = lx2 - pInset - archHingeX;
          const pw = Math.max(0.2, px2 - px1);
          const upBot = 0.82;
          const upTop = lyTop - 0.115;
          const upRise = lRise * (pw / lw);
          const lowBot = 0.14;
          const lowTop = 0.66;
          const beadW = 0.026;

          const makeArchedMoldingRing = (rx1, rx2, ryBot, ryTop, rRise) => {
            const s = new THREE.Shape();
            const oPts = sampleArchPoints(rx1, rx2, ryTop, rRise, 16);
            s.moveTo(rx1, ryBot);
            s.lineTo(rx2, ryBot);
            for (let i = oPts.length - 1; i >= 0; i--) s.lineTo(oPts[i][0], oPts[i][1]);
            s.closePath();

            const iw = rx2 - rx1 - beadW * 2;
            const iRise = rRise * (iw / (rx2 - rx1));
            const iPts = sampleArchPoints(rx1 + beadW, rx2 - beadW, ryTop - beadW, iRise, 16);
            const hole = new THREE.Path();
            hole.moveTo(rx1 + beadW, ryBot + beadW);
            hole.lineTo(rx2 - beadW, ryBot + beadW);
            for (let i = iPts.length - 1; i >= 0; i--) hole.lineTo(iPts[i][0], iPts[i][1]);
            hole.closePath();
            s.holes.push(hole);
            return s;
          };

          const makeRectMoldingRing = (rx1, rx2, ryBot, ryTop) => {
            const s = new THREE.Shape();
            s.moveTo(rx1, ryBot);
            s.lineTo(rx2, ryBot);
            s.lineTo(rx2, ryTop);
            s.lineTo(rx1, ryTop);
            s.closePath();
            const hole = new THREE.Path();
            hole.moveTo(rx1 + beadW, ryBot + beadW);
            hole.lineTo(rx2 - beadW, ryBot + beadW);
            hole.lineTo(rx2 - beadW, ryTop - beadW);
            hole.lineTo(rx1 + beadW, ryTop - beadW);
            hole.closePath();
            s.holes.push(hole);
            return s;
          };

          const upRingGeo = new THREE.ExtrudeGeometry(
            makeArchedMoldingRing(px1, px2, upBot, upTop, upRise),
            { depth: 0.008, bevelEnabled: false }
          );
          const upRecessGeo = new THREE.ExtrudeGeometry(
            makeArchedPanelShape(px1 + beadW, px2 - beadW, upBot + beadW, upTop - beadW, upRise * ((pw - beadW * 2) / pw), 16),
            { depth: 0.003, bevelEnabled: false }
          );
          const lowRingGeo = new THREE.ExtrudeGeometry(
            makeRectMoldingRing(px1, px2, lowBot, lowTop),
            { depth: 0.008, bevelEnabled: false }
          );
          const lowRecessGeo = new THREE.BoxGeometry(pw - beadW * 2, lowTop - lowBot - beadW * 2, 0.003);

          [-1, 1].forEach(dir => {
            const faceZ = dir * (leafThick / 2);
            const ringZ = dir > 0 ? faceZ : faceZ - 0.008;
            const recZ = dir > 0 ? faceZ : faceZ - 0.003;

            const upRing = new THREE.Mesh(upRingGeo, doorMat);
            upRing.position.z = ringZ;
            const upRec = new THREE.Mesh(upRecessGeo, recessMat);
            upRec.position.z = recZ;
            const lowRing = new THREE.Mesh(lowRingGeo, doorMat);
            lowRing.position.z = ringZ;
            const lowRec = new THREE.Mesh(lowRecessGeo, recessMat);
            lowRec.position.set((px1 + px2) / 2, (lowBot + lowTop) / 2, faceZ + dir * 0.0015);
            archPivot.add(upRing, upRec, lowRing, lowRec);
          });

          [0.5, 1.46].forEach(hy => {
            const hinge = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.085, 8), chromeMat);
            hinge.position.set(0.002, hy, leafThick / 2 + 0.006);
            archPivot.add(hinge);
          });
          [-1, 1].forEach(dir => {
            const knobZ = dir * (leafThick / 2 + 0.036);
            const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.012, 0.038, 10), brassMat);
            stem.rotation.x = Math.PI / 2;
            stem.position.set(lw - 0.068, 0.94, dir * (leafThick / 2 + 0.018));
            const knob = new THREE.Mesh(new THREE.SphereGeometry(0.028, 14, 12), brassMat);
            knob.scale.set(0.75, 1.05, 0.85);
            knob.position.set(lw - 0.068, 0.94, knobZ);
            archPivot.add(stem, knob);
          });
          group.add(archPivot);
        } else if (style === 'arched_blue_trim') {
          const pivot = createDoorPivot({
            wallId: wall.id,
            openingId: op.id,
            hingeX,
            hingeZ,
            hingeSide,
            initialAngle,
            alwaysPassable: desc.leafA?.alwaysPassable
          });
          const leaf = new THREE.Mesh(new THREE.BoxGeometry(ow - 0.04, leafH, 0.04), trimMat);
          addChildToPivot(pivot, leaf, cx, leafY, 0, hingeX, hingeZ);
          const moldingMat = getMaterial('sky_blue_trim');
          const chromeMat = getMaterial('chrome');
          const pw = Math.max(0.24, ow - 0.22);
          const xL = cx - pw / 2;
          const xR = cx + pw / 2;
          const yBot = leafLift + 0.14;
          const yShoulder = leafLift + leafH - 0.22;
          const yPeak = leafLift + leafH - 0.12;
          const barT = 0.016;

          [-0.021, 0.021].forEach(mz => {
            const botM = new THREE.Mesh(new THREE.BoxGeometry(pw, barT, 0.006), moldingMat);
            addChildToPivot(pivot, botM, cx, yBot, mz, hingeX, hingeZ);
            const sideH = Math.max(0.2, yShoulder - yBot);
            const leftM = new THREE.Mesh(new THREE.BoxGeometry(barT, sideH, 0.006), moldingMat);
            addChildToPivot(pivot, leftM, xL, yBot + sideH / 2, mz, hingeX, hingeZ);
            const rightM = new THREE.Mesh(new THREE.BoxGeometry(barT, sideH, 0.006), moldingMat);
            addChildToPivot(pivot, rightM, xR, yBot + sideH / 2, mz, hingeX, hingeZ);

            const archPts = sampleArchPoints(xL, xR, yPeak, yPeak - yShoulder, 12);
            for (let i = 0; i < archPts.length - 1; i++) {
              const [ax1, ay1] = archPts[i];
              const [ax2, ay2] = archPts[i + 1];
              const segLen = Math.hypot(ax2 - ax1, ay2 - ay1) + 0.006;
              const seg = new THREE.Mesh(new THREE.BoxGeometry(segLen, barT, 0.006), moldingMat);
              addChildToPivot(pivot, seg, (ax1 + ax2) / 2, (ay1 + ay2) / 2, mz, hingeX, hingeZ);
              seg.rotation.z = Math.atan2(ay2 - ay1, ax2 - ax1);
            }
          });
          const handleY = Math.min(0.86, oh * 0.54);
          const plate = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.14, 0.052), trimMat);
          addChildToPivot(pivot, plate, dims.offset + 0.095, handleY, 0, hingeX, hingeZ);
          const lever = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.022, 0.095), trimMat);
          addChildToPivot(pivot, lever, dims.offset + 0.135, handleY + 0.02, 0, hingeX, hingeZ);
          [0.24, 0.78, 1.32].forEach(hy => {
            if (hy < oh - 0.1) {
              const hinge = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.075, 8), chromeMat);
              addChildToPivot(pivot, hinge, dims.offset + ow - 0.024, hy, 0.024, hingeX, hingeZ);
            }
          });
          group.add(pivot);
        } else {
          // Generic / Composable descriptor door leaf(s) inside hinge-edge pivot(s)
          const hasDoubleLeaf = Boolean(desc.leafB && typeof desc.leafB === 'object');
          const innerW = ow - 0.04;
          const singleLeafW = hasDoubleLeaf ? (innerW - 0.006) / 2 : innerW;

          const buildGenericDoorLeaf = (leafSpec, leafOpId, leafCx, lw, leafHingeX, leafHingeSide, isPrimary) => {
            const pivot = createDoorPivot({
              wallId: wall.id,
              openingId: leafOpId,
              hingeX: leafHingeX,
              hingeZ,
              hingeSide: leafHingeSide,
              initialAngle: leafSpec?.openAngle ?? (isPrimary ? desc.openAngle : 0) ?? 0,
              alwaysPassable: leafSpec?.alwaysPassable
            });
            const leafMat = getMaterial(leafSpec?.material || desc.leafA?.material || 'white_trim');

            if (desc.glazing && desc.glazing.type !== 'none') {
              const lowerRatio = leafSpec?.lowerRatio ?? desc.leafA?.lowerRatio ?? 0;
              const lowerH = lowerRatio > 0 ? leafH * lowerRatio : 0;
              const glassH = Math.max(0.2, leafH - lowerH);
              const glassMat = getMaterial(desc.glazing.type === 'frosted' ? 'frosted_glass' : 'glass');

              if (lowerH > 0.05) {
                const lowerMat = getMaterial(
                  leafSpec?.lowerMat || leafSpec?.material || desc.leafA?.material || 'white_trim'
                );
                const lower = new THREE.Mesh(new THREE.BoxGeometry(lw, lowerH, 0.04), lowerMat);
                addChildToPivot(pivot, lower, leafCx, leafLift + lowerH / 2, 0, leafHingeX, hingeZ);
              }
              const pane = new THREE.Mesh(
                new THREE.BoxGeometry(Math.max(0.08, lw - 0.06), glassH - 0.04, 0.02),
                glassMat
              );
              addChildToPivot(pivot, pane, leafCx, leafLift + lowerH + glassH / 2, 0, leafHingeX, hingeZ);

              if (desc.muntins) {
                const munMat = getMaterial(desc.muntins.material || 'white_trim');
                const cols = Math.max(1, Math.min(8, Math.floor(desc.muntins.cols || 1)));
                const rows = Math.max(1, Math.min(8, Math.floor(desc.muntins.rows || 1)));
                const leafLeft = leafCx - lw / 2;
                for (let c = 1; c < cols; c++) {
                  const mx = leafLeft + (lw * c) / cols;
                  const mv = new THREE.Mesh(new THREE.BoxGeometry(0.04, glassH, 0.048), munMat);
                  addChildToPivot(pivot, mv, mx, leafLift + lowerH + glassH / 2, 0, leafHingeX, hingeZ);
                }
                for (let r = 1; r < rows; r++) {
                  const my = leafLift + lowerH + glassH * (r / rows);
                  const mh = new THREE.Mesh(new THREE.BoxGeometry(lw, 0.035, 0.038), munMat);
                  addChildToPivot(pivot, mh, leafCx, my, 0, leafHingeX, hingeZ);
                }
              }
            } else if (leafSpec?.backMaterial) {
              const frontHalf = new THREE.Mesh(new THREE.BoxGeometry(lw, leafH, 0.022), leafMat);
              const backHalf = new THREE.Mesh(
                new THREE.BoxGeometry(lw, leafH, 0.022),
                getMaterial(leafSpec.backMaterial)
              );
              addChildToPivot(pivot, frontHalf, leafCx, leafY, -0.012, leafHingeX, hingeZ);
              addChildToPivot(pivot, backHalf, leafCx, leafY, 0.012, leafHingeX, hingeZ);
            } else {
              const leaf = new THREE.Mesh(new THREE.BoxGeometry(lw, leafH, 0.04), leafMat);
              addChildToPivot(pivot, leaf, leafCx, leafY, 0, leafHingeX, hingeZ);
            }

            if ((isPrimary && desc.catFlap) || leafSpec?.catFlap) {
              const flap = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.22, 0.058), getMaterial('dark_metal'));
              addChildToPivot(pivot, flap, leafCx, leafLift + 0.23, 0, leafHingeX, hingeZ);
            }

            const wantsHandle =
              style === 'flush_white_left_handle' ||
              op.descriptor ||
              (preset !== 'current' && op.desiredDescriptor) ||
              scDesc ||
              op.handleSide ||
              leafSpec?.handleSide;
            if (wantsHandle) {
              const hSide = leafSpec?.handleSide || (leafHingeSide === 'left' ? 'right' : 'left');
              const hx = hSide === 'left' ? leafCx - lw / 2 + 0.1 : leafCx + lw / 2 - 0.1;
              const handle = new THREE.Mesh(
                new THREE.BoxGeometry(0.11, 0.025, 0.065),
                getMaterial('chrome')
              );
              addChildToPivot(pivot, handle, hx, 1.02, 0.02, leafHingeX, hingeZ);
            }

            group.add(pivot);
          };

          if (hasDoubleLeaf) {
            const leftJambX = dims.offset + 0.02;
            const rightJambX = dims.offset + ow - 0.02;
            const leftLeafCx = leftJambX + singleLeafW / 2;
            const rightLeafCx = rightJambX - singleLeafW / 2;
            const aOnRight = hingeSide === 'right';
            const hingeSideB = desc.leafB.hingeSide || (aOnRight ? 'left' : 'right');
            const hingeXB = hingeSideB === 'right' ? rightJambX : leftJambX;
            const leafBCx = hingeSideB === 'right' ? rightLeafCx : leftLeafCx;
            const leafACx = aOnRight ? rightLeafCx : leftLeafCx;

            buildGenericDoorLeaf(
              { ...desc.leafA, alwaysPassable: oe.alwaysPassable },
              `${op.id}_A`,
              leafACx,
              singleLeafW,
              hingeX,
              hingeSide,
              true
            );
            buildGenericDoorLeaf(
              { ...desc.leafB, alwaysPassable: desc.leafB?.alwaysPassable ?? oe.alwaysPassable },
              `${op.id}_B`,
              leafBCx,
              singleLeafW,
              hingeXB,
              hingeSideB,
              false
            );
          } else {
            buildGenericDoorLeaf(
              { ...desc.leafA, alwaysPassable: oe.alwaysPassable },
              op.id,
              cx,
              singleLeafW,
              hingeX,
              hingeSide,
              true
            );
          }

          if (desc.bovenkast) {
            const bk = desc.bovenkast;
            const bovenH = Math.min(bk.height, Math.max(0.24, h - oh - 0.03));
            const bovenY = oh + bovenH / 2 + 0.025;
            const boven = new THREE.Mesh(new THREE.BoxGeometry(ow + 0.06, bovenH, bk.depth), trimMat);
            boven.position.set(cx, bovenY, 0.08);
            const seam = new THREE.Mesh(new THREE.BoxGeometry(0.014, bovenH - 0.06, 0.016), getMaterial('dark_metal'));
            seam.position.set(cx, bovenY, 0.205);
            group.add(boven, seam);
          }

          if (style === 'flush_white_with_vent' || desc.ventAbove) {
            const vent = new THREE.Mesh(
              new THREE.CylinderGeometry(0.05, 0.05, 0.035, 16),
              trimMat
            );
            vent.rotation.x = Math.PI / 2;
            vent.position.set(cx, Math.min(h - 0.08, oh + 0.1), -halfT - 0.018);
            group.add(vent);
          }
        }
      } else if (style === 'black_string_curtain' || style === 'string_curtain' || desc.curtain?.type === 'black_string') {
        const strMat = getMaterial('black_string');
        const safeW = Math.min(50, Math.max(0.1, Number(ow) || 0.9));
        let strandIter = 0;
        const strandMatrices = [];
        for (let sx = 0.06; sx < safeW - 0.04 && strandIter < 200; sx += 0.075) {
          strandMatrices.push(new THREE.Matrix4().makeTranslation(dims.offset + sx, oh / 2, halfT - 0.015));
          strandIter++;
        }
        if (strandMatrices.length > 0) {
          const strands = createInstancedGroup(
            new THREE.BoxGeometry(0.012, oh - 0.08, 0.012),
            strMat,
            strandMatrices,
            { castShadow: false, receiveShadow: false, name: 'string_curtain_strands' }
          );
          group.add(strands);
        }

        const leafW = (ow - 0.08) / 2;
        const leafH = Math.max(0.2, oh - 0.06);
        const leafY = 0.03 + leafH / 2;
        const buildGlassLeaf = (hingeOnRight = false) => {
          const lg = new THREE.Group();
          const xOff = hingeOnRight ? -leafW : 0;
          const stL = new THREE.Mesh(new THREE.BoxGeometry(0.065, leafH, 0.045), trimMat);
          stL.position.set(xOff + 0.0325, leafY, 0);
          const stR = new THREE.Mesh(new THREE.BoxGeometry(0.065, leafH, 0.045), trimMat);
          stR.position.set(xOff + leafW - 0.0325, leafY, 0);
          const rTop = new THREE.Mesh(new THREE.BoxGeometry(leafW, 0.07, 0.045), trimMat);
          rTop.position.set(xOff + leafW / 2, 0.03 + leafH - 0.035, 0);
          const rBot = new THREE.Mesh(new THREE.BoxGeometry(leafW, 0.09, 0.045), trimMat);
          rBot.position.set(xOff + leafW / 2, 0.075, 0);
          const gl = new THREE.Mesh(
            new THREE.BoxGeometry(leafW - 0.12, leafH - 0.16, 0.018),
            getMaterial('glass')
          );
          gl.position.set(xOff + leafW / 2, leafY + 0.01, 0);
          lg.add(stL, stR, rTop, rBot, gl);
          return lg;
        };

        const leftAngle = desc.leafA?.openAngle ?? Math.PI * 0.42;
        const leftLeaf = buildGlassLeaf(false);
        leftLeaf.position.set(dims.offset + 0.04, 0, -halfT + 0.025);
        leftLeaf.rotation.y = leftAngle;
        leftLeaf.userData.isInteractiveDoor = true;
        leftLeaf.userData.interactiveDoor = {
          wallId: wall.id,
          openingId: `${op.id}_L`,
          parentOpeningId: op.id,
          baseAngle: 0,
          openAngle: leftAngle,
          isOpen: Math.abs(leftAngle) > 0.05,
          alwaysPassable: true
        };

        const rightAngle = desc.leafB?.openAngle ?? 0;
        const rightLeaf = buildGlassLeaf(true);
        rightLeaf.position.set(dims.offset + 0.04 + leafW * 2, 0, -halfT + 0.025);
        rightLeaf.rotation.y = rightAngle;
        rightLeaf.userData.isInteractiveDoor = true;
        rightLeaf.userData.interactiveDoor = {
          wallId: wall.id,
          openingId: `${op.id}_R`,
          parentOpeningId: op.id,
          baseAngle: 0,
          openAngle: -Math.PI * 0.42,
          isOpen: Math.abs(rightAngle) > 0.05,
          alwaysPassable: true
        };

        group.add(leftLeaf, rightLeaf);
      } else if (style === 'pvc_strip_curtain' || desc.curtain?.type === 'pvc_strip') {
        const pvcMat = getMaterial('pvc_clear');
        const rail = new THREE.Mesh(new THREE.BoxGeometry(ow, 0.045, 0.05), getMaterial('chrome'));
        rail.position.set(cx, oh - 0.025, 0);
        group.add(rail);
        const stripCount = Math.max(4, Math.min(200, Math.round(ow / 0.17)));
        const stripW = (ow - 0.02) / stripCount;
        const stripBot = 0.35;
        const stripH = Math.max(0.4, oh - 0.04 - stripBot);
        const stripMatrices = [];
        for (let i = 0; i < stripCount; i++) {
          const sx = dims.offset + 0.01 + (i + 0.5) * stripW;
          stripMatrices.push(
            new THREE.Matrix4().makeTranslation(sx, stripBot + stripH / 2, i % 2 === 0 ? -0.006 : 0.006)
          );
        }
        if (stripMatrices.length > 0) {
          const strips = createInstancedGroup(
            new THREE.BoxGeometry(stripW * 1.12, stripH, 0.008),
            pvcMat,
            stripMatrices,
            { castShadow: false, receiveShadow: false, name: 'pvc_strip_curtain' }
          );
          group.add(strips);
        }
      }
    }

    // Build 2D collision segments (solid wall spans + dynamic door/passage spans)
    const passable = openingEntries
      .filter(oe => oe.opType === 'door' || oe.opType === 'passage')
      .map(oe => ({
        id: oe.op.id,
        type: oe.opType,
        offset: oe.dims.offset,
        width: oe.dims.width,
        alwaysPassable: oe.alwaysPassable,
        passable: oe.alwaysPassable || oe.isOpen
      }))
      .sort((a, b) => a.offset - b.offset);

    let cursor = 0;
    const ux = dx / len;
    const uz = dz / len;
    const pushSeg = (a, b, doorMeta = null) => {
      if (b - a < 0.08) return;
      const seg = {
        floor: wall.floor,
        x1: wall.x1 + ux * a,
        z1: wall.z1 + uz * a,
        x2: wall.x1 + ux * b,
        z2: wall.z1 + uz * b
      };
      if (doorMeta) {
        seg.wallId = wall.id;
        seg.openingId = doorMeta.id;
        seg.passable = Boolean(doorMeta.passable);
        seg.alwaysPassable = Boolean(doorMeta.alwaysPassable);
      }
      collisionSegments.push(seg);
    };

    for (const p of passable) {
      pushSeg(cursor, p.offset);
      pushSeg(p.offset, p.offset + p.width, p);
      cursor = Math.max(cursor, p.offset + p.width);
    }
    pushSeg(cursor, len);
  }

  group.position.set(wall.x1, y0, wall.z1);
  group.rotation.y = -angle;

  const presetScope = computeWallPresetScope(
    wall,
    house,
    preset,
    context.comparePreset,
    context.presetSide,
    context.presetScope
  );
  if (presetScope) {
    group.userData.presetScope = presetScope;
    group.traverse(obj => {
      if (obj.isMesh || obj.isInstancedMesh) {
        obj.userData.presetScope = presetScope;
      }
    });
  }

  return group;
}
