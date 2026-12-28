import * as THREE from 'three';
import { getMaterial } from '../../materials/proceduralMaterials.js';
import {
  addBox,
  addContactShadow,
  addRounded,
  buildFaucet,
  hasFiniteRange,
  isFiniteVec2,
  makeRotatedCollisionBox,
  renderSimplePlanRect,
  resolveCtx,
  resolveSvgHelpers,
  validateBaseFixture
} from './_shared.js';

export const kind = 'sanitary_fixture';

const ALLOWED_VARIANTS = new Set([
  'toilet_wc',
  'built_in_tub',
  'quarter_round_shower',
  'rain_shower_drain',
  'shower_1c_enclosure',
  'beech_vanity_canopy',
  'floating_vanity',
  'cv_boiler',
  'cv_1c_boiler',
  'stacked_washer_dryer'
]);

export const schema = {
  kind,
  variants: [...ALLOWED_VARIANTS]
};

export function validate(fx) {
  const errors = validateBaseFixture(fx, { allowedVariants: ALLOWED_VARIANTS });
  const p = fx?.params || {};
  if (p.arcCenter !== undefined && !isFiniteVec2(p.arcCenter, -500, 500)) {
    errors.push('Invalid sanitary_fixture arcCenter');
  }
  if (p.radius !== undefined && !hasFiniteRange(p.radius, 0.1, 5.0)) {
    errors.push('Invalid sanitary_fixture radius');
  }
  if (p.glassHeight !== undefined && !hasFiniteRange(p.glassHeight, 0.2, 5.0)) {
    errors.push('Invalid sanitary_fixture glassHeight');
  }
  if (p.faucetPos !== undefined && !isFiniteVec2(p.faucetPos, -500, 500)) {
    errors.push('Invalid sanitary_fixture faucetPos');
  }
  if (p.faucetRotY !== undefined && !hasFiniteRange(p.faucetRotY, -100, 100)) {
    errors.push('Invalid sanitary_fixture faucetRotY');
  }
  if (p.faucetHeight !== undefined && !hasFiniteRange(p.faucetHeight, 0.05, 1.5)) {
    errors.push('Invalid sanitary_fixture faucetHeight');
  }
  return { errors };
}

function buildToiletWCGroup(g) {
  const ceramic = getMaterial('ceramic_white');
  addRounded(g, 0.38, 0.44, 0.16, 0, 0.62, 0.22, ceramic, 0.025);
  addBox(g, 0.12, 0.055, 0.012, 0, 0.72, 0.135, 'chrome', false);
  const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.12, 0.36, 16), ceramic);
  ped.scale.set(1.0, 1.0, 1.3);
  ped.position.set(0, 0.18, -0.02);
  ped.castShadow = true;
  ped.receiveShadow = true;
  g.add(ped);
  const bowl = new THREE.Mesh(new THREE.SphereGeometry(0.19, 18, 12), ceramic);
  bowl.scale.set(0.95, 0.55, 1.25);
  bowl.position.set(0, 0.34, -0.08);
  bowl.castShadow = true;
  bowl.receiveShadow = true;
  g.add(bowl);
  const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.175, 0.032, 18), ceramic);
  lid.scale.set(0.98, 1.0, 1.22);
  lid.position.set(0, 0.425, -0.075);
  lid.castShadow = true;
  lid.receiveShadow = true;
  g.add(lid);
  addContactShadow(g, 0, 0, 0.02, 0.56, 0.72, 0.85);
}

function buildShower1cEnclosureGroup(g) {
  const ceramic = getMaterial('ceramic_white');
  const trim = getMaterial('white_trim');
  const glass = getMaterial('glass');
  const chrome = getMaterial('chrome');

  const w = 0.84;
  const d = 1.12;
  const trayH = 0.09;
  const wallH = 1.94;

  addRounded(g, w, trayH, d, 0, trayH / 2, 0, ceramic, 0.018);
  const drain = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.01, 16), chrome);
  drain.position.set(0.12, trayH + 0.004, 0);
  drain.receiveShadow = true;
  g.add(drain);

  const fx = -w / 2 + 0.02;
  addBox(g, 0.036, 0.042, d, fx, trayH + wallH, 0, trim, true);
  addBox(g, 0.036, 0.036, d, fx, trayH + 0.018, 0, trim, true);
  addBox(g, 0.038, wallH, 0.042, fx, trayH + wallH / 2, -d / 2 + 0.021, trim, true);
  addBox(g, 0.038, wallH, 0.042, fx, trayH + wallH / 2, d / 2 - 0.021, trim, true);
  addBox(g, 0.032, wallH, 0.032, fx, trayH + wallH / 2, -0.06, trim, true);
  addBox(g, 0.012, wallH - 0.06, d * 0.46, fx, trayH + wallH / 2, 0.25, glass, false);
  addBox(g, 0.012, wallH - 0.06, d * 0.44, fx, trayH + wallH / 2, -0.31, glass, false);
  addRounded(g, 0.045, 0.24, 0.022, fx - 0.028, 1.06, -0.14, trim, 0.008, false, 2);

  addBox(g, 0.24, 0.055, 0.07, 0.08, 1.12, d / 2 - 0.04, chrome, false);
  const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.86, 10), chrome);
  rail.position.set(0.08, 1.66, d / 2 - 0.045);
  rail.receiveShadow = true;
  const head = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.042, 0.035, 16), chrome);
  head.rotation.x = 0.55;
  head.position.set(0.08, 2.02, d / 2 - 0.14);
  head.receiveShadow = true;
  g.add(rail, head);
  addBox(g, 0.18, 0.14, 0.025, 0.26, 2.38, -d / 2 + 0.02, trim, false);
}

function buildCv1cBoilerGroup(g) {
  const bodyMat = getMaterial('ceramic_white');
  const trim = getMaterial('white_trim');
  const chrome = getMaterial('chrome');
  const metal = getMaterial('dark_metal');

  addRounded(g, 0.46, 0.78, 0.34, 0, 1.64, 0, bodyMat, 0.02);
  addBox(g, 0.16, 0.07, 0.014, 0, 1.4, 0.172, metal, false);
  [-0.12, -0.04, 0.04, 0.12].forEach(px => {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.25, 8), chrome);
    pipe.position.set(px, 0.625, -0.04);
    pipe.receiveShadow = true;
    g.add(pipe);
  });
  const vFlue = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.56, 12), trim);
  vFlue.position.set(0, 2.28, -0.02);
  vFlue.receiveShadow = true;
  const hWhiteFlue = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 1.25, 12), trim);
  hWhiteFlue.rotation.z = Math.PI / 2;
  hWhiteFlue.position.set(0.58, 2.52, -0.02);
  hWhiteFlue.receiveShadow = true;
  const hGreyFlue = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 1.15, 12), chrome);
  hGreyFlue.rotation.z = Math.PI / 2;
  hGreyFlue.position.set(0.54, 2.4, 0.02);
  hGreyFlue.receiveShadow = true;
  g.add(vFlue, hWhiteFlue, hGreyFlue);
}

export function build3D(fx, ctx = {}) {
  const { roomBaseY, baseY, x, z, w, h, d, matKey, mats, p, variant, rotY } = resolveCtx(fx, ctx);
  const g = new THREE.Group();
  const v = variant || 'toilet_wc';

  if (v === 'toilet_wc') {
    buildToiletWCGroup(g);
  } else if (v === 'built_in_tub') {
    const tw = w || 1.68;
    const th = h || 0.58;
    const td = d || 0.78;
    addBox(g, tw, th, td, 0, th / 2, 0, mats.apron || 'cream_marble_tile_with_border');
    addBox(g, tw - 0.12, 0.06, td - 0.12, 0, th + 0.01, 0, mats.basin || 'ceramic_white');
    addBox(g, 0.24, 0.06, 0.1, 0, 0.92, -td / 2 + 0.05, mats.mixer || 'chrome');
  } else if (v === 'quarter_round_shower') {
    const sw = w || 0.88;
    const sh = h || 0.08;
    const sd = d || 0.88;
    addBox(g, sw, sh, sd, 0, sh / 2, 0, 'ceramic_white');
    const [ax, az] = p.arcCenter || [x + sw / 2, z + sd / 2];
    const r = p.radius ?? 0.88;
    const gh = p.glassHeight ?? 1.92;
    const cyl = new THREE.Mesh(
      new THREE.CylinderGeometry(r, r, gh, 18, 1, true, Math.PI, Math.PI / 2),
      getMaterial('glass')
    );
    cyl.position.set(ax - x, sh + gh / 2 - 0.02, az - z);
    g.add(cyl);
  } else if (v === 'rain_shower_drain') {
    const chromeMat = matKey || 'chrome';
    addBox(g, 0.03, 1.32, 0.03, 0.11, 1.56, 0, chromeMat);
    addBox(g, 0.3, 0.03, 0.03, -0.04, 2.22, 0, chromeMat);
    addBox(g, 0.26, 0.025, 0.26, -0.18, 2.19, 0, chromeMat);
    addBox(g, 0.08, 0.05, 0.26, 0.08, 1.08, 0, chromeMat);
    addBox(g, w || 0.08, h || 0.015, d || 0.72, 0, 0.01, 0, chromeMat, false);
  } else if (v === 'shower_1c_enclosure') {
    buildShower1cEnclosureGroup(g);
  } else if (v === 'beech_vanity_canopy') {
    const cabMat = mats.cabinet || 'beech_wood';
    addBox(g, w || 0.5, h || 0.82, d || 0.94, 0, (h || 0.82) / 2, 0, cabMat);
    addBox(g, 0.5, 0.08, 0.74, -0.01, 0.86, 0, mats.sink || 'ceramic_white');
    addBox(g, 0.05, 0.92, 0.98, 0.22, 1.55, 0, mats.mirror || 'chrome');
    addBox(g, 0.24, 0.08, d || 0.94, 0.12, 2.04, 0, cabMat);
  } else if (v === 'floating_vanity') {
    const vw = w || 0.48;
    const vh = h || 0.52;
    const vd = d || 0.86;
    addRounded(g, vw, vh, vd, 0, vh / 2, 0, mats.cabinet || 'oak_wood', 0.015);
    addBox(g, 0.012, 0.015, vd - 0.02, -vw / 2 - 0.005, vh / 2, 0, mats.trim || 'dark_metal', false);
    addRounded(g, vw + 0.02, 0.09, vd + 0.02, -0.01, vh + 0.045, 0, mats.counter || 'ceramic_white', 0.02);
    const [fxPosX, fxPosZ] = p.faucetPos || [x + 0.14, z];
    buildFaucet(g, fxPosX - x, vh + 0.085, fxPosZ - z, p.faucetRotY ?? Math.PI, p.faucetHeight ?? 0.19);
    addRounded(g, 0.12, 0.44, 0.05, -0.08, 0.21, -vd / 2 - 0.03, mats.towel || 'navy_accent_wall', 0.015);
  } else if (v === 'cv_boiler') {
    const pipeMat = mats.pipe || 'chrome';
    const bw = w || 0.44;
    const bh = h || 0.78;
    const bd = d || 0.34;
    addBox(g, bw, bh, bd, 0, bh / 2, 0, mats.body || 'ceramic_white');
    addBox(g, 0.03, 1.15, 0.03, -0.06, roomBaseY - baseY + 0.62, 0, pipeMat, false);
    addBox(g, 0.03, 1.15, 0.03, 0.06, roomBaseY - baseY + 0.62, 0, pipeMat, false);
  } else if (v === 'cv_1c_boiler') {
    buildCv1cBoilerGroup(g);
  } else if (v === 'stacked_washer_dryer') {
    const bodyMat = mats.body || 'ceramic_white';
    const bezelMat = mats.bezel || 'chrome';
    const drumMat = mats.drum || 'dark_metal';
    const sw = w || 0.6;
    const sd = d || 0.6;
    const unitH = 0.85;
    addRounded(g, sw, unitH, sd, 0, 0.427, 0, bodyMat, 0.025);
    addRounded(g, sw, unitH, sd, 0, 1.287, 0, bodyMat, 0.025);
    [0.46, 1.32].forEach(dy => {
      const bezel = new THREE.Mesh(
        new THREE.TorusGeometry(0.19, 0.022, 10, 24),
        getMaterial(bezelMat)
      );
      bezel.position.set(0, dy, sd / 2 + 0.005);
      g.add(bezel);
      const drum = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.18, 0.024, 20),
        getMaterial(drumMat)
      );
      drum.rotation.x = Math.PI / 2;
      drum.position.set(0, dy, sd / 2);
      g.add(drum);
    });
  }

  g.position.set(x, baseY, z);
  if (rotY) g.rotation.y = rotY;
  return { group: g };
}

export function render2D(fx, tx, ty, scale, svgHelpers) {
  if (fx.plan?.show === 'none') return null;
  const h = resolveSvgHelpers(svgHelpers);
  const v = fx.variant || fx.params?.variant || 'toilet_wc';
  const [px, pz] = fx.plan?.pos || fx.pos || [0, 0];
  const pw = fx.plan?.size?.[0] ?? fx.size?.[0] ?? 0.6;
  const pd = fx.plan?.size?.[1] ?? fx.size?.[2] ?? 0.6;
  const x0 = px - pw / 2;
  const z0 = pz - pd / 2;

  if (v === 'toilet_wc') {
    const deg = fx.rotY ? Math.round((-fx.rotY * 180) / Math.PI) : 0;
    const rotAttr = deg ? ` transform="rotate(${deg} ${tx(px)} ${ty(pz)})"` : '';
    let out = `<g${rotAttr}>`;
    out += `<rect x="${tx(px - 0.19)}" y="${ty(pz + 0.14)}" width="${0.38 * scale}" height="${0.16 * scale}" rx="2" fill="#fff" stroke="#475569" stroke-width="1.1"/>`;
    out += `<ellipse cx="${tx(px)}" cy="${ty(pz - 0.06)}" rx="${0.18 * scale}" ry="${0.22 * scale}" fill="#fff" stroke="#475569" stroke-width="1.1"/>`;
    out += '</g>';
    return out;
  }

  if (v === 'built_in_tub') {
    const bw = pw || 1.68;
    const bd = pd || 0.78;
    const bx0 = px - bw / 2;
    const bz0 = pz - bd / 2;
    let out = `<rect x="${tx(bx0)}" y="${ty(bz0)}" width="${bw * scale}" height="${bd * scale}" rx="5" fill="#fff" stroke="#64748b" stroke-width="1.3"/>`;
    out += `<rect x="${tx(bx0 + 0.08)}" y="${ty(bz0 + 0.07)}" width="${Math.max(0.1, bw - 0.16) * scale}" height="${Math.max(0.1, bd - 0.14) * scale}" rx="12" fill="none" stroke="#94a3b8" stroke-width="1"/>`;
    out += `<circle cx="${tx(bx0 + 0.23)}" cy="${ty(pz)}" r="2.8" fill="#94a3b8"/>`;
    return out;
  }

  if (v === 'quarter_round_shower') {
    const r = fx.params?.radius || 0.88;
    const [cx, cz] = fx.params?.arcCenter || [px + pw / 2, pz + pd / 2];
    return (
      `<path d="M ${tx(cx)} ${ty(cz - r)} A ${r * scale} ${r * scale} 0 0 0 ${tx(cx - r)} ${ty(cz)} L ${tx(cx)} ${ty(cz)} Z" fill="#fff" stroke="#64748b" stroke-width="1.3"/>` +
      `<circle cx="${tx(cx - r * 0.28)}" cy="${ty(cz - r * 0.35)}" r="2.8" fill="#94a3b8"/>`
    );
  }

  if (v === 'rain_shower_drain') {
    const dw = fx.plan?.size?.[0] ?? fx.size?.[0] ?? 0.08;
    const dd = fx.plan?.size?.[1] ?? fx.size?.[2] ?? 0.72;
    let out = `<rect x="${tx(px - dw / 2)}" y="${ty(pz - dd / 2)}" width="${dw * scale}" height="${dd * scale}" fill="#cbd5e1" stroke="#64748b" stroke-width="0.9"/>`;
    if (fx.plan?.label) {
      out += `<text x="${tx(px - 0.44)}" y="${ty(pz + 0.04)}" text-anchor="middle" font-size="8" fill="#475569">${h.escapeXml(fx.plan.label)}</text>`;
    }
    return out;
  }

  if (v === 'beech_vanity_canopy') {
    let out = `<rect x="${tx(x0)}" y="${ty(z0)}" width="${pw * scale}" height="${pd * scale}" fill="#fff" stroke="#64748b" stroke-width="1.2"/>`;
    out += `<ellipse cx="${tx(px - 0.01)}" cy="${ty(pz)}" rx="${pw * 0.3 * scale}" ry="${pd * 0.22 * scale}" fill="#f8fafc" stroke="#94a3b8" stroke-width="1"/>`;
    return out;
  }

  if (v === 'floating_vanity') {
    const fill = h.sanitizeSvgPaint(fx.plan?.fill, '#fef3c7');
    const stroke = h.sanitizeSvgPaint(fx.plan?.stroke, '#92400e');
    let out = `<rect x="${tx(x0)}" y="${ty(z0)}" width="${pw * scale}" height="${pd * scale}" fill="${fill}" stroke="${stroke}" stroke-width="1.2"/>`;
    out += `<rect x="${tx(x0 + pw * 0.17)}" y="${ty(z0 + pd * 0.17)}" width="${pw * 0.62 * scale}" height="${pd * 0.65 * scale}" rx="4" fill="#fff" stroke="#64748b" stroke-width="1"/>`;
    return out;
  }

  if (v === 'stacked_washer_dryer') {
    const drumR = Math.min(pw, pd) * 0.31;
    let out = `<rect x="${tx(x0)}" y="${ty(z0)}" width="${pw * scale}" height="${pd * scale}" rx="3" fill="#fff" stroke="#475569" stroke-width="1.3"/>`;
    out += `<circle cx="${tx(px)}" cy="${ty(pz)}" r="${drumR * scale}" fill="none" stroke="#94a3b8" stroke-width="1"/>`;
    if (fx.plan?.label) {
      out += `<text x="${tx(px)}" y="${ty(pz) + 3}" text-anchor="middle" font-size="7.5" font-weight="700" fill="#475569">${h.escapeXml(fx.plan.label)}</text>`;
    }
    return out;
  }

  return renderSimplePlanRect(fx, tx, ty, scale, svgHelpers, {
    fill: '#f1f5f9',
    stroke: '#475569',
    label: v === 'cv_boiler' || v === 'cv_1c_boiler' ? 'CV' : undefined,
    defaultW: pw,
    defaultD: pd
  });
}

export function getCollisionBoxes(fx) {
  if (fx.collision === false) return [];
  const v = fx.variant || fx.params?.variant || 'toilet_wc';
  if (v === 'rain_shower_drain') return [];
  if (v === 'cv_boiler' && (fx.yOffset ?? 0) > 1.0 && !fx.params?.hasFloorPipes) return [];
  const [x, z] = fx.pos || [0, 0];
  const [w, , d] = fx.size || [0, 0, 0];
  const defaults = {
    toilet_wc: [0.42, 0.66],
    built_in_tub: [1.68, 0.78],
    quarter_round_shower: [0.88, 0.88],
    shower_1c_enclosure: [0.84, 1.12],
    beech_vanity_canopy: [0.5, 0.94],
    floating_vanity: [0.48, 0.86],
    stacked_washer_dryer: [0.6, 0.6],
    cv_boiler: [0.44, 0.34],
    cv_1c_boiler: [0.46, 0.34]
  };
  const [dw, dd] = defaults[v] || [0.5, 0.5];
  const box = makeRotatedCollisionBox(x, z, w || dw, d || dd, fx.rotY ?? 0, fx, false);
  return box ? [box] : [];
}
