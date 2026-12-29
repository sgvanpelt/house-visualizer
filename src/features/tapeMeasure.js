import * as THREE from 'three';
import { computePlanViewBox } from '../plan/svgRenderer.js';

const SNAP_RADIUS = 0.15;
const SVG_NS = 'http://www.w3.org/2000/svg';

function isObjectTreeVisible(obj) {
  let cur = obj;
  while (cur) {
    if (cur.visible === false) return false;
    cur = cur.parent;
  }
  return true;
}

function closestPointOnSegment2D(px, pz, x1, z1, x2, z2) {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-8) {
    return { x: x1, z: z1, dist: Math.hypot(px - x1, pz - z1) };
  }
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (pz - z1) * dz) / lenSq));
  const cx = x1 + t * dx;
  const cz = z1 + t * dz;
  return { x: cx, z: cz, dist: Math.hypot(px - cx, pz - cz) };
}

function normalizeCandidates(rawCandidates, state) {
  const points = [];
  const segments = [];

  const pushEntry = item => {
    if (!item) return;
    if (Array.isArray(item)) {
      if (item.length >= 3 && Number.isFinite(item[0]) && Number.isFinite(item[2])) {
        points.push({ x: item[0], y: item[1], z: item[2] });
      } else if (item.length >= 2 && Number.isFinite(item[0]) && Number.isFinite(item[1])) {
        points.push({ x: item[0], z: item[1] });
      }
      return;
    }
    if (typeof item !== 'object') return;
    if (
      Number.isFinite(item.x1) &&
      Number.isFinite(item.z1) &&
      Number.isFinite(item.x2) &&
      Number.isFinite(item.z2)
    ) {
      segments.push(item);
      points.push({ x: item.x1, z: item.z1, y: item.y ?? item.elevation });
      points.push({ x: item.x2, z: item.z2, y: item.y ?? item.elevation });
    } else if (Number.isFinite(item.x) && Number.isFinite(item.z)) {
      points.push(item);
    }
  };

  if (Array.isArray(rawCandidates)) {
    rawCandidates.forEach(pushEntry);
  } else if (rawCandidates && typeof rawCandidates === 'object') {
    if (Array.isArray(rawCandidates.points)) rawCandidates.points.forEach(pushEntry);
    if (Array.isArray(rawCandidates.segments)) rawCandidates.segments.forEach(pushEntry);
  } else if (state?.house?.walls) {
    const fid = state.floor;
    const uid = state.activeUnit ?? 'all';
    for (const w of state.house.walls) {
      if (w.removed) continue;
      if (fid && w.floor !== fid) continue;
      if (uid !== 'all' && w.unitId && w.unitId !== uid) continue;
      pushEntry(w);
    }
  }

  return { points, segments };
}

/**
 * Interactive Metric Tape Measure for 3D (3D/Interior/Exterior) and 2D Plan.
 */
export function createTapeMeasureController({
  state,
  scene,
  camera,
  houseRoot,
  getSnapCandidates,
  requestRender,
  onStatusChange
} = {}) {
  let active = false;
  let point1 = null;
  let point2 = null;
  let snappedFlag = false;

  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  const projVec = new THREE.Vector3();

  const measureGroup = new THREE.Group();
  measureGroup.name = 'tape-measure-group';
  measureGroup.userData.isTapeMeasure = true;
  if (scene?.add) {
    scene.add(measureGroup);
  }

  const sphereGeo = new THREE.SphereGeometry(0.045, 14, 12);
  const sphereMatStart = new THREE.MeshBasicMaterial({
    color: 0x10b981,
    depthTest: false,
    transparent: true,
    opacity: 0.95
  });
  const sphereMatEnd = new THREE.MeshBasicMaterial({
    color: 0x06b6d4,
    depthTest: false,
    transparent: true,
    opacity: 0.95
  });
  const lineMat = new THREE.LineBasicMaterial({
    color: 0x06b6d4,
    depthTest: false,
    transparent: true,
    opacity: 0.95
  });

  function snapPoint(x, y, z) {
    const raw =
      typeof getSnapCandidates === 'function'
        ? getSnapCandidates(state?.floor, state?.activeUnit)
        : null;
    const { points, segments } = normalizeCandidates(raw, state);

    let bestPt = null;
    let bestDist = SNAP_RADIUS;

    // 1. Prefer snapping to wall endpoints / corner points
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      const dXZ = Math.hypot(x - p.x, z - p.z);
      if (dXZ <= bestDist) {
        if (Number.isFinite(p.y) && Number.isFinite(y) && Math.abs(y - p.y) > 0.35) {
          continue;
        }
        bestDist = dXZ;
        bestPt = {
          x: p.x,
          y: Number.isFinite(p.y) && Number.isFinite(y) && Math.abs(y - p.y) <= SNAP_RADIUS ? p.y : y,
          z: p.z,
          snapped: true
        };
      }
    }

    if (bestPt) return bestPt;

    // 2. Fall back to closest point along wall edge segments
    for (let i = 0; i < segments.length; i++) {
      const s = segments[i];
      const cp = closestPointOnSegment2D(x, z, s.x1, s.z1, s.x2, s.z2);
      if (cp.dist <= bestDist) {
        bestDist = cp.dist;
        bestPt = { x: cp.x, y, z: cp.z, snapped: true };
      }
    }

    return bestPt || { x, y, z, snapped: false };
  }

  function clear3DObjects() {
    while (measureGroup.children.length > 0) {
      const child = measureGroup.children[0];
      measureGroup.remove(child);
      if (child.isLine && child.geometry) {
        child.geometry.dispose();
      }
    }
  }

  function rebuild3DObjects() {
    clear3DObjects();
    if (!point1) return;

    const s1 = new THREE.Mesh(sphereGeo, sphereMatStart);
    s1.position.set(point1.x, point1.y, point1.z);
    s1.renderOrder = 20;
    s1.userData.isTapeMeasure = true;
    measureGroup.add(s1);

    if (point2) {
      const s2 = new THREE.Mesh(sphereGeo, sphereMatEnd);
      s2.position.set(point2.x, point2.y, point2.z);
      s2.renderOrder = 20;
      s2.userData.isTapeMeasure = true;
      measureGroup.add(s2);

      const lineGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(point1.x, point1.y, point1.z),
        new THREE.Vector3(point2.x, point2.y, point2.z)
      ]);
      const line = new THREE.Line(lineGeo, lineMat);
      line.renderOrder = 19;
      line.userData.isTapeMeasure = true;
      measureGroup.add(line);
    }
  }

  function getOrCreatePlanLayer() {
    if (typeof document === 'undefined') return null;
    let layer = document.getElementById('plan-measure-layer');
    if (!layer) {
      const planSvg = document.getElementById('plan-svg');
      if (planSvg) {
        layer = document.createElementNS(SVG_NS, 'g');
        layer.setAttribute('id', 'plan-measure-layer');
        layer.setAttribute('pointer-events', 'none');
        planSvg.appendChild(layer);
      }
    }
    return layer;
  }

  function clearPlanLayer() {
    const layer = typeof document !== 'undefined' ? document.getElementById('plan-measure-layer') : null;
    if (layer) {
      layer.replaceChildren();
    }
  }

  function renderPlanOverlay() {
    const layer = getOrCreatePlanLayer();
    if (!layer) return;
    layer.replaceChildren();
    if (!point1) return;

    const vb = computePlanViewBox(
      state?.house,
      state?.floor,
      state?.activeUnit ?? 'all',
      state?.planPan
    );
    const tx = x => vb.ox + x * vb.scale;
    const ty = z => vb.oy + z * vb.scale;

    const x1 = tx(point1.x);
    const y1 = ty(point1.z);

    const c1 = document.createElementNS(SVG_NS, 'circle');
    c1.setAttribute('cx', String(x1));
    c1.setAttribute('cy', String(y1));
    c1.setAttribute('r', '5');
    c1.setAttribute('fill', '#10b981');
    c1.setAttribute('stroke', '#ffffff');
    c1.setAttribute('stroke-width', '1.8');
    layer.appendChild(c1);

    if (point2) {
      const x2 = tx(point2.x);
      const y2 = ty(point2.z);

      const line = document.createElementNS(SVG_NS, 'line');
      line.setAttribute('x1', String(x1));
      line.setAttribute('y1', String(y1));
      line.setAttribute('x2', String(x2));
      line.setAttribute('y2', String(y2));
      line.setAttribute('stroke', '#06b6d4');
      line.setAttribute('stroke-width', '2.5');
      line.setAttribute('stroke-dasharray', '6 3');
      layer.appendChild(line);

      const c2 = document.createElementNS(SVG_NS, 'circle');
      c2.setAttribute('cx', String(x2));
      c2.setAttribute('cy', String(y2));
      c2.setAttribute('r', '5');
      c2.setAttribute('fill', '#06b6d4');
      c2.setAttribute('stroke', '#ffffff');
      c2.setAttribute('stroke-width', '1.8');
      layer.appendChild(c2);

      const dist = Math.hypot(point2.x - point1.x, point2.z - point1.z);
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2 - 10;

      const bg = document.createElementNS(SVG_NS, 'rect');
      bg.setAttribute('x', String(mx - 36));
      bg.setAttribute('y', String(my - 13));
      bg.setAttribute('width', '72');
      bg.setAttribute('height', '18');
      bg.setAttribute('rx', '5');
      bg.setAttribute('fill', '#0f172a');
      layer.appendChild(bg);

      const txt = document.createElementNS(SVG_NS, 'text');
      txt.setAttribute('x', String(mx));
      txt.setAttribute('y', String(my));
      txt.setAttribute('text-anchor', 'middle');
      txt.setAttribute('font-size', '11');
      txt.setAttribute('font-weight', '700');
      txt.setAttribute('fill', '#ffffff');
      txt.textContent = `${dist.toFixed(2)} m`;
      layer.appendChild(txt);
    }
  }

  function computeMeasurement() {
    if (!point1 || !point2) return null;
    const dx = Math.abs(point2.x - point1.x);
    const dy = Math.abs(point2.y - point1.y);
    const dz = Math.abs(point2.z - point1.z);
    const total = Math.hypot(dx, dy, dz);
    return { point1, point2, total, dx, dy, dz, snapped: snappedFlag };
  }

  function updateReadoutDOM() {
    if (typeof document === 'undefined') return;
    const readoutEl = document.getElementById('measure-readout');
    if (!readoutEl) return;

    if (!active) {
      readoutEl.textContent = '';
      readoutEl.classList.add('hidden');
      readoutEl.style.left = '';
      readoutEl.style.top = '';
      return;
    }

    const m = computeMeasurement();
    if (m) {
      readoutEl.textContent = `Total: ${m.total.toFixed(2)} m · ΔX ${m.dx.toFixed(2)} · ΔY ${m.dy.toFixed(2)} · ΔZ ${m.dz.toFixed(2)}`;
      readoutEl.classList.remove('hidden');
      updateReadoutPosition();
    } else if (point1) {
      readoutEl.textContent = `P1 set (${point1.x.toFixed(2)}, ${point1.z.toFixed(2)}) — Tap second point`;
      readoutEl.classList.remove('hidden');
      readoutEl.style.left = '';
      readoutEl.style.top = '';
    } else {
      readoutEl.textContent = 'Tape Measure: Tap first point';
      readoutEl.classList.remove('hidden');
      readoutEl.style.left = '';
      readoutEl.style.top = '';
    }
  }

  function updateReadoutPosition() {
    if (!active || typeof document === 'undefined') return;
    const readoutEl = document.getElementById('measure-readout');
    if (!readoutEl || !point1 || !point2) return;
    if (state?.mode === 'plan' || !camera) {
      readoutEl.style.left = '';
      readoutEl.style.top = '';
      return;
    }

    projVec.set(
      (point1.x + point2.x) / 2,
      (point1.y + point2.y) / 2,
      (point1.z + point2.z) / 2
    );
    projVec.project(camera);
    if (projVec.z > 1 || projVec.z < -1) return;

    const w = typeof window !== 'undefined' && window.innerWidth > 0 ? window.innerWidth : 1;
    const h = typeof window !== 'undefined' && window.innerHeight > 0 ? window.innerHeight : 1;
    const sx = Math.max(80, Math.min(w - 80, (projVec.x * 0.5 + 0.5) * w));
    const sy = Math.max(64, Math.min(h - 90, (-projVec.y * 0.5 + 0.5) * h));
    readoutEl.style.left = `${sx.toFixed(1)}px`;
    readoutEl.style.top = `${sy.toFixed(1)}px`;
  }

  function emitStatus() {
    const m = computeMeasurement();
    onStatusChange?.({
      active,
      point1: point1 ? { ...point1 } : null,
      point2: point2 ? { ...point2 } : null,
      total: m ? m.total : null,
      dx: m ? m.dx : null,
      dy: m ? m.dy : null,
      dz: m ? m.dz : null,
      snapped: snappedFlag
    });
  }

  function recordPoint(nextPt) {
    if (!point1 || (point1 && point2)) {
      point1 = { x: nextPt.x, y: nextPt.y, z: nextPt.z };
      point2 = null;
      snappedFlag = Boolean(nextPt.snapped);
    } else {
      point2 = { x: nextPt.x, y: nextPt.y, z: nextPt.z };
      snappedFlag = snappedFlag || Boolean(nextPt.snapped);
    }
  }

  function handlePointerTap3D(ndcX, ndcY) {
    if (!houseRoot || !camera) return null;
    pointerNdc.set(ndcX, ndcY);
    raycaster.setFromCamera(pointerNdc, camera);
    const rawHits = raycaster.intersectObject(houseRoot, true);
    const hit = rawHits.find(
      h => h.object && !h.object.userData?.isTapeMeasure && isObjectTreeVisible(h.object)
    );
    if (!hit) return null;

    const snapped = snapPoint(hit.point.x, hit.point.y, hit.point.z);
    recordPoint(snapped);
    rebuild3DObjects();
    updateReadoutDOM();
    emitStatus();
    requestRender?.();
    return computeMeasurement() || { point1: { ...point1 }, point2: null, snapped: snapped.snapped };
  }

  function handlePointerTapPlan(worldX, worldZ) {
    if (!Number.isFinite(worldX) || !Number.isFinite(worldZ)) return null;
    const floorElev =
      state?.house?.floors?.find(f => f.id === state?.floor)?.elevation ?? 0;
    const snapped = snapPoint(worldX, floorElev, worldZ);
    recordPoint(snapped);
    renderPlanOverlay();
    updateReadoutDOM();
    emitStatus();
    requestRender?.();
    return computeMeasurement() || { point1: { ...point1 }, point2: null, snapped: snapped.snapped };
  }

  function clear() {
    point1 = null;
    point2 = null;
    snappedFlag = false;
    clear3DObjects();
    clearPlanLayer();
    updateReadoutDOM();
    emitStatus();
    requestRender?.();
  }

  function toggle(force) {
    const next = force !== undefined ? Boolean(force) : !active;
    active = next;
    if (!active && point1 && !point2) {
      point1 = null;
      clear3DObjects();
      clearPlanLayer();
    }
    if (typeof document !== 'undefined') {
      document.body?.classList?.toggle('measure-active', active);
    }
    updateReadoutDOM();
    emitStatus();
    requestRender?.();
    return active;
  }

  function isActive() {
    return active;
  }

  function dispose() {
    active = false;
    clear();
    if (measureGroup.parent) {
      measureGroup.parent.remove(measureGroup);
    }
    sphereGeo.dispose();
    sphereMatStart.dispose();
    sphereMatEnd.dispose();
    lineMat.dispose();
    if (typeof document !== 'undefined') {
      document.body?.classList?.remove('measure-active');
    }
  }

  return {
    handlePointerTap3D,
    handlePointerTapPlan,
    clear,
    toggle,
    isActive,
    getMeasurement: computeMeasurement,
    updateReadoutPosition,
    renderPlanOverlay,
    dispose
  };
}
