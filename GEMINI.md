# Dutch Bovenwoning — Architectural Visualizer & Renovation Studio

This workspace contains an interactive 3D/2D architectural visualizer and live renovation planner for a 3-level Dutch bovenwoning (Ground Entry `0F`, 1st Floor `1F`, 2nd Floor `2F`).

---

## 1. Project Goal & Target Architecture

Build and iteratively refine a fast, zero-backend browser visualizer driven by a **single parametric house schema (`src/data/houseData.json`)** so that every view mode stays 100% synchronized:

* **`Plan`**: Interactive pan/zoom 2D CAD SVG blueprint (solid exterior walls, interior partitions, door swing arcs, stair arrows, toggleable furniture, metric dimensions, room codes, scale bar, North arrow).
* **`3D`**: Dollhouse cutaway perspective (ceilings hidden by default, toggleable `Both/All floors`, `Ceilings`, `Furniture`, and time-of-day sun lighting).
* **`Interior`**: Eye-level 360° look-around inside every room with ceilings enabled, room preset selector, and interior practical lighting.
* **`Walk`**: First-person `WASD` + drag-to-look + mobile virtual joystick walkthrough with live 2D wall-sliding collision and automatic doorway passage that updates whenever walls/openings are edited.
* **`Exterior`**: Full brick townhouse shell, street-level front entrance, neighboring silhouettes, rear sunroom/pergola, and exterior camera presets.
* **`Renovate / Edit` Studio**: Click any wall in `Plan` or `3D` to highlight it, slide it perpendicularly, edit coordinates/thickness, toggle removed/restored state, change Side A/B finishes, add/edit/delete doors, windows, or open passages, adjust ceiling heights per floor, and import/export JSON snapshots.
* **`Current` vs `Desired` Preset Switcher**: One-click top-bar toggle switching between the house's **Current Reality** and **Desired Renovation** states (starting with `1.04 Bathroom` and `1.07` 2F Hallway) without mutating the structural baseline.

### Technical Standards
* **Stack**: Vite + vanilla ES modules + `three` (`OrbitControls`), zero fragile CDN dependencies.
* **Modular Structure**:
  * `src/data/houseData.json` — single source of truth for floors, rooms, walls, openings, stairs, camera presets, and `current` / `desired` overrides.
  * `src/materials/proceduralMaterials.js` — cached `THREE.CanvasTexture` PBR generators (dark laminate, oak laminate, ribbed beige carpet, terracotta tile, cream marbled tile + floral border, large-format concrete tile, dark charcoal floor tile, navy vertical paneling, white plaster, Dutch red brick).
  * `src/scene/wallBuilder.js` — **dual half-thickness `THREE.ExtrudeGeometry` slabs** per wall so `sideA` and `sideB` render distinct room finishes with zero z-fighting, plus crisp doorway/window frames and casings.
  * `src/scene/buildHouse.js` — layered `THREE.Group` hierarchy per floor (`floors`, `walls`, `ceilings`, `fixtures`, `furniture`, `lights`).
  * `src/plan/svgRenderer.js` — parametric 2D SVG blueprint renderer.
  * `src/walk/collision.js` — 2D bounding-segment wall-sliding collision rebuilt dynamically on edit.
  * `src/editor/renovationStudio.js` — interactive selection, wall manipulation, undo/redo, JSON export/import.
* **Mobile Support**: Responsive HUD + touch orbit/pinch zoom + touch virtual joystick in `Walk` mode so the deployed app works smoothly on mobile browsers (e.g., iPhone).

---

## 2. Coordinate System & Global Proportions

All coordinates are metric (`meters`), right-handed Three.js space:
* **`X` axis (West -> East)**: `0.00 m` (West exterior street/window wall) to `6.20 m` (East exterior rear/terrace wall).
* **`Z` axis (North -> South)**: `0.00 m` (North top of blueprint) to `6.40 m` (South bottom of blueprint).
* **`Y` axis (Elevation)**:
  * **`0F` Ground Entry Vestibule**: `y = 0.00 m`, clear ceiling height `2.70 m` (slab `0.20 m`).
  * **`1F` First Floor**: `y = 2.90 m`, clear ceiling height `2.75 m` (slab `0.20 m`).
  * **`2F` Second Floor**: `y = 5.85 m`, clear ceiling height `2.15 m`.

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

### Level `0F` — Ground Entry (`y = 0.00 m`)
* **`1.01` Street Entrance Vestibule & Entry Stair (`verkeers.r.`)**:
  * Street-level front door (`ENTREE`) on the **West exterior wall (left street side, NW corner)** with overhead transom glass panel, dark/green entryway mat, and `meterkast` (`MK`) utility cupboard on the North wall.
  * Steep, straight carpeted staircase climbing **West → East** along the North edge of the building up to `1F`, terminating behind the flush white door on the North side of `1.02` Hallway.

### Level `1F` — First Floor (`y = 2.90 m`)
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

### Level `2F` — Second Floor (`y = 5.85 m`)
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

## 5. Antigravity Agent Operating Rules

1. **Visual Verification Loop**: After any geometry, material, lighting, or camera change, start/reload the local Vite dev server (`npm run dev`), open the app in the integrated browser, verify **zero console errors**, and visually inspect screenshots across `Plan`, `3D`, `Interior`, and `Walk` modes.
2. **Photo-Matching Protocol**: When the user tags a reference photo (e.g., `@reference/current/IMG_5237.jpg`), navigate the `Interior` camera to the matching room/angle, capture a screenshot, compare geometry/finishes side-by-side, and iterate until proportions and finishes align closely.
3. **Zero Regressions**: Never hardcode room geometry inside render functions — keep all wall/opening/preset changes inside `src/data/houseData.json` so 2D Plan, 3D meshes, and Walk collision always stay in sync.
4. **Git Hygiene**: Keep commits scoped per room or feature (e.g., `feat: calibrate 1.02 hallway stairs and street-door entry`), and preserve LF line endings. Always run `git add`, `git commit`, and `git push` as **separate single commands** (never chained with `;` or `if ($?)`) so Antigravity's Command Allowlist prefix-matching works without re-prompting.
