import * as THREE from 'three';
import { getMaterial } from '../../materials/proceduralMaterials.js';
import { createInstancedGroup } from '../geometryBatcher.js';
import {
  addBox,
  addContactShadow,
  addRounded,
  buildBottleCluster,
  hasFiniteRange,
  hasIntRange,
  makeRotatedCollisionBox,
  renderSimplePlanRect,
  resolveCtx,
  validateBaseFixture
} from './_shared.js';

export const kind = 'shelving_unit';

const ALLOWED_VARIANTS = new Set([
  'bookcase',
  'cubby_with_mirror',
  'wine_rack_grid',
  'bottle_shelf',
  'wall_shelf',
  'hallway_1a_wall_shelves',
  'twin_track',
  'tv_glass_stand'
]);

export const schema = {
  kind,
  variants: [...ALLOWED_VARIANTS]
};

export function validate(fx) {
  const errors = validateBaseFixture(fx, { allowedVariants: ALLOWED_VARIANTS });
  const p = fx?.params || {};
  if (p.bottleWidth !== undefined && !hasFiniteRange(p.bottleWidth, 0.1, 20)) {
    errors.push('Invalid shelving_unit bottleWidth');
  }
  if (p.bottleCount !== undefined && !hasIntRange(p.bottleCount, 0, 50)) {
    errors.push('Invalid shelving_unit bottleCount');
  }
  if (p.tvWidth !== undefined && !hasFiniteRange(p.tvWidth, 0.2, 5)) {
    errors.push('Invalid shelving_unit tvWidth');
  }
  if (p.shelves !== undefined && !hasIntRange(p.shelves, 1, 20)) {
    errors.push('Invalid shelving_unit shelves count');
  }
  return { errors };
}

function buildWineRackGridGroup(g, w, h, d) {
  const trim = getMaterial('white_trim');
  const cols = 4;
  const rows = 4;
  const t = 0.032;
  addBox(g, w, h, 0.02, 0, h / 2, -d / 2 + 0.01, 'white_plaster', false);
  for (let c = 0; c <= cols; c++) {
    const cx = -w / 2 + (c / cols) * w;
    addBox(g, t, h, d, cx, h / 2, 0, trim, true);
  }
  for (let r = 0; r <= rows; r++) {
    const ry = (r / rows) * h + (r === 0 ? 0.02 : 0);
    addBox(g, w, t, d, 0, Math.min(ry, h), 0, trim, true);
  }
  addBox(g, w * 0.85, 0.04, 0.04, 0, h * 0.42, -d / 2 + 0.06, 'led_warm', false);
  buildBottleCluster(g, 0, h + 0.016, 0, w - 0.14, 12);
  const darkGlass = getMaterial('dark_metal');
  for (let c = 0; c < cols; c++) {
    const cx = -w / 2 + ((c + 0.5) / cols) * w;
    const b1 = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.24, 8), darkGlass);
    b1.rotation.x = Math.PI / 2;
    b1.position.set(cx - 0.06, h * 0.62, 0);
    const b2 = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.24, 8), darkGlass);
    b2.rotation.x = Math.PI / 2;
    b2.position.set(cx + 0.06, h * 0.86, 0);
    g.add(b1, b2);
  }
  addContactShadow(g, 0, 0, 0.04, w + 0.16, d + 0.22, 0.78);
}

function buildTvGlassStandGroup(g, tvW) {
  const chrome = getMaterial('chrome');
  const glassMat = getMaterial('glass');
  const sw = tvW + 0.06;
  [0.12, 0.34, 0.56].forEach(sy => {
    addBox(g, 0.42, 0.018, sw, 0, sy, 0, glassMat, false);
  });
  [
    [-0.17, -sw / 2 + 0.06],
    [0.17, -sw / 2 + 0.06],
    [-0.17, sw / 2 - 0.06],
    [0.17, sw / 2 - 0.06]
  ].forEach(([px, pz]) => {
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.56, 10), chrome);
    col.position.set(px, 0.28, pz);
    g.add(col);
  });
  addBox(g, 0.24, 0.18, 0.65, 0.02, 0.22, -0.1, 'sofa_charcoal', false);
  addBox(g, 0.04, 0.78, tvW, -0.02, 1.0, 0, 'dark_metal', true);
  addBox(g, 0.014, 0.73, tvW - 0.05, 0.004, 1.0, 0, 'tv_screen_dark', false);
  addBox(g, 0.22, 0.05, 0.24, -0.02, 0.59, 0, 'dark_metal', false);
  addContactShadow(g, 0, 0, 0, 0.58, sw + 0.16, 0.7);
}

export function build3D(fx, ctx = {}) {
  const { baseY, x, z, w, h, d, matKey, mats, p, variant, rotY } = resolveCtx(fx, ctx);
  const g = new THREE.Group();
  const v = variant || 'bookcase';

  if (v === 'cubby_with_mirror') {
    const frameMat = mats.frame || 'white_trim';
    const basketMat = mats.basket || 'wicker';
    const mirrorFrameMat = mats.mirrorFrame || 'gold_frame';
    const mirrorMat = mats.mirror || 'chrome';
    addBox(g, w, h, d, 0, h / 2 + 0.002, 0, frameMat);
    addBox(g, 0.28, 0.28, 0.3, -0.17, 0.2, -0.04, basketMat);
    addBox(g, 0.28, 0.28, 0.3, 0.17, 0.2, -0.04, basketMat);
    addBox(g, 0.28, 0.28, 0.3, -0.17, 0.52, -0.04, basketMat);
    addBox(g, 0.28, 0.28, 0.3, 0.17, 0.52, -0.04, basketMat);
    addBox(g, 0.62, 0.86, 0.04, 0, 1.48, 0.17, mirrorFrameMat);
    addBox(g, 0.52, 0.76, 0.05, 0, 1.48, 0.16, mirrorMat);
  } else if (v === 'wine_rack_grid') {
    buildWineRackGridGroup(g, w || 1.65, h || 1.62, d || 0.36);
  } else if (v === 'bottle_shelf') {
    addBox(g, w || 1.15, h || 0.04, d || 0.22, 0, (h || 0.04) / 2, 0, matKey, false);
    buildBottleCluster(g, 0, h || 0.04, 0, p.bottleWidth ?? (w || 1.15) - 0.12, p.bottleCount ?? 8);
  } else if (v === 'hallway_1a_wall_shelves' || v === 'twin_track') {
    const metal = getMaterial(mats.track || 'dark_metal');
    const wood = getMaterial(mats.shelf || 'beech_wood');
    [-0.54, 0.54].forEach(rz => {
      addBox(g, 0.022, 1.88, 0.03, 0.015, 1.12, rz, metal, false);
    });
    (p.shelfHeights || [0.24, 0.54, 0.9, 1.88]).forEach(sy => {
      addBox(g, 0.28, 0.026, 1.38, 0.15, sy, 0, wood, true);
      [-0.54, 0.54].forEach(rz => {
        addBox(g, 0.26, 0.024, 0.022, 0.14, sy - 0.024, rz, metal, false);
      });
    });
  } else if (v === 'tv_glass_stand') {
    buildTvGlassStandGroup(g, p.tvWidth ?? d ?? 1.36);
  } else if (v === 'wall_shelf') {
    addBox(g, w || 0.9, h || 0.035, d || 0.22, 0, (h || 0.035) / 2, 0, matKey, true);
  } else {
    // bookcase
    const bw = w || 0.78;
    const bh = h || 1.78;
    const bd = d || 0.34;
    const frameMat = getMaterial(mats.frame || matKey || 'dark_metal');
    addRounded(g, 0.026, bh, bd, -bw / 2 + 0.013, bh / 2, 0, frameMat, 0.008);
    addRounded(g, 0.026, bh, bd, bw / 2 - 0.013, bh / 2, 0, frameMat, 0.008);
    const shelfCount = p.shelves ?? Math.max(3, Math.min(8, Math.round(bh / 0.36)));
    const matrices = [];
    for (let i = 0; i < shelfCount; i++) {
      const sy = 0.04 + (i / Math.max(1, shelfCount - 1)) * (bh - 0.06);
      matrices.push(new THREE.Matrix4().makeTranslation(0, sy, 0));
    }
    if (matrices.length > 0) {
      g.add(
        createInstancedGroup(
          new THREE.BoxGeometry(bw - 0.03, 0.026, bd - 0.01),
          getMaterial(mats.shelf || matKey || 'dark_metal'),
          matrices,
          { castShadow: true, receiveShadow: true, name: `bookcase_shelves_${fx.id || 'bc'}` }
        )
      );
    }
  }

  g.position.set(x, baseY, z);
  if (rotY && v !== 'wine_rack_grid' && v !== 'tv_glass_stand') {
    g.rotation.y = rotY;
  } else if (rotY) {
    g.rotation.y = rotY;
  }
  return { group: g };
}

export function render2D(fx, tx, ty, scale, svgHelpers) {
  if (fx.plan?.show === 'none') return null;
  const v = fx.variant || fx.params?.variant || 'bookcase';
  if ((v === 'bottle_shelf' || v === 'wall_shelf') && !fx.plan?.show) {
    return null;
  }
  return renderSimplePlanRect(fx, tx, ty, scale, svgHelpers, {
    fill: '#f1f5f9',
    stroke: '#475569',
    defaultW: fx.size?.[0] || 0.4,
    defaultD: fx.size?.[2] || 0.8
  });
}

export function getCollisionBoxes(fx) {
  if (fx.collision === false) return [];
  const v = fx.variant || fx.params?.variant || 'bookcase';
  if (v === 'bottle_shelf' || v === 'wall_shelf') return [];
  if (v === 'hallway_1a_wall_shelves' || v === 'twin_track') return [];
  const [x, z] = fx.pos || [0, 0];
  const [w, , d] = fx.size || [0, 0, 0];
  const ew = w || (v === 'tv_glass_stand' ? 0.44 : 0.4);
  const ed = d || (v === 'tv_glass_stand' ? 1.42 : 0.8);
  const box = makeRotatedCollisionBox(x, z, ew, ed, fx.rotY ?? 0, fx, false);
  return box ? [box] : [];
}
