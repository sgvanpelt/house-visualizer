import * as THREE from 'three';

export const MATERIAL_OPTIONS = [
  ['white_plaster', 'White Plaster'],
  ['navy_vertical_panel', 'Navy Vertical Paneling'],
  ['navy_accent_wall', 'Deep Navy Accent'],
  ['cream_marble_tile_with_border', 'Cream Marble Tile + Border'],
  ['large_warm_grey_concrete_tile', 'Warm Grey Concrete Tile'],
  ['white_kitchen_tile', 'White Kitchen Tile'],
  ['dutch_red_brick', 'Dutch Red Brick'],
  ['painted_grey_brick', 'Painted Grey Brick'],
  ['rustic_wood_plank', 'Rustic Wood Planks'],
  ['dark_timber_plank', 'Dark Timber Cladding'],
  ['exterior_white_trim', 'Exterior White Trim']
];

// Normalize legacy / alternate keys into canonical schema material names
const MATERIAL_ALIASES = {
  red_brick: 'dutch_red_brick',
  navy_panel: 'navy_vertical_panel',
  navy_solid: 'navy_accent_wall',
  cream_tile: 'cream_marble_tile_with_border',
  cream_marble_tile: 'cream_marble_tile_with_border',
  concrete_tile: 'large_warm_grey_concrete_tile',
  dark_laminate: 'dark_wood_laminate',
  warm_oak: 'warm_oak_laminate',
  terracotta: 'terracotta_tile',
  charcoal_tile: 'dark_charcoal_tile',
  beige_carpet: 'ribbed_beige_carpet',
  hall_vinyl: 'hallway_vinyl_beige',
  entry_mat: 'entry_mat_tile',
  rustic_raw_wood: 'beech_wood',
  clean_oak_white_risers: 'oak_wood'
};

const materialCache = new Map();

function seededRand(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeCanvasTexture(w, h, drawFn, repX = 1, repY = 1) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  drawFn(ctx, w, h);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repX, repY);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function normalizeMaterialKey(key) {
  if (!key) return 'white_plaster';
  return MATERIAL_ALIASES[key] || key;
}

export function getMaterial(rawKey) {
  const id = normalizeMaterialKey(rawKey);
  if (materialCache.has(id)) return materialCache.get(id);

  let mat;
  switch (id) {
    case 'white_plaster':
      mat = new THREE.MeshStandardMaterial({
        color: 0xf4f2ec,
        roughness: 0.88,
        metalness: 0.02
      });
      break;

    case 'exterior_white_trim':
    case 'white_trim':
      mat = new THREE.MeshStandardMaterial({
        color: 0xf8f8f6,
        roughness: 0.45,
        metalness: 0.02
      });
      break;

    case 'navy_vertical_panel': {
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#0c3b63';
        ctx.fillRect(0, 0, w, h);
        for (let x = 0; x < w; x += 32) {
          ctx.fillStyle = 'rgba(255,255,255,0.035)';
          ctx.fillRect(x + 2, 0, 12, h);
          ctx.strokeStyle = 'rgba(0,0,0,0.34)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, h);
          ctx.stroke();
        }
      }, 1.0, 0.45);
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.54,
        metalness: 0.05
      });
      break;
    }

    case 'navy_accent_wall':
      mat = new THREE.MeshStandardMaterial({
        color: 0x0b3152,
        roughness: 0.72,
        metalness: 0.03
      });
      break;

    case 'cream_marble_tile_with_border': {
      const rand = seededRand(1041);
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#ece4d5';
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 64; i++) {
          ctx.fillStyle = 'rgba(200,185,165,0.20)';
          ctx.fillRect(rand() * w, rand() * h, 26, 14);
        }
        ctx.strokeStyle = '#c9bfb0';
        ctx.lineWidth = 2;
        for (let g = 0; g <= w; g += 64) {
          ctx.beginPath();
          ctx.moveTo(g, 0);
          ctx.lineTo(g, h);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(0, g);
          ctx.lineTo(w, g);
          ctx.stroke();
        }
        // Decorative eye-level floral / diamond border strip
        ctx.fillStyle = '#d9ccb8';
        ctx.fillRect(0, 96, w, 20);
        ctx.strokeStyle = '#a89276';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(0, 96, w, 20);
        for (let x = 16; x < w; x += 32) {
          ctx.beginPath();
          ctx.arc(x, 106, 4.5, 0, Math.PI * 2);
          ctx.stroke();
        }
      }, 0.9, 0.42);
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.32,
        metalness: 0.05
      });
      break;
    }

    case 'large_warm_grey_concrete_tile': {
      const rand = seededRand(5159);
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#a6a49f';
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 180; i++) {
          ctx.fillStyle = i % 2 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.04)';
          ctx.fillRect(rand() * w, rand() * h, 30, 30);
        }
        ctx.strokeStyle = '#8b8984';
        ctx.lineWidth = 2;
        ctx.strokeRect(1, 1, w - 2, h - 2);
        ctx.beginPath();
        ctx.moveTo(w / 2, 0);
        ctx.lineTo(w / 2, h);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, h / 2);
        ctx.lineTo(w, h / 2);
        ctx.stroke();
      }, 0.85, 0.85);
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.60,
        metalness: 0.04
      });
      break;
    }

    case 'white_kitchen_tile': {
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#f8f9fa';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#d5dbe0';
        ctx.lineWidth = 2;
        for (let g = 0; g <= w; g += 32) {
          ctx.beginPath();
          ctx.moveTo(g, 0);
          ctx.lineTo(g, h);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(0, g);
          ctx.lineTo(w, g);
          ctx.stroke();
        }
      }, 0.85, 0.85);
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.25,
        metalness: 0.05
      });
      break;
    }

    case 'dutch_red_brick': {
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#c4bab0';
        ctx.fillRect(0, 0, w, h);
        const bh = 22;
        const bw = 58;
        for (let row = 0; row < 12; row++) {
          const off = (row % 2) * (bw / 2);
          for (let col = -1; col < 6; col++) {
            const shade = 132 + ((row * 17 + col * 31 + 100) % 28);
            ctx.fillStyle = `rgb(${shade}, ${Math.floor(shade * 0.44)}, ${Math.floor(shade * 0.33)})`;
            ctx.fillRect(col * bw + off + 2, row * bh + 2, bw - 4, bh - 4);
          }
        }
      }, 1.0, 1.0);
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.88,
        metalness: 0.02
      });
      break;
    }

    case 'painted_grey_brick': {
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#737874';
        ctx.fillRect(0, 0, w, h);
        const bh = 22;
        const bw = 58;
        for (let row = 0; row < 12; row++) {
          const off = (row % 2) * (bw / 2);
          for (let col = -1; col < 6; col++) {
            const shade = 136 + ((row * 13 + col * 23 + 80) % 18);
            ctx.fillStyle = `rgb(${shade}, ${shade + 2}, ${shade - 1})`;
            ctx.fillRect(col * bw + off + 2, row * bh + 2, bw - 4, bh - 4);
          }
        }
      }, 1.0, 1.0);
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.86,
        metalness: 0.02
      });
      break;
    }

    case 'outdoor_grey_carpet': {
      const rand = seededRand(1081);
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#7d8082';
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 1600; i++) {
          const v = 90 + Math.floor(rand() * 85);
          ctx.fillStyle = `rgb(${v},${v + 1},${v + 2})`;
          ctx.fillRect(rand() * w, rand() * h, 3, 3);
        }
      }, 4, 4);
      mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.96, metalness: 0.0 });
      break;
    }

    case 'reed_ceiling': {
      const rand = seededRand(1082);
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#b48a56';
        ctx.fillRect(0, 0, w, h);
        for (let y = 0; y < h; y += 5) {
          const tone = 155 + Math.floor(rand() * 48);
          ctx.fillStyle = `rgb(${tone}, ${Math.floor(tone * 0.78)}, ${Math.floor(tone * 0.48)})`;
          ctx.fillRect(0, y, w, 4);
          ctx.fillStyle = 'rgba(55,35,15,0.35)';
          ctx.fillRect(0, y + 4, w, 1);
        }
      }, 2, 3);
      mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9, metalness: 0.0 });
      break;
    }

    case 'striped_valance': {
      const tex = makeCanvasTexture(128, 128, (ctx, w, h) => {
        for (let x = 0; x < w; x += 16) {
          ctx.fillStyle = (x / 16) % 2 === 0 ? '#183329' : '#ebe6dc';
          ctx.fillRect(x, 0, 16, h);
        }
      }, 4, 1);
      mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, side: THREE.DoubleSide });
      break;
    }

    case 'dark_wood_laminate': {
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#2d2623';
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 8; i++) {
          ctx.fillStyle = i % 2 ? '#342c28' : '#29221f';
          ctx.fillRect(i * 32, 0, 31, h);
          ctx.fillStyle = 'rgba(0,0,0,0.35)';
          ctx.fillRect(i * 32, (i * 53) % h, 31, 2);
        }
      }, 4, 4);
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.42,
        metalness: 0.05
      });
      break;
    }

    case 'warm_oak_laminate': {
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#b48251';
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 8; i++) {
          ctx.fillStyle = i % 2 ? '#be8b59' : '#a97748';
          ctx.fillRect(i * 32, 0, 31, h);
          ctx.fillStyle = 'rgba(70,40,15,0.22)';
          ctx.fillRect(i * 32, (i * 67) % h, 31, 2);
        }
      }, 4, 4);
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.48,
        metalness: 0.03
      });
      break;
    }

    case 'terracotta_tile': {
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#b66948';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#8b4e34';
        ctx.lineWidth = 3;
        for (let g = 0; g <= w; g += 64) {
          ctx.beginPath();
          ctx.moveTo(g, 0);
          ctx.lineTo(g, h);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(0, g);
          ctx.lineTo(w, g);
          ctx.stroke();
        }
      }, 3, 3);
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.58,
        metalness: 0.02
      });
      break;
    }

    case 'dark_charcoal_tile': {
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#474543';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#62605d';
        ctx.lineWidth = 2;
        for (let g = 0; g <= w; g += 128) {
          ctx.beginPath();
          ctx.moveTo(g, 0);
          ctx.lineTo(g, h);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(0, g);
          ctx.lineTo(w, g);
          ctx.stroke();
        }
      }, 3, 3);
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.55,
        metalness: 0.05
      });
      break;
    }

    case 'ribbed_beige_carpet': {
      const tex = makeCanvasTexture(128, 128, (ctx, w, h) => {
        ctx.fillStyle = '#9c8668';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = 'rgba(65,50,35,0.28)';
        ctx.lineWidth = 2;
        for (let y = 0; y < h; y += 6) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(w, y);
          ctx.stroke();
        }
      }, 5, 5);
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.96,
        metalness: 0.0
      });
      break;
    }

    case 'hallway_vinyl_beige':
      mat = new THREE.MeshStandardMaterial({ color: 0xa98d6e, roughness: 0.72, metalness: 0.02 });
      break;

    case 'entry_mat_tile':
      mat = new THREE.MeshStandardMaterial({ color: 0x3b3835, roughness: 0.92 });
      break;

    case 'dark_kitchen_tile':
      mat = new THREE.MeshStandardMaterial({ color: 0x2a2d32, roughness: 0.50 });
      break;

    case 'terrace_deck': {
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#6e655c';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#474039';
        ctx.lineWidth = 3;
        for (let y = 0; y < h; y += 32) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(w, y);
          ctx.stroke();
        }
      }, 3, 3);
      mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 });
      break;
    }

    case 'selected_cyan':
      mat = new THREE.MeshStandardMaterial({
        color: 0x06b6d4,
        emissive: 0x0891b2,
        emissiveIntensity: 0.35,
        roughness: 0.4
      });
      break;

    case 'removed_ghost':
      mat = new THREE.MeshStandardMaterial({
        color: 0xef4444,
        transparent: true,
        opacity: 0.16,
        depthWrite: false
      });
      break;

    case 'glass':
      mat = new THREE.MeshPhysicalMaterial({
        color: 0xcbe7f7,
        transparent: true,
        opacity: 0.32,
        roughness: 0.08,
        metalness: 0.05
      });
      break;

    case 'frosted_glass':
      mat = new THREE.MeshPhysicalMaterial({
        color: 0xe6eff4,
        transparent: true,
        opacity: 0.72,
        roughness: 0.65
      });
      break;

    case 'chrome':
      mat = new THREE.MeshStandardMaterial({ color: 0xd8dee6, roughness: 0.18, metalness: 0.88 });
      break;

    case 'oak_wood':
      mat = new THREE.MeshStandardMaterial({ color: 0xb98a56, roughness: 0.55 });
      break;

    case 'beech_wood':
      mat = new THREE.MeshStandardMaterial({ color: 0xd4a977, roughness: 0.48 });
      break;

    case 'dark_metal':
      mat = new THREE.MeshStandardMaterial({ color: 0x1e242b, roughness: 0.42, metalness: 0.6 });
      break;

    case 'ceramic_white':
      mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.16, metalness: 0.04 });
      break;

    case 'wicker':
      mat = new THREE.MeshStandardMaterial({ color: 0x9c7246, roughness: 0.9 });
      break;

    case 'gold_frame':
      mat = new THREE.MeshStandardMaterial({ color: 0xb68d40, roughness: 0.35, metalness: 0.65 });
      break;

    case 'sofa_charcoal':
      mat = new THREE.MeshStandardMaterial({ color: 0x373c44, roughness: 0.85 });
      break;

    case 'curtain_fabric':
      mat = new THREE.MeshStandardMaterial({ color: 0xd1d5db, roughness: 0.9 });
      break;

    case 'black_string':
      mat = new THREE.MeshStandardMaterial({ color: 0x111216, roughness: 0.9 });
      break;

    case 'black_blind':
      mat = new THREE.MeshStandardMaterial({ color: 0x181a1e, roughness: 0.45 });
      break;

    case 'led_warm':
      mat = new THREE.MeshBasicMaterial({ color: 0xfffbeb });
      break;

    case 'spa_shell':
      mat = new THREE.MeshStandardMaterial({ color: 0x265a8f, roughness: 0.48, metalness: 0.06 });
      break;

    case 'spa_cover':
      mat = new THREE.MeshStandardMaterial({ color: 0x1d4670, roughness: 0.62, metalness: 0.04 });
      break;

    case 'spa_water':
      mat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.15 });
      break;

    case 'wicker_dark':
      mat = new THREE.MeshStandardMaterial({ color: 0x4b3f35, roughness: 0.88 });
      break;

    case 'cushion_cream':
      mat = new THREE.MeshStandardMaterial({ color: 0xe6dfd1, roughness: 0.9 });
      break;

    case 'armchair_plum':
      mat = new THREE.MeshStandardMaterial({ color: 0x6c283e, roughness: 0.82 });
      break;

    case 'canopy_green':
      mat = new THREE.MeshStandardMaterial({ color: 0x1f5c3a, roughness: 0.78, side: THREE.DoubleSide });
      break;

    case 'plant_green':
      mat = new THREE.MeshStandardMaterial({ color: 0x2f6b3c, roughness: 0.85 });
      break;

    case 'sunset_art': {
      const tex = makeCanvasTexture(128, 96, (ctx, w, h) => {
        const g = ctx.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, '#4a5568');
        g.addColorStop(0.5, '#d98a5b');
        g.addColorStop(0.68, '#1f2937');
        g.addColorStop(1, '#111827');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }, 1, 1);
      mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 });
      break;
    }

    case 'rustic_wood_plank': {
      const rand = seededRand(1051);
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#6c492c';
        ctx.fillRect(0, 0, w, h);
        for (let y = 0; y < h; y += 32) {
          const v = 92 + Math.floor(rand() * 34);
          ctx.fillStyle = `rgb(${v}, ${Math.floor(v * 0.65)}, ${Math.floor(v * 0.39)})`;
          ctx.fillRect(0, y + 1, w, 30);
          ctx.fillStyle = 'rgba(30,15,5,0.45)';
          ctx.fillRect(0, y, w, 2);
        }
      }, 1.5, 1.2);
      mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.78, metalness: 0.02 });
      break;
    }

    case 'dark_timber_plank': {
      const rand = seededRand(1052);
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#3d2c20';
        ctx.fillRect(0, 0, w, h);
        for (let y = 0; y < h; y += 32) {
          const v = 54 + Math.floor(rand() * 20);
          ctx.fillStyle = `rgb(${v}, ${Math.floor(v * 0.72)}, ${Math.floor(v * 0.52)})`;
          ctx.fillRect(0, y + 1, w, 30);
          ctx.fillStyle = 'rgba(15,8,4,0.5)';
          ctx.fillRect(0, y, w, 2);
        }
      }, 1.5, 1.2);
      mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, metalness: 0.02 });
      break;
    }

    case 'bar_turf_green': {
      const rand = seededRand(1053);
      const tex = makeCanvasTexture(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#335927';
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 1800; i++) {
          const g = 75 + Math.floor(rand() * 50);
          ctx.fillStyle = `rgb(${Math.floor(g * 0.52)}, ${g}, ${Math.floor(g * 0.36)})`;
          ctx.fillRect(rand() * w, rand() * h, 3, 3);
        }
        // Subtle white sports turf stripe like the reference bar floor
        ctx.fillStyle = 'rgba(240,242,238,0.85)';
        ctx.fillRect(w * 0.76, 0, 12, h);
      }, 1.2, 1.2);
      mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.96, metalness: 0.0 });
      break;
    }

    case 'green_door_trim':
      mat = new THREE.MeshStandardMaterial({ color: 0x0d5434, roughness: 0.46, metalness: 0.04 });
      break;

    case 'pvc_clear':
      mat = new THREE.MeshPhysicalMaterial({
        color: 0xe6eef2,
        transparent: true,
        opacity: 0.36,
        roughness: 0.16,
        metalness: 0.02,
        side: THREE.DoubleSide
      });
      break;

    case 'stool_pink':
      mat = new THREE.MeshStandardMaterial({ color: 0xdfb2b4, roughness: 0.94 });
      break;

    case 'dartboard': {
      const tex = makeCanvasTexture(128, 128, (ctx, w, h) => {
        const cx = w / 2;
        const cy = h / 2;
        ctx.fillStyle = '#15171a';
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 20; i++) {
          const a0 = (i / 20) * Math.PI * 2;
          const a1 = ((i + 1) / 20) * Math.PI * 2;
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.arc(cx, cy, 46, a0, a1);
          ctx.closePath();
          ctx.fillStyle = i % 2 === 0 ? '#18181b' : '#ebe4d2';
          ctx.fill();
        }
        // Double & treble rings
        ctx.strokeStyle = '#b91c1c';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(cx, cy, 44, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = '#15803d';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(cx, cy, 27, 0, Math.PI * 2);
        ctx.stroke();
        // Bullseye
        ctx.fillStyle = '#15803d';
        ctx.beginPath();
        ctx.arc(cx, cy, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#dc2626';
        ctx.beginPath();
        ctx.arc(cx, cy, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }, 1, 1);
      mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.78 });
      break;
    }

    case 'bed_linen':
      mat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.85 });
      break;

    case 'cat_bed':
      mat = new THREE.MeshStandardMaterial({ color: 0xb8b2a8, roughness: 0.95 });
      break;

    case 'roof_dark':
      mat = new THREE.MeshStandardMaterial({ color: 0x383e46, roughness: 0.85 });
      break;

    case 'ground_pavement':
      mat = new THREE.MeshStandardMaterial({ color: 0xd9dee3, roughness: 0.95 });
      break;

    case 'asphalt':
      mat = new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.92 });
      break;

    case 'neighbor_ghost':
      mat = new THREE.MeshStandardMaterial({ color: 0xcbd2d9, roughness: 0.92 });
      break;

    default:
      mat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.8 });
  }

  materialCache.set(id, mat);
  return mat;
}
