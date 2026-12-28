import './styles/main.css';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

import { composeEstate, getUnitMeta } from './data/composeEstate.js';
import { buildHouseScene } from './scene/buildHouse.js';
import { createEnvironmentSystem } from './scene/environment.js';
import { renderPlanSVG } from './plan/svgRenderer.js';
import { WalkController } from './walk/collision.js';
import { RenovationStudio } from './editor/renovationStudio.js';
import { escapeHtml } from './utils/houseValidation.js';

const houseDataBaseline = composeEstate();

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

// =========================================================================
// 1. APPLICATION STATE
// =========================================================================
const state = {
  house: deepClone(houseDataBaseline),
  activeUnit: houseDataBaseline.defaultUnit || '1b', // 'all' | '1c' | '1b' | '1a' | '135'
  preset: houseDataBaseline.activePreset || 'current', // 'current' | 'desired'
  mode: '3d', // 'plan' | '3d' | 'interior' | 'walk' | 'exterior'
  floor: '1F', // '0F' | '1F' | '2F'
  showFurniture: true,
  showDimensions: true,
  showLabels: true,
  showBothFloors: false,
  showCeilings: false,
  showFog: true,
  showCompass: true,
  hour: 16.5,
  interiorIdx: 5,
  exteriorIdx: 0,
  renovateOpen: false,
  selectedWallId: null,
  planPan: { x: 0, y: 0, zoom: 1.0 }
};

// =========================================================================
// 2. THREE.JS RENDERER, SCENE, CAMERA, ORBIT CONTROLS & LIGHTING
// =========================================================================
const isMobileDevice = window.innerWidth < 768 || window.matchMedia?.('(pointer: coarse)').matches;
const getTargetPixelRatio = () => Math.min(window.devicePixelRatio, isMobileDevice ? 1.25 : 2);

const container3d = document.getElementById('viewport-3d');
const renderer = new THREE.WebGLRenderer({ antialias: !isMobileDevice, powerPreference: 'high-performance' });
renderer.setPixelRatio(getTargetPixelRatio());
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = isMobileDevice ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
// Cache static shadow maps — re-render only when scene geometry, visibility, or sun angle changes
renderer.shadowMap.autoUpdate = false;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
renderer.outputColorSpace = THREE.SRGBColorSpace;
container3d.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xf4f6f9);

const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.08, 140);
camera.position.set(11.2, 12.2, 11.2);

const orbit = new OrbitControls(camera, renderer.domElement);
orbit.enableDamping = true;
orbit.dampingFactor = 0.08;
orbit.target.set(3.1, 3.8, 3.1);
orbit.maxPolarAngle = Math.PI * 0.49;

// Phase 1 atmospheric sky dome, PMREM reflections & calibrated lighting rig
const envSystem = createEnvironmentSystem(renderer, scene);

// Phase 4 selective HDR bloom post-processing (tuned for mobile & desktop)
const composer = new EffectComposer(renderer);
composer.setPixelRatio(getTargetPixelRatio());
const renderPass = new RenderPass(scene, camera);
const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.16,
  0.34,
  0.96
);
const outputPass = new OutputPass();
composer.addPass(renderPass);
composer.addPass(bloomPass);
composer.addPass(outputPass);

const houseRoot = new THREE.Group();
scene.add(houseRoot);

const exteriorEnvGroup = new THREE.Group();
scene.add(exteriorEnvGroup);

let builtScene = {
  layers: {},
  floorRoots: {},
  roofGroup: null,
  wallHitMeshes: [],
  collisionSegments: [],
  interiorLights: [],
  exteriorLights: [],
  unitObjects: []
};

// =========================================================================
// 3. WALK CONTROLLER & RENOVATION STUDIO
// =========================================================================
const walkController = new WalkController({
  camera,
  getFloor: () => state.floor,
  getMode: () => state.mode,
  getCollisionSegments: () => builtScene.collisionSegments
});

walkController.bindEvents(
  renderer.domElement,
  document.getElementById('joystick-zone'),
  document.getElementById('joystick-knob')
);

function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._tid);
  t._tid = setTimeout(() => t.classList.remove('show'), 2300);
}

const renovationStudio = new RenovationStudio({
  state,
  baselineHouse: houseDataBaseline,
  onChange: syncAllViews,
  onToast: showToast
});

// =========================================================================
// 4. SCENE REBUILD, VISIBILITY & TIME-OF-DAY LIGHTING
// =========================================================================
function getFloorData(fid) {
  return state.house.floors.find(f => f.id === fid) || state.house.floors[0];
}

function getActiveUnitMeta() {
  return getUnitMeta(state.house, state.activeUnit);
}

function getActiveCenterAndExtent() {
  const um = getActiveUnitMeta();
  if (um) {
    const w = um.bounds.x2 - um.bounds.x1;
    const d = um.bounds.z2 - um.bounds.z1;
    return {
      center: um.center,
      extent: Math.max(10.5, Math.max(w, d) * 1.65)
    };
  }
  const eb = state.house.estateBounds || { x1: 0, z1: -7.22, x2: 6.2, z2: 12.08 };
  const w = eb.x2 - eb.x1;
  const d = eb.z2 - eb.z1;
  return {
    center: [(eb.x1 + eb.x2) / 2, (eb.z1 + eb.z2) / 2],
    extent: Math.max(16, Math.max(w, d) * 0.85)
  };
}

function getVisibleCameraPresets() {
  const all = state.house.cameraPresets || [];
  return all
    .map((p, idx) => ({ p, idx }))
    .filter(({ p }) => state.activeUnit === 'all' || (p.unitId || '1b') === state.activeUnit);
}

function focus3DOnActiveUnit() {
  const elev = getFloorData(state.floor).elevation;
  const { center, extent } = getActiveCenterAndExtent();
  const isAll = state.activeUnit === 'all';
  const dist = isAll ? Math.max(22.0, extent * 0.95) : Math.max(8.1, extent * 0.78);
  orbit.target.set(center[0], elev + 1.0, center[1]);
  camera.position.set(center[0] + dist, elev + (isAll ? 18.0 : Math.max(9.4, dist * 0.85)), center[1] + dist);
  orbit.update();
}

function focusExteriorOnActiveUnit() {
  const um = getActiveUnitMeta();
  if (!um) {
    const ep = state.house.exteriorPresets?.[0];
    if (ep) {
      camera.position.set(...ep.pos);
      orbit.target.set(...ep.target);
      orbit.update();
    }
    return;
  }
  const [, cz] = um.center;
  const midY = um.id === '135' ? 1.8 : um.id === '1a' ? 5.0 : 4.1;
  const dist = um.id === '135' ? 28.0 : um.id === '1a' ? 18.5 : um.id === '1c' ? 16.5 : 12.2;
  orbit.target.set(0.1, midY, cz);
  camera.position.set(-dist, midY + (um.id === '135' ? 3.5 : -0.1), cz + (um.id === '1b' ? -0.9 : 0.8));
  orbit.update();
}

function rebuild3D() {
  builtScene = buildHouseScene({
    house: state.house,
    preset: state.preset,
    selectedWallId: state.selectedWallId,
    allowSelectionHighlight: state.renovateOpen || state.mode === '3d' || state.mode === 'plan',
    houseRoot,
    exteriorEnvGroup
  });
  applyVisibilityAndLighting();
}

function applyVisibilityAndLighting() {
  const isExt = state.mode === 'exterior';
  const isIntOrWalk = state.mode === 'interior' || state.mode === 'walk';
  const is3D = state.mode === '3d';
  const showAllUnits = state.activeUnit === 'all' || isExt || isIntOrWalk;

  for (const f of state.house.floors) {
    const layer = builtScene.layers[f.id];
    if (!layer) continue;
    const isUnderground = f.elevation < -0.1;
    const showFloor = (isExt && !isUnderground) || isIntOrWalk || (is3D && (state.showBothFloors || state.floor === f.id));
    layer.root.visible = showFloor;
    layer.ceilings.visible = isExt || isIntOrWalk || state.showCeilings;
    // Skip occluded indoor furniture & contact shadows in Exterior street mode
    layer.furniture.visible = isExt ? false : state.showFurniture;
    // Only evaluate indoor PointLights for the active floor in Interior/Walk (0 indoor lights in Exterior/3D!)
    layer.lights.visible = isIntOrWalk && state.floor === f.id;
  }

  for (const entry of builtScene.unitObjects || []) {
    entry.obj.visible = showAllUnits || entry.unitId === state.activeUnit;
  }

  if (builtScene.roofGroup) {
    builtScene.roofGroup.visible = isExt;
  }
  exteriorEnvGroup.visible = isExt || isIntOrWalk;

  const focus = isExt || isIntOrWalk
    ? { center: [3.1, 2.4], extent: 18 }
    : getActiveCenterAndExtent();

  // Time-of-day sky dome, reflections, shadows & exposure
  const { dayFactor, nightFactor } = envSystem.update({
    hour: state.hour,
    is3D,
    isExt,
    isIntOrWalk,
    showFog: state.showFog,
    focusCenter: focus.center,
    shadowExtent: focus.extent
  });

  // Warm interior practical lamps (hidden outside Interior/Walk to avoid fragment shader overhead)
  const lampBoost = 1.9 + (1 - dayFactor) * 4.4;
  for (const light of builtScene.interiorLights) {
    light.intensity = isIntOrWalk ? lampBoost : 0.0;
  }

  // Exterior architectural sconces & lanterns: completely toggle .visible off during bright day
  // so Three.js removes them from the compiled PBR light loop (huge mobile GPU speedup!)
  const extBoost = 0.25 + (1 - dayFactor) * 2.6 + nightFactor * 1.4;
  const enableExtLights = isExt && (dayFactor < 0.72 || nightFactor > 0.05);
  for (const light of builtScene.exteriorLights || []) {
    light.visible = enableExtLights;
    light.intensity = enableExtLights ? extBoost : 0.0;
  }

  // Selective bloom intensity: skip full HDR bloom pipeline in daytime on mobile or 3D dollhouse
  bloomPass.strength = is3D ? 0.0 : isExt && dayFactor > 0.45 ? 0.0 : 0.14 + nightFactor * 0.16;

  // Refresh cached shadow map whenever scene visibility, mode, unit, or sun angle updates
  renderer.shadowMap.needsUpdate = true;
}

function updateBrandSubtitle() {
  const sub = document.getElementById('brand-sub');
  if (!sub) return;
  const um = getActiveUnitMeta();
  if (!um) {
    sub.textContent = 'All 4 units · 1c · 1b · 1a/135';
    return;
  }
  const w = (um.bounds.x2 - um.bounds.x1).toFixed(2);
  const d = (um.bounds.z2 - um.bounds.z1).toFixed(2);
  const tag = um.status === 'placeholder' ? 'shell' : `${w} × ${d} m`;
  sub.textContent = `${um.label} · ${tag}`;
}

function updateUnitButtons() {
  document.querySelectorAll('#unit-seg .btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.unit === state.activeUnit);
  });
  updateBrandSubtitle();
}

function updatePresetButtons() {
  document.querySelectorAll('#preset-seg .btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.preset === state.preset);
  });
}

function updateFloorButtons() {
  const um = getActiveUnitMeta();
  document.querySelectorAll('#floor-seg .btn').forEach(btn => {
    const allowed = !um || um.floors.includes(btn.dataset.floor);
    btn.disabled = !allowed;
    btn.classList.toggle('active', btn.dataset.floor === state.floor);
  });
}

function syncAllViews() {
  updateUnitButtons();
  updatePresetButtons();
  updateFloorButtons();
  rebuild3D();
  if (state.mode === 'plan') {
    renderPlanSVG(document.getElementById('plan-svg'), state);
  }
  renovationStudio.refreshUI();
}

// =========================================================================
// 5. MODE SWITCHING & CAMERA PRESETS
// =========================================================================
function applyInteriorPreset(idx) {
  const presets = state.house.cameraPresets || [];
  if (!presets.length) return;
  state.interiorIdx = ((idx % presets.length) + presets.length) % presets.length;
  const p = presets[state.interiorIdx];
  state.floor = p.floor;
  updateFloorButtons();
  walkController.setLookAt(p.pos, p.lookAt);
  applyVisibilityAndLighting();
  renderBottomBar();
}

function stepVisibleInteriorPreset(delta) {
  const visible = getVisibleCameraPresets();
  if (!visible.length) return;
  const curPos = Math.max(0, visible.findIndex(v => v.idx === state.interiorIdx));
  const next = visible[(curPos + delta + visible.length) % visible.length];
  applyInteriorPreset(next.idx);
}

function setMode(newMode) {
  state.mode = newMode;
  document.querySelectorAll('#mode-seg .btn[data-mode]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.mode === newMode);
  });

  const planEl = document.getElementById('viewport-plan');
  const v3dEl = document.getElementById('viewport-3d');
  const joyEl = document.getElementById('joystick-zone');

  if (newMode === 'plan') {
    planEl.classList.remove('hidden');
    v3dEl.classList.add('hidden');
    joyEl.classList.remove('visible');
    renderPlanSVG(document.getElementById('plan-svg'), state);
  } else {
    planEl.classList.add('hidden');
    v3dEl.classList.remove('hidden');
    joyEl.classList.toggle('visible', newMode === 'walk');

    if (newMode === '3d') {
      orbit.enabled = true;
      camera.fov = 48;
      camera.updateProjectionMatrix();
      focus3DOnActiveUnit();
    } else if (newMode === 'exterior') {
      orbit.enabled = true;
      camera.fov = 46;
      camera.updateProjectionMatrix();
      const ep = state.house.exteriorPresets[state.exteriorIdx];
      camera.position.set(...ep.pos);
      orbit.target.set(...ep.target);
      orbit.update();
    } else if (newMode === 'interior' || newMode === 'walk') {
      orbit.enabled = false;
      camera.fov = 66;
      camera.updateProjectionMatrix();
      if (state.selectedWallId && !state.renovateOpen) {
        state.selectedWallId = null;
        rebuild3D();
      }
      const visible = getVisibleCameraPresets();
      const match = visible.find(v => v.idx === state.interiorIdx) || visible[0];
      applyInteriorPreset(match ? match.idx : state.interiorIdx);
    }
    applyVisibilityAndLighting();
  }
  renderBottomBar();
}

// =========================================================================
// 6. CONTEXTUAL BOTTOM BAR
// =========================================================================
function formatHour(h) {
  const hr = Math.floor(h) % 24;
  const mn = Math.round((h - Math.floor(h)) * 60);
  const suffix = hr >= 12 ? 'PM' : 'AM';
  const h12 = hr % 12 || 12;
  return `${h12}:${mn < 10 ? '0' : ''}${mn} ${suffix}`;
}

function renderBottomBar() {
  const bar = document.getElementById('bottombar');

  if (state.mode === 'plan') {
    bar.innerHTML = `
      <div class="ctrl-group">
        <button class="toggle-chip ${state.showFurniture ? 'on' : ''}" id="t-furn">Furniture</button>
        <button class="toggle-chip ${state.showDimensions ? 'on' : ''}" id="t-dim">Dimensions</button>
        <button class="toggle-chip ${state.showLabels ? 'on' : ''}" id="t-lbl">Labels</button>
      </div>
      <div class="divider"></div>
      <div class="ctrl-group">
        <button class="btn btn-sm outline" id="z-out">&minus;</button>
        <span class="ctrl-label">${Math.round(state.planPan.zoom * 100)}%</span>
        <button class="btn btn-sm outline" id="z-in">+</button>
        <button class="btn btn-sm outline" id="z-rst">Reset</button>
      </div>
      <span class="hint-badge">Click any wall to edit</span>
    `;
    const svgEl = document.getElementById('plan-svg');
    bar.querySelector('#t-furn').onclick = () => {
      state.showFurniture = !state.showFurniture;
      renderPlanSVG(svgEl, state);
      renderBottomBar();
    };
    bar.querySelector('#t-dim').onclick = () => {
      state.showDimensions = !state.showDimensions;
      renderPlanSVG(svgEl, state);
      renderBottomBar();
    };
    bar.querySelector('#t-lbl').onclick = () => {
      state.showLabels = !state.showLabels;
      renderPlanSVG(svgEl, state);
      renderBottomBar();
    };
    bar.querySelector('#z-out').onclick = () => {
      state.planPan.zoom = Math.max(0.5, state.planPan.zoom - 0.15);
      renderPlanSVG(svgEl, state);
      renderBottomBar();
    };
    bar.querySelector('#z-in').onclick = () => {
      state.planPan.zoom = Math.min(2.6, state.planPan.zoom + 0.15);
      renderPlanSVG(svgEl, state);
      renderBottomBar();
    };
    bar.querySelector('#z-rst').onclick = () => {
      state.planPan = { x: 0, y: 0, zoom: 1.0 };
      renderPlanSVG(svgEl, state);
      renderBottomBar();
    };
  } else if (state.mode === '3d') {
    bar.innerHTML = `
      <div class="ctrl-group">
        <button class="toggle-chip ${state.showFurniture ? 'on' : ''}" id="t-furn">Furniture</button>
        <button class="toggle-chip ${state.showBothFloors ? 'on' : ''}" id="t-both">All Floors</button>
        <button class="toggle-chip ${state.showCeilings ? 'on' : ''}" id="t-ceil">Ceilings</button>
        <button class="toggle-chip ${state.showCompass ? 'on' : ''}" id="t-comp">Compass</button>
      </div>
      <div class="divider"></div>
      <div class="ctrl-group">
        <span class="ctrl-label">${formatHour(state.hour)}</span>
        <input type="range" class="time-slider" id="s-time" min="6" max="22" step="0.5" value="${state.hour}" />
      </div>
      <span class="hint-badge">Drag to orbit &middot; WASD to pan &middot; Click wall to edit</span>
    `;
    bar.querySelector('#t-furn').onclick = () => {
      state.showFurniture = !state.showFurniture;
      applyVisibilityAndLighting();
      renderBottomBar();
    };
    bar.querySelector('#t-both').onclick = () => {
      state.showBothFloors = !state.showBothFloors;
      applyVisibilityAndLighting();
      renderBottomBar();
    };
    bar.querySelector('#t-ceil').onclick = () => {
      state.showCeilings = !state.showCeilings;
      applyVisibilityAndLighting();
      renderBottomBar();
    };
    bar.querySelector('#t-comp').onclick = () => {
      state.showCompass = !state.showCompass;
      updateCompassHUD();
      renderBottomBar();
    };
    bar.querySelector('#s-time').oninput = e => {
      state.hour = parseFloat(e.target.value);
      applyVisibilityAndLighting();
      e.target.previousElementSibling.textContent = formatHour(state.hour);
    };
  } else if (state.mode === 'interior' || state.mode === 'walk') {
    const visible = getVisibleCameraPresets();
    const opts = visible
      .map(({ p, idx }) => {
        const prefix = state.activeUnit === 'all' ? `[${escapeHtml(p.unitId || '1b')}] ` : '';
        return `<option value="${Number(idx)}" ${idx === state.interiorIdx ? 'selected' : ''}>${prefix}${escapeHtml(p.label)}</option>`;
      })
      .join('');
    bar.innerHTML = `
      <div class="ctrl-group">
        <button class="btn btn-sm outline" id="p-prev">&lsaquo;</button>
        <select class="hud-select" id="p-sel">${opts}</select>
        <button class="btn btn-sm outline" id="p-next">&rsaquo;</button>
      </div>
      <div class="divider"></div>
      <div class="ctrl-group">
        <button class="toggle-chip ${state.showFurniture ? 'on' : ''}" id="t-furn">Furniture</button>
        <button class="toggle-chip ${state.showFog ? 'on' : ''}" id="t-fog">Fog</button>
        <button class="toggle-chip ${state.showCompass ? 'on' : ''}" id="t-comp">Compass</button>
        <span class="ctrl-label">${formatHour(state.hour)}</span>
        <input type="range" class="time-slider" id="s-time" min="6" max="22" step="0.5" value="${state.hour}" />
      </div>
      <span class="hint-badge">${state.mode === 'walk' ? 'WASD / Joystick + Drag to look' : 'Drag to look 360°'}</span>
    `;
    bar.querySelector('#p-prev').onclick = () => stepVisibleInteriorPreset(-1);
    bar.querySelector('#p-next').onclick = () => stepVisibleInteriorPreset(1);
    bar.querySelector('#p-sel').onchange = e => applyInteriorPreset(parseInt(e.target.value, 10));
    bar.querySelector('#t-furn').onclick = () => {
      state.showFurniture = !state.showFurniture;
      applyVisibilityAndLighting();
      renderBottomBar();
    };
    bar.querySelector('#t-fog').onclick = () => {
      state.showFog = !state.showFog;
      applyVisibilityAndLighting();
      renderBottomBar();
    };
    bar.querySelector('#t-comp').onclick = () => {
      state.showCompass = !state.showCompass;
      updateCompassHUD();
      renderBottomBar();
    };
    bar.querySelector('#s-time').oninput = e => {
      state.hour = parseFloat(e.target.value);
      applyVisibilityAndLighting();
      e.target.previousElementSibling.textContent = formatHour(state.hour);
    };
  } else if (state.mode === 'exterior') {
    const presets = state.house.exteriorPresets || [];
    const ep = presets[state.exteriorIdx] || { label: 'Exterior' };
    bar.innerHTML = `
      <div class="ctrl-group">
        <button class="btn btn-sm outline" id="e-prev">&lsaquo;</button>
        <span class="ctrl-label ext-preset-label">${escapeHtml(ep.label)}</span>
        <button class="btn btn-sm outline" id="e-next">&rsaquo;</button>
      </div>
      <div class="divider"></div>
      <div class="ctrl-group">
        <button class="toggle-chip ${state.showFog ? 'on' : ''}" id="t-fog">Fog</button>
        <button class="toggle-chip ${state.showCompass ? 'on' : ''}" id="t-comp">Compass</button>
        <span class="ctrl-label">${formatHour(state.hour)}</span>
        <input type="range" class="time-slider" id="s-time" min="6" max="22" step="0.5" value="${state.hour}" />
      </div>
    `;
    const jumpExt = idx => {
      state.exteriorIdx = ((idx % presets.length) + presets.length) % presets.length;
      const p = presets[state.exteriorIdx];
      camera.position.set(...p.pos);
      orbit.target.set(...p.target);
      orbit.update();
      renderBottomBar();
    };
    bar.querySelector('#e-prev').onclick = () => jumpExt(state.exteriorIdx - 1);
    bar.querySelector('#e-next').onclick = () => jumpExt(state.exteriorIdx + 1);
    bar.querySelector('#t-fog').onclick = () => {
      state.showFog = !state.showFog;
      applyVisibilityAndLighting();
      renderBottomBar();
    };
    bar.querySelector('#t-comp').onclick = () => {
      state.showCompass = !state.showCompass;
      updateCompassHUD();
      renderBottomBar();
    };
    bar.querySelector('#s-time').oninput = e => {
      state.hour = parseFloat(e.target.value);
      applyVisibilityAndLighting();
      e.target.previousElementSibling.textContent = formatHour(state.hour);
    };
  }
}

// =========================================================================
// 7. TOPBAR, RAYCAST SELECTION & PLAN PAN/ZOOM LISTENERS
// =========================================================================
document.querySelectorAll('#unit-seg .btn').forEach(btn => {
  btn.onclick = () => {
    const nextUnit = btn.dataset.unit;
    if (!nextUnit || nextUnit === state.activeUnit) return;
    state.activeUnit = nextUnit;
    state.planPan = { x: 0, y: 0, zoom: 1.0 };

    const um = getActiveUnitMeta();
    if (um && !um.floors.includes(state.floor)) {
      state.floor = um.floors[0];
    }

    updateUnitButtons();
    updateFloorButtons();

    if (state.mode === 'plan') {
      renderPlanSVG(document.getElementById('plan-svg'), state);
    } else if (state.mode === '3d') {
      focus3DOnActiveUnit();
      applyVisibilityAndLighting();
    } else if (state.mode === 'exterior') {
      focusExteriorOnActiveUnit();
      applyVisibilityAndLighting();
    } else if (state.mode === 'interior' || state.mode === 'walk') {
      const visible = getVisibleCameraPresets();
      const match = visible.find(v => v.p.floor === state.floor) || visible[0];
      if (match) applyInteriorPreset(match.idx);
    }
    renderBottomBar();
    showToast(um ? `Focused ${um.label} — ${um.role}` : 'Showing all 4 units (1c · 1b · 1a/135)');
  };
});

document.querySelectorAll('#preset-seg .btn').forEach(btn => {
  btn.onclick = () => {
    state.preset = btn.dataset.preset;
    syncAllViews();
    const label = state.house.renovationPresets?.[state.preset]?.label || state.preset;
    showToast(
      state.preset === 'desired'
        ? `Switched to ${label} (1b: 1.04 Bath, 1.05/1.02 Openings & 1.07 Hall)`
        : `Switched to ${label}`
    );
  };
});

document.querySelectorAll('#floor-seg .btn').forEach(btn => {
  btn.onclick = () => {
    if (btn.disabled) return;
    state.floor = btn.dataset.floor;
    updateFloorButtons();
    if (state.mode === 'plan') {
      renderPlanSVG(document.getElementById('plan-svg'), state);
    } else if (state.mode === '3d') {
      focus3DOnActiveUnit();
      applyVisibilityAndLighting();
    } else if (state.mode === 'interior' || state.mode === 'walk') {
      const visible = getVisibleCameraPresets();
      const match = visible.find(v => v.p.floor === state.floor);
      if (match) applyInteriorPreset(match.idx);
    }
  };
});

document.querySelectorAll('#mode-seg .btn[data-mode]').forEach(btn => {
  btn.onclick = () => setMode(btn.dataset.mode);
});

// 3D Raycast click to select a wall (distinguish click vs orbit drag)
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let downPos = { x: 0, y: 0 };

renderer.domElement.addEventListener('pointerdown', e => {
  downPos = { x: e.clientX, y: e.clientY };
});

renderer.domElement.addEventListener('pointerup', e => {
  if (state.mode !== '3d') return;
  if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) >= 5) return;

  pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
  pointer.y = -(e.clientY / window.innerHeight) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);

  const visibleWalls = builtScene.wallHitMeshes.filter(m => {
    let p = m;
    while (p) {
      if (!p.visible) return false;
      p = p.parent;
    }
    return true;
  });

  const hits = raycaster.intersectObjects(visibleWalls, false);
  if (hits.length > 0 && hits[0].object.userData.wallId) {
    renovationStudio.selectWall(hits[0].object.userData.wallId);
  }
});

// 2D Plan pan, wheel zoom, pinch zoom, and wall click
const planEl = document.getElementById('viewport-plan');
const svgEl = document.getElementById('plan-svg');
let planDrag = false;
let planMoved = false;
let planStart = { x: 0, y: 0 };
const activeTouches = new Map();
let lastPinchDist = null;

planEl.addEventListener('pointerdown', e => {
  activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (activeTouches.size === 1) {
    planDrag = true;
    planMoved = false;
    planStart = { x: e.clientX, y: e.clientY };
    lastPinchDist = null;
  } else if (activeTouches.size === 2) {
    planDrag = false;
    const pts = [...activeTouches.values()];
    lastPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  }
});

planEl.addEventListener('pointermove', e => {
  if (activeTouches.has(e.pointerId)) {
    activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  }

  if (activeTouches.size === 2) {
    const pts = [...activeTouches.values()];
    const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    if (lastPinchDist && Math.abs(dist - lastPinchDist) > 2) {
      const factor = dist / lastPinchDist;
      state.planPan.zoom = Math.max(0.5, Math.min(2.8, state.planPan.zoom * factor));
      lastPinchDist = dist;
      renderPlanSVG(svgEl, state);
      renderBottomBar();
    }
    return;
  }

  if (!planDrag) return;
  const dx = e.clientX - planStart.x;
  const dy = e.clientY - planStart.y;
  if (Math.hypot(dx, dy) > 4) planMoved = true;
  planStart = { x: e.clientX, y: e.clientY };
  state.planPan.x += dx / state.planPan.zoom;
  state.planPan.y += dy / state.planPan.zoom;
  renderPlanSVG(svgEl, state);
});

const clearTouch = e => {
  activeTouches.delete(e.pointerId);
  if (activeTouches.size < 2) lastPinchDist = null;
  if (activeTouches.size === 0) planDrag = false;
};
window.addEventListener('pointerup', clearTouch);
window.addEventListener('pointercancel', clearTouch);

planEl.addEventListener(
  'wheel',
  e => {
    e.preventDefault();
    state.planPan.zoom = Math.max(0.5, Math.min(2.8, state.planPan.zoom + (e.deltaY < 0 ? 0.12 : -0.12)));
    renderPlanSVG(svgEl, state);
    renderBottomBar();
  },
  { passive: false }
);

planEl.addEventListener('click', e => {
  if (planMoved) return;
  const target = e.target.closest('.wall-svg');
  if (target && target.dataset.wallId) {
    renovationStudio.selectWall(target.dataset.wallId);
  }
});

// Resize handler
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  const pr = getTargetPixelRatio();
  renderer.setPixelRatio(pr);
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setPixelRatio(pr);
  composer.setSize(window.innerWidth, window.innerHeight);
  bloomPass.setSize(window.innerWidth, window.innerHeight);
});

// =========================================================================
// 8. ORBIT WASD PANNING, RENDER LOOP & BOOTSTRAP
// =========================================================================
const orbitKeys = new Set();
const _panFwd = new THREE.Vector3();
const _panRight = new THREE.Vector3();
const _panMove = new THREE.Vector3();
const _upVec = new THREE.Vector3(0, 1, 0);

window.addEventListener('keydown', e => {
  const tag = e.target?.tagName;
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
  orbitKeys.add(e.code);
});
window.addEventListener('keyup', e => orbitKeys.delete(e.code));
window.addEventListener('blur', () => orbitKeys.clear());

function applyOrbitWASD(dt) {
  let fwd = 0;
  let strafe = 0;
  let lift = 0;
  if (orbitKeys.has('KeyW') || orbitKeys.has('ArrowUp')) fwd += 1;
  if (orbitKeys.has('KeyS') || orbitKeys.has('ArrowDown')) fwd -= 1;
  if (orbitKeys.has('KeyD') || orbitKeys.has('ArrowRight')) strafe += 1;
  if (orbitKeys.has('KeyA') || orbitKeys.has('ArrowLeft')) strafe -= 1;
  if (orbitKeys.has('KeyE')) lift += 1;
  if (orbitKeys.has('KeyQ')) lift -= 1;
  if (fwd === 0 && strafe === 0 && lift === 0) return;

  camera.getWorldDirection(_panFwd);
  _panFwd.y = 0;
  if (_panFwd.lengthSq() < 1e-6) _panFwd.set(0, 0, -1);
  _panFwd.normalize();
  _panRight.crossVectors(_panFwd, _upVec).normalize();

  // Scale pan speed nicely with orbit distance so close-up & aerial views both feel natural
  const dist = camera.position.distanceTo(orbit.target);
  const speed = Math.max(3.5, Math.min(18.0, dist * 0.72));
  _panMove.set(0, 0, 0);
  _panMove.addScaledVector(_panFwd, fwd);
  _panMove.addScaledVector(_panRight, strafe);
  if (_panMove.lengthSq() > 1e-6) _panMove.normalize().multiplyScalar(speed * dt);
  _panMove.y = lift * speed * 0.65 * dt;

  camera.position.add(_panMove);
  orbit.target.add(_panMove);
}

const compassHudEl = document.getElementById('compass-hud');
const compassRingEl = document.getElementById('compass-ring');
const compassReadoutEl = document.getElementById('compass-readout');
const compassLblEls = [...document.querySelectorAll('.compass-lbl')];
const _compassDir = new THREE.Vector3();
const CARDINALS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

let lastCompassKey = '';
function updateCompassHUD() {
  if (!compassHudEl || !compassRingEl || !compassReadoutEl) return;
  const visible = state.showCompass && state.mode !== 'plan';
  compassHudEl.classList.toggle('hidden', !visible);
  if (!visible) return;

  camera.getWorldDirection(_compassDir);
  const lenXZ = Math.hypot(_compassDir.x, _compassDir.z);
  const fx = lenXZ > 1e-4 ? _compassDir.x / lenXZ : 0;
  const fz = lenXZ > 1e-4 ? _compassDir.z / lenXZ : -1;
  // North is -Z, East is +X, South is +Z, West is -X
  const headingDeg = ((Math.atan2(fx, -fz) * 180) / Math.PI + 360) % 360;
  const rounded = Math.round(headingDeg);
  const key = `${rounded}`;
  if (key === lastCompassKey) return;
  lastCompassKey = key;

  const ringDeg = -headingDeg;
  compassRingEl.style.transform = `rotate(${ringDeg.toFixed(1)}deg)`;
  compassLblEls.forEach(g => {
    const gx = g.dataset.x;
    const gy = g.dataset.y;
    g.setAttribute('transform', `translate(${gx},${gy}) rotate(${headingDeg.toFixed(1)})`);
  });
  const card = CARDINALS[Math.round(headingDeg / 45) % 8];
  compassReadoutEl.textContent = `${card} · ${rounded}°`;
}

const clock = new THREE.Clock();
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, clock.getDelta());

  if (state.mode === '3d' || state.mode === 'exterior') {
    applyOrbitWASD(dt);
    orbit.update();
  } else if (state.mode === 'walk') {
    walkController.update(dt);
  }

  updateCompassHUD();

  if (state.mode !== 'plan') {
    if (bloomPass.strength > 0.01 && !(isMobileDevice && bloomPass.strength < 0.16)) {
      composer.render();
    } else {
      renderer.render(scene, camera);
    }
  }
}

renderer.domElement.addEventListener('webglcontextlost', e => {
  e.preventDefault();
  showToast('3D graphics context lost — waiting to restore');
});

renderer.domElement.addEventListener('webglcontextrestored', () => {
  rebuild3D();
  showToast('3D graphics context restored');
});

window.addEventListener('error', () => {
  showToast('Unexpected error — view console for details');
});

window.addEventListener('unhandledrejection', () => {
  showToast('Unexpected error — view console for details');
});

syncAllViews();
setMode('3d');
animate();
