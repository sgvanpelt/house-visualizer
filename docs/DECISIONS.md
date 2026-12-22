# Architecture Decisions

Record significant architectural and schema decisions here in reverse-chronological order (newest at top) using lightweight ADRs.

---

## ADR-005: Schema v1.2.0 Unifies Stairs, Fixtures, Exterior & 2D Overlays
- **Status**: Accepted
- **Context**: `buildHouse.js` (3D) and `svgRenderer.js` (2D) previously hardcoded stairs, fixtures, exterior landscaping, and schematic overlays separately from `houseData.json`, causing drift (e.g., `0F` stair width, `1F→2F` 13 vs 14 steps, missing 2D wine rack / bath fixtures, fridge/stool offsets).
- **Decision**: Extend `src/data/houseData.json` to `schemaVersion: "1.2.0"` with `stairs` (incl. `threshold_steps` & `upperWell`), flat `fixtures` (91 semantic entries with `layer`, `anchorY`, `heightMode`, `plan`), `planOverlays`, `exterior` (incl. `roofCaps` kept inside `houseRoot`), and room-level `planFill`/`hasCeilingSlab`/`ceilingLight`. Procedural sub-geometry remains in JS; `pvc_strip_curtain` 2D dashed lines are derived from wall openings; `RenovationStudio` backfills missing v1.2 sections and room metadata when importing legacy `1.1.0` snapshots.

## ADR-004: Selective HDR Bloom via EffectComposer
- **Status**: Accepted (`d13160f`)
- **Context**: Practical lamps, backlit LED vanity mirror, and exterior sconces benefit from soft glow without washing out the architectural dollhouse view.
- **Decision**: Route 3D rendering through `EffectComposer` (`RenderPass` → `UnrealBloomPass` → `OutputPass`) with threshold `0.96`, strength `0.06` in `3d` mode and `0.16 + nightFactor * 0.14` in `interior`/`walk`/`exterior`, and cap composer pixel ratio at `1.5` below `768px` width.

## ADR-003: Dual Half-Thickness ExtrudeGeometry Walls
- **Status**: Accepted
- **Context**: Interior partitions show distinct finishes on opposite rooms (e.g., plaster vs. bathroom tile or navy paneling), and coplanar doorways cause z-fighting with floor slabs.
- **Decision**: Build each wall in `src/scene/wallBuilder.js` as two `halfT` `THREE.ExtrudeGeometry` slabs (`meshA` on `-Z`, `meshB` on `+Z`). Carve floor-level openings directly into the outer `THREE.Shape` contour instead of `Shape.holes`, apply a 2 mm height offset on N–S walls, and lift door jambs 4 mm above floor level.

## ADR-002: Single Parametric Schema (`houseData.json`)
- **Status**: Accepted
- **Context**: `Plan`, `3D`, `Interior`, `Walk`, `Exterior`, and the Renovation Studio must stay synchronized without a backend.
- **Decision**: Store floors, rooms, walls, openings, `renovationPresets` (`current`/`desired`), and camera presets in `src/data/houseData.json` (`schemaVersion: "1.1.0"`). Runtime edits mutate a deep-cloned copy in `state.house` and support JSON export/import and undo/redo.

## ADR-001: Zero-Backend Static Vite + Vanilla Three.js Stack
- **Status**: Accepted
- **Context**: App needs fast local iteration, mobile Wi-Fi preview (`host: true`), and free static hosting on GitHub Pages with no runtime CDN dependencies.
- **Decision**: Use Vite 6 + vanilla ES modules + Three.js 0.170 with procedural `CanvasTexture` PBR materials and `RoomEnvironment` PMREM lighting, deployed via `.github/workflows/deploy.yml`.

---

## Template

```markdown
## ADR-XXX: Short Title
- **Status**: Proposed | Accepted | Superseded by ADR-YYY
- **Context**: What constraint or problem motivated this?
- **Decision**: What concrete change was chosen?
- **Consequences**: Trade-offs, affected modules, or follow-ups.
```
