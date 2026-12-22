# Architecture — Dutch Bovenwoning Visualizer

Documents the current repository layout, runtime data flow, and shared contracts between the 3D scene layer and the UI/HUD layer as inspected from the source tree.

## File Map

| Path | Lines | Layer | Responsibility |
| --- | ---: | --- | --- |
| `index.html` | 142 | UI / Shell | Static DOM containers, topbar, drawer, joystick, toast, entry script `/src/main.js` |
| `vite.config.js` | 13 | Config | Vite build (`base: './'`, `outDir: 'dist'`, `sourcemap: false`) & dev server (`host: true`, `port: 5173`) |
| `eslint.config.js` | 12 | Config | ESLint flat config (`@eslint/js`, browser/node globals, ignore rules) |
| `package.json` | 24 | Config | Scripts (`dev`, `build`, `preview`, `lint`, `test`, `test:watch`), deps (`three`), devDeps (`vite`, `vitest`, `eslint`) |
| `.github/workflows/deploy.yml` | 53 | CI | Builds with Node 22 and deploys `./dist` to GitHub Pages |
| `tests/houseData.test.js` | ~60 | Test | Vitest unit tests verifying `houseData.json` schema & structural integrity |
| `tests/helpers.test.js` | ~110 | Test | Vitest unit tests verifying materials, normalization, and `WalkController` |
| `src/data/houseData.json` | 1442 | Data | Canonical parametric schema (`schemaVersion: "1.1.0"`) |
| `src/main.js` | 638 | App / UI | Central state, renderer/composer/controls, HUD wiring, raycasting, plan input, render loop |
| `src/styles/main.css` | 591 | UI | Visual styling, CSS custom properties, responsive mobile layout |
| `src/plan/svgRenderer.js` | 325 | UI / 2D | Parametric CAD SVG blueprint renderer |
| `src/editor/renovationStudio.js` | 336 | UI / Editor | Wall/opening/ceiling editor drawer, undo/redo, JSON snapshot I/O |
| `src/scene/buildHouse.js` | 1003 | 3D Scene | Floor group hierarchy, room slabs, lights, roof, stairs, fixtures, exterior environment |
| `src/scene/wallBuilder.js` | 478 | 3D Scene | Dual-slab walls, openings, casings/doors/windows/curtains, hit meshes, collision segments |
| `src/scene/environment.js` | 257 | 3D Scene | Procedural GLSL sky dome, PMREM `RoomEnvironment`, sun/hemi/fill rig, fog, exposure |
| `src/scene/furnitureFactory.js` | 487 | 3D Scene | Reusable rounded furniture, sanitary fixtures, plants, radial contact shadows |
| `src/materials/proceduralMaterials.js` | 1083 | 3D Scene | Cached `CanvasTexture` PBR materials, material key aliases, UI option list |
| `src/walk/collision.js` | 174 | 3D / Input | `WalkController` (360° look, `WASD`/arrows, joystick, 2D wall-sliding collision) |
| `reference/` | — | Assets | Current photos (`current/`), desired targets (`desired/`), blueprints (`plans/`), `PHOTO_MAP.md` |
| `legacy/index.html` | — | Archive | Pre-refactor single-file baseline |

## Runtime Data Flow

```mermaid
flowchart LR
  JSON["src/data/houseData.json"] -->|deepClone baseline| State["state (src/main.js)"]
  State -->|buildHouseScene| Scene["3D Layers & Roof (src/scene/*)"]
  Scene -->|wallHitMeshes| Raycast["3D Click Picking (src/main.js)"]
  Scene -->|collisionSegments| Walk["WalkController (src/walk/collision.js)"]
  State -->|renderPlanSVG| SVG["#plan-svg (src/plan/svgRenderer.js)"]
  SVG -->|.wall-svg click| Studio["RenovationStudio (src/editor/renovationStudio.js)"]
  Raycast -->|selectWall| Studio
  Studio -->|mutate state.house + onChange| Sync["syncAllViews() (src/main.js)"]
  Sync --> Scene
  Sync --> SVG
  Sync --> Studio
```

## Canonical Schema (`src/data/houseData.json`)

- **Top-level keys**: `schemaVersion` (`"1.2.0"`), `name`, `activePreset` (`"current"`), `units` (`"meters"`), `footprint` (`6.2 × 6.4`, `northBarExtensionDepth: 1.8`), `floors` (optional `planFill`, `hasCeilingSlab`, `ceilingLight`), `walls` (49), `stairs` (4: `straight`, `quarter_turn_winder` w/ 14 steps, 2 `threshold_steps`), `fixtures` (91), `planOverlays` (`0F`/`1F`/`2F`), `exterior` (`roofCaps`, `ground`, `street`, `neighbors`, `foundation`, `spandrelBands`, `courtyard`, `planters`, `trees`, `bollards`, `sconces`), `renovationPresets` (`current`, `desired`), `cameraPresets` (22), `exteriorPresets` (4).
- **Floors & Room IDs**:
  - `0F` (`y = 0.00 m`, `h = 2.70 m`): `0.01` (`1.01 Street Entry`)
  - `1F` (`y = 2.90 m`, `h = 2.75 m`): `1.02` (Hallway), `1.03` (Toilet), `1.04` (Bathroom), `1.05` (Living Room), `1.05b` (Bar Lounge `+34cm`), `1.06` (Kitchen)
  - `2F` (`y = 5.85 m`, `h = 2.15 m`): `1.07` (2F Hallway), `1.08` (Sunroom), `1.09` (Loft Room), `1.10a` (Bedroom), `1.10b` (Home Office)
- **Preset overrides (`renovationPresets[preset].roomOverrides[roomId]`)**: Can override `floorMaterial`, `wallMaterial`, `stairsMaterial`, `sunroomStepsMaterial`, `doorStyle`, and `fixtures[]`.
- **Conditional geometry**: Walls and openings support `presetOnly` (`"current"` or `"desired"`). Openings also support `desiredStyle`, `desiredType`, `desiredOffset`, `desiredWidth`, `desiredHeight`, and `desiredSill`.

## Module Contracts

### Application State (`src/main.js`)
```js
{
  house,                 // mutable clone of houseDataBaseline
  preset,                // 'current' | 'desired'
  mode,                  // 'plan' | '3d' | 'interior' | 'walk' | 'exterior'
  floor,                 // '0F' | '1F' | '2F'
  showFurniture,         // boolean (default true)
  showDimensions,        // boolean (default true)
  showLabels,            // boolean (default true)
  showBothFloors,        // boolean (default false)
  showCeilings,          // boolean (default false)
  showFog,               // boolean (default true)
  hour,                  // number 6..22 (default 16.5)
  interiorIdx,           // index into cameraPresets (default 5)
  exteriorIdx,           // index into exteriorPresets (default 0)
  renovateOpen,          // boolean (default false)
  selectedWallId,        // string | null
  planPan                // { x, y, zoom }
}
```

### `src/scene/buildHouse.js`
- **`buildHouseScene({ house, preset, selectedWallId, allowSelectionHighlight = true, houseRoot, exteriorEnvGroup })`**
  - Clears `houseRoot`, rebuilds per-floor `THREE.Group` hierarchies named `floor_<fid>` containing `<fid>_floors`, `<fid>_walls`, `<fid>_ceilings`, `<fid>_fixtures`, `<fid>_furniture`, `<fid>_lights`, plus `roof_cap`.
  - Returns: `{ layers, floorRoots, roofGroup, wallHitMeshes, collisionSegments, interiorLights, exteriorLights }`.

### `src/scene/wallBuilder.js`
- **`resolveWallMaterials(wall, house, preset)`** → `{ matA, matB }` (manual overrides `manualMatA`/`manualMatB` take precedence over `roomOverrides[roomId].wallMaterial`). Shared with `RenovationStudio`.
- **`buildWallMesh(wall, floorData, context)`** → `THREE.Group`
  - `context`: `{ house, preset, selectedWallId, allowSelectionHighlight, wallHitMeshes, collisionSegments }`.
  - Dual half-thickness slabs: `meshA` at `z = -halfT`, `meshB` at `z = 0`, rotated by `-atan2(dz, dx)`.
  - Both slabs set `userData.wallId = wall.id` and are pushed to `wallHitMeshes`.
  - Non-removed walls push 2D collision segments `{ floor, x1, z1, x2, z2 }` split around `door` and `passage` openings (skipped for `window` and `removed` walls).

### `src/scene/environment.js`
- **`createEnvironmentSystem(renderer, scene)`** → `{ skyDome, sunLight, hemiLight, fillLight, update }`
- **`update({ hour, is3D, isExt, isIntOrWalk, showFog })`** → `{ dayFactor, goldenFactor, nightFactor }`.
  - In `3d` dollhouse mode: hides `skyDome`, sets light background `0xf1f4f8`, disables fog.
  - In `interior`/`walk`/`exterior`: enables `skyDome`, applies optional `FogExp2`, adjusts exposure.

### `src/materials/proceduralMaterials.js`
- **`MATERIAL_OPTIONS`**: Array of `[key, label]` pairs (11 wall finishes) used by `RenovationStudio` `<select>` controls.
- **`normalizeMaterialKey(key)`**: Maps legacy aliases to canonical material IDs (default `'white_plaster'`).
- **`getMaterial(rawKey)`**: Returns cached Three.js material (`materialCache` `Map`).

### `src/walk/collision.js`
- **`new WalkController({ camera, getFloor, getMode, getCollisionSegments })`**
  - `bindEvents(domElement, joyZone, joyKnob)`: Attaches drag-to-look (`interior` & `walk`), `WASD`/Arrow keys (ignored inside `INPUT`/`SELECT`/`TEXTAREA`), and virtual joystick pointer events.
  - `setLookAt(pos, lookAt)`: Places camera and computes `yaw`/`pitch`.
  - `update(dt)`: Applies movement with radius `0.28 m`, speed `2.4 m/s`, and independent X/Z sliding checks against segments matching `getFloor()`.

### `src/plan/svgRenderer.js`
- **`renderPlanSVG(svgEl, state)`**: Writes SVG markup into `#plan-svg` (`82 px/m`, `viewBox` centered at `940 × 1040` adjusted by `state.planPan`).
- Interactive wall elements carry class `.wall-svg` and `data-wall-id="<wall.id>"`; `src/main.js` delegates click events to `renovationStudio.selectWall(...)`.

### `src/editor/renovationStudio.js`
- **`new RenovationStudio({ state, baselineHouse, onChange, onToast })`**
  - Methods: `pushHistory()`, `undo()`, `redo()`, `toggleDrawer(force)`, `selectWall(wallId)`, `refreshUI()`, `slideSelectedWall(delta)`, `addOpening(type)`.
  - Binds directly to fixed IDs in `index.html` (`#renovate-drawer`, `#btn-renovate`, `#btn-close-drawer`, `#btn-undo`, `#btn-redo`, `#inp-ceil-{0F,1F,2F}`, `#sel-wall-name`, `#btn-toggle-wall-removed`, `#btn-slide-{neg,pos}`, `#inp-wall-{x1,z1,x2,z2,thick}`, `#sel-wall-mat{A,B}`, `#btn-add-{door,win,pass}`, `#openings-list`, `#btn-export-json`, `#btn-import-json`, `#file-import-json`, `#btn-reset-house`).
  - Undo/redo supports `Ctrl/Cmd+Z`, `Ctrl/Cmd+Y`, and `Ctrl/Cmd+Shift+Z` (max 40 deep-cloned snapshots).

## Rendering Pipeline (`src/main.js`)

- `WebGLRenderer`: `antialias: true`, `powerPreference: 'high-performance'`, pixel ratio capped at `2`, `PCFSoftShadowMap` (`2048 × 2048`), `ACESFilmicToneMapping`, `SRGBColorSpace`.
- Post-processing (`EffectComposer`): `RenderPass` → `UnrealBloomPass` (strength `0.06` in `3d`, `0.16 + nightFactor * 0.14` otherwise) → `OutputPass`. Pixel ratio capped at `1.5` when viewport width `< 768 px`.
- Render loop skips `composer.render()` when `state.mode === 'plan'`.

## Known Coupling & Technical Debt

- `src/scene/buildHouse.js` hardcodes procedural stairs, room fixtures/furniture, roof caps, and exterior landscaping coordinates outside `houseData.json`.
- `src/plan/svgRenderer.js` duplicates schematic stair, structural infill, and furniture coordinates separately from `buildHouse.js`.
- `src/main.js` combines state management, DOM HUD rendering, Three.js bootstrap, raycasting, and plan pan/zoom listeners in a single file.
- `rebuild3D()` calls `disposeGroupResources()` before `.clear()` on both `houseRoot` and `exteriorEnvGroup` to dispose deduplicated geometries, lights, and materials tagged `userData.disposable = true` (cached `proceduralMaterials.js` materials and `contactShadowMat.map` are intentionally preserved).
- `MATERIAL_OPTIONS` exposes 11 wall finishes, while `buildHouse.js` references additional floor/fixture material keys not listed in the dropdown.
- `buildExteriorEnvironment()` still tears down and rebuilds static exterior geometry/lights on every `rebuild3D()` call even though it does not depend on `house` or `preset`.
