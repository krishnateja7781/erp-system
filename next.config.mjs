/** @type {import('next').NextConfig} */

const isDev = process.env.NODE_ENV !== 'production';

// Supabase project origin (REST, Auth, Storage) and its realtime websocket.
// Read from the env so switching Supabase projects needs no code change.
const supabaseOrigin = (() => {
  try {
    return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || '').origin;
  } catch {
    return '';
  }
})();
const supabaseWs = supabaseOrigin.replace(/^http/, 'ws');

/**
 * Content-Security-Policy: limits where scripts, styles, images and network calls
 * may come from, so injected markup can't load an attacker's script or send data
 * elsewhere. 'unsafe-inline' for scripts is needed by Next.js's inline bootstrap
 * (a nonce-based policy would force every page to render dynamically);
 * 'unsafe-eval' only in development, for hot reload.
 *
 * Not set yet (need a real HTTPS domain): Strict-Transport-Security,
 * upgrade-insecure-requests.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  // Profile pictures / book covers come from Supabase Storage and Google Books.
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  `connect-src 'self' ${supabaseOrigin} ${supabaseWs}`.trim(),
  // html2canvas renders into a same-origin iframe; PDFs preview as blob: URLs.
  "frame-src 'self' blob:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const nextConfig = {
  // Self-contained server bundle (Docker / any Node host).
  output: 'standalone',

  // Don't advertise the framework (X-Powered-By: Next.js) to scanners.
  poweredByHeader: false,

  serverExternalPackages: ['@supabase/ssr'],

  experimental: {
    // Bulk attendance / CSV uploads can exceed the 1 MB default.
    serverActions: { bodySizeLimit: '10mb' },
  },

  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: csp },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
        ],
      },
    ];
  },

  // Type errors must fail the build — never ship code that doesn't typecheck.
  typescript: { ignoreBuildErrors: false },
};

export default nextConfig;
