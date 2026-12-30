import * as THREE from 'three';
import materialsCatalog from '../data/materials.json';

export const MATERIAL_OPTIONS = Object.entries(materialsCatalog)
  .filter(([, recipe]) => recipe && recipe.inStudioMenu === true)
  .map(([id, recipe]) => [id, recipe.label || id]);

// Normalize legacy / alternate keys into canonical schema material names (null-prototype to avoid prototype lookups)
export const MATERIAL_ALIASES = Object.assign(Object.create(null), {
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

function createCanvas(w, h, isColor = true) {
  const targetW = !isColor && currentIsMobile ? Math.min(w, 128) : w;
  const targetH = !isColor && currentIsMobile ? Math.min(h, 128) : h;
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  return canvas;
}

function makeCanvas(w, h, drawFn, isColor = true) {
  const canvas = createCanvas(w, h, isColor);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    if (canvas.width !== w || canvas.height !== h) {
      ctx.save();
      ctx.scale(canvas.width / w, canvas.height / h);
      drawFn(ctx, w, h);
      ctx.restore();
    } else {
      drawFn(ctx, w, h);
    }
  }
  return canvas;
}

function configureTexture(tex, repX = 1, repY = 1, isColor = true, wrapT = 'repeat') {
  if (!tex) return null;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = wrapT === 'clamp' ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.repeat.set(repX, repY);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = getEffectiveAnisotropy();
  return tex;
}

function makeCanvasTexture(w, h, drawFn, repX = 1, repY = 1, isColor = true, wrapT = 'repeat') {
  const canvas = makeCanvas(w, h, drawFn, isColor);
  if (!canvas) {
    const fallback = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    fallback.needsUpdate = true;
    return configureTexture(fallback, repX, repY, isColor, wrapT);
  }
  const tex = new THREE.CanvasTexture(canvas);
  return configureTexture(tex, repX, repY, isColor, wrapT);
}

/**
 * Convert a grayscale height canvas into a tangent-space RGB normal map texture
 * using a seamless 3x3 Sobel gradient kernel.
 */
export function heightCanvasToNormalTexture(heightCanvas, strength = 2.0, repX = 1, repY = 1, wrapT = 'repeat') {
  if (!heightCanvas) return null;
  const w = Math.max(2, Math.floor(heightCanvas.width || 0));
  const h = Math.max(2, Math.floor(heightCanvas.height || 0));
  const hCtx = typeof heightCanvas.getContext === 'function' ? heightCanvas.getContext('2d') : null;
  const imgData = hCtx?.getImageData?.(0, 0, w, h);
  if (!imgData?.data) return null;

  const src = imgData.data;
  const out = new Uint8ClampedArray(w * h * 4);
  const str = Number.isFinite(strength) ? strength : 2.0;

  const sampleH = (x, y) => {
    const wx = ((x % w) + w) % w;
    const wy = ((y % h) + h) % h;
    return src[(wy * w + wx) * 4] / 255.0;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sampleH(x - 1, y - 1);
      const tm = sampleH(x, y - 1);
      const tr = sampleH(x + 1, y - 1);
      const ml = sampleH(x - 1, y);
      const mr = sampleH(x + 1, y);
      const bl = sampleH(x - 1, y + 1);
      const bm = sampleH(x, y + 1);
      const br = sampleH(x + 1, y + 1);

      const gx = (tr + 2 * mr + br) - (tl + 2 * ml + bl);
      const gy = (bl + 2 * bm + br) - (tl + 2 * tm + tr);

      let nx = -gx * str;
      let ny = gy * str;
      let nz = 1.0;
      const invLen = 1.0 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (y * w + x) * 4;
      out[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      out[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      out[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      out[idx + 3] = 255;
    }
  }

  let tex;
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const outCanvas = document.createElement('canvas');
    outCanvas.width = w;
    outCanvas.height = h;
    const outCtx = outCanvas.getContext('2d');
    if (outCtx) {
      const outImg = outCtx.createImageData(w, h);
      outImg.data.set(out);
      outCtx.putImageData(outImg, 0, 0);
    }
    tex = new THREE.CanvasTexture(outCanvas);
  } else {
    tex = new THREE.DataTexture(new Uint8Array(out), w, h, THREE.RGBAFormat);
    tex.flipY = true;
    tex.needsUpdate = true;
  }

  return configureTexture(tex, repX, repY, false, wrapT);
}

export function normalizeMaterialKey(key) {
  if (typeof key !== 'string' || !key) return 'white_plaster';
  return Object.hasOwn(MATERIAL_ALIASES, key) ? MATERIAL_ALIASES[key] : key;
}

/**
 * Return [uMeters, vMeters] physical tile scale for a material key.
 */
export function getMaterialTileSize(rawKey) {
  const id = normalizeMaterialKey(rawKey);
  const recipe = Object.hasOwn(materialsCatalog, id) ? materialsCatalog[id] : null;
  const ts = recipe?.tileSizeMeters;
  if (Array.isArray(ts) && ts.length >= 2) {
    const u = Number(ts[0]);
    const v = Number(ts[1]);
    return [
      Number.isFinite(u) && u > 0 ? u : 1.0,
      Number.isFinite(v) && v > 0 ? v : 1.0
    ];
  }
  return [1.0, 1.0];
}

/**
 * Recompute UVs on a BufferGeometry directly from vertex positions & normals
 * in physical meters (`tileSizeMeters = [uMeters, vMeters]`).
 */
export function applyWorldMetricUVs(geo, tileSizeMeters = [1, 1]) {
  if (!geo?.attributes?.position) return geo;
  const pos = geo.attributes.position;
  if (!geo.attributes.normal) {
    geo.computeVertexNormals();
  }
  const norm = geo.attributes.normal;

  let uMeters = 1.0;
  let vMeters = 1.0;
  if (Array.isArray(tileSizeMeters)) {
    if (Number.isFinite(tileSizeMeters[0]) && tileSizeMeters[0] > 0) uMeters = tileSizeMeters[0];
    if (Number.isFinite(tileSizeMeters[1]) && tileSizeMeters[1] > 0) vMeters = tileSizeMeters[1];
  } else if (Number.isFinite(tileSizeMeters) && tileSizeMeters > 0) {
    uMeters = tileSizeMeters;
    vMeters = tileSizeMeters;
  }

  let uv = geo.attributes.uv;
  if (!uv || uv.count !== pos.count) {
    uv = new THREE.Float32BufferAttribute(new Float32Array(pos.count * 2), 2);
    geo.setAttribute('uv', uv);
  }

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const nx = Math.abs(norm.getX(i));
    const ny = Math.abs(norm.getY(i));
    const nz = Math.abs(norm.getZ(i));

    if (nx >= ny && nx >= nz) {
      uv.setXY(i, z / uMeters, y / vMeters);
    } else if (ny >= nx && ny >= nz) {
      uv.setXY(i, x / uMeters, z / vMeters);
    } else {
      uv.setXY(i, x / uMeters, y / vMeters);
    }
  }
  uv.needsUpdate = true;
  return geo;
}

function parseSide(sideStr) {
  return sideStr === 'double' ? THREE.DoubleSide : THREE.FrontSide;
}

function parseHexInt(hexStr, fallback = 0xffffff) {
  if (typeof hexStr === 'number' && Number.isFinite(hexStr)) return hexStr;
  if (typeof hexStr !== 'string' || !hexStr) return fallback;
  _tmpColor.set(hexStr);
  return _tmpColor.getHex();
}

function buildNormalFromDraw(w, h, drawHeight, strength, repX, repY, wrapT = 'repeat') {
  const heightCanvas = makeCanvas(w, h, drawHeight, false);
  if (!heightCanvas) return null;
  return heightCanvasToNormalTexture(heightCanvas, strength, repX, repY, wrapT);
}

function generateSolid(recipe) {
  const p = recipe.params || {};
  if (p.basic) {
    const color = Array.isArray(p.colorRgb)
      ? new THREE.Color(p.colorRgb[0], p.colorRgb[1], p.colorRgb[2])
      : parseHexInt(recipe.color, 0xffffff);
    return new THREE.MeshBasicMaterial({
      color,
      toneMapped: p.toneMapped ?? true,
      transparent: Boolean(p.transparent),
      opacity: p.opacity ?? 1.0,
      side: parseSide(p.side)
    });
  }

  const opts = {
    color: parseHexInt(recipe.color, 0xffffff),
    roughness: recipe.roughness ?? 0.8,
    metalness: recipe.metalness ?? 0.0,
    envMapIntensity: recipe.envMapIntensity ?? 0.8,
    side: parseSide(p.side)
  };
  if (p.emissive !== undefined) {
    opts.emissive = parseHexInt(p.emissive, 0x000000);
    opts.emissiveIntensity = p.emissiveIntensity ?? 1.0;
  }
  if (p.transparent) {
    opts.transparent = true;
    opts.opacity = p.opacity ?? 1.0;
  }
  if (p.depthWrite !== undefined) {
    opts.depthWrite = p.depthWrite;
  }
  return new THREE.MeshStandardMaterial(opts);
}

function generateGlass(recipe) {
  const p = recipe.params || {};
  const opts = {
    color: parseHexInt(recipe.color, 0xd4eaf7),
    roughness: recipe.roughness ?? 0.06,
    metalness: recipe.metalness ?? 0.08,
    envMapIntensity: recipe.envMapIntensity ?? 1.4,
    reflectivity: p.reflectivity ?? 0.9,
    side: parseSide(p.side)
  };
  if (p.transparent) {
    opts.transparent = true;
    opts.opacity = p.opacity ?? 0.28;
  }
  if (p.clearcoat !== undefined) opts.clearcoat = p.clearcoat;
  if (p.clearcoatRoughness !== undefined) opts.clearcoatRoughness = p.clearcoatRoughness;
  if (p.sheenGradient) {
    opts.map = makeCanvasTexture(256, 256, (ctx, w, h) => {
      const bg = ctx.createLinearGradient(0, 0, w, h);
      bg.addColorStop(0.0, '#c7ced4');
      bg.addColorStop(0.28, '#e3e8ec');
      bg.addColorStop(0.5, '#f6f8fa');
      bg.addColorStop(0.72, '#d5dce2');
      bg.addColorStop(1.0, '#b9c2ca');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);
      // Soft architectural specular streak across glass surface
      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      ctx.beginPath();
      ctx.moveTo(w * 0.14, 0);
      ctx.lineTo(w * 0.36, 0);
      ctx.lineTo(w * 0.12, h);
      ctx.lineTo(0, h);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.beginPath();
      ctx.moveTo(w * 0.62, 0);
      ctx.lineTo(w * 0.72, 0);
      ctx.lineTo(w * 0.48, h);
      ctx.lineTo(w * 0.38, h);
      ctx.closePath();
      ctx.fill();
    }, 1, 1, true);
  }
  return new THREE.MeshPhysicalMaterial(opts);
}

function generatePlaster(recipe) {
  const p = recipe.params || {};
  const [repX, repY] = p.texRepeat || [1, 1];
  const ns = recipe.normalScale ?? 0.35;

  let map = null;
  if (p.ashlarStroke || p.gridStroke) {
    map = makeCanvasTexture(256, 256, (ctx, w, h) => {
      ctx.fillStyle = p.baseColor || '#d6cfc0';
      ctx.fillRect(0, 0, w, h);
      if (p.speckleCount) {
        const rand = seededRand(p.seed || 2030);
        for (let i = 0; i < p.speckleCount; i++) {
          const v = 204 + Math.floor(rand() * 20);
          ctx.fillStyle = `rgba(${v},${v - 5},${v - 16},0.28)`;
          ctx.fillRect(rand() * w, rand() * h, 10, 8);
        }
      }
      if (p.ashlarStroke) {
        ctx.strokeStyle = p.ashlarStroke;
        ctx.lineWidth = 2;
        const rh = p.ashlarRowH || 64;
        const cw = p.ashlarColW || 128;
        for (let y = 0; y <= h; y += rh) {
          ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
        }
        const rows = Math.ceil(h / rh);
        for (let row = 0; row < rows; row++) {
          const off = (row % 2) * (cw / 2);
          for (let x = off; x < w; x += cw) {
            ctx.beginPath(); ctx.moveTo(x, row * rh); ctx.lineTo(x, (row + 1) * rh); ctx.stroke();
          }
        }
      }
      if (p.gridStroke) {
        ctx.strokeStyle = p.gridStroke;
        ctx.lineWidth = 2;
        const cols = p.gridCols || 2;
        const rows = p.gridRows || 2;
        for (let c = 1; c < cols; c++) {
          const x = (c * w) / cols;
          ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
        }
        for (let r = 1; r < rows; r++) {
          const y = (r * h) / rows;
          ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
        }
      }
    }, repX, repY, true);
  }

  const normalMap = buildNormalFromDraw(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, w, h);
    if (p.speckleCount) {
      const rand = seededRand(p.seed || 1001);
      const sz = p.speckleSize || 4;
      for (let i = 0; i < p.speckleCount; i++) {
        const v = 114 + Math.floor(rand() * 28);
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.fillRect(rand() * w, rand() * h, sz, sz);
      }
    }
    if (p.ashlarStroke) {
      ctx.strokeStyle = '#383838';
      ctx.lineWidth = 3;
      const rh = p.ashlarRowH || 64;
      const cw = p.ashlarColW || 128;
      for (let y = 0; y <= h; y += rh) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
      }
      const rows = Math.ceil(h / rh);
      for (let row = 0; row < rows; row++) {
        const off = (row % 2) * (cw / 2);
        for (let x = off; x < w; x += cw) {
          ctx.beginPath(); ctx.moveTo(x, row * rh); ctx.lineTo(x, (row + 1) * rh); ctx.stroke();
        }
      }
    }
    if (p.gridStroke) {
      ctx.strokeStyle = '#404040';
      ctx.lineWidth = 3;
      const cols = p.gridCols || 2;
      const rows = p.gridRows || 2;
      for (let c = 1; c < cols; c++) {
        const x = (c * w) / cols;
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
      }
      for (let r = 1; r < rows; r++) {
        const y = (r * h) / rows;
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
      }
    }
  }, 1.4, repX, repY);

  const matOpts = {
    color: parseHexInt(recipe.color, 0xf4f1ea),
    roughness: recipe.roughness ?? 0.9,
    metalness: recipe.metalness ?? 0.01,
    envMapIntensity: recipe.envMapIntensity ?? 0.65
  };
  if (map) matOpts.map = map;
  if (normalMap) {
    matOpts.normalMap = normalMap;
    matOpts.normalScale = new THREE.Vector2(ns, ns);
  }
  return new THREE.MeshStandardMaterial(matOpts);
}

function generateBrick(recipe) {
  const p = recipe.params || {};
  const texSize = p.texSize || 256;
  const heightSize = p.heightSize || 256;
  const [repX, repY] = p.texRepeat || [1, 1];
  const ns = recipe.normalScale ?? 1.0;

  const rows = p.rows || 12;
  const cols = p.cols || 6;
  const bw = p.brickWidth ? (p.brickWidth * texSize) / 256 : texSize / cols;
  const bh = p.brickHeight ? (p.brickHeight * texSize) / 256 : texSize / rows;
  const gap = texSize >= 512 ? 3 : p.brickWidth === 32 ? 1.5 : 2;

  const rand = seededRand(p.seed || 2026);
  const map = makeCanvasTexture(texSize, texSize, (ctx, w, h) => {
    ctx.fillStyle = p.mortarColor || '#bfb4a7';
    ctx.fillRect(0, 0, w, h);
    for (let row = 0; row < rows; row++) {
      const off = (row % 2) * (bw / 2);
      for (let col = -1; col <= cols; col++) {
        const shade = (p.shadeMin ?? 120) + Math.floor(rand() * (p.shadeRange ?? 36));
        const r = Math.min(255, Math.max(0, Math.floor(shade * (p.rRatio ?? 1))));
        const g = Math.min(255, Math.max(0, p.gOffset !== undefined ? shade + p.gOffset : Math.floor(shade * ((p.gRatio ?? 1) + (p.gJitter ? rand() * p.gJitter : 0)))));
        const b = Math.min(255, Math.max(0, p.bOffset !== undefined ? shade + p.bOffset : Math.floor(shade * ((p.bRatio ?? 1) + (p.bJitter ? rand() * p.bJitter : 0)))));
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.fillRect(col * bw + off + gap, row * bh + gap, bw - gap * 2, bh - gap * 2);
        if (p.bottomShadowAlpha) {
          ctx.fillStyle = `rgba(0,0,0,${p.bottomShadowAlpha})`;
          ctx.fillRect(col * bw + off + gap, row * bh + gap + bh - 8, bw - gap * 2, Math.max(2, bh * 0.18));
        }
      }
    }
    if (p.weatherStreaks) {
      for (let i = 0; i < p.weatherStreaks; i++) {
        ctx.fillStyle = 'rgba(110,102,88,0.05)';
        ctx.fillRect(rand() * w, rand() * h, 10, 18);
      }
    }
    if (p.dampGradient) {
      const lg = ctx.createLinearGradient(0, h * 0.8, 0, h);
      lg.addColorStop(0, 'rgba(90,85,72,0)');
      lg.addColorStop(1, 'rgba(90,85,72,0.12)');
      ctx.fillStyle = lg;
      ctx.fillRect(0, h * 0.8, w, h * 0.2);
    }
  }, repX, repY, true);

  const hRand = seededRand((p.seed || 2026) + 7);
  const hBw = (bw * heightSize) / texSize;
  const hBh = (bh * heightSize) / texSize;
  const hGap = Math.max(1.5, (gap * heightSize) / texSize);

  const normalMap = buildNormalFromDraw(heightSize, heightSize, (ctx, w, h) => {
    ctx.fillStyle = '#242424';
    ctx.fillRect(0, 0, w, h);
    for (let row = 0; row < rows; row++) {
      const off = (row % 2) * (hBw / 2);
      for (let col = -1; col <= cols; col++) {
        const v = 185 + Math.floor(hRand() * 50);
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.fillRect(col * hBw + off + hGap, row * hBh + hGap, hBw - hGap * 2, hBh - hGap * 2);
      }
    }
  }, 2.4, repX, repY);

  const matOpts = {
    map,
    roughness: recipe.roughness ?? 0.88,
    metalness: recipe.metalness ?? 0.02,
    envMapIntensity: recipe.envMapIntensity ?? 0.65
  };
  if (normalMap) {
    matOpts.normalMap = normalMap;
    matOpts.normalScale = new THREE.Vector2(ns, ns);
  }
  if (p.roughnessMap) {
    const rRand = seededRand((p.seed || 2026) + 19);
    matOpts.roughnessMap = makeCanvasTexture(heightSize, heightSize, (ctx, w, h) => {
      const mr = p.mortarRoughness ?? 236;
      ctx.fillStyle = `rgb(${mr},${mr},${mr})`;
      ctx.fillRect(0, 0, w, h);
      for (let row = 0; row < rows; row++) {
        const off = (row % 2) * (hBw / 2);
        for (let col = -1; col <= cols; col++) {
          const rv = (p.roughnessBase ?? 190) + Math.floor(rRand() * (p.roughnessRange ?? 35));
          ctx.fillStyle = `rgb(${rv},${rv},${rv})`;
          ctx.fillRect(col * hBw + off + hGap, row * hBh + hGap, hBw - hGap * 2, hBh - hGap * 2);
        }
      }
    }, repX, repY, false);
  }
  return new THREE.MeshStandardMaterial(matOpts);
}

function generateTile(recipe) {
  const p = recipe.params || {};
  const [repX, repY] = p.texRepeat || [1, 1];
  const ns = recipe.normalScale ?? 0.6;

  if (p.stainedGlass) {
    const tw = p.texWidth || 128;
    const th = p.texHeight || 64;
    const cols = p.cols || 8;
    const rows = p.rows || 4;
    const palette = p.palette || ['#8f7e48', '#68794c', '#8a5440'];
    const map = makeCanvasTexture(tw, th, (ctx, w, h) => {
      ctx.fillStyle = p.baseColor || '#2d3136';
      ctx.fillRect(0, 0, w, h);
      const cw = w / cols;
      const ch = h / rows;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const color = palette[(r * 5 + c * 3) % palette.length];
          ctx.fillStyle = color;
          ctx.fillRect(c * cw + 1.5, r * ch + 1.5, cw - 3, ch - 3);
          ctx.fillStyle = 'rgba(255,250,235,0.25)';
          ctx.fillRect(c * cw + 2.5, r * ch + 2.5, cw - 5, ch * 0.34);
        }
      }
    }, repX, repY, true);

    const normalMap = buildNormalFromDraw(tw, th, (ctx, w, h) => {
      ctx.fillStyle = '#282828';
      ctx.fillRect(0, 0, w, h);
      const cw = w / cols;
      const ch = h / rows;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          ctx.fillStyle = '#d8d8d8';
          ctx.fillRect(c * cw + 2, r * ch + 2, cw - 4, ch - 4);
        }
      }
    }, 1.5, repX, repY);

    const opts = {
      map,
      roughness: recipe.roughness ?? 0.25,
      metalness: recipe.metalness ?? 0.1,
      envMapIntensity: recipe.envMapIntensity ?? 1.0,
      emissive: parseHexInt(p.emissive, 0x3b3018),
      emissiveIntensity: p.emissiveIntensity ?? 0.25
    };
    if (p.emissiveMap) opts.emissiveMap = map;
    if (p.transparent) {
      opts.transparent = true;
      opts.opacity = p.opacity ?? 0.88;
    }
    if (normalMap) {
      opts.normalMap = normalMap;
      opts.normalScale = new THREE.Vector2(ns, ns);
    }
    return new THREE.MeshStandardMaterial(opts);
  }

  const rand = seededRand(p.seed || 1041);
  const cols = p.cols || 4;
  const rows = p.rows || 4;
  const groutW = p.groutWidth ?? 2.5;
  const texSize = p.texSize || 256;

  const map = makeCanvasTexture(texSize, texSize, (ctx, w, h) => {
    ctx.fillStyle = p.baseColor || '#ece5d6';
    ctx.fillRect(0, 0, w, h);

    if (p.tileJitter) {
      const sw = w / cols;
      const sh = h / rows;
      const cTmp = new THREE.Color(p.baseColor || '#ece5d6');
      const r0 = Math.round(cTmp.r * 255);
      const g0 = Math.round(cTmp.g * 255);
      const b0 = Math.round(cTmp.b * 255);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const d = Math.floor(rand() * p.tileJitter) - Math.floor(p.tileJitter / 2);
          ctx.fillStyle = `rgb(${r0 + d},${g0 + d},${b0 + d})`;
          ctx.fillRect(c * sw + 1, r * sh + 1, sw - 2, sh - 2);
        }
      }
    }

    if (p.marbleVeins) {
      // Soft elongated limestone/travertine clouds (no circular dot artifacts)
      const washes = p.cloudCount ?? 64;
      for (let i = 0; i < washes; i++) {
        const cx = rand() * w;
        const cy = rand() * h;
        const rx = (0.08 + rand() * 0.24) * w;
        const ry = (0.025 + rand() * 0.08) * h;
        const angle = (rand() - 0.5) * 0.75;
        const isLight = i % 2 === 0;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(angle);
        ctx.scale(1, ry / rx);
        const grad = ctx.createRadialGradient(0, 0, rx * 0.05, 0, 0, rx);
        grad.addColorStop(0, isLight ? (p.cloudLight || 'rgba(242,237,229,0.22)') : (p.cloudDark || 'rgba(176,162,146,0.18)'));
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(0, 0, rx, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      // Subtle feathered natural marble veins (soft warm taupe, never harsh bright white scratches)
      const veins = p.veinCount ?? 22;
      for (let i = 0; i < veins; i++) {
        const isPale = i % 4 === 0;
        ctx.strokeStyle = isPale
          ? (p.veinHighlight || 'rgba(240,235,227,0.18)')
          : (p.veinColor || 'rgba(150,136,120,0.15)');
        ctx.lineWidth = (1.2 + rand() * 3.8) * (w / 512);
        ctx.lineCap = 'round';
        ctx.beginPath();
        let vx = rand() * w;
        let vy = rand() * h;
        ctx.moveTo(vx, vy);
        const segs = 3 + Math.floor(rand() * 4);
        const slope = (rand() - 0.5) * 0.65;
        for (let s = 0; s < segs; s++) {
          const stepX = (28 + rand() * 58) * (w / 512);
          const nx = vx + stepX;
          const ny = vy + stepX * slope + (rand() - 0.5) * 18 * (h / 512);
          const cx = (vx + nx) * 0.5 + (rand() - 0.5) * 18;
          const cy = (vy + ny) * 0.5 + (rand() - 0.5) * 14;
          ctx.quadraticCurveTo(cx, cy, nx, ny);
          vx = nx;
          vy = ny;
        }
        ctx.stroke();
      }
    } else if (p.veinCount) {
      for (let i = 0; i < p.veinCount; i++) {
        ctx.fillStyle = p.veinColor || 'rgba(190,175,152,0.24)';
        ctx.fillRect(rand() * w, rand() * h, 28, 14);
      }
    }

    if (p.terrazzoChips) {
      const palette = p.chipPalette || [
        '#5d6361', '#777e7c', '#939996', '#b8bdb9',
        '#434847', '#d8dbd7', '#6c6e68', '#a3a7a2'
      ];
      // Fine mineral sand speckle
      const grainCount = p.grainCount ?? 1800;
      for (let i = 0; i < grainCount; i++) {
        ctx.fillStyle = palette[Math.floor(rand() * palette.length)];
        ctx.globalAlpha = 0.2 + rand() * 0.32;
        const gs = (0.8 + rand() * 1.8) * (w / 512);
        ctx.fillRect(rand() * w, rand() * h, gs, gs);
      }
      // Fine crisp angular terrazzo stone aggregate chips
      const chipCount = p.chipCount ?? 620;
      for (let i = 0; i < chipCount; i++) {
        const cx = rand() * w;
        const cy = rand() * h;
        const r = (1.6 + Math.pow(rand(), 2.0) * 7.8) * (w / 512);
        const sides = 4 + Math.floor(rand() * 3);
        const rot = rand() * Math.PI * 2;
        ctx.fillStyle = palette[Math.floor(rand() * palette.length)];
        ctx.globalAlpha = 0.55 + rand() * 0.35;
        ctx.beginPath();
        for (let k = 0; k < sides; k++) {
          const a = rot + (k / sides) * Math.PI * 2 + (rand() - 0.5) * 0.35;
          const rk = r * (0.62 + rand() * 0.52);
          const px = cx + Math.cos(a) * rk;
          const py = cy + Math.sin(a) * rk;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    if (p.speckleCount) {
      const sz = p.speckleSize || 24;
      for (let i = 0; i < p.speckleCount; i++) {
        ctx.fillStyle = i % 2 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)';
        ctx.fillRect(rand() * w, rand() * h, sz, sz);
      }
    }

    ctx.strokeStyle = p.groutColor || '#c2b7a3';
    ctx.lineWidth = groutW;
    for (let c = 0; c <= cols; c++) {
      const x = (c * w) / cols;
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    }
    for (let r = 0; r <= rows; r++) {
      const y = (r * h) / rows;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }

    if (p.borderStrip) {
      const bs = p.borderStrip;
      ctx.fillStyle = bs.fill || '#d9ccb8';
      ctx.fillRect(0, bs.y, w, bs.height);
      ctx.strokeStyle = bs.stroke || '#a89276';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(0, bs.y, w, bs.height);
      for (let x = 16; x < w; x += 32) {
        ctx.beginPath(); ctx.arc(x, bs.y + bs.height / 2, 4.5, 0, Math.PI * 2); ctx.stroke();
      }
    }
  }, repX, repY, true);

  const normalMap = buildNormalFromDraw(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#d4d4d4';
    ctx.fillRect(0, 0, w, h);
    if (p.speckleCount) {
      const sRand = seededRand((p.seed || 1041) + 5);
      for (let i = 0; i < p.speckleCount; i++) {
        const v = 185 + Math.floor(sRand() * 35);
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.fillRect(sRand() * w, sRand() * h, 14, 14);
      }
    }
    ctx.strokeStyle = '#282828';
    ctx.lineWidth = Math.max(2, groutW + 1.0);
    for (let c = 0; c <= cols; c++) {
      const x = (c * w) / cols;
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    }
    for (let r = 0; r <= rows; r++) {
      const y = (r * h) / rows;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }
  }, 2.0, repX, repY);

  const matOpts = {
    map,
    roughness: recipe.roughness ?? 1.0,
    metalness: recipe.metalness ?? 0.04,
    envMapIntensity: recipe.envMapIntensity ?? 0.9
  };
  if (normalMap) {
    matOpts.normalMap = normalMap;
    matOpts.normalScale = new THREE.Vector2(ns, ns);
  }
  if (p.roughnessMap) {
    const tr = p.tileRoughness ?? 80;
    const gr = p.groutRoughness ?? 220;
    matOpts.roughnessMap = makeCanvasTexture(256, 256, (ctx, w, h) => {
      ctx.fillStyle = `rgb(${tr},${tr},${tr})`;
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = `rgb(${gr},${gr},${gr})`;
      ctx.lineWidth = Math.max(3, groutW + 1.5);
      for (let c = 0; c <= cols; c++) {
        const x = (c * w) / cols;
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
      }
      for (let r = 0; r <= rows; r++) {
        const y = (r * h) / rows;
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
      }
    }, repX, repY, false);
  }
  return new THREE.MeshStandardMaterial(matOpts);
}

function generatePlanks(recipe) {
  const p = recipe.params || {};
  const texW = p.texWidth || p.texSize || 256;
  const texH = p.texHeight || p.texSize || 256;
  const hSize = p.heightSize || 256;
  const [repX, repY] = p.texRepeat || [1, 1];
  const ns = recipe.normalScale ?? 0.55;
  const rand = seededRand(p.seed || 3101);
  const orient = p.orientation || 'horizontal';

  const map = makeCanvasTexture(texW, texH, (ctx, w, h) => {
    ctx.fillStyle = p.baseColor || '#6c492c';
    ctx.fillRect(0, 0, w, h);

    if (orient === 'reed') {
      const step = p.reedStep || 5;
      for (let y = 0; y < h; y += step) {
        const tone = (p.shadeMin ?? 155) + Math.floor(rand() * (p.shadeRange ?? 48));
        ctx.fillStyle = `rgb(${tone},${Math.floor(tone * (p.gRatio ?? 0.78))},${Math.floor(tone * (p.bRatio ?? 0.48))})`;
        ctx.fillRect(0, y, w, step - 1);
        ctx.fillStyle = 'rgba(55,35,15,0.35)';
        ctx.fillRect(0, y + step - 1, w, 1);
      }
      return;
    }

    if (orient === 'lines_h') {
      ctx.strokeStyle = p.seamColor || '#474039';
      ctx.lineWidth = p.lineWidth || 3;
      const step = p.lineStep || 32;
      for (let y = 0; y < h; y += step) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
      }
      return;
    }

    if (orient === 'espresso_grain') {
      const cnt = p.grainCount || 42;
      for (let i = 0; i < cnt; i++) {
        ctx.fillStyle = i % 2 ? 'rgba(20,12,7,0.22)' : 'rgba(98,68,46,0.16)';
        ctx.fillRect(0, rand() * h, w, 2 + rand() * 4);
      }
      return;
    }

    const count = p.plankCount || 8;
    if (orient === 'vertical' || orient === 'fence_vertical') {
      const pw = w / count;
      for (let i = 0; i < count; i++) {
        const x0 = i * pw;
        if (orient === 'fence_vertical') {
          const v = Math.floor(rand() * 24) - 12;
          ctx.fillStyle = `rgb(${112 + v},${98 + v},${82 + v})`;
          ctx.fillRect(x0, 0, pw, h);
          for (let g = 0; g < 18; g++) {
            ctx.fillStyle = rand() > 0.5 ? 'rgba(55,44,32,0.18)' : 'rgba(155,142,126,0.14)';
            ctx.fillRect(x0 + rand() * pw, rand() * h, 2.5, 45 + rand() * 140);
          }
          if (p.weatherBottom) {
            const bg = ctx.createLinearGradient(0, h * 0.72, 0, h);
            bg.addColorStop(0, 'rgba(64,82,42,0)');
            bg.addColorStop(1, 'rgba(64,82,42,0.22)');
            ctx.fillStyle = bg;
            ctx.fillRect(x0, h * 0.72, pw, h * 0.28);
          }
          ctx.fillStyle = p.seamColor || '#2d241c';
          ctx.fillRect(x0, 0, 2.5, h);
        } else {
          if (p.colorA && p.colorB) {
            ctx.fillStyle = i % 2 ? p.colorA : p.colorB;
          } else {
            const v = i % 2 ? (p.altDelta ?? 4) : -(p.altDelta ?? 4);
            ctx.fillStyle = `rgb(${(p.rBase ?? 64) + v},${(p.gBase ?? 50) + v},${(p.bBase ?? 43) + v})`;
          }
          ctx.fillRect(x0, 0, pw - 1, h);
          const gCount = p.grainCount || 14;
          for (let g = 0; g < gCount; g++) {
            ctx.fillStyle = p.grainColor || (g % 2 ? 'rgba(255,235,215,0.035)' : 'rgba(15,10,8,0.12)');
            ctx.fillRect(x0 + Math.floor(rand() * Math.max(4, pw - 4)), 0, 2, h);
          }
          if (p.seamColor) {
            ctx.fillStyle = p.seamColor;
            ctx.fillRect(x0, ((i * (p.staggerStep || 53)) % h), pw - 1, 2);
          }
        }
      }
      return;
    }

    // Horizontal planks (rustic_wood_plank, dark_timber_plank, honey_wood_plank_ceiling, weathered_wood_decking, weathered_table_wood, warm_oak_laminate_ew)
    const ph = h / count;
    for (let i = 0; i < count; i++) {
      const y0 = i * ph;
      if (p.ribbed) {
        const v = Math.floor(rand() * 18) - 9;
        ctx.fillStyle = `rgb(${92 + v},${84 + v},${68 + v})`;
        ctx.fillRect(0, y0, w, ph);
        for (let ry = 4; ry < ph - 4; ry += 7) {
          ctx.fillStyle = ry % 14 === 4 ? 'rgba(32,28,22,0.38)' : 'rgba(138,128,108,0.16)';
          ctx.fillRect(0, y0 + ry, w, 2.5);
        }
        for (let g = 0; g < (p.grainCount || 16); g++) {
          ctx.fillStyle = rand() > 0.5 ? 'rgba(42,38,28,0.16)' : 'rgba(128,122,96,0.12)';
          ctx.fillRect(rand() * w, y0 + rand() * ph, 40 + rand() * 120, 2);
        }
        if (p.mossCount && rand() > 0.35) {
          for (let m = 0; m < p.mossCount; m++) {
            ctx.fillStyle = 'rgba(72,94,48,0.22)';
            ctx.fillRect(rand() * w, y0 + rand() * ph, 8 + rand() * 24, 3 + rand() * 5);
          }
        }
        ctx.fillStyle = p.seamColor || '#1f1c16';
        ctx.fillRect(0, y0, w, 3.5);
        ctx.fillRect(0, y0 + ph - 1.5, w, 1.5);
      } else if (orient === 'table_horizontal') {
        const v = Math.floor(rand() * 24) - 12;
        ctx.fillStyle = `rgb(${152 + v},${132 + v},${106 + v})`;
        ctx.fillRect(0, y0, w, ph);
        for (let g = 0; g < 16; g++) {
          ctx.fillStyle = rand() > 0.5 ? 'rgba(84,66,46,0.22)' : 'rgba(196,178,154,0.16)';
          ctx.fillRect(rand() * w, y0 + rand() * ph, 60 + rand() * 140, 2 + rand() * 2);
        }
        ctx.fillStyle = p.seamColor || '#4a3d30';
        ctx.fillRect(0, y0, w, 2.2);
      } else if (orient === 'horizontal_ew') {
        ctx.fillStyle = i % 2 ? (p.colorA || '#c89660') : (p.colorB || '#b4824d');
        ctx.fillRect(0, y0, w, ph - 1);
        for (let g = 0; g < (p.grainCount || 14); g++) {
          ctx.fillStyle = p.grainColor || 'rgba(72,42,16,0.08)';
          ctx.fillRect(0, y0 + Math.floor(rand() * Math.max(4, ph - 4)), w, 2);
        }
        ctx.fillStyle = p.seamColor || 'rgba(72,42,16,0.28)';
        ctx.fillRect((i * (p.staggerStep || 67)) % w, y0, 2, ph - 1);
      } else if (p.rMin !== undefined) {
        const r = p.rMin + Math.floor(rand() * (p.rRange || 20));
        const g = p.gMin + Math.floor(rand() * (p.gRange || 16));
        const b = p.bMin + Math.floor(rand() * (p.bRange || 12));
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.fillRect(0, y0 + 1, w, ph - 2);
        for (let s = 0; s < (p.grainCount || 10); s++) {
          ctx.fillStyle = s % 2 ? 'rgba(60,34,14,0.14)' : 'rgba(220,175,115,0.09)';
          ctx.fillRect(0, y0 + rand() * ph, w, 1.6);
        }
        ctx.fillStyle = p.seamColor || '#472a13';
        ctx.fillRect(0, y0, w, 2.5);
      } else {
        const v = (p.shadeMin ?? 92) + Math.floor(rand() * (p.shadeRange ?? 34));
        ctx.fillStyle = `rgb(${v},${Math.floor(v * (p.gRatio ?? 0.65))},${Math.floor(v * (p.bRatio ?? 0.39))})`;
        ctx.fillRect(0, y0 + 1, w, ph - 2);
        ctx.fillStyle = p.seamColor || 'rgba(30,15,5,0.45)';
        ctx.fillRect(0, y0, w, 2);
      }
    }
  }, repX, repY, true);

  const normalMap = buildNormalFromDraw(hSize, hSize, (ctx, w, h) => {
    ctx.fillStyle = '#c0c0c0';
    ctx.fillRect(0, 0, w, h);
    const count = p.plankCount || 8;
    if (orient === 'reed') {
      const step = p.reedStep || 5;
      for (let y = 0; y < h; y += step) {
        ctx.fillStyle = '#e0e0e0';
        ctx.fillRect(0, y, w, step - 1);
        ctx.fillStyle = '#282828';
        ctx.fillRect(0, y + step - 1, w, 1);
      }
      return;
    }
    if (orient === 'lines_h') {
      ctx.fillStyle = '#282828';
      for (let y = 0; y < h; y += (p.lineStep || 32)) {
        ctx.fillRect(0, y, w, 3);
      }
      return;
    }
    if (orient === 'espresso_grain') {
      const eRand = seededRand(2025);
      for (let i = 0; i < 36; i++) {
        ctx.fillStyle = i % 2 ? '#9a9a9a' : '#d2d2d2';
        ctx.fillRect(0, eRand() * h, w, 2 + eRand() * 3);
      }
      return;
    }
    if (orient === 'vertical' || orient === 'fence_vertical') {
      const pw = w / count;
      for (let i = 0; i < count; i++) {
        ctx.fillStyle = '#282828';
        ctx.fillRect(i * pw, 0, 2.4, h);
        if (orient === 'vertical') {
          ctx.fillRect(i * pw, ((i * (p.staggerStep || 53)) % h), pw, 2);
        }
      }
      return;
    }
    const ph = h / count;
    for (let i = 0; i < count; i++) {
      const y0 = i * ph;
      if (p.ribbed) {
        for (let ry = 2; ry < ph - 2; ry += 4) {
          ctx.fillStyle = ry % 8 === 2 ? '#787878' : '#e0e0e0';
          ctx.fillRect(0, y0 + ry, w, 1.6);
        }
        ctx.fillStyle = '#141414';
        ctx.fillRect(0, y0, w, 2.5);
      } else {
        ctx.fillStyle = '#282828';
        ctx.fillRect(0, y0, w, 2.4);
        if (orient === 'horizontal_ew') {
          ctx.fillRect((i * (p.staggerStep || 67)) % w, y0, 2, ph);
        }
      }
    }
  }, 1.8, repX, repY);

  const matOpts = {
    map,
    roughness: recipe.roughness ?? 0.85,
    metalness: recipe.metalness ?? 0.02,
    envMapIntensity: recipe.envMapIntensity ?? 0.75
  };
  if (normalMap) {
    matOpts.normalMap = normalMap;
    matOpts.normalScale = new THREE.Vector2(ns, ns);
  }
  if (p.roughnessMap) {
    const rRand = seededRand((p.seed || 3101) + 13);
    matOpts.roughnessMap = makeCanvasTexture(hSize, hSize, (ctx, w, h) => {
      const count = p.plankCount || 8;
      ctx.fillStyle = `rgb(${p.baseRoughness ?? 120},${p.baseRoughness ?? 120},${p.baseRoughness ?? 120})`;
      ctx.fillRect(0, 0, w, h);
      const sr = p.seamRoughness ?? 210;
      if (orient === 'vertical') {
        const pw = w / count;
        for (let i = 0; i < count; i++) {
          const rv = (p.roughnessBase ?? 96) + Math.floor(rRand() * (p.roughnessRange ?? 32));
          ctx.fillStyle = `rgb(${rv},${rv},${rv})`;
          ctx.fillRect(i * pw + 2, 0, pw - 3, h);
          ctx.fillStyle = `rgb(${sr},${sr},${sr})`;
          ctx.fillRect(i * pw, 0, 2, h);
        }
      } else {
        const ph = h / count;
        for (let i = 0; i < count; i++) {
          if (p.roughnessBase !== undefined) {
            const rv = p.roughnessBase + Math.floor(rRand() * (p.roughnessRange ?? 30));
            ctx.fillStyle = `rgb(${rv},${rv},${rv})`;
            ctx.fillRect(0, i * ph + 2, w, ph - 3);
          }
          ctx.fillStyle = `rgb(${sr},${sr},${sr})`;
          ctx.fillRect(0, i * ph, w, 2.5);
        }
      }
    }, repX, repY, false);
  }
  return new THREE.MeshStandardMaterial(matOpts);
}

function generateSlatsPanel(recipe) {
  const p = recipe.params || {};
  const variant = p.variant || 'vertical_slats';
  const texW = p.texWidth || p.texSize || 256;
  const texH = p.texHeight || p.texSize || 256;
  const hW = p.heightWidth || p.heightSize || 256;
  const hH = p.heightHeight || p.heightSize || 256;
  const [repX, repY] = p.texRepeat || [1, 1];
  const wrapT = p.wrapT || 'repeat';
  const ns = recipe.normalScale ?? 0.8;
  const rand = seededRand(p.seed || 2021);

  const map = makeCanvasTexture(texW, texH, (ctx, w, h) => {
    if (variant === 'vertical_slats') {
      ctx.fillStyle = p.baseColor || '#0d3e68';
      ctx.fillRect(0, 0, w, h);
      const sw = p.slatWidth || 32;
      for (let x = 0; x < w; x += sw) {
        ctx.fillStyle = `rgba(255,255,255,${p.highlightAlpha ?? 0.045})`;
        ctx.fillRect(x + 2, 0, sw * 0.38, h);
        ctx.strokeStyle = `rgba(0,0,0,${p.grooveAlpha ?? 0.42})`;
        ctx.lineWidth = p.grooveWidth ?? 2.5;
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
      }
    } else if (variant === 'weathered_slats') {
      ctx.fillStyle = p.baseColor || '#2b241e';
      ctx.fillRect(0, 0, w, h);
      const sw = p.slatWidth || 16;
      for (let x = 0; x < w; x += sw) {
        const v = (p.shadeMin ?? 98) + Math.floor(rand() * (p.shadeRange ?? 34));
        ctx.fillStyle = `rgb(${v},${Math.floor(v * (p.gRatio ?? 0.86))},${Math.floor(v * (p.bRatio ?? 0.72))})`;
        ctx.fillRect(x + 2, 0, sw - 4, h);
        ctx.fillStyle = 'rgba(20,16,12,0.18)';
        ctx.fillRect(x + 2 + Math.floor(rand() * 8), 0, 2, h);
      }
      const grad = ctx.createLinearGradient(0, h * 0.7, 0, h);
      grad.addColorStop(0, 'rgba(30,24,18,0)');
      grad.addColorStop(1, 'rgba(30,24,18,0.28)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, h * 0.7, w, h * 0.3);
    } else if (variant === 'shiplap') {
      ctx.fillStyle = p.baseColor || '#ecebe6';
      ctx.fillRect(0, 0, w, h);
      const planks = p.plankCount || 6;
      const ph = h / planks;
      for (let i = 0; i < planks; i++) {
        const y = i * ph;
        const shade = 232 + Math.floor(rand() * 10);
        ctx.fillStyle = `rgb(${shade},${shade - 1},${shade - 4})`;
        ctx.fillRect(0, y + 1, w, ph - 2);
        for (let s = 0; s < 5; s++) {
          ctx.fillStyle = 'rgba(180,175,165,0.08)';
          ctx.fillRect(0, y + 4 + rand() * (ph - 8), w, 1.5);
        }
        ctx.fillStyle = p.seamColor || '#bab7ae';
        ctx.fillRect(0, y, w, 2.2);
        ctx.fillStyle = p.highlightColor || '#fbfaf7';
        ctx.fillRect(0, y + 2.2, w, 1.2);
      }
    } else if (variant === 'beveled_slats') {
      const slats = p.slatCount || 12;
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
    } else if (variant === 'checker_slats') {
      const cells = p.cells || 2;
      const grooves = p.groovesPerCell || 10;
      const cw = w / cells;
      const ch = h / cells;
      ctx.fillStyle = p.baseColor || '#f0ede6';
      ctx.fillRect(0, 0, w, h);
      for (let r = 0; r < cells; r++) {
        for (let c = 0; c < cells; c++) {
          const x0 = c * cw;
          const y0 = r * ch;
          const horiz = (r + c) % 2 === 0;
          ctx.fillStyle = (r + c) % 2 === 0 ? '#f3f0e9' : '#eae6de';
          ctx.fillRect(x0, y0, cw, ch);
          const step = (horiz ? ch : cw) / grooves;
          for (let i = 0; i < grooves; i++) {
            ctx.fillStyle = p.grooveColor || 'rgba(115, 108, 96, 0.42)';
            if (horiz) {
              ctx.fillRect(x0, y0 + i * step, cw, 2.2);
              ctx.fillStyle = 'rgba(255,255,255,0.45)';
              ctx.fillRect(x0, y0 + i * step + 2.2, cw, 1.2);
            } else {
              ctx.fillRect(x0 + i * step, y0, 2.2, ch);
              ctx.fillStyle = 'rgba(255,255,255,0.45)';
              ctx.fillRect(x0 + i * step + 2.2, y0, 1.2, ch);
            }
          }
          ctx.strokeStyle = 'rgba(95, 88, 78, 0.45)';
          ctx.lineWidth = 2.5;
          ctx.strokeRect(x0 + 1, y0 + 1, cw - 2, ch - 2);
        }
      }
    } else if (variant === 'botanical_wallpaper') {
      ctx.fillStyle = p.baseColor || '#a7a078';
      ctx.fillRect(0, 0, w, h);
      const leafPalette = [
        '#555f3d',
        '#6c784d',
        '#414a2f',
        '#8d8f62',
        '#a58d64',
        '#b57d5a',
        '#7b8258',
        '#c2b68a',
        '#625d42'
      ];
      const leafCount = p.leafCount || 240;
      // Soft dark foliage under-wash for lush full-coverage look
      for (let i = 0; i < 40; i++) {
        const bx = rand() * w;
        const by = rand() * h;
        const br = 28 + rand() * 38;
        ctx.fillStyle = i % 2 === 0 ? 'rgba(65, 72, 46, 0.22)' : 'rgba(130, 126, 88, 0.22)';
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, Math.PI * 2);
        ctx.fill();
      }
      for (let i = 0; i < leafCount; i++) {
        const cx = rand() * w;
        const cy = rand() * h;
        const rx = 18 + rand() * 32;
        const ry = 7 + rand() * 13;
        const ang = rand() * Math.PI * 2;
        const col = leafPalette[Math.floor(rand() * leafPalette.length)];
        // Draw wrapped across edges so tiling is seamless
        for (const ox of [-w, 0, w]) {
          for (const oy of [-h, 0, h]) {
            const px = cx + ox;
            const py = cy + oy;
            if (px < -rx * 2 || px > w + rx * 2 || py < -rx * 2 || py > h + rx * 2) continue;
            ctx.save();
            ctx.translate(px, py);
            ctx.rotate(ang);
            ctx.fillStyle = col;
            ctx.beginPath();
            ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = 'rgba(34, 40, 22, 0.42)';
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.moveTo(-rx * 0.9, 0);
            ctx.lineTo(rx * 0.9, 0);
            ctx.stroke();
            ctx.strokeStyle = 'rgba(235, 226, 192, 0.34)';
            ctx.lineWidth = 0.85;
            for (let v = -rx * 0.6; v <= rx * 0.6; v += rx * 0.28) {
              ctx.beginPath();
              ctx.moveTo(v, 0);
              ctx.lineTo(v + 5, -ry * 0.75);
              ctx.moveTo(v, 0);
              ctx.lineTo(v + 5, ry * 0.75);
              ctx.stroke();
            }
            ctx.restore();
          }
        }
      }
      // Subtle vertical wallpaper seams
      ctx.fillStyle = 'rgba(55, 52, 36, 0.14)';
      ctx.fillRect(0, 0, 1.5, h);
      ctx.fillRect(w / 2, 0, 1.5, h);
    } else if (variant === 'wood_grain_panel') {
      ctx.fillStyle = p.baseColor || '#eae5d8';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 90; i++) {
        const x = rand() * w;
        const bw = 3 + rand() * 9;
        ctx.fillStyle = i % 2 === 0 ? 'rgba(182,172,150,0.14)' : 'rgba(255,252,244,0.18)';
        ctx.fillRect(x, 0, bw, h);
      }
      ctx.strokeStyle = 'rgba(176,166,144,0.18)';
      ctx.lineWidth = 1.6;
      for (let pIdx = 0; pIdx < 2; pIdx++) {
        const cx = (pIdx + 0.5) * (w / 2);
        for (let k = 0; k < 5; k++) {
          ctx.beginPath();
          ctx.ellipse(cx + (k - 2) * 14, h * (0.3 + k * 0.12), 26 + k * 11, 140 + k * 25, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      ctx.fillStyle = p.seamColor || '#c4beb0';
      ctx.fillRect(0, 0, 3, h);
      ctx.fillRect(w / 2, 0, 2.5, h);
    } else if (variant === 'bunny_border') {
      ctx.fillStyle = p.baseColor || '#eeebe2';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = p.seamColor || '#d3cfc4';
      ctx.fillRect(0, 0, 2.5, h);
      ctx.fillRect(w / 2, 0, 2, h);

      const by = Math.floor(h * 0.42);
      const bh = Math.floor(h * 0.12);
      ctx.fillStyle = p.friezeColor || '#3c618a';
      ctx.fillRect(0, by, w, bh);
      ctx.fillStyle = p.trimColor || '#d7cbb4';
      ctx.fillRect(0, by + 2, w, 3);
      ctx.fillRect(0, by + bh - 5, w, 3);
      for (let i = 0; i < 8; i++) {
        const bx = i * (w / 8) + 28;
        const cy = by + bh * 0.58;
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
    } else if (variant === 'beadboard') {
      ctx.fillStyle = p.baseColor || '#f2f0ea';
      ctx.fillRect(0, 0, w, h);
      const pw = p.slatWidth || 32;
      for (let x = 0; x < w; x += pw) {
        ctx.fillStyle = 'rgba(255,255,255,0.22)';
        ctx.fillRect(x + 2, 0, pw - 4, h);
        ctx.fillStyle = 'rgba(130,126,118,0.42)';
        ctx.fillRect(x, 0, 2.2, h);
        ctx.fillStyle = 'rgba(255,255,255,0.45)';
        ctx.fillRect(x + 2.2, 0, 1.4, h);
      }
    } else if (variant === 'pantile') {
      const cols = p.cols || 6;
      const rows = p.rows || 5;
      ctx.fillStyle = p.baseColor || '#8b3e22';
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
          const sg = ctx.createLinearGradient(0, y0 + rh - 18, 0, y0 + rh);
          sg.addColorStop(0, 'rgba(20,12,8,0.0)');
          sg.addColorStop(1, 'rgba(20,12,8,0.68)');
          ctx.fillStyle = sg;
          ctx.fillRect(x0, y0 + rh - 18, cw, 18);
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
    } else if (variant === 'corrugated') {
      const waves = p.waves || 14;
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
      for (let s = 0; s < 700; s++) {
        ctx.fillStyle = rand() > 0.5 ? 'rgba(95,115,62,0.2)' : 'rgba(26,34,18,0.24)';
        ctx.fillRect(rand() * w, rand() * h, 4 + rand() * 8, 2 + rand() * 4);
      }
      for (let y = 0; y < h; y += 64) {
        ctx.fillStyle = 'rgba(18,24,12,0.32)';
        ctx.fillRect(0, y, w, 4);
      }
    } else if (variant === 'striped') {
      const sw = p.stripeWidth || 16;
      for (let x = 0; x < w; x += sw) {
        ctx.fillStyle = (x / sw) % 2 === 0 ? (p.colorA || '#183329') : (p.colorB || '#ebe6dc');
        ctx.fillRect(x, 0, sw, h);
      }
    }
  }, repX, repY, true, wrapT);

  const normalMap = buildNormalFromDraw(hW, hH, (ctx, w, h) => {
    ctx.fillStyle = '#c8c8c8';
    ctx.fillRect(0, 0, w, h);
    if (variant === 'vertical_slats' || variant === 'beadboard') {
      const sw = p.slatWidth || 32;
      for (let x = 0; x < w; x += sw) {
        ctx.fillStyle = '#202020';
        ctx.fillRect(x, 0, 3, h);
      }
    } else if (variant === 'weathered_slats') {
      ctx.fillStyle = '#181818';
      ctx.fillRect(0, 0, w, h);
      const sw = p.slatWidth || 16;
      for (let x = 0; x < w; x += sw) {
        ctx.fillStyle = '#d8d8d8';
        ctx.fillRect(x + 2, 0, sw - 4, h);
      }
    } else if (variant === 'shiplap') {
      const ph = h / (p.plankCount || 6);
      for (let i = 0; i < (p.plankCount || 6); i++) {
        ctx.fillStyle = '#242424';
        ctx.fillRect(0, i * ph, w, 3);
      }
    } else if (variant === 'beveled_slats') {
      const slats = p.slatCount || 12;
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
    } else if (variant === 'checker_slats') {
      const cells = p.cells || 2;
      const grooves = p.groovesPerCell || 10;
      const cw = w / cells;
      const ch = h / cells;
      for (let r = 0; r < cells; r++) {
        for (let c = 0; c < cells; c++) {
          const x0 = c * cw;
          const y0 = r * ch;
          const horiz = (r + c) % 2 === 0;
          const step = (horiz ? ch : cw) / grooves;
          ctx.fillStyle = '#d4d4d4';
          ctx.fillRect(x0, y0, cw, ch);
          ctx.fillStyle = '#222222';
          for (let i = 0; i < grooves; i++) {
            if (horiz) ctx.fillRect(x0, y0 + i * step, cw, 2);
            else ctx.fillRect(x0 + i * step, y0, 2, ch);
          }
          ctx.strokeStyle = '#181818';
          ctx.lineWidth = 2;
          ctx.strokeRect(x0, y0, cw, ch);
        }
      }
    } else if (variant === 'wood_grain_panel' || variant === 'bunny_border') {
      ctx.fillStyle = '#606060';
      ctx.fillRect(0, 0, 2.5, h);
      ctx.fillRect(w / 2, 0, 2, h);
    } else if (variant === 'pantile') {
      const cols = p.cols || 6;
      const rows = p.rows || 5;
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
    } else if (variant === 'corrugated') {
      const waves = p.waves || 14;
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
    } else if (variant === 'striped') {
      const sw = p.stripeWidth || 16;
      for (let x = 0; x < w; x += sw) {
        ctx.fillStyle = '#909090';
        ctx.fillRect(x, 0, 2, h);
      }
    }
  }, 2.2, repX, repY, wrapT);

  const matOpts = {
    map,
    roughness: recipe.roughness ?? 0.85,
    metalness: recipe.metalness ?? 0.02,
    envMapIntensity: recipe.envMapIntensity ?? 0.65,
    side: parseSide(p.side)
  };
  if (normalMap) {
    matOpts.normalMap = normalMap;
    matOpts.normalScale = new THREE.Vector2(ns, ns);
  }
  if (p.roughnessMap) {
    matOpts.roughnessMap = makeCanvasTexture(hW, hH, (ctx, w, h) => {
      const br = p.baseRoughness ?? 124;
      const sr = p.seamRoughness ?? 208;
      ctx.fillStyle = `rgb(${br},${br},${br})`;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = `rgb(${sr},${sr},${sr})`;
      if (variant === 'vertical_slats') {
        const sw = p.slatWidth || 32;
        for (let x = 0; x < w; x += sw) ctx.fillRect(x, 0, 3, h);
      } else if (variant === 'shiplap') {
        const ph = h / (p.plankCount || 6);
        for (let i = 0; i < (p.plankCount || 6); i++) ctx.fillRect(0, i * ph, w, 3);
      } else if (variant === 'beveled_slats') {
        const sh = h / (p.slatCount || 12);
        for (let i = 0; i < (p.slatCount || 12); i++) ctx.fillRect(0, i * sh, w, 2.5);
      }
    }, repX, repY, false, wrapT);
  }
  return new THREE.MeshStandardMaterial(matOpts);
}

function generateCarpetFabric(recipe) {
  const p = recipe.params || {};
  const texSize = p.texSize || 256;
  const [repX, repY] = p.texRepeat || [1, 1];
  const ns = recipe.normalScale ?? 0.4;
  const rand = seededRand(p.seed || 1081);

  if (p.gridMesh) {
    const map = makeCanvasTexture(texSize, texSize, (ctx, w, h) => {
      if (p.clearBg) ctx.clearRect(0, 0, w, h);
      if (p.baseColor) {
        ctx.fillStyle = p.baseColor;
        ctx.fillRect(0, 0, w, h);
      }
      ctx.strokeStyle = p.lineColor || 'rgba(72,74,68,0.72)';
      ctx.lineWidth = p.lineWidth || 2;
      const step = p.step || 16;
      for (let i = 0; i <= w; i += step) {
        ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, h); ctx.stroke();
      }
      for (let j = 0; j <= h; j += step) {
        ctx.beginPath(); ctx.moveTo(0, j); ctx.lineTo(w, j); ctx.stroke();
      }
    }, repX, repY, true);

    const opts = {
      map,
      transparent: Boolean(p.transparent ?? true),
      roughness: recipe.roughness ?? 0.8,
      metalness: recipe.metalness ?? 0.0,
      envMapIntensity: recipe.envMapIntensity ?? 0.5,
      side: parseSide(p.side)
    };
    if (p.opacity !== undefined) opts.opacity = p.opacity;
    if (p.depthWrite !== undefined) opts.depthWrite = p.depthWrite;
    return new THREE.MeshStandardMaterial(opts);
  }

  const map = makeCanvasTexture(texSize, texSize, (ctx, w, h) => {
    ctx.fillStyle = p.baseColor || '#7d8082';
    ctx.fillRect(0, 0, w, h);
    if (p.ribBandStep) {
      for (let y = 0; y < h; y += p.ribBandStep) {
        ctx.fillStyle = y % (p.ribBandStep * 2) === 0 ? p.ribBandA : p.ribBandB;
        ctx.fillRect(0, y, w, p.ribBandStep / 2);
      }
    }
    if (p.ribStep) {
      ctx.strokeStyle = p.ribStroke || 'rgba(65,50,35,0.28)';
      ctx.lineWidth = p.ribLineWidth || 2;
      for (let y = 0; y < h; y += p.ribStep) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
      }
    }
    if (p.turf) {
      const cnt = p.speckleCount || 1800;
      for (let i = 0; i < cnt; i++) {
        const g = 75 + Math.floor(rand() * 50);
        ctx.fillStyle = `rgb(${Math.floor(g * 0.52)},${g},${Math.floor(g * 0.36)})`;
        ctx.fillRect(rand() * w, rand() * h, 3, 3);
      }
      if (p.turfStripe) {
        ctx.fillStyle = 'rgba(240,242,238,0.85)';
        ctx.fillRect(w * 0.76, 0, 12, h);
      }
    } else if (p.speckleCount) {
      const sMin = p.speckleMin ?? 90;
      const sRange = p.speckleRange ?? 60;
      const sz = p.speckleSize || 3;
      for (let i = 0; i < p.speckleCount; i++) {
        const v = sMin + Math.floor(rand() * sRange);
        ctx.fillStyle = `rgb(${v},${v + 1},${v + 2})`;
        ctx.fillRect(rand() * w, rand() * h, sz, sz);
      }
    }
  }, repX, repY, true);

  let normalMap = null;
  if (ns > 0) {
    const hRand = seededRand((p.seed || 1081) + 9);
    normalMap = buildNormalFromDraw(texSize, texSize, (ctx, w, h) => {
      ctx.fillStyle = '#808080';
      ctx.fillRect(0, 0, w, h);
      if (p.ribBandStep) {
        for (let y = 0; y < h; y += p.ribBandStep) {
          ctx.fillStyle = y % (p.ribBandStep * 2) === 0 ? '#505050' : '#b8b8b8';
          ctx.fillRect(0, y, w, p.ribBandStep / 2);
        }
      } else if (p.ribStep) {
        for (let y = 0; y < h; y += p.ribStep) {
          ctx.fillStyle = '#484848';
          ctx.fillRect(0, y, w, 2);
          ctx.fillStyle = '#b4b4b4';
          ctx.fillRect(0, y + 2, w, p.ribStep - 2);
        }
      } else {
        for (let i = 0; i < 900; i++) {
          const v = 104 + Math.floor(hRand() * 48);
          ctx.fillStyle = `rgb(${v},${v},${v})`;
          ctx.fillRect(hRand() * w, hRand() * h, 3, 3);
        }
      }
    }, 1.5, repX, repY);
  }

  const matOpts = {
    map,
    roughness: recipe.roughness ?? 0.94,
    metalness: recipe.metalness ?? 0.0,
    envMapIntensity: recipe.envMapIntensity ?? 0.35
  };
  if (normalMap) {
    matOpts.normalMap = normalMap;
    matOpts.normalScale = new THREE.Vector2(ns, ns);
  }
  return new THREE.MeshStandardMaterial(matOpts);
}

function generateCurtainPleat(recipe) {
  const p = recipe.params || {};
  const [repX, repY] = p.texRepeat || [1, 1];
  const pleatCount = p.pleatCount || 8;
  const ns = recipe.normalScale ?? 0.45;

  const map = makeCanvasTexture(256, 256, (ctx, w, h) => {
    ctx.fillStyle = p.baseColor || '#d1d5db';
    ctx.fillRect(0, 0, w, h);
    if (p.checkColor) {
      ctx.fillStyle = p.checkColor;
      for (let y = 0; y < h; y += 64) {
        ctx.fillRect(0, y, w, 28);
      }
    }
    const pw = w / pleatCount;
    for (let x = 0; x < w; x += pw) {
      const g = ctx.createLinearGradient(x, 0, x + pw, 0);
      g.addColorStop(0.0, `rgba(0,0,0,${p.pleatDarkAlpha ?? 0.2})`);
      g.addColorStop(0.45, `rgba(255,255,255,${p.pleatHighlightAlpha ?? 0.12})`);
      g.addColorStop(1.0, `rgba(0,0,0,${p.pleatDarkAlpha ?? 0.2})`);
      ctx.fillStyle = g;
      ctx.fillRect(x, 0, pw, h);
    }
  }, repX, repY, true);

  const normalMap = buildNormalFromDraw(128, 128, (ctx, w, h) => {
    const pw = w / pleatCount;
    for (let x = 0; x < w; x += pw) {
      const g = ctx.createLinearGradient(x, 0, x + pw, 0);
      g.addColorStop(0.0, '#202020');
      g.addColorStop(0.5, '#e8e8e8');
      g.addColorStop(1.0, '#202020');
      ctx.fillStyle = g;
      ctx.fillRect(x, 0, pw, h);
    }
  }, 1.8, repX, repY);

  const matOpts = {
    map,
    roughness: recipe.roughness ?? 0.88,
    metalness: recipe.metalness ?? 0.02,
    envMapIntensity: recipe.envMapIntensity ?? 0.45,
    side: parseSide(p.side || 'double')
  };
  if (normalMap) {
    matOpts.normalMap = normalMap;
    matOpts.normalScale = new THREE.Vector2(ns, ns);
  }
  return new THREE.MeshStandardMaterial(matOpts);
}

function generateArtwork(recipe) {
  const p = recipe.params || {};
  const tw = p.texWidth || 128;
  const th = p.texHeight || 128;
  const kind = p.artKind || 'sunset';

  const map = makeCanvasTexture(tw, th, (ctx, w, h) => {
    if (kind === 'sunset') {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#4a5568');
      g.addColorStop(0.5, '#d98a5b');
      g.addColorStop(0.68, '#1f2937');
      g.addColorStop(1, '#111827');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    } else if (kind === 'dartboard') {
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
      ctx.strokeStyle = '#b91c1c';
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(cx, cy, 44, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = '#15803d';
      ctx.lineWidth = 3.5;
      ctx.beginPath(); ctx.arc(cx, cy, 27, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#15803d';
      ctx.beginPath(); ctx.arc(cx, cy, 7, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#dc2626';
      ctx.beginPath(); ctx.arc(cx, cy, 3.5, 0, Math.PI * 2); ctx.fill();
    } else if (kind === 'tunnel_bw') {
      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, '#c8ccd0');
      bg.addColorStop(0.58, '#4e5258');
      bg.addColorStop(0.62, '#1f2226');
      bg.addColorStop(1, '#70757c');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);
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
        ctx.strokeStyle = `rgba(${180 - i * 16},${182 - i * 16},${185 - i * 16},0.45)`;
        ctx.lineWidth = Math.max(1.5, 6 * s);
        ctx.beginPath();
        ctx.ellipse(cx, base, aw / 2, ah * 0.62, 0, 0, Math.PI, false);
        ctx.stroke();
      }
      ctx.fillStyle = '#e5e7eb';
      ctx.beginPath();
      ctx.ellipse(w * 0.5, h * 0.61, 12, 14, 0, Math.PI, 0, false);
      ctx.fill();
    } else if (kind === 'photo_collage') {
      const rand = seededRand(p.seed || 8801);
      const colors = ['#3b82f6', '#d97706', '#10b981', '#e11d48', '#64748b', '#a855f7', '#0284c7', '#ca8a04', '#d6c5b3', '#334155'];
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
    } else if (kind === 'vintage_map') {
      const rand = seededRand(p.seed || 8802);
      ctx.fillStyle = '#dfd5be';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#7da2b8';
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(w * 0.65, 0);
      ctx.bezierCurveTo(w * 0.45, h * 0.35, w * 0.6, h * 0.65, w * 0.35, h);
      ctx.stroke();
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
      ctx.strokeStyle = '#6f624c';
      ctx.lineWidth = 5;
      ctx.strokeRect(4, 4, w - 8, h - 8);
    } else if (kind === 'cathedral_sunset') {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#c89e98');
      g.addColorStop(0.55, '#8c695a');
      g.addColorStop(1, '#261e1c');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#1e1918';
      ctx.fillRect(w * 0.14, h * 0.54, w * 0.72, h * 0.46);
      [0.24, 0.36, 0.5, 0.66, 0.78].forEach((sx, idx) => {
        const sh = idx === 2 ? h * 0.12 : h * 0.28 + (idx % 2) * 14;
        ctx.beginPath();
        ctx.moveTo(w * (sx - 0.045), h * 0.58);
        ctx.lineTo(w * sx, sh);
        ctx.lineTo(w * (sx + 0.045), h * 0.58);
        ctx.closePath();
        ctx.fill();
      });
    } else if (kind === 'panorama_city_bw') {
      ctx.fillStyle = '#d4d8dc';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#474c54';
      ctx.fillRect(0, h * 0.72, w, h * 0.28);
      ctx.fillStyle = '#1f242b';
      for (let x = 10; x < w - 10; x += 14) {
        const bh = 12 + ((x * 17) % 24);
        ctx.fillRect(x, h * 0.72 - bh, 12, bh);
      }
      ctx.beginPath();
      ctx.moveTo(w * 0.42, h * 0.55);
      ctx.lineTo(w * 0.44, h * 0.14);
      ctx.lineTo(w * 0.46, h * 0.55);
      ctx.fill();
    } else if (kind === 'wall_clock') {
      const cx = w / 2;
      const cy = h / 2;
      ctx.fillStyle = '#f8f7f2';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(cx, cy, 56, 0, Math.PI * 2); ctx.stroke();
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * 44, cy + Math.sin(a) * 44);
        ctx.lineTo(cx + Math.cos(a) * 52, cy + Math.sin(a) * 52);
        ctx.lineWidth = i % 3 === 0 ? 3.5 : 1.8;
        ctx.stroke();
      }
      ctx.strokeStyle = '#111827';
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx - 22, cy - 16); ctx.stroke();
      ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + 34, cy + 4); ctx.stroke();
      ctx.fillStyle = '#111827';
      ctx.beginPath(); ctx.arc(cx, cy, 3.5, 0, Math.PI * 2); ctx.fill();
    }
  }, 1, 1, true);

  return new THREE.MeshStandardMaterial({
    map,
    roughness: recipe.roughness ?? 0.5,
    metalness: recipe.metalness ?? 0.0,
    envMapIntensity: recipe.envMapIntensity ?? 0.6
  });
}

const GENERATORS = Object.assign(Object.create(null), {
  solid: generateSolid,
  plaster: generatePlaster,
  brick: generateBrick,
  tile: generateTile,
  planks: generatePlanks,
  slats_panel: generateSlatsPanel,
  carpet_fabric: generateCarpetFabric,
  curtain_pleat: generateCurtainPleat,
  glass: generateGlass,
  artwork: generateArtwork
});

export function getMaterial(rawKey) {
  const id = normalizeMaterialKey(rawKey);
  if (materialCache.has(id)) return materialCache.get(id);

  const recipe = Object.hasOwn(materialsCatalog, id) ? materialsCatalog[id] : null;
  if (!recipe || !Object.hasOwn(GENERATORS, recipe.generator)) {
    if (!materialCache.has(FALLBACK_CACHE_KEY)) {
      materialCache.set(
        FALLBACK_CACHE_KEY,
        new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.8 })
      );
    }
    return materialCache.get(FALLBACK_CACHE_KEY);
  }

  const mat = GENERATORS[recipe.generator](recipe);
  materialCache.set(id, mat);
  return mat;
}
