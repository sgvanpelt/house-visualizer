import * as THREE from 'three';

/**
 * Sync 2D Plan comparison SVG clip-path and #wipe-handle position to splitRatio (0..1).
 */
export function updatePlanSplitClip(planCompareSvgEl, splitRatio) {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(splitRatio) ? splitRatio : 0.5));
  const pct = `${(clamped * 100).toFixed(2)}%`;
  if (planCompareSvgEl?.style) {
    planCompareSvgEl.style.clipPath = `inset(0 0 0 ${pct})`;
    planCompareSvgEl.style.webkitClipPath = `inset(0 0 0 ${pct})`;
  }
  const handleEl = typeof document !== 'undefined' ? document.getElementById('wipe-handle') : null;
  if (handleEl?.style) {
    handleEl.style.left = pct;
    handleEl.setAttribute('aria-valuenow', String(Math.round(clamped * 100)));
  }
  return clamped;
}

/**
 * Before / After split-screen comparison controller for 3D scissor pass & 2D Plan wipe.
 */
export function createBeforeAfterController({
  state,
  renderer,
  scene,
  camera,
  onChange,
  requestRender
} = {}) {
  if (state && !state.beforeAfter) {
    state.beforeAfter = {
      enabled: false,
      scenarioA: 'current',
      scenarioB: 'desired',
      splitRatio: 0.5
    };
  } else if (state?.beforeAfter) {
    state.beforeAfter.enabled = Boolean(state.beforeAfter.enabled);
    state.beforeAfter.scenarioA = state.beforeAfter.scenarioA || 'current';
    state.beforeAfter.scenarioB = state.beforeAfter.scenarioB || 'desired';
    if (!Number.isFinite(state.beforeAfter.splitRatio)) {
      state.beforeAfter.splitRatio = 0.5;
    }
  }

  const _renderSize = new THREE.Vector2();
  const _objsA = [];
  const _visA = [];
  const _objsB = [];
  const _visB = [];

  let dragging = false;
  let activePointerId = null;
  let boundHandle = null;

  function getBeforeAfterState() {
    if (!state) {
      return { enabled: false, scenarioA: 'current', scenarioB: 'desired', splitRatio: 0.5 };
    }
    if (!state.beforeAfter) {
      state.beforeAfter = {
        enabled: false,
        scenarioA: 'current',
        scenarioB: 'desired',
        splitRatio: 0.5
      };
    }
    return state.beforeAfter;
  }

  function syncUI() {
    if (typeof document === 'undefined') return;
    const ba = getBeforeAfterState();
    const overlayEl = document.getElementById('wipe-overlay');
    const compareSvgEl = document.getElementById('plan-svg-compare');
    const labelAEl = document.getElementById('wipe-label-a');
    const labelBEl = document.getElementById('wipe-label-b');

    overlayEl?.classList.toggle('hidden', !ba.enabled);
    overlayEl?.setAttribute('aria-hidden', ba.enabled ? 'false' : 'true');
    compareSvgEl?.classList.toggle('hidden', !ba.enabled);
    document.body?.classList?.toggle('before-after-active', ba.enabled);

    if (labelAEl) {
      const lblA = state?.house?.renovationPresets?.[ba.scenarioA]?.label || ba.scenarioA;
      labelAEl.textContent = lblA;
    }
    if (labelBEl) {
      const lblB = state?.house?.renovationPresets?.[ba.scenarioB]?.label || ba.scenarioB;
      labelBEl.textContent = lblB;
    }

    updatePlanSplitClip(compareSvgEl, ba.splitRatio);
  }

  function renderDualScissor() {
    if (!renderer || !scene || !camera) return;
    const ba = getBeforeAfterState();

    renderer.getSize?.(_renderSize);
    const w = _renderSize.x > 0 ? _renderSize.x : renderer.domElement?.clientWidth || 1;
    const h = _renderSize.y > 0 ? _renderSize.y : renderer.domElement?.clientHeight || 1;
    const ratio = Math.max(0, Math.min(1, Number.isFinite(ba.splitRatio) ? ba.splitRatio : 0.5));
    const splitPx = Math.max(0, Math.min(w, Math.round(w * ratio)));

    _objsA.length = 0;
    _visA.length = 0;
    _objsB.length = 0;
    _visB.length = 0;

    const isCulledNode = obj => {
      if (obj.visible === false && obj.userData?.unitId) {
        return true;
      }
      let p = obj.parent;
      while (p) {
        if (p.visible === false) return true;
        p = p.parent;
      }
      return false;
    };

    scene.traverse(obj => {
      const scope = obj.userData?.presetScope;
      if (scope === 'A') {
        if (isCulledNode(obj)) return;
        _objsA.push(obj);
        _visA.push(obj.visible);
      } else if (scope === 'B') {
        if (isCulledNode(obj)) return;
        _objsB.push(obj);
        _visB.push(obj.visible);
      }
    });

    renderer.autoClear = false;
    try {
      // Left pass (x: 0..splitPx): Scenario A visible, Scenario B hidden
      for (let i = 0; i < _objsA.length; i++) _objsA[i].visible = true;
      for (let i = 0; i < _objsB.length; i++) _objsB[i].visible = false;
      renderer.setScissorTest(true);
      renderer.setScissor(0, 0, splitPx, h);
      renderer.clear();
      renderer.render(scene, camera);

      // Right pass (x: splitPx..w): Scenario B visible, Scenario A hidden
      for (let i = 0; i < _objsA.length; i++) _objsA[i].visible = false;
      for (let i = 0; i < _objsB.length; i++) _objsB[i].visible = true;
      renderer.setScissor(splitPx, 0, Math.max(0, w - splitPx), h);
      renderer.clear();
      renderer.render(scene, camera);
    } finally {
      for (let i = 0; i < _objsA.length; i++) _objsA[i].visible = _visA[i];
      for (let i = 0; i < _objsB.length; i++) _objsB[i].visible = _visB[i];
      _objsA.length = 0;
      _visA.length = 0;
      _objsB.length = 0;
      _visB.length = 0;
      renderer.setScissorTest(false);
      renderer.autoClear = true;
    }
  }

  function setSplitRatio(nextRatio) {
    const ba = getBeforeAfterState();
    const clamped = Math.max(0.02, Math.min(0.98, Number.isFinite(nextRatio) ? nextRatio : 0.5));
    ba.splitRatio = clamped;
    const compareSvgEl =
      typeof document !== 'undefined' ? document.getElementById('plan-svg-compare') : null;
    updatePlanSplitClip(compareSvgEl, clamped);
    requestRender?.();
    return clamped;
  }

  function setScenarios({ scenarioA, scenarioB } = {}) {
    const ba = getBeforeAfterState();
    let changed = false;
    if (typeof scenarioA === 'string' && scenarioA && scenarioA !== ba.scenarioA) {
      ba.scenarioA = scenarioA;
      changed = true;
    }
    if (typeof scenarioB === 'string' && scenarioB && scenarioB !== ba.scenarioB) {
      ba.scenarioB = scenarioB;
      changed = true;
    }
    syncUI();
    if (changed) {
      onChange?.(ba);
      requestRender?.();
    }
  }

  function toggle(force) {
    const ba = getBeforeAfterState();
    const next = force !== undefined ? Boolean(force) : !ba.enabled;
    if (ba.enabled === next) {
      syncUI();
      return ba.enabled;
    }
    ba.enabled = next;
    syncUI();
    onChange?.(ba);
    requestRender?.();
    return ba.enabled;
  }

  function isEnabled() {
    return Boolean(getBeforeAfterState().enabled);
  }

  function computeRatioFromClientX(clientX) {
    const overlayEl =
      typeof document !== 'undefined' ? document.getElementById('wipe-overlay') : null;
    const rect = overlayEl?.getBoundingClientRect?.();
    const left = rect && rect.width > 0 ? rect.left : 0;
    const width =
      rect && rect.width > 0
        ? rect.width
        : typeof window !== 'undefined' && window.innerWidth > 0
          ? window.innerWidth
          : 1;
    return Math.max(0.02, Math.min(0.98, (clientX - left) / width));
  }

  function onPointerDown(e) {
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault?.();
    e.stopPropagation?.();
    dragging = true;
    activePointerId = e.pointerId ?? null;
    if (activePointerId !== null) {
      try {
        boundHandle?.setPointerCapture?.(activePointerId);
      } catch {
        // Ignore if element is detached or pointer capture unsupported
      }
    }
    setSplitRatio(computeRatioFromClientX(e.clientX));
  }

  function onPointerMove(e) {
    if (!dragging) return;
    if (activePointerId !== null && e.pointerId !== undefined && e.pointerId !== activePointerId) {
      return;
    }
    e.preventDefault?.();
    setSplitRatio(computeRatioFromClientX(e.clientX));
  }

  function onPointerUp(e) {
    if (!dragging) return;
    if (activePointerId !== null && e.pointerId !== undefined && e.pointerId !== activePointerId) {
      return;
    }
    if (activePointerId !== null) {
      try {
        boundHandle?.releasePointerCapture?.(activePointerId);
      } catch {
        // Ignore release errors
      }
    }
    dragging = false;
    activePointerId = null;
  }

  function onKeyDown(e) {
    const ba = getBeforeAfterState();
    const step = e.shiftKey ? 0.1 : 0.02;
    let next = null;
    if (e.key === 'ArrowLeft') {
      next = (Number.isFinite(ba.splitRatio) ? ba.splitRatio : 0.5) - step;
    } else if (e.key === 'ArrowRight') {
      next = (Number.isFinite(ba.splitRatio) ? ba.splitRatio : 0.5) + step;
    } else if (e.key === 'Home') {
      next = 0.02;
    } else if (e.key === 'End') {
      next = 0.98;
    }
    if (next === null) return;
    e.preventDefault?.();
    e.stopPropagation?.();
    setSplitRatio(next);
  }

  function bindHandle(handleEl) {
    if (boundHandle === handleEl) return;
    if (boundHandle) {
      boundHandle.removeEventListener('pointerdown', onPointerDown);
      boundHandle.removeEventListener('pointermove', onPointerMove);
      boundHandle.removeEventListener('pointerup', onPointerUp);
      boundHandle.removeEventListener('pointercancel', onPointerUp);
      boundHandle.removeEventListener('keydown', onKeyDown);
    }
    boundHandle = handleEl || null;
    if (boundHandle) {
      boundHandle.addEventListener('pointerdown', onPointerDown);
      boundHandle.addEventListener('pointermove', onPointerMove);
      boundHandle.addEventListener('pointerup', onPointerUp);
      boundHandle.addEventListener('pointercancel', onPointerUp);
      boundHandle.addEventListener('keydown', onKeyDown);
    }
  }

  if (typeof document !== 'undefined') {
    bindHandle(document.getElementById('wipe-handle'));
  }

  function dispose() {
    bindHandle(null);
    dragging = false;
    activePointerId = null;
    if (typeof document !== 'undefined') {
      document.body?.classList?.remove('before-after-active');
    }
  }

  return {
    renderDualScissor,
    updatePlanSplitClip,
    setSplitRatio,
    setScenarios,
    toggle,
    isEnabled,
    syncUI,
    bindHandle,
    dispose
  };
}
