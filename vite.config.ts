import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import { viteSingleFile } from 'vite-plugin-singlefile'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import { execSync } from 'node:child_process'

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string }

// SINGLEFILE=1 builds a self-contained preview (no service worker).
const single = process.env.SINGLEFILE === '1'
const BUILD_TIME = new Date().toISOString()
/** The latest commit's title, shown as "What's new" in the update popup. */
const NOTE = (() => { try { return execSync('git log -1 --format=%s', { encoding: 'utf8' }).trim() } catch { return '' } })()

/** Bill-scanner libraries. Large, so they are kept out of the offline precache. */
const SCANNER_LIBS = /node_modules[\\/](@paddleocr|onnxruntime|@techstark|clipper-lib|js-yaml|pdfjs-dist)/

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __BUILD_TIME__: JSON.stringify(BUILD_TIME),
    // Netlify sets COMMIT_REF during builds.
    __COMMIT__: JSON.stringify((process.env.COMMIT_REF ?? '').slice(0, 7)),
  },
  resolve: single ? { alias: { 'virtual:pwa-register': fileURLToPath(new URL('./src/pwa-register-stub.ts', import.meta.url)) } } : undefined,
  // The OCR package finds its worker by relative URL, so the dev server must not pre-bundle it.
  optimizeDeps: {
    exclude: ['@paddleocr/paddleocr-js'],
    include: [
      '@paddleocr/paddleocr-js > @techstark/opencv-js',
      '@paddleocr/paddleocr-js > clipper-lib',
      '@paddleocr/paddleocr-js > js-yaml',
    ],
  },
  build: {
    rolldownOptions: {
      output: {
        chunkFileNames: (chunk) =>
          chunk.moduleIds.some((id) => SCANNER_LIBS.test(id)) ? 'ocr/[name]-[hash].js' : 'assets/[name]-[hash].js',
      },
    },
  },
  plugins: [
    react(),
    tailwindcss(),
    // /version.json lets the app ask which build is live (see src/pwa.ts).
    {
      name: 'kenledger-version',
      generateBundle() {
        if (single) return
        this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ built: BUILD_TIME, note: NOTE, commit: (process.env.COMMIT_REF ?? '').slice(0, 7) }) })
      },
    },
    single
      ? viteSingleFile()
      : VitePWA({
          // 'prompt' = no surprise reloads: UpdateBanner asks before switching pages over.
          registerType: 'prompt',
          injectRegister: false,
          includeAssets: ['favicon.png', 'logo.png', 'icons/*.png'],
          manifest: {
            name: 'Kenledger',
            short_name: 'Kenledger',
            description: 'A calm, private notebook for your money.',
            theme_color: '#174C3B',
            background_color: '#F5F2E9',
            display: 'standalone',
            start_url: '/',
            scope: '/',
            icons: [
              { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
              { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
              { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
            ],
          },
          workbox: {
            globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
            globIgnores: ['**/node_modules/**/*', '**/ocr/**', '**/worker-entry*', '**/pdf.worker*'],
            navigateFallback: '/index.html',
            navigateFallbackDenylist: [/^\/api\//],
            cleanupOutdatedCaches: true,
            // Scanner code and models are cached the first time a bill is scanned.
            runtimeCaching: [
              {
                urlPattern: /\/(ocr\/.+|assets\/(worker-entry|pdf\.worker).+)$/,
                handler: 'CacheFirst',
                options: { cacheName: 'scanner-code', expiration: { maxEntries: 20 }, cacheableResponse: { statuses: [200] } },
              },
              {
                urlPattern: /^https:\/\/cdn\.jsdelivr\.net\/npm\/onnxruntime-web.*/,
                handler: 'CacheFirst',
                options: { cacheName: 'scanner-runtime', expiration: { maxEntries: 8 }, cacheableResponse: { statuses: [200] } },
              },
              {
                urlPattern: /^https:\/\/paddle-model-ecology\.bj\.bcebos\.com\/.*/,
                handler: 'CacheFirst',
                options: { cacheName: 'scanner-models', expiration: { maxEntries: 6 }, cacheableResponse: { statuses: [200] } },
              },
            ],
            // Take over as soon as a new version downloads. Otherwise it waits for
            // every Kenledger tab to close, which on a phone can be never.
            skipWaiting: true,
            clientsClaim: true,
          },
        }),
  ],
})
