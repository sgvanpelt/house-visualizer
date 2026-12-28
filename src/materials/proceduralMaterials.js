import * as THREE from 'three';

export const MATERIAL_OPTIONS = [
  ['white_plaster', 'White Plaster'],
  ['navy_vertical_panel', 'Navy Vertical Paneling'],
  ['navy_accent_wall', 'Deep Navy Accent'],
  ['cream_marble_tile_with_border', 'Cream Marble Tile + Border'],
  ['large_warm_grey_concrete_tile', 'Warm Grey Concrete Tile'],
  ['white_kitchen_tile', 'White Kitchen Tile'],
  ['dutch_red_brick', 'Dutch Red Brick'],
  ['dutch_brown_brick', 'Dutch Brown Brick'],
  ['painted_cream_brick', 'Painted Cream Brick'],
  ['painted_grey_brick', 'Painted Grey Brick'],
  ['rustic_wood_plank', 'Rustic Wood Planks'],
  ['dark_timber_plank', 'Dark Timber Cladding'],
  ['weathered_vertical_slats', 'Weathered Timber Slats'],
  ['exterior_white_trim', 'Exterior White Trim'],
  ['white_horizontal_shiplap', 'White Horizontal Shiplap'],
  ['white_beveled_ceiling_slats', 'White Beveled Ceiling Slats'],
  ['cream_wood_grain_panel', 'Cream Wood-Grain Wall Panel'],
  ['white_panel_bunny_border', 'White Wall + Blue Bunny Border'],
  ['honey_wood_plank_ceiling', 'Honey Wood Plank Ceiling'],
  ['cream_square_tile', 'Cream Square Tile'],
  ['weathered_wood_decking', 'Weathered Wood Decking'],
  ['mossy_clay_pantile', 'Mossy Clay Pantiles'],
  ['green_corrugated_roof', 'Green Corrugated Roof']
];

// Normalize legacy / alternate keys into canonical schema material names (null-prototype to avoid prototype lookups)
const MATERIAL_ALIASES = Object.assign(Object.create(null), {
  red_brick: 'dutch_red_brick',
  navy_panel: 'navy_vertical_panel',
  navy_solid: 'navy_accent_wall',
  cream_tile: 'cream_marble_tile_with_border',
  cream_marble_tile: 'cream_marble_tile_with_border',
  concrete_tile: 'large_warm_grey_concrete_tile',
  dark_laminate: 'dark_wood_laminate',
  warm_oak: 'warm_oak_laminate',
  terracotta: 'terracotta_tile',
  charcoal_tile: 'dark_charcoal_tile',
  beige_carpet: 'ribbed_beige_carpet',
  hall_vinyl: 'hallway_vinyl_beige',
  entry_mat: 'entry_mat_tile',
  rustic_raw_wood: 'beech_wood',
  clean_oak_white_risers: 'oak_wood'
});

const FALLBACK_CACHE_KEY = '__fallback_default__';
const materialCache = new Map();
const standardMaterialCache = new Map();
const basicMaterialCache = new Map();
const _tmpColor = new THREE.Color();

let currentIsMobile = false;
let currentMaxAnisotropy = 4;

export function getEffectiveAnisotropy() {
  return Math.min(currentIsMobile ? 2 : 4, currentMaxAnisotropy);
}

/**
 * Configure renderer texture budget & anisotropy caps.
 * Resets cached procedural maps when mobile/desktop resolution tier flips.
 */
export function setRendererCapabilities(maxAnisotropy, isMobile) {
  const nextIsMobile = Boolean(isMobile);
  const parsedAniso = Number(maxAnisotropy);
  const nextMaxAniso = Number.isFinite(parsedAniso) && parsedAniso > 0 ? parsedAniso : 4;

  const tierChanged = nextIsMobile !== currentIsMobile;
  currentIsMobile = nextIsMobile;
  currentMaxAnisotropy = nextMaxAniso;

  const targetAniso = getEffectiveAnisotropy();

  if (tierChanged) {
    const disposedTextures = new Set();
    for (const mat of materialCache.values()) {
      for (const texProp of ['map', 'bumpMap', 'normalMap', 'roughnessMap', 'emissiveMap']) {
        const tex = mat?.[texProp];
        if (tex && !disposedTextures.has(tex)) {
          disposedTextures.add(tex);
          tex.dispose();
        }
      }
      mat?.dispose?.();
    }
    materialCache.clear();
    return true;
  }

  for (const mat of materialCache.values()) {
    for (const texProp of ['map', 'bumpMap', 'normalMap', 'roughnessMap', 'emissiveMap']) {
      const tex = mat?.[texProp];
      if (tex && tex.anisotropy !== targetAniso) {
        tex.anisotropy = targetAniso;
        tex.needsUpdate = true;
      }
    }
  }
  return false;
}

function normalizeColorHex(colorHex) {
  if (colorHex === undefined || colorHex === null) return 'ffffff';
  if (typeof colorHex === 'number' && Number.isFinite(colorHex)) {
    return (colorHex >>> 0).toString(16).padStart(6, '0').slice(-6);
  }
  _tmpColor.set(colorHex);
  return _tmpColor.getHexString();
}

export function getCachedStandardMaterial(colorHex, opts = {}) {
  const hex = normalizeColorHex(colorHex);
  const roughness = opts.roughness ?? 1.0;
  const metalness = opts.metalness ?? 0.0;
  const opacity = opts.opacity ?? 1.0;
  const transparent = Boolean(opts.transparent ?? opacity < 1.0);
  const side = opts.side ?? THREE.FrontSide;
  const emissive = opts.emissive !== undefined ? normalizeColorHex(opts.emissive) : '000000';
  const emissiveIntensity = opts.emissiveIntensity ?? 1.0;
  const flatShading = Boolean(opts.flatShading);
  const depthWrite = opts.depthWrite ?? true;
  const toneMapped = opts.toneMapped ?? true;
  const envMapIntensity = opts.envMapIntensity ?? 1.0;
  const mapUuid = opts.map?.uuid || '';

  const key = `std|${hex}|r=${roughness}|m=${metalness}|o=${opacity}|t=${transparent}|s=${side}|e=${emissive}|ei=${emissiveIntensity}|fs=${flatShading}|dw=${depthWrite}|tm=${toneMapped}|emi=${envMapIntensity}|map=${mapUuid}`;
  if (standardMaterialCache.has(key)) return standardMaterialCache.get(key);

  const params = {
    color: Number.parseInt(hex, 16),
    roughness,
    metalness,
    opacity,
    transparent,
    side,
    emissive: Number.parseInt(emissive, 16),
    emissiveIntensity,
    flatShading,
    depthWrite,
    toneMapped,
    envMapIntensity
  };
  if (opts.map) params.map = opts.map;
  const mat = new THREE.MeshStandardMaterial(params);
  standardMaterialCache.set(key, mat);
  return mat;
}

export function getCachedBasicMaterial(colorHex, opts = {}) {
  const hex = normalizeColorHex(colorHex);
  const opacity = opts.opacity ?? 1.0;
  const transparent = Boolean(opts.transparent ?? opacity < 1.0);
  const side = opts.side ?? THREE.FrontSide;
  const depthWrite = opts.depthWrite ?? true;
  const toneMapped = opts.toneMapped ?? true;
  const polygonOffset = Boolean(opts.polygonOffset);
  const polygonOffsetFactor = opts.polygonOffsetFactor ?? 0;
  const polygonOffsetUnits = opts.polygonOffsetUnits ?? 0;
  const mapUuid = opts.map?.uuid || '';

  const key = `bas|${hex}|o=${opacity}|t=${transparent}|s=${side}|dw=${depthWrite}|tm=${toneMapped}|po=${polygonOffset}:${polygonOffsetFactor}:${polygonOffsetUnits}|map=${mapUuid}`;
  if (basicMaterialCache.has(key)) return basicMaterialCache.get(key);

  const params = {
    color: Number.parseInt(hex, 16),
    opacity,
    transparent,
    side,
    depthWrite,
    toneMapped,
    polygonOffset,
    polygonOffsetFactor,
    polygonOffsetUnits
  };
  if (opts.map) params.map = opts.map;
  const mat = new THREE.MeshBasicMaterial(params);
  basicMaterialCache.set(key, mat);
  return mat;
}

function seededRand(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeCanvasTexture(w, h, drawFn, repX = 1, repY = 1, isColor = true) {
  const canvas = document.createElement('canvas');
  const targetW = !isColor && currentIsMobile ? Math.min(w, 128) : w;
  const targetH = !isColor && currentIsMobile ? Math.min(h, 128) : h;
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    if (targetW !== w || targetH !== h) {
      ctx.save();
      ctx.scale(targetW / w, targetH / h);
      drawFn(ctx, w, h);
      ctx.restore();
    } else {
      drawFn(ctx, w, h);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repX, repY);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = getEffectiveAnisotropy();
  return tex;
}

function makeBumpRoughnessPair(w, h, drawBump, drawRough, repX = 1, repY = 1) {
  return {
    bumpMap: makeCanvasTexture(w, h, drawBump, repX, repY, false),
    roughnessMap: makeCanvasTexture(w, h, drawRough, repX, repY, false)
  };
}

export function normalizeMaterialKey(key) {
  if (typeof key !== 'string' || !key) return 'white_plaster';
  return Object.hasOwn(MATERIAL_ALIASES, key) ? MATERIAL_ALIASES[key] : key;
}

export function getMaterial(rawKey) {
  const id = normalizeMaterialKey(rawKey);
  if (materialCache.has(id)) return materialCache.get(id);

  let mat;
  switch (id) {
    case 'white_plaster': {
      const rand = seededRand(1001);
      const bump = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#808080';
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 1400; i++) {
          const v = 114 + Math.floor(rand() * 28);
          ctx.fillStyle = `rgb(${v},${v},${v})`;
          ctx.fillRect(rand() * w, rand() * h, 4, 4);
        }
      }, 2.0, 2.0, false);
      mat = new THREE.MeshStandardMaterial({
        color: 0xf4f1ea,
        bumpMap: bump,
        bumpScale: 0.008,
        roughness: 0.9,
        metalness: 0.01,
        envMapIntensity: 0.65
      });
      break;
    }

    case 'exterior_white_trim':
    case 'white_trim':
      mat = new THREE.MeshStandardMaterial({
        color: 0xf8f8f6,
        roughness: 0.34,
        metalness: 0.03,
        envMapIntensity: 0.9
      });
      break;

    case 'navy_vertical_panel': {
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#0d3e68';
        ctx.fillRect(0, 0, w, h);
        for (let x = 0; x < w; x += 32) {
          ctx.fillStyle = 'rgba(255,255,255,0.045)';
          ctx.fillRect(x + 2, 0, 12, h);
          ctx.strokeStyle = 'rgba(0,0,0,0.42)';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, h);
          ctx.stroke();
        }
      }, 1.0, 0.45);
      const { bumpMap, roughnessMap } = makeBumpRoughnessPair(
        256, 256,
        (ctx, w, h) => {
          ctx.fillStyle = '#c8c8c8';
          ctx.fillRect(0, 0, w, h);
          for (let x = 0; x < w; x += 32) {
            ctx.fillStyle = '#202020';
            ctx.fillRect(x, 0, 3, h);
          }
        },
        (ctx, w, h) => {
          ctx.fillStyle = '#7c7c7c';
          ctx.fillRect(0, 0, w, h);
          for (let x = 0; x < w; x += 32) {
            ctx.fillStyle = '#d0d0d0';
            ctx.fillRect(x, 0, 3, h);
          }
        },
        1.0, 0.45
      );
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        bumpMap,
        bumpScale: 0.025,
        roughnessMap,
        roughness: 1.0,
        metalness: 0.05
      });
      break;
    }

    case 'navy_accent_wall':
      mat = new THREE.MeshStandardMaterial({
        color: 0x0c3457,
        roughness: 0.62,
        metalness: 0.04,
        envMapIntensity: 0.75
      });
      break;

    case 'cream_marble_tile_with_border': {
      const rand = seededRand(1041);
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#ece4d5';
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 64; i++) {
          ctx.fillStyle = 'rgba(190,175,152,0.24)';
          ctx.fillRect(rand() * w, rand() * h, 28, 14);
        }
        ctx.strokeStyle = '#c4b8a8';
        ctx.lineWidth = 2.5;
        for (let g = 0; g <= w; g += 64) {
          ctx.beginPath(); ctx.moveTo(g, 0); ctx.lineTo(g, h); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(0, g); ctx.lineTo(w, g); ctx.stroke();
        }
        ctx.fillStyle = '#d9ccb8';
        ctx.fillRect(0, 96, w, 20);
        ctx.strokeStyle = '#a89276';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(0, 96, w, 20);
        for (let x = 16; x < w; x += 32) {
          ctx.beginPath(); ctx.arc(x, 106, 4.5, 0, Math.PI * 2); ctx.stroke();
        }
      }, 0.9, 0.42);
      const { bumpMap, roughnessMap } = makeBumpRoughnessPair(
        256, 256,
        (ctx, w, h) => {
          ctx.fillStyle = '#d8d8d8';
          ctx.fillRect(0, 0, w, h);
          ctx.strokeStyle = '#303030';
          ctx.lineWidth = 4;
          for (let g = 0; g <= w; g += 64) {
            ctx.beginPath(); ctx.moveTo(g, 0); ctx.lineTo(g, h); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(0, g); ctx.lineTo(w, g); ctx.stroke();
          }
        },
        (ctx, w, h) => {
          ctx.fillStyle = '#484848'; // glossy glazed ceramic tile
          ctx.fillRect(0, 0, w, h);
          ctx.strokeStyle = '#dcdcdc'; // matte grout lines
          ctx.lineWidth = 4;
          for (let g = 0; g <= w; g += 64) {
            ctx.beginPath(); ctx.moveTo(g, 0); ctx.lineTo(g, h); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(0, g); ctx.lineTo(w, g); ctx.stroke();
          }
        },
        0.9, 0.42
      );
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        bumpMap,
        bumpScale: 0.018,
        roughnessMap,
        roughness: 1.0,
        metalness: 0.05,
        envMapIntensity: 1.1
      });
      break;
    }

    case 'large_warm_grey_concrete_tile': {
      const rand = seededRand(5159);
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#a9a7a1';
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 240; i++) {
          ctx.fillStyle = i % 2 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.05)';
          ctx.fillRect(rand() * w, rand() * h, 26, 26);
        }
        ctx.strokeStyle = '#807e79';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(1, 1, w - 2, h - 2);
        ctx.beginPath(); ctx.moveTo(w / 2, 0); ctx.lineTo(w / 2, h); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke();
      }, 0.85, 0.85);
      const { bumpMap, roughnessMap } = makeBumpRoughnessPair(
        256, 256,
        (ctx, w, h) => {
          ctx.fillStyle = '#b8b8b8';
          ctx.fillRect(0, 0, w, h);
          for (let i = 0; i < 220; i++) {
            const v = 165 + Math.floor(rand() * 35);
            ctx.fillStyle = `rgb(${v},${v},${v})`;
            ctx.fillRect(rand() * w, rand() * h, 14, 14);
          }
          ctx.strokeStyle = '#282828';
          ctx.lineWidth = 4;
          ctx.strokeRect(1, 1, w - 2, h - 2);
          ctx.beginPath(); ctx.moveTo(w / 2, 0); ctx.lineTo(w / 2, h); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke();
        },
        (ctx, w, h) => {
          ctx.fillStyle = '#8e8e8e';
          ctx.fillRect(0, 0, w, h);
          ctx.strokeStyle = '#e6e6e6';
          ctx.lineWidth = 4;
          ctx.strokeRect(1, 1, w - 2, h - 2);
          ctx.beginPath(); ctx.moveTo(w / 2, 0); ctx.lineTo(w / 2, h); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke();
        },
        0.85, 0.85
      );
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        bumpMap,
        bumpScale: 0.02,
        roughnessMap,
        roughness: 1.0,
        metalness: 0.04,
        envMapIntensity: 0.85
      });
      break;
    }

    case 'white_kitchen_tile': {
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#f8f9fa';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#cfd6dc';
        ctx.lineWidth = 2.5;
        for (let g = 0; g <= w; g += 32) {
          ctx.beginPath(); ctx.moveTo(g, 0); ctx.lineTo(g, h); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(0, g); ctx.lineTo(w, g); ctx.stroke();
        }
      }, 0.85, 0.85);
      const { bumpMap, roughnessMap } = makeBumpRoughnessPair(
        256, 256,
        (ctx, w, h) => {
          ctx.fillStyle = '#dcdcdc';
          ctx.fillRect(0, 0, w, h);
          ctx.strokeStyle = '#303030';
          ctx.lineWidth = 3;
          for (let g = 0; g <= w; g += 32) {
            ctx.beginPath(); ctx.moveTo(g, 0); ctx.lineTo(g, h); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(0, g); ctx.lineTo(w, g); ctx.stroke();
          }
        },
        (ctx, w, h) => {
          ctx.fillStyle = '#363636';
          ctx.fillRect(0, 0, w, h);
          ctx.strokeStyle = '#dcdcdc';
          ctx.lineWidth = 3;
          for (let g = 0; g <= w; g += 32) {
            ctx.beginPath(); ctx.moveTo(g, 0); ctx.lineTo(g, h); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(0, g); ctx.lineTo(w, g); ctx.stroke();
          }
        },
        0.85, 0.85
      );
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        bumpMap,
        bumpScale: 0.016,
        roughnessMap,
        roughness: 1.0,
        metalness: 0.05,
        envMapIntensity: 1.2
      });
      break;
    }

    case 'dutch_red_brick': {
      const rand = seededRand(2026);
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#bfb4a7';
        ctx.fillRect(0, 0, w, h);
        const bh = 22;
        const bw = 58;
        for (let row = 0; row < 12; row++) {
          const off = (row % 2) * (bw / 2);
          for (let col = -1; col < 6; col++) {
            const shade = 122 + Math.floor(rand() * 44);
            const r = shade;
            const g = Math.floor(shade * (0.41 + rand() * 0.08));
            const b = Math.floor(shade * (0.31 + rand() * 0.06));
            ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
            ctx.fillRect(col * bw + off + 2, row * bh + 2, bw - 4, bh - 4);
            ctx.fillStyle = 'rgba(0,0,0,0.08)';
            ctx.fillRect(col * bw + off + 2, row * bh + 2 + bh - 8, bw - 4, 4);
          }
        }
      }, 1.0, 1.0);
      const { bumpMap, roughnessMap } = makeBumpRoughnessPair(
        256, 256,
        (ctx, w, h) => {
          ctx.fillStyle = '#242424'; // recessed mortar
          ctx.fillRect(0, 0, w, h);
          const bh = 22;
          const bw = 58;
          for (let row = 0; row < 12; row++) {
            const off = (row % 2) * (bw / 2);
            for (let col = -1; col < 6; col++) {
              const v = 185 + Math.floor(rand() * 55);
              ctx.fillStyle = `rgb(${v},${v},${v})`;
              ctx.fillRect(col * bw + off + 2, row * bh + 2, bw - 4, bh - 4);
            }
          }
        },
        (ctx, w, h) => {
          ctx.fillStyle = '#ececec';
          ctx.fillRect(0, 0, w, h);
          const bh = 22;
          const bw = 58;
          for (let row = 0; row < 12; row++) {
            const off = (row % 2) * (bw / 2);
            for (let col = -1; col < 6; col++) {
              const v = 185 + Math.floor(rand() * 40);
              ctx.fillStyle = `rgb(${v},${v},${v})`;
              ctx.fillRect(col * bw + off + 2, row * bh + 2, bw - 4, bh - 4);
            }
          }
        },
        1.0, 1.0
      );
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        bumpMap,
        bumpScale: 0.045,
        roughnessMap,
        roughness: 1.0,
        metalness: 0.02,
        envMapIntensity: 0.7
      });
      break;
    }

    case 'dutch_brown_brick': {
      const rand = seededRand(2028);
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#9c9286';
        ctx.fillRect(0, 0, w, h);
        const bh = 22;
        const bw = 58;
        for (let row = 0; row < 12; row++) {
          const off = (row % 2) * (bw / 2);
          for (let col = -1; col < 6; col++) {
            const shade = 82 + Math.floor(rand() * 38);
            const r = Math.min(255, Math.floor(shade * 1.12));
            const g = Math.floor(shade * 0.84);
            const b = Math.floor(shade * 0.72);
            ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
            ctx.fillRect(col * bw + off + 2, row * bh + 2, bw - 4, bh - 4);
            ctx.fillStyle = 'rgba(0,0,0,0.12)';
            ctx.fillRect(col * bw + off + 2, row * bh + 2 + bh - 8, bw - 4, 4);
          }
        }
      }, 1.0, 1.0);
      const { bumpMap, roughnessMap } = makeBumpRoughnessPair(
        256, 256,
        (ctx, w, h) => {
          ctx.fillStyle = '#242424';
          ctx.fillRect(0, 0, w, h);
          const bh = 22;
          const bw = 58;
          for (let row = 0; row < 12; row++) {
            const off = (row % 2) * (bw / 2);
            for (let col = -1; col < 6; col++) {
              const v = 185 + Math.floor(rand() * 50);
              ctx.fillStyle = `rgb(${v},${v},${v})`;
              ctx.fillRect(col * bw + off + 2, row * bh + 2, bw - 4, bh - 4);
            }
          }
        },
        (ctx, w, h) => {
          ctx.fillStyle = '#ececec';
          ctx.fillRect(0, 0, w, h);
          const bh = 22;
          const bw = 58;
          for (let row = 0; row < 12; row++) {
            const off = (row % 2) * (bw / 2);
            for (let col = -1; col < 6; col++) {
              const v = 195 + Math.floor(rand() * 35);
              ctx.fillStyle = `rgb(${v},${v},${v})`;
              ctx.fillRect(col * bw + off + 2, row * bh + 2, bw - 4, bh - 4);
            }
          }
        },
        1.0, 1.0
      );
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        bumpMap,
        bumpScale: 0.045,
        roughnessMap,
        roughness: 1.0,
        metalness: 0.02,
        envMapIntensity: 0.65
      });
      break;
    }

    case 'painted_cream_brick': {
      const rand = seededRand(2029);
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#b4aea0';
        ctx.fillRect(0, 0, w, h);
        const bh = 22;
        const bw = 58;
        for (let row = 0; row < 12; row++) {
          const off = (row % 2) * (bw / 2);
          for (let col = -1; col < 6; col++) {
            const v = 205 + Math.floor(rand() * 22);
            ctx.fillStyle = `rgb(${v}, ${v - 5}, ${v - 18})`;
            ctx.fillRect(col * bw + off + 2, row * bh + 2, bw - 4, bh - 4);
            ctx.fillStyle = 'rgba(70,62,48,0.06)';
            ctx.fillRect(col * bw + off + 2, row * bh + 2 + bh - 7, bw - 4, 3);
          }
        }
        // Subtle weathered streaks near mortar
        for (let i = 0; i < 45; i++) {
          ctx.fillStyle = 'rgba(110,102,88,0.05)';
          ctx.fillRect(rand() * w, rand() * h, 10, 18);
        }
      }, 1.0, 1.0);
      const { bumpMap, roughnessMap } = makeBumpRoughnessPair(
        256, 256,
        (ctx, w, h) => {
          ctx.fillStyle = '#303030';
          ctx.fillRect(0, 0, w, h);
          const bh = 22;
          const bw = 58;
          for (let row = 0; row < 12; row++) {
            const off = (row % 2) * (bw / 2);
            for (let col = -1; col < 6; col++) {
              ctx.fillStyle = '#dcdcdc';
              ctx.fillRect(col * bw + off + 2, row * bh + 2, bw - 4, bh - 4);
            }
          }
        },
        (ctx, w, h) => {
          ctx.fillStyle = '#d4d4d4';
          ctx.fillRect(0, 0, w, h);
        },
        1.0, 1.0
      );
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        bumpMap,
        bumpScale: 0.036,
        roughnessMap,
        roughness: 1.0,
        metalness: 0.01,
        envMapIntensity: 0.72
      });
      break;
    }

    case 'cream_ashlar_stucco': {
      const rand = seededRand(2030);
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#d6cfc0';
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 300; i++) {
          const v = 204 + Math.floor(rand() * 20);
          ctx.fillStyle = `rgba(${v},${v - 5},${v - 16},0.28)`;
          ctx.fillRect(rand() * w, rand() * h, 10, 8);
        }
        ctx.strokeStyle = '#9c9586';
        ctx.lineWidth = 2;
        for (let y = 0; y <= h; y += 64) {
          ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
        }
        for (let row = 0; row < 4; row++) {
          const off = (row % 2) * 64;
          for (let x = off; x < w; x += 128) {
            ctx.beginPath(); ctx.moveTo(x, row * 64); ctx.lineTo(x, (row + 1) * 64); ctx.stroke();
          }
        }
      }, 2.0, 2.5);
      mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.86, metalness: 0.01 });
      break;
    }

    case 'weathered_vertical_slats': {
      const rand = seededRand(2031);
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#2b241e'; // narrow shadow gaps between vertical slats
        ctx.fillRect(0, 0, w, h);
        const slatW = 16;
        for (let x = 0; x < w; x += slatW) {
          const v = 98 + Math.floor(rand() * 34);
          ctx.fillStyle = `rgb(${v}, ${Math.floor(v * 0.86)}, ${Math.floor(v * 0.72)})`;
          ctx.fillRect(x + 2, 0, slatW - 4, h);
          ctx.fillStyle = 'rgba(20,16,12,0.18)';
          ctx.fillRect(x + 2 + Math.floor(rand() * 8), 0, 2, h);
        }
        // Subtle darker weathering near bottom
        const grad = ctx.createLinearGradient(0, h * 0.7, 0, h);
        grad.addColorStop(0, 'rgba(30,24,18,0)');
        grad.addColorStop(1, 'rgba(30,24,18,0.28)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, h * 0.7, w, h * 0.3);
      }, 1.0, 1.0);
      const bump = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#181818';
        ctx.fillRect(0, 0, w, h);
        for (let x = 0; x < w; x += 16) {
          ctx.fillStyle = '#d8d8d8';
          ctx.fillRect(x + 2, 0, 12, h);
        }
      }, 1.0, 1.0, false);
      mat = new THREE.MeshStandardMaterial({ map: tex, bumpMap: bump, bumpScale: 0.04, roughness: 0.9, metalness: 0.02 });
      break;
    }

    case 'dutch_klinker_paving': {
      const rand = seededRand(2032);
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#524942';
        ctx.fillRect(0, 0, w, h);
        const bh = 24;
        const bw = 32;
        for (let row = 0; row < 12; row++) {
          const off = (row % 2) * (bw / 2);
          for (let col = -1; col < 10; col++) {
            const shade = 104 + Math.floor(rand() * 34);
            ctx.fillStyle = `rgb(${shade}, ${Math.floor(shade * 0.74)}, ${Math.floor(shade * 0.63)})`;
            ctx.fillRect(col * bw + off + 1.5, row * bh + 1.5, bw - 3, bh - 3);
          }
        }
      }, 2.0, 14.0);
      mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92, metalness: 0.02 });
      break;
    }

    case 'dark_stone_sill':
      mat = new THREE.MeshStandardMaterial({ color: 0x5d6166, roughness: 0.84, metalness: 0.04 });
      break;

    case 'exterior_window_dark':
      mat = new THREE.MeshStandardMaterial({
        color: 0x263340,
        roughness: 0.28,
        metalness: 0.18,
        envMapIntensity: 1.35
      });
      break;

    case 'front_door_green':
      mat = new THREE.MeshStandardMaterial({ color: 0x16221c, roughness: 0.34, metalness: 0.08, envMapIntensity: 1.0 });
      break;

    case 'plinth_black':
      mat = new THREE.MeshStandardMaterial({ color: 0x1c1f22, roughness: 0.82, metalness: 0.03 });
      break;

    case 'painted_grey_brick': {
      const rand = seededRand(2027);
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#6f7471';
        ctx.fillRect(0, 0, w, h);
        const bh = 22;
        const bw = 58;
        for (let row = 0; row < 12; row++) {
          const off = (row % 2) * (bw / 2);
          for (let col = -1; col < 6; col++) {
            const shade = 132 + Math.floor(rand() * 24);
            ctx.fillStyle = `rgb(${shade}, ${shade + 2}, ${shade - 1})`;
            ctx.fillRect(col * bw + off + 2, row * bh + 2, bw - 4, bh - 4);
          }
        }
      }, 1.0, 1.0);
      const bump = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#282828';
        ctx.fillRect(0, 0, w, h);
        const bh = 22;
        const bw = 58;
        for (let row = 0; row < 12; row++) {
          const off = (row % 2) * (bw / 2);
          for (let col = -1; col < 6; col++) {
            ctx.fillStyle = '#dcdcdc';
            ctx.fillRect(col * bw + off + 2, row * bh + 2, bw - 4, bh - 4);
          }
        }
      }, 1.0, 1.0, false);
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        bumpMap: bump,
        bumpScale: 0.036,
        roughness: 0.78,
        metalness: 0.02
      });
      break;
    }

    case 'outdoor_grey_carpet': {
      const rand = seededRand(1081);
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#7d8082';
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 1600; i++) {
          const v = 90 + Math.floor(rand() * 85);
          ctx.fillStyle = `rgb(${v},${v + 1},${v + 2})`;
          ctx.fillRect(rand() * w, rand() * h, 3, 3);
        }
      }, 4, 4);
      mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.96, metalness: 0.0 });
      break;
    }

    case 'reed_ceiling': {
      const rand = seededRand(1082);
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#b48a56';
        ctx.fillRect(0, 0, w, h);
        for (let y = 0; y < h; y += 5) {
          const tone = 155 + Math.floor(rand() * 48);
          ctx.fillStyle = `rgb(${tone}, ${Math.floor(tone * 0.78)}, ${Math.floor(tone * 0.48)})`;
          ctx.fillRect(0, y, w, 4);
          ctx.fillStyle = 'rgba(55,35,15,0.35)';
          ctx.fillRect(0, y + 4, w, 1);
        }
      }, 2, 3);
      mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9, metalness: 0.0 });
      break;
    }

    case 'striped_valance': {
      const tex = makeCanvasTexture(128, 128, (ctx, w, h) => {
        for (let x = 0; x < w; x += 16) {
          ctx.fillStyle = (x / 16) % 2 === 0 ? '#183329' : '#ebe6dc';
          ctx.fillRect(x, 0, 16, h);
        }
      }, 4, 1);
      mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, side: THREE.DoubleSide });
      break;
    }

    case 'dark_wood_laminate': {
      const rand = seededRand(3101);
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#40342e';
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 8; i++) {
          const v = i % 2 ? 4 : -4;
          ctx.fillStyle = `rgb(${64 + v}, ${50 + v}, ${43 + v})`;
          ctx.fillRect(i * 32, 0, 31, h);
          // Subtle organic grain streaks
          for (let g = 0; g < 18; g++) {
            ctx.fillStyle = g % 2 ? 'rgba(255,235,215,0.035)' : 'rgba(15,10,8,0.12)';
            ctx.fillRect(i * 32 + Math.floor(rand() * 28), 0, 2, h);
          }
          ctx.fillStyle = 'rgba(10,7,5,0.45)';
          ctx.fillRect(i * 32, (i * 53) % h, 31, 2);
        }
      }, 4, 4);
      const { bumpMap, roughnessMap } = makeBumpRoughnessPair(
        256, 256,
        (ctx, w, h) => {
          ctx.fillStyle = '#b4b4b4';
          ctx.fillRect(0, 0, w, h);
          for (let i = 0; i < 8; i++) {
            ctx.fillStyle = '#303030';
            ctx.fillRect(i * 32, 0, 2, h);
            ctx.fillRect(i * 32, (i * 53) % h, 31, 2);
          }
        },
        (ctx, w, h) => {
          ctx.fillStyle = '#686868'; // satin sheen catches sunlight across floor!
          ctx.fillRect(0, 0, w, h);
          for (let i = 0; i < 8; i++) {
            const rv = 90 + Math.floor(rand() * 34);
            ctx.fillStyle = `rgb(${rv},${rv},${rv})`;
            ctx.fillRect(i * 32 + 2, 0, 29, h);
            ctx.fillStyle = '#d4d4d4';
            ctx.fillRect(i * 32, 0, 2, h);
          }
        },
        4, 4
      );
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        bumpMap,
        bumpScale: 0.014,
        roughnessMap,
        roughness: 1.0,
        metalness: 0.05,
        envMapIntensity: 1.15
      });
      break;
    }

    case 'warm_oak_laminate': {
      const rand = seededRand(3102);
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#b88858';
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 8; i++) {
          ctx.fillStyle = i % 2 ? '#c29261' : '#ae7e4e';
          ctx.fillRect(i * 32, 0, 31, h);
          for (let g = 0; g < 14; g++) {
            ctx.fillStyle = 'rgba(70,40,15,0.08)';
            ctx.fillRect(i * 32 + Math.floor(rand() * 28), 0, 2, h);
          }
          ctx.fillStyle = 'rgba(70,40,15,0.28)';
          ctx.fillRect(i * 32, (i * 67) % h, 31, 2);
        }
      }, 4, 4);
      const { bumpMap, roughnessMap } = makeBumpRoughnessPair(
        256, 256,
        (ctx, w, h) => {
          ctx.fillStyle = '#b8b8b8';
          ctx.fillRect(0, 0, w, h);
          for (let i = 0; i < 8; i++) {
            ctx.fillStyle = '#383838';
            ctx.fillRect(i * 32, 0, 2, h);
            ctx.fillRect(i * 32, (i * 67) % h, 31, 2);
          }
        },
        (ctx, w, h) => {
          ctx.fillStyle = '#747474';
          ctx.fillRect(0, 0, w, h);
          for (let i = 0; i < 8; i++) {
            const rv = 102 + Math.floor(rand() * 32);
            ctx.fillStyle = `rgb(${rv},${rv},${rv})`;
            ctx.fillRect(i * 32 + 2, 0, 29, h);
          }
        },
        4, 4
      );
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        bumpMap,
        bumpScale: 0.012,
        roughnessMap,
        roughness: 1.0,
        metalness: 0.03,
        envMapIntensity: 0.95
      });
      break;
    }

    case 'terracotta_tile': {
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#b66948';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#8b4e34';
        ctx.lineWidth = 3;
        for (let g = 0; g <= w; g += 64) {
          ctx.beginPath(); ctx.moveTo(g, 0); ctx.lineTo(g, h); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(0, g); ctx.lineTo(w, g); ctx.stroke();
        }
      }, 3, 3);
      const { bumpMap, roughnessMap } = makeBumpRoughnessPair(
        256, 256,
        (ctx, w, h) => {
          ctx.fillStyle = '#d0d0d0';
          ctx.fillRect(0, 0, w, h);
          ctx.strokeStyle = '#2c2c2c';
          ctx.lineWidth = 4;
          for (let g = 0; g <= w; g += 64) {
            ctx.beginPath(); ctx.moveTo(g, 0); ctx.lineTo(g, h); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(0, g); ctx.lineTo(w, g); ctx.stroke();
          }
        },
        (ctx, w, h) => {
          ctx.fillStyle = '#7e7e7e';
          ctx.fillRect(0, 0, w, h);
          ctx.strokeStyle = '#e0e0e0';
          ctx.lineWidth = 4;
          for (let g = 0; g <= w; g += 64) {
            ctx.beginPath(); ctx.moveTo(g, 0); ctx.lineTo(g, h); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(0, g); ctx.lineTo(w, g); ctx.stroke();
          }
        },
        3, 3
      );
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        bumpMap,
        bumpScale: 0.02,
        roughnessMap,
        roughness: 1.0,
        metalness: 0.02,
        envMapIntensity: 0.85
      });
      break;
    }

    case 'dark_charcoal_tile': {
      const rand = seededRand(3103);
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#504e4b';
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 160; i++) {
          ctx.fillStyle = i % 2 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.05)';
          ctx.fillRect(rand() * w, rand() * h, 24, 24);
        }
        ctx.strokeStyle = '#6a6864';
        ctx.lineWidth = 2;
        for (let g = 0; g <= w; g += 128) {
          ctx.beginPath(); ctx.moveTo(g, 0); ctx.lineTo(g, h); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(0, g); ctx.lineTo(w, g); ctx.stroke();
        }
      }, 3, 3);
      const { bumpMap, roughnessMap } = makeBumpRoughnessPair(
        256, 256,
        (ctx, w, h) => {
          ctx.fillStyle = '#c8c8c8';
          ctx.fillRect(0, 0, w, h);
          ctx.strokeStyle = '#2a2a2a';
          ctx.lineWidth = 4;
          for (let g = 0; g <= w; g += 128) {
            ctx.beginPath(); ctx.moveTo(g, 0); ctx.lineTo(g, h); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(0, g); ctx.lineTo(w, g); ctx.stroke();
          }
        },
        (ctx, w, h) => {
          ctx.fillStyle = '#787878';
          ctx.fillRect(0, 0, w, h);
          ctx.strokeStyle = '#e0e0e0';
          ctx.lineWidth = 4;
          for (let g = 0; g <= w; g += 128) {
            ctx.beginPath(); ctx.moveTo(g, 0); ctx.lineTo(g, h); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(0, g); ctx.lineTo(w, g); ctx.stroke();
          }
        },
        3, 3
      );
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        bumpMap,
        bumpScale: 0.018,
        roughnessMap,
        roughness: 1.0,
        metalness: 0.05,
        envMapIntensity: 0.9
      });
      break;
    }

    case 'ribbed_beige_carpet': {
      const tex = makeCanvasTexture(128, 128, (ctx, w, h) => {
        ctx.fillStyle = '#9c8668';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = 'rgba(65,50,35,0.28)';
        ctx.lineWidth = 2;
        for (let y = 0; y < h; y += 6) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(w, y);
          ctx.stroke();
        }
      }, 5, 5);
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.96,
        metalness: 0.0
      });
      break;
    }

    case 'hallway_vinyl_beige':
      mat = new THREE.MeshStandardMaterial({ color: 0xa98d6e, roughness: 0.72, metalness: 0.02 });
      break;

    case 'entry_mat_tile':
      mat = new THREE.MeshStandardMaterial({ color: 0x3b3835, roughness: 0.92 });
      break;

    case 'dark_kitchen_tile': {
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#3c4047';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#292c31';
        ctx.lineWidth = 2.5;
        for (let g = 0; g <= w; g += 64) {
          ctx.beginPath(); ctx.moveTo(g, 0); ctx.lineTo(g, h); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(0, g); ctx.lineTo(w, g); ctx.stroke();
        }
      }, 3, 3);
      const { bumpMap, roughnessMap } = makeBumpRoughnessPair(
        256, 256,
        (ctx, w, h) => {
          ctx.fillStyle = '#c8c8c8';
          ctx.fillRect(0, 0, w, h);
          ctx.strokeStyle = '#2a2a2a';
          ctx.lineWidth = 3;
          for (let g = 0; g <= w; g += 64) {
            ctx.beginPath(); ctx.moveTo(g, 0); ctx.lineTo(g, h); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(0, g); ctx.lineTo(w, g); ctx.stroke();
          }
        },
        (ctx, w, h) => {
          ctx.fillStyle = '#686868';
          ctx.fillRect(0, 0, w, h);
          ctx.strokeStyle = '#e0e0e0';
          ctx.lineWidth = 3;
          for (let g = 0; g <= w; g += 64) {
            ctx.beginPath(); ctx.moveTo(g, 0); ctx.lineTo(g, h); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(0, g); ctx.lineTo(w, g); ctx.stroke();
          }
        },
        3, 3
      );
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        bumpMap,
        bumpScale: 0.016,
        roughnessMap,
        roughness: 1.0,
        metalness: 0.06,
        envMapIntensity: 1.05
      });
      break;
    }

    case 'terrace_deck': {
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#6e655c';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#474039';
        ctx.lineWidth = 3;
        for (let y = 0; y < h; y += 32) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(w, y);
          ctx.stroke();
        }
      }, 3, 3);
      mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 });
      break;
    }

    case 'selected_cyan':
      mat = new THREE.MeshStandardMaterial({
        color: 0x06b6d4,
        emissive: 0x0891b2,
        emissiveIntensity: 0.35,
        roughness: 0.4
      });
      break;

    case 'removed_ghost':
      mat = new THREE.MeshStandardMaterial({
        color: 0xef4444,
        transparent: true,
        opacity: 0.16,
        depthWrite: false
      });
      break;

    case 'glass':
      mat = new THREE.MeshPhysicalMaterial({
        color: 0xd4eaf7,
        transparent: true,
        opacity: 0.28,
        roughness: 0.06,
        metalness: 0.08,
        reflectivity: 0.9,
        envMapIntensity: 1.6
      });
      break;

    case 'smoked_glass':
      mat = new THREE.MeshPhysicalMaterial({
        color: 0x16181d,
        roughness: 0.08,
        metalness: 0.35,
        reflectivity: 0.95
      });
      break;

    case 'frosted_glass':
      mat = new THREE.MeshPhysicalMaterial({
        color: 0xe6eff4,
        transparent: true,
        opacity: 0.72,
        roughness: 0.58,
        envMapIntensity: 0.9
      });
      break;

    case 'chrome':
      mat = new THREE.MeshStandardMaterial({
        color: 0xdce2e8,
        roughness: 0.14,
        metalness: 0.92,
        envMapIntensity: 1.5
      });
      break;

    case 'oak_wood':
      mat = new THREE.MeshStandardMaterial({ color: 0xb98a56, roughness: 0.55 });
      break;

    case 'beech_wood':
      mat = new THREE.MeshStandardMaterial({ color: 0xd4a977, roughness: 0.48 });
      break;

    case 'dark_metal':
      mat = new THREE.MeshStandardMaterial({ color: 0x1e242b, roughness: 0.42, metalness: 0.6 });
      break;

    case 'ceramic_white':
      mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.16, metalness: 0.04 });
      break;

    case 'wicker':
      mat = new THREE.MeshStandardMaterial({ color: 0x9c7246, roughness: 0.9 });
      break;

    case 'gold_frame':
      mat = new THREE.MeshStandardMaterial({ color: 0xb68d40, roughness: 0.35, metalness: 0.65 });
      break;

    case 'sofa_charcoal':
      mat = new THREE.MeshStandardMaterial({ color: 0x373c44, roughness: 0.85 });
      break;

    case 'curtain_fabric':
      mat = new THREE.MeshStandardMaterial({ color: 0xd1d5db, roughness: 0.9 });
      break;

    case 'black_string':
      mat = new THREE.MeshStandardMaterial({ color: 0x111216, roughness: 0.9 });
      break;

    case 'black_blind':
      mat = new THREE.MeshStandardMaterial({ color: 0x181a1e, roughness: 0.45 });
      break;

    case 'led_warm':
      mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(1.75, 1.56, 1.24),
        toneMapped: false
      });
      break;

    case 'spa_shell':
      mat = new THREE.MeshStandardMaterial({ color: 0x265a8f, roughness: 0.48, metalness: 0.06 });
      break;

    case 'spa_cover':
      mat = new THREE.MeshStandardMaterial({ color: 0x1d4670, roughness: 0.62, metalness: 0.04 });
      break;

    case 'spa_water':
      mat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.15 });
      break;

    case 'wicker_dark':
      mat = new THREE.MeshStandardMaterial({ color: 0x4b3f35, roughness: 0.88 });
      break;

    case 'cushion_cream':
      mat = new THREE.MeshStandardMaterial({ color: 0xe6dfd1, roughness: 0.9 });
      break;

    case 'armchair_plum':
      mat = new THREE.MeshStandardMaterial({ color: 0x6c283e, roughness: 0.82 });
      break;

    case 'canopy_green':
      mat = new THREE.MeshStandardMaterial({ color: 0x1f5c3a, roughness: 0.78, side: THREE.DoubleSide });
      break;

    case 'plant_green':
      mat = new THREE.MeshStandardMaterial({ color: 0x2f6b3c, roughness: 0.85 });
      break;

    case 'sunset_art': {
      const tex = makeCanvasTexture(128, 96, (ctx, w, h) => {
        const g = ctx.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, '#4a5568');
        g.addColorStop(0.5, '#d98a5b');
        g.addColorStop(0.68, '#1f2937');
        g.addColorStop(1, '#111827');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }, 1, 1);
      mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 });
      break;
    }

    case 'rustic_wood_plank': {
      const rand = seededRand(1051);
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#6c492c';
        ctx.fillRect(0, 0, w, h);
        for (let y = 0; y < h; y += 32) {
          const v = 92 + Math.floor(rand() * 34);
          ctx.fillStyle = `rgb(${v}, ${Math.floor(v * 0.65)}, ${Math.floor(v * 0.39)})`;
          ctx.fillRect(0, y + 1, w, 30);
          ctx.fillStyle = 'rgba(30,15,5,0.45)';
          ctx.fillRect(0, y, w, 2);
        }
      }, 1.5, 1.2);
      mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.78, metalness: 0.02 });
      break;
    }

    case 'dark_timber_plank': {
      const rand = seededRand(1052);
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#3d2c20';
        ctx.fillRect(0, 0, w, h);
        for (let y = 0; y < h; y += 32) {
          const v = 54 + Math.floor(rand() * 20);
          ctx.fillStyle = `rgb(${v}, ${Math.floor(v * 0.72)}, ${Math.floor(v * 0.52)})`;
          ctx.fillRect(0, y + 1, w, 30);
          ctx.fillStyle = 'rgba(15,8,4,0.5)';
          ctx.fillRect(0, y, w, 2);
        }
      }, 1.5, 1.2);
      mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, metalness: 0.02 });
      break;
    }

    case 'bar_turf_green': {
      const rand = seededRand(1053);
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#335927';
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 1800; i++) {
          const g = 75 + Math.floor(rand() * 50);
          ctx.fillStyle = `rgb(${Math.floor(g * 0.52)}, ${g}, ${Math.floor(g * 0.36)})`;
          ctx.fillRect(rand() * w, rand() * h, 3, 3);
        }
        // Subtle white sports turf stripe like the reference bar floor
        ctx.fillStyle = 'rgba(240,242,238,0.85)';
        ctx.fillRect(w * 0.76, 0, 12, h);
      }, 1.2, 1.2);
      mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.96, metalness: 0.0 });
      break;
    }

    case 'green_door_trim':
      mat = new THREE.MeshStandardMaterial({ color: 0x0d5434, roughness: 0.46, metalness: 0.04 });
      break;

    case 'pvc_clear':
      mat = new THREE.MeshPhysicalMaterial({
        color: 0xe6eef2,
        transparent: true,
        opacity: 0.36,
        roughness: 0.16,
        metalness: 0.02,
        side: THREE.DoubleSide
      });
      break;

    case 'stool_pink':
      mat = new THREE.MeshStandardMaterial({ color: 0xdfb2b4, roughness: 0.94 });
      break;

    case 'dartboard': {
      const tex = makeCanvasTexture(128, 128, (ctx, w, h) => {
        const cx = w / 2;
        const cy = h / 2;
        ctx.fillStyle = '#15171a';
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 20; i++) {
          const a0 = (i / 20) * Math.PI * 2;
          const a1 = ((i + 1) / 20) * Math.PI * 2;
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.arc(cx, cy, 46, a0, a1);
          ctx.closePath();
          ctx.fillStyle = i % 2 === 0 ? '#18181b' : '#ebe4d2';
          ctx.fill();
        }
        // Double & treble rings
        ctx.strokeStyle = '#b91c1c';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(cx, cy, 44, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = '#15803d';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(cx, cy, 27, 0, Math.PI * 2);
        ctx.stroke();
        // Bullseye
        ctx.fillStyle = '#15803d';
        ctx.beginPath();
        ctx.arc(cx, cy, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#dc2626';
        ctx.beginPath();
        ctx.arc(cx, cy, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }, 1, 1);
      mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.78 });
      break;
    }

    case 'bed_linen':
      mat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.85 });
      break;

    case 'cat_bed':
      mat = new THREE.MeshStandardMaterial({ color: 0xb8b2a8, roughness: 0.95 });
      break;

    case 'stained_glass_transom': {
      const palette = ['#8f7e48', '#68794c', '#8a5440', '#7e8660', '#a08c55', '#5a6e4b'];
      const tex = makeCanvasTexture(128, 64, (ctx, w, h) => {
        ctx.fillStyle = '#2d3136';
        ctx.fillRect(0, 0, w, h);
        const cols = 8;
        const rows = 4;
        const cw = w / cols;
        const ch = h / rows;
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const color = palette[(r * 3 + c * 5) % palette.length];
            ctx.fillStyle = color;
            ctx.fillRect(c * cw + 1.5, r * ch + 1.5, cw - 3, ch - 3);
            ctx.fillStyle = 'rgba(255,248,220,0.16)';
            ctx.fillRect(c * cw + 2, r * ch + 2, cw - 4, 3);
          }
        }
      }, 1, 1);
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.25,
        metalness: 0.12,
        emissive: 0x3b3018,
        emissiveIntensity: 0.22
      });
      break;
    }

    case 'roof_dark':
      mat = new THREE.MeshStandardMaterial({ color: 0x383e46, roughness: 0.85 });
      break;

    case 'ground_pavement': {
      const rand = seededRand(4101);
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#c8cdd1';
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 400; i++) {
          const v = 185 + Math.floor(rand() * 35);
          ctx.fillStyle = `rgba(${v},${v},${v},0.35)`;
          ctx.fillRect(rand() * w, rand() * h, 6, 6);
        }
        ctx.strokeStyle = '#9aa1a8';
        ctx.lineWidth = 2;
        for (let g = 0; g <= w; g += 64) {
          ctx.beginPath(); ctx.moveTo(g, 0); ctx.lineTo(g, h); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(0, g); ctx.lineTo(w, g); ctx.stroke();
        }
      }, 28, 28);
      mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92, metalness: 0.02 });
      break;
    }

    case 'asphalt': {
      const rand = seededRand(4102);
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#474f59';
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 1200; i++) {
          const v = 55 + Math.floor(rand() * 45);
          ctx.fillStyle = `rgb(${v},${v + 2},${v + 4})`;
          ctx.fillRect(rand() * w, rand() * h, 3, 3);
        }
      }, 4, 18);
      mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.94, metalness: 0.02 });
      break;
    }

    case 'neighbor_ghost':
      mat = new THREE.MeshStandardMaterial({ color: 0xcbd2d9, roughness: 0.92 });
      break;

    case 'stainless_steel':
      mat = new THREE.MeshStandardMaterial({
        color: 0xc4ccd4,
        roughness: 0.28,
        metalness: 0.86,
        envMapIntensity: 1.35
      });
      break;

    case 'leather_olive':
      mat = new THREE.MeshStandardMaterial({
        color: 0x3b362b,
        roughness: 0.46,
        metalness: 0.06,
        envMapIntensity: 0.85
      });
      break;

    case 'drawer_espresso':
      mat = new THREE.MeshStandardMaterial({
        color: 0x261d17,
        roughness: 0.56,
        metalness: 0.04
      });
      break;

    case 'kitchen_dark_counter': {
      const rand = seededRand(5101);
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#2d2f33';
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 650; i++) {
          const v = 32 + Math.floor(rand() * 38);
          ctx.fillStyle = `rgb(${v},${v + 1},${v + 2})`;
          ctx.fillRect(rand() * w, rand() * h, 3, 3);
        }
      }, 2, 2);
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.34,
        metalness: 0.14,
        envMapIntensity: 1.1
      });
      break;
    }

    case 'kitchen_dark_backsplash':
      mat = new THREE.MeshStandardMaterial({
        color: 0x3a3d42,
        roughness: 0.44,
        metalness: 0.08
      });
      break;

    case 'grey_fabric':
      mat = new THREE.MeshStandardMaterial({
        color: 0x7c766d,
        roughness: 0.9,
        metalness: 0.0
      });
      break;

    case 'sofa_black':
      mat = new THREE.MeshStandardMaterial({
        color: 0x1b1c20,
        roughness: 0.88,
        metalness: 0.02
      });
      break;

    case 'lamp_shade_taupe':
      mat = new THREE.MeshStandardMaterial({
        color: 0x5c5244,
        emissive: 0x7a5024,
        emissiveIntensity: 0.35,
        roughness: 0.84,
        side: THREE.DoubleSide
      });
      break;

    case 'tv_screen_dark':
      mat = new THREE.MeshStandardMaterial({
        color: 0x18212b,
        emissive: 0x20354d,
        emissiveIntensity: 0.38,
        roughness: 0.12,
        metalness: 0.25,
        envMapIntensity: 1.3
      });
      break;

    case 'art_tunnel_bw': {
      const tex = makeCanvasTexture(256, 170, (ctx, w, h) => {
        const bg = ctx.createLinearGradient(0, 0, 0, h);
        bg.addColorStop(0, '#c8ccd0');
        bg.addColorStop(0.58, '#4e5258');
        bg.addColorStop(0.62, '#1f2226');
        bg.addColorStop(1, '#70757c');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, w, h);
        // Repeating brick canal arches receding into tunnel
        for (let i = 0; i < 6; i++) {
          const s = 1 - i * 0.135;
          const aw = w * 0.72 * s;
          const ah = h * 0.52 * s;
          const cx = w * 0.5;
          const base = h * 0.62;
          ctx.strokeStyle = `rgb(${55 + i * 24},${57 + i * 24},${60 + i * 24})`;
          ctx.lineWidth = Math.max(2, 10 * s);
          ctx.beginPath();
          ctx.ellipse(cx, base, aw / 2, ah, 0, Math.PI, 0, false);
          ctx.stroke();
          // Water reflection arch
          ctx.strokeStyle = `rgba(${180 - i * 16},${182 - i * 16},${185 - i * 16},0.45)`;
          ctx.lineWidth = Math.max(1.5, 6 * s);
          ctx.beginPath();
          ctx.ellipse(cx, base, aw / 2, ah * 0.62, 0, 0, Math.PI, false);
          ctx.stroke();
        }
        // Bright center tunnel exit
        ctx.fillStyle = '#e5e7eb';
        ctx.beginPath();
        ctx.ellipse(w * 0.5, h * 0.61, 12, 14, 0, Math.PI, 0, false);
        ctx.fill();
      }, 1, 1);
      mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45 });
      break;
    }

    case 'art_photo_collage': {
      const rand = seededRand(8801);
      const colors = ['#3b82f6', '#d97706', '#10b981', '#e11d48', '#64748b', '#a855f7', '#0284c7', '#ca8a04', '#d6c5b3', '#334155'];
      const tex = makeCanvasTexture(256, 128, (ctx, w, h) => {
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(0, 0, w, h);
        const cols = 10;
        const rows = 5;
        const cw = w / cols;
        const ch = h / rows;
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            ctx.fillStyle = colors[Math.floor(rand() * colors.length)];
            ctx.fillRect(c * cw + 1.5, r * ch + 1.5, cw - 3, ch - 3);
            ctx.fillStyle = 'rgba(255,255,255,0.28)';
            ctx.fillRect(c * cw + 3, r * ch + 3, cw - 6, ch * 0.35);
          }
        }
      }, 1, 1);
      mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.35 });
      break;
    }

    case 'art_vintage_map': {
      const rand = seededRand(8802);
      const tex = makeCanvasTexture(192, 240, (ctx, w, h) => {
        ctx.fillStyle = '#dfd5be';
        ctx.fillRect(0, 0, w, h);
        // Subtle blue canal river
        ctx.strokeStyle = '#7da2b8';
        ctx.lineWidth = 10;
        ctx.beginPath();
        ctx.moveTo(w * 0.65, 0);
        ctx.bezierCurveTo(w * 0.45, h * 0.35, w * 0.6, h * 0.65, w * 0.35, h);
        ctx.stroke();
        // Grid street blocks
        ctx.strokeStyle = '#9c8f73';
        ctx.lineWidth = 1.4;
        for (let i = 0; i < 40; i++) {
          ctx.beginPath();
          const x = rand() * w;
          const y = rand() * h;
          ctx.moveTo(x, y);
          ctx.lineTo(x + (rand() - 0.5) * 60, y + (rand() - 0.5) * 60);
          ctx.stroke();
        }
        // Sepia border
        ctx.strokeStyle = '#6f624c';
        ctx.lineWidth = 5;
        ctx.strokeRect(4, 4, w - 8, h - 8);
      }, 1, 1);
      mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.65 });
      break;
    }

    case 'art_cathedral_sunset': {
      const tex = makeCanvasTexture(192, 128, (ctx, w, h) => {
        const g = ctx.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, '#c89e98');
        g.addColorStop(0.55, '#8c695a');
        g.addColorStop(1, '#261e1c');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
        // Gothic cathedral silhouette spires
        ctx.fillStyle = '#1e1918';
        ctx.fillRect(w * 0.14, h * 0.54, w * 0.72, h * 0.46);
        const spires = [0.24, 0.36, 0.5, 0.66, 0.78];
        spires.forEach((sx, idx) => {
          const sh = idx === 2 ? h * 0.12 : h * 0.28 + (idx % 2) * 14;
          ctx.beginPath();
          ctx.moveTo(w * (sx - 0.045), h * 0.58);
          ctx.lineTo(w * sx, sh);
          ctx.lineTo(w * (sx + 0.045), h * 0.58);
          ctx.closePath();
          ctx.fill();
        });
      }, 1, 1);
      mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55 });
      break;
    }

    case 'art_panorama_city_bw': {
      const tex = makeCanvasTexture(256, 72, (ctx, w, h) => {
        ctx.fillStyle = '#d4d8dc';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#474c54';
        ctx.fillRect(0, h * 0.72, w, h * 0.28);
        // Dutch canal houses skyline
        ctx.fillStyle = '#1f242b';
        for (let x = 10; x < w - 10; x += 14) {
          const bh = 12 + ((x * 17) % 24);
          ctx.fillRect(x, h * 0.72 - bh, 12, bh);
        }
        // Subtle steeple
        ctx.beginPath();
        ctx.moveTo(w * 0.42, h * 0.55);
        ctx.lineTo(w * 0.44, h * 0.14);
        ctx.lineTo(w * 0.46, h * 0.55);
        ctx.fill();
      }, 1, 1);
      mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.48 });
      break;
    }

    case 'wall_clock_face': {
      const tex = makeCanvasTexture(128, 128, (ctx, w, h) => {
        const cx = w / 2;
        const cy = h / 2;
        ctx.fillStyle = '#f8f7f2';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(cx, cy, 56, 0, Math.PI * 2);
        ctx.stroke();
        // Hour ticks
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2;
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(a) * 44, cy + Math.sin(a) * 44);
          ctx.lineTo(cx + Math.cos(a) * 52, cy + Math.sin(a) * 52);
          ctx.lineWidth = i % 3 === 0 ? 3.5 : 1.8;
          ctx.stroke();
        }
        // Hands (approx 10:15)
        ctx.strokeStyle = '#111827';
        ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx - 22, cy - 16); ctx.stroke();
        ctx.lineWidth = 2.6;
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + 34, cy + 4); ctx.stroke();
        ctx.fillStyle = '#111827';
        ctx.beginPath(); ctx.arc(cx, cy, 3.5, 0, Math.PI * 2); ctx.fill();
      }, 1, 1);
      mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.35 });
      break;
    }

    case 'stained_glass_bright': {
      const palette = ['#b89b5e', '#7e9a5e', '#b56c54', '#8ba870', '#c8b06b', '#6d8a62', '#a85f52'];
      const tex = makeCanvasTexture(256, 96, (ctx, w, h) => {
        ctx.fillStyle = '#3c4044';
        ctx.fillRect(0, 0, w, h);
        const cols = 12;
        const rows = 4;
        const cw = w / cols;
        const ch = h / rows;
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const color = palette[(r * 5 + c * 3) % palette.length];
            ctx.fillStyle = color;
            ctx.fillRect(c * cw + 2, r * ch + 2, cw - 4, ch - 4);
            ctx.fillStyle = 'rgba(255,250,235,0.34)';
            ctx.fillRect(c * cw + 3, r * ch + 3, cw - 6, ch * 0.36);
          }
        }
      }, 1, 1);
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        emissiveMap: tex,
        emissive: 0xffeccf,
        emissiveIntensity: 0.55,
        roughness: 0.22,
        transparent: true,
        opacity: 0.88
      });
      break;
    }

    case 'white_horizontal_shiplap': {
      const rand = seededRand(2021);
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#ecebe6';
        ctx.fillRect(0, 0, w, h);
        const planks = 6;
        const ph = h / planks;
        for (let i = 0; i < planks; i++) {
          const y = i * ph;
          const shade = 232 + Math.floor(rand() * 10);
          ctx.fillStyle = `rgb(${shade},${shade - 1},${shade - 4})`;
          ctx.fillRect(0, y + 1, w, ph - 2);
          // Subtle wood-grain horizontal streaks
          for (let s = 0; s < 5; s++) {
            ctx.fillStyle = 'rgba(180,175,165,0.08)';
            ctx.fillRect(0, y + 4 + rand() * (ph - 8), w, 1.5);
          }
          // Crisp tongue-and-groove shadow line
          ctx.fillStyle = '#bab7ae';
          ctx.fillRect(0, y, w, 2.2);
          ctx.fillStyle = '#fbfaf7';
          ctx.fillRect(0, y + 2.2, w, 1.2);
        }
      }, 1.0, 1.0);
      const { bumpMap, roughnessMap } = makeBumpRoughnessPair(
        256, 256,
        (ctx, w, h) => {
          ctx.fillStyle = '#c8c8c8';
          ctx.fillRect(0, 0, w, h);
          const ph = h / 6;
          for (let i = 0; i < 6; i++) {
            ctx.fillStyle = '#242424';
            ctx.fillRect(0, i * ph, w, 3);
          }
        },
        (ctx, w, h) => {
          ctx.fillStyle = '#888888';
          ctx.fillRect(0, 0, w, h);
          const ph = h / 6;
          for (let i = 0; i < 6; i++) {
            ctx.fillStyle = '#cfcfcf';
            ctx.fillRect(0, i * ph, w, 3);
          }
        },
        1.0, 1.0
      );
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        bumpMap,
        bumpScale: 0.018,
        roughnessMap,
        roughness: 1.0,
        metalness: 0.02,
        envMapIntensity: 0.65
      });
      break;
    }

    case 'honey_wood_plank_ceiling': {
      const rand = seededRand(2022);
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#8b5c34';
        ctx.fillRect(0, 0, w, h);
        const planks = 8;
        const ph = h / planks;
        for (let i = 0; i < planks; i++) {
          const y = i * ph;
          const r = 132 + Math.floor(rand() * 28);
          const g = 86 + Math.floor(rand() * 20);
          const b = 46 + Math.floor(rand() * 14);
          ctx.fillStyle = `rgb(${r},${g},${b})`;
          ctx.fillRect(0, y + 1, w, ph - 2);
          for (let s = 0; s < 10; s++) {
            ctx.fillStyle = s % 2 ? 'rgba(60,34,14,0.14)' : 'rgba(220,175,115,0.09)';
            ctx.fillRect(0, y + rand() * ph, w, 1.6);
          }
          ctx.fillStyle = '#472a13';
          ctx.fillRect(0, y, w, 2.5);
        }
      }, 1.0, 1.0);
      const bump = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#c0c0c0';
        ctx.fillRect(0, 0, w, h);
        const ph = h / 8;
        for (let i = 0; i < 8; i++) {
          ctx.fillStyle = '#202020';
          ctx.fillRect(0, i * ph, w, 3);
        }
      }, 1.0, 1.0, false);
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        bumpMap: bump,
        bumpScale: 0.016,
        roughness: 0.56,
        metalness: 0.04,
        envMapIntensity: 0.72
      });
      break;
    }

    case 'charcoal_ribbed_carpet': {
      const rand = seededRand(2023);
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#242528';
        ctx.fillRect(0, 0, w, h);
        for (let y = 0; y < h; y += 6) {
          ctx.fillStyle = y % 12 === 0 ? '#1c1d20' : '#2d2f33';
          ctx.fillRect(0, y, w, 3);
        }
        for (let i = 0; i < 1600; i++) {
          const v = 26 + Math.floor(rand() * 34);
          ctx.fillStyle = `rgb(${v},${v},${v + 2})`;
          ctx.fillRect(rand() * w, rand() * h, 2, 2);
        }
      }, 2.0, 2.0);
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.94,
        metalness: 0.01,
        envMapIntensity: 0.35
      });
      break;
    }

    case 'dark_espresso_wood': {
      const rand = seededRand(2024);
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#3b281c';
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 42; i++) {
          ctx.fillStyle = i % 2 ? 'rgba(20,12,7,0.22)' : 'rgba(98,68,46,0.16)';
          ctx.fillRect(0, rand() * h, w, 2 + rand() * 4);
        }
      }, 1.0, 1.0);
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.44,
        metalness: 0.05,
        envMapIntensity: 0.85
      });
      break;
    }

    case 'cream_square_tile': {
      const rand = seededRand(2031);
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#ece5d6';
        ctx.fillRect(0, 0, w, h);
        const step = 64;
        for (let r = 0; r < 4; r++) {
          for (let c = 0; c < 4; c++) {
            const d = Math.floor(rand() * 8) - 4;
            ctx.fillStyle = `rgb(${236 + d},${229 + d},${213 + d})`;
            ctx.fillRect(c * step + 2, r * step + 2, step - 4, step - 4);
          }
        }
        ctx.strokeStyle = '#c2b7a3';
        ctx.lineWidth = 2.5;
        for (let g = 0; g <= w; g += step) {
          ctx.beginPath(); ctx.moveTo(g, 0); ctx.lineTo(g, h); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(0, g); ctx.lineTo(w, g); ctx.stroke();
        }
      }, 1.0, 1.0);
      const { bumpMap, roughnessMap } = makeBumpRoughnessPair(
        256, 256,
        (ctx, w, h) => {
          ctx.fillStyle = '#d4d4d4';
          ctx.fillRect(0, 0, w, h);
          ctx.strokeStyle = '#303030';
          ctx.lineWidth = 4;
          for (let g = 0; g <= w; g += 64) {
            ctx.beginPath(); ctx.moveTo(g, 0); ctx.lineTo(g, h); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(0, g); ctx.lineTo(w, g); ctx.stroke();
          }
        },
        (ctx, w, h) => {
          ctx.fillStyle = '#505050';
          ctx.fillRect(0, 0, w, h);
          ctx.strokeStyle = '#d6d6d6';
          ctx.lineWidth = 4;
          for (let g = 0; g <= w; g += 64) {
            ctx.beginPath(); ctx.moveTo(g, 0); ctx.lineTo(g, h); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(0, g); ctx.lineTo(w, g); ctx.stroke();
          }
        },
        1.0, 1.0
      );
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        bumpMap,
        bumpScale: 0.015,
        roughnessMap,
        roughness: 1.0,
        metalness: 0.04,
        envMapIntensity: 0.9
      });
      break;
    }

    case 'cream_door_leaf':
      mat = new THREE.MeshStandardMaterial({
        color: 0xe7e2d5,
        roughness: 0.42,
        metalness: 0.03,
        envMapIntensity: 0.78
      });
      break;

    case 'arched_grey_door':
      mat = new THREE.MeshStandardMaterial({
        color: 0xb2b6ba,
        roughness: 0.44,
        metalness: 0.03,
        envMapIntensity: 0.72
      });
      break;

    case 'arched_grey_door_recess':
      mat = new THREE.MeshStandardMaterial({
        color: 0xa2a7ac,
        roughness: 0.5,
        metalness: 0.03,
        envMapIntensity: 0.62
      });
      break;

    case 'white_vertical_beadboard': {
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#f2f0ea';
        ctx.fillRect(0, 0, w, h);
        const plankW = 32;
        for (let x = 0; x < w; x += plankW) {
          ctx.fillStyle = 'rgba(255,255,255,0.22)';
          ctx.fillRect(x + 2, 0, plankW - 4, h);
          ctx.fillStyle = 'rgba(130,126,118,0.42)';
          ctx.fillRect(x, 0, 2.2, h);
          ctx.fillStyle = 'rgba(255,255,255,0.45)';
          ctx.fillRect(x + 2.2, 0, 1.4, h);
        }
      }, 2.2, 1.0);
      const bump = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#d4d4d4';
        ctx.fillRect(0, 0, w, h);
        for (let x = 0; x < w; x += 32) {
          ctx.fillStyle = '#303030';
          ctx.fillRect(x, 0, 3, h);
        }
      }, 2.2, 1.0, false);
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        bumpMap: bump,
        bumpScale: 0.014,
        roughness: 0.76,
        metalness: 0.02,
        envMapIntensity: 0.65
      });
      break;
    }

    case 'antique_brass':
      mat = new THREE.MeshStandardMaterial({
        color: 0x8f7440,
        roughness: 0.36,
        metalness: 0.78,
        envMapIntensity: 1.15
      });
      break;

    case 'weathered_wood_decking': {
      // Ribbed weathered timber decking planks running West->East (along U/X)
      const rand = seededRand(3011);
      const planks = 8;
      const tex = makeCanvasTexture(512, 512, (ctx, w, h) => {
        const ph = h / planks;
        for (let p = 0; p < planks; p++) {
          const y0 = p * ph;
          const v = Math.floor(rand() * 18) - 9;
          ctx.fillStyle = `rgb(${92 + v},${84 + v},${68 + v})`;
          ctx.fillRect(0, y0, w, ph);
          // Fine ribbed longitudinal grooves across each decking board
          for (let ry = 4; ry < ph - 4; ry += 7) {
            ctx.fillStyle = ry % 14 === 4 ? 'rgba(32,28,22,0.38)' : 'rgba(138,128,108,0.16)';
            ctx.fillRect(0, y0 + ry, w, 2.5);
          }
          // Subtle wood grain streaks
          for (let g = 0; g < 16; g++) {
            ctx.fillStyle = rand() > 0.5 ? 'rgba(42,38,28,0.16)' : 'rgba(128,122,96,0.12)';
            ctx.fillRect(rand() * w, y0 + rand() * ph, 40 + rand() * 120, 2);
          }
          // Light damp moss speckles near grooves
          if (rand() > 0.35) {
            for (let m = 0; m < 10; m++) {
              ctx.fillStyle = 'rgba(72,94,48,0.22)';
              ctx.fillRect(rand() * w, y0 + rand() * ph, 8 + rand() * 24, 3 + rand() * 5);
            }
          }
          // Dark plank gap seam
          ctx.fillStyle = '#1f1c16';
          ctx.fillRect(0, y0, w, 3.5);
          ctx.fillRect(0, y0 + ph - 1.5, w, 1.5);
        }
      }, 2.4, 2.6);
      const { bumpMap, roughnessMap } = makeBumpRoughnessPair(
        256, 256,
        (ctx, w, h) => {
          const ph = h / planks;
          ctx.fillStyle = '#c8c8c8';
          ctx.fillRect(0, 0, w, h);
          for (let p = 0; p < planks; p++) {
            const y0 = p * ph;
            for (let ry = 2; ry < ph - 2; ry += 4) {
              ctx.fillStyle = ry % 8 === 2 ? '#787878' : '#e0e0e0';
              ctx.fillRect(0, y0 + ry, w, 1.6);
            }
            ctx.fillStyle = '#141414';
            ctx.fillRect(0, y0, w, 2.5);
          }
        },
        (ctx, w, h) => {
          ctx.fillStyle = '#b4b4b4';
          ctx.fillRect(0, 0, w, h);
          const ph = h / planks;
          for (let p = 0; p < planks; p++) {
            ctx.fillStyle = '#e8e8e8';
            ctx.fillRect(0, p * ph, w, 2.5);
          }
        },
        2.4, 2.6
      );
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        bumpMap,
        bumpScale: 0.032,
        roughnessMap,
        roughness: 0.94,
        metalness: 0.02,
        envMapIntensity: 0.45
      });
      break;
    }

    case 'mossy_clay_pantile': {
      // Classic Dutch S-curved orange-red clay pantiles with green moss patches in troughs
      const rand = seededRand(3012);
      const cols = 6;
      const rows = 5;
      const tex = makeCanvasTexture(512, 512, (ctx, w, h) => {
        ctx.fillStyle = '#8b3e22';
        ctx.fillRect(0, 0, w, h);
        const cw = w / cols;
        const rh = h / rows;
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const x0 = c * cw;
            const y0 = r * rh;
            const j = Math.floor(rand() * 24) - 12;
            const grad = ctx.createLinearGradient(x0, y0, x0 + cw, y0);
            grad.addColorStop(0.0, `rgb(${98 + j},${44 + Math.floor(j * 0.5)},${24 + Math.floor(j * 0.3)})`);
            grad.addColorStop(0.32, `rgb(${182 + j},${84 + Math.floor(j * 0.5)},${44 + Math.floor(j * 0.3)})`);
            grad.addColorStop(0.58, `rgb(${198 + j},${94 + Math.floor(j * 0.5)},${50 + Math.floor(j * 0.3)})`);
            grad.addColorStop(0.84, `rgb(${124 + j},${56 + Math.floor(j * 0.5)},${28 + Math.floor(j * 0.3)})`);
            grad.addColorStop(1.0, `rgb(${78 + j},${36 + Math.floor(j * 0.5)},${20 + Math.floor(j * 0.3)})`);
            ctx.fillStyle = grad;
            ctx.fillRect(x0, y0, cw + 1, rh + 1);
            // Dark overlap shadow at bottom edge of each course
            const sg = ctx.createLinearGradient(0, y0 + rh - 18, 0, y0 + rh);
            sg.addColorStop(0, 'rgba(20,12,8,0.0)');
            sg.addColorStop(1, 'rgba(20,12,8,0.68)');
            ctx.fillStyle = sg;
            ctx.fillRect(x0, y0 + rh - 18, cw, 18);
            // Natural dark moss/lichen patches along valleys & lower overlaps
            if (rand() > 0.3) {
              ctx.fillStyle = rand() > 0.45 ? 'rgba(66,92,34,0.52)' : 'rgba(42,56,28,0.48)';
              const mx = x0 + (rand() > 0.5 ? cw * 0.08 : cw * 0.68);
              const my = y0 + rh * (0.45 + rand() * 0.35);
              ctx.beginPath();
              ctx.ellipse(mx, my, cw * (0.16 + rand() * 0.14), rh * (0.18 + rand() * 0.18), 0, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
      }, 1.0, 1.0);
      const bump = makeCanvasTexture(256, 256, (ctx, w, h) => {
        const cw = w / cols;
        const rh = h / rows;
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const x0 = c * cw;
            const g = ctx.createLinearGradient(x0, 0, x0 + cw, 0);
            g.addColorStop(0, '#323232');
            g.addColorStop(0.45, '#e8e8e8');
            g.addColorStop(0.85, '#686868');
            g.addColorStop(1, '#282828');
            ctx.fillStyle = g;
            ctx.fillRect(x0, r * rh, cw, rh);
            ctx.fillStyle = '#181818';
            ctx.fillRect(x0, (r + 1) * rh - 5, cw, 5);
          }
        }
      }, 1.0, 1.0, false);
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        bumpMap: bump,
        bumpScale: 0.08,
        roughness: 0.86,
        metalness: 0.03,
        envMapIntensity: 0.45
      });
      break;
    }

    case 'green_corrugated_roof': {
      // Dark forest-green wavy bitumen/onduline roof awning sheet with moss accents
      const rand = seededRand(3013);
      const waves = 14;
      const tex = makeCanvasTexture(512, 256, (ctx, w, h) => {
        const sw = w / waves;
        for (let i = 0; i < waves; i++) {
          const x0 = i * sw;
          const g = ctx.createLinearGradient(x0, 0, x0 + sw, 0);
          g.addColorStop(0, '#2a3520');
          g.addColorStop(0.35, '#4d5f36');
          g.addColorStop(0.55, '#596d3f');
          g.addColorStop(1, '#27311e');
          ctx.fillStyle = g;
          ctx.fillRect(x0, 0, sw + 1, h);
        }
        // Subtle moss/weathering grain speckles
        for (let s = 0; s < 700; s++) {
          ctx.fillStyle = rand() > 0.5 ? 'rgba(95,115,62,0.2)' : 'rgba(26,34,18,0.24)';
          ctx.fillRect(rand() * w, rand() * h, 4 + rand() * 8, 2 + rand() * 4);
        }
        // Horizontal sheet rib shadows
        for (let y = 0; y < h; y += 64) {
          ctx.fillStyle = 'rgba(18,24,12,0.32)';
          ctx.fillRect(0, y, w, 4);
        }
      }, 1.5, 1.0);
      const bump = makeCanvasTexture(256, 128, (ctx, w, h) => {
        const sw = w / waves;
        for (let i = 0; i < waves; i++) {
          const x0 = i * sw;
          const g = ctx.createLinearGradient(x0, 0, x0 + sw, 0);
          g.addColorStop(0, '#202020');
          g.addColorStop(0.5, '#f0f0f0');
          g.addColorStop(1, '#202020');
          ctx.fillStyle = g;
          ctx.fillRect(x0, 0, sw + 1, h);
        }
      }, 1.5, 1.0, false);
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        bumpMap: bump,
        bumpScale: 0.065,
        roughness: 0.84,
        metalness: 0.06,
        envMapIntensity: 0.48
      });
      break;
    }

    case 'painted_white_brick': {
      // Crisp white-painted exterior brickwork matching 1c 3.02 terrace dormer gable
      const rand = seededRand(3014);
      const tex = makeCanvasTexture(512, 512, (ctx, w, h) => {
        ctx.fillStyle = '#d8d5cc';
        ctx.fillRect(0, 0, w, h);
        const rows = 14;
        const cols = 4;
        const rh = h / rows;
        const cw = w / cols;
        for (let r = 0; r < rows; r++) {
          const ox = r % 2 === 0 ? 0 : cw / 2;
          for (let c = -1; c <= cols; c++) {
            const v = Math.floor(rand() * 14) - 7;
            ctx.fillStyle = `rgb(${238 + v},${235 + v},${226 + v})`;
            ctx.fillRect(c * cw + ox + 3, r * rh + 3, cw - 6, rh - 6);
          }
        }
        // Subtle lower damp weathering
        const lg = ctx.createLinearGradient(0, h * 0.8, 0, h);
        lg.addColorStop(0, 'rgba(90,85,72,0)');
        lg.addColorStop(1, 'rgba(90,85,72,0.12)');
        ctx.fillStyle = lg;
        ctx.fillRect(0, h * 0.8, w, h * 0.2);
      }, 1.2, 1.2);
      const bump = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#505050';
        ctx.fillRect(0, 0, w, h);
        const rows = 14;
        const cols = 4;
        const rh = h / rows;
        const cw = w / cols;
        for (let r = 0; r < rows; r++) {
          const ox = r % 2 === 0 ? 0 : cw / 2;
          for (let c = -1; c <= cols; c++) {
            ctx.fillStyle = '#dcdcdc';
            ctx.fillRect(c * cw + ox + 2, r * rh + 2, cw - 4, rh - 4);
          }
        }
      }, 1.2, 1.2, false);
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        bumpMap: bump,
        bumpScale: 0.036,
        roughness: 0.88,
        metalness: 0.01,
        envMapIntensity: 0.62
      });
      break;
    }

    case 'weathered_fence_wood': {
      // Aged warm grey-brown vertical garden fence planks (1c 3.08 East fence)
      const rand = seededRand(3015);
      const planks = 10;
      const tex = makeCanvasTexture(512, 512, (ctx, w, h) => {
        const pw = w / planks;
        for (let p = 0; p < planks; p++) {
          const x0 = p * pw;
          const v = Math.floor(rand() * 24) - 12;
          ctx.fillStyle = `rgb(${112 + v},${98 + v},${82 + v})`;
          ctx.fillRect(x0, 0, pw, h);
          for (let g = 0; g < 18; g++) {
            ctx.fillStyle = rand() > 0.5 ? 'rgba(55,44,32,0.18)' : 'rgba(155,142,126,0.14)';
            ctx.fillRect(x0 + rand() * pw, rand() * h, 2.5, 45 + rand() * 140);
          }
          // Subtle green weathering near base
          const bg = ctx.createLinearGradient(0, h * 0.72, 0, h);
          bg.addColorStop(0, 'rgba(64,82,42,0)');
          bg.addColorStop(1, 'rgba(64,82,42,0.22)');
          ctx.fillStyle = bg;
          ctx.fillRect(x0, h * 0.72, pw, h * 0.28);
          ctx.fillStyle = '#2d241c';
          ctx.fillRect(x0, 0, 2.5, h);
        }
      }, 2.0, 1.0);
      const bump = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#c8c8c8';
        ctx.fillRect(0, 0, w, h);
        const pw = w / planks;
        for (let p = 0; p < planks; p++) {
          ctx.fillStyle = '#242424';
          ctx.fillRect(p * pw, 0, 2.2, h);
        }
      }, 2.0, 1.0, false);
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        bumpMap: bump,
        bumpScale: 0.032,
        roughness: 0.92,
        metalness: 0.01,
        envMapIntensity: 0.42
      });
      break;
    }

    case 'weathered_table_wood': {
      // Sun-bleached rustic outdoor dining table planks
      const rand = seededRand(3016);
      const planks = 6;
      const tex = makeCanvasTexture(512, 256, (ctx, w, h) => {
        const ph = h / planks;
        for (let p = 0; p < planks; p++) {
          const y0 = p * ph;
          const v = Math.floor(rand() * 24) - 12;
          ctx.fillStyle = `rgb(${152 + v},${132 + v},${106 + v})`;
          ctx.fillRect(0, y0, w, ph);
          for (let g = 0; g < 16; g++) {
            ctx.fillStyle = rand() > 0.5 ? 'rgba(84,66,46,0.22)' : 'rgba(196,178,154,0.16)';
            ctx.fillRect(rand() * w, y0 + rand() * ph, 60 + rand() * 140, 2 + rand() * 2);
          }
          ctx.fillStyle = '#4a3d30';
          ctx.fillRect(0, y0, w, 2.2);
        }
      }, 1.0, 1.0);
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.88,
        metalness: 0.02,
        envMapIntensity: 0.45
      });
      break;
    }

    case 'dark_grey_resin':
      mat = new THREE.MeshStandardMaterial({
        color: 0x3b4046,
        roughness: 0.62,
        metalness: 0.08,
        envMapIntensity: 0.55
      });
      break;

    case 'cat_netting': {
      const tex = makeCanvasTexture(128, 128, (ctx, w, h) => {
        ctx.clearRect(0, 0, w, h);
        ctx.strokeStyle = 'rgba(72, 74, 68, 0.72)';
        ctx.lineWidth = 3;
        const step = 16;
        for (let i = 0; i <= w; i += step) {
          ctx.beginPath();
          ctx.moveTo(i, 0);
          ctx.lineTo(i, h);
          ctx.stroke();
        }
        for (let j = 0; j <= h; j += step) {
          ctx.beginPath();
          ctx.moveTo(0, j);
          ctx.lineTo(w, j);
          ctx.stroke();
        }
      }, 4.5, 1.2);
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        transparent: true,
        side: THREE.DoubleSide,
        depthWrite: false,
        roughness: 0.9
      });
      break;
    }

    case 'anthracite_screen': {
      const tex = makeCanvasTexture(128, 128, (ctx, w, h) => {
        ctx.fillStyle = 'rgba(42, 46, 50, 0.78)';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = 'rgba(130, 138, 148, 0.24)';
        ctx.lineWidth = 1;
        for (let i = 0; i < w; i += 6) {
          ctx.beginPath();
          ctx.moveTo(i, 0);
          ctx.lineTo(i, h);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(0, i);
          ctx.lineTo(w, i);
          ctx.stroke();
        }
      }, 2.0, 2.0);
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        transparent: true,
        opacity: 0.88,
        roughness: 0.52,
        metalness: 0.12,
        envMapIntensity: 0.75
      });
      break;
    }

    case 'white_beveled_ceiling_slats': {
      // Crisp white beveled PVC/timber ceiling slats running along U (West->East on ceiling slabs)
      const slats = 12;
      const tex = makeCanvasTexture(512, 512, (ctx, w, h) => {
        const sh = h / slats;
        for (let i = 0; i < slats; i++) {
          const y0 = i * sh;
          const grad = ctx.createLinearGradient(0, y0, 0, y0 + sh);
          grad.addColorStop(0.0, '#9fa3a8');
          grad.addColorStop(0.08, '#d7dadf');
          grad.addColorStop(0.2, '#f5f5f3');
          grad.addColorStop(0.82, '#ecece9');
          grad.addColorStop(0.93, '#c8cbd0');
          grad.addColorStop(1.0, '#8d9298');
          ctx.fillStyle = grad;
          ctx.fillRect(0, y0, w, sh);
        }
      }, 1.0, 1.35);
      const { bumpMap, roughnessMap } = makeBumpRoughnessPair(
        256, 256,
        (ctx, w, h) => {
          const sh = h / slats;
          for (let i = 0; i < slats; i++) {
            const y0 = i * sh;
            const g = ctx.createLinearGradient(0, y0, 0, y0 + sh);
            g.addColorStop(0.0, '#181818');
            g.addColorStop(0.14, '#e4e4e4');
            g.addColorStop(0.86, '#e4e4e4');
            g.addColorStop(1.0, '#181818');
            ctx.fillStyle = g;
            ctx.fillRect(0, y0, w, sh);
          }
        },
        (ctx, w, h) => {
          const sh = h / slats;
          ctx.fillStyle = '#626262';
          ctx.fillRect(0, 0, w, h);
          for (let i = 0; i < slats; i++) {
            ctx.fillStyle = '#cccccc';
            ctx.fillRect(0, i * sh, w, 2.5);
          }
        },
        1.0, 1.35
      );
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        bumpMap,
        bumpScale: 0.028,
        roughnessMap,
        roughness: 0.92,
        metalness: 0.04,
        envMapIntensity: 0.85
      });
      break;
    }

    case 'alcove_ceiling_tiles': {
      // Smooth matte off-white flat rectangular ceiling panels (1c 2F NW alcove, Photos 4 & 5)
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#f2efe6';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#d4d0c5';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, h / 2);
        ctx.lineTo(w, h / 2);
        ctx.moveTo(w / 2, 0);
        ctx.lineTo(w / 2, h);
        ctx.stroke();
      }, 1.2, 1.2);
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.86,
        metalness: 0.01,
        envMapIntensity: 0.65
      });
      break;
    }

    case 'warm_oak_laminate_ew': {
      // Honey-oak wood laminate planks running West->East (along U) for 1c 2F
      const rand = seededRand(3109);
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#be8c57';
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 8; i++) {
          ctx.fillStyle = i % 2 ? '#c89660' : '#b4824d';
          ctx.fillRect(0, i * 32, w, 31);
          for (let g = 0; g < 14; g++) {
            ctx.fillStyle = 'rgba(72,42,16,0.08)';
            ctx.fillRect(0, i * 32 + Math.floor(rand() * 28), w, 2);
          }
          ctx.fillStyle = 'rgba(72,42,16,0.28)';
          ctx.fillRect((i * 67) % w, i * 32, 2, 31);
        }
      }, 3.6, 3.6);
      const { bumpMap, roughnessMap } = makeBumpRoughnessPair(
        256, 256,
        (ctx, w, h) => {
          ctx.fillStyle = '#b8b8b8';
          ctx.fillRect(0, 0, w, h);
          for (let i = 0; i < 8; i++) {
            ctx.fillStyle = '#383838';
            ctx.fillRect(0, i * 32, w, 2);
            ctx.fillRect((i * 67) % w, i * 32, 2, 31);
          }
        },
        (ctx, w, h) => {
          ctx.fillStyle = '#707070';
          ctx.fillRect(0, 0, w, h);
          for (let i = 0; i < 8; i++) {
            const rv = 98 + Math.floor(rand() * 30);
            ctx.fillStyle = `rgb(${rv},${rv},${rv})`;
            ctx.fillRect(0, i * 32 + 2, w, 29);
          }
        },
        3.6, 3.6
      );
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        bumpMap,
        bumpScale: 0.012,
        roughnessMap,
        roughness: 1.0,
        metalness: 0.04,
        envMapIntensity: 0.95
      });
      break;
    }

    case 'cream_wood_grain_panel': {
      // Pale warm cream laminated wood-grain wall panels with crisp vertical panel seams (Photos 2, 3, 4, 5)
      const rand = seededRand(3021);
      const tex = makeCanvasTexture(512, 512, (ctx, w, h) => {
        ctx.fillStyle = '#eae5d8';
        ctx.fillRect(0, 0, w, h);
        // Subtle vertical pale birch/ash wood-grain waves
        for (let i = 0; i < 90; i++) {
          const x = rand() * w;
          const bw = 3 + rand() * 9;
          ctx.fillStyle = i % 2 === 0 ? 'rgba(182,172,150,0.14)' : 'rgba(255,252,244,0.18)';
          ctx.fillRect(x, 0, bw, h);
        }
        // Subtle cathedral wood grain curves
        ctx.strokeStyle = 'rgba(176,166,144,0.18)';
        ctx.lineWidth = 1.6;
        for (let p = 0; p < 2; p++) {
          const cx = (p + 0.5) * (w / 2);
          for (let k = 0; k < 5; k++) {
            ctx.beginPath();
            ctx.ellipse(cx + (k - 2) * 14, h * (0.3 + k * 0.12), 26 + k * 11, 140 + k * 25, 0, 0, Math.PI * 2);
            ctx.stroke();
          }
        }
        // Crisp vertical panel joint seams
        ctx.fillStyle = '#c4beb0';
        ctx.fillRect(0, 0, 3, h);
        ctx.fillRect(w / 2, 0, 2.5, h);
      }, 0.8, 0.58);
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.68,
        metalness: 0.02,
        envMapIntensity: 0.72
      });
      break;
    }

    case 'white_panel_bunny_border': {
      // Off-white wall panels with horizontal slate-blue nursery/bunny frieze border at y ~ 0.79..1.00m (Photo 2 & 4)
      const tex = makeCanvasTexture(512, 512, (ctx, w, h) => {
        ctx.fillStyle = '#eeebe2';
        ctx.fillRect(0, 0, w, h);
        // Subtle vertical panel seam lines
        ctx.fillStyle = '#d3cfc4';
        ctx.fillRect(0, 0, 2.5, h);
        ctx.fillRect(w / 2, 0, 2, h);

        // Horizontal blue frieze band mapped to v = 0.46..0.58 (canvas y = 0.42..0.54 of height)
        const by = Math.floor(h * 0.42);
        const bh = Math.floor(h * 0.12);
        ctx.fillStyle = '#3c618a';
        ctx.fillRect(0, by, w, bh);
        // Thin cream-gold top & bottom decorative trim borders
        ctx.fillStyle = '#d7cbb4';
        ctx.fillRect(0, by + 2, w, 3);
        ctx.fillRect(0, by + bh - 5, w, 3);
        // Tiny twinkling cream stars/dots & storybook bunny silhouettes across the blue frieze
        for (let i = 0; i < 8; i++) {
          const bx = i * (w / 8) + 28;
          const cy = by + bh * 0.58;
          // Bunny body + head + ears + warm dress accent
          ctx.fillStyle = i % 2 === 0 ? '#d8b482' : '#c99c6d';
          ctx.beginPath();
          ctx.ellipse(bx, cy + 5, 8, 11, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#d4bc9c';
          ctx.beginPath();
          ctx.arc(bx, cy - 8, 5.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillRect(bx - 3.5, cy - 20, 2.4, 9);
          ctx.fillRect(bx + 1.2, cy - 20, 2.4, 9);
          // Small cream star/flower accents between figures (separate paths so no triangle fill)
          ctx.fillStyle = '#ebe3cf';
          [
            [bx - 22, by + 16, 2],
            [bx + 20, by + 14, 1.8],
            [bx - 18, by + bh - 14, 1.6]
          ].forEach(([sx, sy, sr]) => {
            ctx.beginPath();
            ctx.arc(sx, sy, sr, 0, Math.PI * 2);
            ctx.fill();
          });
        }
      }, 0.72, 1 / 1.72);
      tex.wrapT = THREE.ClampToEdgeWrapping;
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.78,
        metalness: 0.01,
        envMapIntensity: 0.65
      });
      break;
    }

    case 'pale_grey_beam':
      mat = new THREE.MeshStandardMaterial({
        color: 0xd0d6dd,
        roughness: 0.44,
        metalness: 0.03,
        envMapIntensity: 0.8
      });
      break;

    case 'navy_curtain_fabric': {
      // Deep dark navy woven curtain fabric with soft vertical pleats & subtle check texture (Photos 1, 3, 6)
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#122038';
        ctx.fillRect(0, 0, w, h);
        // Subtle woven horizontal/vertical tone-on-tone check squares
        ctx.fillStyle = 'rgba(42, 66, 108, 0.24)';
        for (let y = 0; y < h; y += 64) {
          ctx.fillRect(0, y, w, 28);
        }
        // Soft vertical drapery fold shading
        for (let x = 0; x < w; x += 32) {
          const g = ctx.createLinearGradient(x, 0, x + 32, 0);
          g.addColorStop(0.0, 'rgba(0,0,0,0.36)');
          g.addColorStop(0.45, 'rgba(65,92,138,0.18)');
          g.addColorStop(1.0, 'rgba(0,0,0,0.34)');
          ctx.fillStyle = g;
          ctx.fillRect(x, 0, 32, h);
        }
      }, 1.5, 1.5);
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.88,
        metalness: 0.02,
        side: THREE.DoubleSide
      });
      break;
    }

    case 'cream_roller_blind':
      mat = new THREE.MeshStandardMaterial({
        color: 0xede8dc,
        roughness: 0.84,
        metalness: 0.01,
        envMapIntensity: 0.55
      });
      break;

    case 'sky_blue_trim':
      mat = new THREE.MeshStandardMaterial({
        color: 0x6296c8,
        roughness: 0.42,
        metalness: 0.03
      });
      break;

    default: {
      if (!materialCache.has(FALLBACK_CACHE_KEY)) {
        materialCache.set(
          FALLBACK_CACHE_KEY,
          new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.8 })
        );
      }
      return materialCache.get(FALLBACK_CACHE_KEY);
    }
  }

  materialCache.set(id, mat);
  return mat;
}
