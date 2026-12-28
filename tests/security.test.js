import { describe, expect, it } from 'vitest';
import { composeEstate } from '../src/data/composeEstate.js';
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
  it('accepts the composed estate snapshot', () => {
    const estate = composeEstate();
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
});
