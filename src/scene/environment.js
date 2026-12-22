import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

const SKY_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SKY_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uZenithColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uGroundColor;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uCloudStrength;
  uniform float uStarStrength;

  varying vec3 vWorldDir;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p *= 2.04;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float y = dir.y;

    // Smooth atmospheric gradient
    float horizonT = pow(1.0 - clamp(y, 0.0, 1.0), 2.8);
    vec3 sky = mix(uZenithColor, uHorizonColor, horizonT);
    if (y < 0.0) {
      sky = mix(uHorizonColor, uGroundColor, clamp(-y * 4.5, 0.0, 1.0));
    }

    // Soft clouds above horizon
    if (y > 0.01) {
      vec2 cloudUV = dir.xz / (y + 0.18) * 1.45 + vec2(0.35, -0.2);
      float c = fbm(cloudUV);
      float cloudMask = smoothstep(0.46, 0.78, c) * smoothstep(0.01, 0.22, y) * uCloudStrength;
      vec3 cloudBase = mix(uHorizonColor, vec3(1.0), 0.35);
      float sunAlign = max(dot(dir, normalize(uSunDir)), 0.0);
      vec3 cloudLit = mix(cloudBase, uSunColor * 1.15, pow(sunAlign, 2.0) * 0.55);
      sky = mix(sky, cloudLit, cloudMask * 0.52);
    }

    // Sun disc + Mie atmospheric glow
    float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
    sky += uSunColor * pow(sunDot, 10.0) * 0.32 * smoothstep(-0.1, 0.1, y);
    sky += uSunColor * pow(sunDot, 180.0) * 1.4 * smoothstep(-0.04, 0.05, y);

    // Faint evening stars
    if (uStarStrength > 0.01 && y > 0.08) {
      vec2 sp = floor(dir.xz / (y + 0.12) * 110.0);
      float st = hash(sp);
      if (st > 0.9965) {
        sky += vec3(0.85, 0.9, 1.0) * uStarStrength * smoothstep(0.08, 0.45, y) * 0.7;
      }
    }

    gl_FragColor = vec4(sky, 1.0);
  }
`;

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

function lerpColor(cA, cB, t) {
  return cA.clone().lerp(cB, clamp01(t));
}

// Pre-allocated sky palette stops
const COL_ZENITH_NIGHT = new THREE.Color(0x0c1324);
const COL_ZENITH_DUSK = new THREE.Color(0x283459);
const COL_ZENITH_DAY = new THREE.Color(0x4b7ec4);

const COL_HORIZON_NIGHT = new THREE.Color(0x1b2336);
const COL_HORIZON_DUSK = new THREE.Color(0xc97f5c);
const COL_HORIZON_GOLDEN = new THREE.Color(0xf0b583);
const COL_HORIZON_DAY = new THREE.Color(0xcde0f2);

const COL_GROUND_NIGHT = new THREE.Color(0x181c24);
const COL_GROUND_DAY = new THREE.Color(0x88919a);

const COL_SUN_NIGHT = new THREE.Color(0x8aa4d6);
const COL_SUN_DUSK = new THREE.Color(0xff9952);
const COL_SUN_DAY = new THREE.Color(0xfff5e0);

/**
 * Create the Phase 1 atmospheric sky dome, PMREM environment map, and calibrated lighting rig.
 */
export function createEnvironmentSystem(renderer, scene) {
  // Subtle interior/architectural reflection environment (zero external HDR download)
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const roomEnv = new RoomEnvironment();
  const envTarget = pmrem.fromScene(roomEnv, 0.04);
  scene.environment = envTarget.texture;
  scene.environmentIntensity = 0.48;
  roomEnv.dispose();
  pmrem.dispose();

  // Procedural sky dome (hidden in 3D dollhouse mode, visible in Interior / Walk / Exterior)
  const skyUniforms = {
    uZenithColor: { value: COL_ZENITH_DAY.clone() },
    uHorizonColor: { value: COL_HORIZON_DAY.clone() },
    uGroundColor: { value: COL_GROUND_DAY.clone() },
    uSunDir: { value: new THREE.Vector3(-0.6, 0.6, 0.4).normalize() },
    uSunColor: { value: COL_SUN_DAY.clone() },
    uCloudStrength: { value: 0.75 },
    uStarStrength: { value: 0.0 }
  };

  const skyDome = new THREE.Mesh(
    new THREE.SphereGeometry(95, 32, 20),
    new THREE.ShaderMaterial({
      vertexShader: SKY_VERTEX_SHADER,
      fragmentShader: SKY_FRAGMENT_SHADER,
      uniforms: skyUniforms,
      side: THREE.BackSide,
      depthWrite: false
    })
  );
  skyDome.name = 'sky_dome';
  scene.add(skyDome);

  // Calibrated primary lights
  const hemiLight = new THREE.HemisphereLight(0xeaf2ff, 0x7c746a, 1.0);
  scene.add(hemiLight);

  const isMobile = typeof window !== 'undefined' && (window.innerWidth < 768 || window.matchMedia?.('(pointer: coarse)').matches);
  const sunLight = new THREE.DirectionalLight(0xfff5e0, 2.4);
  sunLight.castShadow = true;
  const shadowSize = isMobile ? 1024 : 2048;
  sunLight.shadow.mapSize.set(shadowSize, shadowSize);
  sunLight.shadow.camera.near = 1;
  sunLight.shadow.camera.far = 42;
  const extent = 10.5;
  sunLight.shadow.camera.left = -extent;
  sunLight.shadow.camera.right = extent;
  sunLight.shadow.camera.top = extent;
  sunLight.shadow.camera.bottom = -extent;
  sunLight.shadow.bias = -0.00035;
  sunLight.shadow.normalBias = 0.025;
  sunLight.shadow.radius = 2.4;
  sunLight.target.position.set(3.1, 3.6, 3.1);
  scene.add(sunLight, sunLight.target);

  // Soft cool bounce fill opposite the sun (prevents muddy dark corners)
  const fillLight = new THREE.DirectionalLight(0xb8d0ee, 0.42);
  fillLight.position.set(11, 8, -9);
  scene.add(fillLight);

  const _sunDir = new THREE.Vector3();
  const _hemiSkyNight = new THREE.Color(0x3a4d70);
  const _hemiSkyDay = new THREE.Color(0xedf4ff);
  const _hemiGndNight = new THREE.Color(0x2a2420);
  const _hemiGndDay = new THREE.Color(0x887c70);
  const _bg3D = new THREE.Color(0xf1f4f8);
  let lastFogKey = '';

  function update({ hour, is3D, isExt, isIntOrWalk, showFog, focusCenter = [3.1, 3.1], shadowExtent = 10.5 }) {
    // Solar elevation & azimuth across 6:00 AM - 10:00 PM
    const solarPhase = (hour - 6) / 13.5; // peak around 12:45, sunset around 19:30
    const rawElev = Math.sin(clamp01(solarPhase) * Math.PI);
    const dayFactor = solarPhase > 0 && solarPhase < 1 ? rawElev : 0;
    const goldenFactor = clamp01(1 - Math.abs(dayFactor - 0.24) / 0.28) * (hour >= 16 || hour <= 8.5 ? 1 : 0.35);
    const nightFactor = clamp01(1 - dayFactor * 2.2);

    const cx = focusCenter[0];
    const cz = focusCenter[1];
    if (sunLight.shadow.camera.right !== shadowExtent) {
      sunLight.shadow.camera.left = -shadowExtent;
      sunLight.shadow.camera.right = shadowExtent;
      sunLight.shadow.camera.top = shadowExtent;
      sunLight.shadow.camera.bottom = -shadowExtent;
      sunLight.shadow.camera.far = Math.max(42, shadowExtent * 3.8);
      sunLight.shadow.camera.updateProjectionMatrix();
    }

    const azimuth = ((hour - 6) / 13.5) * Math.PI * 1.15 - 0.15;
    _sunDir.set(
      Math.cos(azimuth) * -13.5,
      1.8 + dayFactor * 15.0,
      Math.sin(azimuth) * 11.0
    );
    sunLight.target.position.set(cx, 3.6, cz);
    sunLight.position.set(cx + _sunDir.x, 3.6 + _sunDir.y, cz + _sunDir.z);

    // Sun & hemisphere lighting balance
    const sunColor = lerpColor(
      lerpColor(COL_SUN_NIGHT, COL_SUN_DUSK, goldenFactor),
      COL_SUN_DAY,
      clamp01(dayFactor * 1.35)
    );
    sunLight.color.copy(sunColor);
    sunLight.intensity = is3D
      ? 0.9 + dayFactor * 1.75
      : 0.22 + dayFactor * 2.4 + goldenFactor * 0.55;

    hemiLight.color.copy(lerpColor(_hemiSkyNight, _hemiSkyDay, dayFactor * 0.88 + 0.12));
    hemiLight.groundColor.copy(lerpColor(_hemiGndNight, _hemiGndDay, dayFactor * 0.75 + 0.25));
    hemiLight.intensity = is3D
      ? 0.78 + dayFactor * 0.45
      : 0.38 + dayFactor * 0.72 + goldenFactor * 0.14;

    fillLight.intensity = is3D ? 0.52 : 0.18 + dayFactor * 0.28;

    // Sky dome colors
    const zenith = lerpColor(
      lerpColor(COL_ZENITH_NIGHT, COL_ZENITH_DUSK, clamp01(goldenFactor * 1.1 + dayFactor * 0.4)),
      COL_ZENITH_DAY,
      Math.pow(dayFactor, 0.85)
    );
    const horizon = lerpColor(
      lerpColor(COL_HORIZON_NIGHT, COL_HORIZON_DUSK, clamp01(goldenFactor * 1.2)),
      lerpColor(COL_HORIZON_GOLDEN, COL_HORIZON_DAY, Math.pow(dayFactor, 0.65)),
      clamp01(dayFactor * 1.25)
    );
    const ground = lerpColor(COL_GROUND_NIGHT, COL_GROUND_DAY, dayFactor);

    skyUniforms.uZenithColor.value.copy(zenith);
    skyUniforms.uHorizonColor.value.copy(horizon);
    skyUniforms.uGroundColor.value.copy(ground);
    skyUniforms.uSunDir.value.copy(_sunDir).normalize();
    skyUniforms.uSunColor.value.copy(sunColor);
    skyUniforms.uCloudStrength.value = 0.45 + dayFactor * 0.38;
    skyUniforms.uStarStrength.value = clamp01((nightFactor - 0.35) / 0.55);

    // Mode-specific backdrop, reflections, and exposure
    if (is3D) {
      skyDome.visible = false;
      scene.background = _bg3D;
      scene.fog = null;
      lastFogKey = '';
      scene.environmentIntensity = 0.52;
      renderer.toneMappingExposure = 1.08;
    } else {
      skyDome.visible = true;
      scene.background = horizon;
      if (showFog) {
        const hex = horizon.getHex();
        const density = isExt ? 0.011 : 0.008;
        const fk = `${hex}:${density}`;
        if (!scene.fog || lastFogKey !== fk) {
          scene.fog = new THREE.FogExp2(hex, density);
          lastFogKey = fk;
        }
      } else {
        scene.fog = null;
        lastFogKey = '';
      }
      scene.environmentIntensity = 0.28 + dayFactor * 0.26 + goldenFactor * 0.08;
      renderer.toneMappingExposure = isIntOrWalk ? 1.12 + nightFactor * 0.14 : 1.02 + goldenFactor * 0.06;
    }

    return { dayFactor, goldenFactor, nightFactor };
  }

  return { skyDome, sunLight, hemiLight, fillLight, update };
}
