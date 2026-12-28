import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { MATERIAL_OPTIONS, normalizeMaterialKey } from '../src/materials/proceduralMaterials.js';
import { resolveWallMaterials } from '../src/scene/wallBuilder.js';
import { resolveUnitCeilingHeight, resolveUnitElevation } from '../src/scene/buildHouse.js';
import {
  applyFloorCeilingHeight,
  getOpeningFieldValue,
  setOpeningFieldValue
} from '../src/editor/renovationStudio.js';
import { computePlanViewBox, updatePlanViewBox } from '../src/plan/svgRenderer.js';
import { WalkController } from '../src/walk/collision.js';

describe('proceduralMaterials helpers', () => {
  it('exports unique [key, label] pairs in MATERIAL_OPTIONS', () => {
    expect(Array.isArray(MATERIAL_OPTIONS)).toBe(true);
    expect(MATERIAL_OPTIONS.length).toBeGreaterThan(0);

    const keys = new Set();
    for (const [key, label] of MATERIAL_OPTIONS) {
      expect(typeof key).toBe('string');
      expect(key.length).toBeGreaterThan(0);
      expect(typeof label).toBe('string');
      expect(label.length).toBeGreaterThan(0);
      expect(keys.has(key)).toBe(false);
      keys.add(key);
    }
  });

  it('normalizes falsy keys to white_plaster and resolves legacy aliases', () => {
    expect(normalizeMaterialKey(undefined)).toBe('white_plaster');
    expect(normalizeMaterialKey(null)).toBe('white_plaster');
    expect(normalizeMaterialKey('')).toBe('white_plaster');

    expect(normalizeMaterialKey('red_brick')).toBe('dutch_red_brick');
    expect(normalizeMaterialKey('navy_panel')).toBe('navy_vertical_panel');
    expect(normalizeMaterialKey('concrete_tile')).toBe('large_warm_grey_concrete_tile');
    expect(normalizeMaterialKey('dark_laminate')).toBe('dark_wood_laminate');

    expect(normalizeMaterialKey('white_plaster')).toBe('white_plaster');
    expect(normalizeMaterialKey('custom_unaliased_key')).toBe('custom_unaliased_key');
  });
});

describe('resolveWallMaterials', () => {
  const sampleHouse = {
    renovationPresets: {
      current: {
        roomOverrides: {
          '1.04': { wallMaterial: 'cream_marble_tile_with_border' }
        }
      },
      desired: {
        roomOverrides: {
          '1.04': { wallMaterial: 'large_warm_grey_concrete_tile' },
          '1.06': { wallMaterial: 'white_plaster' }
        }
      }
    }
  };

  it('falls back to white_plaster when sideA and sideB are omitted', () => {
    expect(resolveWallMaterials({}, sampleHouse, 'current')).toEqual({
      matA: 'white_plaster',
      matB: 'white_plaster'
    });
  });

  it('applies renovationPreset roomOverrides while respecting manual overrides', () => {
    const wall = {
      sideA: 'white_plaster',
      sideB: 'white_kitchen_tile',
      sideARoom: '1.04',
      sideBRoom: '1.06'
    };

    expect(resolveWallMaterials(wall, sampleHouse, 'current')).toEqual({
      matA: 'cream_marble_tile_with_border',
      matB: 'white_kitchen_tile'
    });

    expect(resolveWallMaterials(wall, sampleHouse, 'desired')).toEqual({
      matA: 'large_warm_grey_concrete_tile',
      matB: 'white_plaster'
    });

    expect(
      resolveWallMaterials(
        { ...wall, manualMatA: 'navy_accent_wall', manualMatB: 'dutch_red_brick' },
        sampleHouse,
        'desired'
      )
    ).toEqual({
      matA: 'navy_accent_wall',
      matB: 'dutch_red_brick'
    });
  });
});

describe('WalkController', () => {
  it('sets camera position, yaw, and clamped pitch in setLookAt', () => {
    const camera = new THREE.PerspectiveCamera(66, 1, 0.08, 140);
    const controller = new WalkController({
      camera,
      getFloor: () => '1F',
      getMode: () => 'walk',
      getCollisionSegments: () => []
    });

    controller.setLookAt([2.0, 4.38, 2.0], [2.0, 4.38, 0.0]);
    expect(camera.position.toArray()).toEqual([2.0, 4.38, 2.0]);
    expect(controller.yaw).toBeCloseTo(0, 5);
    expect(controller.pitch).toBeCloseTo(0, 5);

    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    expect(dir.x).toBeCloseTo(0, 5);
    expect(dir.y).toBeCloseTo(0, 5);
    expect(dir.z).toBeCloseTo(-1, 5);

    // Extreme vertical lookAt clamps pitch to [-1.15, 1.15]
    controller.setLookAt([0, 0, 0], [0, 100, -0.01]);
    expect(controller.pitch).toBeCloseTo(1.15, 5);
    controller.setLookAt([0, 0, 0], [0, -100, -0.01]);
    expect(controller.pitch).toBeCloseTo(-1.15, 5);
  });

  it('detects collisions per floor and allows passage through doorway gaps', () => {
    const camera = new THREE.PerspectiveCamera(66, 1, 0.08, 140);
    // Wall along z = 2.0 on 1F with a 0.90m doorway gap from x = 1.50 to x = 2.40
    const segments = [
      { floor: '1F', x1: 0.0, z1: 2.0, x2: 1.5, z2: 2.0 },
      { floor: '1F', x1: 2.4, z1: 2.0, x2: 4.0, z2: 2.0 },
      { floor: '2F', x1: 0.0, z1: 3.5, x2: 4.0, z2: 3.5 }
    ];
    const controller = new WalkController({
      camera,
      getFloor: () => '1F',
      getMode: () => 'walk',
      getCollisionSegments: () => segments
    });

    // Solid wall collision on 1F (within radius 0.28m)
    expect(controller.collides(0.75, 2.15, '1F')).toBe(true);
    // Clear of wall on 1F
    expect(controller.collides(0.75, 2.4, '1F')).toBe(false);
    // Doorway center (x = 1.95 -> 0.45m from each jamb, > radius 0.28m) is passable
    expect(controller.collides(1.95, 2.0, '1F')).toBe(false);
    // Floor isolation: 2F wall does not block 1F, and 1F wall does not block 2F
    expect(controller.collides(1.0, 3.5, '1F')).toBe(false);
    expect(controller.collides(0.75, 2.0, '2F')).toBe(false);
    expect(controller.collides(1.0, 3.5, '2F')).toBe(true);
  });

  it('isolates lookPointerId and joyPointerId during simultaneous multi-touch and ignores secondary pointers', () => {
    const createMockTarget = (extra = {}) => {
      const listeners = new Map();
      return {
        ...extra,
        addEventListener(type, fn) {
          if (!listeners.has(type)) listeners.set(type, []);
          listeners.get(type).push(fn);
        },
        dispatch(type, event = {}) {
          const ev = {
            target: this,
            stopPropagation() {},
            ...event
          };
          for (const fn of listeners.get(type) || []) {
            fn(ev);
          }
        }
      };
    };

    const prevWindow = globalThis.window;
    const mockWindow = createMockTarget();
    globalThis.window = mockWindow;

    try {
      const camera = new THREE.PerspectiveCamera(66, 1, 0.08, 140);
      const controller = new WalkController({
        camera,
        getFloor: () => '1F',
        getMode: () => 'walk',
        getCollisionSegments: () => []
      });
      controller.setLookAt([2.0, 4.18, 2.0], [2.0, 4.18, 0.0]);

      const domElement = createMockTarget();
      const joyZone = createMockTarget({
        contains: el => el === joyZone,
        getBoundingClientRect: () => ({ left: 20, top: 300, right: 140, bottom: 420, width: 120, height: 120 }),
        setPointerCapture: () => {}
      });
      const joyKnob = { style: { transform: '' } };

      controller.bindEvents(domElement, joyZone, joyKnob);

      // Ignore look pointerdown that falls inside joyZone rect
      domElement.dispatch('pointerdown', { pointerId: 99, clientX: 80, clientY: 360 });
      expect(controller.lookPointerId).toBeNull();

      // Finger 1 starts joystick at bottom-left (center = 80, 360; maxR = 42)
      joyZone.dispatch('pointerdown', { pointerId: 1, clientX: 80, clientY: 360 });
      expect(controller.joyPointerId).toBe(1);
      expect(controller.joyActive).toBe(true);

      // Finger 2 starts look drag on canvas
      domElement.dispatch('pointerdown', { pointerId: 2, clientX: 250, clientY: 200 });
      expect(controller.lookPointerId).toBe(2);
      expect(controller.dragging).toBe(true);

      // Secondary touch (pointerId 3) on canvas must be ignored while pointerId 2 owns look
      domElement.dispatch('pointerdown', { pointerId: 3, clientX: 300, clientY: 220 });
      expect(controller.lookPointerId).toBe(2);

      // Secondary touch (pointerId 4) on joyZone must be ignored while pointerId 1 owns joystick
      joyZone.dispatch('pointerdown', { pointerId: 4, clientX: 120, clientY: 360 });
      expect(controller.joyPointerId).toBe(1);

      // Move finger 1 on joystick -> updates joyX/joyY only, leaves yaw/pitch unchanged
      const yawBefore = controller.yaw;
      const pitchBefore = controller.pitch;
      joyZone.dispatch('pointermove', { pointerId: 1, clientX: 101, clientY: 339 });
      expect(controller.joyX).toBeCloseTo(0.5, 5);
      expect(controller.joyY).toBeCloseTo(0.5, 5);
      expect(controller.yaw).toBe(yawBefore);
      expect(controller.pitch).toBe(pitchBefore);

      // Move finger 2 on window -> updates yaw/pitch only, leaves joyX/joyY unchanged
      mockWindow.dispatch('pointermove', { pointerId: 2, clientX: 350, clientY: 220 });
      expect(controller.yaw).not.toBe(yawBefore);
      expect(controller.pitch).not.toBe(pitchBefore);
      expect(controller.joyX).toBeCloseTo(0.5, 5);
      expect(controller.joyY).toBeCloseTo(0.5, 5);

      // Move secondary pointer 3 -> must NOT affect yaw/pitch
      const yawAfterLook = controller.yaw;
      const pitchAfterLook = controller.pitch;
      mockWindow.dispatch('pointermove', { pointerId: 3, clientX: 500, clientY: 100 });
      expect(controller.yaw).toBe(yawAfterLook);
      expect(controller.pitch).toBe(pitchAfterLook);

      // Release finger 1 -> clears joystick only; lookPointerId 2 remains active
      joyZone.dispatch('pointerup', { pointerId: 1 });
      expect(controller.joyPointerId).toBeNull();
      expect(controller.joyActive).toBe(false);
      expect(controller.joyX).toBe(0);
      expect(controller.joyY).toBe(0);
      expect(controller.lookPointerId).toBe(2);

      // Release finger 2 -> clears lookPointerId
      mockWindow.dispatch('pointerup', { pointerId: 2 });
      expect(controller.lookPointerId).toBeNull();
      expect(controller.dragging).toBe(false);
    } finally {
      globalThis.window = prevWindow;
    }
  });

  it('produces zero NaNs in update(dt) and updateCamera() across invalid and valid dt inputs', () => {
    const camera = new THREE.PerspectiveCamera(66, 1, 0.08, 140);
    const controller = new WalkController({
      camera,
      getFloor: () => '1F',
      getMode: () => 'walk',
      getCollisionSegments: () => []
    });
    controller.setLookAt([2.0, 4.18, 2.0], [2.0, 4.18, 0.0]);
    controller.keys.add('KeyW');
    controller.joyX = 0.4;
    controller.joyY = 0.8;

    for (const badDt of [0, NaN, undefined, -0.5, Infinity]) {
      controller.update(badDt);
      expect(camera.position.toArray().every(Number.isFinite)).toBe(true);
      expect(Number.isFinite(controller.yaw)).toBe(true);
      expect(Number.isFinite(controller.pitch)).toBe(true);
    }

    const startZ = camera.position.z;
    controller.update(0.016);
    expect(camera.position.toArray().every(Number.isFinite)).toBe(true);
    expect(camera.position.z).toBeLessThan(startZ);
  });
});

describe('buildHouse unit elevation & ceiling height resolution', () => {
  const floorData = { id: '2F', elevation: 5.51, ceilingHeight: 2.15 };
  const roomMap = {
    '1a_2f_206': { id: '1a_2f_206', unitElevation: 5.69, unitCeilingHeight: 1.52 },
    '1b_1.07': { id: '1b_1.07', unitElevation: 5.51, unitCeilingHeight: 2.15 },
    plain_room: { id: 'plain_room' }
  };

  it('resolves unitElevation in order: item.unitElevation -> room.unitElevation -> floorData.elevation', () => {
    expect(resolveUnitElevation({ roomId: '1a_2f_206', unitElevation: 7.41 }, floorData, roomMap)).toBe(7.41);
    expect(resolveUnitElevation({ roomId: '1a_2f_206' }, floorData, roomMap)).toBe(5.69);
    expect(resolveUnitElevation({ roomId: 'plain_room' }, floorData, roomMap)).toBe(5.51);
    expect(resolveUnitElevation({}, floorData, roomMap)).toBe(5.51);
    expect(resolveUnitElevation(undefined, floorData, {})).toBe(5.51);
  });

  it('resolves unitCeilingHeight in order: item.unitCeilingHeight -> room.unitCeilingHeight -> floorData.ceilingHeight', () => {
    expect(resolveUnitCeilingHeight({ roomId: '1a_2f_206', unitCeilingHeight: 2.1 }, floorData, roomMap)).toBe(2.1);
    expect(resolveUnitCeilingHeight({ roomId: '1a_2f_206' }, floorData, roomMap)).toBe(1.52);
    expect(resolveUnitCeilingHeight({ roomId: 'plain_room' }, floorData, roomMap)).toBe(2.15);
    expect(resolveUnitCeilingHeight({}, floorData, roomMap)).toBe(2.15);
    expect(resolveUnitCeilingHeight(undefined, floorData, {})).toBe(2.15);
  });
});

describe('RenovationStudio helpers: ceiling heights & preset opening isolation', () => {
  const makeMultiUnitHouse = () => ({
    floors: [
      {
        id: '-1F',
        elevation: -2.4,
        ceilingHeight: 2.2,
        rooms: [{ id: '135_b1', unitId: '135', unitCeilingHeight: 2.2 }]
      },
      {
        id: '2F',
        elevation: 5.51,
        ceilingHeight: 2.15,
        rooms: [
          { id: '1a_2f', unitId: '1a', unitCeilingHeight: 1.52 },
          { id: '1b_2f', unitId: '1b', unitCeilingHeight: 2.15 },
          { id: '1c_2f', unitId: '1c', unitCeilingHeight: 1.72 }
        ]
      },
      {
        id: '3F',
        elevation: 7.41,
        ceilingHeight: 2.1,
        rooms: [{ id: '1a_3f', unitId: '1a', unitCeilingHeight: 2.1 }]
      }
    ],
    walls: [
      { id: 'w_135_b1', floor: '-1F', unitId: '135', height: 2.2 },
      { id: 'w_1a_2f', floor: '2F', unitId: '1a', height: 1.52 },
      { id: 'w_1b_2f', floor: '2F', unitId: '1b', height: 2.15 },
      { id: 'w_1a_3f', floor: '3F', unitId: '1a', height: 2.1 }
    ],
    exterior: {
      roofCaps: [
        { floor: '2F', unitId: '1a', unitCeilingHeight: 1.52 },
        { floor: '2F', unitId: '1b', unitCeilingHeight: 2.15 },
        { floor: '3F', unitId: '1a', unitCeilingHeight: 2.1 }
      ]
    }
  });

  it('updates room.unitCeilingHeight, wall.height, roofCaps, and recomputes shared floor.ceilingHeight', () => {
    const house = makeMultiUnitHouse();

    // Lowering 1a on 2F to 1.40m must NOT lower shared 2F ceilingHeight below 1b's 2.15m
    const applied1a = applyFloorCeilingHeight(house, '2F', '1a', 1.4);
    expect(applied1a).toBe(1.4);
    const f2 = house.floors.find(f => f.id === '2F');
    expect(f2.rooms.find(r => r.unitId === '1a').unitCeilingHeight).toBe(1.4);
    expect(f2.rooms.find(r => r.unitId === '1b').unitCeilingHeight).toBe(2.15);
    expect(f2.ceilingHeight).toBe(2.15);
    expect(house.walls.find(w => w.id === 'w_1a_2f').height).toBe(1.4);
    expect(house.walls.find(w => w.id === 'w_1b_2f').height).toBe(2.15);
    expect(house.exterior.roofCaps.find(rc => rc.unitId === '1a' && rc.floor === '2F').unitCeilingHeight).toBe(1.4);

    // Raising 1b on 2F to 2.40m raises shared 2F ceilingHeight to 2.40m
    expect(applyFloorCeilingHeight(house, '2F', '1b', 2.4)).toBe(2.4);
    expect(f2.ceilingHeight).toBe(2.4);
    expect(house.walls.find(w => w.id === 'w_1b_2f').height).toBe(2.4);

    // Works for -1F (135) and 3F (1a), clamps to [1.0, 5.0], and handles invalid inputs
    expect(applyFloorCeilingHeight(house, '-1F', '135', 2.35)).toBe(2.35);
    expect(house.floors.find(f => f.id === '-1F').ceilingHeight).toBe(2.35);
    expect(house.walls.find(w => w.id === 'w_135_b1').height).toBe(2.35);

    expect(applyFloorCeilingHeight(house, '3F', '1a', 2.5)).toBe(2.5);
    expect(house.floors.find(f => f.id === '3F').ceilingHeight).toBe(2.5);
    expect(house.walls.find(w => w.id === 'w_1a_3f').height).toBe(2.5);
    expect(house.exterior.roofCaps.find(rc => rc.floor === '3F').unitCeilingHeight).toBe(2.5);

    expect(applyFloorCeilingHeight(house, '2F', 'all', 9.0)).toBe(5.0);
    expect(f2.ceilingHeight).toBe(5.0);
    expect(applyFloorCeilingHeight(house, 'missing', '1b', 2.5)).toBeNull();
    expect(applyFloorCeilingHeight(house, '2F', '1b', NaN)).toBeNull();
  });

  it('isolates current vs desired opening edits in getOpeningFieldValue / setOpeningFieldValue', () => {
    const op = { id: 'op1', type: 'door', offset: 0.5, width: 0.85, height: 2.08, sill: 0 };

    // Falls back to base values in desired when desired* are not yet set
    expect(getOpeningFieldValue(op, 'current', 'offset')).toBe(0.5);
    expect(getOpeningFieldValue(op, 'desired', 'offset')).toBe(0.5);

    // Editing in desired writes desired* fields only and keeps base current values untouched
    setOpeningFieldValue(op, 'desired', 'offset', 0.9);
    setOpeningFieldValue(op, 'desired', 'width', 1.1);
    setOpeningFieldValue(op, 'desired', 'height', 2.2);
    setOpeningFieldValue(op, 'desired', 'sill', 0.15);

    expect(op.offset).toBe(0.5);
    expect(op.width).toBe(0.85);
    expect(op.height).toBe(2.08);
    expect(op.sill).toBe(0);
    expect(op.desiredOffset).toBe(0.9);
    expect(op.desiredWidth).toBe(1.1);
    expect(op.desiredHeight).toBe(2.2);
    expect(op.desiredSill).toBe(0.15);

    expect(getOpeningFieldValue(op, 'current', 'width')).toBe(0.85);
    expect(getOpeningFieldValue(op, 'desired', 'width')).toBe(1.1);

    // Editing in current updates base fields without overwriting desired*
    setOpeningFieldValue(op, 'current', 'width', 0.92);
    expect(op.width).toBe(0.92);
    expect(op.desiredWidth).toBe(1.1);

    // Disallowed keys are ignored safely
    setOpeningFieldValue(op, 'desired', '__proto__', 123);
    expect(getOpeningFieldValue(op, 'desired', 'type')).toBeUndefined();
  });
});

describe('svgRenderer viewBox helpers', () => {
  const sampleHouse = {
    footprint: { width: 6.2, depth: 6.4 },
    estateBounds: { x1: 0, z1: -12, x2: 6.2, z2: 17.9 },
    unitsMeta: [
      { id: '1b', bounds: { x1: 0, z1: 0, x2: 6.2, z2: 6.4 } },
      { id: '1a', bounds: { x1: 0, z1: 6.4, x2: 6.2, z2: 17.9 } }
    ]
  };

  it('computes deterministic viewBox metrics for activeUnit, pan, and clamped zoom', () => {
    const vb1 = computePlanViewBox(sampleHouse, '1F', '1b', { x: 0, y: 0, zoom: 1 });
    expect(vb1.scale).toBe(82);
    expect(vb1.vw).toBeGreaterThanOrEqual(940);
    expect(vb1.vh).toBeGreaterThanOrEqual(1040);

    const vbZoomed = computePlanViewBox(sampleHouse, '1F', '1b', { x: 40, y: -25, zoom: 2 });
    expect(vbZoomed.vw).toBeCloseTo(vb1.vw / 2, 5);
    expect(vbZoomed.vh).toBeCloseTo(vb1.vh / 2, 5);
    expect(vbZoomed.vx).toBeCloseTo(vb1.cxPx - vbZoomed.vw / 2 - 40, 5);
    expect(vbZoomed.vy).toBeCloseTo(vb1.cyPx - vbZoomed.vh / 2 + 25, 5);

    const vbClamped = computePlanViewBox(sampleHouse, '1F', 'all', { x: 0, y: 0, zoom: 99 });
    const vbMax = computePlanViewBox(sampleHouse, '1F', 'all', { x: 0, y: 0, zoom: 5 });
    expect(vbClamped).toEqual(vbMax);
  });

  it('updates only the SVG viewBox attribute in updatePlanViewBox without touching children', () => {
    const sentinel = '<g id="existing-plan-children"></g>';
    const attrs = {};
    const mockSvg = {
      innerHTML: sentinel,
      children: [{ id: 'existing-plan-children' }],
      setAttribute(k, v) {
        attrs[k] = v;
      }
    };

    const vb = updatePlanViewBox(mockSvg, {
      house: sampleHouse,
      floor: '1F',
      activeUnit: '1b',
      planPan: { x: 15, y: -10, zoom: 1.5 }
    });

    expect(attrs.viewBox).toBe(`${vb.vx} ${vb.vy} ${vb.vw} ${vb.vh}`);
    expect(mockSvg.innerHTML).toBe(sentinel);
    expect(mockSvg.children).toHaveLength(1);
    expect(updatePlanViewBox(null, { house: sampleHouse })).toBeNull();
  });
});
