import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

// Fallback mapping from preset ID to reference/ image path (mirrors reference/PHOTO_MAP.md)
const PRESET_REF_FALLBACK = {
  '102_entry': 'current/IMG_102_from_living_east.jpg',
  '102_stairs_down': 'current/IMG_102_from_stairs_down.jpg',
  '104_bath': 'current/IMG_5133.jpg',
  '104_bath_north': 'current/IMG_5131.jpg',
  '104_bath_west': 'current/IMG_5136.jpg',
  '105_kitchen_entry': 'current/IMG_105_kitchen_entry_alcove.jpg',
  '105_south_to_north': 'current/IMG_5241.jpg',
  '105_north_to_south': 'current/IMG_5313.jpg',
  '105_bar': 'current/IMG_105b_bar_from_living.jpg',
  '105_bar_south': 'current/IMG_105b_bar_south_pvc_door.jpg',
  '107_hall': 'current/IMG_5369.jpg',
  '107_hall_north': 'current/IMG_107_hallway_north_stairs.jpg',
  '108_sunroom': 'current/IMG_108_sunroom_north_sofa.jpg',
  '108_sunroom_spa': 'current/IMG_108_sunroom_south_spa.jpg',
  '109_loft': 'current/IMG_5391.jpg',
  '110_bed': 'current/IMG_5380.jpg',
  '110_bed_partition': 'current/IMG_110_bedroom_partition_wall.jpg',
  '110_office': 'current/IMG_5389.jpg',
  '110_office_door': 'current/IMG_110_office_door_alcove.jpg'
};

const UNIT_PRIMARY_FLOOR = {
  '1b': '1F',
  '1a': '1F',
  '1c': '1F',
  '135': '0F'
};

const UNIT_FLOORS = {
  '1b': ['0F', '1F', '2F'],
  '1a': ['1F', '2F', '3F'],
  '1c': ['1F', '2F'],
  '135': ['-1F', '0F']
};

function parseArgs(argv) {
  const opts = {
    unit: 'all',
    room: '',
    mode: 'all',
    baseline: false
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--baseline') {
      opts.baseline = true;
    } else if (arg === '--unit' && argv[i + 1]) {
      opts.unit = argv[++i];
    } else if (arg.startsWith('--unit=')) {
      opts.unit = arg.slice('--unit='.length);
    } else if (arg === '--room' && argv[i + 1]) {
      opts.room = argv[++i];
    } else if (arg.startsWith('--room=')) {
      opts.room = arg.slice('--room='.length);
    } else if (arg === '--mode' && argv[i + 1]) {
      opts.mode = argv[++i];
    } else if (arg.startsWith('--mode=')) {
      opts.mode = arg.slice('--mode='.length);
    }
  }
  return opts;
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(err => (err ? reject(err) : resolve(port)));
    });
  });
}

async function waitForServer(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // Server not ready yet
    }
    await new Promise(r => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for Vite dev server at ${url}`);
}

function startViteServer(port) {
  const viteBin = path.resolve(ROOT_DIR, 'node_modules/vite/bin/vite.js');
  const child = spawn(
    process.execPath,
    [viteBin, '--port', String(port), '--host', '127.0.0.1', '--strictPort'],
    {
      cwd: ROOT_DIR,
      stdio: ['ignore', 'pipe', 'pipe']
    }
  );
  let stderr = '';
  child.stderr.on('data', d => {
    stderr += d.toString();
  });
  return {
    child,
    getStderr: () => stderr
  };
}

function encodeRefPath(relPath) {
  return relPath
    .split('/')
    .map(seg => encodeURIComponent(seg))
    .join('/');
}

async function buildContactSheet(sheetPage, { refUrl, renderPngBase64, title, refLabel, outPath }) {
  const dataUrl = await sheetPage.evaluate(
    async ({ refUrl: rUrl, renderB64, titleText, refText }) => {
      const loadImg = src =>
        new Promise((resolve, reject) => {
          const im = new Image();
          im.onload = () => resolve(im);
          im.onerror = () => reject(new Error(`Failed to load image: ${src.slice(0, 80)}`));
          im.src = src;
        });

      const [refImg, renderImg] = await Promise.all([
        loadImg(rUrl),
        loadImg(`data:image/png;base64,${renderB64}`)
      ]);

      const width = 1600;
      const height = 740;
      const headerH = 48;
      const pad = 16;
      const colW = (width - pad * 3) / 2;
      const colH = height - headerH - pad * 2;

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');

      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, width, height);

      ctx.fillStyle = '#1e293b';
      ctx.fillRect(0, 0, width, headerH);

      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 18px system-ui, sans-serif';
      ctx.fillText(titleText, pad, 30);

      ctx.fillStyle = '#94a3b8';
      ctx.font = '14px system-ui, sans-serif';
      ctx.fillText(`Reference: ${refText}`, pad + colW + pad, 30);

      const drawContained = (img, x, y, w, h) => {
        ctx.fillStyle = '#020617';
        ctx.fillRect(x, y, w, h);
        const scale = Math.min(w / img.naturalWidth, h / img.naturalHeight);
        const dw = img.naturalWidth * scale;
        const dh = img.naturalHeight * scale;
        const dx = x + (w - dw) / 2;
        const dy = y + (h - dh) / 2;
        ctx.drawImage(img, dx, dy, dw, dh);
      };

      drawContained(refImg, pad, headerH + pad, colW, colH);
      drawContained(renderImg, pad * 2 + colW, headerH + pad, colW, colH);

      return canvas.toDataURL('image/png');
    },
    { refUrl, renderB64: renderPngBase64, titleText: title, refText: refLabel }
  );

  const base64 = dataUrl.replace(/^data:image\/png;base64,/, '');
  fs.writeFileSync(outPath, Buffer.from(base64, 'base64'));
}

async function attachErrorCollectors(page, errors, tag) {
  page.on('console', msg => {
    if (msg.type() === 'error') {
      errors.push(`[${tag}] console.error: ${msg.text()}`);
    }
  });
  page.on('pageerror', err => {
    errors.push(`[${tag}] pageerror: ${err.message}`);
  });
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const outRoot = path.resolve(ROOT_DIR, '.verify', opts.baseline ? 'baseline' : 'current');
  const desktopDir = path.join(outRoot, 'desktop');
  const mobileDir = path.join(outRoot, 'mobile');
  const sheetsDir = path.join(outRoot, 'sheets');

  fs.mkdirSync(desktopDir, { recursive: true });
  fs.mkdirSync(mobileDir, { recursive: true });
  fs.mkdirSync(sheetsDir, { recursive: true });

  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const { child: viteProc, getStderr } = startViteServer(port);

  const consoleErrors = [];
  const captured = [];

  try {
    await waitForServer(baseUrl);

    // Fetch available reference photos from dev-only middleware
    let availableRefs = new Set();
    try {
      const refRes = await fetch(`${baseUrl}/__dev/reference-list.json`);
      if (refRes.ok) {
        const list = await refRes.json();
        if (Array.isArray(list)) availableRefs = new Set(list);
      }
    } catch {
      availableRefs = new Set();
    }

    const browser = await chromium.launch({
      headless: true,
      args: ['--enable-webgl', '--ignore-gpu-blocklist']
    });

    try {
      const desktopContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const desktopPage = await desktopContext.newPage();
      await attachErrorCollectors(desktopPage, consoleErrors, 'desktop');

      const mobileContext = await browser.newContext({
        viewport: { width: 393, height: 852 },
        hasTouch: true,
        isMobile: true
      });
      const mobilePage = await mobileContext.newPage();
      await attachErrorCollectors(mobilePage, consoleErrors, 'mobile');

      const sheetPage = await desktopContext.newPage();
      await sheetPage.goto(baseUrl, { waitUntil: 'domcontentloaded' });
      // Keep sheetPage blank for clean canvas compositing (same origin for /__dev/reference/)
      await sheetPage.setContent('<!DOCTYPE html><html><body style="margin:0"></body></html>');

      await Promise.all([
        desktopPage.goto(baseUrl, { waitUntil: 'networkidle' }),
        mobilePage.goto(baseUrl, { waitUntil: 'networkidle' })
      ]);
      await Promise.all([
        desktopPage.waitForFunction(() => window.__APP_STATE_READY__ === true && Boolean(window.__APP_VERIFY__)),
        mobilePage.waitForFunction(() => window.__APP_STATE_READY__ === true && Boolean(window.__APP_VERIFY__))
      ]);

      // Ensure all 4 units are loaded in both contexts before enumerating presets
      await Promise.all([
        desktopPage.evaluate(() => window.__APP_VERIFY__.setState({ unit: 'all' })),
        mobilePage.evaluate(() => window.__APP_VERIFY__.setState({ unit: 'all' }))
      ]);

      const allPresets = await desktopPage.evaluate(() => window.__APP_VERIFY__.getCameraPresets());
      const unitsToCapture = opts.unit === 'all' ? ['1b', '1a', '1c', '135'] : [opts.unit];
      const wantMode = m => opts.mode === 'all' || opts.mode === m;

      // 1. Capture 3D, Plan, Exterior views on Desktop (1440x900) and Mobile (393x852)
      for (const u of unitsToCapture) {
        const primaryFloor = UNIT_PRIMARY_FLOOR[u] || '1F';
        const floors = UNIT_FLOORS[u] || [primaryFloor];

        if (wantMode('3d') && !opts.room) {
          for (const [label, page, dir] of [
            ['desktop', desktopPage, desktopDir],
            ['mobile', mobilePage, mobileDir]
          ]) {
            await page.evaluate(
              ({ unit, floor }) => window.__APP_VERIFY__.setState({ unit, mode: '3d', floor }),
              { unit: u, floor: primaryFloor }
            );
            const file = path.join(dir, `3d_${u}_${primaryFloor}.png`);
            await page.screenshot({ path: file });
            captured.push({ viewport: label, mode: '3d', unit: u, floor: primaryFloor, file });
          }
        }

        if (wantMode('plan') && !opts.room) {
          for (const fl of floors) {
            for (const [label, page, dir] of [
              ['desktop', desktopPage, desktopDir],
              ['mobile', mobilePage, mobileDir]
            ]) {
              await page.evaluate(
                ({ unit, floor }) => window.__APP_VERIFY__.setState({ unit, mode: 'plan', floor }),
                { unit: u, floor: fl }
              );
              const file = path.join(dir, `plan_${u}_${fl}.png`);
              await page.screenshot({ path: file });
              captured.push({ viewport: label, mode: 'plan', unit: u, floor: fl, file });
            }
          }
        }

        if (wantMode('exterior') && !opts.room) {
          for (const [label, page, dir] of [
            ['desktop', desktopPage, desktopDir],
            ['mobile', mobilePage, mobileDir]
          ]) {
            await page.evaluate(
              ({ unit }) => window.__APP_VERIFY__.setState({ unit, mode: 'exterior' }),
              { unit: u }
            );
            const file = path.join(dir, `exterior_${u}.png`);
            await page.screenshot({ path: file });
            captured.push({ viewport: label, mode: 'exterior', unit: u, file });
          }
        }
      }

      if (wantMode('exterior') && opts.unit === 'all' && !opts.room) {
        for (const [label, page, dir] of [
          ['desktop', desktopPage, desktopDir],
          ['mobile', mobilePage, mobileDir]
        ]) {
          await page.evaluate(() =>
            window.__APP_VERIFY__.setState({ unit: 'all', mode: 'exterior', exteriorIdx: 0 })
          );
          const file = path.join(dir, 'exterior_all_row.png');
          await page.screenshot({ path: file });
          captured.push({ viewport: label, mode: 'exterior', unit: 'all', file });
        }
      }

      // 2. Capture Interior cameraPresets across selected units (+ optional room filter)
      if (wantMode('interior')) {
        const roomNeedle = opts.room.trim().toLowerCase();
        const matchingPresets = allPresets.filter(p => {
          if (opts.unit !== 'all' && p.unitId !== opts.unit) return false;
          if (roomNeedle) {
            const hay = `${p.id} ${p.label}`.toLowerCase();
            if (!hay.includes(roomNeedle)) return false;
          }
          return true;
        });

        const mobileCapturedUnits = new Set();

        for (const preset of matchingPresets) {
          await desktopPage.evaluate(
            ({ unit, idx }) =>
              window.__APP_VERIFY__.setState({
                unit,
                mode: 'interior',
                preset: 'current',
                presetIdx: idx
              }),
            { unit: preset.unitId, idx: preset.idx }
          );

          const desktopFile = path.join(desktopDir, `interior_${preset.unitId}_${preset.id}.png`);
          const shotBuf = await desktopPage.screenshot({ path: desktopFile });
          captured.push({
            viewport: 'desktop',
            mode: 'interior',
            unit: preset.unitId,
            presetId: preset.id,
            file: desktopFile
          });

          // Mobile capture: capture all if filtering by --room, otherwise 1 representative preset per unit
          if (roomNeedle || !mobileCapturedUnits.has(preset.unitId)) {
            mobileCapturedUnits.add(preset.unitId);
            await mobilePage.evaluate(
              ({ unit, idx }) =>
                window.__APP_VERIFY__.setState({
                  unit,
                  mode: 'interior',
                  preset: 'current',
                  presetIdx: idx
                }),
              { unit: preset.unitId, idx: preset.idx }
            );
            const mobileFile = path.join(mobileDir, `interior_${preset.unitId}_${preset.id}.png`);
            await mobilePage.screenshot({ path: mobileFile });
            captured.push({
              viewport: 'mobile',
              mode: 'interior',
              unit: preset.unitId,
              presetId: preset.id,
              file: mobileFile
            });
          }

          // Contact sheet if reference photo exists
          const refRel = preset.referencePhoto || PRESET_REF_FALLBACK[preset.id] || null;
          if (refRel && availableRefs.has(refRel)) {
            const sheetFile = path.join(sheetsDir, `${preset.unitId}_${preset.id}.png`);
            await buildContactSheet(sheetPage, {
              refUrl: `${baseUrl}/__dev/reference/${encodeRefPath(refRel)}`,
              renderPngBase64: shotBuf.toString('base64'),
              title: `${preset.unitId} · ${preset.id} — ${preset.label}`,
              refLabel: refRel,
              outPath: sheetFile
            });
            captured.push({
              viewport: 'sheet',
              mode: 'interior',
              unit: preset.unitId,
              presetId: preset.id,
              referencePhoto: refRel,
              file: sheetFile
            });
          }
        }
      }

      const summary = {
        timestamp: new Date().toISOString(),
        baseline: opts.baseline,
        unit: opts.unit,
        room: opts.room || null,
        mode: opts.mode,
        totalCaptures: captured.length,
        consoleErrors,
        captures: captured.map(c => ({
          ...c,
          file: path.relative(ROOT_DIR, c.file).replace(/\\/g, '/')
        }))
      };
      fs.writeFileSync(path.join(outRoot, 'summary.json'), JSON.stringify(summary, null, 2) + '\n');

      console.log(
        `verify:room captured ${captured.length} images into ${path.relative(ROOT_DIR, outRoot)} (errors: ${consoleErrors.length})`
      );
      if (consoleErrors.length > 0) {
        console.error('Console / Page Errors detected:\n' + consoleErrors.join('\n'));
        process.exitCode = 1;
      }
    } finally {
      await browser.close();
    }
  } catch (err) {
    console.error('verify:room failed:', err);
    const stderr = getStderr();
    if (stderr) console.error('Vite stderr:\n' + stderr);
    process.exitCode = 1;
  } finally {
    viteProc.kill();
  }
}

main();
