---
name: verify-project
description: Verify the Dutch Bovenwoning Vite + Three.js visualizer in a browser after UI, 3D scene, camera, lighting, material, or houseData.json changes. Lists the exact local URL, build check, and key Plan/3D/Interior/Walk/Exterior/Renovation flows for visual-verifier.
---

# Verify Project — Dutch Bovenwoning Visualizer

Use this checklist whenever verifying frontend, 3D scene, camera, lighting, material, or `src/data/houseData.json` changes.

## 1. Local URL & Build Check

1. Run `npm run build` and confirm it exits `0` with no bundler errors.
2. Start the dev server with `npm run dev` (Vite config uses `host: true`, `port: 5173`).
3. **Exact local URL**: `http://localhost:5173/`
4. Wait until the canvas renders, then confirm **zero console errors** and **zero failed network requests** across all flows below.

## 2. Core View Modes & Camera Flows

Check each topbar mode button inside `#mode-seg`:

- **`3D` (default on load)**
  - Confirm dollhouse perspective loads on `1F` (`1st Floor`) with ceilings hidden, crisp shadows, no z-fighting on wall corners or doorway thresholds, and neutral light background (`#f1f4f8`).
  - Toggle `0F Entry`, `1st Floor`, and `2nd Floor` in `#floor-seg` and verify camera refocuses cleanly per floor elevation.
  - Toggle bottombar chips: `Furniture`, `All Floors`, and `Ceilings`.
  - Drag the time-of-day slider (`#s-time`, `6`–`22`) between morning (`8`), afternoon (`16.5`), and night (`21`) and confirm lighting shifts smoothly.
- **`Plan`**
  - Confirm `#viewport-plan` / `#plan-svg` displays CAD grid, walls, window double-lines, door swing arcs, stairs, smoke detector, scale bar, and North arrow.
  - Switch across `0F`, `1F`, and `2F`; toggle `Furniture`, `Dimensions`, and `Labels`.
  - Test zoom (`+`, `-`, `Reset`) and pan drag.
- **`Interior`**
  - Confirm ceilings, procedural sky dome, and interior practical lighting are enabled.
  - Cycle presets via `#p-prev`, `#p-sel`, and `#p-next`, verifying key calibration angles:
    - `1.01 Street Entry Vestibule` (`0F`)
    - `1.02 Hallway (From Living Looking East)` (`1F`)
    - `1.04 Bathroom (Facing Vanity & Shower)` (`1F`)
    - `1.05 Living (Facing Kitchen Entry)` (`1F`)
    - `1.05b Bar Lounge (Looking North)` (`1F`)
    - `1.07 2F Hallway (Looking South)` (`2F`)
    - `1.08 Sunroom (Looking South to Spa & 1.09)` (`2F`)
    - `1.10 Bedroom (Navy Wall)` & `1.10 Home Office (Coffered)` (`2F`)
  - Drag on canvas to confirm smooth 360° look-around.
  - Toggle `Fog` and scrub `#s-time` toward dusk (`20.5`) to verify warm lamp glow and subtle bloom without blowout.
- **`Walk`**
  - Confirm `#joystick-zone` appears on screen and camera remains at eye level.
  - Press `W`/`A`/`S`/`D` (or Arrow keys) to verify movement and wall-sliding collision (cannot walk through solid walls; can pass through open doorways/passages).
- **`Exterior`**
  - Confirm full brick townhouse shell, roof cap, bar lounge roof, neighboring silhouettes, trees, and bollards/sconces are visible.
  - Cycle all 4 exterior presets (`#e-prev` / `#e-next`): `Front Street Facade`, `West Window Bay`, `Rear Sunroom & Terrace`, `Aerial Overview`.
  - Scrub `#s-time` to dusk/evening (`20.5`–`21.5`) and confirm warm sconces/bollards and evening sky dome with stars.

## 3. Preset Switching (`Current` vs `Desired`)

- Toggle `#preset-seg` between `Current` and `Desired` and confirm the toast appears and no console errors fire:
  - **`1.04 Bathroom` (`Interior` / `Plan`)**:
    - `Current`: Cream marbled tile + border, terracotta floor, North tub, beech vanity, SE quarter-round shower, SW CV curtain alcove, frosted glass door + bovenkast.
    - `Desired`: Warm grey concrete wall tiles, dark charcoal floor, floating oak vanity + LED mirror, walk-in shower partition + ladder radiator, stacked W/D, high North window, solid white door.
  - **`1.07` 2F Hallway**:
    - `Current`: Ribbed beige carpet, rustic steps up to `1.08`.
    - `Desired`: Dark wood laminate, clean oak treads with white risers.
  - **`1.05` / `1.06` (`Plan` / `3D` / `Interior`)**:
    - Verify Desired-only open kitchen/passage overrides do not leak back into `Current` when switching back.

## 4. Renovation Studio (`Renovate / Edit`)

1. Click `#btn-renovate` (or click a wall directly in `3D` or `Plan`). Confirm `#renovate-drawer` opens and the clicked wall highlights in cyan in both views.
2. Slide wall (`-10 cm` / `+10 cm`), change `Side A Finish` or `Side B Finish`, add and delete a `Door` or `Win`, and toggle `Remove Wall` / `Restore Wall`.
3. Click `Undo` (`#btn-undo` or `Ctrl+Z`) and `Redo` (`#btn-redo` or `Ctrl+Y`) and confirm geometry and 2D plan stay in sync.
4. Click `Reset All` (`#btn-reset-house`) and close the drawer (`#btn-close-drawer`) to confirm clean return to baseline state with no lingering cyan highlight.

## 5. Responsive / Mobile Check

- Resize viewport to ~`390 × 844` (iPhone width).
- Confirm topbar pills and `#bottombar` remain legible and clickable without overlapping the `Renovate / Edit` drawer controls or cutting off the virtual joystick in `Walk` mode.

## 6. Reference Photo Matching (When Requested)

When a task references files under `reference/current/` or `reference/desired/`:
- Match the corresponding `Interior` camera preset and `Current`/`Desired` toggle.
- Never copy fixtures or finishes from `reference/desired/` into the `current` preset.
- Report specific visual discrepancies (geometry, finish, alignment, clipping, lighting, shadows) alongside the captured screenshot paths.
