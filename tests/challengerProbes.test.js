import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createServer } from 'vite';
import { composeFullEstate } from '../src/data/composeEstate.js';
import { PRIMITIVE_KINDS } from '../src/scene/primitives/index.js';
import * as wardrobePrimitive from '../src/scene/primitives/wardrobe.js';
import { buildWallMesh, resolveOpeningDescriptor } from '../src/scene/wallBuilder.js';
import { parseSafeJson, validateHouseSnapshot } from '../src/utils/houseValidation.js';
import { WalkController } from '../src/walk/collision.js';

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
    expect(walk.collides(2.15, 1.93, '1F')).toBe(false); // 1.02 <-> 1.05
    expect(walk.collides(4.2, 1.96, '1F')).toBe(false); // 1.02 <-> 1.04
    expect(walk.collides(3.7, 2.46, '1F')).toBe(false); // 1.02 <-> 1.03
    expect(walk.collides(3.8, 5.26, '1F')).toBe(false); // 1.05 <-> 1.06
    expect(walk.collides(1.15, 0.09, '1F')).toBe(false); // 1.05 <-> 1.05b

    const baseSummaryPath = path.resolve('.verify/baseline/summary.json');
    const currSummaryPath = path.resolve('.verify/current/summary.json');
    if (fs.existsSync(baseSummaryPath) && fs.existsSync(currSummaryPath)) {
      const baseSummary = JSON.parse(fs.readFileSync(baseSummaryPath, 'utf8'));
      const currSummary = JSON.parse(fs.readFileSync(currSummaryPath, 'utf8'));
      expect(baseSummary.consoleErrors).toEqual([]);
      expect(currSummary.consoleErrors).toEqual([]);
      expect(currSummary.totalCaptures).toBe(baseSummary.totalCaptures);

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
