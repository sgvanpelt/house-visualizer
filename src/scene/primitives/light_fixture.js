import * as THREE from 'three';
import { getMaterial } from '../../materials/proceduralMaterials.js';
import { createInstancedGroup } from '../geometryBatcher.js';
import {
  addBox,
  hasFiniteRange,
  hasIntRange,
  makeRotatedCollisionBox,
  resolveCtx,
  resolveSvgHelpers,
  validateBaseFixture
} from './_shared.js';

export const kind = 'light_fixture';

const ALLOWED_VARIANTS = new Set([
  'flush_dome',
  'recessed_spot',
  'ceiling_fandelier',
  'ceiling_fan',
  'linear_pendant',
  'pendant',
  'arched_floor_lamp',
  'desk_lamp',
  'spotlights',
  'spot_rail',
  'street_lantern',
  'wall_sconce'
]);

export const schema = {
  kind,
  variants: [...ALLOWED_VARIANTS]
};

export function validate(fx) {
  const errors = validateBaseFixture(fx, { allowedVariants: ALLOWED_VARIANTS });
  const p = fx?.params || {};
  if (p.radius !== undefined && !hasFiniteRange(p.radius, 0.01, 5.0)) {
    errors.push('Invalid light_fixture radius');
  }
  if (p.length !== undefined && !hasFiniteRange(p.length, 0.05, 10.0)) {
    errors.push('Invalid light_fixture length');
  }
  if (p.drop !== undefined && !hasFiniteRange(p.drop, 0.02, 5.0)) {
    errors.push('Invalid light_fixture drop');
  }
  if (p.count !== undefined && !hasIntRange(p.count, 1, 20)) {
    errors.push('Invalid light_fixture count');
  }
  return { errors };
}

export function build3D(fx, ctx = {}) {
  const { baseY, x, z, w, h, d, matKey, mats, p, variant, rotY } = resolveCtx(fx, ctx);
  const g = new THREE.Group();
  const lights = [];
  const v = variant || 'flush_dome';

  if (v === 'ceiling_fandelier') {
    const radius = p.radius ?? 0.26;
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(radius, 0.032, 12, 28),
      getMaterial('ceramic_white')
    );
    ring.rotation.x = Math.PI / 2;
    ring.receiveShadow = true;
    const glow = new THREE.Mesh(
      new THREE.TorusGeometry(radius - 0.02, 0.014, 8, 28),
      getMaterial('led_warm')
    );
    glow.rotation.x = Math.PI / 2;
    glow.position.y = -0.02;
    const hub = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.05, 0.04, 12),
      getMaterial('ceramic_white')
    );
    hub.receiveShadow = true;
    g.add(ring, glow, hub);
    for (let i = 0; i < 5; i++) {
      const blade = new THREE.Mesh(
        new THREE.BoxGeometry(radius * 1.4, 0.012, 0.048),
        getMaterial('white_trim')
      );
      blade.rotation.y = (i / 5) * Math.PI;
      g.add(blade);
    }
    g.position.set(x, baseY - 0.06, z);
    return { group: g };
  }

  if (v === 'ceiling_fan') {
    const fw = w || 1.1;
    const fh = h || 0.2;
    const fd = d || 1.1;
    addBox(g, 0.06, fh, 0.06, 0, 0.1, 0, matKey, false);
    addBox(g, fw, 0.02, 0.14, 0, 0, 0, matKey, false);
    addBox(g, 0.14, 0.02, fd, 0, 0, 0, matKey, false);
  } else if (v === 'linear_pendant') {
    const length = p.length ?? 1.05;
    const drop = p.drop ?? 0.92;
    const chrome = getMaterial(mats.metal || 'chrome');
    addBox(g, 0.07, 0.03, 0.36, 0, -0.015, 0, chrome, false);
    [-0.14, 0.14].forEach(wz => {
      const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, drop, 6), chrome);
      wire.position.set(0, -drop / 2, wz);
      g.add(wire);
    });
    addBox(g, 0.05, 0.035, length, 0, -drop, 0, chrome, false);
    for (let i = 0; i < 4; i++) {
      const sz = -length / 2 + 0.15 + (i / 3) * (length - 0.3);
      const shade = new THREE.Mesh(
        new THREE.CylinderGeometry(0.042, 0.042, 0.12, 12),
        getMaterial('led_warm')
      );
      shade.position.set(0, -drop - 0.09, sz);
      g.add(shade);
    }
  } else if (v === 'pendant') {
    const drop = p.drop ?? 0.85;
    const dark = getMaterial(mats.metal || 'dark_metal');
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, drop, 6), dark);
    cord.position.set(0, -drop / 2, 0);
    const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.12, 0.2, 16), dark);
    bell.position.set(0, -drop, 0);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), getMaterial('led_warm'));
    bulb.position.set(0, -drop - 0.1, 0);
    g.add(cord, bell, bulb);
  } else if (v === 'arched_floor_lamp') {
    const metal = getMaterial('dark_metal');
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.035, 18), metal);
    base.position.y = 0.018;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.03, 0),
      new THREE.Vector3(0, 1.35, 0),
      new THREE.Vector3(0.08, 1.88, 0),
      new THREE.Vector3(0.38, 2.02, 0),
      new THREE.Vector3(0.62, 1.9, 0),
      new THREE.Vector3(0.66, 1.7, 0)
    ]);
    const arc = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.012, 8, false), metal);
    const shade = new THREE.Mesh(
      new THREE.CylinderGeometry(0.26, 0.26, 0.28, 24, 1, true),
      getMaterial('lamp_shade_taupe')
    );
    shade.position.set(0.66, 1.58, 0);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), getMaterial('led_warm'));
    bulb.position.set(0.66, 1.58, 0);
    g.add(base, arc, shade, bulb);
  } else if (v === 'desk_lamp') {
    const metal = getMaterial('dark_metal');
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.072, 0.02, 16), metal);
    base.position.y = 0.01;
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.009, 0.28, 8), metal);
    stem.position.set(-0.02, 0.15, 0);
    stem.rotation.z = -0.18;
    const shade = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.11, 16, 1, true), metal);
    shade.position.set(0.03, 0.26, 0);
    shade.rotation.z = 0.45;
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.028, 12, 10), getMaterial('led_warm'));
    bulb.position.set(0.04, 0.24, 0);
    g.add(base, stem, shade, bulb);
  } else if (v === 'spotlights' || v === 'spot_rail') {
    const rw = w || 0.08;
    const rh = h || 0.04;
    const rd = d || 0.72;
    const metalMat = mats.rail || matKey || 'chrome';
    addBox(g, rw, rh, rd, 0, -rh / 2, 0, metalMat, false);
    const count = p.count ?? 3;
    const span = Math.max(rw, rd);
    const alongX = rw >= rd;
    const matrices = [];
    for (let i = 0; i < count; i++) {
      const off = count === 1 ? 0 : -span * 0.36 + (i / (count - 1)) * (span * 0.72);
      matrices.push(
        new THREE.Matrix4().makeTranslation(alongX ? off : 0, -rh - 0.045, alongX ? 0 : off)
      );
    }
    if (matrices.length > 0) {
      g.add(
        createInstancedGroup(
          new THREE.CylinderGeometry(0.028, 0.032, 0.07, 12),
          getMaterial(metalMat),
          matrices,
          { castShadow: false, receiveShadow: false, name: `spotlights_${fx.id || 'rail'}` }
        )
      );
    }
  } else if (v === 'street_lantern') {
    const ironMat = getMaterial('dark_metal');
    const glassMat = getMaterial('led_warm');
    addBox(g, 0.36, 0.035, 0.035, 0.18, -0.32, 0, ironMat, true);
    const strut = addBox(g, 0.42, 0.028, 0.028, 0.16, -0.16, 0, ironMat, false);
    strut.rotation.z = 0.68;
    addBox(g, 0.04, 0.36, 0.04, 0.35, -0.24, 0, ironMat, false);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.095, 0.34, 4), glassMat);
    body.rotation.y = Math.PI / 4;
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.16, 4), ironMat);
    cap.position.y = 0.22;
    cap.rotation.y = Math.PI / 4;
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.03, 4), ironMat);
    collar.position.y = 0.15;
    collar.rotation.y = Math.PI / 4;
    g.add(body, cap, collar);
    if (p.emitLight) {
      const pl = new THREE.PointLight(0xffcf94, 1.3, 6.2, 1.7);
      pl.position.set(x - 0.08, baseY - 0.05, z);
      lights.push(pl);
    }
  } else if (v === 'wall_sconce') {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.24, 0.09), getMaterial('dark_metal'));
    const topGlow = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.016, 0.065), getMaterial('led_warm'));
    topGlow.position.y = 0.125;
    const botGlow = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.016, 0.065), getMaterial('led_warm'));
    botGlow.position.y = -0.125;
    g.add(body, topGlow, botGlow);
  } else if (v === 'recessed_spot') {
    const r = p.radius ?? 0.045;
    const bezel = new THREE.Mesh(
      new THREE.RingGeometry(r * 0.68, r, 24),
      getMaterial(mats.bezel || 'white_trim')
    );
    bezel.rotation.x = Math.PI / 2;
    bezel.position.y = -0.004;
    const glow = new THREE.Mesh(
      new THREE.CircleGeometry(r * 0.69, 20),
      getMaterial(mats.glow || 'led_warm')
    );
    glow.rotation.x = Math.PI / 2;
    glow.position.y = -0.003;
    g.add(bezel, glow);
    if (p.emitLight) {
      const pl = new THREE.PointLight(0xfff0d4, p.intensity ?? 1.0, p.distance ?? 4.5, 1.8);
      pl.position.set(x, baseY - 0.16, z);
      lights.push(pl);
    }
  } else {
    // flush_dome
    const r = p.radius ?? 0.15;
    const rim = new THREE.Mesh(
      new THREE.CylinderGeometry(r + 0.02, r + 0.01, 0.026, 22),
      getMaterial(mats.bezel || 'dark_metal')
    );
    rim.position.y = -0.013;
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(r, 20, 12, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5),
      getMaterial(mats.glow || 'led_warm')
    );
    dome.scale.set(1, 0.5, 1);
    dome.position.y = -0.018;
    g.add(rim, dome);
    if (p.emitLight) {
      const pl = new THREE.PointLight(0xffe6bd, p.intensity ?? 2.0, p.distance ?? 7.5, 1.6);
      pl.position.set(x, baseY - 0.2, z);
      lights.push(pl);
    }
  }

  g.position.set(x, baseY, z);
  if (rotY) g.rotation.y = rotY;
  return lights.length ? { group: g, lights } : { group: g };
}

export function render2D(fx, tx, ty, scale, svgHelpers) {
  if (fx.plan?.show === 'none') return null;
  const v = fx.variant || fx.params?.variant || 'flush_dome';
  if (v === 'arched_floor_lamp' && fx.plan?.show !== 'none') {
    const h = resolveSvgHelpers(svgHelpers);
    const [px, pz] = fx.plan?.pos || fx.pos || [0, 0];
    const r = (fx.plan?.radius ?? 0.24) * scale;
    const stroke = h.sanitizeSvgPaint(fx.plan?.stroke, '#334155');
    return `<circle cx="${tx(px)}" cy="${ty(pz)}" r="${r}" fill="#fef9c3" stroke="${stroke}" stroke-width="1.1"/>`;
  }
  if (fx.plan?.show === 'always' || fx.plan?.show === 'furniture') {
    const h = resolveSvgHelpers(svgHelpers);
    const [px, pz] = fx.plan?.pos || fx.pos || [0, 0];
    const r = (fx.plan?.radius ?? 0.16) * scale;
    return `<circle cx="${tx(px)}" cy="${ty(pz)}" r="${r}" fill="#fef9c3" stroke="${h.sanitizeSvgPaint(fx.plan?.stroke, '#64748b')}" stroke-width="1"/>`;
  }
  return null;
}

export function getCollisionBoxes(fx) {
  if (fx.collision === true) {
    const [x, z] = fx.pos || [0, 0];
    const box = makeRotatedCollisionBox(x, z, fx.size?.[0] || 0.36, fx.size?.[2] || 0.36, fx.rotY ?? 0, fx, false);
    return box ? [box] : [];
  }
  return [];
}
