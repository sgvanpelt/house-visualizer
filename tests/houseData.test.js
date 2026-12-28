import { describe, expect, it } from 'vitest';
import {
  composeEstate,
  composeFullEstate,
  ensureUnitLoaded,
  getUnitMeta,
  mergeLoadedUnitIntoBaseline,
  estateManifest,
  UNIT_DATA
} from '../src/data/composeEstate.js';

const initialHouseData = composeEstate();
const houseData = await composeFullEstate();

const VALID_OPENING_TYPES = new Set(['door', 'window', 'passage']);
const VALID_PRESETS = new Set(Object.keys(houseData.renovationPresets || {}));
const VALID_STAIR_KINDS = new Set(['straight', 'quarter_turn_winder', 'threshold_steps']);
const VALID_FIXTURE_LAYERS = new Set(['fixtures', 'furniture', 'ceilings']);
const VALID_ANCHOR_Y = new Set(['floor', 'ceiling']);
const VALID_HEIGHT_MODES = new Set(['fixed', 'full_height']);

function isFiniteVec2(v) {
  return Array.isArray(v) && v.length === 2 && v.every(Number.isFinite);
}

function isFiniteVec3(v) {
  return Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
}

function isPositiveVec3(v) {
  return isFiniteVec3(v) && v.every(n => n > 0);
}

function expectMaterialStrings(obj) {
  if (obj.material !== undefined) {
    expect(typeof obj.material).toBe('string');
    expect(obj.material.length).toBeGreaterThan(0);
  }
  if (obj.materialByPreset) {
    for (const [k, v] of Object.entries(obj.materialByPreset)) {
      expect(VALID_PRESETS.has(k)).toBe(true);
      expect(typeof v).toBe('string');
      expect(v.length).toBeGreaterThan(0);
    }
  }
  if (obj.materials) {
    for (const v of Object.values(obj.materials)) {
      expect(typeof v).toBe('string');
      expect(v.length).toBeGreaterThan(0);
    }
  }
}

describe('composed estate structural & referential integrity', () => {
  it('boots synchronously with 1b only and lazy-loads additional units idempotently', async () => {
    expect(initialHouseData.loadedUnits).toBeInstanceOf(Set);
    expect([...initialHouseData.loadedUnits]).toEqual(['1b']);
    expect(initialHouseData.unitsMeta.map(u => u.id)).toEqual(['1b']);

    const wallCountBefore = initialHouseData.walls.length;
    await ensureUnitLoaded(initialHouseData, '1a');
    expect(initialHouseData.loadedUnits.has('1a')).toBe(true);
    expect(initialHouseData.unitsMeta.map(u => u.id).sort()).toEqual(['1a', '1b']);
    const wallCountWith1a = initialHouseData.walls.length;
    expect(wallCountWith1a).toBeGreaterThan(wallCountBefore);

    // Idempotent re-load should not duplicate walls/rooms/fixtures
    await ensureUnitLoaded(initialHouseData, '1a');
    expect(initialHouseData.walls.length).toBe(wallCountWith1a);

    const baselineClone = composeEstate(estateManifest, { '1b': UNIT_DATA['1b'] });
    await mergeLoadedUnitIntoBaseline(baselineClone, '1c');
    expect(baselineClone.loadedUnits.has('1c')).toBe(true);
    expect(baselineClone.unitsMeta.map(u => u.id).sort()).toEqual(['1b', '1c']);
  });

  it('defines schemaVersion 2.0.0, all 4 real-life units, and positive footprint dimensions', () => {
    expect(houseData.schemaVersion).toBe('2.0.0');
    expect(houseData.units).toBe('meters');
    expect(houseData.defaultUnit).toBe('1b');
    expect(houseData.footprint).toBeDefined();
    expect(houseData.footprint.width).toBeGreaterThan(0);
    expect(houseData.footprint.depth).toBeGreaterThan(0);

    const ids = houseData.unitsMeta.map(u => u.id).sort();
    expect(ids).toEqual(['135', '1a', '1b', '1c']);
    expect(Object.keys(UNIT_DATA).sort()).toEqual(['135', '1a', '1b', '1c']);
    expect(estateManifest.houses.length).toBe(4);
  });

  it('keeps 135 spanning full 0F, 1a south of 1b, 1b at origin, and 1c north across 3.08 terrace', () => {
    const u135 = getUnitMeta(houseData, '135');
    const u1a = getUnitMeta(houseData, '1a');
    const u1b = getUnitMeta(houseData, '1b');
    const u1c = getUnitMeta(houseData, '1c');

    expect(u135.offset).toEqual([0, 0]);
    expect(u135.bounds.z1).toBe(-12);
    expect(u135.bounds.z2).toBe(17.9);
    expect(u1a.offset).toEqual([0, 6.4]);
    expect(u1b.offset).toEqual([0, 0]);
    expect(u1c.offset).toEqual([0, -12]);

    expect(u135.floors).toEqual(['-1F', '0F']);
    expect(u1a.floors).toEqual(['1F', '2F', '3F']);
    expect(u1b.floors).toEqual(['0F', '1F', '2F']);
    expect(u1c.floors).toEqual(['1F', '2F']);

    expect(houseData.floors.find(f => f.id === '-1F').rooms.some(r => r.id === '135_b1_002_main')).toBe(true);
    expect(houseData.floors.find(f => f.id === '3F').rooms.some(r => r.id === '1a_3f_210')).toBe(true);

    expect(getUnitMeta(houseData, 'all')).toBeNull();
    expect(getUnitMeta(houseData, null)).toBeNull();

    // Shared 2F ceilingHeight preserves tallest unit (1b = 2.15m) while room unitCeilingHeight preserves each unit
    const floor2F = houseData.floors.find(f => f.id === '2F');
    expect(floor2F.ceilingHeight).toBe(2.15);
    expect(floor2F.rooms.find(r => r.unitId === '1a').unitCeilingHeight).toBe(1.52);
    expect(floor2F.rooms.find(r => r.unitId === '1c').unitCeilingHeight).toBe(1.72);
    expect(floor2F.rooms.find(r => r.unitId === '1b').unitCeilingHeight).toBe(2.15);

    // 135 raised mid-store (+600mm) present
    const raised = houseData.floors.find(f => f.id === '0F').rooms.find(r => r.id === '135_0f_001_raised');
    expect(raised?.floorOffset).toBe(0.6);

    // 1b core modeled assets remain intact
    const stair1b = houseData.stairs.find(s => s.id === 'stair_1f_to_2f');
    expect(stair1b?.steps).toBe(14);
    expect(houseData.fixtures.filter(f => f.unitId === '1b').length).toBeGreaterThanOrEqual(90);
  });

  it('orders floors strictly ascending by elevation with unique IDs and valid rooms', () => {
    expect(Array.isArray(houseData.floors)).toBe(true);
    expect(houseData.floors.length).toBeGreaterThan(0);

    const floorIds = new Set();
    const roomIds = new Set();
    let prevElevation = -Infinity;

    for (const floor of houseData.floors) {
      expect(typeof floor.id).toBe('string');
      expect(floorIds.has(floor.id)).toBe(false);
      floorIds.add(floor.id);

      expect(Number.isFinite(floor.elevation)).toBe(true);
      expect(floor.elevation).toBeGreaterThan(prevElevation);
      prevElevation = floor.elevation;

      expect(floor.ceilingHeight).toBeGreaterThan(0);
      expect(Array.isArray(floor.rooms)).toBe(true);
      expect(floor.rooms.length).toBeGreaterThan(0);

      for (const room of floor.rooms) {
        expect(typeof room.id).toBe('string');
        expect(roomIds.has(room.id)).toBe(false);
        roomIds.add(room.id);

        const hasPolygon = Array.isArray(room.polygon) && room.polygon.length >= 3;
        const hasBounds =
          room.bounds &&
          Number.isFinite(room.bounds.x1) &&
          Number.isFinite(room.bounds.z1) &&
          Number.isFinite(room.bounds.x2) &&
          Number.isFinite(room.bounds.z2) &&
          room.bounds.x2 > room.bounds.x1 &&
          room.bounds.z2 > room.bounds.z1;

        expect(hasPolygon || hasBounds).toBe(true);
      }
    }
  });

  it('has unique wall IDs, valid floor/room refs, positive dimensions, and valid openings', () => {
    const floorIds = new Set(houseData.floors.map(f => f.id));
    const roomIds = new Set(houseData.floors.flatMap(f => f.rooms.map(r => r.id)));
    const wallIds = new Set();
    const openingIds = new Set();

    expect(Array.isArray(houseData.walls)).toBe(true);
    expect(houseData.walls.length).toBeGreaterThan(0);

    for (const wall of houseData.walls) {
      expect(typeof wall.id).toBe('string');
      expect(wallIds.has(wall.id)).toBe(false);
      wallIds.add(wall.id);

      expect(floorIds.has(wall.floor)).toBe(true);
      expect(Number.isFinite(wall.x1)).toBe(true);
      expect(Number.isFinite(wall.z1)).toBe(true);
      expect(Number.isFinite(wall.x2)).toBe(true);
      expect(Number.isFinite(wall.z2)).toBe(true);

      const length = Math.hypot(wall.x2 - wall.x1, wall.z2 - wall.z1);
      expect(length).toBeGreaterThanOrEqual(0.05);

      if (wall.thickness !== undefined) {
        expect(wall.thickness).toBeGreaterThan(0);
        expect(wall.thickness).toBeLessThan(1);
      }
      if (wall.sideARoom !== undefined) {
        expect(roomIds.has(wall.sideARoom)).toBe(true);
      }
      if (wall.sideBRoom !== undefined) {
        expect(roomIds.has(wall.sideBRoom)).toBe(true);
      }

      for (const op of wall.openings || []) {
        expect(typeof op.id).toBe('string');
        expect(openingIds.has(op.id)).toBe(false);
        openingIds.add(op.id);

        expect(VALID_OPENING_TYPES.has(op.type)).toBe(true);
        if (op.desiredType !== undefined) {
          expect(VALID_OPENING_TYPES.has(op.desiredType)).toBe(true);
        }
        if (op.presetOnly !== undefined) {
          expect(VALID_PRESETS.has(op.presetOnly)).toBe(true);
        }

        expect(op.offset).toBeGreaterThanOrEqual(0);
        expect(op.width).toBeGreaterThan(0);
        expect(op.height).toBeGreaterThan(0);
        expect(op.offset + op.width).toBeLessThanOrEqual(length + 0.05);

        if (op.desiredOffset !== undefined || op.desiredWidth !== undefined) {
          const dOff = op.desiredOffset ?? op.offset;
          const dWidth = op.desiredWidth ?? op.width;
          expect(dOff).toBeGreaterThanOrEqual(0);
          expect(dWidth).toBeGreaterThan(0);
          expect(dOff + dWidth).toBeLessThanOrEqual(length + 0.05);
        }
      }

      for (const n of wall.niches || []) {
        expect(typeof n.id).toBe('string');
        expect(['A', 'B']).toContain(n.side || 'B');
        expect(n.offset).toBeGreaterThanOrEqual(0);
        expect(n.width).toBeGreaterThan(0);
        expect(n.height).toBeGreaterThan(0);
        expect(n.offset + n.width).toBeLessThanOrEqual(length + 0.05);
      }
    }
  });

  it('references existing rooms in renovationPresets roomOverrides', () => {
    const roomIds = new Set(houseData.floors.flatMap(f => f.rooms.map(r => r.id)));
    expect(VALID_PRESETS.has('current')).toBe(true);
    expect(VALID_PRESETS.has('desired')).toBe(true);

    for (const preset of Object.values(houseData.renovationPresets)) {
      expect(typeof preset.label).toBe('string');
      for (const roomId of Object.keys(preset.roomOverrides || {})) {
        expect(roomIds.has(roomId)).toBe(true);
      }
    }
  });

  it('has unique cameraPresets and exteriorPresets with valid floor refs and finite 3D vectors', () => {
    const floorIds = new Set(houseData.floors.map(f => f.id));

    const camIds = new Set();
    expect(Array.isArray(houseData.cameraPresets)).toBe(true);
    expect(houseData.cameraPresets.length).toBeGreaterThan(0);
    for (const cam of houseData.cameraPresets) {
      expect(typeof cam.id).toBe('string');
      expect(camIds.has(cam.id)).toBe(false);
      camIds.add(cam.id);

      expect(floorIds.has(cam.floor)).toBe(true);
      expect(isFiniteVec3(cam.pos)).toBe(true);
      expect(isFiniteVec3(cam.lookAt)).toBe(true);
    }

    const extIds = new Set();
    expect(Array.isArray(houseData.exteriorPresets)).toBe(true);
    expect(houseData.exteriorPresets.length).toBeGreaterThan(0);
    for (const ext of houseData.exteriorPresets) {
      expect(typeof ext.id).toBe('string');
      expect(extIds.has(ext.id)).toBe(false);
      extIds.add(ext.id);

      expect(isFiniteVec3(ext.pos)).toBe(true);
      expect(isFiniteVec3(ext.target)).toBe(true);
    }
  });

  it('has valid stairs definitions with unique IDs, floor refs, and winder polygons', () => {
    const floorIds = new Set(houseData.floors.map(f => f.id));
    const stairIds = new Set();

    expect(Array.isArray(houseData.stairs)).toBe(true);
    expect(houseData.stairs.length).toBeGreaterThanOrEqual(4);

    for (const stair of houseData.stairs) {
      expect(typeof stair.id).toBe('string');
      expect(stairIds.has(stair.id)).toBe(false);
      stairIds.add(stair.id);

      expect(VALID_STAIR_KINDS.has(stair.kind)).toBe(true);
      expect(floorIds.has(stair.fromFloor)).toBe(true);
      expect(floorIds.has(stair.toFloor)).toBe(true);
      if (stair.presetOnly !== undefined) expect(VALID_PRESETS.has(stair.presetOnly)).toBe(true);
      expectMaterialStrings(stair);

      if (stair.kind === 'straight' || stair.kind === 'quarter_turn_winder') {
        expect(Number.isInteger(stair.steps) && stair.steps > 0).toBe(true);
      }
      if (stair.kind === 'quarter_turn_winder') {
        for (const poly of stair.runs?.winders || []) {
          expect(Array.isArray(poly) && poly.length >= 3).toBe(true);
          for (const pt of poly) expect(isFiniteVec2(pt)).toBe(true);
        }
        const total =
          (stair.runs?.lowerStraight?.count || 0) +
          (stair.runs?.winders?.length || 0) +
          (stair.runs?.upperStraight?.count || 0);
        expect(total).toBe(stair.steps);
      }
      if (stair.kind === 'threshold_steps') {
        expect(Array.isArray(stair.stepsList) && stair.stepsList.length > 0).toBe(true);
        for (const step of stair.stepsList) {
          expect(isFiniteVec2(step.pos)).toBe(true);
          expect(isPositiveVec3(step.size)).toBe(true);
        }
      }
      for (const dir of ['up', 'down']) {
        const p = stair.plan?.[dir];
        if (!p) continue;
        expect(floorIds.has(p.floor)).toBe(true);
        expect(isFiniteVec2(p.arrowFrom)).toBe(true);
        expect(isFiniteVec2(p.arrowTo)).toBe(true);
        expect(isFiniteVec2(p.labelPos)).toBe(true);
        expect(typeof p.label).toBe('string');
      }
    }
  });

  it('has valid fixtures with unique IDs, valid room/layer/preset refs, and material strings', () => {
    const floorIds = new Set(houseData.floors.map(f => f.id));
    const roomIds = new Set(houseData.floors.flatMap(f => f.rooms.map(r => r.id)));
    const fixtureIds = new Set();

    expect(Array.isArray(houseData.fixtures)).toBe(true);
    expect(houseData.fixtures.length).toBeGreaterThan(0);

    for (const fx of houseData.fixtures) {
      expect(typeof fx.id).toBe('string');
      expect(fixtureIds.has(fx.id)).toBe(false);
      fixtureIds.add(fx.id);

      expect(floorIds.has(fx.floor)).toBe(true);
      expect(roomIds.has(fx.roomId)).toBe(true);
      expect(typeof fx.kind).toBe('string');
      expect(VALID_FIXTURE_LAYERS.has(fx.layer)).toBe(true);
      if (fx.presetOnly !== undefined) expect(VALID_PRESETS.has(fx.presetOnly)).toBe(true);
      if (fx.anchorY !== undefined) expect(VALID_ANCHOR_Y.has(fx.anchorY)).toBe(true);
      if (fx.heightMode !== undefined) expect(VALID_HEIGHT_MODES.has(fx.heightMode)).toBe(true);

      expect(isFiniteVec2(fx.pos)).toBe(true);
      if (fx.size !== undefined) expect(isPositiveVec3(fx.size)).toBe(true);
      expectMaterialStrings(fx);
    }

    // Deprecated roomOverrides.*.fixtures must stay removed
    for (const preset of Object.values(houseData.renovationPresets)) {
      for (const ov of Object.values(preset.roomOverrides || {})) {
        expect(ov.fixtures).toBeUndefined();
      }
    }
  });

  it('has valid planOverlays keyed by existing floors', () => {
    const floorIds = new Set(houseData.floors.map(f => f.id));
    expect(houseData.planOverlays).toBeDefined();

    for (const [fid, overlay] of Object.entries(houseData.planOverlays)) {
      expect(floorIds.has(fid)).toBe(true);
      for (const inf of overlay.infills || []) {
        if (inf.presetOnly !== undefined) expect(VALID_PRESETS.has(inf.presetOnly)).toBe(true);
        if (inf.shape === 'polygon') {
          expect(Array.isArray(inf.points) && inf.points.length >= 3).toBe(true);
          inf.points.forEach(pt => expect(isFiniteVec2(pt)).toBe(true));
        } else {
          expect(inf.bounds.x2).toBeGreaterThan(inf.bounds.x1);
          expect(inf.bounds.z2).toBeGreaterThan(inf.bounds.z1);
        }
      }
      for (const ann of overlay.annotations || []) {
        expect(isFiniteVec2(ann.pos)).toBe(true);
        expect(typeof ann.text === 'string' && ann.text.length > 0).toBe(true);
      }
    }
  });

  it('has valid exterior roofCaps, massing, courtyard, trees, planters, bollards, and sconces', () => {
    const floorIds = new Set(houseData.floors.map(f => f.id));
    const ext = houseData.exterior;
    expect(ext).toBeDefined();

    for (const rc of ext.roofCaps || []) {
      expect(floorIds.has(rc.floor)).toBe(true);
      expect(isFiniteVec2(rc.pos)).toBe(true);
      expect(isPositiveVec3(rc.size)).toBe(true);
      expectMaterialStrings(rc);
    }

    expect(Array.isArray(ext.ground.size) && ext.ground.size.every(n => n > 0)).toBe(true);
    expect(isFiniteVec2(ext.ground.pos)).toBe(true);
    expect(ext.roofCaps.some(rc => rc.unitId === '1b')).toBe(true);
    expect(ext.roofCaps.some(rc => rc.unitId === '1a')).toBe(true);
    expect(ext.roofCaps.some(rc => rc.unitId === '1c')).toBe(true);
    for (const list of [ext.street, ext.neighbors, ext.foundation]) {
      for (const box of list || []) {
        expect(isFiniteVec2(box.pos)).toBe(true);
        expect(isPositiveVec3(box.size)).toBe(true);
        expectMaterialStrings(box);
      }
    }
    for (const p of ext.planters || []) {
      expect(isFiniteVec2(p.pos)).toBe(true);
      expect(Array.isArray(p.size) && p.size.length === 2 && p.size.every(n => n > 0)).toBe(true);
    }
    for (const t of ext.trees || []) {
      expect(isFiniteVec2(t.pos)).toBe(true);
      expect(t.scale).toBeGreaterThan(0);
    }
    for (const b of ext.bollards || []) expect(isFiniteVec2(b.pos)).toBe(true);
    for (const s of ext.sconces || []) {
      expect(isFiniteVec2(s.pos)).toBe(true);
      expect(Number.isFinite(s.y)).toBe(true);
      expect(isFiniteVec2(s.normal)).toBe(true);
    }
  });
});
