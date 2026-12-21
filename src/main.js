import './styles/main.css';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

import houseDataBaseline from './data/houseData.json';
import { buildHouseScene } from './scene/buildHouse.js';
import { createEnvironmentSystem } from './scene/environment.js';
import { renderPlanSVG } from './plan/svgRenderer.js';
import { WalkController } from './walk/collision.js';
import { RenovationStudio } from './editor/renovationStudio.js';

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

// =========================================================================
// 1. APPLICATION STATE
// =========================================================================
const state = {
  house: deepClone(houseDataBaseline),
  preset: houseDataBaseline.activePreset || 'current', // 'current' | 'desired'
  mode: '3d', // 'plan' | '3d' | 'interior' | 'walk' | 'exterior'
  floor: '1F', // '0F' | '1F' | '2F'
  showFurniture: true,
  showDimensions: true,
  showLabels: true,
  showBothFloors: false,
  showCeilings: false,
  showFog: true,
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
const container3d = document.getElementById('viewport-3d');
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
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
composer.setPixelRatio(Math.min(window.devicePixelRatio, window.innerWidth < 768 ? 1.5 : 2));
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
  exteriorLights: []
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

  for (const f of state.house.floors) {
    const layer = builtScene.layers[f.id];
    if (!layer) continue;
    const showFloor = isExt || isIntOrWalk || (is3D && (state.showBothFloors || state.floor === f.id));
    layer.root.visible = showFloor;
    layer.ceilings.visible = isExt || isIntOrWalk || state.showCeilings;
    layer.furniture.visible = state.showFurniture;
    layer.lights.visible = isIntOrWalk || isExt;
  }

  if (builtScene.roofGroup) {
    builtScene.roofGroup.visible = isExt;
  }
  exteriorEnvGroup.visible = isExt || isIntOrWalk;

  // Time-of-day sky dome, reflections, shadows & exposure
  const { dayFactor, nightFactor } = envSystem.update({
    hour: state.hour,
    is3D,
    isExt,
    isIntOrWalk,
    showFog: state.showFog
  });

  // Warm interior practical lamps (brighten automatically toward dusk/evening)
  const lampBoost = 1.9 + (1 - dayFactor) * 4.4;
  for (const light of builtScene.interiorLights) {
    light.intensity = isIntOrWalk || isExt ? lampBoost : 0.6;
  }

  // Exterior architectural brick sconces (subtle by day, warm glow at dusk/night)
  const extBoost = 0.25 + (1 - dayFactor) * 2.6 + nightFactor * 1.4;
  for (const light of builtScene.exteriorLights || []) {
    light.intensity = isExt ? extBoost : 0.0;
  }

  // Selective bloom intensity: whisper-light in 3D dollhouse, cozy glow on LEDs/sconces at dusk
  bloomPass.strength = is3D ? 0.06 : 0.16 + nightFactor * 0.14;
}

function updatePresetButtons() {
  document.querySelectorAll('#preset-seg .btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.preset === state.preset);
  });
}

function updateFloorButtons() {
  document.querySelectorAll('#floor-seg .btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.floor === state.floor);
  });
}

function syncAllViews() {
  updatePresetButtons();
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
      const elev = getFloorData(state.floor).elevation;
      orbit.target.set(3.1, elev + 1.0, 3.1);
      camera.position.set(11.2, elev + 9.4, 11.2);
      orbit.update();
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
      applyInteriorPreset(state.interiorIdx);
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
      </div>
      <div class="divider"></div>
      <div class="ctrl-group">
        <span class="ctrl-label">${formatHour(state.hour)}</span>
        <input type="range" class="time-slider" id="s-time" min="6" max="22" step="0.5" value="${state.hour}" />
      </div>
      <span class="hint-badge">Drag to orbit &middot; Click wall to edit</span>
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
    bar.querySelector('#s-time').oninput = e => {
      state.hour = parseFloat(e.target.value);
      applyVisibilityAndLighting();
      e.target.previousElementSibling.textContent = formatHour(state.hour);
    };
  } else if (state.mode === 'interior' || state.mode === 'walk') {
    const presets = state.house.cameraPresets || [];
    const opts = presets
      .map((p, i) => `<option value="${i}" ${i === state.interiorIdx ? 'selected' : ''}>${p.label}</option>`)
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
        <span class="ctrl-label">${formatHour(state.hour)}</span>
        <input type="range" class="time-slider" id="s-time" min="6" max="22" step="0.5" value="${state.hour}" />
      </div>
      <span class="hint-badge">${state.mode === 'walk' ? 'WASD / Joystick + Drag to look' : 'Drag to look 360°'}</span>
    `;
    bar.querySelector('#p-prev').onclick = () => applyInteriorPreset(state.interiorIdx - 1);
    bar.querySelector('#p-next').onclick = () => applyInteriorPreset(state.interiorIdx + 1);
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
        <span class="ctrl-label" style="color:var(--text);min-width:130px;text-align:center;">${ep.label}</span>
        <button class="btn btn-sm outline" id="e-next">&rsaquo;</button>
      </div>
      <div class="divider"></div>
      <div class="ctrl-group">
        <button class="toggle-chip ${state.showFog ? 'on' : ''}" id="t-fog">Fog</button>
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
document.querySelectorAll('#preset-seg .btn').forEach(btn => {
  btn.onclick = () => {
    state.preset = btn.dataset.preset;
    syncAllViews();
    const label = state.house.renovationPresets?.[state.preset]?.label || state.preset;
    showToast(
      state.preset === 'desired'
        ? `Switched to ${label} (1.04 Bath, 1.05/1.02 Openings & 1.07 Hall)`
        : `Switched to ${label}`
    );
  };
});

document.querySelectorAll('#floor-seg .btn').forEach(btn => {
  btn.onclick = () => {
    state.floor = btn.dataset.floor;
    updateFloorButtons();
    if (state.mode === 'plan') {
      renderPlanSVG(document.getElementById('plan-svg'), state);
    } else if (state.mode === '3d') {
      const elev = getFloorData(state.floor).elevation;
      orbit.target.set(3.1, elev + 1.0, 3.1);
      camera.position.set(11.2, elev + 9.4, 11.2);
      orbit.update();
      applyVisibilityAndLighting();
    } else if (state.mode === 'interior' || state.mode === 'walk') {
      const match = (state.house.cameraPresets || []).findIndex(p => p.floor === state.floor);
      if (match >= 0) applyInteriorPreset(match);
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
  const pr = Math.min(window.devicePixelRatio, window.innerWidth < 768 ? 1.5 : 2);
  renderer.setPixelRatio(pr);
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setPixelRatio(pr);
  composer.setSize(window.innerWidth, window.innerHeight);
  bloomPass.setSize(window.innerWidth, window.innerHeight);
});

// =========================================================================
// 8. RENDER LOOP & BOOTSTRAP
// =========================================================================
const clock = new THREE.Clock();
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, clock.getDelta());

  if (state.mode === '3d' || state.mode === 'exterior') {
    orbit.update();
  } else if (state.mode === 'walk') {
    walkController.update(dt);
  }

  if (state.mode !== 'plan') {
    composer.render();
  }
}

syncAllViews();
setMode('3d');
animate();
