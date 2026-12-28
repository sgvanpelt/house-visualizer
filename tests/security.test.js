import { describe, expect, it } from 'vitest';
import { composeFullEstate } from '../src/data/composeEstate.js';
import { getMaterial, normalizeMaterialKey } from '../src/materials/proceduralMaterials.js';
import { escapeHtml, parseSafeJson, validateHouseSnapshot } from '../src/utils/houseValidation.js';

describe('security helpers: escapeHtml', () => {
  it('escapes HTML and attribute metacharacters', () => {
    expect(escapeHtml('<img src=x onerror="alert(1)"> & \'test\'')).toBe(
      '&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &#39;test&#39;'
    );
    expect(escapeHtml(null)).toBe('');
    expect(escapeHtml(undefined)).toBe('');
  });
});

describe('security helpers: parseSafeJson & validateHouseSnapshot', () => {
  it('accepts the composed estate snapshot', async () => {
    const estate = await composeFullEstate();
    const res = validateHouseSnapshot(estate);
    expect(res.ok).toBe(true);
  });

  it('accepts a minimal legacy v1.1.0 snapshot', () => {
    const legacy = {
      floors: [
        {
          id: '1F',
          elevation: 2.9,
          ceilingHeight: 2.75,
          rooms: [{ id: '1.02', bounds: { x1: 0, z1: 0, x2: 3, z2: 3 } }]
        }
      ],
      walls: [
        {
          id: 'w1',
          floor: '1F',
          x1: 0,
          z1: 0,
          x2: 3,
          z2: 0,
          thickness: 0.14,
          openings: [{ id: 'op1', type: 'door', offset: 0.5, width: 0.9, height: 2.08 }]
        }
      ]
    };
    expect(validateHouseSnapshot(legacy).ok).toBe(true);
  });

  it('rejects prototype-pollution keys in raw JSON text', () => {
    expect(() => parseSafeJson('{"__proto__":{"polluted":true},"floors":[],"walls":[]}')).toThrow(
      'Forbidden property in JSON file'
    );
    expect(() => parseSafeJson('{"constructor":{"prototype":{"polluted":true}}}')).toThrow(
      'Forbidden property in JSON file'
    );
  });

  it('rejects XSS payloads in opening type and invalid numeric coordinates', () => {
    const badType = {
      floors: [{ id: '1F', elevation: 0, ceilingHeight: 2.7 }],
      walls: [
        {
          id: 'w1',
          floor: '1F',
          x1: 0,
          z1: 0,
          x2: 3,
          z2: 0,
          openings: [{ id: 'o1', type: '<img src=x onerror=alert(1)>', offset: 0.5, width: 0.9, height: 2 }]
        }
      ]
    };
    expect(validateHouseSnapshot(badType).ok).toBe(false);

    const badCoord = {
      floors: [{ id: '1F', elevation: 0, ceilingHeight: 2.7 }],
      walls: [{ id: 'w1', floor: '1F', x1: '0" onload="alert(1)', z1: 0, x2: 3, z2: 0 }]
    };
    expect(validateHouseSnapshot(badCoord).ok).toBe(false);
  });

  it('rejects non-finite numbers and oversized arrays', () => {
    const nonFinite = {
      floors: [{ id: '1F', elevation: Number.POSITIVE_INFINITY, ceilingHeight: 2.7 }],
      walls: []
    };
    expect(validateHouseSnapshot(nonFinite).ok).toBe(false);

    const tooManyWalls = {
      floors: [{ id: '1F', elevation: 0, ceilingHeight: 2.7 }],
      walls: Array.from({ length: 1001 }, (_, i) => ({
        id: `w_${i}`,
        floor: '1F',
        x1: 0,
        z1: 0,
        x2: 1,
        z2: 0
      }))
    };
    expect(validateHouseSnapshot(tooManyWalls).ok).toBe(false);
  });

  it('rejects unknown floor references and invalid cameraPresets', () => {
    const badFloorRef = {
      floors: [{ id: '1F', elevation: 0, ceilingHeight: 2.7 }],
      walls: [{ id: 'w1', floor: '9F', x1: 0, z1: 0, x2: 2, z2: 0 }]
    };
    expect(validateHouseSnapshot(badFloorRef).ok).toBe(false);

    const badCam = {
      floors: [{ id: '1F', elevation: 0, ceilingHeight: 2.7 }],
      walls: [],
      cameraPresets: [{ id: 'c1', label: 'bad', floor: '1F', pos: [0, 0, 'x'], lookAt: [0, 0, 0] }]
    };
    expect(validateHouseSnapshot(badCam).ok).toBe(false);

    const validCamExtras = {
      floors: [{ id: '1F', elevation: 0, ceilingHeight: 2.7 }],
      walls: [],
      cameraPresets: [
        {
          id: 'c1',
          label: 'good',
          floor: '1F',
          pos: [1, 1.6, 1],
          lookAt: [2, 1.5, 2],
          fov: 66,
          referencePhoto: 'current/IMG_5133.jpg'
        }
      ]
    };
    expect(validateHouseSnapshot(validCamExtras).ok).toBe(true);

    const badCamRef = {
      floors: [{ id: '1F', elevation: 0, ceilingHeight: 2.7 }],
      walls: [],
      cameraPresets: [
        {
          id: 'c1',
          label: 'bad ref',
          floor: '1F',
          pos: [1, 1.6, 1],
          lookAt: [2, 1.5, 2],
          referencePhoto: '../secrets.txt'
        }
      ]
    };
    expect(validateHouseSnapshot(badCamRef).ok).toBe(false);

    const badCamFov = {
      floors: [{ id: '1F', elevation: 0, ceilingHeight: 2.7 }],
      walls: [],
      cameraPresets: [
        {
          id: 'c1',
          label: 'bad fov',
          floor: '1F',
          pos: [1, 1.6, 1],
          lookAt: [2, 1.5, 2],
          fov: 150
        }
      ]
    };
    expect(validateHouseSnapshot(badCamFov).ok).toBe(false);
  });

  it('strips SVG url() paint-server references in renderPlanSVG', async () => {
    const { renderPlanSVG } = await import('../src/plan/svgRenderer.js');
    const mockSvg = { attrs: {}, innerHTML: '', setAttribute(k, v) { this.attrs[k] = v; } };
    renderPlanSVG(mockSvg, {
      house: {
        floors: [
          {
            id: '1F',
            elevation: 0,
            ceilingHeight: 2.7,
            rooms: [
              {
                id: 'r1',
                name: 'Room <script>alert(1)</script>',
                planFill: 'url(https://evil.example/leak.svg#p)',
                bounds: { x1: 0, z1: 0, x2: 3, z2: 3 },
                labelPos: [1.5, 1.5]
              }
            ]
          }
        ],
        walls: [],
        stairs: [],
        fixtures: [],
        planOverlays: {}
      },
      floor: '1F',
      preset: 'current',
      activeUnit: 'all',
      selectedWallId: null,
      planPan: { x: 0, y: 0, zoom: 1 },
      showFurniture: true,
      showDimensions: false,
      showLabels: true
    });
    expect(mockSvg.innerHTML).not.toContain('evil.example');
    expect(mockSvg.innerHTML).not.toContain('<script>');
    expect(mockSvg.innerHTML).toContain('fill="#faf8f3"');
  });

  it('rejects infinite-loop balustrade spindleStep and huge stair/exterior loop counts (AUD-01)', () => {
    const zeroStep = {
      floors: [{ id: '1F', elevation: 0, ceilingHeight: 2.7 }],
      walls: [],
      stairs: [
        {
          id: 's1',
          kind: 'quarter_turn_winder',
          fromFloor: '1F',
          toFloor: '1F',
          steps: 14,
          upperWell: {
            balustrade: { spindleStep: 0, spindleStartX: 0, spindleEndX: 2 }
          }
        }
      ]
    };
    expect(validateHouseSnapshot(zeroStep).ok).toBe(false);

    const hugeSteps = {
      floors: [{ id: '1F', elevation: 0, ceilingHeight: 2.7 }],
      walls: [],
      stairs: [{ id: 's1', kind: 'straight', fromFloor: '1F', toFloor: '1F', steps: 1e9 }]
    };
    expect(validateHouseSnapshot(hugeSteps).ok).toBe(false);

    const hugePlanter = {
      floors: [{ id: '1F', elevation: 0, ceilingHeight: 2.7 }],
      walls: [],
      exterior: { planters: [{ pos: [0, 0], size: [1e9, 1] }] }
    };
    expect(validateHouseSnapshot(hugePlanter).ok).toBe(false);

    const hugeStones = {
      floors: [{ id: '1F', elevation: 0, ceilingHeight: 2.7 }],
      walls: [],
      exterior: { courtyard: { steppingStones: { count: 99999 } } }
    };
    expect(validateHouseSnapshot(hugeStones).ok).toBe(false);

    const hugeBrackets = {
      floors: [{ id: '1F', elevation: 0, ceilingHeight: 2.7 }],
      walls: [],
      exterior: { streetFacade: { cornice: { bracketCount: 99999 } } }
    };
    expect(validateHouseSnapshot(hugeBrackets).ok).toBe(false);
  });

  it('rejects malicious Desired-preset opening overrides (AUD-02)', () => {
    const badDesired = {
      floors: [{ id: '1F', elevation: 0, ceilingHeight: 2.7 }],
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
              id: 'op1',
              type: 'passage',
              offset: 0.5,
              width: 0.9,
              height: 2.0,
              desiredWidth: 1e8
            }
          ]
        }
      ]
    };
    expect(validateHouseSnapshot(badDesired).ok).toBe(false);
  });

  it('prevents Object.prototype alias lookups and unbounded materialCache growth (AUD-05)', () => {
    expect(normalizeMaterialKey('toString')).toBe('toString');
    expect(typeof normalizeMaterialKey('toString')).toBe('string');
    expect(normalizeMaterialKey('valueOf')).toBe('valueOf');
    expect(normalizeMaterialKey(123)).toBe('white_plaster');

    const m1 = getMaterial('unknown_attacker_key_1');
    const m2 = getMaterial('unknown_attacker_key_2');
    expect(m1).toBe(m2);
  });

  it('caps stair loops and allowlists SVG anchor/dash attributes in renderPlanSVG (AUD-01/AUD-06)', async () => {
    const { renderPlanSVG } = await import('../src/plan/svgRenderer.js');
    const mockSvg = { attrs: {}, innerHTML: '', setAttribute(k, v) { this.attrs[k] = v; } };
    renderPlanSVG(mockSvg, {
      house: {
        floors: [{ id: '1F', elevation: 0, ceilingHeight: 2.7, rooms: [] }],
        walls: [],
        stairs: [
          {
            id: 's1',
            kind: 'straight',
            fromFloor: '1F',
            toFloor: '1F',
            start: { x: 0, z: 0 },
            end: { x: 2, z: 0 },
            steps: 1e9
          }
        ],
        fixtures: [],
        planOverlays: {
          '1F': {
            dashedLines: [{ from: [0, 0], to: [1, 1], dash: 'evil-dash' }],
            annotations: [{ pos: [1, 1], text: 'hi', anchor: 'invalid-anchor' }]
          }
        }
      },
      floor: '1F',
      preset: 'current',
      activeUnit: 'all',
      selectedWallId: null,
      planPan: { x: 0, y: 0, zoom: 1 },
      showFurniture: false,
      showDimensions: false,
      showLabels: false
    });
    const lineCount = (mockSvg.innerHTML.match(/<line /g) || []).length;
    expect(lineCount).toBeLessThanOrEqual(105);
    expect(mockSvg.innerHTML).toContain('stroke-dasharray="4 3"');
    expect(mockSvg.innerHTML).toContain('text-anchor="middle"');
  });
});
