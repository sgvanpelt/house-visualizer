import * as THREE from 'three';
import { getMaterial } from '../../materials/proceduralMaterials.js';
import { createInstancedGroup } from '../geometryBatcher.js';
import {
  addBox,
  hasFiniteRange,
  hasIntRange,
  isFiniteVec2,
  makeRotatedCollisionBox,
  renderSimplePlanRect,
  resolveCtx,
  resolveSvgHelpers,
  validateBaseFixture
} from './_shared.js';

export const kind = 'radiator';

const ALLOWED_VARIANTS = new Set([
  'ribbed_panel',
  'vertical_panel',
  'towel_ladder',
  'pipes',
  'pipe_group',
  'rad_box'
]);

export const schema = {
  kind,
  variants: [...ALLOWED_VARIANTS]
};

export function validate(fx) {
  const errors = validateBaseFixture(fx, { allowedVariants: ALLOWED_VARIANTS });
  const p = fx?.params || {};
  if (p.positionsZ !== undefined) {
    if (
      !Array.isArray(p.positionsZ) ||
      p.positionsZ.length > 100 ||
      !p.positionsZ.every(n => hasFiniteRange(n, -500, 500))
    ) {
      errors.push('Invalid radiator positionsZ');
    }
  }
  if (p.positionsX !== undefined) {
    if (
      !Array.isArray(p.positionsX) ||
      p.positionsX.length > 100 ||
      !p.positionsX.every(n => hasFiniteRange(n, -500, 500))
    ) {
      errors.push('Invalid radiator positionsX');
    }
  }
  if (p.thickness !== undefined && !hasFiniteRange(p.thickness, 0.004, 1.0)) {
    errors.push('Invalid radiator thickness');
  }
  if (p.rungs !== undefined && !hasIntRange(p.rungs, 1, 50)) {
    errors.push('Invalid towel_ladder rungs count');
  }
  if (p.pipeOffset !== undefined && !isFiniteVec2(p.pipeOffset, -50, 50)) {
    errors.push('Invalid radiator pipeOffset');
  }
  return { errors };
}

export function build3D(fx, ctx = {}) {
  const { unitCeil, baseY, x, z, w, h, d, matKey, mats, p, variant, rotY } = resolveCtx(fx, ctx);
  const g = new THREE.Group();
  const v = variant || 'ribbed_panel';
  const bodyMat = mats.body || matKey || 'white_trim';
  const finMatKey = mats.fins || 'zinc_metal';
  const pipeMatKey = mats.pipes || 'chrome';

  if (v === 'pipes' || v === 'pipe_group') {
    const pipeH = fx.heightMode === 'full_height' ? unitCeil : h || unitCeil;
    const t = p.thickness ?? 0.03;
    const zs = Array.isArray(p.positionsZ) ? p.positionsZ.slice(0, 100) : null;
    const xs = Array.isArray(p.positionsX) ? p.positionsX.slice(0, 100) : null;
    if (zs && zs.length > 1) {
      const matrices = zs.map(pz => new THREE.Matrix4().makeTranslation(0, pipeH / 2, pz - z));
      g.add(
        createInstancedGroup(new THREE.BoxGeometry(t, pipeH, t), getMaterial(bodyMat), matrices, {
          castShadow: false,
          receiveShadow: true,
          name: `pipe_group_${fx.id || 'pipes'}`
        })
      );
    } else if (xs && xs.length > 1) {
      const matrices = xs.map(px => new THREE.Matrix4().makeTranslation(px - x, pipeH / 2, 0));
      g.add(
        createInstancedGroup(new THREE.BoxGeometry(t, pipeH, t), getMaterial(bodyMat), matrices, {
          castShadow: false,
          receiveShadow: true,
          name: `pipe_group_${fx.id || 'pipes'}`
        })
      );
    } else {
      const list = zs || [z];
      for (const pz of list) {
        addBox(g, t, pipeH, t, 0, pipeH / 2, pz - z, bodyMat, false);
      }
    }
    if (Array.isArray(p.clipsY)) {
      for (const cy of p.clipsY.slice(0, 20)) {
        addBox(g, t * 1.4, 0.018, (d || 0.09) + 0.01, 0, cy, 0, bodyMat, false);
      }
    }
    g.position.set(x, baseY, z);
    if (rotY) g.rotation.y = rotY;
    return { group: g };
  }

  if (v === 'towel_ladder') {
    const rw = w || 0.54;
    const rh = h || 1.56;
    const rd = d || 0.06;
    const railMat = mats.rail || bodyMat || 'ceramic_white';
    const horizAlongX = rw >= rd;
    const span = horizAlongX ? rw : rd;
    const rungCount = p.rungs ?? Math.max(6, Math.min(24, Math.round(rh / 0.11)));

    // Two vertical side manifolds
    if (horizAlongX) {
      addBox(g, 0.032, rh, 0.032, -span / 2 + 0.02, rh / 2, 0, railMat, true);
      addBox(g, 0.032, rh, 0.032, span / 2 - 0.02, rh / 2, 0, railMat, true);
    } else {
      addBox(g, 0.032, rh, 0.032, 0, rh / 2, -span / 2 + 0.02, railMat, true);
      addBox(g, 0.032, rh, 0.032, 0, rh / 2, span / 2 - 0.02, railMat, true);
    }

    const rungMatrices = [];
    for (let i = 0; i < rungCount; i++) {
      const ry = 0.08 + (i / Math.max(1, rungCount - 1)) * (rh - 0.16);
      rungMatrices.push(new THREE.Matrix4().makeTranslation(0, ry, 0));
    }
    if (rungMatrices.length > 0) {
      const rungGeo = horizAlongX
        ? new THREE.BoxGeometry(span - 0.04, 0.02, 0.022)
        : new THREE.BoxGeometry(0.022, 0.02, span - 0.04);
      g.add(
        createInstancedGroup(rungGeo, getMaterial(railMat), rungMatrices, {
          castShadow: false,
          receiveShadow: true,
          name: `towel_ladder_rungs_${fx.id || 'rad'}`
        })
      );
    }

    g.position.set(x, baseY, z);
    if (rotY) g.rotation.y = rotY;
    return { group: g };
  }

  if (v === 'rad_box') {
    addBox(g, w || 0.28, h || 0.64, d || 1.2, 0, (h || 0.64) / 2, 0, bodyMat, true);
    g.position.set(x, baseY, z);
    if (rotY) g.rotation.y = rotY;
    return { group: g };
  }

  // ribbed_panel or vertical_panel
  const rw = w || 1.16;
  const rh = h || (v === 'vertical_panel' ? 0.78 : 0.48);
  const rd = d || 0.072;
  const alongX = rw >= rd;
  const span = alongX ? rw : rd;
  const depth = alongX ? rd : rw;

  addBox(g, rw, rh, rd, 0, rh / 2, 0, bodyMat, true);
  addBox(g, rw + 0.008, 0.022, rd + 0.008, 0, rh, 0, finMatKey, false);

  const finStep = p.finStep ?? 0.052;
  const finMatrices = [];
  for (let off = -span / 2 + 0.045; off <= span / 2 - 0.035; off += finStep) {
    if (finMatrices.length >= 120) break;
    finMatrices.push(
      new THREE.Matrix4().makeTranslation(alongX ? off : 0, rh / 2, alongX ? 0 : off)
    );
  }
  if (finMatrices.length > 0) {
    const finGeo = alongX
      ? new THREE.BoxGeometry(0.008, rh - 0.04, depth + 0.004)
      : new THREE.BoxGeometry(depth + 0.004, rh - 0.04, 0.008);
    g.add(
      createInstancedGroup(finGeo, getMaterial(finMatKey), finMatrices, {
        castShadow: false,
        receiveShadow: true,
        name: `radiator_fins_${fx.id || 'panel'}`
      })
    );
  }

  if (p.hasMeter) {
    const meterZ = alongX ? -depth / 2 - 0.01 : 0;
    const meterX = alongX ? (p.meterOffset ?? 0.24) : -depth / 2 - 0.01;
    addBox(g, 0.075, 0.15, 0.024, meterX, rh * 0.5, meterZ, 'white_plaster', false);
  }

  if (p.hasPipes) {
    const [ox, oz] = p.pipeOffset || (alongX ? [span / 2 + 0.05, 0] : [0, span / 2 + 0.05]);
    const p1 = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, rh + 0.06, 10), getMaterial('white_trim'));
    p1.position.set(ox, (rh + 0.06) / 2 - baseY * 0, oz);
    p1.receiveShadow = true;
    const p2 = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, rh + 0.14, 10), getMaterial(pipeMatKey));
    p2.position.set(alongX ? ox + 0.04 : ox, (rh + 0.14) / 2, alongX ? oz : oz - 0.04);
    p2.receiveShadow = true;
    const valve = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.055, 10), getMaterial('white_trim'));
    valve.rotation.x = Math.PI / 2;
    valve.position.set(ox - (alongX ? 0.02 : 0.01), rh + 0.02, oz - (alongX ? 0 : 0.04));
    g.add(p1, p2, valve);
  }

  g.position.set(x, baseY, z);
  if (rotY) g.rotation.y = rotY;
  return { group: g };
}

export function render2D(fx, tx, ty, scale, svgHelpers) {
  if (fx.plan?.show === 'none') return null;
  const v = fx.variant || fx.params?.variant || 'ribbed_panel';
  if (v === 'pipes' || v === 'pipe_group') {
    if (!fx.plan?.show) return null;
    return renderSimplePlanRect(fx, tx, ty, scale, svgHelpers, {
      fill: '#e2e8f0',
      stroke: '#64748b',
      defaultW: 0.08,
      defaultD: 0.08
    });
  }
  const h = resolveSvgHelpers(svgHelpers);
  const [px, pz] = fx.pos || [0, 0];
  const rw = fx.size?.[0] || 0.55;
  const rd = fx.size?.[2] || 0.08;
  const fill = h.sanitizeSvgPaint(fx.plan?.fill, '#f8fafc');
  const stroke = h.sanitizeSvgPaint(fx.plan?.stroke, '#475569');
  const x0 = px - rw / 2;
  const z0 = pz - rd / 2;
  const deg = fx.rotY ? Math.round((-fx.rotY * 180) / Math.PI) : 0;
  const rotAttr = deg ? ` transform="rotate(${deg} ${tx(px)} ${ty(pz)})"` : '';
  let out = `<g${rotAttr}><rect x="${tx(x0)}" y="${ty(z0)}" width="${rw * scale}" height="${rd * scale}" fill="${fill}" stroke="${stroke}" stroke-width="1"/>`;
  if (rw >= rd) {
    const steps = Math.max(3, Math.min(16, Math.round(rw / 0.1)));
    for (let i = 1; i < steps; i++) {
      const lx = tx(x0 + (i / steps) * rw);
      out += `<line x1="${lx}" y1="${ty(z0)}" x2="${lx}" y2="${ty(z0 + rd)}" stroke="${stroke}" stroke-width="0.7"/>`;
    }
  } else {
    const steps = Math.max(3, Math.min(16, Math.round(rd / 0.1)));
    for (let i = 1; i < steps; i++) {
      const ly = ty(z0 + (i / steps) * rd);
      out += `<line x1="${tx(x0)}" y1="${ly}" x2="${tx(x0 + rw)}" y2="${ly}" stroke="${stroke}" stroke-width="0.7"/>`;
    }
  }
  out += '</g>';
  return out;
}

export function getCollisionBoxes(fx) {
  if (fx.collision === false) return [];
  const v = fx.variant || fx.params?.variant || 'ribbed_panel';
  const [x, z] = fx.pos || [0, 0];
  const [w, , d] = fx.size || [0, 0, 0];
  if (v === 'rad_box' && w > 0.15 && d > 0.15) {
    const box = makeRotatedCollisionBox(x, z, w, d, fx.rotY ?? 0, fx, false);
    return box ? [box] : [];
  }
  if (fx.collision === true && w > 0 && d > 0) {
    const box = makeRotatedCollisionBox(x, z, w, d, fx.rotY ?? 0, fx, false);
    return box ? [box] : [];
  }
  return [];
}
