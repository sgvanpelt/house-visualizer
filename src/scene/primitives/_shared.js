import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {
  getCachedBasicMaterial,
  getCachedStandardMaterial,
  getMaterial
} from '../../materials/proceduralMaterials.js';

export const WORLD_TILED_MATS = new Set([
  'dutch_red_brick',
  'dutch_brown_brick',
  'painted_cream_brick',
  'painted_grey_brick',
  'cream_ashlar_stucco',
  'weathered_vertical_slats',
  'weathered_wood_decking',
  'honey_wood_plank_ceiling',
  'white_vertical_beadboard'
]);

export function mat(key) {
  return typeof key === 'string' ? getMaterial(key) : key;
}

export function applyWorldUVs(geo, w, h, d, tileSize = 1.0) {
  const uv = geo.attributes.uv;
  const norm = geo.attributes.normal;
  if (!uv || !norm) return geo;
  for (let i = 0; i < uv.count; i++) {
    const nx = Math.abs(norm.getX(i));
    const ny = Math.abs(norm.getY(i));
    if (nx > 0.5) {
      uv.setXY(i, uv.getX(i) * (d / tileSize), uv.getY(i) * (h / tileSize));
    } else if (ny > 0.5) {
      uv.setXY(i, uv.getX(i) * (w / tileSize), uv.getY(i) * (d / tileSize));
    } else {
      uv.setXY(i, uv.getX(i) * (w / tileSize), uv.getY(i) * (h / tileSize));
    }
  }
  uv.needsUpdate = true;
  return geo;
}

export function addBox(parent, w, h, d, x, y, z, matKey, cast = true, receive = true) {
  const key = typeof matKey === 'string' ? matKey : null;
  const geo = new THREE.BoxGeometry(w, h, d);
  if (key && WORLD_TILED_MATS.has(key)) {
    const tile =
      key === 'cream_ashlar_stucco'
        ? 3.2
        : key === 'weathered_wood_decking'
          ? 0.8
          : key === 'white_vertical_beadboard'
            ? 0.85
            : 1.0;
    applyWorldUVs(geo, w, h, d, tile);
  }
  const mesh = new THREE.Mesh(geo, mat(matKey));
  mesh.position.set(x, y, z);
  mesh.castShadow = cast;
  mesh.receiveShadow = receive;
  parent.add(mesh);
  return mesh;
}

export function addWorldBox(parent, w, h, d, x, y, z, matKey, tileSize = 1.0, cast = true) {
  const geo = new THREE.BoxGeometry(w, h, d);
  applyWorldUVs(geo, w, h, d, tileSize);
  const mesh = new THREE.Mesh(geo, mat(matKey));
  mesh.position.set(x, y, z);
  mesh.castShadow = cast;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

export function addRounded(parent, w, h, d, x, y, z, matKey, radius = 0.03, cast = true, segs = 3) {
  const r = Math.min(radius, w * 0.45, h * 0.45, d * 0.45);
  const mesh = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, segs, r), mat(matKey));
  mesh.position.set(x, y, z);
  mesh.castShadow = cast;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

let contactShadowTex = null;
function getContactShadowTexture() {
  if (contactShadowTex) return contactShadowTex;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(
      size / 2,
      size / 2,
      size * 0.08,
      size / 2,
      size / 2,
      size * 0.49
    );
    grad.addColorStop(0, 'rgba(15, 18, 22, 0.42)');
    grad.addColorStop(0.55, 'rgba(15, 18, 22, 0.16)');
    grad.addColorStop(1, 'rgba(15, 18, 22, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  contactShadowTex = new THREE.CanvasTexture(canvas);
  return contactShadowTex;
}

export function addContactShadow(parent, x, y, z, w, d, opacity = 1.0) {
  const clamped = Math.round(Math.max(0, Math.min(1, opacity)) * 100) / 100;
  const shadowMat = getCachedBasicMaterial(0xffffff, {
    map: getContactShadowTexture(),
    opacity: clamped,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(w, d), shadowMat);
  plane.rotation.x = -Math.PI / 2;
  plane.position.set(x, y + 0.004, z);
  parent.add(plane);
  return plane;
}

export function buildFaucet(parent, x, y, z, rotY = 0, height = 0.22) {
  const g = new THREE.Group();
  const chrome = getMaterial('chrome');
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, height * 0.85, 0),
    new THREE.Vector3(0.02, height, 0),
    new THREE.Vector3(0.11, height * 0.96, 0),
    new THREE.Vector3(0.13, height * 0.72, 0)
  ]);
  const spout = new THREE.Mesh(new THREE.TubeGeometry(curve, 14, 0.011, 8, false), chrome);
  spout.castShadow = true;
  spout.receiveShadow = true;
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.025, 0.03, 12), chrome);
  base.position.y = 0.015;
  base.castShadow = true;
  base.receiveShadow = true;
  const lever = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.012, 0.065), chrome);
  lever.position.set(0, 0.055, 0.032);
  lever.castShadow = true;
  lever.receiveShadow = true;
  g.add(spout, base, lever);
  g.position.set(x, y, z);
  g.rotation.y = rotY;
  parent.add(g);
  return g;
}

export function buildBottleCluster(parent, x, y, z, width = 1.0, count = 8) {
  const g = new THREE.Group();
  const colors = [0x15803d, 0x92400e, 0xd97706, 0x1e293b];
  const n = Math.max(1, Math.min(50, Math.floor(count)));
  for (let i = 0; i < n; i++) {
    const bx = -width / 2 + 0.08 + (i / Math.max(1, n - 1)) * Math.max(0.02, width - 0.16);
    const bh = 0.16 + (i % 3) * 0.045;
    const bm = getCachedStandardMaterial(colors[i % colors.length], {
      roughness: 0.18,
      metalness: 0.12
    });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.028, bh, 10), bm);
    body.position.set(bx, bh / 2, i % 2 === 0 ? -0.02 : 0.02);
    body.receiveShadow = true;
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.016, 0.07, 8), bm);
    neck.position.set(bx, bh + 0.03, i % 2 === 0 ? -0.02 : 0.02);
    neck.receiveShadow = true;
    g.add(body, neck);
  }
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

export function buildFruitBowl(parent, x, y, z) {
  const g = new THREE.Group();
  const bowlProfile = [
    new THREE.Vector2(0.01, 0),
    new THREE.Vector2(0.06, 0),
    new THREE.Vector2(0.135, 0.065),
    new THREE.Vector2(0.125, 0.072),
    new THREE.Vector2(0.055, 0.015)
  ];
  const bowl = new THREE.Mesh(new THREE.LatheGeometry(bowlProfile, 16), getMaterial('dark_timber_plank'));
  bowl.castShadow = true;
  g.add(bowl);

  const fruits = [
    [0, 0.055, 0, 0xea580c],
    [0.055, 0.05, 0.025, 0xdc2626],
    [-0.05, 0.052, 0.03, 0x84cc16],
    [0.01, 0.05, -0.055, 0xfacc15],
    [-0.035, 0.09, -0.01, 0xf97316]
  ];
  fruits.forEach(([fx, fy, fz, col]) => {
    const fm = getCachedStandardMaterial(col, { roughness: 0.42 });
    const f = new THREE.Mesh(new THREE.SphereGeometry(0.034, 10, 10), fm);
    f.position.set(fx, fy, fz);
    g.add(f);
  });

  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

export function resolveCtx(fx, ctx = {}) {
  const preset = ctx.preset || 'current';
  const floorData = ctx.floorData || ctx.floorsById?.[fx.floor];
  const roomMap = ctx.roomMap || {};
  const room = roomMap[fx.roomId];
  const unitElev =
    ctx.unitElev ?? fx.unitElevation ?? room?.unitElevation ?? floorData?.elevation ?? 0;
  const unitCeil =
    ctx.unitCeil ?? fx.unitCeilingHeight ?? room?.unitCeilingHeight ?? floorData?.ceilingHeight ?? 2.75;
  const roomFloorOffset = room?.floorOffset || 0;
  const roomBaseY = ctx.roomBaseY ?? unitElev + roomFloorOffset;
  const baseY =
    ctx.baseY ??
    (fx.anchorY === 'ceiling' ? unitElev + unitCeil : roomBaseY) + (fx.yOffset || 0);
  const [x, z] = fx.pos || [0, 0];
  const [w, hRaw, d] = fx.size || [0, 0, 0];
  const h = fx.heightMode === 'full_height' ? unitCeil - 0.004 : hRaw;
  const matKey = fx.materialByPreset?.[preset] || fx.material || 'white_plaster';
  const mats = fx.materials || {};
  const p = fx.params || {};
  const variant = fx.variant || p.variant || null;
  const rotY = fx.rotY ?? 0;

  return {
    preset,
    floorData,
    roomMap,
    room,
    unitElev,
    unitCeil,
    roomBaseY,
    baseY,
    x,
    z,
    w,
    h,
    hRaw,
    d,
    matKey,
    mats,
    p,
    variant,
    rotY
  };
}

export function isPlainObject(val) {
  return val !== null && typeof val === 'object' && !Array.isArray(val);
}

export function hasFiniteRange(v, min, max) {
  return typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
}

export function hasIntRange(v, min, max) {
  return Number.isInteger(v) && v >= min && v <= max;
}

export function isFiniteVec2(v, min = -500, max = 500) {
  return Array.isArray(v) && v.length === 2 && v.every(n => hasFiniteRange(n, min, max));
}

export function isFiniteVec3(v, min = -500, max = 500) {
  return Array.isArray(v) && v.length === 3 && v.every(n => hasFiniteRange(n, min, max));
}

export function validateBaseFixture(
  fx,
  { allowedVariants = null, requireSize = false, defaultVariant = null } = {}
) {
  const errors = [];
  if (!isPlainObject(fx)) {
    return ['Fixture must be an object'];
  }
  if (fx.pos !== undefined && !isFiniteVec2(fx.pos, -500, 500)) {
    errors.push('Invalid fixture pos');
  }
  if (requireSize && fx.size === undefined) {
    errors.push('Fixture requires size [w, h, d]');
  }
  if (fx.size !== undefined && !isFiniteVec3(fx.size, 0.001, 200)) {
    errors.push('Invalid fixture size');
  }
  if (fx.rotY !== undefined && !hasFiniteRange(fx.rotY, -100, 100)) {
    errors.push('Invalid fixture rotY');
  }
  if (fx.yOffset !== undefined && !hasFiniteRange(fx.yOffset, -50, 50)) {
    errors.push('Invalid fixture yOffset');
  }
  if (fx.material !== undefined && (typeof fx.material !== 'string' || !fx.material.trim())) {
    errors.push('Invalid fixture material');
  }
  if (fx.materials !== undefined) {
    if (!isPlainObject(fx.materials)) {
      errors.push('Invalid fixture materials');
    } else {
      for (const v of Object.values(fx.materials)) {
        if (typeof v !== 'string' || !v.trim()) {
          errors.push('Invalid fixture materials entry');
          break;
        }
      }
    }
  }
  if (fx.params !== undefined && !isPlainObject(fx.params)) {
    errors.push('Invalid fixture params');
  }
  const variant = fx.variant ?? fx.params?.variant ?? defaultVariant;
  if (variant !== null && variant !== undefined) {
    if (typeof variant !== 'string' || !variant.trim()) {
      errors.push('Invalid primitive variant');
    } else if (allowedVariants && !allowedVariants.has(variant)) {
      errors.push(`Unsupported primitive variant "${variant}"`);
    }
  }
  return errors;
}

export function resolveSvgHelpers(svgHelpers) {
  if (svgHelpers && typeof svgHelpers.escapeXml === 'function') {
    return svgHelpers;
  }
  const safeNum = (v, fallback = 0) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  };
  const safePosNum = (v, fallback = 0) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? n : fallback;
  };
  const sanitizeSvgAnchor = (val, fallback = 'middle') =>
    val === 'start' || val === 'middle' || val === 'end' ? val : fallback;
  const sanitizeSvgDash = (val, fallback = '4 3') => {
    if (typeof val !== 'string') return fallback;
    const trimmed = val.trim();
    return /^[\d.\s,]{1,40}$/.test(trimmed) ? trimmed : fallback;
  };
  const sanitizeSvgPaint = (val, fallback) => {
    if (typeof val !== 'string') return fallback;
    const trimmed = val.trim();
    if (
      /^(?:none|transparent|currentColor|#[0-9a-fA-F]{3,8}|[a-zA-Z]{3,20}|rgba?\(\s*\d{1,3}%?\s*,\s*\d{1,3}%?\s*,\s*\d{1,3}%?(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\))$/.test(
        trimmed
      )
    ) {
      return trimmed;
    }
    return fallback;
  };
  const escapeXml = str =>
    String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  return {
    safeNum,
    safePosNum,
    sanitizeSvgAnchor,
    sanitizeSvgDash,
    sanitizeSvgPaint,
    escapeXml
  };
}

export function getPlanRectParams(fx, fallbackFill = '#fff', fallbackStroke = '#475569') {
  const plan = fx.plan || {};
  const px = Number(plan.pos ? plan.pos[0] : fx.pos?.[0]) || 0;
  const pz = Number(plan.pos ? plan.pos[1] : fx.pos?.[1]) || 0;
  const pw = Math.max(0, Number(plan.size ? plan.size[0] : fx.size?.[0]) || 0);
  const pd = Math.max(0, Number(plan.size ? plan.size[1] : fx.size?.[2]) || 0);
  return {
    plan,
    px,
    pz,
    pw,
    pd,
    x0: px - pw / 2,
    z0: pz - pd / 2,
    fill: plan.fill ?? fallbackFill,
    stroke: plan.stroke ?? fallbackStroke,
    sw: Number(plan.strokeWidth ?? 1.1) || 1.1
  };
}

export function renderSimplePlanRect(fx, tx, ty, scale, svgHelpers, opts = {}) {
  const h = resolveSvgHelpers(svgHelpers);
  const { plan, px, pz, pw, pd, fill, stroke, sw } = getPlanRectParams(
    fx,
    opts.fill || '#fff',
    opts.stroke || '#475569'
  );
  const effW = pw > 0 ? pw : opts.defaultW || 0;
  const effD = pd > 0 ? pd : opts.defaultD || 0;
  if (effW <= 0 || effD <= 0) return null;
  const rx0 = px - effW / 2;
  const rz0 = pz - effD / 2;
  const sFill = h.sanitizeSvgPaint(fill, opts.fill || '#fff');
  const sStroke = h.sanitizeSvgPaint(stroke, opts.stroke || '#475569');
  const rxVal = Number(plan.rx !== undefined ? plan.rx : opts.rx || 0) || 0;
  const rxAttr = rxVal ? ` rx="${rxVal}"` : '';
  const dashAttr = plan.dash || opts.dash ? ` stroke-dasharray="${h.sanitizeSvgDash(plan.dash || opts.dash)}"` : '';
  const deg = fx.rotY ? Math.round((-fx.rotY * 180) / Math.PI) : 0;
  const rotAttr = deg ? ` transform="rotate(${deg} ${tx(px)} ${ty(pz)})"` : '';
  let out = `<g${rotAttr}>`;
  out += `<rect x="${tx(rx0)}" y="${ty(rz0)}" width="${effW * scale}" height="${effD * scale}"${rxAttr} fill="${sFill}" stroke="${sStroke}" stroke-width="${sw}"${dashAttr}/>`;
  if (plan.label || opts.label) {
    const fs = Number(plan.labelSize || opts.labelSize || 8.5) || 8.5;
    out += `<text x="${tx(px)}" y="${ty(pz) + fs * 0.36}" text-anchor="middle" font-size="${fs}" font-weight="700" fill="${sStroke}">${h.escapeXml(plan.label || opts.label)}</text>`;
  }
  out += '</g>';
  return out;
}

export function makeRotatedCollisionBox(x, z, w, d, rotY, fx, passable = false) {
  if (!fx?.floor || !Number.isFinite(x) || !Number.isFinite(z)) return null;
  if (!Number.isFinite(w) || !Number.isFinite(d) || w <= 0.01 || d <= 0.01) return null;
  const r = Number.isFinite(rotY) ? rotY : 0;
  const c = Math.abs(Math.cos(r));
  const s = Math.abs(Math.sin(r));
  const hw = (w * c + d * s) / 2;
  const hd = (w * s + d * c) / 2;
  return {
    x1: x - hw,
    z1: z - hd,
    x2: x + hw,
    z2: z + hd,
    floor: fx.floor,
    roomId: fx.roomId,
    unitId: fx.unitId || '1b',
    passable: Boolean(fx.passable ?? passable)
  };
}

export function makeBoundsCollisionBox(x1, z1, x2, z2, fx, passable = false) {
  if (!fx?.floor) return null;
  const minX = Math.min(x1, x2);
  const maxX = Math.max(x1, x2);
  const minZ = Math.min(z1, z2);
  const maxZ = Math.max(z1, z2);
  if (maxX - minX <= 0.01 || maxZ - minZ <= 0.01) return null;
  return {
    x1: minX,
    z1: minZ,
    x2: maxX,
    z2: maxZ,
    floor: fx.floor,
    roomId: fx.roomId,
    unitId: fx.unitId || '1b',
    passable: Boolean(fx.passable ?? passable)
  };
}
