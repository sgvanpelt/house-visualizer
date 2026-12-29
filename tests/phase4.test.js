import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';

import {
  composeEstate,
  composeFullEstate,
  estateManifest,
  UNIT_DATA
} from '../src/data/composeEstate.js';
import {
  computeFloorAreaSqM,
  computeNetWallAreaSqM,
  computeScenarioTakeoff
} from '../src/utils/takeoff.js';
import {
  AUTOSAVE_STORAGE_KEY,
  applyAutosavedUnitMerge,
  createAutosaveController,
  loadAutosaveSnapshot,
  parseDeepLinkParams
} from '../src/utils/persistence.js';
import { generateGeminiDiff } from '../src/utils/geminiDiff.js';
import {
  createBeforeAfterController,
  updatePlanSplitClip
} from '../src/features/beforeAfter.js';
import { createGuidedTourController } from '../src/features/guidedTour.js';
import { createTapeMeasureController } from '../src/features/tapeMeasure.js';
import { createPinNotesController } from '../src/features/pinNotes.js';
import {
  computeMiniMapTransform,
  createMiniMapController,
  findRoomAtPoint,
  miniMapToWorld,
  worldToMiniMap
} from '../src/features/miniMap.js';
import {
  sampleFloorElevation,
  sampleFloorElevationDetail,
  WalkController
} from '../src/walk/collision.js';
import {
  createCatalogFixture,
  createScenario,
  deleteScenario,
  getOpeningFieldValue,
  nudgeFixture,
  renameScenario,
  RenovationStudio,
  rotateFixture,
  setOpeningFieldValue,
  toggleFixtureScenarioVisibility
} from '../src/editor/renovationStudio.js';
import {
  buildWallMesh,
  resolveOpeningDescriptor,
  resolveOpeningDims,
  resolveOpeningStyle,
  resolveOpeningType,
  resolveWallMaterials
} from '../src/scene/wallBuilder.js';
import { buildHouseScene } from '../src/scene/buildHouse.js';
import { renderPlanSVG } from '../src/plan/svgRenderer.js';
import { validateHouseSnapshot } from '../src/utils/houseValidation.js';

function createMemoryStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem: key => (store.has(key) ? store.get(key) : null),
    setItem: (key, val) => store.set(key, String(val)),
    removeItem: key => store.delete(key),
    clear: () => store.clear(),
    _map: store
  };
}

function createMockElement(tagName = 'div', id = '') {
  const listeners = new Map();
  const classes = new Set();
  const attrs = new Map();
  const children = [];
  let _innerHTML = '';

  const el = {
    tagName: tagName.toUpperCase(),
    id,
    style: {},
    dataset: {},
    children,
    textContent: '',
    clientWidth: 800,
    clientHeight: 600,
    classList: {
      add: (...cls) => cls.forEach(c => classes.add(c)),
      remove: (...cls) => cls.forEach(c => classes.delete(c)),
      toggle: (c, force) => {
        const next = force !== undefined ? Boolean(force) : !classes.has(c);
        if (next) classes.add(c);
        else classes.delete(c);
        return next;
      },
      contains: c => classes.has(c)
    },
    setAttribute: (k, v) => attrs.set(k, String(v)),
    getAttribute: k => attrs.get(k) ?? null,
    appendChild: child => {
      children.push(child);
      child.parentNode = el;
      return child;
    },
    append: (...nodes) => nodes.forEach(n => el.appendChild(n)),
    replaceChildren: (...nodes) => {
      children.length = 0;
      nodes.forEach(n => el.appendChild(n));
    },
    querySelector: sel => {
      if (sel.startsWith('#')) {
        const targetId = sel.slice(1);
        return children.find(c => c.id === targetId) || null;
      }
      return null;
    },
    closest: () => null,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 200, right: 200, bottom: 200 }),
    addEventListener: (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener: (type, fn) => {
      if (!listeners.has(type)) return;
      listeners.set(type, listeners.get(type).filter(f => f !== fn));
    },
    dispatchEvent: ev => {
      const e = { target: el, stopPropagation() {}, preventDefault() {}, ...ev };
      for (const fn of listeners.get(e.type) || []) fn(e);
    },
    get innerHTML() {
      return _innerHTML;
    },
    set innerHTML(val) {
      _innerHTML = String(val);
    }
  };
  return el;
}

function withMockDom(elementsById = {}) {
  const body = createMockElement('body');
  const winListeners = new Map();

  const mockDoc = {
    body,
    getElementById: id => elementsById[id] ?? null,
    createElement: tag => createMockElement(tag),
    createElementNS: (_ns, tag) => createMockElement(tag)
  };

  const mockWin = {
    innerWidth: 1200,
    innerHeight: 800,
    location: { search: '', pathname: '/', hash: '', href: 'http://localhost/' },
    history: { replaceState: vi.fn() },
    addEventListener: (t, fn) => {
      if (!winListeners.has(t)) winListeners.set(t, []);
      winListeners.get(t).push(fn);
    },
    removeEventListener: (t, fn) => {
      if (!winListeners.has(t)) return;
      winListeners.set(t, winListeners.get(t).filter(f => f !== fn));
    },
    dispatch: (type, ev = {}) => {
      for (const fn of winListeners.get(type) || []) fn(ev);
    }
  };

  vi.stubGlobal('document', mockDoc);
  vi.stubGlobal('window', mockWin);

  return {
    mockDoc,
    mockWin,
    restore() {
      vi.unstubAllGlobals();
    }
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Phase 4 takeoff.js', () => {
  it('computes floor area via shoelace polygon and rectangular bounds', () => {
    // 4m x 3m rectangle minus 1m x 1m corner = 11 m² L-shape
    const lRoom = {
      id: 'r_l',
      polygon: [
        [0, 0],
        [4, 0],
        [4, 2],
        [3, 2],
        [3, 3],
        [0, 3]
      ]
    };
    expect(computeFloorAreaSqM(lRoom)).toBeCloseTo(11, 5);

    const rectRoom = { id: 'r_rect', bounds: { x1: 1.5, z1: 2.0, x2: 4.5, z2: 6.0 } };
    expect(computeFloorAreaSqM(rectRoom)).toBeCloseTo(12, 5);

    expect(computeFloorAreaSqM({ polygon: [[0, 0], [1, 1]] })).toBe(0);
    expect(computeFloorAreaSqM(null)).toBe(0);
  });

  it('computes net wall area subtracting openings and honoring removed walls & scenario overrides', () => {
    const house = {
      floors: [{ id: '1F', elevation: 0, ceilingHeight: 2.8, rooms: [] }]
    };
    const wall = {
      id: 'w1',
      floor: '1F',
      x1: 0,
      z1: 0,
      x2: 4,
      z2: 0,
      height: 2.8,
      openings: [
        { id: 'd1', type: 'door', offset: 0.5, width: 1.0, height: 2.0 },
        {
          id: 'w1_win',
          type: 'window',
          offset: 2.0,
          width: 1.0,
          height: 1.0,
          sill: 0.8,
          presetOverrides: {
            alt: { width: 1.5, height: 1.2 },
            no_win: { removed: true }
          }
        }
      ],
      presetOverrides: {
        tall: { height: 3.0 },
        demolished: { removed: true }
      }
    };

    // Gross = 4 * 2.8 = 11.2; openings = 2.0 + 1.0 = 3.0 => 8.2
    expect(computeNetWallAreaSqM(wall, house, 'current')).toBeCloseTo(8.2, 5);
    // Tall scenario: 4 * 3.0 - 3.0 = 9.0
    expect(computeNetWallAreaSqM(wall, house, 'tall')).toBeCloseTo(9.0, 5);
    // Alt opening: 11.2 - (2.0 + 1.8) = 7.4
    expect(computeNetWallAreaSqM(wall, house, 'alt')).toBeCloseTo(7.4, 5);
    // Removed opening: 11.2 - 2.0 = 9.2
    expect(computeNetWallAreaSqM(wall, house, 'no_win')).toBeCloseTo(9.2, 5);
    // Removed wall via presetOverrides or removedInScenarios
    expect(computeNetWallAreaSqM(wall, house, 'demolished')).toBe(0);
    expect(computeNetWallAreaSqM({ ...wall, removedInScenarios: ['sc_x'] }, house, 'sc_x')).toBe(0);
    expect(computeNetWallAreaSqM({ ...wall, removed: true }, house, 'current')).toBe(0);
  });

  it('computes scenario takeoff with unit filtering, paintable m², and demolished/added wall m', () => {
    const house = {
      floors: [
        {
          id: '1F',
          elevation: 0,
          ceilingHeight: 2.5,
          rooms: [
            { id: 'r1b', unitId: '1b', name: '1b Room', bounds: { x1: 0, z1: 0, x2: 4, z2: 3 } },
            { id: 'r1a', unitId: '1a', name: '1a Room', bounds: { x1: 0, z1: 6, x2: 5, z2: 10 } }
          ]
        }
      ],
      walls: [
        {
          id: 'w_keep',
          unitId: '1b',
          floor: '1F',
          x1: 0,
          z1: 0,
          x2: 4,
          z2: 0,
          height: 2.5,
          exterior: true,
          sideARoom: 'r1b',
          sideA: 'white_plaster',
          sideB: 'dutch_brown_brick',
          openings: [{ id: 'op1', type: 'door', offset: 1, width: 1.0, height: 2.0 }]
        },
        {
          id: 'w_demo',
          unitId: '1b',
          floor: '1F',
          x1: 0,
          z1: 3,
          x2: 3,
          z2: 3,
          height: 2.5,
          sideA: 'white_plaster',
          sideB: 'cream_marble_tile_with_border',
          removedInScenarios: ['desired'],
          openings: []
        },
        {
          id: 'w_add',
          unitId: '1b',
          floor: '1F',
          x1: 1,
          z1: 0,
          x2: 1,
          z2: 2,
          height: 2.5,
          presetOnly: 'desired',
          sideA: 'navy_accent_wall',
          sideB: 'white_plaster',
          openings: []
        },
        {
          id: 'w_1a',
          unitId: '1a',
          floor: '1F',
          x1: 0,
          z1: 6,
          x2: 5,
          z2: 6,
          height: 2.5,
          sideA: 'white_plaster',
          sideB: 'white_plaster',
          openings: []
        }
      ],
      renovationPresets: { current: { roomOverrides: {} }, desired: { roomOverrides: {} } }
    };

    const cur1b = computeScenarioTakeoff(house, 'current', 'current', '1b');
    expect(cur1b.totalFloorSqM).toBe(12);
    expect(cur1b.rooms).toHaveLength(1);
    // w_keep net = 4*2.5 - 2 = 8 (1 interior side white_plaster; outdoor brick skipped); w_demo net = 7.5 (both sides)
    expect(cur1b.totalWallSqM).toBe(15.5);
    expect(cur1b.paintableByMaterial.white_plaster).toBe(15.5);
    expect(cur1b.paintableByMaterial.cream_marble_tile_with_border).toBe(7.5);
    expect(cur1b.paintableByMaterial.dutch_brown_brick).toBeUndefined();
    expect(cur1b.demolishedWallMeters).toBe(0);
    expect(cur1b.addedWallMeters).toBe(0);

    const des1b = computeScenarioTakeoff(house, 'desired', 'current', '1b');
    expect(des1b.demolishedWallMeters).toBe(3);
    expect(des1b.addedWallMeters).toBe(2);
    // w_keep (8) + w_add (5) = 13 total net wall
    expect(des1b.totalWallSqM).toBe(13);
    expect(des1b.paintableByMaterial.navy_accent_wall).toBe(5);
    expect(des1b.paintableByMaterial.white_plaster).toBe(13);

    const allCur = computeScenarioTakeoff(house, 'current', 'current', 'all');
    expect(allCur.totalFloorSqM).toBe(32);
    expect(allCur.rooms).toHaveLength(2);
  });
});

describe('Phase 4 persistence.js', () => {
  it('parses deep-link query params safely and rejects invalid tokens', () => {
    expect(
      parseDeepLinkParams('?unit=1a&mode=interior&floor=2F&scenario=desired&cam=4')
    ).toEqual({
      unit: '1a',
      mode: 'interior',
      floor: '2F',
      scenario: 'desired',
      cam: 4
    });

    expect(parseDeepLinkParams('?unit=135&floor=-1F&preset=custom_1&cam=hall_view')).toEqual({
      unit: '135',
      mode: null,
      floor: '-1F',
      scenario: 'custom_1',
      cam: 'hall_view'
    });

    expect(
      parseDeepLinkParams('?unit=<script>&mode=hacked&floor=bad&scenario=../x&cam=bad cam!')
    ).toEqual({
      unit: null,
      mode: null,
      floor: null,
      scenario: null,
      cam: null
    });
  });

  it('rejects polluted or invalid JSON in loadAutosaveSnapshot and loads valid snapshots', () => {
    const polluted = createMemoryStorage({
      [AUTOSAVE_STORAGE_KEY]:
        '{"house":{"__proto__":{"pwn":1},"floors":[{"id":"1F","elevation":0,"ceilingHeight":2.7}],"walls":[]}}'
    });
    expect(loadAutosaveSnapshot(polluted)).toBeNull();

    const invalidBounds = createMemoryStorage({
      [AUTOSAVE_STORAGE_KEY]: JSON.stringify({
        house: { floors: [{ id: '1F', elevation: 0, ceilingHeight: 99 }], walls: [] }
      })
    });
    expect(loadAutosaveSnapshot(invalidBounds)).toBeNull();

    const corrupt = createMemoryStorage({ [AUTOSAVE_STORAGE_KEY]: '{not valid json' });
    expect(loadAutosaveSnapshot(corrupt)).toBeNull();

    const validStorage = createMemoryStorage({
      [AUTOSAVE_STORAGE_KEY]: JSON.stringify({
        house: {
          unitsMeta: [{ id: '1b', offset: [0, 0] }],
          floors: [{ id: '1F', elevation: 2.56, ceilingHeight: 2.75, rooms: [] }],
          walls: [],
          activePreset: 'desired'
        },
        scenario: 'desired',
        pins: [{ id: 'p1', note: 'Check tile' }],
        updatedAt: 1700000000000
      })
    });
    const loaded = loadAutosaveSnapshot(validStorage);
    expect(loaded).not.toBeNull();
    expect(loaded.scenario).toBe('desired');
    expect(loaded.pins).toHaveLength(1);
    expect(loaded.house.loadedUnits).toBeInstanceOf(Set);
    expect(loaded.house.loadedUnits.has('1b')).toBe(true);
  });

  it('debounces saves, tracks unsaved changes, and clears storage in createAutosaveController', () => {
    vi.useFakeTimers();
    const storage = createMemoryStorage();
    const statuses = [];
    const ctrl = createAutosaveController({
      delayMs: 500,
      storage,
      onStatusChange: s => statuses.push(s)
    });

    const baseHouse = {
      activePreset: 'current',
      floors: [{ id: '1F', elevation: 0, ceilingHeight: 2.75, rooms: [] }],
      walls: [{ id: 'w1', floor: '1F', x1: 0, z1: 0, x2: 3, z2: 0 }]
    };
    const editedHouse = JSON.parse(JSON.stringify(baseHouse));
    expect(ctrl.hasUnsavedChanges(editedHouse, baseHouse)).toBe(false);

    editedHouse.walls[0].x2 = 3.5;
    expect(ctrl.hasUnsavedChanges(editedHouse, baseHouse)).toBe(true);

    ctrl.scheduleSave({ house: editedHouse, scenario: 'current', pins: [] });
    expect(storage.getItem(AUTOSAVE_STORAGE_KEY)).toBeNull();
    vi.advanceTimersByTime(499);
    expect(storage.getItem(AUTOSAVE_STORAGE_KEY)).toBeNull();
    vi.advanceTimersByTime(2);
    expect(storage.getItem(AUTOSAVE_STORAGE_KEY)).not.toBeNull();
    expect(statuses).toEqual(['saving', 'saved']);

    ctrl.clearAutosave();
    expect(storage.getItem(AUTOSAVE_STORAGE_KEY)).toBeNull();
    expect(statuses.at(-1)).toBe('cleared');
  });

  it('preserves autosaved unit edits while merging baseline during lazy-load', async () => {
    await composeFullEstate();
    const stateHouse = composeEstate(estateManifest, { '1b': UNIT_DATA['1b'] });
    const baselineHouse = composeEstate(estateManifest, { '1b': UNIT_DATA['1b'] });

    // Simulate autosaved edit already present on unit 1a inside stateHouse
    stateHouse.unitsMeta.push({
      id: '1a',
      offset: [0, 6.4],
      bounds: { x1: 0, z1: 6.4, x2: 6.2, z2: 17.9 },
      floors: ['1F', '2F', '3F']
    });
    stateHouse.walls.push({
      id: '1a_custom_autosaved_wall',
      unitId: '1a',
      floor: '1F',
      x1: 1,
      z1: 7.4,
      x2: 3,
      z2: 7.4
    });

    const merge1a = applyAutosavedUnitMerge(stateHouse, baselineHouse, '1a', UNIT_DATA['1a']);
    expect(merge1a.preservedAutosave).toBe(true);
    expect(merge1a.mergedBaseline).toBe(true);
    expect(merge1a.mergedState).toBe(false);
    expect(stateHouse.walls.some(w => w.id === '1a_custom_autosaved_wall')).toBe(true);
    expect(stateHouse.walls.filter(w => w.unitId === '1a')).toHaveLength(1);
    expect(baselineHouse.walls.some(w => w.unitId === '1a')).toBe(true);

    // Merging unit 1c (not yet in stateHouse) merges into both
    const merge1c = applyAutosavedUnitMerge(stateHouse, baselineHouse, '1c', UNIT_DATA['1c']);
    expect(merge1c.preservedAutosave).toBe(false);
    expect(merge1c.mergedBaseline).toBe(true);
    expect(merge1c.mergedState).toBe(true);
    expect(stateHouse.walls.some(w => w.unitId === '1c')).toBe(true);
    expect(baselineHouse.walls.some(w => w.unitId === '1c')).toBe(true);
  });
});

describe('Phase 4 geminiDiff.js', () => {
  it('subtracts unit offsets to output unit-local coords across walls, openings, fixtures, ceilings, and scenarios', () => {
    const baselineHouse = {
      unitsMeta: [
        { id: '1b', offset: [0, 0] },
        { id: '1a', offset: [0, 6.4] }
      ],
      floors: [
        {
          id: '1F',
          elevation: 2.56,
          ceilingHeight: 2.75,
          rooms: [{ id: '2.02', unitId: '1a', unitCeilingHeight: 2.75 }]
        }
      ],
      walls: [
        {
          id: '1a_w1',
          unitId: '1a',
          floor: '1F',
          x1: 1.0,
          z1: 8.4,
          x2: 4.0,
          z2: 8.4,
          thickness: 0.14,
          sideA: 'white_plaster',
          sideB: 'white_plaster',
          openings: [
            { id: 'op_1a', type: 'door', offset: 0.5, width: 0.85, height: 2.08 }
          ]
        }
      ],
      fixtures: [
        {
          id: 'fx_1a_sofa',
          unitId: '1a',
          floor: '1F',
          roomId: '2.02',
          kind: 'seating_table',
          pos: [2.5, 9.4],
          rotY: 0
        }
      ],
      renovationPresets: {
        current: { label: 'Current', roomOverrides: {} },
        desired: { label: 'Desired', roomOverrides: {} }
      }
    };

    const house = JSON.parse(JSON.stringify(baselineHouse));
    // Identical diff check
    expect(
      generateGeminiDiff({ house, baselineHouse, activeUnit: '1a', activeScenario: 'current' })
    ).toContain('_No differences detected relative to baseline._');

    // Mutate ceiling, wall coords, opening, fixture, and add scenario
    house.floors[0].rooms[0].unitCeilingHeight = 2.95;
    house.walls[0].x2 = 4.5;
    house.walls[0].openings[0].width = 1.05;
    house.fixtures[0].pos = [3.0, 9.9];
    house.fixtures[0].rotY = 1.57;
    house.renovationPresets.opt_a = { label: 'Option A', roomOverrides: {} };

    const md = generateGeminiDiff({
      house,
      baselineHouse,
      activeUnit: '1a',
      activeScenario: 'opt_a'
    });

    expect(md).toContain('## Ceiling Heights');
    expect(md).toContain('`2.75 m` -> `2.95 m`');
    expect(md).toContain('## Walls');
    // World z=8.4 minus 1a offset z=6.4 => local z=2
    expect(md).toContain('(1, 2)->(4, 2) to (1, 2)->(4.5, 2)');
    expect(md).toContain('## Openings');
    expect(md).toContain('width: `0.85` -> `1.05`');
    expect(md).toContain('## Fixtures & Furniture');
    // World [2.5, 9.4] -> [3.0, 9.9] minus [0, 6.4] => local (2.5, 3) -> (3, 3.5)
    expect(md).toContain('pos (2.5, 3) -> (3, 3.5)');
    expect(md).toContain('## Renovation Scenarios');
    expect(md).toContain('ADDED SCENARIO');
    expect(md).toContain('`opt_a`');
  });
});

describe('Phase 4 beforeAfter.js', () => {
  it('clamps splitRatio, updates plan clip & handle, switches scenarios, and runs renderDualScissor safely', () => {
    const compareSvg = createMockElement('svg', 'plan-svg-compare');
    const wipeHandle = createMockElement('div', 'wipe-handle');
    const wipeOverlay = createMockElement('div', 'wipe-overlay');
    const labelA = createMockElement('span', 'wipe-label-a');
    const labelB = createMockElement('span', 'wipe-label-b');
    const dom = withMockDom({
      'plan-svg-compare': compareSvg,
      'wipe-handle': wipeHandle,
      'wipe-overlay': wipeOverlay,
      'wipe-label-a': labelA,
      'wipe-label-b': labelB
    });

    try {
      const clipped = updatePlanSplitClip(compareSvg, 1.5);
      expect(clipped).toBe(1);
      expect(compareSvg.style.clipPath).toBe('inset(0 0 0 100.00%)');
      expect(wipeHandle.style.left).toBe('100.00%');
      expect(wipeHandle.getAttribute('aria-valuenow')).toBe('100');

      const state = {
        house: {
          renovationPresets: {
            current: { label: 'Current' },
            desired: { label: 'Desired' },
            alt: { label: 'Alt Option' }
          }
        }
      };

      const scene = new THREE.Scene();
      const meshA = new THREE.Mesh();
      meshA.userData.presetScope = 'A';
      meshA.visible = true;
      const meshB = new THREE.Mesh();
      meshB.userData.presetScope = 'B';
      meshB.visible = false;
      const meshBoth = new THREE.Mesh();
      meshBoth.userData.presetScope = 'both';
      meshBoth.visible = true;
      scene.add(meshA, meshB, meshBoth);

      const camera = new THREE.PerspectiveCamera();
      const passScopes = [];
      const scissorCalls = [];
      const scissorTestStates = [];

      const renderer = {
        autoClear: true,
        getSize: v => v.set(1000, 500),
        clear: vi.fn(),
        setScissorTest: val => scissorTestStates.push(val),
        setScissor: (x, y, w, h) => scissorCalls.push([x, y, w, h]),
        render: () => {
          passScopes.push({ a: meshA.visible, b: meshB.visible, both: meshBoth.visible });
        }
      };

      const requestRender = vi.fn();
      const onChange = vi.fn();
      const ba = createBeforeAfterController({
        state,
        renderer,
        scene,
        camera,
        onChange,
        requestRender
      });

      expect(ba.toggle(true)).toBe(true);
      expect(ba.isEnabled()).toBe(true);
      expect(wipeOverlay.classList.contains('hidden')).toBe(false);

      ba.setScenarios({ scenarioA: 'current', scenarioB: 'alt' });
      expect(labelA.textContent).toBe('Current');
      expect(labelB.textContent).toBe('Alt Option');

      expect(ba.setSplitRatio(-5)).toBe(0.02);
      expect(ba.setSplitRatio(99)).toBe(0.98);
      expect(ba.setSplitRatio(0.4)).toBe(0.4);

      ba.renderDualScissor();
      expect(passScopes).toEqual([
        { a: true, b: false, both: true },
        { a: false, b: true, both: true }
      ]);
      expect(scissorCalls).toEqual([
        [0, 0, 400, 500],
        [400, 0, 600, 500]
      ]);
      expect(scissorTestStates).toEqual([true, false]);
      expect(renderer.autoClear).toBe(true);
      expect(meshA.visible).toBe(true);
      expect(meshB.visible).toBe(false);

      ba.dispose();
    } finally {
      dom.restore();
    }
  });
});

describe('Phase 4 guidedTour.js', () => {
  it('supports start, next, prev, stop, m² badge rendering, and preset cycling', () => {
    const tourCard = createMockElement('div', 'tour-card');
    const dom = withMockDom({ 'tour-card': tourCard });

    try {
      const state = {
        mode: '3d',
        activeUnit: '1b',
        beforeAfter: { enabled: false },
        house: {
          floors: [
            {
              id: '1F',
              rooms: [
                { id: '1.05', bounds: { x1: 0, z1: 0, x2: 4, z2: 5 } }, // 20 m²
                { id: '1.06', bounds: { x1: 0, z1: 0, x2: 3, z2: 2 } } // 6 m²
              ]
            }
          ],
          cameraPresets: [
            { id: 'cam_living', label: 'Living Room', floor: '1F', roomId: '1.05', unitId: '1b', pos: [1, 1.6, 1], lookAt: [2, 1.6, 2] },
            { id: 'cam_kitchen', label: 'Kitchen', floor: '1F', roomId: '1.06', unitId: '1b', pos: [2, 1.6, 4], lookAt: [3, 1.6, 5] }
          ]
        }
      };

      const applyInteriorPreset = vi.fn();
      const setMode = vi.fn(m => {
        state.mode = m;
      });
      const onStateChange = vi.fn();

      const tour = createGuidedTourController({
        state,
        getPresetsForActiveUnit: () =>
          state.house.cameraPresets.map((p, idx) => ({ p, idx })),
        computeRoomAreaSqM: computeFloorAreaSqM,
        applyInteriorPreset,
        setMode,
        onStateChange
      });

      expect(tour.start(0)).toBe(true);
      expect(tour.isActive()).toBe(true);
      expect(setMode).toHaveBeenCalledWith('interior', { animate: false });
      expect(applyInteriorPreset).toHaveBeenLastCalledWith(0, true, 550);
      expect(tourCard.innerHTML).toContain('Living Room');
      expect(tourCard.innerHTML).toContain('20.0 m²');
      expect(tourCard.innerHTML).toContain('1 / 2');
      expect(dom.mockDoc.body.classList.contains('tour-active')).toBe(true);

      // Next -> wraps from 1 back to 0 on second next
      tour.next();
      expect(applyInteriorPreset).toHaveBeenLastCalledWith(1, true, 550);
      expect(tourCard.innerHTML).toContain('Kitchen');
      expect(tourCard.innerHTML).toContain('6.0 m²');
      expect(tourCard.innerHTML).toContain('2 / 2');

      tour.next();
      expect(applyInteriorPreset).toHaveBeenLastCalledWith(0, true, 550);

      // Prev wraps backwards 0 -> 1
      tour.prev();
      expect(applyInteriorPreset).toHaveBeenLastCalledWith(1, true, 550);

      tour.stop();
      expect(tour.isActive()).toBe(false);
      expect(tourCard.classList.contains('hidden')).toBe(true);
      expect(dom.mockDoc.body.classList.contains('tour-active')).toBe(false);

      tour.dispose();
    } finally {
      dom.restore();
    }
  });
});

describe('Phase 4 tapeMeasure.js', () => {
  it('snaps 2D plan taps within <= 0.15m to wall endpoints and computes ΔX, ΔZ, and total', () => {
    const planSvg = createMockElement('svg', 'plan-svg');
    const readoutEl = createMockElement('div', 'measure-readout');
    const dom = withMockDom({
      'plan-svg': planSvg,
      'measure-readout': readoutEl
    });

    try {
      const state = {
        mode: 'plan',
        floor: '1F',
        activeUnit: '1b',
        planPan: { x: 0, y: 0, zoom: 1 },
        house: {
          footprint: { width: 6.2, depth: 6.4 },
          floors: [{ id: '1F', elevation: 2.56, ceilingHeight: 2.75, rooms: [] }],
          walls: [
            { id: 'w1', unitId: '1b', floor: '1F', x1: 1.0, z1: 2.0, x2: 4.0, z2: 2.0 },
            { id: 'w2', unitId: '1b', floor: '1F', x1: 4.0, z1: 2.0, x2: 4.0, z2: 6.0 }
          ]
        }
      };

      const scene = new THREE.Scene();
      const requestRender = vi.fn();
      const tape = createTapeMeasureController({
        state,
        scene,
        camera: new THREE.PerspectiveCamera(),
        requestRender
      });

      expect(tape.toggle(true)).toBe(true);

      // Tap within 0.15m of (1.0, 2.0) -> snaps to (1.0, 2.0)
      const p1Res = tape.handlePointerTapPlan(1.08, 2.06);
      expect(p1Res.snapped).toBe(true);
      expect(p1Res.point1.x).toBe(1.0);
      expect(p1Res.point1.z).toBe(2.0);

      // Tap within 0.15m of (4.0, 6.0) -> snaps to (4.0, 6.0) => 3-4-5 triangle!
      const p2Res = tape.handlePointerTapPlan(3.92, 6.05);
      expect(p2Res.snapped).toBe(true);
      expect(p2Res.dx).toBeCloseTo(3.0, 5);
      expect(p2Res.dz).toBeCloseTo(4.0, 5);
      expect(p2Res.dy).toBeCloseTo(0.0, 5);
      expect(p2Res.total).toBeCloseTo(5.0, 5);
      expect(readoutEl.textContent).toContain('Total: 5.00 m');

      // Tap far away (> 0.15m) -> starts a new measurement without snapping
      const p3Res = tape.handlePointerTapPlan(2.5, 4.0);
      expect(p3Res.snapped).toBe(false);
      expect(p3Res.point1.x).toBe(2.5);
      expect(p3Res.point1.z).toBe(4.0);

      tape.clear();
      expect(tape.getMeasurement()).toBeNull();
      tape.dispose();
    } finally {
      dom.restore();
    }
  });
});

describe('Phase 4 pinNotes.js', () => {
  it('converts world coords to unit-local, persists in localStorage, and exports Gemini Markdown', () => {
    const dom = withMockDom();
    const storage = createMemoryStorage();
    vi.stubGlobal('localStorage', storage);
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });

    try {
      const unitOffsets = {
        '1a': { id: '1a', offset: [0, 6.4] },
        '1b': { id: '1b', offset: [0, 0] }
      };
      const state = { activeUnit: '1a', floor: '1F', preset: 'desired' };

      const pinsCtrl = createPinNotesController({
        state,
        getUnitMeta: uid => unitOffsets[uid],
        getActiveCameraPresetId: () => 'cam_1a_living'
      });

      const pin = pinsCtrl.addPinFromHit({
        worldPos: [2.25, 3.8, 9.9], // 1a offset [0, 6.4] => local [2.25, 3.8, 3.5]
        unitId: '1a',
        floor: '1F',
        roomId: '2.02',
        wallId: '1a_w_west',
        wallOffset: 1.45,
        note: 'Add matte black sconce'
      });

      expect(pin.localPos).toEqual([2.25, 3.8, 3.5]);
      expect(pin.worldPos).toEqual([2.25, 3.8, 9.9]);
      expect(storage.getItem('dutch-townhouse-pins-v1')).toContain('Add matte black sconce');

      // Reload a fresh controller from localStorage
      const reloadedCtrl = createPinNotesController({
        state,
        getUnitMeta: uid => unitOffsets[uid]
      });
      expect(reloadedCtrl.getPins()).toHaveLength(1);
      expect(reloadedCtrl.getPins()[0].localPos).toEqual([2.25, 3.8, 3.5]);

      const md = reloadedCtrl.exportGeminiPrompt();
      expect(md).toContain('# Architectural Pin Notes for Gemini');
      expect(md).toContain('- [ ] **Pin #1**');
      expect(md).toContain('unit `1a`');
      expect(md).toContain('floor `1F`');
      expect(md).toContain('room `2.02`');
      expect(md).toContain('wall `1a_w_west` @ offset `1.45 m`');
      expect(md).toContain('local `(2.250, 3.800, 3.500)`');
      expect(md).toContain('cam `cam_1a_living`');
      expect(md).toContain('Add matte black sconce');
      expect(writeText).toHaveBeenCalledWith(md);

      expect(reloadedCtrl.deletePin(pin.id)).toBe(true);
      expect(reloadedCtrl.getPins()).toHaveLength(0);
      reloadedCtrl.dispose();
      pinsCtrl.dispose();
    } finally {
      dom.restore();
    }
  });
});

describe('Phase 4 miniMap.js', () => {
  it('maps world <-> mini-map coords accurately and hits rooms in findRoomAtPoint & click teleport', () => {
    const dom = withMockDom();
    try {
      const house = {
        floors: [
          {
            id: '1F',
            rooms: [
              { id: 'r_rect', unitId: '1b', bounds: { x1: 0, z1: 0, x2: 3, z2: 4 } },
              {
                id: 'r_poly',
                unitId: '1b',
                polygon: [
                  [3, 0],
                  [6, 0],
                  [6, 4],
                  [3, 4]
                ]
              }
            ]
          }
        ],
        walls: [
          { id: 'w1', unitId: '1b', floor: '1F', x1: 0, z1: 0, x2: 6, z2: 0, openings: [] }
        ]
      };

      const transform = computeMiniMapTransform(house, '1F', '1b', 200, 0.65);
      const [sx, sy] = worldToMiniMap(2.25, 3.1, transform);
      const [wx, wz] = miniMapToWorld(sx, sy, transform);
      expect(wx).toBeCloseTo(2.25, 5);
      expect(wz).toBeCloseTo(3.1, 5);

      const rooms = house.floors[0].rooms;
      expect(findRoomAtPoint(rooms, 1.5, 2.0)?.id).toBe('r_rect');
      expect(findRoomAtPoint(rooms, 4.5, 2.0)?.id).toBe('r_poly');
      expect(findRoomAtPoint(rooms, -0.04, 2.0, 0.05)?.id).toBe('r_rect');
      expect(findRoomAtPoint(rooms, 10, 10, 0.05)).toBeNull();

      const containerEl = createMockElement('div', 'minimap-container');
      const onTeleport = vi.fn();
      const mini = createMiniMapController({
        containerEl,
        getHouse: () => house,
        getFloor: () => '1F',
        getActiveUnit: () => '1b',
        getCameraState: () => ({ x: 1.5, z: 2.0, yaw: 0, fov: 66 }),
        onTeleport
      });

      mini.setVisible(true);
      expect(mini.isVisible()).toBe(true);
      expect(mini.toggleCollapsed()).toBe(true);
      expect(mini.toggleCollapsed()).toBe(false);

      // Click at mini-map coordinate matching world (4.5, 2.0) -> teleports into r_poly
      const [tx, ty] = worldToMiniMap(4.5, 2.0, mini.getTransform());
      const svgEl = containerEl.children[1].children[0];
      svgEl.dispatchEvent({ type: 'pointerdown', clientX: tx, clientY: ty });
      svgEl.dispatchEvent({ type: 'click', clientX: tx, clientY: ty });
      expect(onTeleport).toHaveBeenCalledTimes(1);
      expect(onTeleport.mock.calls[0][0]).toBeCloseTo(4.5, 2);
      expect(onTeleport.mock.calls[0][1]).toBeCloseTo(2.0, 2);
      expect(onTeleport.mock.calls[0][2].id).toBe('r_poly');

      mini.destroy();
    } finally {
      dom.restore();
    }
  });
});

describe('Phase 4 WalkController (collision.js)', () => {
  it('samples raised room floorOffset (1.05b +0.34m, 135 +0.60m) and stair ramps', async () => {
    const house = await composeFullEstate();

    // 1b 1.05b Bar Lounge (+0.34m above 1F 2.56m => 2.90m)
    const barElev = sampleFloorElevation(house, 1.16, -1.5, '1F', '1b');
    expect(barElev).toBeCloseTo(2.56 + 0.34, 2);

    // 135 raised mid-store (+0.60m above 0F 0.00m => 0.60m)
    const raised135 = sampleFloorElevation(house, 2.6, 5.4, '0F', '135');
    expect(raised135).toBeCloseTo(0.6, 2);

    // Straight stair ramp (0F -> 1F, 1b entry stair)
    const stair0to1 = house.stairs.find(s => s.id === 'stair_0f_to_1f');
    expect(stair0to1).toBeDefined();
    const midX = (stair0to1.start.x + stair0to1.end.x) / 2;
    const midZ = (stair0to1.start.z + stair0to1.end.z) / 2;
    const midRampElev = sampleFloorElevation(house, midX, midZ, '0F', '1b', 1.28);
    expect(midRampElev).toBeGreaterThan(0.5);
    expect(midRampElev).toBeLessThan(2.56);

    // Quarter-turn winder stair ramp (1F -> 2F)
    const stair1to2 = house.stairs.find(s => s.id === 'stair_1f_to_2f');
    expect(stair1to2).toBeDefined();
    const ls = stair1to2.runs.lowerStraight;
    const lsMidZ = ls.startZ + ls.stepDz * 3;
    const winderElev = sampleFloorElevation(house, ls.x, lsMidZ, '1F', '1b', 3.0);
    expect(winderElev).toBeGreaterThan(2.56);
    expect(winderElev).toBeLessThan(5.51);
  });

  it('triggers onFloorChange in walk mode, preserves Interior preset Y, and toggles doors with setDoorPassable', () => {
    const house = {
      floors: [
        { id: '0F', elevation: 0, ceilingHeight: 2.42, rooms: [] },
        { id: '1F', elevation: 2.56, ceilingHeight: 2.75, rooms: [] }
      ],
      stairs: [
        {
          id: 's_test',
          kind: 'straight',
          fromFloor: '0F',
          toFloor: '1F',
          start: { x: 1.0, z: 1.0 },
          end: { x: 5.0, z: 1.0 },
          width: 0.9,
          steps: 12
        }
      ]
    };
    const segments = [
      { floor: '1F', x1: 2.0, z1: 2.0, x2: 2.9, z2: 2.0, wallId: 'w_a', openingId: 'op_hinged', passable: false, alwaysPassable: false },
      { floor: '1F', x1: 3.0, z1: 2.0, x2: 3.9, z2: 2.0, wallId: 'w_b', openingId: 'op_open', passable: true, alwaysPassable: true }
    ];

    let mode = 'walk';
    let floor = '0F';
    const floorChanges = [];
    const camera = new THREE.PerspectiveCamera();

    const walk = new WalkController({
      camera,
      getFloor: () => floor,
      getMode: () => mode,
      getCollisionSegments: () => segments,
      getHouse: () => house,
      getActiveUnit: () => 'all',
      onFloorChange: nextFloor => {
        floorChanges.push(nextFloor);
        floor = nextFloor;
      }
    });

    // Near top of 0F -> 1F stair (t >= 0.72) triggers onFloorChange('1F') in walk mode
    camera.position.set(4.5, 2.2 + 1.62, 1.0);
    walk.update(0.016);
    expect(floorChanges).toEqual(['1F']);
    expect(floor).toBe('1F');

    // Descending back down near bottom (t <= 0.28) triggers onFloorChange('0F')
    camera.position.set(1.4, 0.4 + 1.62, 1.0);
    walk.update(0.016);
    expect(floorChanges).toEqual(['1F', '0F']);

    // Interior mode must NOT override custom camera Y or trigger onFloorChange
    mode = 'interior';
    floor = '0F';
    camera.position.set(4.5, 9.99, 1.0);
    walk.update(0.016);
    expect(camera.position.y).toBe(9.99);
    expect(floorChanges).toEqual(['1F', '0F']);

    // setDoorPassable toggles hinged doors while alwaysPassable stays passable
    expect(walk.collides(2.45, 2.0, '1F')).toBe(true);
    expect(walk.setDoorPassable('w_a', 'op_hinged', true)).toBe(1);
    expect(walk.collides(2.45, 2.0, '1F')).toBe(false);
    expect(walk.setDoorPassable('w_a', 'op_hinged', false)).toBe(1);
    expect(walk.collides(2.45, 2.0, '1F')).toBe(true);

    walk.setDoorPassable('w_b', 'op_open', false);
    expect(walk.collides(3.45, 2.0, '1F')).toBe(false);
  });
});

describe('Phase 4 RenovationStudio & wallBuilder/validation scenario overrides', () => {
  it('supports scenario CRUD (forbidding delete of current), fixture nudging/rotation/visibility, and catalog creation', () => {
    const house = {
      activePreset: 'current',
      floors: [{ id: '1F', elevation: 2.56, ceilingHeight: 2.75, rooms: [] }],
      walls: [
        {
          id: 'w1',
          floor: '1F',
          x1: 0,
          z1: 0,
          x2: 4,
          z2: 0,
          openings: [{ id: 'op1', type: 'door', offset: 1, width: 0.9, height: 2.08, desiredWidth: 1.2 }]
        }
      ],
      fixtures: [
        {
          id: 'fx1',
          floor: '1F',
          kind: 'seating_table',
          variant: 'sofa',
          pos: [2.0, 3.0],
          rotY: 0,
          plan: { show: 'furniture', icon: 'sofa_3seat', pos: [2.0, 3.0] }
        }
      ],
      renovationPresets: {
        current: { label: 'Current', roomOverrides: {} },
        desired: { label: 'Desired', roomOverrides: { '1.04': { wallMaterial: 'large_warm_grey_concrete_tile' } } }
      }
    };

    const customId = createScenario(house, 'Loft Concept', 'desired');
    expect(customId).toMatch(/^scenario_/);
    expect(house.renovationPresets[customId].label).toBe('Loft Concept');
    expect(house.renovationPresets[customId].roomOverrides['1.04'].wallMaterial).toBe(
      'large_warm_grey_concrete_tile'
    );
    expect(house.walls[0].openings[0].presetOverrides?.[customId]?.width).toBe(1.2);

    expect(renameScenario(house, customId, 'Open Loft v2')).toBe(true);
    expect(house.renovationPresets[customId].label).toBe('Open Loft v2');

    // Cannot delete baseline 'current'
    expect(deleteScenario(house, 'current')).toBe(false);
    expect(house.renovationPresets.current).toBeDefined();

    // Opening edits in custom scenario isolate to presetOverrides[customId]
    setOpeningFieldValue(house.walls[0].openings[0], customId, 'width', 1.45);
    expect(getOpeningFieldValue(house.walls[0].openings[0], customId, 'width')).toBe(1.45);
    expect(getOpeningFieldValue(house.walls[0].openings[0], 'current', 'width')).toBe(0.9);

    // Deleting custom scenario cleans up overrides cleanly
    house.activePreset = customId;
    expect(deleteScenario(house, customId)).toBe(true);
    expect(house.renovationPresets[customId]).toBeUndefined();
    expect(house.walls[0].openings[0].presetOverrides[customId]).toBeUndefined();
    expect(house.activePreset).toBe('current');

    // Fixture manipulation & catalog creation
    const fx = house.fixtures[0];
    nudgeFixture(fx, 0.25, -0.5);
    expect(fx.pos).toEqual([2.25, 2.5]);
    expect(fx.plan.pos).toEqual([2.25, 2.5]);

    rotateFixture(fx, 90);
    expect(fx.rotY).toBeCloseTo(Math.PI / 2, 3);

    expect(toggleFixtureScenarioVisibility(fx, 'desired')).toBe(false);
    expect(fx.hiddenInScenarios).toContain('desired');
    expect(toggleFixtureScenarioVisibility(fx, 'desired')).toBe(true);
    expect(fx.hiddenInScenarios).not.toContain('desired');

    const catSofa = createCatalogFixture('sofa', '1F', '1b', [2.5, 4.0], '1.05');
    const catDesk = createCatalogFixture('desk', '1F', '1b', [1.5, 2.0], '1.05');
    const catSnap = {
      floors: house.floors,
      walls: house.walls,
      fixtures: [catSofa, catDesk]
    };
    expect(validateHouseSnapshot(catSnap).ok).toBe(true);
  });

  it('round-trips wall.presetOverrides & op.presetOverrides through wallBuilder.js and houseValidation.js', () => {
    const snap = {
      floors: [{ id: '1F', elevation: 0, ceilingHeight: 2.75, rooms: [] }],
      renovationPresets: {
        current: { label: 'Current', roomOverrides: {} },
        option_b: { label: 'Option B', roomOverrides: {} },
        option_c: { label: 'Option C', roomOverrides: {} }
      },
      walls: [
        {
          id: 'w_roundtrip',
          floor: '1F',
          x1: 0,
          z1: 0,
          x2: 4,
          z2: 0,
          thickness: 0.14,
          sideA: 'white_plaster',
          sideB: 'white_plaster',
          removedInScenarios: ['option_c'],
          presetOverrides: {
            option_b: {
              matA: 'navy_accent_wall',
              matB: 'large_warm_grey_concrete_tile',
              removed: false
            }
          },
          openings: [
            {
              id: 'op_rt',
              type: 'door',
              offset: 0.5,
              width: 0.85,
              height: 2.08,
              style: 'flush_white',
              presetOverrides: {
                option_b: {
                  offset: 1.1,
                  width: 1.4,
                  height: 2.3,
                  sill: 0.75,
                  type: 'window',
                  style: 'frosted_interior',
                  descriptor: { glazing: { type: 'frosted', splitRatio: 0 } }
                }
              }
            }
          ]
        }
      ]
    };

    expect(validateHouseSnapshot(snap).ok).toBe(true);

    const wall = snap.walls[0];
    const op = wall.openings[0];

    expect(resolveWallMaterials(wall, snap, 'current')).toEqual({
      matA: 'white_plaster',
      matB: 'white_plaster'
    });
    expect(resolveWallMaterials(wall, snap, 'option_b')).toEqual({
      matA: 'navy_accent_wall',
      matB: 'large_warm_grey_concrete_tile'
    });

    expect(resolveOpeningType(op, 'current')).toBe('door');
    expect(resolveOpeningType(op, 'option_b')).toBe('window');
    expect(resolveOpeningStyle(op, snap, 'option_b')).toBe('frosted_interior');
    expect(resolveOpeningDims(op, 'option_b')).toEqual({
      offset: 1.1,
      width: 1.4,
      height: 2.3,
      sill: 0.75
    });
    const descB = resolveOpeningDescriptor(op, snap, 'option_b');
    expect(descB.type).toBe('window');
    expect(descB.glazing?.type).toBe('frosted');

    // buildWallMesh honors wall.removedInScenarios -> ghost material & no collision segments
    const floor1F = snap.floors[0];
    const segsCur = [];
    buildWallMesh(wall, floor1F, {
      house: snap,
      preset: 'current',
      selectedWallId: null,
      allowSelectionHighlight: false,
      wallHitMeshes: [],
      collisionSegments: segsCur
    });
    expect(segsCur.length).toBeGreaterThan(0);

    const segsOptC = [];
    const meshOptC = buildWallMesh(wall, floor1F, {
      house: snap,
      preset: 'option_c',
      selectedWallId: null,
      allowSelectionHighlight: false,
      wallHitMeshes: [],
      collisionSegments: segsOptC
    });
    expect(segsOptC).toHaveLength(0);
    expect(meshOptC.children.length).toBeGreaterThan(0);

    // Rejects invalid / polluted presetOverrides & removedInScenarios
    const badWallOverride = JSON.parse(JSON.stringify(snap));
    badWallOverride.walls[0].presetOverrides.option_b.matA = 'bad mat!';
    expect(validateHouseSnapshot(badWallOverride).ok).toBe(false);

    const badOpOverride = JSON.parse(JSON.stringify(snap));
    badOpOverride.walls[0].openings[0].presetOverrides.option_b.width = 999;
    expect(validateHouseSnapshot(badOpOverride).ok).toBe(false);

    const badRemovedList = JSON.parse(JSON.stringify(snap));
    badRemovedList.walls[0].removedInScenarios = ['bad key!'];
    expect(validateHouseSnapshot(badRemovedList).ok).toBe(false);

    const pollutedOverride = JSON.parse(
      '{"floors":[{"id":"1F","elevation":0,"ceilingHeight":2.75}],"walls":[{"id":"w","floor":"1F","x1":0,"z1":0,"x2":2,"z2":0,"presetOverrides":{"__proto__":{"x":1}}}]}'
    );
    expect(validateHouseSnapshot(pollutedOverride).ok).toBe(false);
  });
});

function createStudioDomHarness() {
  const ids = [
    'renovate-drawer',
    'btn-renovate',
    'btn-close-drawer',
    'btn-undo',
    'btn-redo',
    'sel-studio-scenario',
    'btn-scenario-new',
    'btn-scenario-dup',
    'btn-scenario-rename',
    'btn-scenario-del',
    'preset-seg',
    'ba-scenario-a',
    'ba-scenario-b',
    'takeoff-summary',
    'floor-ceilings-list',
    'no-wall-msg',
    'wall-controls',
    'fixture-controls',
    'sel-wall-name',
    'btn-toggle-wall-removed',
    'btn-slide-neg',
    'btn-slide-pos',
    'inp-wall-x1',
    'inp-wall-z1',
    'inp-wall-x2',
    'inp-wall-z2',
    'inp-wall-thick',
    'sel-wall-matA',
    'sel-wall-matB',
    'openings-list',
    'btn-add-door',
    'btn-add-win',
    'btn-add-pass',
    'sel-fixture-name',
    'btn-toggle-fixture-visible',
    'sel-fixture-mat',
    'btn-delete-fixture',
    'btn-add-fixture',
    'sel-add-fixture-kind',
    'btn-export-json',
    'btn-copy-gemini-diff',
    'file-import-json',
    'btn-import-json',
    'btn-reset-house'
  ];
  const elements = {};
  for (const id of ids) {
    const tag = id.startsWith('sel-') || id.startsWith('ba-') ? 'select' : id.startsWith('inp-') || id.startsWith('file-') ? 'input' : 'div';
    const el = createMockElement(tag, id);
    el.querySelectorAll = () => [];
    elements[id] = el;
  }
  const dom = withMockDom(elements);
  const origCreate = dom.mockDoc.createElement.bind(dom.mockDoc);
  dom.mockDoc.createElement = tag => {
    const el = origCreate(tag);
    el.querySelectorAll = () => [];
    return el;
  };
  return { elements, dom };
}

function makeStudioFixtureHouse() {
  const house = {
    activePreset: 'current',
    unitsMeta: [
      { id: '1b', offset: [0, 0], bounds: { x1: 0, z1: 0, x2: 6.2, z2: 6.4 }, floors: ['1F'] }
    ],
    floors: [
      {
        id: '1F',
        elevation: 2.56,
        ceilingHeight: 2.75,
        rooms: [{ id: '1.05', unitId: '1b', label: 'Living', bounds: { x1: 0, z1: 0, x2: 6, z2: 6 } }]
      }
    ],
    walls: [
      {
        id: 'w_iso',
        unitId: '1b',
        floor: '1F',
        x1: 0,
        z1: 2,
        x2: 4,
        z2: 2,
        thickness: 0.14,
        sideA: 'white_plaster',
        sideB: 'white_plaster',
        removedInScenarios: ['custom_1'],
        openings: [
          { id: 'op_base', type: 'door', offset: 1.0, width: 0.85, height: 2.08 }
        ]
      }
    ],
    fixtures: [
      {
        id: 'fx_iso',
        unitId: '1b',
        floor: '1F',
        kind: 'seating_table',
        variant: 'sofa',
        pos: [2.0, 4.0],
        rotY: 0,
        material: 'sofa_black',
        plan: { show: 'furniture', icon: 'sofa_3seat', pos: [2.0, 4.0] }
      }
    ],
    renovationPresets: {
      current: { label: 'Current', roomOverrides: {} },
      desired: { label: 'Desired', roomOverrides: {} },
      custom_1: { label: 'Custom 1', roomOverrides: {} }
    }
  };
  Object.defineProperty(house, 'loadedUnits', {
    value: new Set(['1b']),
    writable: true,
    enumerable: false,
    configurable: true
  });
  return house;
}

describe('Phase 4 M1 & M2 regression checks', () => {
  it('isolates wall material and removal/restoration edits in desired & custom scenarios from current', () => {
    const { elements, dom } = createStudioDomHarness();
    try {
      const baseline = makeStudioFixtureHouse();
      const house = makeStudioFixtureHouse();
      const state = {
        house,
        activeUnit: '1b',
        preset: 'desired',
        floor: '1F',
        renovateOpen: true,
        selectedWallId: 'w_iso',
        selectedFixtureId: null,
        beforeAfter: { enabled: false, scenarioA: 'current', scenarioB: 'desired' }
      };

      let studio;
      studio = new RenovationStudio({
        state,
        baselineHouse: baseline,
        onChange: () => studio?.refreshUI()
      });
      studio.refreshUI();

      // Wall material edits in 'desired' must isolate to presetOverrides.desired without mutating current
      elements['sel-wall-matA'].onchange({ target: { value: 'navy_accent_wall' } });
      elements['sel-wall-matB'].onchange({ target: { value: 'large_warm_grey_concrete_tile' } });
      const wall = state.house.walls[0];
      expect(wall.sideA).toBe('white_plaster');
      expect(wall.manualMatA).toBeUndefined();
      expect(wall.presetOverrides.desired.manualMatA).toBe('navy_accent_wall');
      expect(wall.presetOverrides.desired.manualMatB).toBe('large_warm_grey_concrete_tile');
      expect(resolveWallMaterials(wall, state.house, 'current')).toEqual({
        matA: 'white_plaster',
        matB: 'white_plaster'
      });
      expect(resolveWallMaterials(wall, state.house, 'desired')).toEqual({
        matA: 'navy_accent_wall',
        matB: 'large_warm_grey_concrete_tile'
      });

      // Wall removal in 'desired' sets both removedInScenarios & presetOverrides.desired.removed
      elements['btn-toggle-wall-removed'].onclick();
      expect(wall.removed).toBeUndefined();
      expect(wall.removedInScenarios).toContain('desired');
      expect(wall.presetOverrides.desired.removed).toBe(true);

      // Restoring a wall already in removedInScenarios ('custom_1') clears both flags
      studio.switchScenario('custom_1', { notify: false });
      expect(elements['btn-toggle-wall-removed'].textContent).toBe('Restore Wall');
      elements['btn-toggle-wall-removed'].onclick();
      expect(wall.removedInScenarios).not.toContain('custom_1');
      expect(wall.presetOverrides.custom_1.removed).toBe(false);
      expect(wall.removedInScenarios).toContain('desired');

      // When wall.removed === true in 'current', restoring in 'desired' updates button to 'Remove Wall' and second click re-removes in 'desired' without mutating 'current'
      wall.removed = true;
      wall.removedInScenarios = [];
      delete wall.presetOverrides.desired.removed;
      studio.switchScenario('desired', { notify: false });
      expect(elements['btn-toggle-wall-removed'].textContent).toBe('Restore Wall');
      elements['btn-toggle-wall-removed'].onclick();
      expect(wall.removed).toBe(true);
      expect(wall.presetOverrides.desired.removed).toBe(false);
      expect(elements['btn-toggle-wall-removed'].textContent).toBe('Remove Wall');
      elements['btn-toggle-wall-removed'].onclick();
      expect(wall.removed).toBe(true);
      expect(wall.presetOverrides.desired.removed).toBe(true);
      expect(elements['btn-toggle-wall-removed'].textContent).toBe('Restore Wall');
    } finally {
      dom.restore();
    }
  });

  it('isolates opening add, delete, and list filtering across scenarios', () => {
    const { elements, dom } = createStudioDomHarness();
    try {
      const baseline = makeStudioFixtureHouse();
      const house = makeStudioFixtureHouse();
      const state = {
        house,
        activeUnit: '1b',
        preset: 'desired',
        floor: '1F',
        renovateOpen: true,
        selectedWallId: 'w_iso',
        selectedFixtureId: null,
        beforeAfter: { enabled: false, scenarioA: 'current', scenarioB: 'desired' }
      };

      let studio;
      studio = new RenovationStudio({
        state,
        baselineHouse: baseline,
        onChange: () => studio?.refreshUI()
      });
      studio.refreshUI();

      // Add opening in 'desired' -> tagged presetOnly: 'desired'
      elements['btn-add-win'].onclick();
      const wall = state.house.walls[0];
      expect(wall.openings).toHaveLength(2);
      const addedWin = wall.openings[1];
      expect(addedWin.presetOnly).toBe('desired');

      // 'desired' shows both openings; 'current' filters out presetOnly:'desired'
      studio.refreshUI();
      expect(elements['openings-list'].children).toHaveLength(2);
      studio.switchScenario('current', { notify: false });
      expect(elements['openings-list'].children).toHaveLength(1);

      // Switch back to 'desired' and delete base opening -> soft-removed via presetOverrides.desired.removed
      studio.switchScenario('desired', { notify: false });
      const firstHead = elements['openings-list'].children[0].children[0];
      const delBaseBtn = firstHead.children[1];
      delBaseBtn.onclick();
      expect(wall.openings).toHaveLength(2);
      expect(wall.openings[0].presetOverrides.desired.removed).toBe(true);

      studio.refreshUI();
      expect(elements['openings-list'].children).toHaveLength(1);

      // Deleting the presetOnly opening in 'desired' splices it directly, while base opening remains in 'current'
      const addedHead = elements['openings-list'].children[0].children[0];
      addedHead.children[1].onclick();
      expect(wall.openings).toHaveLength(1);
      studio.switchScenario('current', { notify: false });
      expect(elements['openings-list'].children).toHaveLength(1);
    } finally {
      dom.restore();
    }
  });

  it('isolates fixture nudge, rotate, material, add, delete, and cleans fixtureOverrides on scenario delete', () => {
    const { elements, dom } = createStudioDomHarness();
    try {
      const baseline = makeStudioFixtureHouse();
      const house = makeStudioFixtureHouse();
      const state = {
        house,
        activeUnit: '1b',
        preset: 'desired',
        floor: '1F',
        renovateOpen: true,
        selectedWallId: null,
        selectedFixtureId: 'fx_iso',
        beforeAfter: { enabled: false, scenarioA: 'current', scenarioB: 'desired' }
      };

      let studio;
      studio = new RenovationStudio({
        state,
        baselineHouse: baseline,
        onChange: () => studio?.refreshUI()
      });
      studio.refreshUI();

      // nudgeFixture & rotateFixture isolate to fixtureOverrides[preset] when preset !== 'current'
      const baseFx = state.house.fixtures[0];
      nudgeFixture(baseFx, 0.5, -0.25, 'desired');
      rotateFixture(baseFx, 45, 'desired');
      expect(baseFx.pos).toEqual([2.0, 4.0]);
      expect(baseFx.rotY).toBe(0);
      expect(baseFx.fixtureOverrides.desired.pos).toEqual([2.5, 3.75]);
      expect(baseFx.fixtureOverrides.desired.rotY).toBeCloseTo(Math.PI / 4, 3);

      // sel-fixture-mat updates both materialByPreset[preset] and fixtureOverrides[preset].mat
      elements['sel-fixture-mat'].onchange({ target: { value: 'warm_oak_laminate' } });
      expect(baseFx.material).toBe('sofa_black');
      expect(baseFx.materialByPreset.desired).toBe('warm_oak_laminate');
      expect(baseFx.fixtureOverrides.desired.mat).toBe('warm_oak_laminate');

      // btn-delete-fixture in non-current scenario hides via hiddenInScenarios instead of removing globally
      elements['btn-delete-fixture'].onclick();
      expect(state.house.fixtures).toHaveLength(1);
      expect(baseFx.hiddenInScenarios).toContain('desired');

      // btn-add-fixture in non-current scenario tags presetOnly and allows direct delete/nudge
      elements['sel-add-fixture-kind'].value = 'lamp';
      elements['btn-add-fixture'].onclick();
      expect(state.house.fixtures).toHaveLength(2);
      const addedFx = state.house.fixtures[1];
      expect(addedFx.presetOnly).toBe('desired');
      nudgeFixture(addedFx, 0.1, 0.2, 'desired');
      expect(addedFx.fixtureOverrides).toBeUndefined();

      // deleteScenario cleans fixtureOverrides on remaining fixtures
      const tempId = createScenario(state.house, 'Temp Option', 'desired');
      expect(baseFx.fixtureOverrides[tempId]).toBeDefined();
      expect(deleteScenario(state.house, tempId)).toBe(true);
      expect(baseFx.fixtureOverrides[tempId]).toBeUndefined();

      // Deleting the presetOnly fixture in 'desired' removes it from house.fixtures
      state.selectedFixtureId = addedFx.id;
      elements['btn-delete-fixture'].onclick();
      expect(state.house.fixtures).toHaveLength(1);
    } finally {
      dom.restore();
    }
  });

  it('preserves non-enumerable loadedUnits Set across undo/redo/reset and derives it on JSON import', () => {
    const { elements, dom } = createStudioDomHarness();
    try {
      const baseline = makeStudioFixtureHouse();
      const house = makeStudioFixtureHouse();
      house.loadedUnits.add('1c');

      const state = {
        house,
        activeUnit: '1b',
        preset: 'current',
        floor: '1F',
        renovateOpen: true,
        selectedWallId: 'w_iso',
        selectedFixtureId: null,
        beforeAfter: { enabled: false, scenarioA: 'current', scenarioB: 'desired' }
      };

      const studio = new RenovationStudio({ state, baselineHouse: baseline });
      studio.slideSelectedWall(0.2);

      studio.undo();
      expect(state.house.loadedUnits).toBeInstanceOf(Set);
      expect(state.house.loadedUnits.has('1c')).toBe(true);
      expect(Object.prototype.propertyIsEnumerable.call(state.house, 'loadedUnits')).toBe(false);

      studio.redo();
      expect(state.house.loadedUnits).toBeInstanceOf(Set);
      expect(state.house.loadedUnits.has('1c')).toBe(true);

      elements['btn-reset-house'].onclick();
      expect(state.house.loadedUnits).toBeInstanceOf(Set);
      expect(state.house.loadedUnits.has('1b')).toBe(true);
      expect(Object.prototype.propertyIsEnumerable.call(state.house, 'loadedUnits')).toBe(false);

      // Mock synchronous FileReader for JSON import checks
      class MockFileReader {
        readAsText(file) {
          this.result = file._text;
          this.onload?.();
        }
      }
      vi.stubGlobal('FileReader', MockFileReader);

      const multiUnitSnap = {
        unitsMeta: [
          { id: '1b', offset: [0, 0] },
          { id: '1a', offset: [0, 6.4] }
        ],
        floors: [{ id: '1F', elevation: 2.56, ceilingHeight: 2.75, rooms: [] }],
        walls: []
      };
      elements['file-import-json'].onchange({
        target: { files: [{ size: 512, _text: JSON.stringify(multiUnitSnap) }] }
      });
      expect(state.house.loadedUnits).toBeInstanceOf(Set);
      expect([...state.house.loadedUnits].sort()).toEqual(['1a', '1b']);
      expect(Object.prototype.propertyIsEnumerable.call(state.house, 'loadedUnits')).toBe(false);

      // Legacy v1.1.0 snapshot without unitsMeta falls back to ['1b']
      const legacySnap = {
        floors: [{ id: '1F', elevation: 2.56, ceilingHeight: 2.75, rooms: [] }],
        walls: []
      };
      elements['file-import-json'].onchange({
        target: { files: [{ size: 256, _text: JSON.stringify(legacySnap) }] }
      });
      expect(state.house.loadedUnits).toBeInstanceOf(Set);
      expect([...state.house.loadedUnits]).toEqual(['1b']);
    } finally {
      dom.restore();
    }
  });

  it('supports keyboard navigation on beforeAfter #wipe-handle', () => {
    const compareSvg = createMockElement('svg', 'plan-svg-compare');
    const wipeHandle = createMockElement('div', 'wipe-handle');
    const wipeOverlay = createMockElement('div', 'wipe-overlay');
    const dom = withMockDom({
      'plan-svg-compare': compareSvg,
      'wipe-handle': wipeHandle,
      'wipe-overlay': wipeOverlay
    });

    try {
      const state = {
        house: {
          renovationPresets: { current: { label: 'Current' }, desired: { label: 'Desired' } }
        }
      };
      const requestRender = vi.fn();
      const ba = createBeforeAfterController({
        state,
        renderer: { getSize: v => v.set(800, 600) },
        scene: new THREE.Scene(),
        camera: new THREE.PerspectiveCamera(),
        requestRender
      });

      ba.toggle(true);
      expect(state.beforeAfter.splitRatio).toBe(0.5);

      wipeHandle.dispatchEvent({ type: 'keydown', key: 'ArrowRight' });
      expect(state.beforeAfter.splitRatio).toBeCloseTo(0.52, 5);

      wipeHandle.dispatchEvent({ type: 'keydown', key: 'Shift', shiftKey: true });
      expect(state.beforeAfter.splitRatio).toBeCloseTo(0.52, 5);

      wipeHandle.dispatchEvent({ type: 'keydown', key: 'ArrowRight', shiftKey: true });
      expect(state.beforeAfter.splitRatio).toBeCloseTo(0.62, 5);

      wipeHandle.dispatchEvent({ type: 'keydown', key: 'ArrowLeft' });
      expect(state.beforeAfter.splitRatio).toBeCloseTo(0.6, 5);

      wipeHandle.dispatchEvent({ type: 'keydown', key: 'Home' });
      expect(state.beforeAfter.splitRatio).toBeCloseTo(0.02, 5);

      wipeHandle.dispatchEvent({ type: 'keydown', key: 'End' });
      expect(state.beforeAfter.splitRatio).toBeCloseTo(0.98, 5);
      expect(requestRender).toHaveBeenCalled();

      ba.dispose();
    } finally {
      dom.restore();
    }
  });

  it('skips SVG DOM rebuild in pinNotes updatePinMarkers when mode !== plan and no svgOverlayEl is passed', () => {
    const planPinsLayer = createMockElement('g', 'plan-pins-layer');
    const pinMarkersLayer = createMockElement('div', 'pin-markers-layer');
    const sentinel = createMockElement('g', 'sentinel');
    planPinsLayer.appendChild(sentinel);
    const replaceSpy = vi.spyOn(planPinsLayer, 'replaceChildren');

    const dom = withMockDom({
      'plan-pins-layer': planPinsLayer,
      'pin-markers-layer': pinMarkersLayer
    });
    vi.stubGlobal('localStorage', createMemoryStorage());

    try {
      const state = {
        mode: '3d',
        activeUnit: '1b',
        floor: '1F',
        house: { footprint: { width: 6.2, depth: 6.4 }, floors: [], walls: [] }
      };
      const cam = new THREE.PerspectiveCamera(48, 1.33, 0.1, 100);
      cam.position.set(5, 5, 5);
      cam.lookAt(2, 2, 2);
      cam.updateMatrixWorld();

      const pinsCtrl = createPinNotesController({ state, camera: cam });
      pinsCtrl.addPinFromHit({ worldPos: [2, 2.5, 2], unitId: '1b', floor: '1F', note: 'Test' });

      // Outside 'plan' mode with null svgOverlayEl -> #plan-pins-layer is untouched
      pinsCtrl.updatePinMarkers(null, pinMarkersLayer, cam, 800, 600);
      expect(replaceSpy).not.toHaveBeenCalled();
      expect(planPinsLayer.children).toHaveLength(1);

      // In 'plan' mode -> #plan-pins-layer is updated
      state.mode = 'plan';
      pinsCtrl.updatePinMarkers(null, pinMarkersLayer, cam, 800, 600);
      expect(replaceSpy).toHaveBeenCalledTimes(1);
      expect(planPinsLayer.children).toHaveLength(1);
      expect(planPinsLayer.children[0].getAttribute('class')).toBe('plan-pin');

      pinsCtrl.dispose();
    } finally {
      dom.restore();
    }
  });

  it('settles WalkController vertical elevation after input release onto raised floor', () => {
    const house = {
      floors: [
        {
          id: '1F',
          elevation: 2.56,
          ceilingHeight: 2.75,
          rooms: [
            {
              id: '1.05b',
              unitId: '1b',
              floorOffset: 0.34,
              bounds: { x1: 0, z1: -2, x2: 3, z2: 0 }
            }
          ]
        }
      ],
      stairs: []
    };

    const camera = new THREE.PerspectiveCamera();
    // Standing on raised floor (target Y = 2.56 + 0.34 + 1.62 = 4.52), camera still at 4.18 (pre-step Y)
    camera.position.set(1.5, 2.56 + 1.62, -1.0);

    const walk = new WalkController({
      camera,
      getFloor: () => '1F',
      getMode: () => 'walk',
      getCollisionSegments: () => [],
      getHouse: () => house,
      getActiveUnit: () => '1b'
    });

    expect(walk.isActiveInput()).toBe(false);
    const sampled = sampleFloorElevationDetail(house, 1.5, -1.0, '1F', '1b', 2.56);
    const targetY = sampled.elev + walk.eyeHeight;
    expect(targetY).toBeCloseTo(4.52, 5);

    const initialDelta = Math.abs(camera.position.y - targetY);
    expect(initialDelta).toBeCloseTo(0.34, 5);

    // Simulate tick loop settling after input release
    for (let i = 0; i < 40; i++) {
      walk.update(0.03);
    }
    expect(camera.position.x).toBe(1.5);
    expect(camera.position.z).toBe(-1.0);
    expect(Math.abs(camera.position.y - targetY)).toBeLessThan(0.004);
  });
});

describe('Phase 4 Gate 2 repair regressions', () => {
  it('emits separate presetScope A and B meshes in buildHouseScene when an opening is removed via presetOverrides.desired.removed', () => {
    const house = {
      floors: [{ id: '1F', elevation: 2.56, ceilingHeight: 2.75, rooms: [] }],
      walls: [
        {
          id: 'w_ba_op',
          unitId: '1b',
          floor: '1F',
          x1: 0,
          z1: 2,
          x2: 4,
          z2: 2,
          thickness: 0.14,
          sideA: 'white_plaster',
          sideB: 'white_plaster',
          openings: [
            {
              id: 'op_del_desired',
              type: 'door',
              offset: 1.0,
              width: 0.9,
              height: 2.08,
              presetOverrides: { desired: { removed: true } }
            }
          ]
        }
      ],
      stairs: [],
      fixtures: [],
      exterior: {},
      renovationPresets: {
        current: { label: 'Current', roomOverrides: {} },
        desired: { label: 'Desired', roomOverrides: {} }
      }
    };

    const houseRoot = new THREE.Group();
    const exteriorEnvGroup = new THREE.Group();
    const built = buildHouseScene({
      house,
      preset: 'current',
      comparePreset: 'desired',
      selectedWallId: null,
      allowSelectionHighlight: false,
      houseRoot,
      exteriorEnvGroup
    });

    const wallScopes = new Set();
    built.layers['1F'].walls.traverse(obj => {
      if (obj.userData?.presetScope) wallScopes.add(obj.userData.presetScope);
    });
    expect(wallScopes.has('A')).toBe(true);
    expect(wallScopes.has('B')).toBe(true);
    expect(wallScopes.has('both')).toBe(false);
  });

  it('renders removed walls dashed in 2D Plan and restores wall.removed via presetOverrides[preset].removed = false across 3D, 2D Plan, and takeoff', () => {
    const house = {
      floors: [
        {
          id: '1F',
          elevation: 2.56,
          ceilingHeight: 2.75,
          rooms: [
            {
              id: '1.05',
              unitId: '1b',
              name: 'Living',
              bounds: { x1: 0, z1: 0, x2: 4, z2: 4 }
            }
          ]
        }
      ],
      walls: [
        {
          id: 'w_rem_global',
          unitId: '1b',
          floor: '1F',
          x1: 0,
          z1: 1,
          x2: 3,
          z2: 1,
          thickness: 0.14,
          sideA: 'white_plaster',
          sideB: 'white_plaster',
          removed: true,
          presetOverrides: {
            desired: { removed: false }
          },
          openings: []
        },
        {
          id: 'w_rem_sc',
          unitId: '1b',
          floor: '1F',
          x1: 0,
          z1: 3,
          x2: 2,
          z2: 3,
          thickness: 0.14,
          sideA: 'white_plaster',
          sideB: 'white_plaster',
          removedInScenarios: ['desired'],
          openings: []
        }
      ],
      stairs: [],
      fixtures: [],
      exterior: {},
      renovationPresets: {
        current: { label: 'Current', roomOverrides: {} },
        desired: { label: 'Desired', roomOverrides: {} }
      }
    };

    // In 'current': w_rem_global is removed (dashed #fca5a5), w_rem_sc is active (#334155)
    const svgCur = createMockElement('svg', 'plan-svg');
    renderPlanSVG(svgCur, {
      house,
      floor: '1F',
      preset: 'current',
      activeUnit: '1b',
      selectedWallId: null,
      planPan: { x: 0, y: 0, zoom: 1 },
      showFurniture: true,
      showDimensions: false,
      showLabels: false
    });
    expect(svgCur.innerHTML).toMatch(/data-wall-id="w_rem_global"[^>]*stroke="#fca5a5"[^>]*stroke-dasharray="6 5"/);
    expect(svgCur.innerHTML).toMatch(/data-wall-id="w_rem_sc"[^>]*stroke="#334155"/);
    expect(svgCur.innerHTML).not.toMatch(/data-wall-id="w_rem_sc"[^>]*stroke-dasharray="6 5"/);

    // In 'desired': w_rem_global is restored (solid #334155, NOT dashed #fca5a5), w_rem_sc is removed (dashed #fca5a5)
    const svgDes = createMockElement('svg', 'plan-svg');
    renderPlanSVG(svgDes, {
      house,
      floor: '1F',
      preset: 'desired',
      activeUnit: '1b',
      selectedWallId: null,
      planPan: { x: 0, y: 0, zoom: 1 },
      showFurniture: true,
      showDimensions: false,
      showLabels: false
    });
    expect(svgDes.innerHTML).toMatch(/data-wall-id="w_rem_global"[^>]*stroke="#334155"/);
    expect(svgDes.innerHTML).not.toMatch(/data-wall-id="w_rem_global"[^>]*stroke-dasharray="6 5"/);
    expect(svgDes.innerHTML).toMatch(/data-wall-id="w_rem_sc"[^>]*stroke="#fca5a5"[^>]*stroke-dasharray="6 5"/);

    // In 3D buildHouseScene('desired'): restored w_rem_global emits collision segments and is not ghosted
    const builtDes = buildHouseScene({
      house,
      preset: 'desired',
      selectedWallId: null,
      allowSelectionHighlight: false,
      houseRoot: new THREE.Group(),
      exteriorEnvGroup: new THREE.Group()
    });
    expect(builtDes.collisionSegments.length).toBeGreaterThan(0);
    const restoredEntry = builtDes.wallSelectionMap.get('w_rem_global');
    expect(restoredEntry).toBeDefined();
    expect(restoredEntry.meshes.length).toBeGreaterThan(0);
    expect(builtDes.wallSelectionMap.get('w_rem_sc')?.origMats?.[0]?.opacity).toBeLessThan(0.5);
    expect(restoredEntry.origMats?.[0]?.transparent).toBe(false);

    // Takeoff in 'desired' vs 'current': w_rem_global restored => active in desired (0m demolished from it), w_rem_sc demolished (2m)
    const takeoffDes = computeScenarioTakeoff(house, 'desired', 'current', '1b');
    expect(takeoffDes.demolishedWallMeters).toBe(2);
    expect(takeoffDes.addedWallMeters).toBe(0);
    expect(takeoffDes.totalWallSqM).toBeCloseTo(3 * 2.75, 5);

    // If only w_rem_global exists and is restored in 'desired', demolishedWallMeters is 0 and wall area is counted
    const singleRestoredHouse = {
      ...house,
      walls: [house.walls[0]]
    };
    const takeoffRestoredOnly = computeScenarioTakeoff(singleRestoredHouse, 'desired', 'current', '1b');
    expect(takeoffRestoredOnly.demolishedWallMeters).toBe(0);
    expect(takeoffRestoredOnly.addedWallMeters).toBe(0);
    expect(takeoffRestoredOnly.totalWallSqM).toBeCloseTo(3 * 2.75, 5);
  });

  it('clones presetOnly walls, openings, and fixtures with unique IDs when duplicating a scenario via createScenario', () => {
    const house = {
      activePreset: 'desired',
      floors: [{ id: '1F', elevation: 2.56, ceilingHeight: 2.75, rooms: [] }],
      walls: [
        {
          id: 'w_base',
          unitId: '1b',
          floor: '1F',
          x1: 0,
          z1: 0,
          x2: 4,
          z2: 0,
          openings: [
            { id: 'op_base', type: 'door', offset: 0.5, width: 0.85, height: 2.08 },
            { id: 'op_des_only', type: 'window', offset: 2.0, width: 1.0, height: 1.2, presetOnly: 'desired' }
          ]
        },
        {
          id: 'w_des_only',
          unitId: '1b',
          floor: '1F',
          x1: 1,
          z1: 1,
          x2: 3,
          z2: 1,
          presetOnly: 'desired',
          openings: [
            { id: 'op_on_des_wall', type: 'passage', offset: 0.5, width: 0.9, height: 2.08, presetOnly: 'desired' }
          ]
        }
      ],
      fixtures: [
        {
          id: 'fx_des_only',
          unitId: '1b',
          floor: '1F',
          kind: 'seating_table',
          variant: 'sofa',
          pos: [2.0, 2.0],
          presetOnly: 'desired'
        }
      ],
      renovationPresets: {
        current: { label: 'Current', roomOverrides: {} },
        desired: { label: 'Desired', roomOverrides: {} }
      }
    };

    const newId = createScenario(house, 'Desired Copy', 'desired');
    expect(newId).toMatch(/^scenario_/);

    // Cloned wall has unique ID & presetOnly: newId; original w_des_only remains untouched
    const desWalls = house.walls.filter(w => w.presetOnly === 'desired');
    const newWalls = house.walls.filter(w => w.presetOnly === newId);
    expect(desWalls).toHaveLength(1);
    expect(desWalls[0].id).toBe('w_des_only');
    expect(newWalls).toHaveLength(1);
    expect(newWalls[0].id).not.toBe('w_des_only');
    expect(newWalls[0].openings[0].presetOnly).toBe(newId);
    expect(newWalls[0].openings[0].id).not.toBe('op_on_des_wall');

    // Cloned opening on shared base wall has unique ID & presetOnly: newId; original stays in 'desired'
    const baseWallOps = house.walls[0].openings;
    const desOps = baseWallOps.filter(o => o.presetOnly === 'desired');
    const newOps = baseWallOps.filter(o => o.presetOnly === newId);
    expect(desOps).toHaveLength(1);
    expect(desOps[0].id).toBe('op_des_only');
    expect(newOps).toHaveLength(1);
    expect(newOps[0].id).not.toBe('op_des_only');

    // Cloned fixture has unique ID & presetOnly: newId; original stays in 'desired'
    const desFx = house.fixtures.filter(f => f.presetOnly === 'desired');
    const newFx = house.fixtures.filter(f => f.presetOnly === newId);
    expect(desFx).toHaveLength(1);
    expect(desFx[0].id).toBe('fx_des_only');
    expect(newFx).toHaveLength(1);
    expect(newFx[0].id).not.toBe('fx_des_only');

    // Takeoff reflects cloned presetOnly wall in newId without altering desired
    const tDes = computeScenarioTakeoff(house, 'desired', 'current', '1b');
    const tNew = computeScenarioTakeoff(house, newId, 'current', '1b');
    expect(tDes.addedWallMeters).toBe(2);
    expect(tNew.addedWallMeters).toBe(2);
    expect(validateHouseSnapshot(house).ok).toBe(true);
  });

  it('keeps takeoff and wall removal/restoration consistent across presetOverrides and presetOnly filtering', () => {
    const house = {
      floors: [
        {
          id: '1F',
          elevation: 2.56,
          ceilingHeight: 2.75,
          rooms: [{ id: '1.05', unitId: '1b', bounds: { x1: 0, z1: 0, x2: 5, z2: 4 } }]
        }
      ],
      walls: [
        {
          id: 'w_keep',
          unitId: '1b',
          floor: '1F',
          x1: 0,
          z1: 0,
          x2: 4,
          z2: 0,
          height: 2.5,
          sideA: 'white_plaster',
          sideB: 'white_plaster',
          openings: [
            { id: 'op_only_alt', type: 'door', offset: 1, width: 1, height: 2, presetOnly: 'alt' }
          ]
        },
        {
          id: 'w_only_alt',
          unitId: '1b',
          floor: '1F',
          x1: 0,
          z1: 2,
          x2: 3,
          z2: 2,
          height: 2.5,
          sideA: 'white_plaster',
          sideB: 'white_plaster',
          presetOnly: 'alt',
          presetOverrides: { alt: { removed: true } },
          openings: []
        }
      ],
      renovationPresets: {
        current: { label: 'Current', roomOverrides: {} },
        alt: { label: 'Alt', roomOverrides: {} }
      }
    };

    // In 'current': op_only_alt and w_only_alt are inactive => net wall = 4 * 2.5 = 10 m²
    const cur = computeScenarioTakeoff(house, 'current', 'current', '1b');
    expect(cur.totalWallSqM).toBe(10);
    expect(cur.addedWallMeters).toBe(0);

    // In 'alt': op_only_alt is active (subtracts 2 m² => 8 m²); w_only_alt has presetOverrides.alt.removed = true so stays 0
    const alt = computeScenarioTakeoff(house, 'alt', 'current', '1b');
    expect(alt.totalWallSqM).toBe(8);
    expect(alt.addedWallMeters).toBe(0);

    // Un-removing w_only_alt in 'alt' adds 3m wall and 7.5 m² net area
    house.walls[1].presetOverrides.alt.removed = false;
    const altRestored = computeScenarioTakeoff(house, 'alt', 'current', '1b');
    expect(altRestored.addedWallMeters).toBe(3);
    expect(altRestored.totalWallSqM).toBe(15.5);
  });
});
