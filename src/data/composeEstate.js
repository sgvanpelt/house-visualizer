import estateManifest from './estate.json';
import house135 from './houses/135.json';
import house1a from './houses/1a.json';
import house1b from './houses/1b.json';
import house1c from './houses/1c.json';

const UNIT_DATA = {
  '135': house135,
  '1a': house1a,
  '1b': house1b,
  '1c': house1c
};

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

/**
 * Compose estate.json + per-unit JSONs (src/data/houses/{135,1a,1b,1c}.json)
 * into a single runtime world object compatible with buildHouseScene, renderPlanSVG,
 * WalkController, and RenovationStudio.
 */
export function composeEstate(manifest = estateManifest, unitMap = UNIT_DATA) {
  const floorById = new Map();
  const walls = [];
  const stairs = [];
  const fixtures = [];
  const planOverlays = {};
  const cameraPresets = [];
  const roofCaps = [];
  const renovationPresets = {
    current: { label: 'Current Reality', roomOverrides: {} },
    desired: { label: 'Desired Renovation', roomOverrides: {} }
  };

  let exterior = {
    roofCaps: [],
    street: [],
    neighbors: [],
    foundation: [],
    planters: [],
    trees: [],
    bollards: [],
    sconces: []
  };

  const unitsMeta = [];

  for (const entry of manifest.houses) {
    const unitData = unitMap[entry.id];
    if (!unitData) continue;
    const [ox, oz] = entry.offset || [0, 0];

    const floorIds = unitData.floors.map(f => f.id);
    const fw = unitData.footprint?.width ?? 6.2;
    const fd = unitData.footprint?.depth ?? 5.6;
    const zMin = entry.bounds?.z1 ?? unitData.footprint?.zMin ?? oz;
    const zMax = entry.bounds?.z2 ?? (unitData.footprint?.zMax ?? (zMin + fd));
    const xMin = entry.bounds?.x1 ?? ox;
    const xMax = entry.bounds?.x2 ?? (ox + fw);

    unitsMeta.push({
      id: entry.id,
      label: entry.label || entry.id,
      role: entry.role || '',
      status: entry.status || unitData.status || 'placeholder',
      offset: [ox, oz],
      floors: floorIds,
      bounds: { x1: xMin, z1: zMin, x2: xMax, z2: zMax },
      center: [(xMin + xMax) / 2, (zMin + zMax) / 2]
    });

    for (const f of unitData.floors || []) {
      if (!floorById.has(f.id)) {
        floorById.set(f.id, {
          id: f.id,
          label: f.label,
          elevation: f.elevation,
          ceilingHeight: f.ceilingHeight,
          slabThickness: f.slabThickness ?? 0.2,
          rooms: []
        });
      } else {
        // Keep tallest unit ceiling height (so 1b's 2.15m 2F is never lowered by 1a/1c)
        const existing = floorById.get(f.id);
        if (f.ceilingHeight > existing.ceilingHeight) {
          existing.ceilingHeight = f.ceilingHeight;
        }
      }
      const targetFloor = floorById.get(f.id);
      for (const room of f.rooms || []) {
        const shifted = shiftRoom(room, ox, oz, entry.id);
        shifted.unitCeilingHeight = f.ceilingHeight;
        shifted.unitElevation = f.elevation;
        targetFloor.rooms.push(shifted);
      }
    }

    const unitFloorH = Object.fromEntries((unitData.floors || []).map(f => [f.id, f.ceilingHeight]));
    const unitFloorE = Object.fromEntries((unitData.floors || []).map(f => [f.id, f.elevation]));
    for (const w of unitData.walls || []) {
      const shifted = shiftWall(w, ox, oz, entry.id);
      if (shifted.height === undefined && unitFloorH[shifted.floor] !== undefined) {
        shifted.height = unitFloorH[shifted.floor];
      }
      if (shifted.unitElevation === undefined && unitFloorE[shifted.floor] !== undefined) {
        shifted.unitElevation = unitFloorE[shifted.floor];
      }
      walls.push(shifted);
    }
    for (const s of unitData.stairs || []) {
      const shifted = shiftStair(s, ox, oz, entry.id);
      if (shifted.fromElevation === undefined && unitFloorE[shifted.fromFloor] !== undefined) {
        shifted.fromElevation = unitFloorE[shifted.fromFloor];
      }
      if (shifted.toElevation === undefined && unitFloorE[shifted.toFloor] !== undefined) {
        shifted.toElevation = unitFloorE[shifted.toFloor];
      }
      stairs.push(shifted);
    }
    for (const fx of unitData.fixtures || []) {
      const shifted = shiftFixture(fx, ox, oz, entry.id);
      if (shifted.unitElevation === undefined && unitFloorE[shifted.floor] !== undefined) {
        shifted.unitElevation = unitFloorE[shifted.floor];
      }
      fixtures.push(shifted);
    }

    for (const [fid, ov] of Object.entries(unitData.planOverlays || {})) {
      if (!planOverlays[fid]) planOverlays[fid] = { infills: [], annotations: [], dashedLines: [] };
      const shifted = shiftOverlay(ov, ox, oz, entry.id);
      planOverlays[fid].infills.push(...shifted.infills);
      planOverlays[fid].annotations.push(...shifted.annotations);
      planOverlays[fid].dashedLines.push(...shifted.dashedLines);
    }

    for (const [pk, pval] of Object.entries(unitData.renovationPresets || {})) {
      if (!renovationPresets[pk]) {
        renovationPresets[pk] = { label: pval.label || pk, roomOverrides: {} };
      }
      Object.assign(renovationPresets[pk].roomOverrides, deepClone(pval.roomOverrides || {}));
    }

    for (const cam of unitData.cameraPresets || []) {
      cameraPresets.push({
        ...deepClone(cam),
        unitId: entry.id,
        pos: shiftPos3(cam.pos, ox, oz),
        lookAt: shiftPos3(cam.lookAt, ox, oz)
      });
    }

    // Use 1b's rich exterior environment as the street/ground/courtyard base (with roofCaps merged from all units)
    if (entry.id === '1b' && unitData.exterior) {
      const extCopy = deepClone(unitData.exterior);
      delete extCopy.roofCaps;
      exterior = { ...exterior, ...extCopy };
    }

    for (const rc of unitData.exterior?.roofCaps || []) {
      roofCaps.push({
        ...deepClone(rc),
        unitId: entry.id,
        unitCeilingHeight: unitFloorH[rc.floor],
        unitElevation: unitFloorE[rc.floor],
        pos: shiftPt(rc.pos, ox, oz)
      });
    }
  }

  exterior.roofCaps = roofCaps;

  const floors = [...floorById.values()].sort((a, b) => a.elevation - b.elevation);
  const allMinX = Math.min(...unitsMeta.map(u => u.bounds.x1));
  const allMaxX = Math.max(...unitsMeta.map(u => u.bounds.x2));
  const allMinZ = Math.min(...unitsMeta.map(u => u.bounds.z1));
  const allMaxZ = Math.max(...unitsMeta.map(u => u.bounds.z2));

  return {
    schemaVersion: manifest.schemaVersion || '2.0.0',
    name: manifest.name,
    activePreset: manifest.activePreset || 'current',
    defaultUnit: manifest.defaultUnit || '1b',
    units: manifest.units || 'meters',
    footprint: { width: 6.2, depth: 6.4, northBarExtensionDepth: 1.8 },
    estateBounds: { x1: allMinX, z1: allMinZ, x2: allMaxX, z2: allMaxZ },
    unitsMeta,
    floors,
    walls,
    stairs,
    fixtures,
    planOverlays,
    exterior,
    renovationPresets,
    cameraPresets,
    exteriorPresets: deepClone(manifest.exteriorPresets || [])
  };
}

export function getUnitMeta(house, unitId) {
  if (!unitId || unitId === 'all') return null;
  return (house?.unitsMeta || []).find(u => u.id === unitId) || null;
}

export { estateManifest, UNIT_DATA };
