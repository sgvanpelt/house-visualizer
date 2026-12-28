import * as THREE from 'three';
import { getMaterial } from '../materials/proceduralMaterials.js';
import { createInstancedGroup } from './geometryBatcher.js';

/**
 * Resolve effective Side A / Side B material keys taking active renovation preset into account.
 * Explicit user overrides (manualMatA / manualMatB) from the Renovation Studio take precedence.
 */
export function resolveWallMaterials(wall, house, preset) {
  const overrides = house?.renovationPresets?.[preset]?.roomOverrides || {};

  let matA = wall.manualMatA || wall.sideA || 'white_plaster';
  let matB = wall.manualMatB || wall.sideB || 'white_plaster';

  if (!wall.manualMatA && wall.sideARoom && Object.hasOwn(overrides, wall.sideARoom) && overrides[wall.sideARoom]?.wallMaterial) {
    matA = overrides[wall.sideARoom].wallMaterial;
  }
  if (!wall.manualMatB && wall.sideBRoom && Object.hasOwn(overrides, wall.sideBRoom) && overrides[wall.sideBRoom]?.wallMaterial) {
    matB = overrides[wall.sideBRoom].wallMaterial;
  }

  return { matA, matB };
}

/**
 * Resolve effective door/opening style taking preset overrides into account.
 */
function resolveOpeningStyle(opening, house, preset) {
  if (preset === 'desired' && opening.desiredStyle) {
    return opening.desiredStyle;
  }
  const overrides = house?.renovationPresets?.[preset]?.roomOverrides || {};
  if (opening.roomId && Object.hasOwn(overrides, opening.roomId) && overrides[opening.roomId]?.doorStyle) {
    return overrides[opening.roomId].doorStyle;
  }
  return opening.style || 'flush_white';
}

function resolveOpeningType(opening, preset) {
  if (preset === 'desired' && opening.desiredType) {
    return opening.desiredType;
  }
  return opening.type;
}

function resolveOpeningDims(opening, preset) {
  const isDes = preset === 'desired';
  return {
    offset: isDes && opening.desiredOffset !== undefined ? opening.desiredOffset : opening.offset,
    width: isDes && opening.desiredWidth !== undefined ? opening.desiredWidth : opening.width,
    height: isDes && opening.desiredHeight !== undefined ? opening.desiredHeight : opening.height,
    sill: isDes && opening.desiredSill !== undefined ? opening.desiredSill : opening.sill
  };
}

/**
 * Sample points left-to-right along a smooth circular segmental arch from
 * (xStart, yTop - archRise) through apex (midX, yTop) to (xEnd, yTop - archRise).
 */
function sampleArchPoints(xStart, xEnd, yTop, archRise, segments = 16) {
  const w = xEnd - xStart;
  const hw = w / 2;
  const rise = Math.max(0.01, Math.min(archRise, hw * 0.95));
  const cx = (xStart + xEnd) / 2;
  const r = (hw * hw + rise * rise) / (2 * rise);
  const yCenter = yTop - r;
  const halfTheta = Math.asin(Math.min(1, hw / r));
  const pts = [];
  for (let i = 0; i <= segments; i++) {
    const theta = -halfTheta + (i / segments) * (2 * halfTheta);
    pts.push([cx + r * Math.sin(theta), yCenter + r * Math.cos(theta)]);
  }
  return pts;
}

function makeArchedPanelShape(xStart, xEnd, yBottom, yTop, archRise, segments = 16) {
  const s = new THREE.Shape();
  const pts = sampleArchPoints(xStart, xEnd, yTop, archRise, segments);
  s.moveTo(xStart, yBottom);
  s.lineTo(xEnd, yBottom);
  for (let i = pts.length - 1; i >= 0; i--) {
    s.lineTo(pts[i][0], pts[i][1]);
  }
  s.closePath();
  return s;
}

function buildSlabShape(len, h, floorOpenings, windowOpenings) {
  const sortedFloor = [...floorOpenings].sort((a, b) => a.xStart - b.xStart);

  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  let cursorX = 0;
  let endedOpen = false;
  for (const fo of sortedFloor) {
    if (fo.xStart > cursorX + 0.01) {
      shape.lineTo(fo.xStart, 0);
    }
    if (fo.archRise > 0.01 && fo.xEnd < len - 0.04) {
      const archPts = sampleArchPoints(fo.xStart, fo.xEnd, fo.yTop, fo.archRise, 18);
      for (const [ax, ay] of archPts) {
        shape.lineTo(ax, ay);
      }
      shape.lineTo(fo.xEnd, 0);
      cursorX = fo.xEnd;
    } else {
      shape.lineTo(fo.xStart, fo.yTop);
      if (fo.xEnd >= len - 0.04) {
        shape.lineTo(len, fo.yTop);
        endedOpen = true;
        cursorX = len;
        break;
      } else {
        shape.lineTo(fo.xEnd, fo.yTop);
        shape.lineTo(fo.xEnd, 0);
        cursorX = fo.xEnd;
      }
    }
  }
  if (!endedOpen) {
    shape.lineTo(len, 0);
  }
  shape.lineTo(len, h);
  shape.lineTo(0, h);
  shape.closePath();

  // Strictly-interior window / elevated niche holes (never collinear with outer boundary)
  for (const wo of windowOpenings) {
    const hole = new THREE.Path();
    if (wo.archRise > 0.01) {
      const archPts = sampleArchPoints(wo.xStart, wo.xEnd, wo.yTop, wo.archRise, 18);
      hole.moveTo(wo.xStart, wo.yBottom);
      hole.lineTo(wo.xEnd, wo.yBottom);
      for (let i = archPts.length - 1; i >= 0; i--) {
        hole.lineTo(archPts[i][0], archPts[i][1]);
      }
    } else {
      hole.moveTo(wo.xStart, wo.yBottom);
      hole.lineTo(wo.xEnd, wo.yBottom);
      hole.lineTo(wo.xEnd, wo.yTop);
      hole.lineTo(wo.xStart, wo.yTop);
    }
    hole.closePath();
    shape.holes.push(hole);
  }

  return shape;
}

function getOpeningArchRise(op, style) {
  if (op.archRise !== undefined) return op.archRise;
  if (style === 'arched_grey_panel' || style === 'arched_white') return 0.16;
  return 0;
}

/**
 * Build a dual half-thickness ExtrudeGeometry wall with zero z-fighting,
 * crisp frames/casings, blinds/doors/string curtains, recessed wall niches,
 * and passable collision segments.
 *
 * Floor-level openings (doors & passages) are carved directly into the outer wall contour
 * (never as holes touching y=0) so ExtrudeGeometry never creates coplanar bottom triangles
 * across doorway thresholds.
 *
 * Orientation convention (alpha = -atan2(dz, dx)):
 *   local +X = tangent from (x1,z1) -> (x2,z2)
 *   local -Z (meshA, [-halfT, 0]) = Side A normal (+uz, -ux)
 *   local +Z (meshB, [0, +halfT]) = Side B normal (-uz, +ux)
 */
export function buildWallMesh(wall, floorData, context) {
  const { house, preset, selectedWallId, wallHitMeshes, collisionSegments } = context;

  const group = new THREE.Group();
  const dx = wall.x2 - wall.x1;
  const dz = wall.z2 - wall.z1;
  const len = Math.hypot(dx, dz);
  if (len < 0.05) return group;

  // Tiny 2mm height offset for N-S walls eliminates corner top-cap z-fighting in 3D dollhouse mode
  const isNorthSouth = Math.abs(dz) > Math.abs(dx);
  const baseH = wall.height ?? floorData.ceilingHeight;
  const h = baseH - (isNorthSouth ? 0.002 : 0);
  const y0 = wall.unitElevation ?? floorData.elevation;
  const thickness = wall.thickness || 0.14;
  const halfT = thickness / 2;
  const angle = Math.atan2(dz, dx);

  const openings = (wall.openings || []).filter(op => !op.presetOnly || op.presetOnly === preset);
  const niches = (wall.niches || []).filter(n => !n.presetOnly || n.presetOnly === preset);

  // Separate floor-level openings (doors & passages) from elevated openings (windows)
  const floorOpenings = [];
  const windowOpenings = [];

  for (const op of openings) {
    const opType = resolveOpeningType(op, preset);
    const dims = resolveOpeningDims(op, preset);
    const style = resolveOpeningStyle(op, house, preset);
    const xStart = Math.max(0.03, Math.min(len - 0.1, dims.offset));
    const rawEnd = xStart + dims.width;
    const xEnd = rawEnd >= len - 0.04 ? len : Math.min(len - 0.03, rawEnd);
    const yBottom = opType === 'window' ? Math.max(0.05, dims.sill ?? 0.85) : 0.0;
    const yTop = Math.min(h - 0.05, yBottom + dims.height);
    if (xEnd - xStart <= 0.08 || yTop - yBottom <= 0.1) continue;

    const archRise = getOpeningArchRise(op, style);
    if (yBottom <= 0.02) {
      floorOpenings.push({ xStart, xEnd, yTop, archRise });
    } else {
      windowOpenings.push({ xStart, xEnd, yBottom, yTop, archRise });
    }
  }

  // Per-side recessed niches carve only Side A or Side B half-slab, leaving opposite side solid
  const floorA = [...floorOpenings];
  const winA = [...windowOpenings];
  const floorB = [...floorOpenings];
  const winB = [...windowOpenings];

  for (const n of niches) {
    const xStart = Math.max(0.03, Math.min(len - 0.1, n.offset));
    const xEnd = Math.min(len - 0.03, xStart + n.width);
    const yBottom = Math.max(0, n.sill ?? 0);
    const yTop = Math.min(h - 0.05, yBottom + n.height);
    if (xEnd - xStart <= 0.08 || yTop - yBottom <= 0.1) continue;
    const entry = { xStart, xEnd, yBottom, yTop, archRise: n.archRise ?? 0 };
    const side = n.side || 'B';
    if (side === 'A') {
      if (yBottom <= 0.02) floorA.push(entry);
      else winA.push(entry);
    } else {
      if (yBottom <= 0.02) floorB.push(entry);
      else winB.push(entry);
    }
  }

  const isSelected = selectedWallId === wall.id && (context.allowSelectionHighlight ?? true);
  const isRemoved = !!wall.removed;
  const { matA: matAKey, matB: matBKey } = resolveWallMaterials(wall, house, preset);

  const mA = isRemoved
    ? getMaterial('removed_ghost')
    : isSelected
      ? getMaterial('selected_cyan')
      : getMaterial(matAKey);
  const mB = isRemoved
    ? getMaterial('removed_ghost')
    : isSelected
      ? getMaterial('selected_cyan')
      : getMaterial(matBKey);

  const hasSideSpecificNiches = niches.length > 0;
  const canMergeBothSides = !hasSideSpecificNiches && !isRemoved && !isSelected && mA === mB;

  if (canMergeBothSides) {
    const extrudeGeo = new THREE.ExtrudeGeometry(buildSlabShape(len, h, floorA, winA), {
      depth: thickness,
      bevelEnabled: false
    });
    const mesh = new THREE.Mesh(extrudeGeo, mA);
    mesh.position.z = -halfT;
    mesh.castShadow = !isRemoved;
    mesh.receiveShadow = !isRemoved;
    mesh.userData.wallId = wall.id;
    group.add(mesh);
    wallHitMeshes.push(mesh);
  } else {
    const extrudeGeoA = new THREE.ExtrudeGeometry(buildSlabShape(len, h, floorA, winA), {
      depth: halfT,
      bevelEnabled: false
    });
    const extrudeGeoB = hasSideSpecificNiches
      ? new THREE.ExtrudeGeometry(buildSlabShape(len, h, floorB, winB), {
          depth: halfT,
          bevelEnabled: false
        })
      : extrudeGeoA;

    // Side A slab (-halfT to 0 in local Z)
    const meshA = new THREE.Mesh(extrudeGeoA, mA);
    meshA.position.z = -halfT;
    meshA.castShadow = !isRemoved;
    meshA.receiveShadow = !isRemoved;
    meshA.userData.wallId = wall.id;

    // Side B slab (0 to +halfT in local Z)
    const meshB = new THREE.Mesh(extrudeGeoB, mB);
    meshB.position.z = 0;
    meshB.castShadow = !isRemoved;
    meshB.receiveShadow = !isRemoved;
    meshB.userData.wallId = wall.id;

    group.add(meshA, meshB);
    wallHitMeshes.push(meshA, meshB);
  }

  // Back wall plaster finish inside recessed niches so opposite-side finish (e.g. bathroom tile) never shows through
  if (!isRemoved && niches.length > 0) {
    for (const n of niches) {
      const xStart = Math.max(0.03, Math.min(len - 0.1, n.offset));
      const xEnd = Math.min(len - 0.03, xStart + n.width);
      const yBottom = Math.max(0, n.sill ?? 0);
      const yTop = Math.min(h - 0.05, yBottom + n.height);
      if (xEnd - xStart <= 0.08 || yTop - yBottom <= 0.1) continue;
      const side = n.side || 'B';
      const backMat = n.backMaterial ? getMaterial(n.backMaterial) : side === 'A' ? mA : mB;
      const backShape =
        (n.archRise ?? 0) > 0.01
          ? makeArchedPanelShape(xStart - 0.004, xEnd + 0.004, yBottom, yTop + 0.004, n.archRise, 18)
          : (() => {
              const s = new THREE.Shape();
              s.moveTo(xStart - 0.004, yBottom);
              s.lineTo(xEnd + 0.004, yBottom);
              s.lineTo(xEnd + 0.004, yTop + 0.004);
              s.lineTo(xStart - 0.004, yTop + 0.004);
              s.closePath();
              return s;
            })();
      const backMesh = new THREE.Mesh(
        new THREE.ExtrudeGeometry(backShape, { depth: 0.006, bevelEnabled: false }),
        backMat
      );
      backMesh.position.z = side === 'A' ? -0.008 : 0.002;
      backMesh.receiveShadow = true;
      group.add(backMesh);
    }
  }

  if (!isRemoved) {
    const trimMat = getMaterial('white_trim');

    for (const op of openings) {
      const opType = resolveOpeningType(op, preset);
      const dims = resolveOpeningDims(op, preset);
      const ow = dims.width;
      const oy = opType === 'window' ? (dims.sill ?? 0.85) : 0;
      const oh = Math.min(dims.height, h - oy - 0.04);
      const cx = dims.offset + ow / 2;
      const frameT = thickness + 0.032;
      const style = resolveOpeningStyle(op, house, preset);
      const archRise = getOpeningArchRise(op, style);

      // Frameless passage (Desired renovation): clean plastered drywall opening with NO wooden doorframe or door leaf
      if (style === 'frameless_passage') {
        continue;
      }

      // Perimeter casing (skipped for real arched plaster-reveal doors which build their own curved inset frame)
      const jambLift = oy === 0 ? 0.004 : 0;
      const jambH = Math.max(0.1, oh - jambLift);
      const isTrueArchedDoor =
        opType === 'door' &&
        archRise > 0.01 &&
        (style === 'arched_grey_panel' || style === 'arched_white');

      if (!isTrueArchedDoor) {
        const topBar = new THREE.Mesh(new THREE.BoxGeometry(ow + 0.08, 0.05, frameT), trimMat);
        topBar.position.set(cx, oy + oh, 0);
        const leftBar = new THREE.Mesh(new THREE.BoxGeometry(0.05, jambH, frameT - 0.004), trimMat);
        leftBar.position.set(dims.offset, oy + jambLift + jambH / 2, 0);
        const rightBar = new THREE.Mesh(new THREE.BoxGeometry(0.05, jambH, frameT - 0.004), trimMat);
        rightBar.position.set(dims.offset + ow, oy + jambLift + jambH / 2, 0);
        group.add(topBar, leftBar, rightBar);
      }

      if (opType === 'window') {
        const isExtWest = wall.exterior && (style === 'dutch_street_transom' || style === 'double_casement_white' || op.blinds === 'black_venetian');
        const isDarkFrame = style === 'dark_store_window' || style === 'dark_casement';
        const frameMat = isDarkFrame ? getMaterial('dark_metal') : trimMat;
        const sillMat = style === '4pane_oak_sill' ? getMaterial('oak_wood') : isExtWest ? getMaterial('dark_stone_sill') : frameMat;
        const sillH = isExtWest ? 0.075 : 0.04;
        const sill = new THREE.Mesh(new THREE.BoxGeometry(ow + 0.12, sillH, frameT + (isExtWest ? 0.11 : 0.08)), sillMat);
        sill.position.set(cx, oy - (isExtWest ? 0.02 : 0), isExtWest ? 0.025 : 0);
        group.add(sill);

        // Exterior brick soldier-course lintel hint above street windows
        if (isExtWest && style !== 'dutch_stained_glass') {
          const lintel = new THREE.Mesh(
            new THREE.BoxGeometry(ow + 0.1, 0.14, 0.025),
            getMaterial('dutch_brown_brick')
          );
          lintel.position.set(cx, oy + oh + 0.085, halfT + 0.008);
          group.add(lintel);
        }

        const isFrosted = style === 'frosted_interior' || style === 'frosted_high';
        const isDarkStore = style === 'dutch_stained_glass' || style === 'dark_store_window';
        if (isDarkStore) {
          // Recessed dark interior backing (6-8 mm behind clear glazing to prevent z-fighting)
          const darkBack = new THREE.Mesh(
            new THREE.BoxGeometry(ow - 0.05, oh - 0.05, 0.012),
            getMaterial('exterior_window_dark')
          );
          darkBack.position.set(cx, oy + oh / 2, -0.012);
          group.add(darkBack);
        }
        const pane = new THREE.Mesh(
          new THREE.BoxGeometry(ow - 0.04, oh - 0.04, 0.016),
          getMaterial(isFrosted ? 'frosted_glass' : 'glass')
        );
        pane.position.set(cx, oy + oh / 2, isDarkStore ? 0.012 : 0);
        if (style !== 'pass_through_window') {
          group.add(pane);
        }

        if (style === 'kitchen_stained_glass') {
          // Bright double-casement kitchen window visible from BOTH inside and outside:
          // clear middle glazing, frosted lower privacy glass, glowing stained-glass transom (zero z-overlap!)
          const transomRatio = 0.72;
          const transomY = oy + oh * transomRatio;
          const transH = oh * (1 - transomRatio) - 0.03;
          const lowH = oh * transomRatio;
          const frostH = lowH * 0.48;
          const clearH = Math.max(0.1, lowH - frostH - 0.04);

          // Remove single full-height pane overlap by resizing/moving it? No, replace cleanly by drawing proud double-sided panes!
          pane.visible = false;

          const sgPane = new THREE.Mesh(
            new THREE.BoxGeometry(ow - 0.06, transH, 0.022),
            getMaterial('stained_glass_bright')
          );
          sgPane.position.set(cx, transomY + transH / 2 + 0.015, 0);

          const clearPane = new THREE.Mesh(
            new THREE.BoxGeometry(ow - 0.06, clearH, 0.016),
            getMaterial('glass')
          );
          clearPane.position.set(cx, oy + frostH + 0.02 + clearH / 2, 0);

          const frostPane = new THREE.Mesh(
            new THREE.BoxGeometry(ow - 0.06, frostH, 0.02),
            getMaterial('frosted_glass')
          );
          frostPane.position.set(cx, oy + frostH / 2 + 0.02, 0);

          const transBar = new THREE.Mesh(new THREE.BoxGeometry(ow - 0.02, 0.055, frameT), frameMat);
          transBar.position.set(cx, transomY, 0);
          const mv = new THREE.Mesh(new THREE.BoxGeometry(0.05, lowH, 0.055), frameMat);
          mv.position.set(cx, oy + lowH / 2, 0);
          const frostBar = new THREE.Mesh(new THREE.BoxGeometry(ow - 0.04, 0.032, 0.042), frameMat);
          frostBar.position.set(cx, oy + frostH + 0.02, 0);
          group.add(sgPane, clearPane, frostPane, transBar, mv, frostBar);
        } else if (style === 'dutch_stained_glass') {
          // Colorful stained-glass (glas-in-lood) transom panel in upper 28% + 6-pane white muntins
          const transomRatio = 0.72;
          const transomY = oy + oh * transomRatio;
          const transH = oh * (1 - transomRatio) - 0.03;
          const sgPane = new THREE.Mesh(
            new THREE.BoxGeometry(ow - 0.06, transH, 0.014),
            getMaterial('stained_glass_transom')
          );
          sgPane.position.set(cx, transomY + transH / 2 + 0.015, 0.022);
          const transBar = new THREE.Mesh(new THREE.BoxGeometry(ow - 0.02, 0.055, frameT), frameMat);
          transBar.position.set(cx, transomY, 0);
          const mv = new THREE.Mesh(new THREE.BoxGeometry(0.04, oh - 0.04, 0.055), frameMat);
          mv.position.set(cx, oy + oh / 2, 0.012);
          const lowH = oh * transomRatio;
          const mh1 = new THREE.Mesh(new THREE.BoxGeometry(ow - 0.04, 0.034, 0.046), frameMat);
          mh1.position.set(cx, oy + lowH * 0.34, 0.012);
          const mh2 = new THREE.Mesh(new THREE.BoxGeometry(ow - 0.04, 0.034, 0.046), frameMat);
          mh2.position.set(cx, oy + lowH * 0.67, 0.012);
          group.add(sgPane, transBar, mv, mh1, mh2);
        } else if (style === 'dark_store_window') {
          // Dark charcoal storefront window frame + horizontal mid-transom bar (Photo 1: 1c 0F)
          const fBarT = 0.06;
          const topF = new THREE.Mesh(new THREE.BoxGeometry(ow + 0.04, fBarT, frameT + 0.02), frameMat);
          topF.position.set(cx, oy + oh - 0.02, 0);
          const botF = new THREE.Mesh(new THREE.BoxGeometry(ow + 0.04, fBarT, frameT + 0.02), frameMat);
          botF.position.set(cx, oy + 0.02, 0);
          const lF = new THREE.Mesh(new THREE.BoxGeometry(fBarT, oh, frameT + 0.02), frameMat);
          lF.position.set(cx - ow / 2 + 0.02, oy + oh / 2, 0);
          const rF = new THREE.Mesh(new THREE.BoxGeometry(fBarT, oh, frameT + 0.02), frameMat);
          rF.position.set(cx + ow / 2 - 0.02, oy + oh / 2, 0);
          const midBar = new THREE.Mesh(new THREE.BoxGeometry(ow - 0.02, 0.055, frameT + 0.02), frameMat);
          midBar.position.set(cx, oy + oh * 0.42, 0.008);
          group.add(topF, botF, lF, rF, midBar);
        } else if (style === 'dark_casement') {
          // Dark charcoal double casement frame (Photo 1: 1c 1F)
          const fBarT = 0.055;
          const topF = new THREE.Mesh(new THREE.BoxGeometry(ow + 0.02, fBarT, frameT + 0.01), frameMat);
          topF.position.set(cx, oy + oh - 0.02, 0);
          const botF = new THREE.Mesh(new THREE.BoxGeometry(ow + 0.02, fBarT, frameT + 0.01), frameMat);
          botF.position.set(cx, oy + 0.02, 0);
          const lF = new THREE.Mesh(new THREE.BoxGeometry(fBarT, oh, frameT + 0.01), frameMat);
          lF.position.set(cx - ow / 2 + 0.02, oy + oh / 2, 0);
          const rF = new THREE.Mesh(new THREE.BoxGeometry(fBarT, oh, frameT + 0.01), frameMat);
          rF.position.set(cx + ow / 2 - 0.02, oy + oh / 2, 0);
          const mv = new THREE.Mesh(new THREE.BoxGeometry(0.045, oh - 0.04, frameT + 0.01), frameMat);
          mv.position.set(cx, oy + oh / 2, 0.005);
          group.add(topF, botF, lF, rF, mv);
        } else if (op.blinds === 'black_venetian' || style === 'venetian_black' || style === 'dutch_street_transom') {
          const blindMat = getMaterial('black_blind');
          const upperLimit = style === 'dutch_street_transom' ? oh * 0.68 : oh - 0.06;
          const slatMatrices = [];
          for (let s = 0.08; s < upperLimit; s += 0.09) {
            slatMatrices.push(new THREE.Matrix4().makeTranslation(cx, oy + s, -0.03));
          }
          if (slatMatrices.length > 0) {
            const slats = createInstancedGroup(
              new THREE.BoxGeometry(ow - 0.06, 0.028, 0.03),
              blindMat,
              slatMatrices,
              { castShadow: false, receiveShadow: false, name: 'venetian_blind_slats' }
            );
            group.add(slats);
          }
          if (style === 'dutch_street_transom') {
            // Classic Dutch horizontal upper transom bar + vertical mullion in upper transom pane
            const transomY = oy + oh * 0.68;
            const transBar = new THREE.Mesh(new THREE.BoxGeometry(ow - 0.02, 0.055, frameT - 0.01), trimMat);
            transBar.position.set(cx, transomY, 0);
            const upperH = oh * 0.32 - 0.04;
            const upperV = new THREE.Mesh(new THREE.BoxGeometry(0.035, Math.max(0.1, upperH), 0.04), trimMat);
            upperV.position.set(cx, transomY + upperH / 2 + 0.02, 0);
            group.add(transBar, upperV);
          }
        } else if (style === '4pane_oak_sill' || style === 'double_casement_white') {
          const mullionV = new THREE.Mesh(new THREE.BoxGeometry(0.04, oh - 0.04, 0.046), trimMat);
          mullionV.position.set(cx, oy + oh / 2, 0);
          group.add(mullionV);
          if (style === '4pane_oak_sill') {
            const mullionH = new THREE.Mesh(new THREE.BoxGeometry(ow - 0.04, 0.04, 0.038), trimMat);
            mullionH.position.set(cx, oy + oh * 0.56, 0);
            group.add(mullionH);
          }
        } else if (style === 'double_casement_white_sash') {
          // Classic Dutch white double casement with crisp twin inner sash frames & center mullion (1c 1F living)
          const mullionV = new THREE.Mesh(new THREE.BoxGeometry(0.06, oh - 0.04, frameT - 0.02), trimMat);
          mullionV.position.set(cx, oy + oh / 2, 0);
          group.add(mullionV);
          const sashW = (ow - 0.1) / 2;
          const sashH = oh - 0.08;
          const sashBar = 0.042;
          const sashD = 0.048;
          [-1, 1].forEach(dir => {
            const scx = cx + dir * (sashW / 2 + 0.03);
            const sTop = new THREE.Mesh(new THREE.BoxGeometry(sashW, sashBar, sashD), trimMat);
            sTop.position.set(scx, oy + oh - 0.04 - sashBar / 2, -0.008);
            const sBot = new THREE.Mesh(new THREE.BoxGeometry(sashW, sashBar, sashD), trimMat);
            sBot.position.set(scx, oy + 0.04 + sashBar / 2, -0.008);
            const sL = new THREE.Mesh(new THREE.BoxGeometry(sashBar, sashH, sashD), trimMat);
            sL.position.set(scx - sashW / 2 + sashBar / 2, oy + oh / 2, -0.008);
            const sR = new THREE.Mesh(new THREE.BoxGeometry(sashBar, sashH, sashD), trimMat);
            sR.position.set(scx + sashW / 2 - sashBar / 2, oy + oh / 2, -0.008);
            group.add(sTop, sBot, sL, sR);
          });
          // Small interior casement handle on center-left sash stile
          const latch = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.095, 0.045), getMaterial('chrome'));
          latch.position.set(cx - 0.045, oy + oh * 0.28, -0.042);
          group.add(latch);
        } else if (style === 'white_frosted_french_door') {
          // Single full-height white-framed glazed door leaf with lower frosted privacy glass & upper clear glass
          pane.visible = false;
          const stileW = 0.085;
          const topRailH = 0.085;
          const botRailH = 0.1;
          const leafD = 0.052;
          const innerW = Math.max(0.2, ow - stileW * 2);
          const glassBot = oy + botRailH;
          const glassTop = oy + oh - topRailH;
          const glassTotalH = Math.max(0.4, glassTop - glassBot);
          const frostRatio = 0.48;
          const frostH = glassTotalH * frostRatio;
          const clearH = Math.max(0.2, glassTotalH - frostH);

          const stL = new THREE.Mesh(new THREE.BoxGeometry(stileW, oh - 0.02, leafD), trimMat);
          stL.position.set(dims.offset + stileW / 2 + 0.015, oy + oh / 2, -0.008);
          const stR = new THREE.Mesh(new THREE.BoxGeometry(stileW, oh - 0.02, leafD), trimMat);
          stR.position.set(dims.offset + ow - stileW / 2 - 0.015, oy + oh / 2, -0.008);
          const rTop = new THREE.Mesh(new THREE.BoxGeometry(ow - 0.03, topRailH, leafD), trimMat);
          rTop.position.set(cx, oy + oh - topRailH / 2 - 0.01, -0.008);
          const rBot = new THREE.Mesh(new THREE.BoxGeometry(ow - 0.03, botRailH, leafD), trimMat);
          rBot.position.set(cx, oy + botRailH / 2 + 0.01, -0.008);

          const frostPane = new THREE.Mesh(
            new THREE.BoxGeometry(innerW + 0.01, frostH, 0.016),
            getMaterial('frosted_glass')
          );
          frostPane.position.set(cx, glassBot + frostH / 2, -0.006);

          const clearPane = new THREE.Mesh(
            new THREE.BoxGeometry(innerW + 0.01, clearH, 0.014),
            getMaterial('glass')
          );
          clearPane.position.set(cx, glassBot + frostH + clearH / 2, -0.006);

          // White lever handle on South/left stile facing interior (-Z local for West wall)
          const handlePlate = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.14, 0.016), trimMat);
          handlePlate.position.set(dims.offset + ow - 0.062, oy + 0.96, -0.04);
          const handleLever = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.02, 0.055), trimMat);
          handleLever.position.set(dims.offset + ow - 0.095, oy + 0.98, -0.062);

          group.add(stL, stR, rTop, rBot, frostPane, clearPane, handlePlate, handleLever);
        } else if (style === 'roller_blind_cream') {
          // Horizontal rectangular white window with interior cream roller blind pulled down (1c 2F 3.07 East, Photo 2)
          const blindMat = getMaterial('cream_roller_blind');
          const chromeMat = getMaterial('chrome');
          // Subtle inner window sash behind blind
          const mullionV = new THREE.Mesh(new THREE.BoxGeometry(0.038, oh - 0.04, 0.036), trimMat);
          mullionV.position.set(cx, oy + oh / 2, -0.015);
          // Interior roller tube at top of window recess (+Z faces West into 3.07 on East wall)
          const blindZ = halfT - 0.018;
          const rollerTube = new THREE.Mesh(
            new THREE.CylinderGeometry(0.022, 0.022, ow - 0.02, 14),
            trimMat
          );
          rollerTube.rotation.z = Math.PI / 2;
          rollerTube.position.set(cx, oy + oh - 0.025, blindZ + 0.016);
          // End brackets
          [-1, 1].forEach(dir => {
            const br = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.042, 0.038), chromeMat);
            br.position.set(cx + dir * (ow / 2 - 0.012), oy + oh - 0.025, blindZ + 0.012);
            group.add(br);
          });
          // Cream roller blind fabric leaving tiny 2.5cm daylight slivers on left/right edges
          const blindH = Math.max(0.18, oh - 0.075);
          const blindSheet = new THREE.Mesh(
            new THREE.BoxGeometry(ow - 0.09, blindH, 0.01),
            blindMat
          );
          blindSheet.position.set(cx, oy + 0.045 + blindH / 2, blindZ + 0.008);
          // Weighted bottom hem bar
          const hemBar = new THREE.Mesh(new THREE.BoxGeometry(ow - 0.088, 0.022, 0.016), trimMat);
          hemBar.position.set(cx, oy + 0.045, blindZ + 0.01);
          // Thin white pull-chain hanging down North/left edge
          const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, oh * 0.92, 6), trimMat);
          chain.position.set(dims.offset + 0.032, oy + oh * 0.45, blindZ + 0.016);
          group.add(mullionV, rollerTube, blindSheet, hemBar, chain);
        } else if (style === 'anthracite_screen_casement') {
          // White outer casement frame with dark anthracite insect-screen inner sashes (1c 2F terrace window)
          const anthMat = getMaterial('dark_metal');
          const scrMat = getMaterial('anthracite_screen');
          const frameD = frameT + 0.01;
          const border = 0.055;
          const sTop = new THREE.Mesh(new THREE.BoxGeometry(ow - 0.02, border, frameD), anthMat);
          sTop.position.set(cx, oy + oh - border / 2 - 0.01, 0.012);
          const sBot = new THREE.Mesh(new THREE.BoxGeometry(ow - 0.02, border, frameD), anthMat);
          sBot.position.set(cx, oy + border / 2 + 0.01, 0.012);
          const sL = new THREE.Mesh(new THREE.BoxGeometry(border, oh - 0.02, frameD), anthMat);
          sL.position.set(cx - ow / 2 + border / 2 + 0.01, oy + oh / 2, 0.012);
          const sR = new THREE.Mesh(new THREE.BoxGeometry(border, oh - 0.02, frameD), anthMat);
          sR.position.set(cx + ow / 2 - border / 2 - 0.01, oy + oh / 2, 0.012);
          const sMid = new THREE.Mesh(new THREE.BoxGeometry(0.085, oh - 0.04, frameD + 0.008), anthMat);
          sMid.position.set(cx, oy + oh / 2, 0.016);
          const screenL = new THREE.Mesh(
            new THREE.BoxGeometry((ow - 0.2) / 2, oh - 0.14, 0.014),
            scrMat
          );
          screenL.position.set(cx - ow / 4 + 0.01, oy + oh / 2, 0.022);
          const screenR = new THREE.Mesh(
            new THREE.BoxGeometry((ow - 0.2) / 2, oh - 0.14, 0.014),
            scrMat
          );
          screenR.position.set(cx + ow / 4 - 0.01, oy + oh / 2, 0.022);
          group.add(sTop, sBot, sL, sR, sMid, screenL, screenR);
        } else if (style === 'bar_terrace_doors') {
          // Dark brown framed double glass panel door/window bay on 1b Bar Lounge East wall
          const woodMat = getMaterial('dark_espresso_wood');
          const frameD = frameT + 0.012;
          const bTop = new THREE.Mesh(new THREE.BoxGeometry(ow + 0.04, 0.075, frameD), woodMat);
          bTop.position.set(cx, oy + oh - 0.02, 0);
          const bBot = new THREE.Mesh(new THREE.BoxGeometry(ow + 0.04, 0.09, frameD), woodMat);
          bBot.position.set(cx, oy + 0.03, 0);
          const bL = new THREE.Mesh(new THREE.BoxGeometry(0.08, oh, frameD), woodMat);
          bL.position.set(cx - ow / 2 + 0.03, oy + oh / 2, 0);
          const bR = new THREE.Mesh(new THREE.BoxGeometry(0.08, oh, frameD), woodMat);
          bR.position.set(cx + ow / 2 - 0.03, oy + oh / 2, 0);
          const bMid = new THREE.Mesh(new THREE.BoxGeometry(0.095, oh - 0.04, frameD + 0.008), woodMat);
          bMid.position.set(cx, oy + oh / 2, 0);
          // Lower frosted privacy glazing panels on both sides (matching Photo 4)
          const frostH = oh * 0.44;
          const frostPane = new THREE.Mesh(
            new THREE.BoxGeometry(ow - 0.12, frostH, 0.022),
            getMaterial('frosted_glass')
          );
          frostPane.position.set(cx, oy + 0.08 + frostH / 2, 0);
          group.add(bTop, bBot, bL, bR, bMid, frostPane);
        }
      } else if (opType === 'door') {
        const leafLift = 0.01;
        const leafH = Math.max(0.2, oh - leafLift - 0.02);
        const leafY = leafLift + leafH / 2;

        if (style === 'frosted_glass_with_bovenkast') {
          const lowerH = leafH * 0.38;
          const lower = new THREE.Mesh(new THREE.BoxGeometry(ow - 0.04, lowerH, 0.04), trimMat);
          lower.position.set(cx, leafLift + lowerH / 2, 0);
          const upperH = leafH * 0.58;
          const upper = new THREE.Mesh(
            new THREE.BoxGeometry(ow - 0.08, upperH, 0.02),
            getMaterial('frosted_glass')
          );
          upper.position.set(cx, leafLift + lowerH + upperH / 2, 0);
          // 2-door white overhead cupboard (bovenkast) on 1.02 hallway side (+Z = West), full height to ceiling
          const bovenH = Math.min(0.64, Math.max(0.24, h - oh - 0.03));
          const bovenY = oh + bovenH / 2 + 0.025;
          const boven = new THREE.Mesh(new THREE.BoxGeometry(ow + 0.06, bovenH, 0.24), trimMat);
          boven.position.set(cx, bovenY, 0.08);
          const seam = new THREE.Mesh(new THREE.BoxGeometry(0.014, bovenH - 0.06, 0.016), getMaterial('dark_metal'));
          seam.position.set(cx, bovenY, 0.205);
          group.add(lower, upper, boven, seam);
        } else if (style === 'french_8pane_glass') {
          const pane = new THREE.Mesh(
            new THREE.BoxGeometry(ow - 0.05, leafH, 0.024),
            getMaterial('glass')
          );
          pane.position.set(cx, leafY, 0);
          group.add(pane);
          // Distinct depths for vertical vs horizontal muntins prevent crossing z-fighting
          const mv = new THREE.Mesh(new THREE.BoxGeometry(0.04, leafH, 0.048), trimMat);
          mv.position.set(cx, leafY, 0);
          group.add(mv);
          for (let k = 1; k <= 3; k++) {
            const mh = new THREE.Mesh(new THREE.BoxGeometry(ow - 0.04, 0.035, 0.038), trimMat);
            mh.position.set(cx, leafLift + leafH * (k / 4), 0);
            group.add(mh);
          }
        } else if (style === 'front_transom') {
          const doorMat = getMaterial('front_door_green');
          const ironMat = getMaterial('dark_metal');
          const doorH = Math.min(2.0, oh - 0.35);
          // Dark green/black painted front door frame overriding inner side trim feel
          const leaf = new THREE.Mesh(
            new THREE.BoxGeometry(ow - 0.04, doorH - leafLift, 0.055),
            doorMat
          );
          leaf.position.set(cx, leafLift + (doorH - leafLift) / 2, 0.01);
          const bar = new THREE.Mesh(new THREE.BoxGeometry(ow + 0.02, 0.055, frameT), doorMat);
          bar.position.set(cx, doorH, 0);
          const transomH = Math.max(0.24, oh - doorH - 0.05);
          const transom = new THREE.Mesh(
            new THREE.BoxGeometry(ow - 0.06, transomH, 0.02),
            getMaterial('glass')
          );
          transom.position.set(cx, doorH + 0.03 + transomH / 2, 0);
          const transomV = new THREE.Mesh(
            new THREE.BoxGeometry(0.032, transomH, 0.045),
            doorMat
          );
          transomV.position.set(cx, doorH + 0.03 + transomH / 2, 0);
          // Decorative wrought-iron diamond grille + chrome lever handle on exterior (+Z = West)
          const grilleY = leafLift + (doorH - leafLift) * 0.56;
          const diagLen = Math.min(ow - 0.18, 0.84);
          const d1 = new THREE.Mesh(new THREE.BoxGeometry(0.02, diagLen, 0.022), ironMat);
          d1.position.set(cx, grilleY, 0.045);
          d1.rotation.z = 0.64;
          const d2 = new THREE.Mesh(new THREE.BoxGeometry(0.02, diagLen, 0.022), ironMat);
          d2.position.set(cx, grilleY, 0.045);
          d2.rotation.z = -0.64;
          const rosette = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.024, 12), ironMat);
          rosette.rotation.x = Math.PI / 2;
          rosette.position.set(cx, grilleY, 0.048);
          const handle = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.022, 0.055), getMaterial('chrome'));
          handle.position.set(cx + ow * 0.32, 1.02, 0.055);
          group.add(leaf, bar, transom, transomV, d1, d2, rosette, handle);
        } else if (style === 'navy_blue_interior' || style === 'navy_paneled') {
          // Two-tone door leaf: white facing 1.07 Hallway, deep navy facing 1.10 Bedroom/Office
          const whiteHalf = new THREE.Mesh(new THREE.BoxGeometry(ow - 0.04, leafH, 0.022), trimMat);
          const navyHalf = new THREE.Mesh(
            new THREE.BoxGeometry(ow - 0.04, leafH, 0.022),
            getMaterial('navy_accent_wall')
          );
          // For both w_2f_107_west (N->S) and w_2f_107_south_office (W->E):
          // Side A (-Z) faces 1.07 Hallway (East / North), Side B (+Z) faces 1.10 (West / South)!
          whiteHalf.position.set(cx, leafY, -0.012);
          navyHalf.position.set(cx, leafY, 0.012);
          group.add(whiteHalf, navyHalf);
        } else if (style === 'solid_white_open_west' || style === 'solid_white_open_south') {
          // Solid white interior door swung open ~96° toward local +Z (into sideB room: West into 2.04, South into 2.03)
          const pivot = new THREE.Group();
          pivot.userData.isInteractiveDoor = true;
          pivot.position.set(dims.offset + 0.02, 0, halfT);
          pivot.rotation.y = style === 'solid_white_open_south' ? -Math.PI * 0.49 : -Math.PI * 0.54;
          const lw = ow - 0.04;
          const leaf = new THREE.Mesh(new THREE.BoxGeometry(lw, leafH, 0.04), trimMat);
          leaf.position.set(lw / 2, leafY, 0);
          const handle = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.024, 0.085), getMaterial('chrome'));
          handle.position.set(lw - 0.1, 1.02, 0);
          pivot.add(leaf, handle);
          group.add(pivot);
        } else if (style === 'white_catflap_open') {
          // White interior door with lower cat flap swung open ~105° NW into 1.05 Living Room
          const pivot = new THREE.Group();
          pivot.userData.isInteractiveDoor = true;
          pivot.position.set(op.offset + 0.02, 0, 0);
          pivot.rotation.y = -Math.PI * 0.58;
          const lw = ow - 0.04;
          const leaf = new THREE.Mesh(new THREE.BoxGeometry(lw, leafH, 0.04), trimMat);
          leaf.position.set(lw / 2, leafY, 0);
          const flap = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.22, 0.055), getMaterial('dark_metal'));
          flap.position.set(lw / 2, 0.24, 0);
          const handle = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.025, 0.08), getMaterial('chrome'));
          handle.position.set(lw - 0.1, 1.02, 0);
          pivot.add(leaf, flap, handle);
          group.add(pivot);
        } else if (style === 'solid_white_catflap') {
          // Solid white interior door with NO window, lower dark cat flap, and silver handle on left.
          // Respects optional op.thresholdY so stepped connecting doors (e.g. 1b->1a) align cat flap & handle.
          const threshY = op.thresholdY ?? 0;
          const doorBot = leafLift + threshY;
          const effLeafH = Math.max(0.6, oh - doorBot - 0.02);
          const effLeafY = doorBot + effLeafH / 2;
          const leaf = new THREE.Mesh(new THREE.BoxGeometry(ow - 0.04, effLeafH, 0.042), trimMat);
          leaf.position.set(cx, effLeafY, 0);
          const flap = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.22, 0.062), getMaterial('dark_metal'));
          flap.position.set(cx, doorBot + 0.24, 0);
          const handle = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.025, 0.085), getMaterial('chrome'));
          handle.position.set(dims.offset + 0.14, doorBot + 1.02, 0);
          group.add(leaf, flap, handle);
        } else if (style === 'white_catflap') {
          // Two-tone exterior bar lounge door: white frame on 1.05 Living (+Z) / Dutch green on 1.05b Bar (-Z),
          // clear upper glass pane, lower wood panel with cat flap, and chrome handle on right/East side.
          // Respects optional op.thresholdY (e.g. 0.34m raised bar steps) so lower panel + cat flap stay visible!
          const greenMat = getMaterial('green_door_trim');
          const threshY = op.thresholdY ?? 0;
          const doorBot = leafLift + threshY;
          const effLeafH = Math.max(0.6, oh - doorBot - 0.02);
          const effLeafY = doorBot + effLeafH / 2;
          const lowerH = 0.56;
          const lw = ow - 0.04;
          const lowerW = new THREE.Mesh(new THREE.BoxGeometry(lw, lowerH, 0.026), trimMat);
          lowerW.position.set(cx, doorBot + lowerH / 2, 0.015);
          const lowerG = new THREE.Mesh(new THREE.BoxGeometry(lw, lowerH, 0.026), greenMat);
          lowerG.position.set(cx, doorBot + lowerH / 2, -0.015);
          const flap = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.22, 0.068), getMaterial('dark_metal'));
          flap.position.set(cx, doorBot + 0.23, 0);

          const glassBot = doorBot + lowerH;
          const glassTop = doorBot + effLeafH - 0.08;
          const glassH = Math.max(0.3, glassTop - glassBot);
          const glassY = glassBot + glassH / 2;
          const pane = new THREE.Mesh(new THREE.BoxGeometry(lw - 0.14, glassH, 0.016), getMaterial('glass'));
          pane.position.set(cx, glassY, 0);

          // Left/right stiles + top rail (two-tone white +Z / green -Z)
          [
            [dims.offset + 0.055, effLeafY, 0.075, effLeafH],
            [dims.offset + ow - 0.055, effLeafY, 0.075, effLeafH],
            [cx, doorBot + effLeafH - 0.04, lw, 0.08]
          ].forEach(([px, py, pw, ph]) => {
            const sw = new THREE.Mesh(new THREE.BoxGeometry(pw, ph, 0.026), trimMat);
            sw.position.set(px, py, 0.015);
            const sg = new THREE.Mesh(new THREE.BoxGeometry(pw, ph, 0.026), greenMat);
            sg.position.set(px, py, -0.015);
            group.add(sw, sg);
          });
          // Green outer perimeter frame on 1.05b outdoor side (-Z)
          const gTop = new THREE.Mesh(new THREE.BoxGeometry(ow + 0.08, 0.055, 0.04), greenMat);
          gTop.position.set(cx, oy + oh, -halfT - 0.002);
          const gLeft = new THREE.Mesh(new THREE.BoxGeometry(0.055, jambH, 0.04), greenMat);
          gLeft.position.set(dims.offset, oy + jambLift + jambH / 2, -halfT - 0.002);
          const gRight = new THREE.Mesh(new THREE.BoxGeometry(0.055, jambH, 0.04), greenMat);
          gRight.position.set(dims.offset + ow, oy + jambLift + jambH / 2, -halfT - 0.002);
          const handle = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.025, 0.09), getMaterial('chrome'));
          handle.position.set(dims.offset + ow - 0.1, doorBot + 0.96, 0);
          group.add(lowerW, lowerG, flap, pane, gTop, gLeft, gRight, handle);
        } else if (style === 'terrace_green_glass_door') {
          // Dark forest-green Dutch garden door with tall glass pane & 3 horizontal lower louvers/slats
          const greenMat = getMaterial('front_door_green');
          const chromeMat = getMaterial('chrome');
          const darkMat = getMaterial('dark_metal');
          // Override white perimeter frame visually with dark green casing proud on both sides
          const gTop = new THREE.Mesh(new THREE.BoxGeometry(ow + 0.1, 0.065, frameT + 0.016), greenMat);
          gTop.position.set(cx, oy + oh, 0);
          const gLeft = new THREE.Mesh(new THREE.BoxGeometry(0.065, jambH + 0.02, frameT + 0.016), greenMat);
          gLeft.position.set(dims.offset, oy + jambLift + jambH / 2, 0);
          const gRight = new THREE.Mesh(new THREE.BoxGeometry(0.065, jambH + 0.02, frameT + 0.016), greenMat);
          gRight.position.set(dims.offset + ow, oy + jambLift + jambH / 2, 0);
          const lw = ow - 0.04;
          const lowerH = leafH * 0.28;
          const lowerPanel = new THREE.Mesh(new THREE.BoxGeometry(lw, lowerH, 0.046), greenMat);
          lowerPanel.position.set(cx, leafLift + lowerH / 2, 0);
          // 3 horizontal louver slat ridges across lower section (visible on both faces)
          for (let i = 0; i < 3; i++) {
            const sy = leafLift + lowerH * (0.24 + i * 0.26);
            const slat = new THREE.Mesh(new THREE.BoxGeometry(lw - 0.14, 0.036, 0.062), greenMat);
            slat.position.set(cx, sy, 0);
            const groove = new THREE.Mesh(new THREE.BoxGeometry(lw - 0.16, 0.012, 0.064), darkMat);
            groove.position.set(cx, sy - 0.024, 0);
            group.add(slat, groove);
          }
          const glassBot = leafLift + lowerH;
          const glassH = Math.max(0.5, leafH - lowerH - 0.1);
          const glassY = glassBot + glassH / 2;
          const stileW = 0.095;
          const stL = new THREE.Mesh(new THREE.BoxGeometry(stileW, leafH - lowerH, 0.048), greenMat);
          stL.position.set(cx - lw / 2 + stileW / 2, glassBot + (leafH - lowerH) / 2, 0);
          const stR = new THREE.Mesh(new THREE.BoxGeometry(stileW, leafH - lowerH, 0.048), greenMat);
          stR.position.set(cx + lw / 2 - stileW / 2, glassBot + (leafH - lowerH) / 2, 0);
          const rTop = new THREE.Mesh(new THREE.BoxGeometry(lw, 0.1, 0.048), greenMat);
          rTop.position.set(cx, leafLift + leafH - 0.05, 0);
          const pane = new THREE.Mesh(
            new THREE.BoxGeometry(lw - stileW * 2 + 0.01, glassH + 0.02, 0.016),
            getMaterial('glass')
          );
          pane.position.set(cx, glassY, 0);
          // Silver lever handle + lock plate on left (West) side, 3 dark hinges on right (East) side
          const lockPlate = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.18, 0.062), chromeMat);
          lockPlate.position.set(dims.offset + 0.09, 1.0, 0);
          const handle = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.024, 0.1), chromeMat);
          handle.position.set(dims.offset + 0.135, 1.02, 0);
          [0.24, 1.02, 1.76].forEach(hy => {
            const hinge = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.085, 0.064), darkMat);
            hinge.position.set(dims.offset + ow - 0.03, hy, 0);
            group.add(hinge);
          });
          group.add(gTop, gLeft, gRight, lowerPanel, stL, stR, rTop, pane, lockPlate, handle);
        } else if (style === 'frosted_glass_door' || style === 'frosted_glass_green_frame') {
          // White exterior terrace door with large frosted upper glass pane & grooved white lower panel
          if (style === 'frosted_glass_green_frame') {
            const greenMat = getMaterial('front_door_green');
            const gTop = new THREE.Mesh(new THREE.BoxGeometry(ow + 0.1, 0.065, frameT + 0.016), greenMat);
            gTop.position.set(cx, oy + oh, 0);
            const gLeft = new THREE.Mesh(new THREE.BoxGeometry(0.065, jambH + 0.02, frameT + 0.016), greenMat);
            gLeft.position.set(dims.offset, oy + jambLift + jambH / 2, 0);
            const gRight = new THREE.Mesh(new THREE.BoxGeometry(0.065, jambH + 0.02, frameT + 0.016), greenMat);
            gRight.position.set(dims.offset + ow, oy + jambLift + jambH / 2, 0);
            group.add(gTop, gLeft, gRight);
          }
          const lowerH = leafH * 0.36;
          const lower = new THREE.Mesh(new THREE.BoxGeometry(ow - 0.04, lowerH, 0.042), trimMat);
          lower.position.set(cx, leafLift + lowerH / 2, 0);
          const upperH = leafH * 0.6;
          const upper = new THREE.Mesh(
            new THREE.BoxGeometry(ow - 0.14, upperH, 0.018),
            getMaterial('frosted_glass')
          );
          upper.position.set(cx, leafLift + lowerH + upperH / 2, 0);
          const stL = new THREE.Mesh(new THREE.BoxGeometry(0.055, upperH + 0.04, 0.042), trimMat);
          stL.position.set(dims.offset + 0.045, leafLift + lowerH + upperH / 2, 0);
          const stR = new THREE.Mesh(new THREE.BoxGeometry(0.055, upperH + 0.04, 0.042), trimMat);
          stR.position.set(dims.offset + ow - 0.045, leafLift + lowerH + upperH / 2, 0);
          const rTop = new THREE.Mesh(new THREE.BoxGeometry(ow - 0.04, 0.06, 0.042), trimMat);
          rTop.position.set(cx, leafLift + leafH - 0.03, 0);
          const handle = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.025, 0.085), getMaterial('chrome'));
          handle.position.set(dims.offset + 0.12, 1.02, 0);
          group.add(lower, upper, stL, stR, rTop, handle);
        } else if (style === 'arched_grey_panel' || style === 'arched_white') {
          // True segmental-arched inset plaster-reveal door with curved upper panel & lower rectangular panel
          const doorMat = style === 'arched_grey_panel' ? getMaterial('arched_grey_door') : trimMat;
          const recessMat =
            style === 'arched_grey_panel'
              ? getMaterial('arched_grey_door_recess')
              : getMaterial('white_plaster');
          const brassMat = getMaterial('antique_brass');
          const chromeMat = getMaterial('chrome');

          const xStart = dims.offset;
          const xEnd = dims.offset + ow;
          const yTop = Math.min(h - 0.05, dims.height);
          const aRise = archRise > 0.01 ? archRise : 0.16;
          const recessZ = op.recessSide === 'B' ? -0.026 : op.recessSide === 'A' ? 0.026 : 0;

          // 1. Curved segmental-arched inset frame band seated neatly inside the plastered arch reveal
          const frameW = 0.044;
          const frameDepth = 0.068;
          const outerPts = sampleArchPoints(xStart - 0.002, xEnd + 0.002, yTop + 0.002, aRise, 18);
          const innerW = ow - frameW * 2;
          const innerRise = aRise * (innerW / ow);
          const innerPts = sampleArchPoints(
            xStart + frameW,
            xEnd - frameW,
            yTop - frameW,
            innerRise,
            18
          );
          const frameShape = new THREE.Shape();
          frameShape.moveTo(xStart - 0.002, leafLift);
          for (const [px, py] of outerPts) frameShape.lineTo(px, py);
          frameShape.lineTo(xEnd + 0.002, leafLift);
          frameShape.lineTo(xEnd - frameW, leafLift);
          for (let i = innerPts.length - 1; i >= 0; i--) {
            frameShape.lineTo(innerPts[i][0], innerPts[i][1]);
          }
          frameShape.lineTo(xStart + frameW, leafLift);
          frameShape.closePath();

          const frameMesh = new THREE.Mesh(
            new THREE.ExtrudeGeometry(frameShape, { depth: frameDepth, bevelEnabled: false }),
            doorMat
          );
          frameMesh.position.z = recessZ - frameDepth / 2;
          frameMesh.castShadow = true;
          frameMesh.receiveShadow = true;
          group.add(frameMesh);

          // 2. Curved segmental-arched door leaf inside frame
          const leafGap = 0.005;
          const lx1 = xStart + frameW + leafGap;
          const lx2 = xEnd - frameW - leafGap;
          const lyTop = yTop - frameW - leafGap;
          const lw = lx2 - lx1;
          const lRise = aRise * (lw / ow);
          const leafThick = 0.04;
          const leafShape = makeArchedPanelShape(lx1, lx2, leafLift, lyTop, lRise, 18);
          const leafMesh = new THREE.Mesh(
            new THREE.ExtrudeGeometry(leafShape, { depth: leafThick, bevelEnabled: false }),
            doorMat
          );
          leafMesh.position.z = recessZ - leafThick / 2;
          leafMesh.castShadow = true;
          leafMesh.receiveShadow = true;
          group.add(leafMesh);

          // 3. Stepped decorative panel moldings on both faces (tall arched upper panel + lower rectangular panel)
          const pInset = 0.115;
          const px1 = lx1 + pInset;
          const px2 = lx2 - pInset;
          const pw = Math.max(0.2, px2 - px1);
          const upBot = 0.82;
          const upTop = lyTop - 0.115;
          const upRise = lRise * (pw / lw);
          const lowBot = 0.14;
          const lowTop = 0.66;
          const beadW = 0.026;

          const makeArchedMoldingRing = (rx1, rx2, ryBot, ryTop, rRise) => {
            const s = new THREE.Shape();
            const oPts = sampleArchPoints(rx1, rx2, ryTop, rRise, 16);
            s.moveTo(rx1, ryBot);
            s.lineTo(rx2, ryBot);
            for (let i = oPts.length - 1; i >= 0; i--) s.lineTo(oPts[i][0], oPts[i][1]);
            s.closePath();

            const iw = rx2 - rx1 - beadW * 2;
            const iRise = rRise * (iw / (rx2 - rx1));
            const iPts = sampleArchPoints(rx1 + beadW, rx2 - beadW, ryTop - beadW, iRise, 16);
            const hole = new THREE.Path();
            hole.moveTo(rx1 + beadW, ryBot + beadW);
            hole.lineTo(rx2 - beadW, ryBot + beadW);
            for (let i = iPts.length - 1; i >= 0; i--) hole.lineTo(iPts[i][0], iPts[i][1]);
            hole.closePath();
            s.holes.push(hole);
            return s;
          };

          const makeRectMoldingRing = (rx1, rx2, ryBot, ryTop) => {
            const s = new THREE.Shape();
            s.moveTo(rx1, ryBot);
            s.lineTo(rx2, ryBot);
            s.lineTo(rx2, ryTop);
            s.lineTo(rx1, ryTop);
            s.closePath();
            const hole = new THREE.Path();
            hole.moveTo(rx1 + beadW, ryBot + beadW);
            hole.lineTo(rx2 - beadW, ryBot + beadW);
            hole.lineTo(rx2 - beadW, ryTop - beadW);
            hole.lineTo(rx1 + beadW, ryTop - beadW);
            hole.closePath();
            s.holes.push(hole);
            return s;
          };

          const upRingGeo = new THREE.ExtrudeGeometry(
            makeArchedMoldingRing(px1, px2, upBot, upTop, upRise),
            { depth: 0.008, bevelEnabled: false }
          );
          const upRecessGeo = new THREE.ExtrudeGeometry(
            makeArchedPanelShape(px1 + beadW, px2 - beadW, upBot + beadW, upTop - beadW, upRise * ((pw - beadW * 2) / pw), 16),
            { depth: 0.003, bevelEnabled: false }
          );
          const lowRingGeo = new THREE.ExtrudeGeometry(
            makeRectMoldingRing(px1, px2, lowBot, lowTop),
            { depth: 0.008, bevelEnabled: false }
          );
          const lowRecessGeo = new THREE.BoxGeometry(pw - beadW * 2, lowTop - lowBot - beadW * 2, 0.003);

          [-1, 1].forEach(dir => {
            const faceZ = recessZ + dir * (leafThick / 2);
            const ringZ = dir > 0 ? faceZ : faceZ - 0.008;
            const recZ = dir > 0 ? faceZ : faceZ - 0.003;

            const upRing = new THREE.Mesh(upRingGeo, doorMat);
            upRing.position.z = ringZ;
            const upRec = new THREE.Mesh(upRecessGeo, recessMat);
            upRec.position.z = recZ;
            const lowRing = new THREE.Mesh(lowRingGeo, doorMat);
            lowRing.position.z = ringZ;
            const lowRec = new THREE.Mesh(lowRecessGeo, recessMat);
            lowRec.position.set((px1 + px2) / 2, (lowBot + lowTop) / 2, faceZ + dir * 0.0015);
            group.add(upRing, upRec, lowRing, lowRec);
          });

          // 4. Two slim left barrel hinges + antique brass oval knob on right stile (matching Photo 2)
          [0.5, 1.46].forEach(hy => {
            const hinge = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.085, 8), chromeMat);
            hinge.position.set(lx1 + 0.002, hy, recessZ + leafThick / 2 + 0.006);
            group.add(hinge);
          });
          [-1, 1].forEach(dir => {
            const knobZ = recessZ + dir * (leafThick / 2 + 0.036);
            const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.012, 0.038, 10), brassMat);
            stem.rotation.x = Math.PI / 2;
            stem.position.set(lx2 - 0.068, 0.94, recessZ + dir * (leafThick / 2 + 0.018));
            const knob = new THREE.Mesh(new THREE.SphereGeometry(0.028, 14, 12), brassMat);
            knob.scale.set(0.75, 1.05, 0.85);
            knob.position.set(lx2 - 0.068, 0.94, knobZ);
            group.add(stem, knob);
          });
        } else if (style === 'arched_blue_trim') {
          // Solid white interior door with delicate sky-blue decorative curved-top panel border (1c 2F 3.06/3.07, Photos 1, 3, 7)
          const leaf = new THREE.Mesh(new THREE.BoxGeometry(ow - 0.04, leafH, 0.04), trimMat);
          leaf.position.set(cx, leafY, 0);
          const moldingMat = getMaterial('sky_blue_trim');
          const chromeMat = getMaterial('chrome');
          const pw = Math.max(0.24, ow - 0.22);
          const xL = cx - pw / 2;
          const xR = cx + pw / 2;
          const yBot = leafLift + 0.14;
          const yShoulder = leafLift + leafH - 0.22;
          const yPeak = leafLift + leafH - 0.12;
          const barT = 0.016;

          [-0.021, 0.021].forEach(mz => {
            // Left, right, and bottom straight sky-blue molding lines
            const botM = new THREE.Mesh(new THREE.BoxGeometry(pw, barT, 0.006), moldingMat);
            botM.position.set(cx, yBot, mz);
            const sideH = Math.max(0.2, yShoulder - yBot);
            const leftM = new THREE.Mesh(new THREE.BoxGeometry(barT, sideH, 0.006), moldingMat);
            leftM.position.set(xL, yBot + sideH / 2, mz);
            const rightM = new THREE.Mesh(new THREE.BoxGeometry(barT, sideH, 0.006), moldingMat);
            rightM.position.set(xR, yBot + sideH / 2, mz);
            group.add(botM, leftM, rightM);

            // Graceful curved arch top molding across the upper panel (matching Photos 1 & 3)
            const archPts = sampleArchPoints(xL, xR, yPeak, yPeak - yShoulder, 12);
            for (let i = 0; i < archPts.length - 1; i++) {
              const [ax1, ay1] = archPts[i];
              const [ax2, ay2] = archPts[i + 1];
              const segLen = Math.hypot(ax2 - ax1, ay2 - ay1) + 0.006;
              const seg = new THREE.Mesh(new THREE.BoxGeometry(segLen, barT, 0.006), moldingMat);
              seg.position.set((ax1 + ax2) / 2, (ay1 + ay2) / 2, mz);
              seg.rotation.z = Math.atan2(ay2 - ay1, ax2 - ax1);
              group.add(seg);
            }
          });
          // White lever handle on left/West edge + 3 slim metal barrel hinges on right/East edge
          const handleY = Math.min(0.86, oh * 0.54);
          const plate = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.14, 0.052), trimMat);
          plate.position.set(dims.offset + 0.095, handleY, 0);
          const lever = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.022, 0.095), trimMat);
          lever.position.set(dims.offset + 0.135, handleY + 0.02, 0);
          [0.24, 0.78, 1.32].forEach(hy => {
            if (hy < oh - 0.1) {
              const hinge = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.075, 8), chromeMat);
              hinge.position.set(dims.offset + ow - 0.024, hy, 0.024);
              group.add(hinge);
            }
          });
          group.add(leaf, plate, lever);
        } else {
          const leaf = new THREE.Mesh(new THREE.BoxGeometry(ow - 0.04, leafH, 0.04), trimMat);
          leaf.position.set(cx, leafY, 0);
          group.add(leaf);

          if (style === 'flush_white_left_handle') {
            // Silver handle on left (West) side near the stair cheek wall (+Z faces South into 1.02)
            const handle = new THREE.Mesh(
              new THREE.BoxGeometry(0.11, 0.025, 0.05),
              getMaterial('chrome')
            );
            handle.position.set(op.offset + 0.12, 1.02, 0.035);
            group.add(handle);
          }
          if (style === 'flush_white_with_vent') {
            const vent = new THREE.Mesh(
              new THREE.CylinderGeometry(0.05, 0.05, 0.035, 16),
              trimMat
            );
            vent.rotation.x = Math.PI / 2;
            vent.position.set(cx, Math.min(h - 0.08, oh + 0.1), -halfT - 0.018);
            group.add(vent);
          }
        }
      } else if (style === 'black_string_curtain' || style === 'string_curtain') {
        // Black hanging string curtain on 1.07 Hallway side (+Z local)
        const strMat = getMaterial('black_string');
        const safeW = Math.min(50, Math.max(0.1, Number(ow) || 0.9));
        let strandIter = 0;
        const strandMatrices = [];
        for (let sx = 0.06; sx < safeW - 0.04 && strandIter < 200; sx += 0.075) {
          strandMatrices.push(new THREE.Matrix4().makeTranslation(dims.offset + sx, oh / 2, halfT - 0.015));
          strandIter++;
        }
        if (strandMatrices.length > 0) {
          const strands = createInstancedGroup(
            new THREE.BoxGeometry(0.012, oh - 0.08, 0.012),
            strMat,
            strandMatrices,
            { castShadow: false, receiveShadow: false, name: 'string_curtain_strands' }
          );
          group.add(strands);
        }
        // White double French glass doors into 1.08 Sunroom (North/left leaf swung open inward into 1.08, South/right leaf closed)
        const leafW = (ow - 0.08) / 2;
        const leafH = Math.max(0.2, oh - 0.06);
        const leafY = 0.03 + leafH / 2;
        const buildGlassLeaf = () => {
          const lg = new THREE.Group();
          const stL = new THREE.Mesh(new THREE.BoxGeometry(0.065, leafH, 0.045), trimMat);
          stL.position.set(0.0325, leafY, 0);
          const stR = new THREE.Mesh(new THREE.BoxGeometry(0.065, leafH, 0.045), trimMat);
          stR.position.set(leafW - 0.0325, leafY, 0);
          const rTop = new THREE.Mesh(new THREE.BoxGeometry(leafW, 0.07, 0.045), trimMat);
          rTop.position.set(leafW / 2, 0.03 + leafH - 0.035, 0);
          const rBot = new THREE.Mesh(new THREE.BoxGeometry(leafW, 0.09, 0.045), trimMat);
          rBot.position.set(leafW / 2, 0.075, 0);
          const gl = new THREE.Mesh(
            new THREE.BoxGeometry(leafW - 0.12, leafH - 0.16, 0.018),
            getMaterial('glass')
          );
          gl.position.set(leafW / 2, leafY + 0.01, 0);
          lg.add(stL, stR, rTop, rBot, gl);
          return lg;
        };
        // Left/North leaf swung open ~75° inward (-Z = East into 1.08)
        const leftLeaf = buildGlassLeaf();
        leftLeaf.userData.isInteractiveDoor = true;
        leftLeaf.position.set(op.offset + 0.04, 0, -halfT + 0.025);
        leftLeaf.rotation.y = Math.PI * 0.42;
        // Right/South leaf closed in frame
        const rightLeaf = buildGlassLeaf();
        rightLeaf.userData.isInteractiveDoor = true;
        rightLeaf.position.set(op.offset + 0.04 + leafW, 0, -halfT + 0.025);
        group.add(leftLeaf, rightLeaf);
      } else if (style === 'pvc_strip_curtain') {
        // Overlapping clear PVC strip curtain hanging down to raised bar deck (y=0.35..oh)
        const pvcMat = getMaterial('pvc_clear');
        const rail = new THREE.Mesh(new THREE.BoxGeometry(ow, 0.045, 0.05), getMaterial('chrome'));
        rail.position.set(cx, oh - 0.025, 0);
        group.add(rail);
        const stripCount = Math.max(4, Math.min(200, Math.round(ow / 0.17)));
        const stripW = (ow - 0.02) / stripCount;
        const stripBot = 0.35;
        const stripH = Math.max(0.4, oh - 0.04 - stripBot);
        const stripMatrices = [];
        for (let i = 0; i < stripCount; i++) {
          const sx = dims.offset + 0.01 + (i + 0.5) * stripW;
          stripMatrices.push(
            new THREE.Matrix4().makeTranslation(sx, stripBot + stripH / 2, i % 2 === 0 ? -0.006 : 0.006)
          );
        }
        if (stripMatrices.length > 0) {
          const strips = createInstancedGroup(
            new THREE.BoxGeometry(stripW * 1.12, stripH, 0.008),
            pvcMat,
            stripMatrices,
            { castShadow: false, receiveShadow: false, name: 'pvc_strip_curtain' }
          );
          group.add(strips);
        }
      }
    }

    // Build 2D collision segments (split wall around doors & passages so Walk mode flows through)
    const passable = openings
      .map(o => ({ type: resolveOpeningType(o, preset), ...resolveOpeningDims(o, preset) }))
      .filter(o => o.type === 'door' || o.type === 'passage')
      .sort((a, b) => a.offset - b.offset);

    let cursor = 0;
    const ux = dx / len;
    const uz = dz / len;
    const pushSeg = (a, b) => {
      if (b - a < 0.08) return;
      collisionSegments.push({
        floor: wall.floor,
        x1: wall.x1 + ux * a,
        z1: wall.z1 + uz * a,
        x2: wall.x1 + ux * b,
        z2: wall.z1 + uz * b
      });
    };

    for (const p of passable) {
      pushSeg(cursor, p.offset);
      cursor = p.offset + p.width;
    }
    pushSeg(cursor, len);
  }

  group.position.set(wall.x1, y0, wall.z1);
  group.rotation.y = -angle;
  return group;
}
