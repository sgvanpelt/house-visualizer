# AGENTS.md — Dutch Bovenwoning Visualizer

Operational guide for coding and verification agents working in this repository. Room-by-room architectural specifications and photo source-of-truth rules live in [GEMINI.md](GEMINI.md) and [reference/PHOTO_MAP.md](reference/PHOTO_MAP.md); system contracts live in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Stack & Runtime

- **App type**: Zero-backend static SPA (vanilla ES modules, no TypeScript, no frontend framework)
- **Bundler**: Vite `^6.0.0` (`base: './'`, output `dist/`)
- **3D Engine**: Three.js `^0.170.0` (`OrbitControls`, `RoomEnvironment`, `RoundedBoxGeometry`, `EffectComposer`, `RenderPass`, `UnrealBloomPass`, `OutputPass`)
- **2D Plan**: Direct DOM SVG string renderer (`#plan-svg`)
- **CI/Deploy**: GitHub Actions (`.github/workflows/deploy.yml`) on Node.js `22` → GitHub Pages (`npm ci` → `npm run build` → `./dist`)
- **Line endings**: LF enforced by `.gitattributes`

## Commands

| Task | Command | Notes |
| --- | --- | --- |
| Install deps | `npm ci` | Matches CI workflow |
| Dev server | `npm run dev` | Runs `vite` with `server: { host: true, port: 5173 }` → `http://localhost:5173` |
| Production build | `npm run build` | Bundles static site to `dist/` (`sourcemap: false`) |
| Preview build | `npm run preview` | Runs `vite preview --host` (serves `dist/`, default port `4173`) |
| Automated tests | `npm test` / `npm run test:watch` | Runs 16 Vitest unit tests in `tests/` (`houseData.test.js`, `helpers.test.js`) |
| Lint | `npm run lint` (`eslint .`) | ESLint flat config (`eslint.config.js`) with `@eslint/js` recommended rules |

Verification relies on `npm run build` plus visual/interactive checks via the `verify-project` skill (`.agents/skills/verify-project/SKILL.md`).

## Module Ownership Boundaries

Keep edits scoped to the layer responsible for the task. Do not cross boundaries without updating [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/DECISIONS.md](docs/DECISIONS.md).

### Data / Single Source of Truth (Multi-Unit Schema `2.0.0`)
Each real-life property unit lives in its own JSON file so edits stay unambiguous:
- **`src/data/estate.json`** (`schemaVersion: "2.0.0"`): Row manifest defining unit IDs, street offsets `[ox, oz]`, `defaultUnit` (`"1b"`), and shared `exteriorPresets`.
- **`src/data/composeEstate.js`**: Merges `estate.json` + all 4 unit JSONs into one unified runtime world (offset translation, `unitId` tagging, per-unit `unitCeilingHeight`/`wall.height`, tallest-unit floor `ceilingHeight`, and `getUnitMeta()`).
- **`src/data/houses/135.json`**: Store (`0F`), right/South of `1b`, directly beneath `1a` (`offset: [0, 6.48]`, `placeholder`).
- **`src/data/houses/1a.json`**: Residence (`1F`/`2F`) above `135`, right/South of `1b` (`offset: [0, 6.48]`, `2F` height `1.52 m`, `placeholder`).
- **`src/data/houses/1b.json`**: Modeled main house (`0F`/`1F`/`2F`) between `1a`/`135` and `1c` (`offset: [0, 0]`, `modeled` — stairs, 91 fixtures, rich street exterior base).
- **`src/data/houses/1c.json`**: North house (`0F`/`1F`/`2F`), left of `1b`, connected via terrace/bar (`offset: [0, -7.22]`, `2F` height `1.72 m`, `placeholder`).

All parametric layout changes belong in the corresponding `src/data/houses/<id>.json` so `Plan`, `3D`, `Interior`, `Walk`, and `Exterior` stay synchronized.

### 3D Scene, Materials & Collision (3D Owner)
- **`src/scene/buildHouse.js`** (1003 lines): Assembles per-floor `THREE.Group` layers (`floors`, `walls`, `ceilings`, `fixtures`, `furniture`, `lights`), roof cap, procedural stairs/fixtures, and exterior environment.
- **`src/scene/wallBuilder.js`** (478 lines): Dual half-thickness `THREE.ExtrudeGeometry` wall slabs (`sideA`/`sideB`), opening cutouts, frames/casings/doors/windows/PVC curtains, raycast hit meshes, and 2D walk collision segments. Exports `resolveWallMaterials` (shared with UI).
- **`src/scene/environment.js`** (257 lines): Procedural GLSL sky dome, `RoomEnvironment` PMREM reflections, hemisphere/sun/fill lights, fog, and time-of-day updates.
- **`src/scene/furnitureFactory.js`** (487 lines): Reusable rounded furniture, props, sanitary fixtures, plants, and cached radial contact shadow decals.
- **`src/materials/proceduralMaterials.js`** (1083 lines): Cached `THREE.CanvasTexture` PBR materials, legacy aliases (`normalizeMaterialKey`), and wall finish dropdown options (`MATERIAL_OPTIONS`).
- **`src/walk/collision.js`** (174 lines): First-person `WalkController` (look drag, `WASD`/Arrow keys, mobile joystick, axis-independent 2D wall-sliding collision).

### UI, 2D Plan & App Shell (UI Owner)
- **`index.html`**: Static DOM skeleton for `#viewport-3d`, `#viewport-plan`, topbar (`#unit-seg`, `#preset-seg`, `#floor-seg`, `#mode-seg`), `#bottombar`, `#joystick-zone`, `#renovate-drawer`, and `#toast`.
- **`src/styles/main.css`** (591 lines): Theme tokens, floating glass HUD, responsive layout, drawer, joystick, and toast styling.
- **`src/main.js`** (638 lines): App `state`, Three.js `WebGLRenderer`/`EffectComposer`/`OrbitControls` bootstrap, `rebuild3D()`/`applyVisibilityAndLighting()`, mode switching, bottombar template rendering, 3D raycast wall selection, 2D plan pan/zoom/pinch/click handlers, and `requestAnimationFrame` loop.
- **`src/plan/svgRenderer.js`** (325 lines): Parametric 2D CAD SVG renderer (room fills, stair schematics, toggleable furniture/dimensions/labels, wall opening symbols, click targets via `.wall-svg[data-wall-id]`).
- **`src/editor/renovationStudio.js`** (336 lines): Renovation Studio drawer UI, undo/redo stack (40 snapshots), floor ceiling height edits, wall sliding/coords/thickness/material overrides, opening CRUD, and JSON import/export/reset.

### Non-Runtime / Reference Directories
- **`reference/`**: Ground-truth photos (`current/`), desired renovation targets (`desired/`), and floor plans (`plans/`). Never mix `desired/` details into the `current` preset.
- **`legacy/index.html`**: Historical single-file baseline (do not edit).

## Working Rules

1. **Preserve contracts**: `buildHouseScene()` return keys, `wallId` on `userData` / `data-wall-id`, `MATERIAL_OPTIONS` keys, and DOM IDs in `index.html` are shared between 3D and UI modules.
2. **Coordinate convention**: Metric (`meters`), right-handed Three.js space — `X` West→East (`0..6.20 m`), `Z` North→South (`0..6.40 m`), `Y` up (`0F: 0.00`, `1F: 2.90`, `2F: 5.85`).
3. **Zero z-fighting**: Keep `wallBuilder.js`'s dual half-thickness slabs, 2 mm N–S height offset, floor-level opening contours (not coplanar holes at `y = 0`), and 4 mm jamb lift intact.
4. **Scoped changes**: Avoid modifying `src/main.js` and `src/scene/*` in parallel across builders without agreeing on any contract changes first.
5. **Verify before finishing**: Run `npm run build` and check affected views in the browser with zero console errors.
