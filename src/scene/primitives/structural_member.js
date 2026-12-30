import * as THREE from 'three';
import { getMaterial } from '../../materials/proceduralMaterials.js';
import { createInstancedGroup } from '../geometryBatcher.js';
import {
  addBox,
  hasFiniteRange,
  makeRotatedCollisionBox,
  renderSimplePlanRect,
  resolveCtx,
  resolveSvgHelpers,
  validateBaseFixture
} from './_shared.js';

export const kind = 'structural_member';

const ALLOWED_VARIANTS = new Set([
  'beam',
  'beam_array',
  'beam_grid',
  'rafter',
  'roof_rafter',
  'knee_brace',
  'truss_cheek',
  'column',
  'pier',
  'bulkhead',
  'passage_header',
  'trim_strip',
  'conduit',
  'molding',
  'sill_boxing',
  'plinth',
  'infill',
  'loft_hatch',
  'hallway_1a_ceiling',
  'living_1c_ceiling_details',
  'loft_1c_306_ceiling_details'
]);

export const schema = {
  kind,
  variants: [...ALLOWED_VARIANTS]
};

export function validate(fx) {
  const errors = validateBaseFixture(fx, { allowedVariants: ALLOWED_VARIANTS });
  const p = fx?.params || {};
  if (p.startZ !== undefined && !hasFiniteRange(p.startZ, -500, 500)) {
    errors.push('Invalid structural_member startZ');
  }
  if (p.endZ !== undefined && !hasFiniteRange(p.endZ, -500, 500)) {
    errors.push('Invalid structural_member endZ');
  }
  if (p.stepZ !== undefined && !hasFiniteRange(p.stepZ, 0.05, 50)) {
    errors.push('Invalid structural_member stepZ');
  }
  if (p.xStep !== undefined && !hasFiniteRange(p.xStep, 0.05, 50)) {
    errors.push('Invalid structural_member xStep');
  }
  if (p.zStep !== undefined && !hasFiniteRange(p.zStep, 0.05, 50)) {
    errors.push('Invalid structural_member zStep');
  }
  if (p.xLen !== undefined && !hasFiniteRange(p.xLen, 0.01, 200)) {
    errors.push('Invalid structural_member xLen');
  }
  if (p.zLen !== undefined && !hasFiniteRange(p.zLen, 0.01, 200)) {
    errors.push('Invalid structural_member zLen');
  }
  if (p.xStart !== undefined && !hasFiniteRange(p.xStart, -500, 500)) {
    errors.push('Invalid structural_member xStart');
  }
  if (p.xEnd !== undefined && !hasFiniteRange(p.xEnd, -500, 500)) {
    errors.push('Invalid structural_member xEnd');
  }
  if (p.zStart !== undefined && !hasFiniteRange(p.zStart, -500, 500)) {
    errors.push('Invalid structural_member zStart');
  }
  if (p.zEnd !== undefined && !hasFiniteRange(p.zEnd, -500, 500)) {
    errors.push('Invalid structural_member zEnd');
  }
  if (p.beamSize !== undefined && !hasFiniteRange(p.beamSize, 0.005, 5.0)) {
    errors.push('Invalid structural_member beamSize');
  }
  if (p.xCenterZ !== undefined && !hasFiniteRange(p.xCenterZ, -500, 500)) {
    errors.push('Invalid structural_member xCenterZ');
  }
  if (p.zCenterX !== undefined && !hasFiniteRange(p.zCenterX, -500, 500)) {
    errors.push('Invalid structural_member zCenterX');
  }
  if (p.rotZ !== undefined && !hasFiniteRange(p.rotZ, -Math.PI * 2, Math.PI * 2)) {
    errors.push('Invalid structural_member rotZ');
  }
  if (p.rotX !== undefined && !hasFiniteRange(p.rotX, -Math.PI * 2, Math.PI * 2)) {
    errors.push('Invalid structural_member rotX');
  }
  if (p.topWidth !== undefined && !hasFiniteRange(p.topWidth, 0.05, 10.0)) {
    errors.push('Invalid structural_member topWidth');
  }
  if (p.bottomWidth !== undefined && !hasFiniteRange(p.bottomWidth, 0.05, 10.0)) {
    errors.push('Invalid structural_member bottomWidth');
  }
  if (p.yBottom !== undefined && !hasFiniteRange(p.yBottom, -50, 50)) {
    errors.push('Invalid structural_member yBottom');
  }
  return { errors };
}

function buildHallway1aCeilingGroup(g) {
  const woodCeil = getMaterial('honey_wood_plank_ceiling');
  const whiteSlats = getMaterial('white_horizontal_shiplap');
  addBox(g, 2.47, 0.06, 1.75, 0, 0.03, 1.035, woodCeil, false);
  // Stop hallway ceiling strips at stairwell South edge (z=1.22 local -> -0.87 relative) so 2F stairs down stay open
  addBox(g, 0.8, 0.06, 1.03, -0.835, 0.03, -0.355, woodCeil, false);
  addBox(g, 0.79, 0.06, 1.03, -0.04, 0.03, -0.355, whiteSlats, false);
  const lamp = new THREE.Mesh(
    new THREE.CylinderGeometry(0.19, 0.19, 0.04, 24),
    getMaterial('led_warm')
  );
  lamp.position.set(-0.76, -0.015, -0.58);
  g.add(lamp);
}

function buildLiving1cCeilingDetailsGroup(g) {
  const darkWood = getMaterial('dark_espresso_wood');
  const brass = getMaterial('antique_brass');
  const lampGlass = getMaterial('led_warm');

  addBox(g, 0.055, 0.092, 5.1, 0.028, -0.046, 0, darkWood, false);
  addBox(g, 3.68, 0.1, 0.07, 1.84, -0.05, -2.575, darkWood, false);
  addBox(g, 3.06, 0.1, 0.07, 1.53, -0.05, 2.575, darkWood, false);

  const lampX = 1.45;
  const lampZ = -0.01;
  const baseRing = new THREE.Mesh(new THREE.CylinderGeometry(0.185, 0.175, 0.024, 24), brass);
  baseRing.position.set(lampX, -0.012, lampZ);
  const rimTorus = new THREE.Mesh(new THREE.TorusGeometry(0.168, 0.014, 10, 28), brass);
  rimTorus.rotation.x = Math.PI / 2;
  rimTorus.position.set(lampX, -0.026, lampZ);
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(0.155, 22, 12, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5),
    lampGlass
  );
  dome.scale.set(1, 0.48, 1);
  dome.position.set(lampX, -0.018, lampZ);
  g.add(baseRing, rimTorus, dome);
}

function buildLoft1c306CeilingDetailsGroup(g) {
  const ox = 3.1;
  const oz = 4.9;
  const lx = wx => wx - ox;
  const lz = wz => wz - oz;

  const slats = getMaterial('white_beveled_ceiling_slats');
  const alcoveTiles = getMaterial('alcove_ceiling_tiles');
  const whiteTrim = getMaterial('white_trim');
  const darkMetal = getMaterial('dark_metal');
  const lampGlow = getMaterial('led_warm');

  addBox(g, 5.12, 0.08, 2.44, lx(3.46), 0.04, lz(6.3), slats, false);
  addBox(g, 2.38, 0.08, 2.84, lx(2.07), 0.04, lz(3.66), alcoveTiles, false);
  addBox(g, 0.032, 0.022, 2.38, lx(3.88), -0.011, lz(6.3), whiteTrim, false);

  const mainRim = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.165, 0.028, 24), darkMetal);
  mainRim.position.set(lx(3.42), -0.014, lz(6.05));
  const mainDome = new THREE.Mesh(
    new THREE.SphereGeometry(0.148, 22, 12, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5),
    lampGlow
  );
  mainDome.scale.set(1, 0.52, 1);
  mainDome.position.set(lx(3.42), -0.02, lz(6.05));
  g.add(mainRim, mainDome);

  const smBase = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.016, 16), whiteTrim);
  smBase.position.set(lx(5.42), -0.008, lz(6.32));
  g.add(smBase);

  const alcDome = new THREE.Mesh(
    new THREE.SphereGeometry(0.115, 18, 10, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5),
    lampGlow
  );
  alcDome.scale.set(1, 0.55, 1);
  alcDome.position.set(lx(2.07), -0.01, lz(2.86));
  g.add(alcDome);
}

export function build3D(fx, ctx = {}) {
  const { unitElev, unitCeil, baseY, x, z, w, h, d, matKey, p, variant, rotY } = resolveCtx(fx, ctx);
  const g = new THREE.Group();
  const v = variant || 'beam';

  if (v === 'hallway_1a_ceiling') {
    buildHallway1aCeilingGroup(g);
    g.position.set(x, baseY, z);
    return { group: g };
  }
  if (v === 'living_1c_ceiling_details') {
    buildLiving1cCeilingDetailsGroup(g);
    g.position.set(x, baseY, z);
    return { group: g };
  }
  if (v === 'loft_1c_306_ceiling_details') {
    buildLoft1c306CeilingDetailsGroup(g);
    g.position.set(x, baseY, z);
    return { group: g };
  }

  if (v === 'beam_array') {
    const matrices = [];
    const step = Math.max(0.05, p.stepZ ?? 0.5);
    for (let bz = p.startZ; bz <= p.endZ + 1e-4 && matrices.length < 150; bz += step) {
      matrices.push(new THREE.Matrix4().makeTranslation(0, 0, bz - z));
    }
    if (matrices.length > 0) {
      g.add(
        createInstancedGroup(new THREE.BoxGeometry(w, h, d), getMaterial(matKey), matrices, {
          castShadow: false,
          receiveShadow: true,
          name: `beam_array_${fx.id || 'beams'}`
        })
      );
    }
    g.position.set(x, baseY, z);
    if (rotY) g.rotation.y = rotY;
    return { group: g };
  }

  if (v === 'beam_grid') {
    const bs = p.beamSize ?? 0.08;
    const mat = getMaterial(matKey);
    const xMatrices = [];
    const xStep = Math.max(0.05, p.xStep ?? 0.5);
    for (let bx = p.xStart; bx <= p.xEnd + 1e-4 && xMatrices.length < 150; bx += xStep) {
      xMatrices.push(new THREE.Matrix4().makeTranslation(bx - x, 0, (p.xCenterZ ?? z) - z));
    }
    if (xMatrices.length > 0) {
      g.add(
        createInstancedGroup(new THREE.BoxGeometry(bs, bs, p.xLen), mat, xMatrices, {
          castShadow: false,
          receiveShadow: true,
          name: `beam_grid_x_${fx.id || 'grid'}`
        })
      );
    }
    const zMatrices = [];
    const zStep = Math.max(0.05, p.zStep ?? 0.5);
    for (let bz = p.zStart; bz <= p.zEnd + 1e-4 && zMatrices.length < 150; bz += zStep) {
      zMatrices.push(new THREE.Matrix4().makeTranslation((p.zCenterX ?? x) - x, 0, bz - z));
    }
    if (zMatrices.length > 0) {
      g.add(
        createInstancedGroup(new THREE.BoxGeometry(p.zLen, bs, bs), mat, zMatrices, {
          castShadow: false,
          receiveShadow: true,
          name: `beam_grid_z_${fx.id || 'grid'}`
        })
      );
    }
    g.position.set(x, baseY, z);
    return { group: g };
  }

  if (v === 'passage_header') {
    const yBottom = p.yBottom ?? 2.04;
    const hdrH = Math.max(0.2, unitCeil - (yBottom + 0.004));
    addBox(g, w, hdrH, d, 0, hdrH / 2, 0, matKey, p.castShadow ?? false);
    g.position.set(x, unitElev + yBottom, z);
    if (rotY) g.rotation.y = rotY;
    return { group: g };
  }

  if (v === 'truss_cheek') {
    // Solid right-trapezoid roof truss cheek wall extruded along Z.
    // Right edge sits at +w/2 (East wall), bottom sits at y=0, top sits at y=h.
    // Slopes inward along the West face from (bottomWidth) at y=0 to (topWidth) at y=h.
    const ch = h || 1.32;
    const cd = d || 0.14;
    const botW = p.bottomWidth ?? 0.22;
    const topW = p.topWidth ?? w ?? 0.82;
    const rightX = Math.max(botW, topW) / 2;
    const shape = new THREE.Shape();
    shape.moveTo(rightX - botW, 0);
    shape.lineTo(rightX, 0);
    shape.lineTo(rightX, ch);
    shape.lineTo(rightX - topW, ch);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: cd, bevelEnabled: false });
    const mesh = new THREE.Mesh(geo, getMaterial(matKey));
    mesh.position.z = -cd / 2;
    mesh.castShadow = p.castShadow ?? false;
    mesh.receiveShadow = true;
    g.add(mesh);
    g.position.set(x, baseY, z);
    if (rotY) g.rotation.y = rotY;
    return { group: g };
  }

  if (v === 'rafter' || v === 'roof_rafter' || v === 'knee_brace') {
    const mesh = addBox(g, w, h, d, 0, 0, 0, matKey, p.castShadow ?? false);
    if (p.rotZ) mesh.rotation.z = p.rotZ;
    if (p.rotX) mesh.rotation.x = p.rotX;
    g.position.set(x, baseY, z);
    if (rotY) g.rotation.y = rotY;
    return { group: g };
  }

  // column / pier / bulkhead / trim_strip / conduit / molding / sill_boxing / plinth / infill / loft_hatch / beam
  const mh = h || 0.1;
  const isCentered = v === 'beam' || v === 'molding' || v === 'loft_hatch';
  const yCenter = isCentered && fx.anchorY === 'ceiling' ? 0 : mh / 2;
  const mesh = addBox(g, w || 0.1, mh, d || 0.1, 0, yCenter, 0, matKey, p.castShadow ?? true);
  if (p.rotZ) mesh.rotation.z = p.rotZ;
  if (p.rotX) mesh.rotation.x = p.rotX;
  g.position.set(x, baseY, z);
  if (rotY) g.rotation.y = rotY;
  return { group: g };
}

export function render2D(fx, tx, ty, scale, svgHelpers) {
  if (fx.plan?.show === 'none') return null;
  const v = fx.variant || fx.params?.variant || 'beam';
  if (v === 'loft_hatch' || fx.plan?.icon === 'dashed_hatch') {
    const h = resolveSvgHelpers(svgHelpers);
    const [px, pz] = fx.plan?.pos || fx.pos || [0, 0];
    const pw = fx.plan?.size?.[0] ?? fx.size?.[0] ?? 0.72;
    const pd = fx.plan?.size?.[1] ?? fx.size?.[2] ?? 0.72;
    const stroke = h.sanitizeSvgPaint(fx.plan?.stroke, '#475569');
    const dash = h.sanitizeSvgDash(fx.plan?.dash, '6 4');
    let out = `<rect x="${tx(px - pw / 2)}" y="${ty(pz - pd / 2)}" width="${pw * scale}" height="${pd * scale}" fill="none" stroke="${stroke}" stroke-width="1.5" stroke-dasharray="${dash}"/>`;
    if (fx.plan?.label) {
      out += `<text x="${tx(px)}" y="${ty(pz) + 3.5}" text-anchor="middle" font-size="10" font-weight="700" fill="#334155">${h.escapeXml(fx.plan.label)}</text>`;
    }
    return out;
  }
  if (fx.layer === 'ceilings' && !fx.plan?.show) return null;
  if (v === 'column' || v === 'pier' || v === 'infill' || fx.plan?.show) {
    return renderSimplePlanRect(fx, tx, ty, scale, svgHelpers, {
      fill: '#e2e8f0',
      stroke: '#334155',
      defaultW: fx.size?.[0] || 0.26,
      defaultD: fx.size?.[2] || 0.26
    });
  }
  return null;
}

export function getCollisionBoxes(fx) {
  if (fx.collision === false || fx.layer === 'ceilings') return [];
  const v = fx.variant || fx.params?.variant || 'beam';
  const blocking = new Set(['column', 'pier', 'infill', 'sill_boxing', 'bulkhead']);
  if (!blocking.has(v) && fx.collision !== true) return [];
  const [x, z] = fx.pos || [0, 0];
  const [w, h, d] = fx.size || [0, 0, 0];
  if (h !== undefined && h < 0.3 && fx.collision !== true) return [];
  const box = makeRotatedCollisionBox(x, z, w, d, fx.rotY ?? 0, fx, false);
  return box ? [box] : [];
}
