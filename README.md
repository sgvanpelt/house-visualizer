# Dutch Bovenwoning — Antigravity Handoff Kit

Everything needed to move the interactive 3D/2D house visualizer from chat into **Google Antigravity** without re-uploading the walkthrough video or restarting from scratch.

## Quick Start (3 Minutes)

1. **Unzip** this folder anywhere on your PC (e.g. `~/projects/house-visualizer`).
2. **Drop in our working baseline:** Save the latest `index.html` from the chat canvas into `legacy/index.html`.
3. **Copy your photos into `reference/`:** Follow `reference/PHOTO_MAP.md` to sort your blueprints (`plans/`), current photos (`current/`), and renovation targets (`desired/`). *(You do not need the 0.5x walkthrough video unless you want to double-check a specific corner later.)*
4. **Open the folder in Google Antigravity** — it will automatically load `GEMINI.md` as project context.
5. **Paste Prompt 1** from `ANTIGRAVITY_PROMPTS.md` to refactor into a clean Vite + Three.js repo and launch the live browser preview.

## Previewing Live on Your Phone (Home Wi-Fi)

`vite.config.js` is pre-configured with `server: { host: true }`. Whenever `npm run dev` is running on your PC, Vite prints a `Network: http://192.168.x.x:5173/` URL — open that link on your iPhone on the same Wi-Fi to inspect changes live.

## Deploying for Anywhere Phone Access (Free)

Run `npm run build` to generate `dist/`, then connect the Git repo to **Cloudflare Pages**, **Vercel**, or **GitHub Pages**. Add the deployed URL to your iPhone Home Screen to open your house visualizer and renovation studio anytime, even with your PC turned off.
