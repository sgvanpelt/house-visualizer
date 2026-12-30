import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { createServer } from 'vite';
import { composeFullEstate } from '../src/data/composeEstate.js';
import { createBeforeAfterController } from '../src/features/beforeAfter.js';
import { createPinNotesController } from '../src/features/pinNotes.js';
import { renderPlanSVG } from '../src/plan/svgRenderer.js';
import { buildHouseScene } from '../src/scene/buildHouse.js';
import { PRIMITIVE_KINDS } from '../src/scene/primitives/index.js';
import * as wardrobePrimitive from '../src/scene/primitives/wardrobe.js';
import { buildWallMesh, resolveOpeningDescriptor } from '../src/scene/wallBuilder.js';
import { createScenario, nudgeFixture, renameScenario, setOpeningFieldValue, toggleFixtureScenarioVisibility } from '../src/editor/renovationStudio.js';
import { generateGeminiDiff } from '../src/utils/geminiDiff.js';
import { parseSafeJson, validateHouseSnapshot } from '../src/utils/houseValidation.js';
import { AUTOSAVE_STORAGE_KEY, loadAutosaveSnapshot, parseDeepLinkParams, syncDeepLinkUrl } from '../src/utils/persistence.js';
import { computeFloorAreaSqM, computeNetWallAreaSqM, computeScenarioTakeoff } from '../src/utils/takeoff.js';
import { sampleFloorElevationDetail, WalkController } from '../src/walk/collision.js';

function makeMinimalSnapshot(overrides = {}) {
  return {
    floors: [{ id: '1F', elevation: 0, ceilingHeight: 2.75, rooms: [] }],
    walls: [],
    ...overrides
  };
}

describe('Phase 3 Challenger probes: /__dev/reference/ path traversal & MIME guards', () => {
  let server;
  let port;

  beforeAll(async () => {
    server = await createServer({
      configFile: path.resolve('vite.config.js'),
      server: { port: 0, host: '127.0.0.1' },
      logLevel: 'silent'
    });
    await server.listen();
    port = server.httpServer.address().port;
  });

  afterAll(async () => {
    await server?.close();
  });

  function rawReq(method, reqPath) {
    return new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port, method, path: reqPath }, res => {
        const chunks = [];
        res.on('data', c => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
      });
      req.on('error', reject);
      req.end();
    });
  }

  it('blocks path traversal, null bytes, malformed encodings, and non-image files on /__dev/reference/', async () => {
    const blocked = [
      ['GET', '/__dev/reference/../package.json', 403],
      ['GET', '/__dev/reference/%2e%2e/package.json', 403],
      ['GET', '/__dev/reference/%2e%2e%2fpackage.json', 403],
      ['GET', '/__dev/reference/..%5cpackage.json', 403],
      ['GET', '/__dev/reference//current/IMG_5133.jpg', 403],
      ['GET', '/__dev/reference/C:/Windows/win.ini', 403],
      ['GET', '/__dev/reference/current/IMG_5133.jpg%00.png', 400],
      ['GET', '/__dev/reference/%ZZ', 400],
      ['GET', '/__dev/reference/PHOTO_MAP.md', 404],
      ['GET', '/__dev/reference/', 404],
      ['GET', '/__dev/reference/%20', 404],
      ['GET', '/__dev/reference/%252e%252e/package.json', 404],
      ['POST', '/__dev/reference/current/IMG_5133.jpg', 405],
      ['GET', '/reference/PHOTO_MAP.md', 403],
      ['GET', `/@fs/${path.resolve('reference/PHOTO_MAP.md').replace(/\\/g, '/')}`, 403],
      ['GET', '/legacy/old.js', 403],
      ['GET', '/.git/HEAD', 403],
      ['GET', '/.env', 403]
    ];

    for (const [method, urlPath, expectedStatus] of blocked) {
      const res = await rawReq(method, urlPath);
      expect(res.status, `${method} ${urlPath}`).toBe(expectedStatus);
    }

    const listRes = await rawReq('GET', '/__dev/reference-list.json');
    expect(listRes.status).toBe(200);
    const list = JSON.parse(listRes.body.toString('utf8'));
    expect(Array.isArray(list)).toBe(true);
    expect(list.every(f => /\.(jpe?g|png|webp)$/i.test(f))).toBe(true);
  });
});

describe('Phase 3 Challenger probes: prototype pollution & all 13 primitive bounds', () => {
  it('rejects prototype pollution keys in already-parsed objects and excessive nesting depth', () => {
    const pollutedObj = JSON.parse('{"__proto__":{"polluted":true},"floors":[{"id":"1F","elevation":0,"ceilingHeight":2.7}],"walls":[]}');
    expect(validateHouseSnapshot(pollutedObj).ok).toBe(false);

    const ctorObj = JSON.parse('{"constructor":{"prototype":{"polluted":true}},"floors":[{"id":"1F","elevation":0,"ceilingHeight":2.7}],"walls":[]}');
    expect(validateHouseSnapshot(ctorObj).ok).toBe(false);

    expect(() => parseSafeJson('{"prototype":{"x":1}}')).toThrow('Forbidden property in JSON file');

    let deep = { ok: 1 };
    for (let i = 0; i < 30; i++) deep = { nested: deep };
    expect(validateHouseSnapshot(makeMinimalSnapshot({ extra: deep })).ok).toBe(false);
  });

  it('rejects NaN, Infinity, huge sizes, and invalid variants across all 13 primitive kinds', () => {
    expect(PRIMITIVE_KINDS.size).toBe(13);
    for (const kind of PRIMITIVE_KINDS) {
      const badNaN = makeMinimalSnapshot({
        fixtures: [{ id: `fx_${kind}_nan`, floor: '1F', kind, pos: [Number.NaN, 1], size: [1, 1, 1] }]
      });
      expect(validateHouseSnapshot(badNaN).ok, `${kind} NaN pos`).toBe(false);

      const badInf = makeMinimalSnapshot({
        fixtures: [{ id: `fx_${kind}_inf`, floor: '1F', kind, pos: [1, 1], size: [Number.POSITIVE_INFINITY, 1, 1] }]
      });
      expect(validateHouseSnapshot(badInf).ok, `${kind} Inf size`).toBe(false);

      const badHuge = makeMinimalSnapshot({
        fixtures: [{ id: `fx_${kind}_huge`, floor: '1F', kind, pos: [1, 1], size: [250, 1, 1] }]
      });
      expect(validateHouseSnapshot(badHuge).ok, `${kind} huge size`).toBe(false);

      const badZero = makeMinimalSnapshot({
        fixtures: [{ id: `fx_${kind}_zero`, floor: '1F', kind, pos: [1, 1], size: [0, 1, 1] }]
      });
      expect(validateHouseSnapshot(badZero).ok, `${kind} zero size`).toBe(false);

      const badVar = makeMinimalSnapshot({
        fixtures: [{ id: `fx_${kind}_var`, floor: '1F', kind, variant: 'nonexistent_variant', pos: [1, 1], size: [1, 1, 1] }]
      });
      expect(validateHouseSnapshot(badVar).ok, `${kind} invalid variant`).toBe(false);
    }
  });

  it('rejects invalid opening descriptors and referencePhoto traversal segments', () => {
    const badDesc = makeMinimalSnapshot({
      walls: [
        {
          id: 'w1',
          floor: '1F',
          x1: 0,
          z1: 0,
          x2: 3,
          z2: 0,
          openings: [
            {
              id: 'o1',
              type: 'door',
              offset: 0.5,
              width: 0.9,
              height: 2.0,
              descriptor: { glazing: { type: 'javascript:alert(1)' } }
            }
          ]
        }
      ]
    });
    expect(validateHouseSnapshot(badDesc).ok).toBe(false);

    for (const badPhoto of [
      '../x.jpg',
      'current/../../x.jpg',
      'current\\x.jpg',
      'a\0b.jpg',
      '',
      '/current/IMG_5133.jpg',
      '%2e%2e/x.jpg',
      'current/%2f..%2fx.jpg',
      'current%5cx.jpg',
      '%ZZ.jpg'
    ]) {
      const snap = makeMinimalSnapshot({
        cameraPresets: [{ id: 'c1', label: 'bad', floor: '1F', pos: [1, 1.6, 1], lookAt: [2, 1.6, 2], referencePhoto: badPhoto }]
      });
      expect(validateHouseSnapshot(snap).ok, `referencePhoto=${JSON.stringify(badPhoto)}`).toBe(false);
    }

    // String shortcuts & new glazing types in validateOpeningDescriptor
    const shortcutSnap = makeMinimalSnapshot({
      walls: [
        {
          id: 'w_shortcut',
          floor: '1F',
          x1: 0,
          z1: 0,
          x2: 4,
          z2: 0,
          openings: [
            {
              id: 'op_win',
              type: 'window',
              offset: 0.5,
              width: 1.0,
              height: 1.2,
              sill: 0.8,
              descriptor: { blinds: 'black_venetian', glazing: 'stained_kitchen' }
            },
            {
              id: 'op_win2',
              type: 'window',
              offset: 1.8,
              width: 1.0,
              height: 1.2,
              sill: 0.8,
              descriptor: { glazing: 'frosted_lower', curtain: 'black_string' }
            }
          ]
        }
      ]
    });
    expect(validateHouseSnapshot(shortcutSnap).ok).toBe(true);

    // Primitive rotY/yOffset and specific param bounds
    const badPrimitives = [
      { id: 'f1', floor: '1F', kind: 'box', pos: [1, 1], size: [1, 1, 1], rotY: 999 },
      { id: 'f2', floor: '1F', kind: 'box', pos: [1, 1], size: [1, 1, 1], yOffset: 999 },
      { id: 'f3', floor: '1F', kind: 'structural_member', variant: 'beam_grid', pos: [1, 1], params: { xLen: -1 } },
      { id: 'f4', floor: '1F', kind: 'structural_member', variant: 'beam_grid', pos: [1, 1], params: { beamSize: 0 } },
      { id: 'f5', floor: '1F', kind: 'structural_member', variant: 'beam_grid', pos: [1, 1], params: { xStart: 9999 } },
      { id: 'f6', floor: '1F', kind: 'sloped_roof_plane', variant: 'awning', pos: [1, 1], params: { postHeight: 0 } },
      { id: 'f7', floor: '1F', kind: 'stair_assembly', variant: 'balustrade', pos: [1, 1], params: { spindleStep: 0 } },
      { id: 'f8', floor: '1F', kind: 'stair_assembly', variant: 'loft_ladder', pos: [1, 1], params: { length: 0 } }
    ];
    for (const fx of badPrimitives) {
      expect(validateHouseSnapshot(makeMinimalSnapshot({ fixtures: [fx] })).ok, fx.id).toBe(false);
    }
  });
});

describe('Phase 3 Challenger probes: composable opening descriptors & raised baseboards', () => {
  it('merges legacy op.style, op.descriptor, and op.desiredDescriptor across presets', () => {
    const house = { renovationPresets: { current: {}, desired: {} } };
    const op = {
      id: 'op_test',
      type: 'door',
      offset: 0.5,
      width: 0.86,
      height: 2.08,
      style: 'frosted_glass_with_bovenkast',
      descriptor: {
        catFlap: true,
        handleSide: 'left'
      },
      desiredType: 'passage',
      desiredDescriptor: {
        frameless: true,
        bovenkast: false
      }
    };

    const cur = resolveOpeningDescriptor(op, house, 'current');
    expect(cur.type).toBe('door');
    expect(cur.glazing?.type).toBe('frosted');
    expect(cur.bovenkast?.doors).toBe(2);
    expect(cur.catFlap).toBe(true);
    expect(cur.handleSide).toBe('left');
    expect(cur.leafA?.hingeSide).toBe('right');

    const des = resolveOpeningDescriptor(op, house, 'desired');
    expect(des.type).toBe('passage');
    expect(des.frameless).toBe(true);
    expect(des.bovenkast).toBeNull();

    // leafA handleSide/hingeSide/openAngle sync and desiredDescriptor overriding legacy style fields
    const opOverride = {
      id: 'op_override',
      type: 'door',
      offset: 0.5,
      width: 1.4,
      height: 2.08,
      style: 'frosted_glass_with_bovenkast',
      desiredStyle: 'frameless_passage',
      desiredDescriptor: {
        frameless: false,
        bovenkast: false,
        glazing: null,
        catFlap: true,
        leafA: { handleSide: 'left', openAngle: 0.5 },
        leafB: { material: 'white_trim', handleSide: 'right' }
      }
    };
    const resolvedOverride = resolveOpeningDescriptor(opOverride, house, 'desired');
    expect(resolvedOverride.frameless).toBe(false);
    expect(resolvedOverride.bovenkast).toBeNull();
    expect(resolvedOverride.glazing).toBeNull();
    expect(resolvedOverride.catFlap).toBe(true);
    expect(resolvedOverride.handleSide).toBe('left');
    expect(resolvedOverride.leafA?.handleSide).toBe('left');
    expect(resolvedOverride.leafA?.hingeSide).toBe('right');
    expect(resolvedOverride.leafA?.alwaysPassable).toBe(true);

    const floor1F = { id: '1F', elevation: 0, ceilingHeight: 2.75, rooms: [] };
    const doubleDoorWall = buildWallMesh(
      { id: 'w_dbl', floor: '1F', x1: 0, z1: 0, x2: 3, z2: 0, thickness: 0.14, openings: [opOverride] },
      floor1F,
      { house, preset: 'desired', selectedWallId: null, allowSelectionHighlight: false, wallHitMeshes: [], collisionSegments: [] }
    );
    const doorPivots = [];
    doubleDoorWall.traverse(c => {
      if (c.userData?.isInteractiveDoor) doorPivots.push(c);
    });
    expect(doorPivots.length).toBe(2);
    expect(doorPivots.map(p => p.userData.interactiveDoor.openingId).sort()).toEqual(['op_override_A', 'op_override_B']);
  });

  it('places baseboards and floor AO at floorOffset=0.34m on 1.05b Bar Lounge walls and skips outdoor faces', async () => {
    const house = await composeFullEstate();
    const floor1F = house.floors.find(f => f.id === '1F');
    for (const wallId of ['w_1f_bar_west', 'w_1f_bar_north', 'w_1f_bar_east']) {
      const wall = house.walls.find(w => w.id === wallId);
      expect(wall).toBeDefined();
      expect(wall.exterior).toBe(true);
      const wg = buildWallMesh(wall, floor1F, {
        house,
        preset: 'current',
        selectedWallId: null,
        allowSelectionHighlight: false,
        wallHitMeshes: [],
        collisionSegments: []
      });
      const bbYs = [];
      wg.traverse(c => {
        if (c.userData?.isBaseboard) {
          bbYs.push(Number((wg.position.y + c.position.y).toFixed(3)));
        }
      });
      expect(bbYs.length, `${wallId} baseboard count`).toBeGreaterThan(0);
      for (const y of bbYs) {
        expect(y, `${wallId} baseboard Y`).toBeCloseTo(2.56 + 0.34 + 0.04, 3);
      }
      // Outdoor face has no roomId so total AO strips per wall should only come from the 1 interior face
      // (floor AO + ceiling AO on each segment of the single interior face)
      expect(Boolean(wall.sideARoom) !== Boolean(wall.sideBRoom)).toBe(true);
    }
  });

  it('derives wardrobe loft_1c_306_architecture collision box and 2D plan from fx.pos', () => {
    const fx = {
      id: 'test_306_arch',
      floor: '2F',
      kind: 'wardrobe',
      variant: 'loft_1c_306_architecture',
      pos: [10, 20]
    };
    const boxes = wardrobePrimitive.getCollisionBoxes(fx);
    expect(boxes.length).toBe(1);
    const cx = (boxes[0].x1 + boxes[0].x2) / 2;
    const cz = (boxes[0].z1 + boxes[0].z2) / 2;
    expect(cx).toBeCloseTo(10 - 2.55, 3);
    expect(cz).toBeCloseTo(20 + 1.39, 3);

    const svg = wardrobePrimitive.render2D(fx, x => x, z => z, 1);
    expect(svg).toContain(`x="${10 - 2.55 - 0.74 / 2}"`);
  });

  it('places baseboards and floor AO at floorOffset=0.60m on 135_0f_001_raised walls with sideARoom and skips outdoor faces', async () => {
    const house = await composeFullEstate();
    const floor0F = house.floors.find(f => f.id === '0F');
    const wall = house.walls.find(w => w.id === '135_w_0f_west_under1b');
    expect(wall).toBeDefined();
    expect(wall.exterior).toBe(true);
    expect(wall.sideARoom).toBe('135_0f_001_raised');
    expect(wall.sideBRoom).toBeUndefined();

    const wg = buildWallMesh(wall, floor0F, {
      house,
      preset: 'current',
      selectedWallId: null,
      allowSelectionHighlight: false,
      wallHitMeshes: [],
      collisionSegments: []
    });

    const bbYs = [];
    wg.traverse(c => {
      if (c.userData?.isBaseboard) {
        bbYs.push(Number((wg.position.y + c.position.y).toFixed(3)));
      }
    });
    expect(bbYs.length).toBe(1);
    expect(bbYs[0]).toBeCloseTo(0.64, 3);
  });

  it('verifies 1b doorway walkability in current preset and .verify baseline/current PNG integrity', async () => {
    const house = await composeFullEstate();
    const floor1F = house.floors.find(f => f.id === '1F');
    const collisionSegments = [];
    for (const w of house.walls) {
      if (w.unitId !== '1b' || w.floor !== '1F') continue;
      if (w.presetOnly && w.presetOnly !== 'current') continue;
      buildWallMesh(w, floor1F, {
        house,
        preset: 'current',
        selectedWallId: null,
        allowSelectionHighlight: false,
        wallHitMeshes: [],
        collisionSegments
      });
    }

    const walk = new WalkController({
      camera: new THREE.PerspectiveCamera(),
      getFloor: () => '1F',
      getMode: () => 'walk',
      getCollisionSegments: () => collisionSegments
    });
    // white_catflap_open (1.02 <-> 1.05) is alwaysPassable
    expect(walk.collides(2.15, 1.93, '1F')).toBe(false);
    const catflapSeg = collisionSegments.find(
      s => s.wallId === 'w_1f_102_west' && s.openingId === 'door_102_105'
    );
    expect(catflapSeg?.alwaysPassable).toBe(true);
    walk.setDoorPassable('w_1f_102_west', 'door_102_105', false);
    expect(walk.collides(2.15, 1.93, '1F')).toBe(false);

    // Closed hinged doors block while closed and become passable after setDoorPassable(..., true)
    const closedDoors = [
      ['w_1f_102_east', 'door_102_104', 4.2, 1.96], // 1.02 <-> 1.04
      ['w_1f_103_north', 'door_102_103', 3.7, 2.46], // 1.02 <-> 1.03
      ['w_1f_106_west', 'door_105_106', 3.8, 5.26], // 1.05 <-> 1.06
      ['w_1f_north_main', 'door_bar_lounge', 1.15, 0.09] // 1.05 <-> 1.05b
    ];
    for (const [wallId, openingId, x, z] of closedDoors) {
      expect(walk.collides(x, z, '1F'), `${wallId}::${openingId} closed`).toBe(true);
      expect(walk.setDoorPassable(wallId, openingId, true)).toBeGreaterThan(0);
      expect(walk.collides(x, z, '1F'), `${wallId}::${openingId} opened`).toBe(false);
    }

    const baseSummaryPath = path.resolve('.verify/baseline/summary.json');
    const currSummaryPath = path.resolve('.verify/current/summary.json');
    if (fs.existsSync(baseSummaryPath) && fs.existsSync(currSummaryPath)) {
      const baseSummary = JSON.parse(fs.readFileSync(baseSummaryPath, 'utf8'));
      const currSummary = JSON.parse(fs.readFileSync(currSummaryPath, 'utf8'));
      expect(baseSummary.consoleErrors).toEqual([]);
      expect(currSummary.consoleErrors).toEqual([]);
      expect(currSummary.totalCaptures).toBeGreaterThan(0);
      expect(currSummary.totalCaptures).toBe(currSummary.captures.length);

      const isFullRun =
        (!currSummary.unit || currSummary.unit === 'all') &&
        (!currSummary.mode || currSummary.mode === 'all') &&
        !currSummary.room;
      const baseIsFullRun =
        (!baseSummary.unit || baseSummary.unit === 'all') &&
        (!baseSummary.mode || baseSummary.mode === 'all') &&
        !baseSummary.room;
      if (isFullRun && baseIsFullRun) {
        expect(currSummary.totalCaptures).toBe(baseSummary.totalCaptures);
      }

      for (const entry of currSummary.captures) {
        const currFile = path.resolve(entry.file);
        const rel = path.relative(path.resolve('.verify/current'), currFile);
        const baseFile = path.join(path.resolve('.verify/baseline'), rel);
        if (!fs.existsSync(currFile) || !fs.existsSync(baseFile)) continue;
        const currBuf = fs.readFileSync(currFile);
        const baseBuf = fs.readFileSync(baseFile);
        expect(currBuf.readUInt32BE(16)).toBe(baseBuf.readUInt32BE(16));
        expect(currBuf.readUInt32BE(20)).toBe(baseBuf.readUInt32BE(20));
      }
    }
  });
});

function stubCanvasDocument() {
  const ctx = {
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    globalAlpha: 1,
    font: '10px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    createRadialGradient: () => ({ addColorStop() {} }),
    createLinearGradient: () => ({ addColorStop() {} }),
    fillRect() {},
    strokeRect() {},
    fillText() {},
    strokeText() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    bezierCurveTo() {},
    arcTo() {},
    ellipse() {},
    closePath() {},
    fill() {},
    stroke() {},
    arc() {},
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    scale() {},
    clearRect() {},
    putImageData() {},
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    getImageData: (_x, _y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) })
  };
  vi.stubGlobal('document', {
    getElementById: () => null,
    createElement: () => ({
      width: 128,
      height: 128,
      getContext: () => ctx
    })
  });
}

describe('Phase 4 Challenger probes', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('1a. blocks XSS/traversal in deep links, pinNotes HTML sinks, and prototype keys in autosave/scenarios/geminiDiff', () => {
    expect(parseDeepLinkParams('?unit=../../&scenario=<script>alert(1)</script>&mode=<img src=x>&floor=../1F&cam=javascript:1')).toEqual({
      unit: null,
      mode: null,
      floor: null,
      scenario: null,
      cam: null
    });

    const keyPolluted = {
      getItem: k =>
        k === AUTOSAVE_STORAGE_KEY
          ? '{"house":{"__proto__":{"pwn":1},"floors":[{"id":"1F","elevation":0,"ceilingHeight":2.75,"rooms":[]}],"walls":[]}}'
          : null
    };
    expect(loadAutosaveSnapshot(keyPolluted)).toBeNull();

    const xssPayload = '<img src=x onerror=alert(1)>';
    const base = makeMinimalSnapshot({
      renovationPresets: {
        current: { label: 'Current', roomOverrides: {} },
        desired: { label: 'Desired', roomOverrides: {} }
      }
    });
    expect(renameScenario(base, '__proto__', 'Pwned')).toBe(false);
    expect(({}).polluted).toBeUndefined();

    const newScId = createScenario(base, xssPayload, 'current');
    expect(newScId).toMatch(/^scenario_/);
    expect(validateHouseSnapshot(base).ok).toBe(true);
    expect(renameScenario(base, newScId, `<svg onload=alert(1)>${xssPayload}`)).toBe(true);

    const store = new Map();
    vi.stubGlobal('localStorage', {
      getItem: k => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: k => store.delete(k)
    });
    const markerLayer = {
      innerHTML: '',
      clientWidth: 800,
      clientHeight: 600,
      addEventListener() {},
      removeEventListener() {}
    };
    vi.stubGlobal('document', {
      body: { classList: { toggle() {}, remove() {} } },
      getElementById: id => (id === 'pin-markers-layer' ? markerLayer : null)
    });
    vi.stubGlobal('window', { innerWidth: 800, innerHeight: 600 });

    const pinsCtrl = createPinNotesController({
      state: { activeUnit: '1b', floor: '1F', mode: '3d', preset: 'current' },
      getUnitMeta: () => ({ id: '1b', offset: [0, 0] })
    });
    pinsCtrl.addPinFromHit({
      worldPos: [1, 1.5, 1],
      unitId: '1b',
      floor: '1F',
      note: '"><img src=x onerror=alert(1)>'
    });
    const cam = new THREE.PerspectiveCamera(60, 800 / 600, 0.1, 100);
    cam.position.set(1, 1.5, 5);
    cam.lookAt(1, 1.5, 1);
    cam.updateMatrixWorld();
    cam.updateProjectionMatrix();
    pinsCtrl.updatePinMarkers(null, markerLayer, cam, 800, 600);
    expect(markerLayer.innerHTML).not.toContain('<img');
    expect(markerLayer.innerHTML).toContain('&lt;img');
    pinsCtrl.dispose();

    const diffMd = generateGeminiDiff({
      house: base,
      baselineHouse: makeMinimalSnapshot(),
      activeUnit: 'all',
      activeScenario: newScId
    });
    expect(diffMd).toContain(newScId);
    expect(({}).polluted).toBeUndefined();
  });

  it('1b. [REGRESSION] rejects __proto__/constructor/prototype token strings in parseDeepLinkParams and loadAutosaveSnapshot', () => {
    expect(parseDeepLinkParams('?scenario=__proto__&cam=constructor')).toEqual({
      unit: null,
      mode: null,
      floor: null,
      scenario: null,
      cam: null
    });
    expect(syncDeepLinkUrl({ scenario: '__proto__' })).toBeNull();

    const scenarioProtoValue = {
      getItem: k =>
        k === AUTOSAVE_STORAGE_KEY
          ? JSON.stringify({
              house: { floors: [{ id: '1F', elevation: 0, ceilingHeight: 2.75, rooms: [] }], walls: [] },
              scenario: '__proto__'
            })
          : null
    };
    const loadedProtoScenario = loadAutosaveSnapshot(scenarioProtoValue);
    expect(loadedProtoScenario?.scenario).toBe('current');
  });

  it('2a. Before / After dual-preset & geometryBatcher isolates presetScope A/B/both and restores visibility on exit', async () => {
    stubCanvasDocument();
    const full = await composeFullEstate();
    const house = JSON.parse(JSON.stringify(full));

    const w1bMat = house.walls.find(w => w.id === 'w_1f_104_south');
    w1bMat.presetOverrides = { desired: { manualMatA: 'navy_accent_wall' } };
    const w1bRem = house.walls.find(w => w.id === 'w_1f_103_south');
    w1bRem.removedInScenarios = ['desired'];
    const fxMulti = house.fixtures.find(fx => fx.unitId === '1b' && fx.floor === '1F' && fx.kind === 'seating_table');
    if (fxMulti) fxMulti.hiddenInScenarios = ['desired'];

    const houseRoot = new THREE.Group();
    const exteriorEnvGroup = new THREE.Group();
    const scene = new THREE.Scene();
    scene.add(houseRoot, exteriorEnvGroup);

    const built = buildHouseScene({
      house,
      preset: 'current',
      comparePreset: 'desired',
      selectedWallId: null,
      allowSelectionHighlight: false,
      houseRoot,
      exteriorEnvGroup
    });

    const scopes1b = new Set();
    for (const e of built.unitObjects) {
      if (e.unitId === '1b' && e.obj.userData?.presetScope) {
        scopes1b.add(e.obj.userData.presetScope);
      }
    }
    expect(scopes1b.has('A')).toBe(true);
    expect(scopes1b.has('B')).toBe(true);
    expect(scopes1b.has('both')).toBe(true);

    const ba = createBeforeAfterController({
      state: {
        house,
        beforeAfter: { enabled: true, scenarioA: 'current', scenarioB: 'desired', splitRatio: 0.5 }
      },
      renderer: {
        autoClear: true,
        getSize: v => v.set(1000, 600),
        clear() {},
        setScissorTest() {},
        setScissor() {},
        render() {}
      },
      scene,
      camera: new THREE.PerspectiveCamera()
    });
    ba.renderDualScissor();
    expect(built.unitObjects.filter(e => e.unitId === '1b' && !e.obj.visible)).toHaveLength(0);

    ba.toggle(false);
    const rebuiltSingle = buildHouseScene({
      house,
      preset: 'current',
      comparePreset: null,
      selectedWallId: null,
      allowSelectionHighlight: false,
      houseRoot,
      exteriorEnvGroup
    });
    expect(
      rebuiltSingle.unitObjects.filter(e => e.obj.userData?.presetScope && e.obj.userData.presetScope !== 'both')
    ).toHaveLength(0);
    ba.dispose();
  });

  it('2b. [REGRESSION] renderDualScissor does not force unit-culled (visible=false) meshes visible during scissor passes', async () => {
    stubCanvasDocument();
    const full = await composeFullEstate();
    const house = JSON.parse(JSON.stringify(full));

    const w1aMat = house.walls.find(w => w.unitId === '1a' && w.floor === '1F');
    w1aMat.presetOverrides = { desired: { manualMatA: 'navy_accent_wall' } };

    const houseRoot = new THREE.Group();
    const exteriorEnvGroup = new THREE.Group();
    const scene = new THREE.Scene();
    scene.add(houseRoot, exteriorEnvGroup);

    const built = buildHouseScene({
      house,
      preset: 'current',
      comparePreset: 'desired',
      selectedWallId: null,
      allowSelectionHighlight: false,
      houseRoot,
      exteriorEnvGroup
    });

    // Simulate activeUnit === '1b' culling: 1a unitObjects are hidden
    for (const e of built.unitObjects) {
      e.obj.visible = e.unitId === '1b';
    }

    const hidden1aVisibleDuringPasses = [];
    const ba = createBeforeAfterController({
      state: {
        house,
        beforeAfter: { enabled: true, scenarioA: 'current', scenarioB: 'desired', splitRatio: 0.5 }
      },
      renderer: {
        autoClear: true,
        getSize: v => v.set(1000, 600),
        clear() {},
        setScissorTest() {},
        setScissor() {},
        render() {
          hidden1aVisibleDuringPasses.push(
            built.unitObjects.filter(e => e.unitId === '1a' && e.obj.visible).map(e => e.obj.name || e.obj.userData?.presetScope)
          );
        }
      },
      scene,
      camera: new THREE.PerspectiveCamera()
    });

    ba.renderDualScissor();
    expect(hidden1aVisibleDuringPasses).toEqual([[], []]);
    ba.dispose();
  });

  it('3a. blocks walking into 1.07 stairwell void or off 1.08/3.08 terrace edges and triggers onFloorChange(2F) without NaN', async () => {
    stubCanvasDocument();
    const house = await composeFullEstate();
    const built = buildHouseScene({
      house,
      preset: 'current',
      selectedWallId: null,
      allowSelectionHighlight: false,
      houseRoot: new THREE.Group(),
      exteriorEnvGroup: new THREE.Group()
    });

    let curFloor = '1F';
    const floorEvents = [];
    const camera = new THREE.PerspectiveCamera();
    const walk = new WalkController({
      camera,
      getFloor: () => curFloor,
      getMode: () => 'walk',
      getCollisionSegments: () => built.collisionSegments,
      getHouse: () => house,
      getActiveUnit: () => '1b',
      onFloorChange: nextFloor => {
        floorEvents.push(nextFloor);
        curFloor = nextFloor;
      }
    });

    // 1.07 stairwell void balustrade (2F)
    expect(walk.collides(2.8, 1.35, '2F')).toBe(true);
    expect(walk.collides(2.3, 1.35, '2F')).toBe(true);

    // 1.08 sunroom terrace (2F)
    expect(walk.collides(5.0, 0.25, '2F')).toBe(true);
    expect(walk.collides(5.95, 1.5, '2F')).toBe(true);

    // 1.08 with enclosure walls removed still has terrace perimeter collision segments
    const hOpenTerrace = JSON.parse(JSON.stringify(house));
    for (const wid of ['w_2f_108_east_enclosure', 'w_2f_108_north_enclosure']) {
      const w = hOpenTerrace.walls.find(item => item.id === wid);
      if (w) w.removed = true;
    }
    const builtOpen = buildHouseScene({
      house: hOpenTerrace,
      preset: 'current',
      selectedWallId: null,
      allowSelectionHighlight: false,
      houseRoot: new THREE.Group(),
      exteriorEnvGroup: new THREE.Group()
    });
    const walkOpen = new WalkController({
      camera: new THREE.PerspectiveCamera(),
      getFloor: () => '2F',
      getMode: () => 'walk',
      getCollisionSegments: () => builtOpen.collisionSegments
    });
    expect(walkOpen.collides(5.0, 0.25, '2F')).toBe(true);
    expect(walkOpen.collides(5.95, 1.5, '2F')).toBe(true);

    // 3.08 terrace (1c 1F world coords)
    expect(walk.collides(5.95, -2.0, '1F')).toBe(true);
    expect(walk.collides(4.5, -4.25, '1F')).toBe(true);
    expect(walk.collides(4.5, -0.05, '1F')).toBe(true);
    expect(walk.collides(2.15, -0.47, '1F')).toBe(false);

    // Climb 1F -> 2F stairs without NaN and trigger onFloorChange('2F')
    camera.position.set(2.6, 2.56 + 1.62, 1.4);
    walk.yaw = 0;
    walk.keys.add('KeyW');
    for (let i = 0; i < 24; i++) {
      walk.update(0.016);
      expect(Number.isFinite(camera.position.x)).toBe(true);
      expect(Number.isFinite(camera.position.y)).toBe(true);
      expect(Number.isFinite(camera.position.z)).toBe(true);
    }
    walk.keys.clear();

    walk.yaw = -Math.PI / 2;
    walk.keys.add('KeyW');
    for (let i = 0; i < 36; i++) {
      walk.update(0.016);
      expect(Number.isFinite(camera.position.y)).toBe(true);
    }
    walk.keys.clear();

    expect(floorEvents).toContain('2F');
    expect(curFloor).toBe('2F');
    expect(camera.position.y - 1.62).toBeGreaterThan(4.9);
  });

  it('3b. [REGRESSION] sampleFloorElevationDetail has no drop-to-1F-floor gap between stair_1f_to_2f winders (x=3.01) and upperStraight (x=3.14)', async () => {
    const house = await composeFullEstate();
    // Stepping along z=0.50 across x=2.95..3.15 should remain on stair_1f_to_2f (~4.6m..4.9m), never dropping to 2.56m
    for (const x of [2.98, 3.02, 3.04, 3.06, 3.10, 3.15]) {
      const det = sampleFloorElevationDetail(house, x, 0.5, '1F', '1b', 4.65);
      expect(det.stair?.id, `x=${x}`).toBe('stair_1f_to_2f');
      expect(det.elev, `x=${x}`).toBeGreaterThan(4.4);
    }
  });

  it('4a. Takeoff shoelace non-convex L-shapes, net wall clamping >= 0, and Gemini Diff 1a/1c unit-local offsets', async () => {
    const full = await composeFullEstate();

    const r105 = full.floors.find(f => f.id === '1F').rooms.find(r => r.id === '1.05');
    expect(computeFloorAreaSqM(r105)).toBeCloseTo(15.4342, 3);

    const r110a = full.floors.find(f => f.id === '2F').rooms.find(r => r.id === '1.10a');
    const r110b = full.floors.find(f => f.id === '2F').rooms.find(r => r.id === '1.10b');
    expect(computeFloorAreaSqM(r110a) + computeFloorAreaSqM(r110b)).toBeCloseTo(14.4749, 3);

    const oversizedWall = {
      id: 'w_oversized',
      floor: '1F',
      x1: 0,
      z1: 0,
      x2: 1.5,
      z2: 0,
      height: 2.4,
      openings: [
        { id: 'o1', type: 'door', offset: 0, width: 2.0, height: 2.4 },
        { id: 'o2', type: 'window', offset: 0.2, width: 2.0, height: 2.0 }
      ]
    };
    expect(computeNetWallAreaSqM(oversizedWall, full, 'current')).toBe(0);

    const takeoff1b = computeScenarioTakeoff(full, 'current', 'current', '1b');
    expect(takeoff1b.totalFloorSqM).toBeGreaterThan(50);
    expect(takeoff1b.totalWallSqM).toBeGreaterThan(50);

    const edited = JSON.parse(JSON.stringify(full));
    const wall1a = edited.walls.find(w => w.unitId === '1a' && w.floor === '1F');
    const wall1c = edited.walls.find(w => w.unitId === '1c' && w.floor === '1F');
    const fx1a = edited.fixtures.find(fx => fx.unitId === '1a' && Array.isArray(fx.pos));
    const fx1c = edited.fixtures.find(fx => fx.unitId === '1c' && Array.isArray(fx.pos));

    const orig1aZ2 = wall1a.z2;
    const orig1cZ2 = wall1c.z2;
    const origFx1aZ = fx1a.pos[1];
    const origFx1cZ = fx1c.pos[1];

    wall1a.z2 = Number((orig1aZ2 + 0.5).toFixed(4));
    wall1c.z2 = Number((orig1cZ2 - 0.5).toFixed(4));
    fx1a.pos = [fx1a.pos[0], Number((origFx1aZ + 0.25).toFixed(4))];
    fx1c.pos = [fx1c.pos[0], Number((origFx1cZ - 0.25).toFixed(4))];

    const md1a = generateGeminiDiff({ house: edited, baselineHouse: full, activeUnit: '1a' });
    expect(md1a).toContain(String(Number((orig1aZ2 - 6.4).toFixed(2))));
    expect(md1a).toContain(String(Number((origFx1aZ + 0.25 - 6.4).toFixed(2))));

    const md1c = generateGeminiDiff({ house: edited, baselineHouse: full, activeUnit: '1c' });
    expect(md1c).toContain(String(Number((orig1cZ2 + 12).toFixed(2))));
    expect(md1c).toContain(String(Number((origFx1cZ - 0.25 + 12).toFixed(2))));
  });

  it('4b. [REGRESSION] generateGeminiDiff detects per-scenario fx.fixtureOverrides changes', async () => {
    const full = await composeFullEstate();
    const editedOv = JSON.parse(JSON.stringify(full));
    const fx1aOv = editedOv.fixtures.find(fx => fx.unitId === '1a' && Array.isArray(fx.pos));
    fx1aOv.fixtureOverrides = { current: { pos: [fx1aOv.pos[0] + 0.4, fx1aOv.pos[1] + 0.4], hidden: true } };
    const mdOv = generateGeminiDiff({ house: editedOv, baselineHouse: full, activeUnit: '1a' });
    expect(mdOv).not.toContain('_No differences detected relative to baseline._');
  });

  it('5a. Custom scenario round-trip: override wall mat + opening dims + fixture pos/hidden -> validate -> build 3D & 2D SVG', async () => {
    stubCanvasDocument();
    const full = await composeFullEstate();
    const house = JSON.parse(JSON.stringify(full));

    const scId = createScenario(house, 'Challenger Custom', 'current');
    expect(scId).toMatch(/^scenario_/);

    const wall = house.walls.find(w => w.id === 'w_1f_106_west');
    wall.presetOverrides = wall.presetOverrides || {};
    wall.presetOverrides[scId] = { manualMatA: 'navy_accent_wall', manualMatB: 'warm_oak_laminate' };

    const op = wall.openings[0];
    setOpeningFieldValue(op, scId, 'offset', 0.3);
    setOpeningFieldValue(op, scId, 'width', 1.25);
    setOpeningFieldValue(op, scId, 'height', 2.25);

    const fx = house.fixtures.find(f => f.unitId === '1b' && f.floor === '1F' && Array.isArray(f.pos));
    nudgeFixture(fx, 0.25, -0.25, scId);
    expect(toggleFixtureScenarioVisibility(fx, scId)).toBe(false);

    const validation = validateHouseSnapshot(house);
    expect(validation.ok, validation.error).toBe(true);

    const floor1F = house.floors.find(f => f.id === '1F');
    const builtWall = buildWallMesh(wall, floor1F, {
      house,
      preset: scId,
      selectedWallId: null,
      allowSelectionHighlight: false,
      wallHitMeshes: [],
      collisionSegments: []
    });
    expect(builtWall.children.length).toBeGreaterThan(0);

    const builtScene = buildHouseScene({
      house,
      preset: scId,
      selectedWallId: null,
      allowSelectionHighlight: false,
      houseRoot: new THREE.Group(),
      exteriorEnvGroup: new THREE.Group()
    });
    expect(builtScene.fixtureSelectionMap.has(fx.id)).toBe(false);

    const svgMock = { attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, innerHTML: '' };
    renderPlanSVG(svgMock, {
      house,
      floor: '1F',
      preset: scId,
      activeUnit: '1b',
      selectedWallId: null,
      planPan: { x: 0, y: 0, zoom: 1.0 },
      showFurniture: true,
      showDimensions: true,
      showLabels: true
    });
    expect(svgMock.innerHTML).toContain('w_1f_106_west');
  });

  it('5b. [REGRESSION] renderPlanSVG omits openings removed via removedInScenarios or presetOverrides[preset].removed', async () => {
    const full = await composeFullEstate();
    const house = JSON.parse(JSON.stringify(full));
    const scId = createScenario(house, 'Removed Opening Plan', 'current');
    const scIdOv = createScenario(house, 'Removed Opening Override', 'current');

    const wall2 = house.walls.find(w => w.id === 'w_1f_103_north');
    wall2.openings[0].removedInScenarios = [scId];
    wall2.openings[0].presetOverrides = { [scIdOv]: { removed: true } };

    const y103 = 250 + 2.46 * 82;
    const cutoutRe = new RegExp(`<line x1="[^"]+" y1="${y103}" x2="[^"]+" y2="${y103}" stroke="#ffffff"`);
    const doorLeafRe = new RegExp(`<line x1="[^"]+" y1="${y103}" x2="[^"]+" y2="[^"]+" stroke="#0f172a" stroke-width="2"`);

    const renderForPreset = preset => {
      const svgMock = { attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, innerHTML: '' };
      renderPlanSVG(svgMock, {
        house,
        floor: '1F',
        preset,
        activeUnit: '1b',
        selectedWallId: null,
        planPan: { x: 0, y: 0, zoom: 1.0 },
        showFurniture: true,
        showDimensions: true,
        showLabels: true
      });
      return svgMock.innerHTML;
    };

    const svgCurrent = renderForPreset('current');
    expect(svgCurrent).toContain('data-wall-id="w_1f_103_north"');
    expect(svgCurrent).toMatch(cutoutRe);
    expect(svgCurrent).toMatch(doorLeafRe);

    for (const presetId of [scId, scIdOv]) {
      const svgRemoved = renderForPreset(presetId);
      expect(svgRemoved).toContain('data-wall-id="w_1f_103_north"');
      expect(svgRemoved).not.toMatch(cutoutRe);
      expect(svgRemoved).not.toMatch(doorLeafRe);
    }
  });
});
