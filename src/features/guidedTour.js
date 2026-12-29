import { escapeHtml } from '../utils/houseValidation.js';
import { findRoomAtPoint } from './miniMap.js';

/**
 * Guided Presentation Tour controller for #tour-card with swipe gestures and m² badges.
 */
export function createGuidedTourController({
  state,
  getPresetsForActiveUnit,
  computeRoomAreaSqM,
  animateCameraTo,
  applyInteriorPreset,
  setMode,
  onToggleBeforeAfter,
  onStateChange
} = {}) {
  let active = false;
  let currentStep = 0;
  let swipeStartX = null;
  let swipeStartY = null;
  let lastSwipeAt = 0;
  let boundCardEl = null;

  function getPresetsList() {
    const raw = typeof getPresetsForActiveUnit === 'function' ? getPresetsForActiveUnit() : [];
    if (Array.isArray(raw) && raw.length > 0) return raw;
    const fallback = state?.house?.cameraPresets || [];
    const activeUnit = state?.activeUnit ?? 'all';
    return fallback
      .map((p, idx) => ({ p, idx }))
      .filter(({ p }) => activeUnit === 'all' || (p.unitId || '1b') === activeUnit);
  }

  function findRoomForPreset(house, preset) {
    if (!preset || !house?.floors) return null;
    const floors = house.floors;
    const floorFirst = floors.find(f => f.id === preset.floor);

    if (preset.roomId) {
      if (floorFirst?.rooms) {
        const match =
          floorFirst.rooms.find(
            r => r.id === preset.roomId && (!preset.unitId || !r.unitId || r.unitId === preset.unitId)
          ) || floorFirst.rooms.find(r => r.id === preset.roomId);
        if (match) return match;
      }
      for (const f of floors) {
        const match = (f.rooms || []).find(r => r.id === preset.roomId);
        if (match) return match;
      }
    }

    const floorRoomsAll = floorFirst?.rooms || [];
    const unitRooms = preset.unitId
      ? floorRoomsAll.filter(r => (r.unitId || '1b') === preset.unitId)
      : floorRoomsAll;
    const candidateRooms = unitRooms.length > 0 ? unitRooms : floorRoomsAll;

    if (candidateRooms.length > 0) {
      if (Array.isArray(preset.lookAt) && preset.lookAt.length >= 3) {
        const hitLookAt = findRoomAtPoint(candidateRooms, preset.lookAt[0], preset.lookAt[2], 0.05);
        if (hitLookAt) return hitLookAt;
      }
      if (Array.isArray(preset.pos) && preset.pos.length >= 3) {
        const hitPos = findRoomAtPoint(candidateRooms, preset.pos[0], preset.pos[2], 0.05);
        if (hitPos) return hitPos;
      }
    }

    const idStr = typeof preset.id === 'string' ? preset.id : '';
    const searchRooms = candidateRooms.length > 0
      ? candidateRooms
      : floors.flatMap(f => f.rooms || []);
    for (const m of idStr.matchAll(/(?:^|_)(\d{3})(?=_|$)/g)) {
      const digits = m[1];
      const dotted = `${digits[0]}.${digits.slice(1)}`;
      const codeMatch = searchRooms.find(r => {
        const rid = String(r.id || '');
        const rname = String(r.name || '');
        const rcode = String(r.code || '');
        return (
          rid === dotted ||
          rid.endsWith(`_${digits}`) ||
          rcode === dotted ||
          rname.startsWith(dotted) ||
          rname.includes(` ${dotted}`)
        );
      });
      if (codeMatch) return codeMatch;
    }

    return null;
  }

  function formatAreaBadge(preset) {
    if (typeof computeRoomAreaSqM !== 'function') return '';
    const room = findRoomForPreset(state?.house, preset);
    if (!room) return '';
    const sqm = computeRoomAreaSqM(room);
    if (!Number.isFinite(sqm) || sqm <= 0) return '';
    return `${sqm.toFixed(1)} m²`;
  }

  function getTourCardEl() {
    return typeof document !== 'undefined' ? document.getElementById('tour-card') : null;
  }

  function renderTourCard(preset, stepIdx, totalSteps) {
    const card = getTourCardEl();
    if (!card || !preset) return;
    bindCardEvents(card);

    const title = escapeHtml(preset.label || preset.roomId || 'Room');
    const floorText = escapeHtml(preset.floor || state?.floor || '');
    const areaText = formatAreaBadge(preset);
    const stepText = `${stepIdx + 1} / ${totalSteps}`;
    const baEnabled = Boolean(state?.beforeAfter?.enabled);

    card.innerHTML = `
      <div class="tour-card-top">
        <div class="tour-card-badges">
          ${floorText ? `<span class="tour-badge tour-badge-floor">${floorText}</span>` : ''}
          ${areaText ? `<span class="tour-badge tour-badge-area">${escapeHtml(areaText)}</span>` : ''}
        </div>
        <span class="tour-step-counter">${escapeHtml(stepText)}</span>
      </div>
      <div class="tour-card-title">${title}</div>
      <div class="tour-card-actions">
        <button type="button" class="btn btn-sm outline" data-tour-action="prev" aria-label="Previous stop">&#8249; Prev</button>
        <button type="button" class="btn btn-sm ${baEnabled ? 'cyan-active' : 'outline'}" data-tour-action="before-after" aria-pressed="${baEnabled ? 'true' : 'false'}">Before / After</button>
        <button type="button" class="btn btn-sm outline" data-tour-action="next" aria-label="Next stop">Next &#8250;</button>
        <button type="button" class="btn btn-sm danger outline" data-tour-action="stop" aria-label="Exit tour">Exit</button>
      </div>
    `;
  }

  function setTourChromeVisible(visible) {
    if (typeof document === 'undefined') return;
    document.body?.classList?.toggle('tour-active', visible);
    const card = getTourCardEl();
    card?.classList?.toggle('hidden', !visible);
    card?.setAttribute?.('aria-hidden', visible ? 'false' : 'true');
  }

  function goTo(idx) {
    const presets = getPresetsList();
    if (!presets.length) {
      stop();
      return false;
    }

    if (!active) {
      active = true;
      setTourChromeVisible(true);
      onStateChange?.(true);
    }

    const total = presets.length;
    currentStep = ((Math.trunc(Number(idx) || 0) % total) + total) % total;
    const item = presets[currentStep];
    const preset = item?.p ?? item;
    const globalIdx = Number.isInteger(item?.idx) ? item.idx : currentStep;

    if (typeof applyInteriorPreset === 'function') {
      applyInteriorPreset(globalIdx, true, 550);
    } else if (typeof animateCameraTo === 'function' && preset?.pos && preset?.lookAt) {
      animateCameraTo(preset.pos, preset.lookAt, preset.fov ?? 66, 550);
    }

    renderTourCard(preset, currentStep, total);
    return true;
  }

  function start(startIdx = 0) {
    const presets = getPresetsList();
    if (!presets.length) return false;

    active = true;
    setTourChromeVisible(true);
    if (typeof setMode === 'function' && state?.mode !== 'interior') {
      setMode('interior', { animate: false });
    }
    onStateChange?.(true);
    goTo(startIdx);
    return true;
  }

  function stop() {
    const wasActive = active;
    active = false;
    setTourChromeVisible(false);
    if (wasActive) {
      onStateChange?.(false);
    }
  }

  function next() {
    return goTo(currentStep + 1);
  }

  function prev() {
    return goTo(currentStep - 1);
  }

  function isActive() {
    return active;
  }

  function handleAction(action) {
    if (action === 'prev') {
      prev();
    } else if (action === 'next') {
      next();
    } else if (action === 'stop') {
      stop();
    } else if (action === 'before-after') {
      onToggleBeforeAfter?.();
      const presets = getPresetsList();
      const item = presets[currentStep];
      const preset = item?.p ?? item;
      if (active && preset) {
        renderTourCard(preset, currentStep, presets.length);
      }
    }
  }

  function onCardClick(e) {
    const btn = e.target?.closest?.('[data-tour-action]');
    if (!btn) return;
    handleAction(btn.dataset.tourAction);
  }

  function handleSwipeStart(x, y, target) {
    if (target?.closest?.('button')) {
      swipeStartX = null;
      swipeStartY = null;
      return;
    }
    swipeStartX = x;
    swipeStartY = y;
  }

  function handleSwipeEnd(x, y) {
    if (swipeStartX === null || swipeStartY === null) return;
    const dx = x - swipeStartX;
    const dy = y - swipeStartY;
    swipeStartX = null;
    swipeStartY = null;
    if (Math.abs(dx) < 40 || Math.abs(dx) <= Math.abs(dy)) return;
    const now = Date.now();
    if (now - lastSwipeAt < 60) return;
    lastSwipeAt = now;
    if (dx < 0) {
      next();
    } else {
      prev();
    }
  }

  function onPointerDown(e) {
    handleSwipeStart(e.clientX, e.clientY, e.target);
  }

  function onPointerUp(e) {
    handleSwipeEnd(e.clientX, e.clientY);
  }

  function onTouchStart(e) {
    const t = e.changedTouches?.[0];
    if (!t) return;
    handleSwipeStart(t.clientX, t.clientY, e.target);
  }

  function onTouchEnd(e) {
    const t = e.changedTouches?.[0];
    if (!t) return;
    handleSwipeEnd(t.clientX, t.clientY);
  }

  function onSwipeCancel() {
    swipeStartX = null;
    swipeStartY = null;
  }

  function onKeyDown(e) {
    if (!active) return;
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    if (e.key === 'ArrowRight') {
      e.preventDefault?.();
      next();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault?.();
      prev();
    } else if (e.key === 'Escape') {
      e.preventDefault?.();
      stop();
    }
  }

  function bindCardEvents(card) {
    if (boundCardEl === card) return;
    if (boundCardEl) {
      boundCardEl.removeEventListener('click', onCardClick);
      boundCardEl.removeEventListener('pointerdown', onPointerDown);
      boundCardEl.removeEventListener('pointerup', onPointerUp);
      boundCardEl.removeEventListener('pointercancel', onSwipeCancel);
      boundCardEl.removeEventListener('touchstart', onTouchStart);
      boundCardEl.removeEventListener('touchend', onTouchEnd);
      boundCardEl.removeEventListener('touchcancel', onSwipeCancel);
    }
    boundCardEl = card || null;
    if (boundCardEl) {
      boundCardEl.addEventListener('click', onCardClick);
      boundCardEl.addEventListener('pointerdown', onPointerDown);
      boundCardEl.addEventListener('pointerup', onPointerUp);
      boundCardEl.addEventListener('pointercancel', onSwipeCancel);
      boundCardEl.addEventListener('touchstart', onTouchStart, { passive: true });
      boundCardEl.addEventListener('touchend', onTouchEnd, { passive: true });
      boundCardEl.addEventListener('touchcancel', onSwipeCancel);
    }
  }

  if (typeof document !== 'undefined') {
    bindCardEvents(getTourCardEl());
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('keydown', onKeyDown);
  }

  function dispose() {
    stop();
    bindCardEvents(null);
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', onKeyDown);
    }
  }

  return {
    start,
    stop,
    next,
    prev,
    goTo,
    isActive,
    dispose
  };
}
