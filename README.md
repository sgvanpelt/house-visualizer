# Dutch Townhouse Row (`135` · `1a` · `1b` · `1c`) — Architectural Visualizer & Renovation Studio

An interactive, zero-backend 3D/2D architectural visualizer and live renovation planner built with Vite, Three.js, and a single composed parametric estate schema covering four connected townhouse units (`135`, `1a`, `1b`, `1c`) across five levels (`-1F` through `3F`).

---

## Units & Floor Architecture

The estate is composed at runtime by `src/data/composeEstate.js` from `src/data/estate.json` and the four per-unit JSON models in `src/data/houses/`:

| Unit | Role | Offset `(X, Z)` | Floors | Model File |
| :--- | :--- | :--- | :--- | :--- |
| **`135`** | Ground-floor store & cellars (under `1a`, `1b`, `3.08`, `1c`) | `[0, 0]` | `-1F`, `0F` | `src/data/houses/135.json` |
| **`1a`** | South residence above `135` (`2.02`–`2.10`) | `[0, 6.4]` | `1F`, `2F`, `3F` | `src/data/houses/1a.json` |
| **`1b`** | Main bovenwoning (`1.01`–`1.10`) | `[0, 0]` | `0F`, `1F`, `2F` | `src/data/houses/1b.json` |
| **`1c`** | North residence connected via `3.08` terrace (`3.01`–`3.08`) | `[0, -12]` | `1F`, `2F` | `src/data/houses/1c.json` |

Every view mode stays synchronized from this single composed data model:
- **`Plan`**: Interactive pan/zoom 2D CAD SVG blueprint (`src/plan/svgRenderer.js`).
- **`3D`**: Dollhouse cutaway perspective with per-unit elevation & ceiling handling (`src/scene/buildHouse.js`, `src/scene/wallBuilder.js`).
- **`Interior`**: Eye-level 360° room inspection with practical interior lighting and procedural PBR textures (`src/materials/proceduralMaterials.js`).
- **`Walk`**: First-person `WASD` + drag-to-look + mobile multi-touch virtual joystick with dynamic 2D wall-sliding collision (`src/walk/collision.js`).
- **`Exterior`**: Full brick townhouse row shell, street facades, and rear terraces.
- **`Renovate / Edit` Studio**: Wall selection, perpendicular sliding, coordinate/thickness editing, Side A/B materials, opening CRUD (`current` vs `desired` overrides), dynamic floor ceiling heights (`-1F`–`3F`), undo/redo, and validated JSON import/export (`src/editor/renovationStudio.js`).

---

## Development & Verification Commands

```bash
npm install        # Install dependencies (Vite, Three.js, Vitest, ESLint)
npm run dev        # Start local Vite dev server (http://localhost:5173)
npm test           # Run Vitest unit, schema, and security tests
npm run lint       # Run ESLint across the repository
npm run build      # Build production bundle into dist/
npm run preview    # Preview production build locally (http://localhost:4173)
```

### Mobile Preview (Home Wi-Fi)

`vite.config.js` supports LAN hosting via `VITE_DEV_HOST=true npm run dev` (or `npx vite --host`). Open the printed `Network: http://<local-ip>:5173/` URL on your phone to test responsive layout, touch orbit/pinch zoom, and the multi-touch virtual joystick.

### Deploying Static Builds

Run `npm run build` to output a self-contained static bundle in `dist/`, ready for **Vercel** (`vercel.json` included), **Cloudflare Pages**, or **GitHub Pages**.

---

## Security & Privacy Design

- **Private Reference Media (`reference/`)**: Local floor plans and interior reference photos in `reference/` are excluded by `.gitignore`, blocked by `vite.config.js` (`server.fs.deny`), and **never copied into `dist/`, served in production, or deployed**.
- **Strict CSP & Security Headers**: `vercel.json` and `vite.config.js` enforce strict Content Security Policy (`default-src 'self'`, `script-src 'self'`, `style-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, and COOP/CORP headers. Zero external CDNs or runtime asset downloads are used.
- **Safe JSON Import & Output Encoding**: `src/utils/houseValidation.js` guards snapshot imports with `parseSafeJson` / `assertNoDangerousKeys` (prototype-pollution protection), `validateHouseSnapshot` (schema & numeric bounds), and `escapeHtml`, complemented by `escapeXml` and SVG attribute allowlists in `src/plan/svgRenderer.js`.
