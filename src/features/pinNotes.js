import * as THREE from 'three';
import { computePlanViewBox } from '../plan/svgRenderer.js';
import { escapeHtml, parseSafeJson } from '../utils/houseValidation.js';

const STORAGE_KEY = 'dutch-townhouse-pins-v1';
const MAX_PINS = 200;
const SVG_NS = 'http://www.w3.org/2000/svg';

function normalizeVec3(pos) {
  if (Array.isArray(pos) && pos.length >= 3) {
    return [Number(pos[0]) || 0, Number(pos[1]) || 0, Number(pos[2]) || 0];
  }
  if (pos && typeof pos === 'object') {
    return [Number(pos.x) || 0, Number(pos.y) || 0, Number(pos.z) || 0];
  }
  return [0, 0, 0];
}

function round3(n) {
  return Number((Number.isFinite(n) ? n : 0).toFixed(3));
}

function loadPinsFromStorage() {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = parseSafeJson(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .slice(0, MAX_PINS)
      .filter(
        p =>
          p &&
          typeof p === 'object' &&
          typeof p.id === 'string' &&
          Array.isArray(p.localPos) &&
          p.localPos.length === 3
      )
      .map(p => ({
        id: p.id,
        unitId: typeof p.unitId === 'string' ? p.unitId : '1b',
        floor: typeof p.floor === 'string' ? p.floor : '1F',
        roomId: typeof p.roomId === 'string' ? p.roomId : null,
        wallId: typeof p.wallId === 'string' ? p.wallId : null,
        wallOffset: Number.isFinite(p.wallOffset) ? p.wallOffset : null,
        localPos: p.localPos.map(n => round3(Number(n))),
        worldPos:
          Array.isArray(p.worldPos) && p.worldPos.length === 3
            ? p.worldPos.map(n => round3(Number(n)))
            : null,
        cameraPresetId: typeof p.cameraPresetId === 'string' ? p.cameraPresetId : null,
        note: typeof p.note === 'string' ? p.note.slice(0, 500) : '',
        createdAt: typeof p.createdAt === 'string' ? p.createdAt : null
      }));
  } catch {
    return [];
  }
}

function savePinsToStorage(pins) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(pins));
  } catch {
    // Ignore storage quota / private-mode restrictions
  }
}

/**
 * Spatial Pin Notes controller with unit-local coordinates, 2D/3D marker projection,
 * localStorage persistence, and Gemini Markdown prompt export.
 */
export function createPinNotesController({
  state,
  camera,
  houseRoot,
  getUnitMeta,
  getActiveCameraPresetId,
  onToast,
  onPinsChange
} = {}) {
  let active = false;
  let pins = loadPinsFromStorage();
  let seq = 0;
  let boundContainerEl = null;

  const projVec = new THREE.Vector3();

  function resolveUnitOffset(unitId) {
    const uid = unitId || (state?.activeUnit && state.activeUnit !== 'all' ? state.activeUnit : '1b');
    const meta = typeof getUnitMeta === 'function' ? getUnitMeta(uid) : null;
    const off = meta?.offset;
    return [
      Number.isFinite(off?.[0]) ? off[0] : 0,
      Number.isFinite(off?.[1]) ? off[1] : 0
    ];
  }

  function resolveWorldPos(pin) {
    if (Array.isArray(pin.worldPos) && pin.worldPos.length === 3) {
      return pin.worldPos;
    }
    const [ox, oz] = resolveUnitOffset(pin.unitId);
    return [
      round3(pin.localPos[0] + ox),
      round3(pin.localPos[1]),
      round3(pin.localPos[2] + oz)
    ];
  }

  function persistAndNotify() {
    savePinsToStorage(pins);
    onPinsChange?.(pins.slice());
  }

  function addPinFromHit({
    worldPos,
    unitId,
    floor,
    roomId = null,
    wallId = null,
    wallOffset = null,
    note = ''
  } = {}) {
    const [wx, wy, wz] = normalizeVec3(worldPos);
    const resolvedUnitId =
      typeof unitId === 'string' && unitId
        ? unitId
        : state?.activeUnit && state.activeUnit !== 'all'
          ? state.activeUnit
          : '1b';
    const [ox, oz] = resolveUnitOffset(resolvedUnitId);

    const localPos = [round3(wx - ox), round3(wy), round3(wz - oz)];
    const cleanWorldPos = [round3(wx), round3(wy), round3(wz)];
    const cleanNote = String(note ?? '').trim().slice(0, 500);
    const resolvedFloor = typeof floor === 'string' && floor ? floor : state?.floor || '1F';
    const presetId =
      typeof getActiveCameraPresetId === 'function' ? getActiveCameraPresetId() || null : null;

    seq += 1;
    const pin = {
      id: `pin_${Date.now()}_${seq}`,
      unitId: resolvedUnitId,
      floor: resolvedFloor,
      roomId: typeof roomId === 'string' && roomId ? roomId : null,
      wallId: typeof wallId === 'string' && wallId ? wallId : null,
      wallOffset: Number.isFinite(wallOffset) ? round3(wallOffset) : null,
      localPos,
      worldPos: cleanWorldPos,
      cameraPresetId: presetId,
      note: cleanNote,
      createdAt: new Date().toISOString()
    };

    if (pins.length >= MAX_PINS) {
      pins.shift();
    }
    pins.push(pin);
    persistAndNotify();
    onToast?.(`Pinned #${pins.length}${cleanNote ? `: ${cleanNote}` : ''}`);
    return pin;
  }

  function deletePin(id) {
    const idx = pins.findIndex(p => p.id === id);
    if (idx < 0) return false;
    pins.splice(idx, 1);
    persistAndNotify();
    onToast?.('Pin removed');
    return true;
  }

  function clearPins() {
    if (pins.length === 0) return;
    pins = [];
    persistAndNotify();
    onToast?.('Cleared all pin notes');
  }

  function isPinVisibleInPlan(pin) {
    const activeUnit = state?.activeUnit ?? 'all';
    if (activeUnit !== 'all' && pin.unitId && pin.unitId !== activeUnit) return false;
    if (state?.floor && pin.floor && pin.floor !== state.floor) return false;
    return true;
  }

  function isPinVisibleIn3D(pin) {
    const activeUnit = state?.activeUnit ?? 'all';
    if (activeUnit !== 'all' && pin.unitId && pin.unitId !== activeUnit) return false;
    if (
      state?.mode !== 'exterior' &&
      !state?.showBothFloors &&
      state?.floor &&
      pin.floor &&
      pin.floor !== state.floor
    ) {
      return false;
    }
    return true;
  }

  function renderPlanPins(svgOverlayEl) {
    if (typeof document === 'undefined') return;
    let targetLayer = svgOverlayEl || document.getElementById('plan-pins-layer');
    if (!targetLayer) return;

    if (targetLayer.tagName?.toLowerCase() === 'svg') {
      let inner = targetLayer.querySelector('#plan-pins-layer');
      if (!inner) {
        inner = document.createElementNS(SVG_NS, 'g');
        inner.setAttribute('id', 'plan-pins-layer');
        targetLayer.appendChild(inner);
      }
      targetLayer = inner;
    }

    targetLayer.replaceChildren();
    if (!pins.length) return;

    const vb = computePlanViewBox(
      state?.house,
      state?.floor,
      state?.activeUnit ?? 'all',
      state?.planPan
    );
    const tx = x => vb.ox + x * vb.scale;
    const ty = z => vb.oy + z * vb.scale;

    for (let i = 0; i < pins.length; i++) {
      const pin = pins[i];
      if (!isPinVisibleInPlan(pin)) continue;
      const [wx, , wz] = resolveWorldPos(pin);
      const sx = tx(wx);
      const sy = ty(wz);

      const g = document.createElementNS(SVG_NS, 'g');
      g.setAttribute('class', 'plan-pin');
      g.setAttribute('data-pin-id', pin.id);

      const circle = document.createElementNS(SVG_NS, 'circle');
      circle.setAttribute('cx', String(sx));
      circle.setAttribute('cy', String(sy));
      circle.setAttribute('r', '10');
      circle.setAttribute('fill', '#f59e0b');
      circle.setAttribute('stroke', '#ffffff');
      circle.setAttribute('stroke-width', '2');
      g.appendChild(circle);

      const label = document.createElementNS(SVG_NS, 'text');
      label.setAttribute('x', String(sx));
      label.setAttribute('y', String(sy + 3.5));
      label.setAttribute('text-anchor', 'middle');
      label.setAttribute('font-size', '10');
      label.setAttribute('font-weight', '800');
      label.setAttribute('fill', '#0f172a');
      label.textContent = String(i + 1);
      g.appendChild(label);

      if (pin.note) {
        const title = document.createElementNS(SVG_NS, 'title');
        title.textContent = pin.note;
        g.appendChild(title);
      }

      targetLayer.appendChild(g);
    }
  }

  function onMarkerContainerClick(e) {
    const delBtn = e.target?.closest?.('[data-pin-delete]');
    if (delBtn) {
      e.stopPropagation();
      deletePin(delBtn.dataset.pinDelete);
      updatePinMarkers();
    }
  }

  function bindContainerEvents(containerEl) {
    if (boundContainerEl === containerEl) return;
    if (boundContainerEl) {
      boundContainerEl.removeEventListener('click', onMarkerContainerClick);
    }
    boundContainerEl = containerEl || null;
    if (boundContainerEl) {
      boundContainerEl.addEventListener('click', onMarkerContainerClick);
    }
  }

  function render3DPins(containerEl, camArg, viewportW, viewportH) {
    if (typeof document === 'undefined') return;
    const layer = containerEl || document.getElementById('pin-markers-layer');
    if (!layer) return;
    bindContainerEvents(layer);

    const canUseDom =
      typeof document.createElement === 'function' && typeof layer.replaceChildren === 'function';

    if (state?.mode === 'plan') {
      if (canUseDom) layer.replaceChildren();
      else layer.innerHTML = '';
      return;
    }

    const cam = camArg || camera;
    if (!cam) {
      if (canUseDom) layer.replaceChildren();
      else layer.innerHTML = '';
      return;
    }

    const w =
      Number.isFinite(viewportW) && viewportW > 0
        ? viewportW
        : layer.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 1);
    const h =
      Number.isFinite(viewportH) && viewportH > 0
        ? viewportH
        : layer.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 1);

    if (!canUseDom) {
      let html = '';
      for (let i = 0; i < pins.length; i++) {
        const pin = pins[i];
        if (!isPinVisibleIn3D(pin)) continue;
        const [wx, wy, wz] = resolveWorldPos(pin);
        projVec.set(wx, wy, wz).project(cam);
        if (projVec.z < -1 || projVec.z > 1) continue;
        const sx = (projVec.x * 0.5 + 0.5) * w;
        const sy = (-projVec.y * 0.5 + 0.5) * h;
        if (sx < -32 || sx > w + 32 || sy < -32 || sy > h + 32) continue;
        const safeId = escapeHtml(pin.id);
        const safeNote = escapeHtml(pin.note || 'Pin note');
        const shortNote = escapeHtml(
          pin.note ? (pin.note.length > 28 ? `${pin.note.slice(0, 26)}…` : pin.note) : ''
        );
        html += `<div class="pin-marker" data-pin-id="${safeId}" title="${safeNote}"><span class="pin-marker-num">${i + 1}</span>${shortNote ? `<span class="pin-marker-note">${shortNote}</span>` : ''}<button type="button" class="pin-marker-del" data-pin-delete="${safeId}" aria-label="Delete pin ${i + 1}">&times;</button></div>`;
      }
      layer.innerHTML = html;
      return;
    }

    const nodes = [];
    for (let i = 0; i < pins.length; i++) {
      const pin = pins[i];
      if (!isPinVisibleIn3D(pin)) continue;

      const [wx, wy, wz] = resolveWorldPos(pin);
      projVec.set(wx, wy, wz).project(cam);
      if (projVec.z < -1 || projVec.z > 1) continue;

      const sx = (projVec.x * 0.5 + 0.5) * w;
      const sy = (-projVec.y * 0.5 + 0.5) * h;
      if (sx < -32 || sx > w + 32 || sy < -32 || sy > h + 32) continue;

      const marker = document.createElement('div');
      marker.className = 'pin-marker';
      marker.setAttribute('data-pin-id', pin.id);
      if (marker.dataset) marker.dataset.pinId = pin.id;
      marker.style.left = `${sx.toFixed(1)}px`;
      marker.style.top = `${sy.toFixed(1)}px`;
      marker.setAttribute('title', pin.note || 'Pin note');

      const numEl = document.createElement('span');
      numEl.className = 'pin-marker-num';
      numEl.textContent = String(i + 1);
      marker.appendChild(numEl);

      const shortNote = pin.note
        ? (pin.note.length > 28 ? `${pin.note.slice(0, 26)}…` : pin.note)
        : '';
      if (shortNote) {
        const noteEl = document.createElement('span');
        noteEl.className = 'pin-marker-note';
        noteEl.textContent = shortNote;
        marker.appendChild(noteEl);
      }

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'pin-marker-del';
      delBtn.setAttribute('data-pin-delete', pin.id);
      if (delBtn.dataset) delBtn.dataset.pinDelete = pin.id;
      delBtn.setAttribute('aria-label', `Delete pin ${i + 1}`);
      delBtn.textContent = '×';
      marker.appendChild(delBtn);

      nodes.push(marker);
    }

    layer.replaceChildren(...nodes);
  }

  function updatePinMarkers(svgOverlayEl, containerEl, camArg, viewportW, viewportH) {
    if (svgOverlayEl || !state?.mode || state.mode === 'plan') {
      renderPlanPins(svgOverlayEl);
    }
    render3DPins(containerEl, camArg, viewportW, viewportH);
  }

  function exportGeminiPrompt() {
    const unitLabel = state?.activeUnit || '1b';
    const scenarioLabel = state?.preset || 'current';
    const lines = [
      '# Architectural Pin Notes for Gemini',
      `Unit scope: \`${unitLabel}\` · Scenario: \`${scenarioLabel}\` · Exported: ${new Date().toISOString()}`,
      ''
    ];

    if (!pins.length) {
      lines.push('- [ ] (No pins recorded yet)');
    } else {
      pins.forEach((pin, idx) => {
        const [lx, ly, lz] = pin.localPos;
        const locParts = [
          `unit \`${pin.unitId}\``,
          `floor \`${pin.floor}\``,
          pin.roomId ? `room \`${pin.roomId}\`` : null,
          pin.wallId
            ? `wall \`${pin.wallId}\`${pin.wallOffset !== null ? ` @ offset \`${pin.wallOffset.toFixed(2)} m\`` : ''}`
            : null,
          `local \`(${lx.toFixed(3)}, ${ly.toFixed(3)}, ${lz.toFixed(3)})\``,
          pin.cameraPresetId ? `cam \`${pin.cameraPresetId}\`` : null
        ].filter(Boolean);
        const noteText = pin.note || '(no note text)';
        lines.push(`- [ ] **Pin #${idx + 1}** (${locParts.join(' · ')}): ${noteText}`);
      });
    }

    const markdown = lines.join('\n');
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      navigator.clipboard
        .writeText(markdown)
        .then(() => onToast?.('Copied Gemini pin checklist to clipboard'))
        .catch(() => onToast?.('Generated Gemini pin checklist'));
    }
    return markdown;
  }

  function toggle(force) {
    const next = force !== undefined ? Boolean(force) : !active;
    active = next;
    if (typeof document !== 'undefined') {
      document.body?.classList?.toggle('pins-active', active);
    }
    return active;
  }

  function isActive() {
    return active;
  }

  function getPins() {
    return pins.slice();
  }

  function dispose() {
    active = false;
    bindContainerEvents(null);
    if (typeof document !== 'undefined') {
      document.body?.classList?.remove('pins-active');
    }
  }

  // Keep houseRoot referenced cleanly if passed for future inspection
  void houseRoot;

  return {
    addPinFromHit,
    updatePinMarkers,
    exportGeminiPrompt,
    toggle,
    isActive,
    deletePin,
    clearPins,
    getPins,
    dispose
  };
}
