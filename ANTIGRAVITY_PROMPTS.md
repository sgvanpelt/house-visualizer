# Antigravity Prompt Playbook

Use these prompts in sequence once you open this folder in Google Antigravity.

---

## Prompt 1 — Bootstrap, Modularize & Launch Browser Preview

> Read `GEMINI.md`, `houseData.json`, and the existing `legacy/index.html` baseline.
>
> Refactor `legacy/index.html` into a clean Vite + Three.js ES module project following the folder structure in `GEMINI.md` (`src/data/houseData.json`, `src/materials/`, `src/scene/`, `src/plan/`, `src/walk/`, `src/editor/`).
>
> Requirements:
> 1. Preserve all 5 synchronized modes (`Plan`, `3D`, `Interior`, `Exterior`, `Walk`) and the live **Renovate / Edit** studio (click wall to highlight, slide, remove/restore, edit Side A/B materials, add/resize openings, adjust ceiling heights, JSON import/export).
> 2. Add a top-bar **`Current` / `Desired`** preset switcher wired to `houseData.json` so switching instantly swaps `1.04 Bathroom` and `1.07` 2F Hallway between current reality and the desired renovation target.
> 3. Run `npm install` and `npm run dev`, open the app in the integrated browser, verify zero console errors, and inspect `Plan`, `3D`, and `Interior` views across all 3 levels (`0F`, `1F`, `2F`).

---

## Prompt 2 — Room-by-Room Visual Calibration (Repeat Per Room)

> Let's calibrate **`1.02` 1F Hallway** to match reality. Compare the live `Interior` view (`102_entry` and `102_sw` presets) in the browser against `@reference/current/IMG_5237.jpg`, `@reference/current/IMG_5232.jpg`, and `@reference/current/IMG_5270.jpg`.
>
> Adjust wall positions, the upward curved stair geometry, the flush white door down to the street stairs opposite `1.03 Toilet`, the frosted bathroom door with overhead `bovenkast`, and the SW 4-cubby cabinet + gold mirror until the rendered interior perspective matches the photos. Verify in the browser before finishing.

*(Swap in `@reference/current/IMG_5131.jpg`–`IMG_5134.jpg` for current bathroom, `@reference/desired/IMG_5159.jpg` + `@reference/desired/IMG_5165.jpg` for desired bathroom, `@reference/current/IMG_5241.jpg` + `@reference/current/IMG_5313.jpg` for `1.05` living room, etc.)*

---

## Prompt 3 — Test a Renovation Idea as a New Preset

> Duplicate the `desired` preset in `src/data/houseData.json` as a new preset called `option_open_kitchen`. Keep `current` and `desired` untouched.
>
> In `option_open_kitchen`, remove the wall between `1.05` and `1.06`, place a dark matte modern kitchen with silver tap and zero windows inside `1.06`, and verify both the updated 2D `Plan` and `Walk` collision through the newly opened space in the browser.

---

## Prompt 4 — Phone Testing & Static Deployment

> Ensure touch controls (pinch zoom, pan, virtual joystick in `Walk` mode, and responsive bottom/top bars) work cleanly at iPhone viewport dimensions (`393 x 852`) in the browser inspector. Then run `npm run build` and verify the static `dist/` bundle loads cleanly with `npm run preview`.
