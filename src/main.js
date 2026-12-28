import './styles/main.css';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

import { composeEstate, getUnitMeta } from './data/composeEstate.js';
import { getMaterial } from './materials/proceduralMaterials.js';
import { buildHouseScene } from './scene/buildHouse.js';
import { createEnvironmentSystem } from './scene/environment.js';
import { computePlanViewBox, renderPlanSVG, updatePlanViewBox } from './plan/svgRenderer.js';
import { WalkController } from './walk/collision.js';
import { RenovationStudio } from './editor/renovationStudio.js';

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
// 2. THREE.JS RENDERER, SCENE, CAMERA, ORBIT CONTROLS & ON-DEMAND SCHEDULER
// =========================================================================
const computeIsMobileDevice = () =>
  window.innerWidth < 768 || Boolean(window.matchMedia?.('(pointer: coarse)').matches);
let isMobileDevice = computeIsMobileDevice();
const getTargetPixelRatio = () => Math.min(window.devicePixelRatio || 1, isMobileDevice ? 1.25 : 2);

const clock = new THREE.Clock();
let needsRender = true;
let rafId = null;
let inTick = false;
let orbitActive = false;

function requestRender() {
  needsRender = true;
  if (rafId === null && !inTick) {
    clock.getDelta();
    rafId = requestAnimationFrame(tick);
  }
}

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

orbit.addEventListener('start', () => {
  orbitActive = true;
  requestRender();
});
orbit.addEventListener('end', () => {
  orbitActive = false;
  requestRender();
});
orbit.addEventListener('change', () => {
  if (!inTick) requestRender();
});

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
  wallSelectionMap: null,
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
  getCollisionSegments: () => builtScene.collisionSegments,
  onActivity: requestRender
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
  onChange: reason => {
    if (reason === 'select') {
      selectWallInPlace(state.selectedWallId);
      renovationStudio.refreshUI();
    } else {
      syncAllViews();
    }
  },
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
  requestRender();
}

function focusExteriorOnActiveUnit() {
  const um = getActiveUnitMeta();
  if (!um) {
    const ep = state.house.exteriorPresets?.[0];
    if (ep) {
      camera.position.set(...ep.pos);
      orbit.target.set(...ep.target);
      orbit.update();
      requestRender();
    }
    return;
  }
  const [, cz] = um.center;
  const midY = um.id === '135' ? 1.8 : um.id === '1a' ? 5.0 : 4.1;
  const dist = um.id === '135' ? 28.0 : um.id === '1a' ? 18.5 : um.id === '1c' ? 16.5 : 12.2;
  orbit.target.set(0.1, midY, cz);
  camera.position.set(-dist, midY + (um.id === '135' ? 3.5 : -0.1), cz + (um.id === '1b' ? -0.9 : 0.8));
  orbit.update();
  requestRender();
}

let activeSelectedWallId = null;

function rebuild3D() {
  builtScene = buildHouseScene({
    house: state.house,
    preset: state.preset,
    selectedWallId: state.selectedWallId,
    allowSelectionHighlight: state.renovateOpen || state.mode === '3d' || state.mode === 'plan',
    houseRoot,
    exteriorEnvGroup
  });
  activeSelectedWallId =
    state.renovateOpen || state.mode === '3d' || state.mode === 'plan'
      ? state.selectedWallId
      : null;
  applyVisibilityAndLighting();
}

function selectWallInPlace(wallId) {
  const nextId = wallId || null;
  const allowHighlight = state.renovateOpen || state.mode === '3d' || state.mode === 'plan';
  const targetId = allowHighlight ? nextId : null;

  if (builtScene.wallSelectionMap instanceof Map) {
    if (activeSelectedWallId && activeSelectedWallId !== targetId) {
      const prevEntry = builtScene.wallSelectionMap.get(activeSelectedWallId);
      if (prevEntry) {
        prevEntry.meshes.forEach((mesh, idx) => {
          const origMat = prevEntry.origMats?.[idx];
          if (origMat) {
            mesh.material = origMat;
          }
        });
      }
    }
    if (targetId) {
      const nextEntry = builtScene.wallSelectionMap.get(targetId);
      if (nextEntry) {
        const selMat = getMaterial('selected_cyan');
        nextEntry.meshes.forEach(mesh => {
          mesh.material = selMat;
        });
      }
    }
    activeSelectedWallId = targetId;
  } else if (activeSelectedWallId !== targetId) {
    rebuild3D();
  }

  if (state.mode === 'plan') {
    const planSvgEl = document.getElementById('plan-svg');
    if (planSvgEl) {
      const wallLookup = new Map((state.house.walls || []).map(w => [w.id, w]));
      planSvgEl.querySelectorAll('.wall-svg').forEach(line => {
        const wid = line.dataset.wallId;
        const isSel = Boolean(targetId && wid === targetId);
        line.classList.toggle('selected', isSel);
        if (isSel) {
          line.setAttribute('stroke', '#06b6d4');
        } else {
          let baseStroke = line.dataset.baseStroke;
          if (!baseStroke) {
            const w = wallLookup.get(wid);
            baseStroke = w?.removed ? '#fca5a5' : w?.exterior ? '#0f172a' : '#334155';
          }
          line.setAttribute('stroke', baseStroke);
        }
      });
    }
  }

  requestRender();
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
  requestRender();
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
      const presets = state.house.exteriorPresets || [];
      const ep = presets[state.exteriorIdx] || presets[0];
      if (ep) {
        camera.position.set(...ep.pos);
        orbit.target.set(...ep.target);
        orbit.update();
      }
    } else if (newMode === 'interior' || newMode === 'walk') {
      orbit.enabled = false;
      camera.fov = 66;
      camera.updateProjectionMatrix();
      if (state.selectedWallId && !state.renovateOpen) {
        state.selectedWallId = null;
        selectWallInPlace(null);
      }
      const visible = getVisibleCameraPresets();
      const match = visible.find(v => v.idx === state.interiorIdx) || visible[0];
      applyInteriorPreset(match ? match.idx : state.interiorIdx);
    }
    applyVisibilityAndLighting();
  }
  renderBottomBar();
  requestRender();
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

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function makeDivider() {
  return el('div', 'divider');
}

function makeToggleChip(label, isOn, onClick) {
  const btn = el('button', isOn ? 'toggle-chip on' : 'toggle-chip', label);
  btn.onclick = onClick;
  return btn;
}

function makeBtn(label, className, onClick) {
  const btn = el('button', className, label);
  btn.onclick = onClick;
  return btn;
}

function makeTimeControl() {
  const label = el('span', 'ctrl-label', formatHour(state.hour));
  const slider = el('input', 'time-slider');
  slider.type = 'range';
  slider.min = '6';
  slider.max = '22';
  slider.step = '0.5';
  slider.value = String(state.hour);
  slider.oninput = e => {
    state.hour = parseFloat(e.target.value);
    applyVisibilityAndLighting();
    label.textContent = formatHour(state.hour);
  };
  return [label, slider];
}

function updatePlanZoomLabel() {
  const lbl = document.getElementById('plan-zoom-label') || document.querySelector('.plan-zoom-label');
  if (lbl) lbl.textContent = `${Math.round(state.planPan.zoom * 100)}%`;
}

function renderBottomBar() {
  const bar = document.getElementById('bottombar');
  bar.replaceChildren();

  if (state.mode === 'plan') {
    const svgEl = document.getElementById('plan-svg');
    const g1 = el('div', 'ctrl-group');
    g1.append(
      makeToggleChip('Furniture', state.showFurniture, () => {
        state.showFurniture = !state.showFurniture;
        renderPlanSVG(svgEl, state);
        renderBottomBar();
      }),
      makeToggleChip('Dimensions', state.showDimensions, () => {
        state.showDimensions = !state.showDimensions;
        renderPlanSVG(svgEl, state);
        renderBottomBar();
      }),
      makeToggleChip('Labels', state.showLabels, () => {
        state.showLabels = !state.showLabels;
        renderPlanSVG(svgEl, state);
        renderBottomBar();
      })
    );

    const zoomLabel = el('span', 'ctrl-label plan-zoom-label', `${Math.round(state.planPan.zoom * 100)}%`);
    zoomLabel.id = 'plan-zoom-label';

    const g2 = el('div', 'ctrl-group');
    g2.append(
      makeBtn('−', 'btn btn-sm outline', () => {
        state.planPan.zoom = Math.max(0.5, state.planPan.zoom - 0.15);
        updatePlanViewBox(svgEl, state);
        updatePlanZoomLabel();
      }),
      zoomLabel,
      makeBtn('+', 'btn btn-sm outline', () => {
        state.planPan.zoom = Math.min(2.6, state.planPan.zoom + 0.15);
        updatePlanViewBox(svgEl, state);
        updatePlanZoomLabel();
      }),
      makeBtn('Reset', 'btn btn-sm outline', () => {
        state.planPan = { x: 0, y: 0, zoom: 1.0 };
        updatePlanViewBox(svgEl, state);
        updatePlanZoomLabel();
      })
    );

    bar.append(g1, makeDivider(), g2, el('span', 'hint-badge', 'Click any wall to edit'));
  } else if (state.mode === '3d') {
    const g1 = el('div', 'ctrl-group');
    g1.append(
      makeToggleChip('Furniture', state.showFurniture, () => {
        state.showFurniture = !state.showFurniture;
        applyVisibilityAndLighting();
        renderBottomBar();
      }),
      makeToggleChip('All Floors', state.showBothFloors, () => {
        state.showBothFloors = !state.showBothFloors;
        applyVisibilityAndLighting();
        renderBottomBar();
      }),
      makeToggleChip('Ceilings', state.showCeilings, () => {
        state.showCeilings = !state.showCeilings;
        applyVisibilityAndLighting();
        renderBottomBar();
      }),
      makeToggleChip('Compass', state.showCompass, () => {
        state.showCompass = !state.showCompass;
        updateCompassHUD();
        requestRender();
        renderBottomBar();
      })
    );

    const g2 = el('div', 'ctrl-group');
    g2.append(...makeTimeControl());

    bar.append(g1, makeDivider(), g2, el('span', 'hint-badge', 'Drag to orbit · WASD to pan · Click wall to edit'));
  } else if (state.mode === 'interior' || state.mode === 'walk') {
    const visible = getVisibleCameraPresets();
    const sel = el('select', 'hud-select');
    for (const { p, idx } of visible) {
      const opt = document.createElement('option');
      opt.value = String(idx);
      const prefix = state.activeUnit === 'all' ? `[${p.unitId || '1b'}] ` : '';
      opt.textContent = `${prefix}${p.label}`;
      if (idx === state.interiorIdx) opt.selected = true;
      sel.appendChild(opt);
    }
    sel.onchange = e => applyInteriorPreset(parseInt(e.target.value, 10));

    const g1 = el('div', 'ctrl-group');
    g1.append(
      makeBtn('‹', 'btn btn-sm outline', () => stepVisibleInteriorPreset(-1)),
      sel,
      makeBtn('›', 'btn btn-sm outline', () => stepVisibleInteriorPreset(1))
    );

    const g2 = el('div', 'ctrl-group');
    g2.append(
      makeToggleChip('Furniture', state.showFurniture, () => {
        state.showFurniture = !state.showFurniture;
        applyVisibilityAndLighting();
        renderBottomBar();
      }),
      makeToggleChip('Fog', state.showFog, () => {
        state.showFog = !state.showFog;
        applyVisibilityAndLighting();
        renderBottomBar();
      }),
      makeToggleChip('Compass', state.showCompass, () => {
        state.showCompass = !state.showCompass;
        updateCompassHUD();
        requestRender();
        renderBottomBar();
      }),
      ...makeTimeControl()
    );

    const hint = state.mode === 'walk' ? 'WASD / Joystick + Drag to look' : 'Drag to look 360°';
    bar.append(g1, makeDivider(), g2, el('span', 'hint-badge', hint));
  } else if (state.mode === 'exterior') {
    const presets = state.house.exteriorPresets || [];
    const ep = presets[state.exteriorIdx] || { label: 'Exterior' };
    const jumpExt = idx => {
      if (!presets.length) return;
      state.exteriorIdx = ((idx % presets.length) + presets.length) % presets.length;
      const p = presets[state.exteriorIdx];
      camera.position.set(...p.pos);
      orbit.target.set(...p.target);
      orbit.update();
      requestRender();
      renderBottomBar();
    };

    const g1 = el('div', 'ctrl-group');
    g1.append(
      makeBtn('‹', 'btn btn-sm outline', () => jumpExt(state.exteriorIdx - 1)),
      el('span', 'ctrl-label ext-preset-label', ep.label),
      makeBtn('›', 'btn btn-sm outline', () => jumpExt(state.exteriorIdx + 1))
    );

    const g2 = el('div', 'ctrl-group');
    g2.append(
      makeToggleChip('Fog', state.showFog, () => {
        state.showFog = !state.showFog;
        applyVisibilityAndLighting();
        renderBottomBar();
      }),
      makeToggleChip('Compass', state.showCompass, () => {
        state.showCompass = !state.showCompass;
        updateCompassHUD();
        requestRender();
        renderBottomBar();
      }),
      ...makeTimeControl()
    );

    bar.append(g1, makeDivider(), g2);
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

    if (state.selectedWallId && state.activeUnit !== 'all') {
      const selWall = (state.house.walls || []).find(w => w.id === state.selectedWallId);
      if (!selWall || (selWall.unitId || '1b') !== state.activeUnit) {
        state.selectedWallId = null;
        selectWallInPlace(null);
      }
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
    renovationStudio.refreshUI();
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
let lastPinchMid = null;

function getPlanSvgScale(vb) {
  const rect = svgEl.getBoundingClientRect();
  const rw = rect.width > 0 ? rect.width : window.innerWidth;
  const rh = rect.height > 0 ? rect.height : window.innerHeight;
  const unitsPerPx = Math.max(vb.vw / rw, vb.vh / rh);
  return { rect, rw, rh, unitsPerPx };
}

planEl.addEventListener('pointerdown', e => {
  activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (activeTouches.size === 1) {
    planDrag = true;
    planMoved = false;
    planStart = { x: e.clientX, y: e.clientY };
    lastPinchDist = null;
    lastPinchMid = null;
  } else if (activeTouches.size === 2) {
    planDrag = false;
    planMoved = true;
    const pts = [...activeTouches.values()];
    lastPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    lastPinchMid = {
      x: (pts[0].x + pts[1].x) / 2,
      y: (pts[0].y + pts[1].y) / 2
    };
  }
});

planEl.addEventListener('pointermove', e => {
  if (activeTouches.has(e.pointerId)) {
    activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  }

  if (activeTouches.size === 2) {
    const pts = [...activeTouches.values()];
    const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    const midX = (pts[0].x + pts[1].x) / 2;
    const midY = (pts[0].y + pts[1].y) / 2;

    if (lastPinchDist && dist > 1) {
      const factor = dist / lastPinchDist;
      const vbBefore = computePlanViewBox(
        state.house,
        state.floor,
        state.activeUnit ?? 'all',
        state.planPan
      );
      const { rect, rw, rh, unitsPerPx: sBefore } = getPlanSvgScale(vbBefore);
      const svgCx = rect.left + rw / 2;
      const svgCy = rect.top + rh / 2;
      const prevMid = lastPinchMid || { x: midX, y: midY };
      const offPrevX = prevMid.x - svgCx;
      const offPrevY = prevMid.y - svgCy;
      const offNewX = midX - svgCx;
      const offNewY = midY - svgCy;

      const wx = vbBefore.cxPx - state.planPan.x + offPrevX * sBefore;
      const wy = vbBefore.cyPx - state.planPan.y + offPrevY * sBefore;

      state.planPan.zoom = Math.max(0.5, Math.min(2.8, state.planPan.zoom * factor));

      const vbAfter = computePlanViewBox(
        state.house,
        state.floor,
        state.activeUnit ?? 'all',
        state.planPan
      );
      const { unitsPerPx: sAfter } = getPlanSvgScale(vbAfter);

      state.planPan.x = vbAfter.cxPx - wx + offNewX * sAfter;
      state.planPan.y = vbAfter.cyPx - wy + offNewY * sAfter;

      lastPinchDist = dist;
      lastPinchMid = { x: midX, y: midY };
      updatePlanViewBox(svgEl, state);
      updatePlanZoomLabel();
    } else {
      lastPinchDist = dist;
      lastPinchMid = { x: midX, y: midY };
    }
    return;
  }

  if (!planDrag) return;
  const dx = e.clientX - planStart.x;
  const dy = e.clientY - planStart.y;
  if (Math.hypot(dx, dy) > 4) planMoved = true;
  planStart = { x: e.clientX, y: e.clientY };
  const vb = computePlanViewBox(
    state.house,
    state.floor,
    state.activeUnit ?? 'all',
    state.planPan
  );
  const { unitsPerPx } = getPlanSvgScale(vb);
  state.planPan.x += dx * unitsPerPx;
  state.planPan.y += dy * unitsPerPx;
  updatePlanViewBox(svgEl, state);
});

const clearTouch = e => {
  activeTouches.delete(e.pointerId);
  if (activeTouches.size < 2) {
    lastPinchDist = null;
    lastPinchMid = null;
  }
  if (activeTouches.size === 0) planDrag = false;
};
window.addEventListener('pointerup', clearTouch);
window.addEventListener('pointercancel', clearTouch);

planEl.addEventListener(
  'wheel',
  e => {
    e.preventDefault();
    state.planPan.zoom = Math.max(0.5, Math.min(2.8, state.planPan.zoom + (e.deltaY < 0 ? 0.12 : -0.12)));
    updatePlanViewBox(svgEl, state);
    updatePlanZoomLabel();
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

// Resize & orientationchange responsive refresh
function updateResponsiveMetrics() {
  isMobileDevice = computeIsMobileDevice();
  const pr = getTargetPixelRatio();
  camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(pr);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.type = isMobileDevice ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
  composer.setPixelRatio(pr);
  composer.setSize(window.innerWidth, window.innerHeight);
  bloomPass.setSize(window.innerWidth, window.innerHeight);
  requestRender();
}

window.addEventListener('resize', updateResponsiveMetrics);
window.addEventListener('orientationchange', updateResponsiveMetrics);

// =========================================================================
// 8. ORBIT WASD PANNING, ON-DEMAND RENDER LOOP & BOOTSTRAP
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
  if (state.mode === '3d' || state.mode === 'exterior') {
    requestRender();
  }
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

function tick() {
  rafId = null;
  inTick = true;
  needsRender = false;
  const dt = Math.min(0.05, clock.getDelta());
  let keepGoing = false;

  try {
    if (state.mode === '3d' || state.mode === 'exterior') {
      if (orbitKeys.size > 0) {
        applyOrbitWASD(dt);
        keepGoing = true;
      }
      if (orbit.update() || orbitActive) {
        keepGoing = true;
      }
    } else if (state.mode === 'walk') {
      if (walkController.isActiveInput()) {
        walkController.update(dt);
        keepGoing = true;
      }
    } else if (state.mode === 'interior') {
      if (walkController.isActiveInput()) {
        keepGoing = true;
      }
    }

    updateCompassHUD();

    if (state.mode !== 'plan') {
      if (bloomPass.strength > 0.01 && !(isMobileDevice && bloomPass.strength < 0.16)) {
        composer.render();
      } else {
        renderer.render(scene, camera);
      }
    }
  } finally {
    inTick = false;
  }

  if (needsRender || keepGoing) {
    rafId = requestAnimationFrame(tick);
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
requestRender();
