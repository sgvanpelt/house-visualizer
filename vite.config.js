import { defineConfig } from 'vite';

const PRODUCTION_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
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
    sourcemap: false
  }
});
