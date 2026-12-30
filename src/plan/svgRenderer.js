import { isPrimitiveKind, renderPrimitive2D } from '../scene/primitives/index.js';

/**
 * Parametric 2D CAD SVG Blueprint Renderer driven by houseData.json (v1.2.0+).
 * Backward-compatible with legacy v1.1.0 data (missing stairs/fixtures/planOverlays/planFill).
 */

function isActiveInPreset(item, preset) {
  if (!item) return false;
  if (item.presetOnly && item.presetOnly !== preset) return false;
  if (item.removed) return false;
  if (preset && Array.isArray(item.removedInScenarios) && item.removedInScenarios.includes(preset)) {
    return false;
  }
  if (
    preset &&
    item.presetOverrides &&
    Object.hasOwn(item.presetOverrides, preset) &&
    item.presetOverrides[preset]?.removed
  ) {
    return false;
  }
  return true;
}

function safeNum(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function safePosNum(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function sanitizeSvgAnchor(val, fallback = 'middle') {
  return val === 'start' || val === 'middle' || val === 'end' ? val : fallback;
}

function sanitizeSvgDash(val, fallback = '4 3') {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  return /^[\d.\s,]{1,40}$/.test(trimmed) ? trimmed : fallback;
}

function sanitizeSvgPaint(val, fallback) {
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
}

function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderArrow(tx, ty, from, to, strokeWidth = 1.4) {
  const [x1, z1] = from;
  const [x2, z2] = to;
  const px1 = tx(x1);
  const py1 = ty(z1);
  const px2 = tx(x2);
  const py2 = ty(z2);
  const dx = px2 - px1;
  const dy = py2 - py1;
  const len = Math.hypot(dx, dy);
  if (len < 1) return '';
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  const headLen = 10;
  const headHalf = 5;
  const sx2 = px2 - ux * (headLen * 0.55);
  const sy2 = py2 - uy * (headLen * 0.55);
  const bx = px2 - ux * headLen;
  const by = py2 - uy * headLen;
  return (
    `<line x1="${px1}" y1="${py1}" x2="${sx2}" y2="${sy2}" stroke="#0f172a" stroke-width="${strokeWidth}"/>` +
    `<polygon points="${px2},${py2} ${bx + nx * headHalf},${by + ny * headHalf} ${bx - nx * headHalf},${by - ny * headHalf}" fill="#0f172a"/>`
  );
}

function renderStairPlanCue(cue, tx, ty, fontSize = 9.5, fill = '#334155', strokeWidth = 1.4) {
  if (!cue) return '';
  let s = '';
  if (cue.arrowFrom && cue.arrowTo) {
    s += renderArrow(tx, ty, cue.arrowFrom, cue.arrowTo, strokeWidth);
  }
  if (cue.label && cue.labelPos) {
    s += `<text x="${tx(cue.labelPos[0])}" y="${ty(cue.labelPos[1])}" text-anchor="middle" font-size="${fontSize}" font-weight="700" fill="${fill}">${escapeXml(cue.label)}</text>`;
  }
  return s;
}

function renderPlanOverlays(overlays, fid, preset, tx, ty, scale) {
  const floorOverlay = overlays?.[fid];
  if (!floorOverlay) return '';
  let out = '';

  for (const inf of (floorOverlay.infills || []).filter(item => isActiveInPreset(item, preset))) {
    const fill = sanitizeSvgPaint(inf.fill, '#e2e8f0');
    const stroke = sanitizeSvgPaint(inf.stroke, 'none');
    const strokeWidth = inf.strokeWidth !== undefined ? ` stroke-width="${Number(inf.strokeWidth) || 0}"` : '';
    if (inf.shape === 'polygon' && inf.points?.length >= 3) {
      const pts = inf.points.map(([px, pz]) => `${tx(px)},${ty(pz)}`).join(' ');
      out += `<polygon points="${pts}" fill="${fill}" stroke="${stroke}"${strokeWidth}/>`;
    } else if (inf.bounds) {
      const { x1, z1, x2, z2 } = inf.bounds;
      out += `<rect x="${tx(x1)}" y="${ty(z1)}" width="${safePosNum((safeNum(x2) - safeNum(x1)) * scale)}" height="${safePosNum((safeNum(z2) - safeNum(z1)) * scale)}" fill="${fill}" stroke="${stroke}"${strokeWidth}/>`;
    }
  }

  for (const dl of (floorOverlay.dashedLines || []).filter(item => isActiveInPreset(item, preset))) {
    if (!dl.from || !dl.to) continue;
    const stroke = sanitizeSvgPaint(dl.stroke, '#38bdf8');
    const strokeWidth = Number(dl.strokeWidth ?? 2) || 2;
    const dash = sanitizeSvgDash(dl.dash, '4 3');
    out += `<line x1="${tx(dl.from[0])}" y1="${ty(dl.from[1])}" x2="${tx(dl.to[0])}" y2="${ty(dl.to[1])}" stroke="${stroke}" stroke-width="${strokeWidth}" stroke-dasharray="${dash}" pointer-events="none"/>`;
  }

  for (const ann of (floorOverlay.annotations || []).filter(item => isActiveInPreset(item, preset))) {
    if (!ann.pos || !ann.text) continue;
    const anchor = sanitizeSvgAnchor(ann.anchor, 'middle');
    const fontSize = Number(ann.fontSize || 9) || 9;
    const fill = sanitizeSvgPaint(ann.fill, '#0f172a');
    const weight = Number(ann.fontWeight || 700) || 700;
    out += `<text x="${tx(ann.pos[0])}" y="${ty(ann.pos[1])}" text-anchor="${anchor}" font-size="${fontSize}" font-weight="${weight}" fill="${fill}">${escapeXml(ann.text)}</text>`;
  }

  return out;
}

function renderStairs2D(stairs, fid, preset, tx, ty, scale) {
  let out = '';
  for (const stair of (stairs || []).filter(s => isActiveInPreset(s, preset))) {
    if (stair.kind === 'straight') {
      if (stair.fromFloor === fid && stair.start && stair.end && stair.steps) {
        const stepCount = Math.max(0, Math.min(100, Math.floor(safeNum(stair.steps))));
        const halfW = safePosNum(stair.width ?? stair.stepWidth, 0.86) / 2;
        const isZ = stair.direction === 'z' || Math.abs(stair.end.z - stair.start.z) > Math.abs(stair.end.x - stair.start.x);
        if (isZ) {
          const stepDz = stepCount > 1 ? (stair.end.z - stair.start.z) / (stepCount - 1) : 0;
          const x1 = stair.start.x - halfW;
          const x2 = stair.start.x + halfW;
          for (let i = 0; i < stepCount; i++) {
            const sy = ty(stair.start.z + i * stepDz);
            out += `<line x1="${tx(x1)}" y1="${sy}" x2="${tx(x2)}" y2="${sy}" stroke="#64748b" stroke-width="1.3"/>`;
          }
        } else {
          const stepDx = stepCount > 1 ? (stair.end.x - stair.start.x) / (stepCount - 1) : 0;
          const z1 = stair.start.z - halfW;
          const z2 = stair.start.z + halfW;
          for (let i = 0; i < stepCount; i++) {
            const sx = tx(stair.start.x + i * stepDx);
            out += `<line x1="${sx}" y1="${ty(z1)}" x2="${sx}" y2="${ty(z2)}" stroke="#64748b" stroke-width="1.3"/>`;
          }
        }
      }
      if (stair.upperPreview?.floor === fid) {
        const up = stair.upperPreview;
        const halfW = safePosNum(up.width || stair.width, 0.85) / 2;
        const count = Math.max(0, Math.min(100, Math.floor(safeNum(up.count))));
        const z1 = up.z - halfW;
        const z2 = up.z + halfW;
        for (let i = 0; i < count; i++) {
          const sx = tx(up.startX + i * up.stepDx);
          out += `<line x1="${sx}" y1="${ty(z1)}" x2="${sx}" y2="${ty(z2)}" stroke="#64748b" stroke-width="1.2"/>`;
        }
      }
      if (stair.plan?.up?.floor === fid) {
        out += renderStairPlanCue(stair.plan.up, tx, ty, 9.5, '#334155', 1.6);
      }
      if (stair.plan?.down?.floor === fid) {
        out += renderStairPlanCue(stair.plan.down, tx, ty, 9, '#0f172a', 1.3);
      }
    } else if (stair.kind === 'quarter_turn_winder') {
      if (stair.fromFloor === fid && stair.runs) {
        const ls = stair.runs.lowerStraight;
        if (ls && ls.count) {
          const lsCount = Math.max(0, Math.min(100, Math.floor(safeNum(ls.count))));
          const halfW = safePosNum(ls.width || stair.width, 0.82) / 2;
          const x1 = ls.x - halfW;
          const x2 = ls.x + halfW;
          for (let i = 0; i < lsCount; i++) {
            const sy = ty(ls.startZ + i * ls.stepDz);
            out += `<line x1="${tx(x1)}" y1="${sy}" x2="${tx(x2)}" y2="${sy}" stroke="#64748b" stroke-width="1.2"/>`;
          }
        }
        const drawnRays = new Set();
        for (const winderPoly of stair.runs.winders || []) {
          if (!winderPoly || winderPoly.length < 3) continue;
          const [ax, az] = winderPoly[0];
          const riserEndpoints = [winderPoly[1], winderPoly[winderPoly.length - 1]];
          for (const [bx, bz] of riserEndpoints) {
            const key = `${bx.toFixed(3)},${bz.toFixed(3)}`;
            if (drawnRays.has(key)) continue;
            drawnRays.add(key);
            out += `<line x1="${tx(ax)}" y1="${ty(az)}" x2="${tx(bx)}" y2="${ty(bz)}" stroke="#64748b" stroke-width="1.2"/>`;
          }
        }
      }
      if (stair.upperWell?.floor === fid) {
        const well = stair.upperWell;
        if (well.bounds) {
          const { x1, z1, x2, z2 } = well.bounds;
          out += `<rect x="${tx(x1)}" y="${ty(z1)}" width="${(x2 - x1) * scale}" height="${(z2 - z1) * scale}" fill="#f1f5f9" stroke="#64748b" stroke-width="1"/>`;
        }
        const ps = well.previewSteps;
        if (ps && ps.count) {
          const psCount = Math.max(0, Math.min(100, Math.floor(safeNum(ps.count))));
          const halfW = safePosNum(ps.width, 0.96) / 2;
          const z1 = ps.z - halfW;
          const z2 = ps.z + halfW;
          for (let i = 0; i < psCount; i++) {
            const sx = tx(ps.startX + i * ps.stepDx);
            out += `<line x1="${sx}" y1="${ty(z1)}" x2="${sx}" y2="${ty(z2)}" stroke="#64748b" stroke-width="1.2"/>`;
          }
        }
        if (well.balustrade) {
          const b = well.balustrade;
          out += `<line x1="${tx(b.x1)}" y1="${ty(b.z)}" x2="${tx(b.x2)}" y2="${ty(b.z)}" stroke="#0f172a" stroke-width="3"/>`;
        }
      }
      if (stair.plan?.up?.floor === fid) {
        out += renderStairPlanCue(stair.plan.up, tx, ty, 9.5, '#334155', 1.4);
      }
      if (stair.plan?.down?.floor === fid) {
        out += renderStairPlanCue(stair.plan.down, tx, ty, 9.5, '#334155', 1.4);
      }
    } else if (stair.kind === 'threshold_steps') {
      if (stair.fromFloor !== fid || !stair.plan?.bounds) continue;
      const { x1, z1, x2, z2 } = stair.plan.bounds;
      const fill = sanitizeSvgPaint(stair.plan.fill, '#fef3c7');
      const stroke = sanitizeSvgPaint(stair.plan.stroke, '#92400e');
      out += `<rect x="${tx(x1)}" y="${ty(z1)}" width="${(x2 - x1) * scale}" height="${(z2 - z1) * scale}" fill="${fill}" stroke="${stroke}" stroke-width="1"/>`;
      if (stair.plan.dividerX !== undefined) {
        out += `<line x1="${tx(stair.plan.dividerX)}" y1="${ty(z1)}" x2="${tx(stair.plan.dividerX)}" y2="${ty(z2)}" stroke="${stroke}" stroke-width="1"/>`;
      }
    }
  }
  return out;
}

function isFixtureVisibleInPreset(item, preset) {
  if (!isActiveInPreset(item, preset)) return false;
  if (Array.isArray(item.hiddenInScenarios) && item.hiddenInScenarios.includes(preset)) return false;
  if (item.fixtureOverrides?.[preset]?.hidden === true) return false;
  return true;
}

function resolveFixtureForPlan(f, preset) {
  const ov = f?.fixtureOverrides?.[preset];
  if (!ov || typeof ov !== 'object') return f;
  const next = { ...f };
  if (Array.isArray(ov.pos) && ov.pos.length >= 2) {
    next.pos = [ov.pos[0], ov.pos[1]];
    if (f.plan) {
      next.plan = { ...f.plan, pos: [ov.pos[0], ov.pos[1]] };
    }
  }
  if (Number.isFinite(ov.rotY)) next.rotY = ov.rotY;
  if (Number.isFinite(ov.yOffset)) next.yOffset = ov.yOffset;
  if (typeof ov.mat === 'string' && ov.mat.trim()) {
    next.material = ov.mat;
    next.materialByPreset = { ...(f.materialByPreset || {}), [preset]: ov.mat };
  }
  return next;
}

function renderFixtures2D(fixtures, fid, preset, showFurniture, tx, ty, scale, selectedFixtureId = null) {
  const plantIcon = (px, pz, r = 0.22) => {
    const cx = tx(px);
    const cy = ty(pz);
    const rr = r * scale;
    let s = '<g stroke="#15803d" fill="#dcfce7" stroke-width="1">';
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const lx = cx + Math.cos(a) * rr * 0.45;
      const ly = cy + Math.sin(a) * rr * 0.45;
      s += `<ellipse cx="${lx}" cy="${ly}" rx="${rr * 0.5}" ry="${rr * 0.24}" transform="rotate(${(a * 180) / Math.PI} ${lx} ${ly})"/>`;
    }
    return `${s}<circle cx="${cx}" cy="${cy}" r="${rr * 0.2}" fill="#15803d"/></g>`;
  };

  const svgHelpers = {
    safeNum,
    safePosNum,
    sanitizeSvgAnchor,
    sanitizeSvgDash,
    sanitizeSvgPaint,
    escapeXml
  };

  let out = '';
  for (const rawFx of (fixtures || []).filter(item => item.floor === fid && isFixtureVisibleInPreset(item, preset))) {
    const f = resolveFixtureForPlan(rawFx, preset);
    const plan = f.plan;
    if (!plan || !plan.show || plan.show === 'none') continue;
    if (plan.show === 'furniture' && !showFurniture) continue;

    const isSelFx = Boolean(selectedFixtureId && f.id === selectedFixtureId);
    const fxCls = isSelFx ? 'fixture-svg selected' : 'fixture-svg';
    const fxIdAttr = escapeXml(f.id || '');
    const wrapFixture = itemSvg =>
      itemSvg ? `<g class="${fxCls}" data-fixture-id="${fxIdAttr}">${itemSvg}</g>` : '';

    if (isPrimitiveKind(f.kind)) {
      const primSvg = renderPrimitive2D(f, tx, ty, scale, svgHelpers);
      if (primSvg) {
        out += wrapFixture(primSvg);
        continue;
      }
    }

    const px = safeNum(plan.pos ? plan.pos[0] : f.pos?.[0], 0);
    const pz = safeNum(plan.pos ? plan.pos[1] : f.pos?.[1], 0);
    const pw = safePosNum(plan.size ? plan.size[0] : f.size?.[0], 0);
    const pd = safePosNum(plan.size ? plan.size[1] : f.size?.[2], 0);
    const x0 = px - pw / 2;
    const z0 = pz - pd / 2;
    let itemOut = '';

    switch (plan.icon) {
      case 'rect':
      case 'rounded_rect': {
        const fill = sanitizeSvgPaint(plan.fill, '#fff');
        const stroke = sanitizeSvgPaint(plan.stroke, '#475569');
        const sw = Number(plan.strokeWidth ?? 1.1) || 1.1;
        const rxVal = Number(plan.rx !== undefined ? plan.rx : plan.icon === 'rounded_rect' ? 2 : 0) || 0;
        const rxAttr = rxVal ? ` rx="${rxVal}"` : '';
        const dashAttr = plan.dash ? ` stroke-dasharray="${sanitizeSvgDash(plan.dash)}"` : '';
        itemOut += `<rect x="${tx(x0)}" y="${ty(z0)}" width="${pw * scale}" height="${pd * scale}"${rxAttr} fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${dashAttr}/>`;
        if (plan.label) {
          const fs = Number(plan.labelSize || 8.5) || 8.5;
          itemOut += `<text x="${tx(px)}" y="${ty(pz) + fs * 0.36}" text-anchor="middle" font-size="${fs}" font-weight="700" fill="${stroke}">${escapeXml(plan.label)}</text>`;
        }
        break;
      }
      case 'circle': {
        const r = plan.radius ?? Math.min(pw, pd) / 2;
        const fill = sanitizeSvgPaint(plan.fill, '#fff');
        const stroke = sanitizeSvgPaint(plan.stroke, '#475569');
        const sw = Number(plan.strokeWidth ?? 1.1) || 1.1;
        itemOut += `<circle cx="${tx(px)}" cy="${ty(pz)}" r="${r * scale}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`;
        if (plan.label) {
          const fs = Number(plan.labelSize || 8.5) || 8.5;
          itemOut += `<text x="${tx(px)}" y="${ty(pz) + fs * 0.36}" text-anchor="middle" font-size="${fs}" font-weight="700" fill="${stroke}">${escapeXml(plan.label)}</text>`;
        }
        break;
      }
      case 'plant':
        itemOut += plantIcon(px, pz, plan.radius || 0.22);
        break;
      case 'wc': {
        const deg = f.rotY ? Math.round((-f.rotY * 180) / Math.PI) : 0;
        const rotAttr = deg ? ` transform="rotate(${deg} ${tx(px)} ${ty(pz)})"` : '';
        itemOut += `<g${rotAttr}>`;
        itemOut += `<rect x="${tx(px - 0.19)}" y="${ty(pz + 0.14)}" width="${0.38 * scale}" height="${0.16 * scale}" rx="2" fill="#fff" stroke="#475569" stroke-width="1.1"/>`;
        itemOut += `<ellipse cx="${tx(px)}" cy="${ty(pz - 0.06)}" rx="${0.18 * scale}" ry="${0.22 * scale}" fill="#fff" stroke="#475569" stroke-width="1.1"/>`;
        itemOut += '</g>';
        break;
      }
      case 'bathtub':
        itemOut += `<rect x="${tx(x0)}" y="${ty(z0)}" width="${pw * scale}" height="${pd * scale}" rx="5" fill="#fff" stroke="#64748b" stroke-width="1.3"/>`;
        itemOut += `<rect x="${tx(x0 + 0.08)}" y="${ty(z0 + 0.07)}" width="${Math.max(0.1, pw - 0.16) * scale}" height="${Math.max(0.1, pd - 0.14) * scale}" rx="12" fill="none" stroke="#94a3b8" stroke-width="1"/>`;
        itemOut += `<circle cx="${tx(x0 + 0.23)}" cy="${ty(pz)}" r="2.8" fill="#94a3b8"/>`;
        break;
      case 'vanity_oval':
        itemOut += `<rect x="${tx(x0)}" y="${ty(z0)}" width="${pw * scale}" height="${pd * scale}" fill="#fff" stroke="#64748b" stroke-width="1.2"/>`;
        itemOut += `<ellipse cx="${tx(px - 0.01)}" cy="${ty(pz)}" rx="${pw * 0.3 * scale}" ry="${pd * 0.22 * scale}" fill="#f8fafc" stroke="#94a3b8" stroke-width="1"/>`;
        break;
      case 'vanity_rect': {
        const fill = sanitizeSvgPaint(plan.fill, '#fef3c7');
        const stroke = sanitizeSvgPaint(plan.stroke, '#92400e');
        const sw = Number(plan.strokeWidth ?? 1.2) || 1.2;
        itemOut += `<rect x="${tx(x0)}" y="${ty(z0)}" width="${pw * scale}" height="${pd * scale}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`;
        itemOut += `<rect x="${tx(x0 + pw * 0.17)}" y="${ty(z0 + pd * 0.17)}" width="${pw * 0.62 * scale}" height="${pd * 0.65 * scale}" rx="4" fill="#fff" stroke="#64748b" stroke-width="1"/>`;
        break;
      }
      case 'quarter_shower': {
        const arcCenter = f.params?.arcCenter || [px + pw / 2, pz + pd / 2];
        const r = f.params?.radius || 0.88;
        const [cx, cz] = arcCenter;
        itemOut += `<path d="M ${tx(cx)} ${ty(cz - r)} A ${r * scale} ${r * scale} 0 0 0 ${tx(cx - r)} ${ty(cz)} L ${tx(cx)} ${ty(cz)} Z" fill="#fff" stroke="#64748b" stroke-width="1.3"/>`;
        itemOut += `<circle cx="${tx(cx - r * 0.28)}" cy="${ty(cz - r * 0.35)}" r="2.8" fill="#94a3b8"/>`;
        break;
      }
      case 'linear_drain':
        itemOut += `<rect x="${tx(x0)}" y="${ty(z0)}" width="${pw * scale}" height="${pd * scale}" fill="#cbd5e1" stroke="#64748b" stroke-width="0.9"/>`;
        if (plan.label) {
          itemOut += `<text x="${tx(px - 0.44)}" y="${ty(pz + 0.04)}" text-anchor="middle" font-size="8" fill="#475569">${escapeXml(plan.label)}</text>`;
        }
        break;
      case 'washer_dryer': {
        const drumR = Math.min(pw, pd) * 0.31;
        itemOut += `<rect x="${tx(x0)}" y="${ty(z0)}" width="${pw * scale}" height="${pd * scale}" rx="3" fill="#fff" stroke="#475569" stroke-width="1.3"/>`;
        itemOut += `<circle cx="${tx(px)}" cy="${ty(pz)}" r="${drumR * scale}" fill="none" stroke="#94a3b8" stroke-width="1"/>`;
        if (plan.label) {
          itemOut += `<text x="${tx(px)}" y="${ty(pz) + 3}" text-anchor="middle" font-size="7.5" font-weight="700" fill="#475569">${escapeXml(plan.label)}</text>`;
        }
        break;
      }
      case 'kitchen_sink_hob': {
        const fill = sanitizeSvgPaint(plan.fill, '#dbeafe');
        const stroke = sanitizeSvgPaint(plan.stroke, '#1e3a8a');
        const sw = Number(plan.strokeWidth ?? 1.1) || 1.1;
        itemOut += `<rect x="${tx(x0)}" y="${ty(z0)}" width="${pw * scale}" height="${pd * scale}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`;
        itemOut += `<rect x="${tx(x0 + 0.03)}" y="${ty(z0 + 0.11)}" width="${0.36 * scale}" height="${0.3 * scale}" rx="2" fill="#f8fafc" stroke="#475569" stroke-width="1"/>`;
        const hobOffsets = [
          [x0 + pw * 0.6, z0 + pd * 0.33],
          [x0 + pw * 0.81, z0 + pd * 0.33],
          [x0 + pw * 0.6, z0 + pd * 0.66],
          [x0 + pw * 0.81, z0 + pd * 0.66]
        ];
        for (const [bx, bz] of hobOffsets) {
          itemOut += `<circle cx="${tx(bx)}" cy="${ty(bz)}" r="${0.065 * scale}" fill="none" stroke="#1e293b" stroke-width="1.1"/>`;
        }
        break;
      }
      case 'sofa_3seat': {
        const fill = sanitizeSvgPaint(plan.fill, '#fef3c7');
        const stroke = sanitizeSvgPaint(plan.stroke, '#78350f');
        const sw = Number(plan.strokeWidth ?? 1.2) || 1.2;
        const rx = Number(plan.rx ?? 4) || 0;
        itemOut += `<rect x="${tx(x0)}" y="${ty(z0)}" width="${pw * scale}" height="${pd * scale}" rx="${rx}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`;
        for (const frac of [1 / 3, 2 / 3]) {
          const sx = tx(x0 + pw * frac);
          itemOut += `<line x1="${sx}" y1="${ty(z0 + 0.04)}" x2="${sx}" y2="${ty(z0 + pd - 0.04)}" stroke="#b45309" stroke-width="0.9"/>`;
        }
        break;
      }
      case 'spa': {
        const r = plan.radius ?? f.params?.radius ?? 0.74;
        itemOut += `<circle cx="${tx(px)}" cy="${ty(pz)}" r="${r * scale}" fill="#dbeafe" stroke="#1d4ed8" stroke-width="1.4"/>`;
        itemOut += `<circle cx="${tx(px)}" cy="${ty(pz)}" r="${r * 0.78 * scale}" fill="none" stroke="#60a5fa" stroke-width="1.1"/>`;
        if (plan.label) {
          itemOut += `<text x="${tx(px)}" y="${ty(pz) + 3.5}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#1e40af">${escapeXml(plan.label)}</text>`;
        }
        break;
      }
      case 'bed': {
        const headSouth = f.params?.headSide !== 'north';
        itemOut += `<rect x="${tx(x0)}" y="${ty(z0)}" width="${pw * scale}" height="${pd * scale}" rx="4" fill="#fff" stroke="#475569" stroke-width="1.2"/>`;
        const blanketZ = headSouth ? z0 + pd * 0.65 : z0 + pd * 0.35;
        itemOut += `<line x1="${tx(x0)}" y1="${ty(blanketZ)}" x2="${tx(x0 + pw)}" y2="${ty(blanketZ)}" stroke="#94a3b8" stroke-width="1.1"/>`;
        const pilW = pw * 0.71;
        const pilH = Math.min(0.34, pd * 0.18);
        const pilZ = headSouth ? z0 + pd - pilH - 0.05 : z0 + 0.05;
        itemOut += `<rect x="${tx(px - pilW / 2)}" y="${ty(pilZ)}" width="${pilW * scale}" height="${pilH * scale}" rx="3" fill="#f1f5f9" stroke="#64748b" stroke-width="1"/>`;
        break;
      }
      case 'desk_triple_monitor': {
        itemOut += `<rect x="${tx(x0)}" y="${ty(z0)}" width="${pw * scale}" height="${pd * scale}" fill="#fff" stroke="#64748b" stroke-width="1.2"/>`;
        const zEdge = z0 + pd - 0.18;
        const zMid = z0 + pd - 0.12;
        itemOut += `<line x1="${tx(x0 + 0.11)}" y1="${ty(zEdge)}" x2="${tx(x0 + 0.48)}" y2="${ty(zMid - 0.03)}" stroke="#0f172a" stroke-width="2.2"/>`;
        itemOut += `<line x1="${tx(x0 + 0.51)}" y1="${ty(zMid)}" x2="${tx(x0 + 0.93)}" y2="${ty(zMid)}" stroke="#0f172a" stroke-width="2.2"/>`;
        itemOut += `<line x1="${tx(x0 + 0.96)}" y1="${ty(zMid - 0.03)}" x2="${tx(x0 + 1.33)}" y2="${ty(zEdge)}" stroke="#0f172a" stroke-width="2.2"/>`;
        break;
      }
      case 'dashed_hatch': {
        const stroke = sanitizeSvgPaint(plan.stroke, '#475569');
        const sw = Number(plan.strokeWidth ?? 1.5) || 1.5;
        const dash = sanitizeSvgDash(plan.dash, '6 4');
        itemOut += `<rect x="${tx(x0)}" y="${ty(z0)}" width="${pw * scale}" height="${pd * scale}" fill="none" stroke="${stroke}" stroke-width="${sw}" stroke-dasharray="${dash}"/>`;
        if (plan.label) {
          itemOut += `<text x="${tx(px)}" y="${ty(pz) + 3.5}" text-anchor="middle" font-size="10" font-weight="700" fill="#334155">${escapeXml(plan.label)}</text>`;
        }
        break;
      }
      default:
        break;
    }

    out += wrapFixture(itemOut);
  }
  return out;
}

export function computePlanViewBox(house, fid, activeUnit = 'all', planPan = {}) {
  void fid;
  const scale = 82; // px per meter
  const ox = 195;
  const oy = 250;
  const tx = x => ox + safeNum(x) * scale;
  const ty = z => oy + safeNum(z) * scale;

  const unitMeta = activeUnit !== 'all' ? (house?.unitsMeta || []).find(u => u.id === activeUnit) : null;
  const focusBounds = unitMeta
    ? unitMeta.bounds
    : (house?.estateBounds || {
        x1: 0,
        z1: 0,
        x2: house?.footprint?.width || 6.2,
        z2: house?.footprint?.depth || 6.4
      });
  const pad = activeUnit === 'all' ? 3.0 : 2.6;
  const baseW = (focusBounds.x2 - focusBounds.x1 + pad * 2) * scale;
  const baseH = (focusBounds.z2 - focusBounds.z1 + pad * 2) * scale;
  const vbW = Math.max(940, baseW);
  const vbH = Math.max(1040, baseH);
  const cxPx = tx((focusBounds.x1 + focusBounds.x2) / 2);
  const cyPx = ty((focusBounds.z1 + focusBounds.z2) / 2);
  const zoom = Math.max(0.25, Math.min(5, safeNum(planPan?.zoom, 1.0)));
  const panX = safeNum(planPan?.x, 0);
  const panY = safeNum(planPan?.y, 0);
  const vw = vbW / zoom;
  const vh = vbH / zoom;
  const vx = cxPx - vw / 2 - panX;
  const vy = cyPx - vh / 2 - panY;

  return { vx, vy, vw, vh, scale, ox, oy, cxPx, cyPx };
}

export function updatePlanViewBox(svgEl, state) {
  if (!svgEl || !state) return null;
  const vb = computePlanViewBox(
    state.house,
    state.floor,
    state.activeUnit ?? 'all',
    state.planPan
  );
  svgEl.setAttribute('viewBox', `${vb.vx} ${vb.vy} ${vb.vw} ${vb.vh}`);
  return vb;
}

export function renderPlanSVG(svgEl, state, options = {}) {
  const {
    house,
    floor: fid,
    preset,
    activeUnit = 'all',
    selectedWallId,
    selectedFixtureId = null,
    planPan,
    showFurniture,
    showDimensions,
    showLabels
  } = state;
  const activePreset = options?.presetOverride ?? preset;
  const rawGridId = typeof options?.gridId === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(options.gridId)
    ? options.gridId
    : 'cad-grid';
  const gridId = escapeXml(rawGridId);
  const skipOverlayLayers = Boolean(options?.skipOverlayLayers);

  const floorData = house.floors.find(f => f.id === fid);
  if (!floorData) return;

  const matchesUnit = item => activeUnit === 'all' || !item.unitId || item.unitId === activeUnit;
  const rooms = (floorData.rooms || []).filter(
    r =>
      matchesUnit(r) &&
      isActiveInPreset(r, activePreset) &&
      !(Array.isArray(r.hiddenInScenarios) && r.hiddenInScenarios.includes(activePreset))
  );
  const walls = (house.walls || []).filter(
    w => w.floor === fid && (!w.presetOnly || w.presetOnly === activePreset) && matchesUnit(w)
  );
  const stairs = (house.stairs || []).filter(matchesUnit);
  const fixtures = (house.fixtures || []).filter(matchesUnit);

  const floorOvRaw = house.planOverlays?.[fid] || {};
  const overlays = {
    [fid]: {
      infills: (floorOvRaw.infills || []).filter(matchesUnit),
      annotations: (floorOvRaw.annotations || []).filter(matchesUnit),
      dashedLines: (floorOvRaw.dashedLines || []).filter(matchesUnit)
    }
  };

  const vb = updatePlanViewBox(svgEl, state);
  const { scale, ox, oy } = vb || computePlanViewBox(house, fid, activeUnit, planPan);
  const tx = x => ox + safeNum(x) * scale;
  const ty = z => oy + safeNum(z) * scale;

  const unitMeta = activeUnit !== 'all' ? (house.unitsMeta || []).find(u => u.id === activeUnit) : null;
  const focusBounds = unitMeta
    ? unitMeta.bounds
    : (house.estateBounds || { x1: 0, z1: 0, x2: house.footprint?.width || 6.2, z2: house.footprint?.depth || 6.4 });

  let out = `
    <defs>
      <pattern id="${gridId}" width="${scale / 2}" height="${scale / 2}" patternUnits="userSpaceOnUse">
        <path d="M ${scale / 2} 0 L 0 0 0 ${scale / 2}" fill="none" stroke="#eef2f6" stroke-width="1"/>
      </pattern>
    </defs>
    <rect x="-1400" y="-1400" width="3800" height="3800" fill="url(#${gridId})" />
  `;

  // Room fills (reads room.planFill string or { current, desired } map)
  for (const r of rooms) {
    const rawFill = typeof r.planFill === 'string' ? r.planFill : r.planFill?.[activePreset];
    const fill = sanitizeSvgPaint(rawFill, '#faf8f3');
    if (r.polygon && r.polygon.length >= 3) {
      const pts = r.polygon.map(([px, pz]) => `${tx(px)},${ty(pz)}`).join(' ');
      out += `<polygon points="${pts}" fill="${fill}" stroke="#e2e8f0" stroke-width="1"/>`;
    } else if (r.bounds) {
      const { x1, z1, x2, z2 } = r.bounds;
      out += `<rect x="${tx(x1)}" y="${ty(z1)}" width="${(x2 - x1) * scale}" height="${(z2 - z1) * scale}" fill="${fill}" stroke="#e2e8f0" stroke-width="1"/>`;
    }
  }

  // Structural infills, dashed overlays, annotations
  out += renderPlanOverlays(overlays, fid, activePreset, tx, ty, scale);

  // Parametric stairs schematic
  out += renderStairs2D(stairs, fid, activePreset, tx, ty, scale);

  // Parametric fixtures & furniture icons (respects plan.show: 'always' | 'furniture')
  out += renderFixtures2D(fixtures, fid, activePreset, showFurniture, tx, ty, scale, selectedFixtureId);

  // Walls + Openings (clickable)
  for (const w of walls) {
    const dx = w.x2 - w.x1;
    const dz = w.z2 - w.z1;
    const len = Math.hypot(dx, dz);
    if (len < 0.05) continue;

    const ux = dx / len;
    const uz = dz / len;
    const nx = -uz;
    const nz = ux;
    const isSel = selectedWallId === w.id;
    const wallScOv =
      activePreset && w.presetOverrides && Object.hasOwn(w.presetOverrides, activePreset)
        ? w.presetOverrides[activePreset]
        : null;
    const isRemoved =
      wallScOv && typeof wallScOv.removed === 'boolean'
        ? wallScOv.removed
        : Boolean(
            w.removed ||
            (Array.isArray(w.removedInScenarios) && w.removedInScenarios.includes(activePreset))
          );
    const thickness = w.thickness || 0.14;
    const sw = Math.max(4, thickness * scale);
    const baseStroke = isRemoved ? '#fca5a5' : w.exterior ? '#0f172a' : '#334155';
    const stroke = isSel ? '#06b6d4' : baseStroke;
    const selClass = isSel ? ' selected' : '';
    const dash = isRemoved ? 'stroke-dasharray="6 5"' : '';

    out += `<line class="wall-svg${selClass}" data-wall-id="${escapeXml(w.id)}" data-base-stroke="${baseStroke}" x1="${tx(w.x1)}" y1="${ty(w.z1)}" x2="${tx(w.x2)}" y2="${ty(w.z2)}" stroke="${stroke}" stroke-width="${sw}" stroke-linecap="square" ${dash}/>`;

    if (!isRemoved) {
      for (const op of (w.openings || []).filter(o => isActiveInPreset(o, activePreset))) {
        const scOv = op.presetOverrides?.[activePreset];
        const isDes = activePreset === 'desired';
        const opType = scOv?.type || (isDes && op.desiredType ? op.desiredType : op.type);
        const opStyle = scOv?.style || (isDes && op.desiredStyle ? op.desiredStyle : op.style);
        const opOff = scOv?.offset !== undefined ? scOv.offset : (isDes && op.desiredOffset !== undefined ? op.desiredOffset : op.offset);
        const opW = scOv?.width !== undefined ? scOv.width : (isDes && op.desiredWidth !== undefined ? op.desiredWidth : op.width);
        const ox1 = w.x1 + ux * opOff;
        const oz1 = w.z1 + uz * opOff;
        const ox2 = w.x1 + ux * (opOff + opW);
        const oz2 = w.z1 + uz * (opOff + opW);
        out += `<line x1="${tx(ox1)}" y1="${ty(oz1)}" x2="${tx(ox2)}" y2="${ty(oz2)}" stroke="#ffffff" stroke-width="${sw + 2}" pointer-events="none"/>`;

        if (opType === 'window') {
          const off = 2.6;
          out += `<line x1="${tx(ox1) + nx * off}" y1="${ty(oz1) + nz * off}" x2="${tx(ox2) + nx * off}" y2="${ty(oz2) + nz * off}" stroke="#0284c7" stroke-width="1.5" pointer-events="none"/>`;
          out += `<line x1="${tx(ox1) - nx * off}" y1="${ty(oz1) - nz * off}" x2="${tx(ox2) - nx * off}" y2="${ty(oz2) - nz * off}" stroke="#0284c7" stroke-width="1.5" pointer-events="none"/>`;
          out += `<line x1="${tx(ox1) + nx * 4}" y1="${ty(oz1) + nz * 4}" x2="${tx(ox1) - nx * 4}" y2="${ty(oz1) - nz * 4}" stroke="#0f172a" stroke-width="1.4" pointer-events="none"/>`;
          out += `<line x1="${tx(ox2) + nx * 4}" y1="${ty(oz2) + nz * 4}" x2="${tx(ox2) - nx * 4}" y2="${ty(oz2) - nz * 4}" stroke="#0f172a" stroke-width="1.4" pointer-events="none"/>`;
        } else if (opType === 'door') {
          const rPx = opW * scale;
          const lx = tx(ox1 + nx * opW);
          const ly = ty(oz1 + nz * opW);
          out += `<line x1="${tx(ox1)}" y1="${ty(oz1)}" x2="${lx}" y2="${ly}" stroke="#0f172a" stroke-width="2" pointer-events="none"/>`;
          out += `<path d="M ${lx} ${ly} A ${rPx} ${rPx} 0 0 1 ${tx(ox2)} ${ty(oz2)}" fill="none" stroke="#94a3b8" stroke-width="1.2" stroke-dasharray="3 3" pointer-events="none"/>`;
        }

        // Derived PVC strip curtain dashed line (synced with wall opening geometry)
        if (opStyle === 'pvc_strip_curtain' && showFurniture) {
          out += `<line x1="${tx(ox1)}" y1="${ty(oz1)}" x2="${tx(ox2)}" y2="${ty(oz2)}" stroke="#38bdf8" stroke-width="2.5" stroke-dasharray="4 3" pointer-events="none"/>`;
        }
      }

      // Recessed half-depth wall niches (cutouts on Side A or Side B)
      for (const n of (w.niches || []).filter(item => isActiveInPreset(item, activePreset))) {
        const nx1 = w.x1 + ux * n.offset;
        const nz1 = w.z1 + uz * n.offset;
        const nx2 = w.x1 + ux * (n.offset + n.width);
        const nz2 = w.z1 + uz * (n.offset + n.width);
        // Side B normal = (-uz, +ux) = (nx, nz); Side A normal = (+uz, -ux) = (-nx, -nz)
        const dir = n.side === 'A' ? -1 : 1;
        const depthPx = Math.max(2.5, sw * 0.48);
        const shiftPx = depthPx * 0.55;
        const mx1 = tx(nx1) + nx * dir * shiftPx;
        const my1 = ty(nz1) + nz * dir * shiftPx;
        const mx2 = tx(nx2) + nx * dir * shiftPx;
        const my2 = ty(nz2) + nz * dir * shiftPx;
        out += `<line x1="${mx1}" y1="${my1}" x2="${mx2}" y2="${my2}" stroke="#f8fafc" stroke-width="${depthPx}" pointer-events="none"/>`;
        out += `<line x1="${tx(nx1)}" y1="${ty(nz1)}" x2="${tx(nx2)}" y2="${ty(nz2)}" stroke="#475569" stroke-width="1" stroke-dasharray="3 2" pointer-events="none"/>`;
      }
    }
  }

  // Room Labels & Smoke Detectors
  if (showLabels) {
    for (const r of rooms) {
      if (r.smokeDetector) {
        out += `<circle cx="${tx(r.smokeDetector.x)}" cy="${ty(r.smokeDetector.z)}" r="5.5" fill="#dc2626" stroke="#fff" stroke-width="1.5"/>`;
      }
      if (r.labelPos) {
        out += `<text x="${tx(r.labelPos[0])}" y="${ty(r.labelPos[1])}" text-anchor="middle" font-size="12" font-weight="700" fill="#0f172a">${escapeXml(r.name)}</text>`;
        if (r.blueprintNote) {
          out += `<text x="${tx(r.labelPos[0])}" y="${ty(r.labelPos[1]) + 14}" text-anchor="middle" font-size="9.5" font-weight="600" fill="#64748b">${escapeXml(r.blueprintNote)}</text>`;
        }
      }
      if (r.secondaryLabel) {
        out += `<text x="${tx(r.secondaryLabel.pos[0])}" y="${ty(r.secondaryLabel.pos[1])}" text-anchor="middle" font-size="11" font-weight="700" fill="#334155">${escapeXml(r.secondaryLabel.text)}</text>`;
      }
    }
  }

  // Unit number callout pills along East margin when viewing All units
  if (activeUnit === 'all' && showLabels && house.unitsMeta) {
    for (const u of house.unitsMeta) {
      if (!u.floors.includes(fid)) continue;
      const midZ = (u.bounds.z1 + u.bounds.z2) / 2;
      const bx = tx(u.bounds.x2 + 0.55);
      const by = ty(midZ);
      out += `<g><rect x="${bx - 24}" y="${by - 12}" width="48" height="24" rx="6" fill="#0f172a"/><text x="${bx}" y="${by + 4}" text-anchor="middle" font-size="11" font-weight="800" fill="#fff">${escapeXml(u.label)}</text></g>`;
    }
  }

  // Metric Dimensions, Scale Bar & North Arrow
  if (showDimensions) {
    const dimBounds = unitMeta ? unitMeta.bounds : { x1: 0, z1: 0, x2: house.footprint?.width || 6.2, z2: house.footprint?.depth || 6.4 };
    const x1 = activeUnit === 'all' ? focusBounds.x1 : dimBounds.x1;
    const z1 = activeUnit === 'all' ? focusBounds.z1 : dimBounds.z1;
    const x2 = activeUnit === 'all' ? focusBounds.x2 : dimBounds.x2;
    const z2 = activeUnit === 'all' ? focusBounds.z2 : dimBounds.z2;
    const fw = x2 - x1;
    const fd = z2 - z1;
    out += `
      <line x1="${tx(x1)}" y1="${ty(z2 + 0.35)}" x2="${tx(x2)}" y2="${ty(z2 + 0.35)}" stroke="#334155" stroke-width="1.2"/>
      <line x1="${tx(x1)}" y1="${ty(z2 + 0.25)}" x2="${tx(x1)}" y2="${ty(z2 + 0.45)}" stroke="#334155" stroke-width="1.2"/>
      <line x1="${tx(x2)}" y1="${ty(z2 + 0.25)}" x2="${tx(x2)}" y2="${ty(z2 + 0.45)}" stroke="#334155" stroke-width="1.2"/>
      <text x="${tx((x1 + x2) / 2)}" y="${ty(z2 + 0.55)}" text-anchor="middle" font-size="11.5" font-weight="700" fill="#0f172a">${fw.toFixed(2)} m</text>

      <line x1="${tx(x1 - 0.48)}" y1="${ty(z1)}" x2="${tx(x1 - 0.48)}" y2="${ty(z2)}" stroke="#334155" stroke-width="1.2"/>
      <line x1="${tx(x1 - 0.58)}" y1="${ty(z1)}" x2="${tx(x1 - 0.38)}" y2="${ty(z1)}" stroke="#334155" stroke-width="1.2"/>
      <line x1="${tx(x1 - 0.58)}" y1="${ty(z2)}" x2="${tx(x1 - 0.38)}" y2="${ty(z2)}" stroke="#334155" stroke-width="1.2"/>
      <text x="${tx(x1 - 0.68)}" y="${ty((z1 + z2) / 2)}" text-anchor="middle" font-size="11.5" font-weight="700" fill="#0f172a" transform="rotate(-90 ${tx(x1 - 0.68)} ${ty((z1 + z2) / 2)})">${fd.toFixed(2)} m</text>

      <!-- North Compass -->
      <g transform="translate(${tx(x2 + 0.55)}, ${ty(z1 + 0.55)})">
        <circle r="18" fill="#fff" stroke="#cbd5e1" stroke-width="1.2"/>
        <polygon points="0,-12 5,4 0,0 -5,4" fill="#0f172a"/>
        <text y="-15" text-anchor="middle" font-size="10" font-weight="800" fill="#0f172a">N</text>
      </g>

      <!-- Scale Bar (2m) -->
      <g transform="translate(${tx(x2 - 2.0)}, ${ty(z2 + 0.85)})">
        <rect x="0" y="0" width="${scale}" height="6" fill="#0f172a"/>
        <rect x="${scale}" y="0" width="${scale}" height="6" fill="#fff" stroke="#0f172a" stroke-width="1"/>
        <text x="0" y="18" font-size="9.5" fill="#475569">0</text>
        <text x="${scale}" y="18" text-anchor="middle" font-size="9.5" fill="#475569">1m</text>
        <text x="${scale * 2}" y="18" text-anchor="middle" font-size="9.5" fill="#475569">2m</text>
      </g>
    `;
  }

  if (!skipOverlayLayers) {
    out += '<g id="plan-measure-layer" pointer-events="none"></g><g id="plan-pins-layer"></g>';
  }

  svgEl.innerHTML = out;
}
