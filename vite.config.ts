import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// Guard against stale cached HTML requesting vite-plugin-pwa's dev entry script when HMR is disabled
const pwaDevStubPlugin = {
  name: 'pwa-dev-stub',
  apply: 'serve' as const,
  configureServer(server: {
    middlewares: {
      use: (
        fn: (
          req: { url?: string },
          res: { statusCode: number; setHeader: (k: string, v: string) => void; end: (b: string) => void },
          next: () => void
        ) => void
      ) => void;
    };
  }) {
    server.middlewares.use((req, res, next) => {
      if (req.url && req.url.startsWith('/@vite-plugin-pwa/pwa-entry-point-loaded')) {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/javascript');
        res.setHeader('Cache-Control', 'no-store, max-age=0');
        res.end('// PWA dev entry disabled when HMR is off\n');
        return;
      }
      if (req.url && req.url.startsWith('/dev-sw.js')) {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/javascript');
        res.setHeader('Cache-Control', 'no-store, max-age=0');
        res.end(
          "self.addEventListener('install', () => self.skipWaiting());\nself.addEventListener('activate', () => self.registration.unregister());\n"
        );
        return;
      }
      next();
    });
  },
};

export default defineConfig(({ command }) => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      ...(command === 'serve'
        ? [pwaDevStubPlugin]
        : [
            VitePWA({
              strategies: 'generateSW',
              registerType: 'autoUpdate',
              // Use explicit public/manifest.json without generating a duplicate manifest
              manifest: false,
              includeAssets: [
                'favicon.ico',
                'icon.svg',
                'apple-touch-icon.png',
                'pwa-192x192.png',
                'pwa-512x512.png',
                'pwa-maskable-512x512.png',
              ],
              workbox: {
                // Cache ONLY the static app shell
                globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
                maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
                navigateFallbackDenylist: [/^\/api\//],
                cleanupOutdatedCaches: true,
                runtimeCaching: [
                  // Never cache local ESP32 LAN HTTP, API calls, or MQTT cloud endpoints
                  {
                    urlPattern: ({ url }) =>
                      url.pathname.startsWith('/api/') ||
                      url.hostname.endsWith('.emqxsl.com') ||
                      url.hostname.endsWith('.local') ||
                      /^(127\.0\.0\.1|localhost|10\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(
                        url.hostname
                      ),
                    handler: 'NetworkOnly',
                  },
                  // Cache Google Fonts long-term
                  {
                    urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/i,
                    handler: 'CacheFirst',
                    options: {
                      cacheName: 'jbd-google-fonts',
                      expiration: {
                        maxEntries: 12,
                        maxAgeSeconds: 60 * 60 * 24 * 365,
                      },
                      cacheableResponse: {
                        statuses: [0, 200],
                      },
                    },
                  },
                  // Stale-While-Revalidate for same-origin static assets
                  {
                    urlPattern: ({ request, sameOrigin }) =>
                      sameOrigin &&
                      ['style', 'script', 'image', 'font'].includes(request.destination),
                    handler: 'StaleWhileRevalidate',
                    options: {
                      cacheName: 'jbd-static-assets',
                      expiration: {
                        maxEntries: 60,
                        maxAgeSeconds: 60 * 60 * 24 * 30,
                      },
                    },
                  },
                ],
              },
              devOptions: {
                enabled: false,
                type: 'module',
              },
            }),
          ]),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
