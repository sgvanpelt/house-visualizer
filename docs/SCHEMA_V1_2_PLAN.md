# Schema v1.2.0 Design Plan — Single Source of Truth for Stairs, Fixtures, Exterior & 2D Overlays

**Status:** Proposed (awaiting user approval)  
**Target Bump:** `src/data/houseData.json` `schemaVersion: "1.1.0"` → `"1.2.0"`  
**Constraint:** Design only — no application files modified until approved.

---

## 1. Goals & Non-Goals

### Goals
- Eliminate coordinate and preset drift between [buildHouse.js](file:///c:/Users/sgvan/Desktop/Projects/house-visualizer-complete-antigravity-kit/house-visualizer/src/scene/buildHouse.js) (3D) and [svgRenderer.js](file:///c:/Users/sgvan/Desktop/Projects/house-visualizer-complete-antigravity-kit/house-visualizer/src/plan/svgRenderer.js) (2D) by moving **stairs, room fixtures/furniture, exterior landscaping/roof caps, and 2D schematic overlays** into [houseData.json](file:///c:/Users/sgvan/Desktop/Projects/house-visualizer-complete-antigravity-kit/house-visualizer/src/data/houseData.json).
- Preserve all existing runtime contracts: `buildHouseScene()` return shape, `wallId` on `userData`/`data-wall-id`, `MATERIAL_OPTIONS`, `resolveWallMaterials()`, `WalkController`, `RenovationStudio`, and `disposeGroupResources()`.
- Keep `current` vs. `desired` strictly separated per [GEMINI.md](file:///c:/Users/sgvan/Desktop/Projects/house-visualizer-complete-antigravity-kit/house-visualizer/GEMINI.md) using a single uniform `presetOnly` / `materialByPreset` convention.

### Non-Goals
- Do **not** encode low-level procedural sub-geometry (curved faucet `TubeGeometry`, plant leaf curves, fruit spheres, bottle silhouettes, tree bark/canopy puff offsets) in JSON; JSON holds placement, dimensions, rotation, materials, and high-level `params`.
- Do **not** add renovation editor CRUD UI for fixtures/stairs/exterior in this milestone (wall/opening/ceiling editing in `RenovationStudio` stays unchanged).
- Do **not** refactor `src/main.js` or `src/scene/wallBuilder.js`.

---

## 2. Existing Drift Found (1.1.0 Baseline)

| Area | `houseData.json` (1.1.0) | `buildHouse.js` (3D) | `svgRenderer.js` (2D) |
| --- | --- | --- | --- |
| `stair_0f_to_1f` width | `0.86 m` (`z = 0.70`) | `0.86 m` | `0.92 m` (`z = 0.24..1.16`) |
| `stair_1f_to_2f` step count | `13` | `14` on 1F; `rise2Down` uses `/ 13` on 2F | 7 lower + 3 winder lines on 1F; 8 down lines on 2F |
| `1.04` current fixtures | Listed in `roomOverrides['1.04'].fixtures[]` | Tub, radiator, vanity, shower, CV, curtain, cabinet, shelf | Omits radiator, curtain, cabinet, shelf |
| `1.05` current wine rack | Not listed | `[3.58, 4.54]`, `0.30 × 0.42` | Missing in 2D |
| `1.06` desired bar stools / South run | Not listed | Stools `x = 3.60`; counter `4.94, w = 1.18` | Stools `x = 3.58`; counter `x = 4.37..5.41 (w = 1.04)` |
| `1.07` fridge & sunroom steps | `roomOverrides['1.07']` | Fridge `[2.48, 2.74]` `0.58 × 0.60`; steps `x = 3.71..4.16` | Fridge `[2.50, 2.73]` `0.56 × 0.58`; steps `x = 3.72..4.18` |
| `1.10` alcove infill block | Walls `w_2f_110_alcove_*` | `0.81 × 0.73` centered `[1.725, 3.735]` | `0.85 × 0.77` (`x = 1.30..2.15, z = 3.35..4.12`) |
| Duplicate opening/fixture refs | `high_exterior_window_left`, `black_string_curtain` listed in `roomOverrides` | Actually built by `wallBuilder.js` via `win_104_north_desired` & `open_107_108` | `open_bar_terrace` dashed PVC line duplicated at `svgRenderer.js:190` |

v1.2.0 resolves all of the above by adopting 3D geometry coordinates as canonical (with intentional 2D visual pad/inset only when explicitly annotated via `plan.pos`/`plan.size`).

---

## 3. Schema v1.2.0 Specification

Top-level keys after migration:

```json
{
  "schemaVersion": "1.2.0",
  "name": "Dutch Bovenwoning",
  "activePreset": "current",
  "units": "meters",
  "footprint": { "width": 6.2, "depth": 6.4, "northBarExtensionDepth": 1.8 },
  "floors": [ "...existing + optional planFill, hasCeilingSlab, ceilingLight" ],
  "walls": [ "...unchanged" ],
  "stairs": [ "...upgraded (inter-floor + threshold steps)" ],
  "fixtures": [ "...NEW: all room fixtures, built-ins, furniture, ceiling beams/fans" ],
  "planOverlays": { "0F": {}, "1F": {}, "2F": {} },
  "exterior": { "...NEW: roofCaps, ground, street, neighbors, foundation, courtyard, planters, trees, bollards, sconces" },
  "renovationPresets": { "...roomOverrides retains material/doorStyle overrides; fixtures[] deprecated (see §6)" },
  "cameraPresets": [ "...unchanged" ],
  "exteriorPresets": [ "...unchanged" ]
}
```

### Preset Filtering Rule
Any object in `stairs`, `fixtures`, `planOverlays[fid].*`, or `exterior.*` may include:
- `presetOnly?: "current" | "desired"` — omitted means active in both presets.
- `materialByPreset?: { current: string, desired: string }` — optional preset-keyed material override (falls back to `material`).

**Coordinate conventions (unchanged):**
- Metric right-handed space: `X` West→East (`0..6.20 m`), `Z` North→South (`0..6.40 m`), `Y` up.
- `pos: [x, z]` in meters.
- `size: [w, h, d]` in meters (`X`, `Y`, `Z` before `rotY`).
- `anchorY?: "floor" | "ceiling"` (default `"floor"`):
  - `"floor"` → `yBase = floor.elevation + (room?.floorOffset || 0) + (yOffset || 0)`.
  - `"ceiling"` → `yBase = floor.elevation + floor.ceilingHeight + (yOffset || 0)`.
- `heightMode?: "fixed" | "full_height"` (default `"fixed"`): `"full_height"` stretches `h` to `floor.ceilingHeight - 0.004` so Renovation Studio ceiling edits keep infills/columns/partitions flush.
- `rotY?: number` in radians (default `0`).

---

### 3.1 Minor `floors[].rooms[]` Additions (Optional, Backward-Compatible)

Removes hardcoded room-ID checks in `buildHouse.js:961,973` and `svgRenderer.js:38-42`:

| Field | Type | Default | Purpose |
| --- | --- | --- | --- |
| `planFill` | `string \| { current: string, desired: string }` | `"#faf8f3"` | 2D room polygon/rect fill (`0.01`: `"#f1f5f9"`, `1.04`: `{ current: "#f7efe6", desired: "#e5e7eb" }`, `1.07`: `{ current: "#f6f0e6", desired: "#ece8e2" }`, `1.08`: `"#eef6f0"`). |
| `hasCeilingSlab` | `boolean` | `true` | `false` on `1.05b` (custom canopy/roof) and `1.08` (pergola glass). |
| `ceilingLight` | `{ enabled?: boolean, yOffset?: number, disc?: boolean, intensity?: number, distance?: number, decay?: number }` | `undefined` | Enables practical point light (+ optional ceiling LED disc). Set `disc: false, yOffset: -0.47` (relative to `ceilingHeight`, i.e., `y1 + 2.28`) on `1.05b`; omit on `1.03` and `1.08`. |

---

### 3.2 `stairs`

Supports three `kind` values:
- `"straight"` — straight inter-floor flight (`stair_0f_to_1f`).
- `"quarter_turn_winder"` — multi-run straight + polygonal winder wedges (`stair_1f_to_2f`).
- `"threshold_steps"` — short intra-floor step transitions (`stair_105_to_105b`, `stair_107_to_108`).

```json
"stairs": [
  {
    "id": "stair_0f_to_1f",
    "kind": "straight",
    "type": "straight_steep",
    "fromFloor": "0F",
    "toFloor": "1F",
    "start": { "x": 1.72, "z": 0.7 },
    "end": { "x": 3.92, "z": 0.7 },
    "width": 0.86,
    "steps": 13,
    "treadDepth": 0.19,
    "material": "ribbed_beige_carpet",
    "lowerLanding": {
      "floor": "1F",
      "polygon": [[3.74, 0.2], [4.16, 0.2], [4.16, 1.44], [3.74, 1.33]],
      "thickness": 0.14,
      "material": "ribbed_beige_carpet"
    },
    "topLanding": {
      "floor": "0F",
      "pos": [4.05, 0.7],
      "size": [0.26, 0.12, 0.96],
      "yOffset": -0.06,
      "material": "hallway_vinyl_beige"
    },
    "upperPreview": {
      "floor": "1F",
      "count": 5,
      "startX": 3.65,
      "stepDx": -0.175,
      "z": 0.7,
      "treadDepth": 0.185,
      "width": 0.85,
      "material": "ribbed_beige_carpet",
      "northLedge": { "pos": [3.4, 0.23], "size": [0.72, 0.14, 0.09], "material": "white_plaster" },
      "southLedgePolygon": [[3.04, 1.13], [3.76, 1.13], [3.76, 1.35], [3.04, 1.16]],
      "wellBase": { "pos": [3.19, 0.7], "size": [1.94, 0.08, 1.0], "material": "entry_mat_tile" }
    },
    "plan": {
      "up": {
        "floor": "0F",
        "arrowFrom": [1.75, 0.7],
        "arrowTo": [3.92, 0.7],
        "label": "UP 1F →",
        "labelPos": [2.82, 0.98]
      },
      "down": {
        "floor": "1F",
        "arrowFrom": [3.86, 0.72],
        "arrowTo": [3.08, 0.72],
        "label": "DOWN 0F ←",
        "labelPos": [3.64, 1.06]
      }
    },
    "notes": "Climbs West-to-East from 1.01 street entry up behind flush white diagonal door in 1.02."
  },
  {
    "id": "stair_1f_to_2f",
    "kind": "quarter_turn_winder",
    "type": "curved_winder",
    "fromFloor": "1F",
    "toFloor": "2F",
    "roomId": "1.02",
    "start": { "x": 2.6, "z": 1.42 },
    "end": { "x": 3.15, "z": 0.38 },
    "width": 0.82,
    "steps": 14,
    "material": "ribbed_beige_carpet",
    "materialByPreset": {
      "current": "ribbed_beige_carpet",
      "desired": "dark_wood_laminate"
    },
    "runs": {
      "lowerStraight": {
        "count": 7,
        "x": 2.6,
        "startZ": 1.4,
        "stepDz": -0.12,
        "width": 0.82,
        "treadDepth": 0.13
      },
      "winders": [
        [[3.01, 0.62], [2.19, 0.62], [2.19, 0.34]],
        [[3.01, 0.62], [2.19, 0.34], [2.19, 0.19], [2.6, 0.19]],
        [[3.01, 0.62], [2.6, 0.19], [3.01, 0.19]]
      ],
      "upperStraight": {
        "count": 4,
        "z": 0.6,
        "startX": 3.14,
        "stepDx": 0.26,
        "width": 0.82,
        "treadDepth": 0.27
      }
    },
    "lowerTrim": {
      "newel": { "pos": [3.04, 1.44], "size": [0.08, 1.06, 0.08] },
      "cheekPanel": { "pos": [3.04, 1.31], "size": [0.08, 1.56, 0.26] },
      "handrail": { "pos": [3.04, 1.22], "yOffset": 1.24, "size": [0.05, 0.05, 0.62], "rotX": 0.68 },
      "material": "white_trim"
    },
    "upperWell": {
      "floor": "2F",
      "bounds": { "x1": 2.15, "z1": 0.18, "x2": 4.2, "z2": 1.22 },
      "ceilingLamp": { "pos": [3.25, 1.05], "radius": 0.14, "material": "led_warm" },
      "previewSteps": {
        "count": 7,
        "startX": 3.96,
        "stepDx": -0.22,
        "z": 0.69,
        "treadDepth": 0.24,
        "width": 0.96,
        "material": "ribbed_beige_carpet"
      },
      "northHandrail": { "pos": [3.45, 0.23], "yOffset": 0.18, "size": [1.38, 0.045, 0.05], "rotZ": 0.54, "material": "white_trim" },
      "balustrade": {
        "id": "balustrade_107",
        "x1": 2.52,
        "x2": 3.18,
        "z": 1.22,
        "newelPos": [3.18, 1.22],
        "newelSize": [0.1, 1.04, 0.1],
        "topRailY": 0.92,
        "bottomRailY": 0.04,
        "spindleStartX": 2.62,
        "spindleEndX": 3.08,
        "spindleStep": 0.15,
        "material": "white_trim"
      },
      "wellWallMaterial": "white_plaster",
      "wellBaseMaterial": "entry_mat_tile"
    },
    "plan": {
      "up": {
        "floor": "1F",
        "arrowFrom": [2.6, 1.42],
        "arrowTo": [2.6, 0.36],
        "label": "UP 2F ↑",
        "labelPos": [2.6, 0.3]
      },
      "down": {
        "floor": "2F",
        "arrowFrom": [4.05, 0.7],
        "arrowTo": [2.45, 0.7],
        "label": "DOWN 1F ←",
        "labelPos": [3.25, 1.06]
      }
    }
  },
  {
    "id": "stair_105_to_105b",
    "kind": "threshold_steps",
    "fromFloor": "1F",
    "toFloor": "1F",
    "roomId": "1.05",
    "toRoomId": "1.05b",
    "material": "dark_wood_laminate",
    "stepsList": [
      { "pos": [1.15, 0.34], "size": [0.96, 0.17, 0.28] },
      { "pos": [1.15, 0.14], "size": [0.96, 0.34, 0.26] }
    ]
  },
  {
    "id": "stair_107_to_108",
    "kind": "threshold_steps",
    "fromFloor": "2F",
    "toFloor": "2F",
    "roomId": "1.07",
    "toRoomId": "1.08",
    "materialByPreset": {
      "current": "beech_wood",
      "desired": "clean_oak_white_risers"
    },
    "stepsList": [
      { "pos": [3.88, 2.11], "size": [0.34, 0.16, 1.48], "treadHeight": 0.03 },
      { "pos": [4.04, 2.11], "size": [0.24, 0.32, 1.48], "treadHeight": 0.03 }
    ],
    "plan": {
      "bounds": { "x1": 3.71, "z1": 1.36, "x2": 4.16, "z2": 2.86 },
      "dividerX": 3.95,
      "fill": "#fef3c7",
      "stroke": "#92400e"
    }
  }
]
```

> **Note:** On `stair_107_to_108` when `materialByPreset[preset] === "clean_oak_white_risers"`, `buildHouse.js` builds the riser in `white_trim` (`h - treadHeight`) and a slightly proud `oak_wood` tread cap (`w + 0.02, treadHeight, d + 0.02`), preserving the exact current look while also letting `svgRenderer.js` read `plan.bounds` + `plan.dividerX` from the same entry.  
> **Note:** `stair_1f_to_2f` `upperWell.previewSteps` derives `rise` from `(y2 - y1) / stair.steps` (`14`) — fixing the existing `/ 13` mismatch.

---

### 3.3 `fixtures`

Single flat array of room fixtures, built-ins, structural infills, ceilings/beams, lighting accents, and furniture. Flat array (with `floor` + `roomId`) matches `house.walls` conventions so filtering by floor or room is trivial and Vitest referential checks stay identical to `walls`.

#### Common Fixture Entry Shape
```ts
interface Fixture {
  id: string;                        // unique across entire house
  floor: "0F" | "1F" | "2F";
  roomId: string;                    // must exist in floors[].rooms[].id
  kind: FixtureKind;                 // dispatches to procedural builder in buildHouse.js
  layer: "fixtures" | "furniture" | "ceilings"; // 3D group visibility toggle
  presetOnly?: "current" | "desired";
  pos: [number, number];             // [x, z] meters
  size?: [number, number, number];   // [w, h, d] meters (axis-aligned before rotY)
  yOffset?: number;                  // offset from anchorY (meters, default 0)
  anchorY?: "floor" | "ceiling";     // default "floor"
  heightMode?: "fixed" | "full_height"; // default "fixed"
  rotY?: number;                     // radians (default 0)
  material?: string;                 // proceduralMaterials.js key
  materials?: Record<string, string>;// optional sub-part material map
  params?: Record<string, unknown>;  // kind-specific procedural parameters
  plan?: {
    show?: "furniture" | "always" | "none"; // default: layer === "furniture" ? "furniture" : "none"
    icon?: PlanIconKind;
    pos?: [number, number];          // optional override (defaults to fixture.pos)
    size?: [number, number];         // optional override [w, d] (defaults to [size[0], size[2]])
    radius?: number;
    fill?: string;
    stroke?: string;
    strokeWidth?: number;
    rx?: number;
    dash?: string;
    label?: string;
    labelSize?: number;
  };
}
```

#### Complete `FixtureKind` Inventory (Mapped 1:1 to Current `buildHouse.js`)

| Room | Fixture `id`s | `kind` | `layer` | `presetOnly` | `plan.show` / `plan.icon` |
| --- | --- | --- | --- | --- | --- |
| `0.01` | `mk_cupboard_0f` | `box` | `furniture` | both | `furniture` / `rect` (`label: "MK"`) |
| `0.01` | `entry_mat_0f` | `box` | `fixtures` | both | `furniture` / `rect` |
| `1.02` | `niche_infill_102_current` | `box` (`full_height`) | `fixtures` | `current` | `none` (covered by `planOverlays`) |
| `1.02` | `alcove_pier_102_current` | `box` (`full_height`) | `fixtures` | `current` | `none` |
| `1.02` | `cubby_mirror_102` | `cubby_with_mirror` | `furniture` | `current` | `none` |
| `1.02` | `runner_mat_102` | `box` | `furniture` | `current` | `none` |
| `1.02` | `desired_pier_102` | `box` (`full_height`) | `fixtures` | `desired` | `none` |
| `1.02` | `desired_passage_bridge_102` | `floor_bridge` | `fixtures` | `desired` | `none` (`planOverlays` handles cutout) |
| `1.02` | `desired_passage_header_102` | `passage_header` (`params: { yBottom: 2.04 }`) | `fixtures` | `desired` | `none` |
| `1.02` | `switch_103` | `box` | `fixtures` | both | `none` |
| `1.03` | `infill_103_back` | `box` (`full_height`) | `fixtures` | both | `none` (`planOverlays` draws wall void) |
| `1.03` | `wc_103` | `toilet_wc` | `furniture` | both | `furniture` / `wc` |
| `1.04` | `cv_boiler_104` | `cv_boiler` | `fixtures` | `current` | `furniture` / `rect` (`label: "CV"`) |
| `1.04` | `tub_104` | `built_in_tub` | `fixtures` | `current` | `furniture` / `bathtub` |
| `1.04` | `radiator_ne_104` | `box` | `fixtures` | `current` | `none` |
| `1.04` | `vanity_current_104` | `beech_vanity_canopy` | `furniture` | `current` | `furniture` / `vanity_oval` |
| `1.04` | `shower_se_104` | `quarter_round_shower` | `fixtures` | `current` | `furniture` / `quarter_shower` |
| `1.04` | `curtain_sw_104` | `box` | `furniture` | `current` | `none` |
| `1.04` | `glass_cabinet_west_104` | `box` | `furniture` | `current` | `none` |
| `1.04` | `bamboo_shelf_west_104` | `box` | `furniture` | `current` | `none` |
| `1.04` | `shower_partition_104` | `box` (`full_height`) | `fixtures` | `desired` | `furniture` / `rect` |
| `1.04` | `radiator_partition_104` | `box` | `fixtures` | `desired` | `none` |
| `1.04` | `rain_shower_104` | `rain_shower_drain` | `fixtures` | `desired` | `furniture` / `linear_drain` (`label: "Shower"`) |
| `1.04` | `vanity_desired_104` | `floating_vanity` | `fixtures` | `desired` | `furniture` / `vanity_rect` |
| `1.04` | `led_mirror_104` | `led_mirror` | `fixtures` | `desired` | `none` |
| `1.04` | `washer_dryer_104` | `stacked_washer_dryer` | `furniture` | `desired` | `furniture` / `washer_dryer` (`label: "W/D"`) |
| `1.04` | `oak_cabinet_north_104` | `wall_base_and_upper_cabinet` | `furniture` | `desired` | `furniture` / `rect` |
| `1.05` | `sill_boxing_105`, `heating_pipes_105`, `south_closet_alcove_105` | `box`, `pipe_group`, `closet_alcove` | `fixtures` | both | `none` |
| `1.05` | `alcove_cap_105_current` | `passage_header` (`params: { yBottom: 2.02 }`) | `fixtures` | `current` | `none` |
| `1.05` | `bookcase_north_105`, `wine_fridge_105`, `wine_rack_105`, `display_cabinet_105` | `box` | `furniture` | `current` | `furniture` / `rect` |
| `1.05` | `ceiling_fan_105`, `spot_rail_105` | `ceiling_fan`, `box` (`anchorY: "ceiling"`) | `ceilings` | both | `none` |
| `1.05` | `plant_sw_105`, `art_south_105` | `potted_plant`, `framed_art` | `furniture` | both | `furniture` / `plant`, `none` |
| `1.05b` | `bar_deck_strip`, `bar_pvc_sill`, `bar_clock`, `bar_lamp` | `box`, `box`, `wall_disc`, `wall_disc` | `fixtures` | both | `bar_deck_strip`: `furniture` / `rect` |
| `1.05b` | `bar_canopy_roof` | `bar_roof` (`anchorY: "floor"`, `yOffset: 2.19` above `barY`, i.e., `y1 + 2.53` — flush with `2.55 m` bar walls) | `ceilings` | both | `none` |
| `1.05b` | `bar_drum_table` | `oil_drum_table` | `furniture` | both | `furniture` / `circle` |
| `1.05b` | `bar_stool_1`, `bar_stool_2`, `bar_stool_3` | `bar_stool` | `furniture` | both | `furniture` / `circle` |
| `1.05b` | `bar_wine_fridge_sw`, `bar_sideboard_west`, `bar_shelf_north`, `bar_dartboard`, `bar_scoreboard`, `bar_pa_speaker` | `mini_fridge_stand`, `sideboard_tv_bottles`, `bottle_shelf`, `dartboard`, `box`, `box` | `furniture` | both | `fridge`/`sideboard`: `furniture` / `rounded_rect` |
| `1.06` | `kitchen_east_current` | `base_and_upper_cabinet` | `furniture` | `current` | `furniture` / `rect` |
| `1.06` | `kitchen_peninsula_106` | `kitchen_peninsula` (includes cutting board + fruit bowl) | `furniture` | `desired` | `furniture` / `rect` |
| `1.06` | `kitchen_stool_1`, `kitchen_stool_2` | `bar_stool` | `furniture` | `desired` | `furniture` / `circle` |
| `1.06` | `kitchen_south_run_106` | `kitchen_south_run` (sink, faucet, hob, upper cab + LED `PointLight`, hood) | `furniture` | `desired` | `furniture` / `kitchen_sink_hob` |
| `1.06` | `kitchen_east_wall_106` | `kitchen_tall_wall` (fridge tower, coffee shelf, oven tower) | `furniture` | `desired` | `furniture` / `rect` |
| `1.07` | `cupboard_107` | `hallway_cupboard` (`heightMode: "full_height"`) | `fixtures` | both | `always` / `rect` |
| `1.07` | `cat_bed_107` | `cylinder` | `furniture` | `current` | `none` |
| `1.07` | `fridge_107` | `upright_fridge` | `furniture` | both | `furniture` / `rect` (`label: "Fridge"`) |
| `1.08` | `sunroom_gap_posts`, `sunroom_heater`, `sunroom_sill_shelf` | `sunroom_frame`, `box`, `box` | `fixtures` | both | `none` |
| `1.08` | `sunroom_roof_assembly` | `sunroom_pergola_roof` (`anchorY: "ceiling"`) | `ceilings` | both | `none` |
| `1.08` | `sunroom_plant_1`, `sunroom_plant_2` | `potted_plant` | `furniture` | both | `none` |
| `1.08` | `sunroom_sofa` | `wicker_sofa` | `furniture` | both | `furniture` / `sofa_3seat` |
| `1.08` | `sunroom_clock`, `sunroom_fan`, `sunroom_art` | `wall_disc`, `wall_disc`, `framed_art` | `furniture` | both | `none` |
| `1.08` | `sunroom_armchair` | `accent_armchair` | `furniture` | both | `furniture` / `rounded_rect` |
| `1.08` | `sunroom_spa` | `lay_z_spa` | `furniture` | both | `furniture` / `spa` (`label: "Spa"`) |
| `1.09` | `column_se_109` | `box` (`full_height`) | `fixtures` | both | `none` |
| `1.09` | `loft_hatch_109` | `box` (`anchorY: "ceiling"`) | `ceilings` | both | `always` / `dashed_hatch` (`label: "dakl."`) |
| `1.10a` | `ceiling_beams_110a` | `beam_array` (`anchorY: "ceiling"`) | `ceilings` | both | `none` |
| `1.10a` | `bed_110a` | `modern_bed` | `furniture` | both | `furniture` / `bed` |
| `1.10a` | `side_table_110a` | `table_with_legs` (+ lamp via `desk_lamp_110a`) | `furniture` | both | `furniture` / `rect` |
| `1.10a` | `desk_lamp_110a` | `desk_lamp` | `furniture` | both | `none` |
| `1.10a` | `white_shelf_110a` | `rounded_box` | `furniture` | both | `furniture` / `rect` |
| `1.10a` | `plant_nw_110a` | `potted_plant` | `furniture` | both | `furniture` / `plant` |
| `1.10b` | `ceiling_coffer_110b` | `beam_grid` (`anchorY: "ceiling"`) | `ceilings` | both | `none` |
| `1.10b` | `column_se_110b`, `outlet_se_110b`, `switch_110b` | `box` (`full_height` for column) | `fixtures` | both | `none` |
| `1.10b` | `alcove_infill_110b` | `box` (`full_height`) | `fixtures` | both | `none` (`planOverlays` draws alcove block) |
| `1.10b` | `wardrobe_110b` | `rounded_box` (with contact shadow) | `furniture` | both | `furniture` / `rect` |
| `1.10b` | `desk_110b` | `desk_triple_monitor` (desk + monitors + keyboard) | `furniture` | both | `furniture` / `desk_triple_monitor` |
| `1.10b` | `art_world_map_110b` | `framed_art` | `furniture` | both | `none` |

#### Representative `fixtures` JSON Examples
```json
"fixtures": [
  {
    "id": "mk_cupboard_0f",
    "floor": "0F",
    "roomId": "0.01",
    "kind": "box",
    "layer": "furniture",
    "pos": [0.76, 0.36],
    "size": [0.78, 2.08, 0.34],
    "material": "white_trim",
    "plan": { "show": "furniture", "icon": "rect", "fill": "#fff", "stroke": "#475569", "label": "MK", "labelSize": 8 }
  },
  {
    "id": "wc_103",
    "floor": "1F",
    "roomId": "1.03",
    "kind": "toilet_wc",
    "layer": "furniture",
    "pos": [3.72, 3.22],
    "rotY": 0,
    "plan": { "show": "furniture", "icon": "wc" }
  },
  {
    "id": "tub_104",
    "floor": "1F",
    "roomId": "1.04",
    "kind": "built_in_tub",
    "layer": "fixtures",
    "presetOnly": "current",
    "pos": [5.11, 0.6],
    "size": [1.78, 0.56, 0.82],
    "materials": { "apron": "cream_marble_tile_with_border", "basin": "ceramic_white", "mixer": "chrome" },
    "plan": { "show": "furniture", "icon": "bathtub", "size": [1.72, 0.76], "pos": [5.11, 0.62] }
  },
  {
    "id": "vanity_desired_104",
    "floor": "1F",
    "roomId": "1.04",
    "kind": "floating_vanity",
    "layer": "fixtures",
    "presetOnly": "desired",
    "pos": [5.76, 1.96],
    "size": [0.46, 0.5, 0.92],
    "yOffset": 0.37,
    "materials": { "cabinet": "oak_wood", "counter": "ceramic_white", "towel": "navy_accent_wall", "trim": "dark_metal" },
    "params": { "faucetPos": [5.9, 1.96], "faucetRotY": 3.14159, "faucetHeight": 0.19 },
    "plan": { "show": "furniture", "icon": "vanity_rect", "size": [0.48, 0.92], "fill": "#fef3c7", "stroke": "#92400e" }
  },
  {
    "id": "shower_se_104",
    "floor": "1F",
    "roomId": "1.04",
    "kind": "quarter_round_shower",
    "layer": "fixtures",
    "presetOnly": "current",
    "pos": [5.54, 3.7],
    "size": [0.92, 0.14, 0.92],
    "params": { "arcCenter": [6.0, 4.16], "radius": 0.88, "glassHeight": 1.92 },
    "plan": { "show": "furniture", "icon": "quarter_shower" }
  },
  {
    "id": "sunroom_spa",
    "floor": "2F",
    "roomId": "1.08",
    "kind": "lay_z_spa",
    "layer": "furniture",
    "pos": [5.15, 3.44],
    "params": { "radius": 0.74 },
    "plan": { "show": "furniture", "icon": "spa", "radius": 0.74, "label": "Spa" }
  },
  {
    "id": "bed_110a",
    "floor": "2F",
    "roomId": "1.10a",
    "kind": "modern_bed",
    "layer": "furniture",
    "pos": [1.21, 2.28],
    "size": [0.9, 0.56, 1.94],
    "params": { "headSide": "south", "isSingle": true },
    "plan": { "show": "furniture", "icon": "bed" }
  },
  {
    "id": "loft_hatch_109",
    "floor": "2F",
    "roomId": "1.09",
    "kind": "box",
    "layer": "ceilings",
    "anchorY": "ceiling",
    "yOffset": -0.025,
    "pos": [4.58, 5.25],
    "size": [0.72, 0.04, 0.72],
    "material": "white_trim",
    "plan": { "show": "always", "icon": "dashed_hatch", "label": "dakl.", "stroke": "#475569" }
  }
]
```

> **Note:** `renovationPresets[preset].roomOverrides[roomId].fixtures[]` is superseded by `fixtures[].presetOnly`. Remove `roomOverrides.*.fixtures` during migration (keep `floorMaterial`, `wallMaterial`, `doorStyle` in `roomOverrides` because `wallBuilder.js` and `buildHouse.js` floor slabs still read them!).

---

### 3.4 `planOverlays`

Captures 2D-only schematic infill voids, cutout masks, and floor-level annotations that don't correspond to a single `fixture` or `wall`:

```json
"planOverlays": {
  "0F": {
    "infills": [],
    "annotations": [
      { "id": "ann_entree_0f", "pos": [-0.18, 0.73], "text": "ENTREE →", "anchor": "end", "fontSize": 9, "fill": "#0f172a" }
    ],
    "dashedLines": []
  },
  "1F": {
    "infills": [
      {
        "id": "infill_1f_core_current",
        "presetOnly": "current",
        "shape": "polygon",
        "points": [[2.15,3.18],[3.25,3.18],[3.25,3.56],[4.2,3.56],[4.2,4.25],[3.25,4.25],[3.25,3.88],[2.48,3.88],[2.48,4.25],[2.15,4.25]],
        "fill": "#e2e8f0"
      },
      {
        "id": "cutout_1f_passage_desired",
        "presetOnly": "desired",
        "shape": "rect",
        "bounds": { "x1": 2.48, "z1": 3.18, "x2": 3.25, "z2": 3.88 },
        "fill": "#faf8f3"
      },
      {
        "id": "infill_1f_pier_desired",
        "presetOnly": "desired",
        "shape": "rect",
        "bounds": { "x1": 2.15, "z1": 3.18, "x2": 2.48, "z2": 4.25 },
        "fill": "#e2e8f0"
      },
      {
        "id": "infill_1f_103_back_desired",
        "presetOnly": "desired",
        "shape": "rect",
        "bounds": { "x1": 3.25, "z1": 3.56, "x2": 4.2, "z2": 4.25 },
        "fill": "#e2e8f0"
      }
    ],
    "annotations": [],
    "dashedLines": [
      { "id": "pvc_bar_terrace", "x1": 2.15, "z1": -0.94, "x2": 2.15, "z2": 0.0, "stroke": "#38bdf8", "strokeWidth": 2.5, "dash": "4 3", "show": "furniture" }
    ]
  },
  "2F": {
    "infills": [
      {
        "id": "infill_2f_110_alcove",
        "shape": "rect",
        "bounds": { "x1": 1.3, "z1": 3.35, "x2": 2.15, "z2": 4.12 },
        "fill": "#e2e8f0"
      }
    ],
    "annotations": [],
    "dashedLines": []
  }
}
```

> **Note:** `stair_1f_to_2f.upperWell.balustrade`, `stair_107_to_108.plan`, `cupboard_107.plan`, and `loft_hatch_109.plan` (`dakl.`) are rendered directly from `stairs` and `fixtures` — NOT duplicated inside `planOverlays`.  
> **Note:** `pvc_bar_terrace` can alternatively be rendered automatically in `svgRenderer.js` for any opening with `style === "pvc_strip_curtain"`, removing even that line from `planOverlays`. Let's list that as a clean choice in §7.

---

### 3.5 `exterior` (Landscaping, Roof Caps & Contextual Massing)

Drives both `roof_cap` (mounted inside `houseRoot` so `roofGroup.visible = isExt` is preserved) and `buildExteriorEnvironment()` (mounted inside `exteriorEnvGroup` so `exteriorEnvGroup.visible = isExt || isIntOrWalk` and `disposeGroupResources()` compatibility are preserved).

```json
"exterior": {
  "roofCaps": [
    { "id": "roof_main_west", "floor": "2F", "yOffset": 0.14, "pos": [2.15, 3.2], "size": [4.3, 0.24, 6.42], "material": "roof_dark" },
    { "id": "roof_east_south", "floor": "2F", "yOffset": 0.14, "pos": [5.2, 5.35], "size": [2.02, 0.24, 2.12], "material": "roof_dark" },
    { "id": "roof_bar_lounge", "floor": "1F", "anchorY": "floor", "yOffset": 2.61, "pos": [1.12, -0.76], "size": [2.18, 0.12, 1.8], "material": "roof_dark" }
  ],
  "ground": { "size": [70, 70], "pos": [3.1, 3.2], "y": -0.02, "material": "ground_pavement" },
  "street": [
    { "id": "street_asphalt", "pos": [-4.2, 3.2], "y": 0.0, "size": [5.2, 0.03, 36], "material": "asphalt", "castShadow": false },
    { "id": "street_curb", "pos": [-1.52, 3.2], "y": 0.035, "size": [0.22, 0.11, 36], "material": "large_warm_grey_concrete_tile", "castShadow": false }
  ],
  "neighbors": [
    { "id": "neighbor_south", "pos": [3.1, 9.28], "y": 4.3, "size": [6.2, 8.6, 5.6], "material": "neighbor_ghost" },
    { "id": "neighbor_north", "pos": [3.1, -4.6], "y": 4.3, "size": [6.2, 8.6, 5.6], "material": "neighbor_ghost" }
  ],
  "foundation": [
    { "id": "ground_brick_main", "pos": [3.1, 3.87], "y": 1.44, "size": [6.18, 2.88, 5.06], "material": "dutch_red_brick" },
    { "id": "ground_brick_ne", "pos": [5.24, 0.68], "y": 1.44, "size": [1.9, 2.88, 1.32], "material": "dutch_red_brick" }
  ],
  "spandrelBands": {
    "elevations": [2.798, 5.748],
    "height": 0.192,
    "thickness": 0.194,
    "material": "dutch_red_brick"
  },
  "courtyard": {
    "lawn": { "pos": [9.6, 3.2], "y": -0.005, "size": [4.2, 0.025, 11.4], "material": "bar_turf_green" },
    "steppingStones": { "startX": 7.6, "stepX": 0.85, "count": 4, "z": 2.6, "y": 0.008, "size": [0.62, 0.04, 0.44], "material": "large_warm_grey_concrete_tile" },
    "fence": { "pos": [11.75, 3.2], "y": 0.76, "size": [0.1, 1.55, 11.4], "material": "dark_timber_plank" }
  },
  "planters": [
    { "id": "planter_street", "pos": [-0.45, 3.9], "size": [0.72, 3.4], "boxMaterial": "painted_grey_brick", "soilMaterial": "dark_timber_plank" },
    { "id": "planter_rear", "pos": [6.85, 5.4], "size": [0.9, 1.65], "boxMaterial": "painted_grey_brick", "soilMaterial": "dark_timber_plank" }
  ],
  "trees": [
    { "id": "tree_street_n", "pos": [-2.35, -3.3], "scale": 1.05 },
    { "id": "tree_street_s", "pos": [-1.9, 8.2], "scale": 1.05 },
    { "id": "tree_rear_n", "pos": [10.2, 0.8], "scale": 1.1 },
    { "id": "tree_rear_s", "pos": [10.4, 5.9], "scale": 0.95 }
  ],
  "bollards": [
    { "id": "bollard_entry_n", "pos": [-1.12, 0.12] },
    { "id": "bollard_entry_s", "pos": [-1.12, 1.58] }
  ],
  "sconces": [
    { "id": "sconce_0f_door", "pos": [-0.05, 1.36], "y": 1.75, "normal": [-1, 0] },
    { "id": "sconce_1f_w1", "pos": [-0.05, 1.82], "y": 4.35, "normal": [-1, 0] },
    { "id": "sconce_1f_w2", "pos": [-0.05, 4.6], "y": 4.35, "normal": [-1, 0] },
    { "id": "sconce_1f_e", "pos": [6.24, 4.25], "y": 4.35, "normal": [1, 0] },
    { "id": "sconce_2f_e", "pos": [6.24, 3.55], "y": 7.1, "normal": [1, 0] }
  ]
}
```

> **Resource Disposal Contract:** `buildStreetTree()` and `addPlanterBed()` continue tagging any ad-hoc `MeshStandardMaterial` with `userData = { disposable: true }`. Cached materials from `getMaterial()` remain untagged so `disposeGroupResources()` never disposes shared textures. All `PointLight`s created from `bollards` and `sconces` are pushed to `exteriorLights` and disposed inside `disposeGroupResources()`.

---

## 4. Contract & Ownership Map (For Implementation After Approval)

```mermaid
flowchart LR
  Step1["Phase 1 (Sequential): Data + Tests\nsrc/data/houseData.json\ntests/houseData.test.js"]
  Step2A["Phase 2A (Parallel): 3D Owner\nsrc/scene/buildHouse.js"]
  Step2B["Phase 2B (Parallel): 2D Owner\nsrc/plan/svgRenderer.js"]
  Step3["Phase 3: Docs & Verification\ndocs/ARCHITECTURE.md + DECISIONS.md\ntest-verifier + visual-verifier"]
  Step1 --> Step2A
  Step1 --> Step2B
  Step2A --> Step3
  Step2B --> Step3
```

| Phase | Owner | Exclusive Files | Must Preserve |
| --- | --- | --- | --- |
| **1. Data & Tests** | Data Owner (sequential prerequisite) | `src/data/houseData.json`, `tests/houseData.test.js` | All existing floor/room/wall/opening/camera/exterior IDs; `renovationPresets.current/desired` separation; all wall/floor material keys |
| **2A. 3D Builder** | `3d-scene-builder` *(note below)* | `src/scene/buildHouse.js` | `buildHouseScene()` signature & return keys (`layers`, `floorRoots`, `roofGroup`, `wallHitMeshes`, `collisionSegments`, `interiorLights`, `exteriorLights`); `disposeGroupResources()` contract; `wallBuilder.js` untouched |
| **2B. 2D Builder** | `frontend-builder` | `src/plan/svgRenderer.js` | `renderPlanSVG(svgEl, state)` signature; `.wall-svg[data-wall-id]` clickable targets; grid/dimension/scale bar/North arrow |
| **3. Docs / Optional Import Compat** | Coordinator / UI Owner (if approved) | `docs/ARCHITECTURE.md`, `docs/DECISIONS.md` (+ `src/editor/renovationStudio.js` **only if** user approves v1.1→v1.2 import backfill) | Undo/redo, JSON export/import UX, fixed DOM IDs |

> **Harness Note on `3d-scene-builder`:** If `3d-scene-builder` lacks file-write tools in this harness, it should produce exact drop-in helper replacements in `src/scene/buildHouse.js` (`resolveFixtureY`, `buildStairFromSchema`, `buildFixtureFromSchema`, `buildExteriorEnvironment`, `roofCaps` block) for the coordinator to apply verbatim.

### Exact Internal Helper Boundaries inside `src/scene/buildHouse.js`
- `isActiveInPreset(item, preset)` — local 1-line helper (`!item.presetOnly || item.presetOnly === preset`), matching `wallBuilder.js:86`.
- `resolveMaterial(item, preset, fallback)` — `item.materialByPreset?.[preset] || item.material || fallback`.
- `resolveAnchorY(item, floorData, roomMap)` — handles `anchorY: "floor" | "ceiling"` + `room.floorOffset`.
- `buildStairFromSchema(stair, layers, floorsById, preset)` — dispatches `straight` / `quarter_turn_winder` / `threshold_steps` + `upperWell` + `balustrade`.
- `buildFixtureFromSchema(fixture, layers, floorsById, roomMap, preset)` — single `switch (fixture.kind)` dispatching to `addBox`, `addRounded`, and existing `furnitureFactory.js` builders (`buildToiletWC`, `buildFaucet`, `buildPottedPlant`, `buildFramedArt`, `buildBarStool`, `buildDeskLamp`, `buildModernBed`, `buildWickerSofa`, `buildAccentArmchair`, `buildLayZSpa`, `buildFruitBowl`, `buildBottleCluster`).
- `buildExteriorEnvironment(exteriorEnvGroup, exteriorLights, exterior, floorsById)` — consumes `house.exterior`, falls back cleanly to `{}` if absent.

### Exact Internal Helper Boundaries inside `src/plan/svgRenderer.js`
- `isActiveInPreset(item, preset)` — local 1-line helper.
- `renderPlanOverlays(overlays, fid, preset, showFurniture, tx, ty, scale)` — infills, annotations, dashed lines.
- `renderStairs2D(stairs, fid, preset, tx, ty, scale)` — straight runs, winder lines, threshold steps, balustrade guard line, well opening rect, `UP`/`DOWN` arrows & labels.
- `renderFixtures2D(fixtures, fid, preset, showFurniture, tx, ty, scale)` — single `switch (plan.icon)` renderer reusing `plantIcon(...)`.

### Shared Helper Decision
**Recommendation: No new `src/data/schemaHelpers.js` file.** Inline the 1-line `isActiveInPreset(item, preset)` and `resolveMaterial(item, preset, fallback)` inside both `buildHouse.js` and `svgRenderer.js` (matches `wallBuilder.js` line 86 and keeps module ownership strictly disjoint with zero new files).

---

## 5. Migration, Backward Compatibility & Rollout

### Rollout Strategy
**Single cohesive branch / PR with 3 ordered stages** (Data → parallel 3D + 2D → Verify). Splitting Data + 3D/2D across separate merged PRs would briefly introduce dead JSON data or mismatched `schemaVersion` semantics, whereas one sequenced PR lands atomically with zero intermediate breakage.

### Backward Compatibility (`1.1.0` → `1.2.0`)
- Both `buildHouse.js` and `svgRenderer.js` guard optional top-level collections (`house.stairs || []`, `house.fixtures || []`, `house.planOverlays || {}`, `house.exterior || {}`) so a malformed or imported `1.1.0` JSON never throws.
- `RenovationStudio` (`src/editor/renovationStudio.js:308`) currently checks `Array.isArray(parsed.floors) && Array.isArray(parsed.walls)`. Because `v1.2.0` adds optional sections, importing an older `1.1.0` snapshot would render empty stairs/fixtures/exterior **unless** `RenovationStudio` backfills missing v1.2 sections from `this.baselineHouse` (see Open Question #3).
- `RenovationStudio` export (`payload = { ...this.state.house, activePreset: this.state.preset }`) automatically exports `schemaVersion: "1.2.0"` and all new sections with zero changes needed.

---

## 6. Risks & Trade-Offs

| Risk | Mitigation |
| --- | --- |
| **JSON bloat & merge conflicts** (`houseData.json` grows from ~1,442 → ~2,300 lines) | Keep compound room fixtures (`floating_vanity`, `kitchen_south_run`, `sunroom_pergola_roof`) as single semantic records instead of dumping raw box primitives. |
| **Material key typos** (silent fallback to grey plaster) | Add a Vitest assertion checking every `material`, `materialByPreset.*`, and `materials.*` string is non-empty (and optionally against an explicit known-key list exported/mirrored from `proceduralMaterials.js`). |
| **`current` vs. `desired` leakage** (`GEMINI.md` rule) | Validate `presetOnly` values are in `Object.keys(houseData.renovationPresets)` and run `visual-verifier` on BOTH presets across `1.04`, `1.05`, `1.06`, and `1.07`. |
| **Lost GPU disposal or leaked exterior lights** | Keep `disposeGroupResources()` unchanged; keep `userData = { disposable: true }` on tree/shrub/plant/bottle/fruit ad-hoc materials; verify `exteriorLights` still populate and dim properly in `3d`/`plan`/`exterior`. |
| **Ceiling-height edit regression** | Use `anchorY: "ceiling"` and `heightMode: "full_height"` on headers, infills, columns, ceiling fans, loft hatch, beams, and roof caps so changing `inp-ceil-{0F,1F,2F}` keeps geometry attached. |
| **Existing subtle visual deltas** (fixing `stair_0f_to_1f` width, `stair_1f_to_2f` 14-step rise, `1.06` stool/counter alignment, `1.07` fridge box, `1.10` alcove infill) | Intentional convergence to 3D ground truth — document clearly in visual-verification diff check so reviewers don't flag them as regressions. |
| **Security / XSS in `svgRenderer.js`** | `plan.label`, `annotations[].text`, and `room.name` are interpolated into `svgEl.innerHTML` (same as existing `r.name` / `r.blueprintNote`). Because JSON import accepts arbitrary files in `RenovationStudio`, flag a small `escapeXml()` follow-up for `security-reviewer` / `frontend-builder` if untrusted JSON import matters. |

---

## 7. Verification Criteria

### Automated (`test-verifier` — `tests/houseData.test.js`, `npm test`, `npm run lint`, `npm run build`)
Extend `tests/houseData.test.js` with assertions for:
1. `schemaVersion === "1.2.0"`.
2. **`stairs`**: unique IDs; valid `kind` (`straight` | `quarter_turn_winder` | `threshold_steps`); `fromFloor`/`toFloor` exist; `steps` / `count` positive ints; `winder` polygons have `>= 3` finite `[x, z]` pairs; `presetOnly` valid; `plan.up`/`plan.down` floors exist.
3. **`fixtures`**: unique IDs; valid `floor` and `roomId`; valid `layer` (`fixtures` | `furniture` | `ceilings`); `pos` is finite `[x, z]`; `size` (when present) is 3 positive finite numbers; valid `anchorY` / `heightMode` / `presetOnly`; every `material` / `materialByPreset.*` / `materials.*` is a non-empty string.
4. **`planOverlays`**: keys exist in `floors`; infill `polygon` has `>= 3` points or valid `bounds` (`x2 > x1 && z2 > z1`); `presetOnly` valid; annotation `pos` is finite `[x, z]` and `text` is non-empty.
5. **`exterior`**: `roofCaps[].floor` exists; finite positions and positive dimensions for `ground`, `street`, `neighbors`, `foundation`, `courtyard`, `planters`, `trees` (`scale > 0`), `bollards`, `sconces` (finite 2D `normal`).
6. Zero ESLint errors (`npm run lint`), all Vitest tests pass (`npm test`), clean Vite bundle (`npm run build`).

### Visual & Interactive (`visual-verifier` via `.agents/skills/verify-project/SKILL.md`)
Capture and inspect with **zero console/WebGL errors**:
- **`Plan`** (`0F`, `1F`, `2F`) — both `current` and `desired`, toggling `Furniture` off/on (confirming `MK`, `WC`, `1.04`, `1.06`, `1.08`, `1.10`, `1.07 Fridge` hide while `cupboard_107`, `balustrade`, `1.07→1.08` steps, `dakl.`, and `UP`/`DOWN`/`ENTREE` stay visible).
- **`3D` dollhouse** (`0F`, `1F`, `2F`, `Both Floors`) — both `current` and `desired`, checking `1.02` diagonal stair landing, `1.02→1.05` desired passage bridge & header, `1.04` fixtures, `1.05b` Bar Lounge, `1.07` balustrade & 2F descending steps, `1.08` pergola/sofa/spa, `1.10` bedroom/office.
- **`Interior`** — spot-check `001_entry`, `102_stairs_down`, `104_bath` (current + desired), `105_bar`, `106_kitchen` (desired), `107_hall_north`, `108_sunroom_spa`, `110_bed`, `110_office`.
- **`Walk`** — confirm collision & doorway passage remain unaffected (`door_102_105`, `door_105_106`, `open_107_108`).
- **`Exterior`** — confirm `ext_front`, `ext_rear`, `ext_iso` render roof caps, brick foundation/spandrels, street/curb, courtyard lawn/stones/fence, planters, trees, bollards, and dusk sconces (scrub hour to `21:00`).
- **Renovation Studio sanity check** — change `1F` ceiling height `2.75 → 3.00`, verify passage header/columns/infill/ceiling fan stay flush, then undo (`Ctrl+Z`).

---

## 8. Open Questions for User Approval

1. **Procedural sub-geometry boundary:** Confirm keeping curved faucet `TubeGeometry`, plant leaves, fruit spheres, bottle silhouettes, and tree puff offsets procedural inside `furnitureFactory.js`/`buildHouse.js` while placing/sizing every room item and exterior element from `houseData.json` (recommended — keeps JSON readable).
2. **Exterior lights & `roofCaps` placement:** Confirm storing `bollards` and `sconces` as data inside `house.exterior` (with default warm-light color/intensity/distance hardcoded in `buildHouse.js` unless overridden) and keeping `roofCaps` mounted inside `houseRoot` (toggled only in `Exterior` mode).
3. **`1.1.0` JSON import fallback in `RenovationStudio`:** When a user imports an older `1.1.0` snapshot missing `fixtures`/`planOverlays`/`exterior`, should `RenovationStudio` **(a)** silently backfill missing v1.2 sections from `baselineHouse` (recommended, 5-line edit in `src/editor/renovationStudio.js`), or **(b)** leave them empty and keep `renovationStudio.js` untouched?
4. **Drop `roomOverrides.*.fixtures[]`?** Confirm removing `renovationPresets.*.roomOverrides.*.fixtures` (keeping `floorMaterial`, `wallMaterial`, `doorStyle`) so `fixtures[].presetOnly` is the sole activation switch with zero duplicate lists.
5. **PVC curtain dashed line (`1.05b` East wall):** Render it automatically in `svgRenderer.js` for any opening with `style === "pvc_strip_curtain"` (recommended — zero duplication with `open_bar_terrace`), or keep it in `planOverlays['1F'].dashedLines`?
6. **2D-vs-3D drift resolution:** Confirm adopting 3D coordinates as canonical for the minor drifts listed in §2 (e.g., `stair_0f_to_1f` width `0.86 m`, `stair_1f_to_2f` `14` steps everywhere, `1.06` desired stools/South counter, `1.07` fridge, `1.10` alcove infill, plus adding the missing `1.05` current wine rack icon in 2D).
7. **2D `svgRenderer.js` XML escaping:** Optional small `escapeXml()` helper when interpolating `plan.label`, `annotations[].text`, and room labels into `innerHTML` — include in Phase 2B or defer?
