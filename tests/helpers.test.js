import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { MATERIAL_OPTIONS, normalizeMaterialKey } from '../src/materials/proceduralMaterials.js';
import { resolveWallMaterials } from '../src/scene/wallBuilder.js';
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
});
