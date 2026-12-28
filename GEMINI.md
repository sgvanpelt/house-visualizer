# Dutch Townhouse Row (`135` · `1a` · `1b` · `1c`) — Architectural Visualizer & Renovation Studio

This workspace contains an interactive 3D/2D architectural visualizer and live renovation planner for a 4-unit Dutch townhouse row (`135` Store & Cellar, `1a` South Residence, `1b` Main Bovenwoning, `1c` North Residence) spanning five floor levels (`-1F`, `0F`, `1F`, `2F`, `3F`).

---

## 1. Project Goal & Target Architecture

Build and iteratively refine a fast, zero-backend browser visualizer driven by a **composed parametric estate schema (`src/data/estate.json` + `src/data/composeEstate.js` + `src/data/houses/{135,1a,1b,1c}.json`)** so that every view mode stays 100% synchronized:

* **Unit Switcher (`135` · `1a` · `1b` · `1c` · `All`)**: Focus on any individual unit or view the full connected row simultaneously.
* **`Plan`**: Interactive pan/zoom 2D CAD SVG blueprint (solid exterior walls, interior partitions, door swing arcs, stair arrows, toggleable furniture, metric dimensions, room codes, scale bar, North arrow).
* **`3D`**: Dollhouse cutaway perspective (ceilings hidden by default, toggleable `Both/All floors`, `Ceilings`, `Furniture`, and time-of-day sun lighting).
* **`Interior`**: Eye-level 360° look-around inside every room with ceilings enabled, room preset selector, and interior practical lighting.
* **`Walk`**: First-person `WASD` + drag-to-look + mobile virtual joystick walkthrough with live 2D wall-sliding collision and automatic doorway passage that updates whenever walls/openings are edited.
* **`Exterior`**: Full brick townhouse row shell, street-level front entrances (`135`, `1b`, `1a`, `1c`), neighboring silhouettes, rear sunroom/terrace (`1.08` & `3.08`), and exterior camera presets.
* **`Renovate / Edit` Studio**: Click any wall in `Plan` or `3D` to highlight it, slide it perpendicularly, edit coordinates/thickness, toggle removed/restored state, change Side A/B finishes, add/edit/delete doors, windows, or open passages, adjust per-unit ceiling heights dynamically across active unit floors (`-1F`–`3F`), and import/export validated JSON snapshots.
* **`Current` vs `Desired` Preset Switcher**: One-click top-bar toggle switching between the house's **Current Reality** and **Desired Renovation** states (starting with `1b` `1.04 Bathroom` and `1.07` 2F Hallway) without mutating the structural baseline.

### Technical Standards
* **Stack**: Vite + vanilla ES modules + `three` (`OrbitControls`, `EffectComposer`), zero external CDN dependencies.
* **Modular Structure**:
  * `src/data/estate.json` — manifest of all 4 townhouse units (`135`, `1a`, `1b`, `1c`), world `(X, Z)` offsets, and exterior camera presets.
  * `src/data/composeEstate.js` — composes `estate.json` and `src/data/houses/{135,1a,1b,1c}.json` into a single runtime world object while preserving per-unit `unitElevation`, `unitCeilingHeight`, `bounds`, and `unitsMeta`.
  * `src/data/houses/{135,1a,1b,1c}.json` — per-unit parametric definitions (floors, rooms, walls, openings, stairs, fixtures, `planOverlays`, `cameraPresets`, and `renovationPresets`).
  * `src/materials/proceduralMaterials.js` — cached `THREE.CanvasTexture` PBR generators (dark laminate, oak laminate, ribbed beige carpet, terracotta tile, cream marbled tile + floral border, large-format concrete tile, dark charcoal floor tile, navy vertical paneling, white plaster, Dutch red/brown brick, etc.).
  * `src/scene/wallBuilder.js` — **dual half-thickness `THREE.ExtrudeGeometry` slabs** per wall so `sideA` and `sideB` render distinct room finishes with zero z-fighting, plus crisp doorway/window frames and casings.
  * `src/scene/buildHouse.js` — layered `THREE.Group` hierarchy per floor (`floors`, `walls`, `ceilings`, `fixtures`, `furniture`, `lights`) using per-unit `resolveUnitElevation` and `resolveUnitCeilingHeight`.
  * `src/plan/svgRenderer.js` — parametric 2D SVG blueprint renderer with fast `computePlanViewBox` / `updatePlanViewBox` pan/zoom updates.
  * `src/walk/collision.js` — 2D bounding-segment wall-sliding collision rebuilt dynamically on edit, with independent `lookPointerId` and `joyPointerId` multi-touch tracking.
  * `src/editor/renovationStudio.js` — interactive selection, wall manipulation, per-unit floor ceiling heights, `current`/`desired` opening override isolation, undo/redo, JSON export/import.
  * `src/utils/houseValidation.js` — prototype-pollution-safe JSON parser (`parseSafeJson`, `assertNoDangerousKeys`), snapshot schema/bounds validator (`validateHouseSnapshot`), and HTML escaping (`escapeHtml`).
* **Mobile Support**: Responsive HUD + touch orbit/pinch zoom + touch virtual joystick in `Walk` mode so the deployed app works smoothly on mobile browsers (e.g., iPhone).

---

## 2. Coordinate System & Global Proportions

All coordinates are metric (`meters`), right-handed Three.js space (`1b` sits at world origin `X = 0..6.20 m, Z = 0..6.40 m`):
* **`X` axis (West -> East)**: `0.00 m` (West exterior street/window wall) to `6.20 m` (East exterior rear/terrace wall).
* **`Z` axis (North -> South)**: `1c` occupies `Z = -12.00 m .. -3.20 m` (offset `[0, -12]`), `1b` occupies `Z = 0.00 m .. 6.40 m` (offset `[0, 0]`), `1a` occupies `Z = 6.40 m .. 17.90 m` (offset `[0, 6.4]`), and `135` spans underneath from `Z = -12.00 m .. 17.90 m` (offset `[0, 0]`).
* **`Y` axis (Elevation & Clear Ceiling Heights)**: Each unit defines its own floor elevations and clear ceiling heights in `src/data/houses/*.json`. Shared floors in the composed runtime (`composeEstate`) store the tallest `ceilingHeight` on the floor while preserving per-unit `unitElevation` and `unitCeilingHeight` on rooms, walls, fixtures, and roof caps.

### Units Overview (`src/data/estate.json`)

| Unit ID | Label | Role | Offset `(X, Z)` | Footprint (`W × D`) | Floors | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `135` | `135` | Store (0F under 1a, 1b, 3.08 & 1c) | `[0, 0]` | `6.20 m × 29.90 m` (`Z: -12.00..17.90`) | `-1F`, `0F` | `schematic` |
| `1a` | `1a` | House above 135 (1F/2F · 2.02–2.09) | `[0, 6.4]` | `6.20 m × 11.50 m` | `1F`, `2F`, `3F` | `schematic` |
| `1b` | `1b` | Main House (between 1a & 1c) | `[0, 0]` | `6.20 m × 6.40 m` (`+1.80 m` N bar) | `0F`, `1F`, `2F` | `modeled` |
| `1c` | `1c` | North House (1F/2F · 3.01–3.08) | `[0, -12]` | `6.20 m × 8.80 m` | `1F`, `2F` | `modeled` |

### Unit Floor Elevations & Clear Ceiling Heights (`src/data/houses/*.json`)

| Unit | Floor | Label | Elevation (`m`) | Clear Ceiling Height (`m`) | Slab (`m`) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `135` | `-1F` | `−1F Cellar` | `-2.40` | `2.20` | `0.20` |
| `135` | `0F` | `0F Store` | `0.00` | `2.70` | `0.20` |
| `1b` | `0F` | `0F Entry` | `0.00` | `2.42` | `0.20` |
| `1b` | `1F` | `1st Floor` | `2.56` | `2.75` | `0.20` |
| `1b` | `2F` | `2nd Floor` | `5.51` | `2.15` | `0.20` |
| `1a` | `1F` | `1st Floor` | `2.74` | `2.75` | `0.20` |
| `1a` | `2F` | `2nd Floor` | `5.69` | `1.52` | `0.20` |
| `1a` | `3F` | `3F Attic` | `7.41` | `2.10` | `0.18` |
| `1c` | `1F` | `1st Floor` | `2.90` | `2.75` | `0.20` |
| `1c` | `2F` | `2nd Floor` | `5.85` | `1.72` | `0.20` |

---

## 3. Source-of-Truth Hierarchy (CRITICAL)

Follow this strict precedence order whenever reconciling details:

1. **Current-State Photos & Stripped Room Photos** (`reference/current/`) are the **ground truth** for actual room finishes, door positions, stair railings, and fixtures.
2. **Official Floor Plans** (`reference/plans/IMG_5191` for 1F, `reference/plans/IMG_5190` for 2F) govern the overall footprint, room numbering (`1.02`–`1.10`), and structural load-bearing alignment — **EXCEPT where older blueprint details differ from reality**:
   * The blueprint omits the **Ground Entry (`0F`) street-level vestibule and straight staircase** rising up to the **flush white door on the North wall of `1.02` (directly opposite `1.03 Toilet`)**.
   * The blueprint omits the **enclosed raised Bar Lounge** accessed via 2 dark steps at the North end of `1.05`.
3. **Desired-State Photos** (`reference/desired/`) represent **renovation targets ONLY** and MUST NOT be mixed into the `current` preset:
   * `IMG_5159` & `IMG_5165` = **DESIRED** `1.04 Bathroom` (NOT current).
   * `IMG_5374` = **DESIRED** `1.07` 2F Hallway (NOT current).

---

## 4. Exhaustive Room-by-Room Specification

### Level `0F` — Ground Entry (`y = 0.00 m`, clear ceiling `2.42 m`)
* **`1.01` Street Entrance Vestibule & Entry Stair (`verkeers.r.`)**:
  * Street-level front door (`ENTREE`) on the **West exterior wall (left street side, NW corner)** with overhead transom glass panel, dark/green entryway mat, and `meterkast` (`MK`) utility cupboard on the North wall.
  * Steep, straight carpeted staircase climbing **West → East** along the North edge of the building up to `1F`, terminating behind the flush white door on the North side of `1.02` Hallway.

### Level `1F` — First Floor (`y = 2.56 m`, clear ceiling `2.75 m`)
* **`1.02` Hallway (`verkeersruimte`)** — Center core:
  * **Floor**: Older beige/terracotta-toned hallway vinyl/carpet with dark rectangular runner mat.
  * **North-West**: Steep curved/winder carpeted staircase climbing UP to `1.07` (2nd floor) aligned cleanly with the North jamb of the `1.05` doorway (`z = 1.42 m`), with white-painted newel post, sloped handrail, and solid white cheek panel meeting the diagonal street-stair door frame at `z = 1.18 m`.
  * **North-East (slightly diagonal, opposite `1.03 Toilet`)**: Flush white door (handle on left/West side) running diagonally from `(x = 3.04, z = 1.18 m)` at the stair cheek panel to `(x = 4.20, z = 1.50 m)` flush against the `1.04` Bathroom door corner, opening onto the stairs going DOWN to the `0F` West street door, with plastered bulkhead above.
  * **East wall (tightly sandwiched between `z = 1.48 m` street-stair door and `z = 2.46 m` toilet door)**: Door into `1.04` Bathroom (`z = 1.54–2.38 m`) featuring a large frosted/textured upper glass pane, solid lower panel, and a tall **2-door white overhead cupboard (`bovenkast`)** running up to the ceiling.
  * **South wall (`z = 2.46 m`)**: Solid white door into `1.03` Toilet immediately adjacent to the right jamb of the `1.04` Bathroom door.
  * **West wall**: White interior door with lower cat flap into `1.05` Living Room (`z = 1.50–2.36 m`, swinging open into `1.05`), directly facing the frosted `1.04` Bathroom door and revealing the `1F→2F` stair foot right behind it.
  * **South-West corner niche** (`z = 2.46–3.18 m`, recessed between `1.03` and the `1.05` doorway): White 4-cubby shelf with woven wicker baskets and an ornate gold-framed rectangular mirror above it.
  * **Blueprint markers**: Ceiling smoke detector, `vluchtafstand: 15m`.
* **`1.03` Toilet (`toiletruimte`)** — Compact WC South of `1.02`:
  * Entered from `1.02` South wall.
  * Shares East wall with `1.04` Bathroom, including a **small high frosted interior window** near the ceiling connecting `1.03` and `1.04`.
* **`1.04` Bathroom (`badruimte`)** — East side of `1F`:
  * **`current` Preset (Reality)**:
    * **Finishes**: Cream/beige marbled square wall tiles with a horizontal decorative floral/diamond border strip at eye level; warm terracotta square floor tiles; white ceiling with 3 small recessed spotlights above the tub.
    * **North wall**: Full-width built-in white bathtub with tiled front apron and wall-mounted chrome thermostatic mixer + handheld shower.
    * **East wall**: White vertical ladder towel radiator near the tub, framed print + chrome towel ring, beech-wood vanity cabinet with integrated white sink, mirror with beech 4-spotlight canopy above, and right-side beech drawers/shelves.
    * **South-East corner**: Quarter-round curved glass corner shower enclosure with white frame and white shower tray.
    * **South-West corner**: Utility/pipe alcove containing the **CV boiler (`CV`)** behind a hanging printed fabric curtain.
    * **West wall**: Frosted-glass door to `1.02`, slatted bamboo towel shelf, tall beech glass-door cabinet, and small high frosted window above the cabinet into `1.03`.
  * **`desired` Preset (Renovation Target)**:
    * **Finishes**: Large-format warm grey concrete wall tiles, dark charcoal-grey floor tiles, smooth white ceiling with 3 recessed warm spotlights.
    * **East wall (center)**: Floating 2-drawer oak vanity with white rectangular sink & chrome tap, rectangular backlit LED mirror (vertical light bars left & right) directly opposite the West entrance door.
    * **Walk-in Shower (South end)**: Full-height concrete-tiled shower partition wall running East–West from the East wall with white vertical ladder towel radiator mounted on the North (vanity-facing) side; open walk-in shower recess on the South side with brushed/chrome rain showerhead + handheld wand mounted on the East wall and linear stainless floor drain.
    * **Laundry & Storage (North wall)**: Stacked white front-loading washer & dryer in NE corner facing South; oak open-shelf base cabinet and matching wall-mounted 2-door oak upper cabinet along North wall; small high exterior window above upper cabinet on North wall (Desired preset only — no exterior window in Current).
    * **Entrance wall (West)**: Solid white interior door (replacing frosted glass door) with small high rectangular frosted interior window beside it toward `1.03`.
* **`1.05` Living Room (`verblijfsruimte`)** — L-shaped West & South bay:
  * **Floor**: Dark espresso/charcoal wood laminate flooring.
  * **West exterior wall**: 4 tall windows fitted with **black Venetian blinds**, continuous white windowsill/radiator boxing running the full length, and vertical white heating pipes between window bays.
  * **Center core South face (`z = 4.25 m`)**: Built-in full-height rectangular recessed alcove/niche (`x = 2.48–3.25 m`, recessed North to `z = 3.88 m`) housing the wine fridge, with flush left/right wall piers meeting the kitchen wall at a 90° corner.
  * **Lighting**: White ceiling fan with central globe light in the South living bay; 3-spot linear ceiling light toward the North window corridor.
  * **South-East wall (`x = 3.80 m`)**: Centered 8-pane white-framed French glass door (`z = 4.83–5.69 m`) opening into `1.06` Kitchen, flanked by wine rack on the North side and tall glass display cabinet on the South side.
  * **South wall (`z = 6.31 m`)**: Recessed white closet/door alcove with raised step near the SE corner.
  * **North end of West passage**: Doorway with **2 dark steps going up** (door includes a lower cat flap) leading into the enclosed raised **North Bar Lounge**.
* **`1.06` Kitchen** — South-East corner of `1F`:
  * Accessed through the centered 8-pane French glass door from `1.05`.
  * Extends all the way back to the East exterior wall (`x = 3.80–6.02 m`, `z = 4.10–6.22 m`) with continuous dark kitchen tile flooring, white ceramic tiled walls (no exterior window), and kitchen counters/upper cabinets (`CV` boiler is in `1.04` Bathroom SW corner).

### Level `2F` — Second Floor (`y = 5.51 m`, clear ceiling `2.15 m`)
* **`1.07` 2F Hallway (`verkeersruimte`)** — Center landing with South-East corridor jog:
  * **Stairwell (North)**: Open stair arrival guarded by a white-painted newel post and turned-spindle balustrade (cat bed placed beside the post).
  * **East wall**: Opening into `1.08` Sunroom covered by a **black hanging string curtain** with **2 steps** leading up to the sill.
  * **West wall**: Upright white refrigerator standing against the West wall in front of the `1.10` bedroom door.
  * **South end**: Stepped layout (`IMG_107_hallway_south_jog.jpg`, `IMG_5369.jpg`) — SW door into `1.10` Home Office at `z = 3.45 m`, while the SE side of the hallway (`x = 3.08–4.20 m`) extends ~0.86 m further South to `z = 4.31 m`, terminating at the flush white door into `1.09` Loft Room (with small round vent above the header).
  * **`current` Preset**: Ribbed beige carpet flooring and 2 rustic raw-wood steps up to `1.08`.
  * **`desired` Preset**: Dark wood laminate flooring, clean oak stair treads with white risers, and crisp white door/alcove trim.
* **`1.08` Sunroom / Rooftop Terrace (`buitenruimte`)** — North-East `2F` (above `1.04`):
  * Enclosed rooftop sunroom/terrace (`bestaande vloerafsch.` / `bestaande vloerscheiding`) extending down to `z = 4.31 m` against `1.09`'s North window wall, with timber pergola/roof framing, L-shaped lounge sofa, and Lay-Z-Spa hot tub (toggleable with `Furniture`).
* **`1.09` Loft-Hatch Room (`verblijfsruimte`)** — South-East `2F` (~3.00 m long × ~1.90 m wide × 2.15 m tall):
  * **Floor**: Warm oak wood laminate.
  * **Walls**: White plastered walls with structural vertical column in SE corner; fire-rated West partition (`60min WBDBO`).
  * **Ceiling**: White paneled ceiling (2.15 m clear height) with centered square **loft hatch (`dakl.`)** and pull-down loft ladder.
  * **North wall**: Large 4-pane white-framed window with natural oak windowsill looking out into `1.08` Sunroom.
* **`1.10` Bedroom & Home Office (`verblijfsruimte`, `vluchtafstand: 18m`)** — L-shaped West & South-West `2F`:
  * **North-West Wing (Bedroom)**: Warm oak laminate floor; **deep navy-blue vertical-paneled North accent wall**; matching **navy-blue interior door** on East wall; double casement white window on West wall; exposed white-painted transverse ceiling beams with central round flush ceiling light.
  * **Interior Partition / Alcove Wall Block (between Bedroom & Home Office)**: Protruding rectangular white-plastered interior wall enclosure at the SW corner of `1.07` (`x ≈ 1.30–2.25 m`, `z ≈ 3.35–4.12 m`), forming a partial dividing wall South of the bedroom navy door (leaving an open passage along the West window wall into the Home Office) and a recessed entryway alcove on the West side of the Home Office navy door (`IMG_110_bedroom_partition_wall.jpg`, `IMG_110_office_door_alcove.jpg`, `IMG_5190.jpg`).
  * **South-West Wing (Home Office)**: Warm oak laminate floor; **deep navy-blue South accent wall**; white plastered East `1.09` WBDBO wall with SE corner structural column (3-gang wall outlet at floor level) and white light switch next to the recessed dark navy door; distinctive **white coffered/grid beamed ceiling** with central flush round ceiling light.

---

## 5. Security Guards, CSP & Reference Photo Privacy

1. **JSON & Prototype-Pollution Guards (`src/utils/houseValidation.js`)**:
   * `parseSafeJson(text)` parses imported JSON with a reviver that rejects `__proto__`, `constructor`, and `prototype` keys.
   * `assertNoDangerousKeys(node, depth)` recursively verifies already-parsed snapshots contain no dangerous keys and enforces a max nesting depth of `25`.
   * `validateHouseSnapshot(parsed)` enforces `MAX_IMPORT_BYTES` (5 MB), strict array/count `LIMITS` (`floors <= 20`, `walls <= 1000`, `stairs <= 100`, `fixtures <= 1500`, etc.), finite coordinate/dimension bounds, valid floor/opening/niche/stair/preset types, and rejects invalid `cameraPresets` or `exteriorPresets`.
2. **HTML & SVG Injection Guards**:
   * `escapeHtml(str)` (`src/utils/houseValidation.js`) escapes `& < > " '` before any dynamic DOM/HTML interpolation.
   * `escapeXml(str)` and allowlists `sanitizeSvgPaint`, `sanitizeSvgDash`, `sanitizeSvgAnchor` (`src/plan/svgRenderer.js`) strip `url(...)` paint-server references and unsafe attributes from SVG blueprint output.
   * `normalizeMaterialKey` (`src/materials/proceduralMaterials.js`) uses a `null`-prototype alias map (`Object.create(null)`) and a bounded fallback cache key.
3. **Content Security Policy & Security Headers (`vercel.json` & `vite.config.js`)**:
   * `PRODUCTION_CSP` (injected via `<meta http-equiv="Content-Security-Policy">` on `vite build`, set as HTTP header in `vite preview` and `vercel.json`): `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'` (plus `frame-ancestors 'none'` and `upgrade-insecure-requests` in HTTP headers).
   * Security response headers: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`, and HSTS (`vercel.json`).
4. **Strict Dev-Only `reference/` Privacy Policy**:
   * `reference/` holds private local blueprints and interior photos and is excluded from Git via `.gitignore`.
   * `vite.config.js` sets `server.fs.strict: true` and `server.fs.deny` for `reference/**`, `legacy/**`, `.env*`, `*.{crt,pem}`, and `.git/**`.
   * `reference/` MUST NEVER be copied into `dist/`, served in `vite build` or `vite preview`, or deployed to production.

---

## 6. Antigravity Agent Operating Rules

1. **Visual Verification Loop**: After any geometry, material, lighting, or camera change, start/reload the local Vite dev server (`npm run dev`), open the app in the integrated browser, verify **zero console errors**, and visually inspect screenshots across `Plan`, `3D`, `Interior`, and `Walk` modes.
2. **Photo-Matching Protocol**: When the user tags a reference photo (e.g., `@reference/current/IMG_5237.jpg`), navigate the `Interior` camera to the matching room/angle, capture a screenshot, compare geometry/finishes side-by-side, and iterate until proportions and finishes align closely.
3. **Zero Regressions**: Never hardcode room geometry inside render functions — keep all wall/opening/preset changes inside `src/data/estate.json` and `src/data/houses/*.json` so 2D Plan, 3D meshes, and Walk collision always stay in sync.
4. **Git Hygiene**: Keep commits scoped per room or feature (e.g., `feat: calibrate 1.02 hallway stairs and street-door entry`), and preserve LF line endings. Always run `git add`, `git commit`, and `git push` as **separate single commands** (never chained with `;` or `if ($?)`) so Antigravity's Command Allowlist prefix-matching works without re-prompting.
