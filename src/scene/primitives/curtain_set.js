import * as THREE from 'three';
import { getCachedStandardMaterial, getMaterial } from '../../materials/proceduralMaterials.js';
import { createInstancedGroup } from '../geometryBatcher.js';
import {
  addBox,
  addWorldBox,
  hasFiniteRange,
  hasIntRange,
  renderSimplePlanRect,
  resolveCtx,
  resolveSvgHelpers,
  validateBaseFixture
} from './_shared.js';

export const kind = 'curtain_set';

const ALLOWED_VARIANTS = new Set([
  'gathered_drapes',
  'pelmet_only',
  'pelmet_drapes',
  'roller_blind',
  'venetian_blind',
  'string_curtain',
  'pvc_strip_curtain',
  'living_1c_wall_details',
  'verk_302_details'
]);

export const schema = {
  kind,
  variants: [...ALLOWED_VARIANTS]
};

export function validate(fx) {
  const errors = validateBaseFixture(fx, { allowedVariants: ALLOWED_VARIANTS });
  const p = fx?.params || {};
  if (p.pleats !== undefined && !hasIntRange(p.pleats, 1, 60)) {
    errors.push('Invalid curtain_set pleats count');
  }
  if (p.slatStep !== undefined && !hasFiniteRange(p.slatStep, 0.02, 1.0)) {
    errors.push('Invalid curtain_set slatStep');
  }
  if (p.dropHeight !== undefined && !hasFiniteRange(p.dropHeight, 0.05, 10.0)) {
    errors.push('Invalid curtain_set dropHeight');
  }
  return { errors };
}

function buildLiving1cWallDetailsGroup(g, x, y, z) {
  const darkWood = getMaterial('dark_espresso_wood');
  const trim = getMaterial('white_trim');

  const pelmetLen = 2.235;
  const pelmetCz = -1.4925;
  addBox(g, 0.024, 0.21, pelmetLen, 0.17, 2.545, pelmetCz, darkWood, true);
  addBox(g, 0.18, 0.022, pelmetLen, 0.09, 2.64, pelmetCz, darkWood, false);
  addBox(g, 0.18, 0.21, 0.024, 0.09, 2.545, -0.387, darkWood, true);

  const beadKey = 'white_vertical_beadboard';
  addWorldBox(g, 0.008, 2.64, 0.28, 0.004, 1.32, 0.54, beadKey, 0.85, false);
  addWorldBox(g, 0.008, 2.64, 0.93, 0.004, 1.32, 2.145, beadKey, 0.85, false);
  addWorldBox(g, 0.008, 0.21, 1.0, 0.004, 2.54, 1.18, beadKey, 0.85, false);

  [0.335, 0.388].forEach((pz, idx) => {
    const mainPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 2.52, 10), trim);
    mainPipe.position.set(0.026, 1.26, pz);
    mainPipe.receiveShadow = true;
    g.add(mainPipe);
    const topJog = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.075, 10), trim);
    topJog.rotation.x = Math.PI / 2;
    topJog.position.set(0.026, 2.52, pz + (idx === 0 ? 0.025 : 0.032));
    topJog.receiveShadow = true;
    const upperPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.16, 10), trim);
    upperPipe.position.set(0.026, 2.59, pz + (idx === 0 ? 0.055 : 0.062));
    upperPipe.receiveShadow = true;
    g.add(topJog, upperPipe);
  });
  [0.62, 1.45, 2.24].forEach(cy => {
    addBox(g, 0.03, 0.018, 0.095, 0.018, cy, 0.362, trim, false);
  });

  g.position.set(x, y, z);
}

function buildVerk302DetailsGroup(g, x, y, z) {
  const whiteTrim = getMaterial('white_trim');
  const darkMetal = getMaterial('dark_metal');
  const woodRack = getMaterial('dark_wood_laminate');
  const brass = getMaterial('gold_frame');
  const grooveMat = getCachedStandardMaterial(0xcbd5e1, { roughness: 0.7 });

  const dx = 0.56;
  const dy = 2.2;
  const slopeLen = Math.hypot(dx, dy);
  const slopeAng = Math.atan2(dx, dy);
  const slopePanel = new THREE.Group();
  slopePanel.position.set(0.5, 1.65, 0);
  slopePanel.rotation.z = slopeAng;
  addBox(slopePanel, 0.05, slopeLen, 1.02, 0, 0, 0, whiteTrim, true);
  for (let pz = -0.44; pz <= 0.44; pz += 0.11) {
    addBox(slopePanel, 0.008, slopeLen - 0.04, 0.008, -0.026, 0, pz, grooveMat, false);
  }
  g.add(slopePanel);

  const rackX = 0.52;
  addBox(g, 0.036, 0.08, 0.58, rackX, 1.45, 0.02, woodRack, true);
  [-0.18, 0.02, 0.22].forEach(hz => {
    addBox(g, 0.035, 0.038, 0.018, rackX - 0.026, 1.44, hz, brass, false);
  });

  addBox(g, 0.25, 0.44, 0.25, 0.62, 0.22, 0.16, darkMetal, true);

  addBox(g, 1.56, 0.035, 0.028, -0.05, 2.72, -0.47, darkMetal, false);
  addBox(g, 0.028, 0.035, 0.96, -0.78, 2.72, 0, darkMetal, false);
  addBox(g, 1.56, 0.035, 0.028, -0.05, 2.72, 0.47, darkMetal, false);

  addBox(g, 0.06, 0.08, 0.08, -0.76, 2.46, -0.4, whiteTrim, false);
  const globe = new THREE.Mesh(new THREE.SphereGeometry(0.075, 14, 10), getMaterial('frosted_glass'));
  globe.position.set(-0.69, 2.46, -0.4);
  g.add(globe);

  addBox(g, 0.032, 0.11, 0.075, -0.76, 1.15, -0.44, whiteTrim, false);
  addBox(g, 0.018, 1.12, 0.024, -0.77, 0.56, -0.44, whiteTrim, false);
  addBox(g, 0.07, 0.07, 0.022, -0.6, 1.08, -0.46, whiteTrim, false);

  g.position.set(x, y, z);
}

export function build3D(fx, ctx = {}) {
  const { baseY, x, z, w, h, d, matKey, mats, p, variant, rotY } = resolveCtx(fx, ctx);
  const g = new THREE.Group();
  const v = variant || 'gathered_drapes';

  if (v === 'living_1c_wall_details') {
    buildLiving1cWallDetailsGroup(g, x, baseY, z);
    return { group: g };
  }
  if (v === 'verk_302_details') {
    buildVerk302DetailsGroup(g, x, baseY, z);
    return { group: g };
  }

  const cw = w || 1.2;
  const ch = h || 1.9;
  const cd = d || 0.14;
  const fabricMat = mats.fabric || matKey || 'curtain_fabric';
  const rodMat = mats.rod || 'dark_metal';
  const pelmetMat = mats.pelmet || 'white_trim';

  if (v === 'pelmet_only' || v === 'pelmet_drapes') {
    const pelH = p.pelmetHeight ?? 0.145;
    addBox(g, cw, pelH, 0.024, 0, ch - pelH / 2, cd / 2, pelmetMat, false);
    addBox(g, cw, 0.022, cd, 0, ch - 0.011, 0, pelmetMat, false);
  }

  if (v === 'gathered_drapes' || v === 'pelmet_drapes') {
    if (p.hasRod === true || (v === 'gathered_drapes' && p.hasRod !== false)) {
      const rod = new THREE.Mesh(
        new THREE.CylinderGeometry(0.01, 0.01, cw, 10),
        getMaterial(rodMat)
      );
      rod.rotation.z = Math.PI / 2;
      rod.position.set(0, ch, 0);
      g.add(rod);
    }

    const splitSides = Boolean(p.flanking);
    const dropH = p.dropHeight ?? (v === 'pelmet_drapes' ? ch - 0.08 : ch - 0.04);
    const foldMatrices = [];
    if (splitSides) {
      for (const sideCenter of [-cw / 2 + 0.14, cw / 2 - 0.14]) {
        for (const [idx, dx] of [-0.085, 0, 0.085].entries()) {
          foldMatrices.push(
            new THREE.Matrix4().makeTranslation(
              sideCenter + dx,
              dropH / 2,
              idx % 2 === 0 ? -0.012 : 0.01
            )
          );
        }
      }
    } else {
      const pleats = Math.max(2, Math.min(40, p.pleats ?? Math.round(cw / 0.11)));
      const slopeDrop = p.slopeTopDrop ?? 0; // positive = top drops lower toward +X (East)
      for (let i = 0; i < pleats; i++) {
        const t = pleats === 1 ? 0.5 : i / (pleats - 1);
        const px = -cw / 2 + 0.04 + t * Math.max(0.02, cw - 0.08);
        if (slopeDrop !== 0) {
          const localH = Math.max(0.2, dropH - (slopeDrop > 0 ? t * slopeDrop : (1 - t) * -slopeDrop));
          const m = new THREE.Matrix4();
          m.compose(
            new THREE.Vector3(px, localH / 2, i % 2 === 0 ? 0.012 : -0.01),
            new THREE.Quaternion(),
            new THREE.Vector3(1, localH / dropH, 1)
          );
          foldMatrices.push(m);
        } else {
          foldMatrices.push(
            new THREE.Matrix4().makeTranslation(px, dropH / 2, i % 2 === 0 ? 0.012 : -0.01)
          );
        }
      }
    }
    if (foldMatrices.length > 0) {
      const foldGeo = new THREE.CylinderGeometry(0.044, 0.048, dropH, 10);
      foldGeo.scale(1.0, 1.0, 0.65);
      g.add(
        createInstancedGroup(foldGeo, getMaterial(fabricMat), foldMatrices, {
          castShadow: true,
          receiveShadow: true,
          name: `curtain_pleats_${fx.id || 'drapes'}`
        })
      );
    }
  } else if (v === 'roller_blind') {
    const roller = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.022, cw, 14),
      getMaterial(pelmetMat)
    );
    roller.rotation.z = Math.PI / 2;
    roller.position.set(0, ch - 0.022, 0);
    const blindH = Math.max(0.15, p.dropHeight ?? ch - 0.06);
    addBox(g, cw - 0.06, blindH, 0.01, 0, ch - 0.04 - blindH / 2, 0, mats.blind || 'cream_roller_blind', false);
    addBox(g, cw - 0.058, 0.022, 0.016, 0, ch - 0.04 - blindH, 0, pelmetMat, false);
    g.add(roller);
  } else if (v === 'venetian_blind') {
    const step = p.slatStep ?? 0.09;
    const matrices = [];
    for (let sy = 0.06; sy < ch - 0.04 && matrices.length < 150; sy += step) {
      matrices.push(new THREE.Matrix4().makeTranslation(0, sy, 0));
    }
    if (matrices.length > 0) {
      g.add(
        createInstancedGroup(
          new THREE.BoxGeometry(cw - 0.04, 0.026, 0.028),
          getMaterial(mats.slats || 'black_blind'),
          matrices,
          { castShadow: false, receiveShadow: false, name: `venetian_slats_${fx.id || 'blind'}` }
        )
      );
    }
  } else if (v === 'string_curtain') {
    addBox(g, cw, 0.03, 0.03, 0, ch - 0.015, 0, rodMat, false);
    const matrices = [];
    for (let sx = -cw / 2 + 0.04; sx <= cw / 2 - 0.04 && matrices.length < 200; sx += 0.075) {
      matrices.push(new THREE.Matrix4().makeTranslation(sx, (ch - 0.04) / 2, 0));
    }
    if (matrices.length > 0) {
      g.add(
        createInstancedGroup(
          new THREE.BoxGeometry(0.012, ch - 0.04, 0.012),
          getMaterial(mats.strands || 'black_string'),
          matrices,
          { castShadow: false, receiveShadow: false, name: `string_curtain_${fx.id || 'str'}` }
        )
      );
    }
  } else if (v === 'pvc_strip_curtain') {
    addBox(g, cw, 0.045, 0.05, 0, ch - 0.022, 0, mats.rail || 'chrome', false);
    const count = Math.max(4, Math.min(200, Math.round(cw / 0.17)));
    const stripW = (cw - 0.02) / count;
    const stripH = Math.max(0.3, ch - 0.06);
    const matrices = [];
    for (let i = 0; i < count; i++) {
      const sx = -cw / 2 + 0.01 + (i + 0.5) * stripW;
      matrices.push(
        new THREE.Matrix4().makeTranslation(sx, stripH / 2, i % 2 === 0 ? -0.006 : 0.006)
      );
    }
    if (matrices.length > 0) {
      g.add(
        createInstancedGroup(
          new THREE.BoxGeometry(stripW * 1.12, stripH, 0.008),
          getMaterial(mats.pvc || 'pvc_clear'),
          matrices,
          { castShadow: false, receiveShadow: false, name: `pvc_strips_${fx.id || 'pvc'}` }
        )
      );
    }
  }

  g.position.set(x, baseY, z);
  if (rotY) g.rotation.y = rotY;
  return { group: g };
}

export function render2D(fx, tx, ty, scale, svgHelpers) {
  if (!fx.plan?.show || fx.plan.show === 'none') return null;
  const v = fx.variant || fx.params?.variant || 'gathered_drapes';
  if (v === 'pvc_strip_curtain' || v === 'string_curtain') {
    const h = resolveSvgHelpers(svgHelpers);
    const [px, pz] = fx.pos || [0, 0];
    const cw = fx.size?.[0] || 0.94;
    const x1 = px - cw / 2;
    const x2 = px + cw / 2;
    return `<line x1="${tx(x1)}" y1="${ty(pz)}" x2="${tx(x2)}" y2="${ty(pz)}" stroke="${h.sanitizeSvgPaint(fx.plan?.stroke, '#38bdf8')}" stroke-width="2.5" stroke-dasharray="4 3"/>`;
  }
  return renderSimplePlanRect(fx, tx, ty, scale, svgHelpers, {
    fill: '#f1f5f9',
    stroke: '#64748b',
    dash: '3 2',
    defaultW: fx.size?.[0] || 0.6,
    defaultD: fx.size?.[2] || 0.06
  });
}

export function getCollisionBoxes(fx) {
  void fx;
  return [];
}
