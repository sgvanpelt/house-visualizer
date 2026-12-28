import * as THREE from 'three';

function round3(n) {
  return Math.round(n * 1000) / 1000;
}

function encodeRefPath(relPath) {
  return relPath
    .split('/')
    .map(seg => encodeURIComponent(seg))
    .join('/');
}

/**
 * Dev-only photo calibration overlay (`?calibrate=1`).
 * Never imported in production builds (guarded by `import.meta.env.DEV` in `src/main.js`).
 */
export async function initCalibrationOverlay({ state, camera, orbit, walkController, requestRender }) {
  if (document.getElementById('dev-calibrate-hud')) return;

  let photoList = [];
  try {
    const res = await fetch('/__dev/reference-list.json', { cache: 'no-store' });
    if (res.ok) {
      const json = await res.json();
      if (Array.isArray(json)) photoList = json.filter(p => typeof p === 'string');
    }
  } catch {
    photoList = [];
  }

  // Styles scoped exclusively to calibration overlay
  const style = document.createElement('style');
  style.id = 'dev-calibrate-styles';
  style.textContent = `
    #dev-calibrate-overlay {
      position: fixed;
      inset: 0;
      z-index: 35;
      pointer-events: none;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    #dev-calibrate-overlay.hidden { display: none; }
    #dev-calibrate-img {
      width: 100%;
      height: 100%;
      object-fit: contain;
      user-select: none;
      pointer-events: none;
    }
    #dev-calibrate-wipe-line {
      position: fixed;
      top: 0;
      bottom: 0;
      width: 2px;
      background: rgba(6, 182, 212, 0.9);
      box-shadow: 0 0 8px rgba(6, 182, 212, 0.7);
      z-index: 36;
      pointer-events: none;
      display: none;
    }
    #dev-calibrate-hud {
      position: fixed;
      top: 64px;
      right: 12px;
      z-index: 60;
      width: 290px;
      max-width: calc(100vw - 24px);
      background: rgba(15, 23, 42, 0.92);
      color: #f8fafc;
      border: 1px solid rgba(148, 163, 184, 0.35);
      border-radius: 12px;
      padding: 10px 12px;
      font: 12px/1.4 system-ui, -apple-system, sans-serif;
      box-shadow: 0 12px 28px rgba(2, 6, 23, 0.45);
      backdrop-filter: blur(8px);
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    #dev-calibrate-hud .cal-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-weight: 700;
      font-size: 12px;
      color: #38bdf8;
    }
    #dev-calibrate-hud label {
      display: flex;
      flex-direction: column;
      gap: 3px;
      font-size: 11px;
      color: #cbd5e1;
    }
    #dev-calibrate-hud select,
    #dev-calibrate-hud input[type="range"] {
      width: 100%;
    }
    #dev-calibrate-hud select {
      background: #1e293b;
      color: #f8fafc;
      border: 1px solid #475569;
      border-radius: 6px;
      padding: 4px 6px;
      font-size: 11px;
    }
    #dev-calibrate-hud .cal-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    #dev-calibrate-hud .cal-check {
      flex-direction: row;
      align-items: center;
      gap: 6px;
      cursor: pointer;
    }
    #dev-calibrate-hud pre {
      margin: 0;
      padding: 6px 8px;
      background: rgba(2, 6, 23, 0.65);
      border: 1px solid rgba(71, 85, 105, 0.5);
      border-radius: 6px;
      font: 11px/1.35 ui-monospace, SFMono-Regular, Menlo, monospace;
      color: #e2e8f0;
      white-space: pre-wrap;
      word-break: break-all;
    }
    #dev-calibrate-hud button {
      background: #0284c7;
      color: #fff;
      border: none;
      border-radius: 7px;
      padding: 6px 10px;
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
    }
    #dev-calibrate-hud button:hover {
      background: #0369a1;
    }
    #dev-calibrate-hud button.secondary {
      background: #334155;
      padding: 3px 7px;
      font-size: 10px;
    }
  `;
  document.head.appendChild(style);

  // Fullscreen non-interactive photo overlay
  const overlay = document.createElement('div');
  overlay.id = 'dev-calibrate-overlay';
  overlay.className = 'hidden';

  const img = document.createElement('img');
  img.id = 'dev-calibrate-img';
  img.alt = 'Reference photo overlay';
  overlay.appendChild(img);

  const wipeLine = document.createElement('div');
  wipeLine.id = 'dev-calibrate-wipe-line';

  document.body.append(overlay, wipeLine);

  // Floating HUD
  const hud = document.createElement('aside');
  hud.id = 'dev-calibrate-hud';

  const head = document.createElement('div');
  head.className = 'cal-head';
  const title = document.createElement('span');
  title.textContent = 'Dev Photo Calibrate';
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'secondary';
  closeBtn.textContent = 'Hide';
  head.append(title, closeBtn);

  // Photo selector
  const photoLabel = document.createElement('label');
  photoLabel.textContent = 'Reference Photo';
  const photoSel = document.createElement('select');
  photoSel.id = 'cal-photo-select';
  const emptyOpt = document.createElement('option');
  emptyOpt.value = '';
  emptyOpt.textContent = photoList.length ? '— Select reference photo —' : '— No photos in reference/ —';
  photoSel.appendChild(emptyOpt);
  for (const rel of photoList) {
    const opt = document.createElement('option');
    opt.value = rel;
    opt.textContent = rel;
    photoSel.appendChild(opt);
  }
  photoLabel.appendChild(photoSel);

  // Opacity slider
  const opLabel = document.createElement('label');
  const opTitle = document.createElement('div');
  opTitle.className = 'cal-row';
  const opSpan = document.createElement('span');
  opSpan.textContent = 'Overlay Opacity';
  const opVal = document.createElement('span');
  opVal.textContent = '45%';
  opTitle.append(opSpan, opVal);
  const opSlider = document.createElement('input');
  opSlider.type = 'range';
  opSlider.min = '0';
  opSlider.max = '100';
  opSlider.value = '45';
  opLabel.append(opTitle, opSlider);

  // Split-wipe toggle + position slider
  const wipeRow = document.createElement('div');
  wipeRow.className = 'cal-row';
  const wipeLabel = document.createElement('label');
  wipeLabel.className = 'cal-check';
  const wipeCheck = document.createElement('input');
  wipeCheck.type = 'checkbox';
  const wipeText = document.createElement('span');
  wipeText.textContent = 'Split-Wipe';
  wipeLabel.append(wipeCheck, wipeText);

  const wipeSlider = document.createElement('input');
  wipeSlider.type = 'range';
  wipeSlider.min = '0';
  wipeSlider.max = '100';
  wipeSlider.value = '50';
  wipeSlider.disabled = true;
  wipeRow.append(wipeLabel, wipeSlider);

  // FOV slider
  const fovLabel = document.createElement('label');
  const fovTitle = document.createElement('div');
  fovTitle.className = 'cal-row';
  const fovSpan = document.createElement('span');
  fovSpan.textContent = 'Camera FOV';
  const fovVal = document.createElement('span');
  fovVal.textContent = `${Math.round(camera.fov)}°`;
  fovTitle.append(fovSpan, fovVal);
  const fovSlider = document.createElement('input');
  fovSlider.type = 'range';
  fovSlider.min = '20';
  fovSlider.max = '110';
  fovSlider.step = '1';
  fovSlider.value = String(Math.round(camera.fov));
  fovLabel.append(fovTitle, fovSlider);

  // Readout
  const readout = document.createElement('pre');
  readout.id = 'cal-cam-readout';

  // Copy button
  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.textContent = 'Copy Camera Preset JSON';

  hud.append(head, photoLabel, opLabel, wipeRow, fovLabel, readout, copyBtn);
  document.body.appendChild(hud);

  const _dir = new THREE.Vector3();
  const _target = new THREE.Vector3();

  function getActivePreset() {
    const presets = state.house?.cameraPresets || [];
    return presets[state.interiorIdx] || null;
  }

  function computeLookAt() {
    if (orbit.enabled) {
      _target.copy(orbit.target);
    } else {
      camera.getWorldDirection(_dir);
      const active = getActivePreset();
      let dist = 2.5;
      if (active?.pos && active?.lookAt) {
        const d = Math.hypot(
          active.lookAt[0] - active.pos[0],
          active.lookAt[1] - active.pos[1],
          active.lookAt[2] - active.pos[2]
        );
        if (Number.isFinite(d) && d > 0.3) dist = d;
      }
      _target.copy(camera.position).addScaledVector(_dir, dist);
    }
    return [round3(_target.x), round3(_target.y), round3(_target.z)];
  }

  function buildPresetJsonObj() {
    const active = getActivePreset();
    const pos = [round3(camera.position.x), round3(camera.position.y), round3(camera.position.z)];
    const lookAt = computeLookAt();
    const obj = {
      id: active?.id || 'custom_preset',
      unitId: active?.unitId || state.activeUnit || '1b',
      floor: state.floor,
      label: active?.label || 'Calibrated Preset',
      pos,
      lookAt,
      fov: Math.round(camera.fov)
    };
    if (photoSel.value) {
      obj.referencePhoto = photoSel.value;
    } else if (active?.referencePhoto) {
      obj.referencePhoto = active.referencePhoto;
    }
    return obj;
  }

  function updateOverlayVisuals() {
    const rel = photoSel.value;
    const opacity = Number(opSlider.value) / 100;
    opVal.textContent = `${opSlider.value}%`;

    if (!rel || opacity <= 0) {
      overlay.classList.add('hidden');
      wipeLine.style.display = 'none';
      return;
    }

    const src = `/__dev/reference/${encodeRefPath(rel)}`;
    if (img.dataset.rel !== rel) {
      img.dataset.rel = rel;
      img.src = src;
    }
    overlay.classList.remove('hidden');
    img.style.opacity = String(opacity);

    if (wipeCheck.checked) {
      const pct = Number(wipeSlider.value);
      img.style.clipPath = `inset(0 ${100 - pct}% 0 0)`;
      wipeLine.style.display = 'block';
      wipeLine.style.left = `${pct}%`;
      wipeSlider.disabled = false;
    } else {
      img.style.clipPath = '';
      wipeLine.style.display = 'none';
      wipeSlider.disabled = true;
    }
  }

  let lastPresetKey = '';
  function syncFromPresetAndCamera() {
    const active = getActivePreset();
    const pKey = active ? `${active.id}|${state.interiorIdx}|${state.mode}` : '';
    if (pKey && pKey !== lastPresetKey) {
      lastPresetKey = pKey;
      if (active?.referencePhoto && photoList.includes(active.referencePhoto)) {
        photoSel.value = active.referencePhoto;
        updateOverlayVisuals();
      }
    }

    const pos = [round3(camera.position.x), round3(camera.position.y), round3(camera.position.z)];
    const lookAt = computeLookAt();
    const fov = Math.round(camera.fov);
    if (Number(fovSlider.value) !== fov) {
      fovSlider.value = String(fov);
    }
    fovVal.textContent = `${fov}°`;
    readout.textContent =
      `pos:    [${pos.join(', ')}]\n` +
      `lookAt: [${lookAt.join(', ')}]\n` +
      `fov:    ${fov}  (${state.activeUnit}/${state.floor})`;
  }

  photoSel.addEventListener('change', updateOverlayVisuals);
  opSlider.addEventListener('input', updateOverlayVisuals);
  wipeCheck.addEventListener('change', updateOverlayVisuals);
  wipeSlider.addEventListener('input', updateOverlayVisuals);
  fovSlider.addEventListener('input', () => {
    const nextFov = Number(fovSlider.value);
    if (Number.isFinite(nextFov) && nextFov >= 15 && nextFov <= 120) {
      camera.fov = nextFov;
      camera.updateProjectionMatrix();
      requestRender?.();
      syncFromPresetAndCamera();
    }
  });

  copyBtn.addEventListener('click', async () => {
    const payload = JSON.stringify(buildPresetJsonObj(), null, 2);
    try {
      await navigator.clipboard.writeText(payload);
      const orig = copyBtn.textContent;
      copyBtn.textContent = 'Copied!';
      setTimeout(() => {
        copyBtn.textContent = orig;
      }, 1400);
    } catch {
      readout.textContent = payload;
    }
  });

  let minimized = false;
  closeBtn.addEventListener('click', () => {
    minimized = !minimized;
    closeBtn.textContent = minimized ? 'Show' : 'Hide';
    for (const child of [photoLabel, opLabel, wipeRow, fovLabel, readout, copyBtn]) {
      child.style.display = minimized ? 'none' : '';
    }
  });

  // Auto-select initial preset photo if present
  const initPreset = getActivePreset();
  if (initPreset?.referencePhoto && photoList.includes(initPreset.referencePhoto)) {
    photoSel.value = initPreset.referencePhoto;
  }
  updateOverlayVisuals();
  syncFromPresetAndCamera();

  // Keep readout synchronized smoothly without mutating app render loop
  const timerId = window.setInterval(syncFromPresetAndCamera, 120);
  orbit.addEventListener('change', syncFromPresetAndCamera);
  if (walkController) {
    window.addEventListener('pointermove', syncFromPresetAndCamera);
    window.addEventListener('keyup', syncFromPresetAndCamera);
  }
  window.addEventListener('beforeunload', () => window.clearInterval(timerId), { once: true });
}
