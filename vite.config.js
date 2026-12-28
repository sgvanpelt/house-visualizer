import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const PRODUCTION_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'"
].join('; ');

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin'
};

function injectProductionSecurityMeta() {
  return {
    name: 'inject-production-security-meta',
    apply: 'build',
    transformIndexHtml(html) {
      const metaBlock = [
        `  <meta http-equiv="Content-Security-Policy" content="${PRODUCTION_CSP}" />`,
        '  <meta name="referrer" content="strict-origin-when-cross-origin" />'
      ].join('\n');
      return html.replace('<head>', `<head>\n${metaBlock}`);
    }
  };
}

const REF_IMAGE_MIME = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp'
};

function devReferenceMiddleware() {
  const refRoot = path.resolve(__dirname, 'reference');
  return {
    name: 'dev-reference-middleware',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const rawUrl = (req.url || '').split('?')[0];
        if (rawUrl !== '/__dev/reference-list.json' && !rawUrl.startsWith('/__dev/reference/')) {
          let decodedPath = rawUrl;
          try {
            decodedPath = decodeURIComponent(rawUrl);
          } catch {
            decodedPath = rawUrl;
          }
          const normalized = decodedPath.replace(/\\/g, '/').replace(/\/+/g, '/');
          const segments = normalized.split('/').filter(Boolean);
          if (
            segments.some(
              seg =>
                seg === 'reference' ||
                seg === 'legacy' ||
                seg === '.git' ||
                seg === '.env' ||
                seg.startsWith('.env.')
            ) ||
            /\.(?:crt|pem)$/i.test(normalized)
          ) {
            res.statusCode = 403;
            res.end('Forbidden');
            return;
          }
          return next();
        }
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          res.statusCode = 405;
          res.end('Method Not Allowed');
          return;
        }

        if (rawUrl === '/__dev/reference-list.json') {
          let referenceDir;
          try {
            referenceDir = fs.realpathSync(refRoot);
          } catch {
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('Cache-Control', 'no-store');
            res.end('[]');
            return;
          }

          const files = [];
          const walk = dir => {
            let entries;
            try {
              entries = fs.readdirSync(dir, { withFileTypes: true });
            } catch {
              return;
            }
            for (const entry of entries) {
              const full = path.join(dir, entry.name);
              let real;
              try {
                real = fs.realpathSync(full);
              } catch {
                continue;
              }
              if (!real.startsWith(referenceDir + path.sep)) continue;
              if (entry.isDirectory()) {
                walk(real);
              } else if (entry.isFile()) {
                const ext = path.extname(entry.name).toLowerCase();
                if (REF_IMAGE_MIME[ext]) {
                  files.push(path.relative(referenceDir, real).replace(/\\/g, '/'));
                }
              }
            }
          };
          walk(referenceDir);
          files.sort((a, b) => a.localeCompare(b));

          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.end(req.method === 'HEAD' ? undefined : JSON.stringify(files));
          return;
        }

        const encodedRel = rawUrl.slice('/__dev/reference/'.length);
        let decodedRel;
        try {
          decodedRel = decodeURIComponent(encodedRel);
        } catch {
          res.statusCode = 400;
          res.end('Bad Request');
          return;
        }

        if (decodedRel.includes('\0')) {
          res.statusCode = 400;
          res.end('Bad Request');
          return;
        }
        if (!decodedRel || decodedRel.trim() === '') {
          res.statusCode = 404;
          res.end('Not Found');
          return;
        }
        if (path.isAbsolute(decodedRel) || decodedRel.startsWith('/') || decodedRel.startsWith('\\')) {
          res.statusCode = 403;
          res.end('Forbidden');
          return;
        }

        let referenceDir;
        try {
          referenceDir = fs.realpathSync(refRoot);
        } catch {
          res.statusCode = 404;
          res.end('Not Found');
          return;
        }

        const resolved = path.resolve(referenceDir, decodedRel);
        if (!resolved.startsWith(referenceDir + path.sep)) {
          res.statusCode = 403;
          res.end('Forbidden');
          return;
        }

        let realResolved;
        try {
          realResolved = fs.realpathSync(resolved);
        } catch (err) {
          res.statusCode = err?.code === 'ENOENT' || err?.code === 'ENOTDIR' ? 404 : 400;
          res.end(res.statusCode === 404 ? 'Not Found' : 'Bad Request');
          return;
        }

        if (!realResolved.startsWith(referenceDir + path.sep)) {
          res.statusCode = 403;
          res.end('Forbidden');
          return;
        }

        let stat;
        try {
          stat = fs.statSync(realResolved);
        } catch {
          res.statusCode = 404;
          res.end('Not Found');
          return;
        }
        if (!stat.isFile()) {
          res.statusCode = 404;
          res.end('Not Found');
          return;
        }

        const ext = path.extname(realResolved).toLowerCase();
        const mime = REF_IMAGE_MIME[ext];
        if (!mime) {
          res.statusCode = 404;
          res.end('Not Found');
          return;
        }

        fs.readFile(realResolved, (err, data) => {
          if (err) {
            res.statusCode = err.code === 'ENOENT' ? 404 : 500;
            res.end(res.statusCode === 404 ? 'Not Found' : 'Internal Server Error');
            return;
          }
          res.statusCode = 200;
          res.setHeader('Content-Type', mime);
          res.setHeader('Cache-Control', 'no-store');
          res.setHeader('Content-Length', String(data.length));
          res.end(req.method === 'HEAD' ? undefined : data);
        });
      });
    }
  };
}

export default defineConfig({
  base: './',
  plugins: [injectProductionSecurityMeta(), devReferenceMiddleware()],
  resolve: {
    alias: [
      {
        find: /^three$/,
        replacement: path.resolve(__dirname, 'node_modules/three/src/Three.js')
      }
    ]
  },
  server: {
    host: process.env.VITE_DEV_HOST === 'true',
    port: 5173,
    headers: SECURITY_HEADERS,
    fs: {
      strict: true,
      deny: ['**/.env*', '**/*.{crt,pem}', '**/reference/**', '**/legacy/**', '**/.git/**']
    }
  },
  preview: {
    host: process.env.VITE_PREVIEW_HOST === 'true',
    port: 4173,
    headers: {
      ...SECURITY_HEADERS,
      'Content-Security-Policy': `${PRODUCTION_CSP}; frame-ancestors 'none'`
    }
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          const norm = id.replace(/\\/g, '/');
          if (
            norm.includes('node_modules/three/examples/jsm/postprocessing/') ||
            norm.includes('node_modules/three/examples/jsm/shaders/') ||
            norm.endsWith('/src/scene/postProcessing.js')
          ) {
            return 'three-post';
          }
          if (norm.includes('node_modules/three/examples/jsm/')) {
            return 'three-addons';
          }
          if (
            norm.includes('node_modules/three/src/renderers/shaders/ShaderChunk/')
          ) {
            return 'three-core-shaders';
          }
          if (
            norm.includes('node_modules/three/src/') ||
            norm.includes('node_modules/three/build/')
          ) {
            return 'three-core';
          }
          if (
            norm.endsWith('/src/editor/renovationStudio.js') ||
            norm.endsWith('/src/utils/houseValidation.js')
          ) {
            return 'editor';
          }
          if (norm.includes('/src/data/houses/1a/')) {
            return '1a';
          }
          if (norm.includes('/src/data/houses/1c/')) {
            return '1c';
          }
          if (norm.includes('/src/data/houses/135/')) {
            return '135';
          }
          if (
            norm.endsWith('/src/data/composeEstate.js') ||
            norm.endsWith('/src/data/estate.json') ||
            norm.includes('/src/data/houses/1b/') ||
            norm.endsWith('/src/materials/proceduralMaterials.js') ||
            norm.endsWith('/src/scene/wallBuilder.js')
          ) {
            return 'scene-base';
          }
          return undefined;
        }
      }
    }
  }
});
