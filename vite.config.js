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

export default defineConfig({
  base: './',
  plugins: [injectProductionSecurityMeta()],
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
      deny: ['.env', '.env.*', '*.{crt,pem}', 'reference/**', 'legacy/**', '.git/**']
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
          if (
            norm.endsWith('/src/data/composeEstate.js') ||
            norm.endsWith('/src/data/estate.json') ||
            norm.endsWith('/src/data/houses/1b.json') ||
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
