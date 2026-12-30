import * as THREE from 'three';
import { getMaterial } from '../../materials/proceduralMaterials.js';
import {
  addBox,
  addRounded,
  hasFiniteRange,
  renderSimplePlanRect,
  resolveCtx,
  validateBaseFixture
} from './_shared.js';

export const kind = 'wall_hardware';

const ALLOWED_VARIANTS = new Set([
  'switch',
  'outlet',
  'thermostat',
  'smoke_detector',
  'vent',
  'intercom',
  'wall_clock',
  'led_mirror',
  'mirror_cabinet',
  'wall_ac_unit',
  'framed_art',
  'dartboard',
  'cordless_vacuum_dock',
  'wall_disc',
  'scoreboard',
  'speaker'
]);

export const schema = {
  kind,
  variants: [...ALLOWED_VARIANTS]
};

export function validate(fx) {
  const errors = validateBaseFixture(fx, { allowedVariants: ALLOWED_VARIANTS });
  const p = fx?.params || {};
  if (p.radius !== undefined && !hasFiniteRange(p.radius, 0.01, 5.0)) {
    errors.push('Invalid wall_hardware radius');
  }
  if (p.thickness !== undefined && !hasFiniteRange(p.thickness, 0.004, 1.0)) {
    errors.push('Invalid wall_hardware thickness');
  }
  if (p.axis !== undefined && p.axis !== 'x' && p.axis !== 'y' && p.axis !== 'z') {
    errors.push('Invalid wall_hardware axis');
  }
  return { errors };
}

function buildWallACUnitGroup(g) {
  const casing = getMaterial('ceramic_white');
  const trim = getMaterial('white_trim');
  const dark = getMaterial('dark_metal');

  addRounded(g, 0.84, 0.26, 0.2, 0, 0, 0, casing, 0.032);
  addBox(g, 0.74, 0.04, 0.022, 0, -0.086, 0.095, dark, false);
  addBox(g, 0.72, 0.016, 0.028, 0, -0.096, 0.105, trim, false);
  addBox(g, 0.72, 0.012, 0.07, 0, 0.132, -0.01, dark, false);
  addBox(g, 0.045, 0.016, 0.01, 0.26, -0.02, 0.101, dark, false);
  addBox(g, 0.065, 0.075, 0.024, 0.22, -0.19, -0.085, trim, false);
}

export function build3D(fx, ctx = {}) {
  const { baseY, x, z, w, h, d, matKey, mats, p, variant, rotY } = resolveCtx(fx, ctx);
  const g = new THREE.Group();
  const v = variant || 'switch';

  if (v === 'wall_clock') {
    const r = p.radius ?? 0.17;
    const rim = new THREE.Mesh(
      new THREE.CylinderGeometry(r, r, 0.032, 24),
      getMaterial('ceramic_white')
    );
    rim.rotation.x = Math.PI / 2;
    const face = new THREE.Mesh(
      new THREE.CircleGeometry(r * 0.9, 24),
      getMaterial('wall_clock_face')
    );
    face.position.z = 0.018;
    g.add(rim, face);
  } else if (v === 'led_mirror') {
    const mw = w || 0.04;
    const mh = h || 0.76;
    const md = d || 0.62;
    const ledMat = mats.led || 'led_warm';
    addRounded(g, mw, mh, md, 0, mh / 2, 0, mats.glass || 'chrome', 0.01);
    addBox(g, 0.025, 0.56, 0.035, -0.025, mh / 2, -md / 2 + 0.06, ledMat, false);
    addBox(g, 0.025, 0.56, 0.035, -0.025, mh / 2, md / 2 - 0.06, ledMat, false);
  } else if (v === 'mirror_cabinet') {
    // Double-door mirrored wall cabinet; front faces -Z by default
    const mw = w || 0.92;
    const mh = h || 0.54;
    const md = d || 0.16;
    const bodyMat = mats.body || 'white_cabinet';
    const mirrorMat = mats.glass || 'mirror';
    const seamMat = 'dark_metal';
    addBox(g, mw, mh, md - 0.02, 0, mh / 2, 0.01, bodyMat, true);
    const doorW = (mw - 0.008) / 2;
    addBox(g, doorW, mh - 0.004, 0.018, -doorW / 2 - 0.002, mh / 2, -md / 2 + 0.009, mirrorMat, false);
    addBox(g, doorW, mh - 0.004, 0.018, doorW / 2 + 0.002, mh / 2, -md / 2 + 0.009, mirrorMat, false);
    addBox(g, 0.004, mh - 0.004, 0.014, 0, mh / 2, -md / 2 + 0.01, seamMat, false);
  } else if (v === 'wall_ac_unit') {
    buildWallACUnitGroup(g);
  } else if (v === 'framed_art') {
    const aw = w || 0.7;
    const ah = h || 0.5;
    const fw = 0.03;
    const fd = 0.032;
    const frameMat = mats.frame || 'oak_wood';
    const artMat = mats.art || 'sunset_art';
    addBox(g, aw + fw * 2, fw, fd, 0, ah / 2 + fw / 2, 0, frameMat, false);
    addBox(g, aw + fw * 2, fw, fd, 0, -ah / 2 - fw / 2, 0, frameMat, false);
    addBox(g, fw, ah, fd, -aw / 2 - fw / 2, 0, 0, frameMat, false);
    addBox(g, fw, ah, fd, aw / 2 + fw / 2, 0, 0, frameMat, false);
    addBox(g, aw, ah, 0.015, 0, 0, -0.005, artMat, false);
  } else if (v === 'dartboard') {
    const surround = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.32, 0.03, 24),
      getMaterial(mats.surround || 'dark_metal')
    );
    surround.rotation.x = Math.PI / 2;
    const board = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.24, 0.04, 24),
      getMaterial(mats.board || 'dartboard')
    );
    board.rotation.x = Math.PI / 2;
    board.position.z = 0.015;
    g.add(surround, board);
  } else if (v === 'cordless_vacuum_dock') {
    const trim = getMaterial('white_trim');
    [0.24, -0.78].forEach(sx => {
      addBox(g, 0.08, 0.08, 0.018, sx, 1.12, 0.05, trim, false);
    });
    const vent = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.02, 16), trim);
    vent.rotation.x = Math.PI / 2;
    vent.position.set(-0.24, 2.48, 0.05);
    g.add(vent);
  } else if (v === 'wall_disc' || v === 'smoke_detector' || v === 'vent') {
    const r = p.radius ?? (v === 'smoke_detector' ? 0.055 : v === 'vent' ? 0.055 : 0.14);
    const t = p.thickness ?? (v === 'smoke_detector' ? 0.02 : 0.04);
    const discMat =
      mats.body ||
      (fx.material ? matKey : v === 'smoke_detector' || v === 'vent' ? 'white_trim' : matKey);
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(r, r, t, p.segments ?? 20),
      getMaterial(discMat)
    );
    if (p.axis === 'x') mesh.rotation.z = Math.PI / 2;
    else if (p.axis === 'z') mesh.rotation.x = Math.PI / 2;
    mesh.receiveShadow = true;
    g.add(mesh);
  } else if (v === 'scoreboard' || v === 'speaker') {
    const bw = w || 0.3;
    const bh = h || 0.45;
    const bd = d || 0.04;
    addBox(g, bw, bh, bd, 0, bh / 2, 0, mats.body || matKey || 'dark_metal', v === 'speaker');
  } else {
    // switch / outlet / thermostat / intercom
    const bw = w || 0.08;
    const bh = h || 0.08;
    const bd = d || 0.02;
    addBox(g, bw, bh, bd, 0, bh / 2, 0, mats.plate || matKey || 'white_trim', false);
    if (v === 'thermostat' || v === 'intercom') {
      addBox(g, bw * 0.65, bh * 0.5, 0.008, 0, bh / 2, bd / 2 + 0.004, 'dark_metal', false);
    }
  }

  g.position.set(x, baseY, z);
  if (rotY) g.rotation.y = rotY;
  return { group: g };
}

export function render2D(fx, tx, ty, scale, svgHelpers) {
  if (fx.plan?.show === 'none') return null;
  if (fx.plan?.show === 'always' || fx.plan?.show === 'furniture') {
    return renderSimplePlanRect(fx, tx, ty, scale, svgHelpers, {
      fill: '#f1f5f9',
      stroke: '#334155',
      defaultW: fx.size?.[0] || 0.4,
      defaultD: fx.size?.[2] || 0.2
    });
  }
  return null;
}

export function getCollisionBoxes(fx) {
  void fx;
  return [];
}
