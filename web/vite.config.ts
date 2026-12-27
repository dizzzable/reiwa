import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import { resolve } from 'path'

export default defineConfig({
  optimizeDeps: { exclude: ['@paper-design/shaders-react'] },
  plugins: [
    {
      // Paper 0.0.77 passes a freshly created Image directly to WebGL.
      // WebKit can still be decoding it. Pass the same embedded data URL
      // through Paper's own async image loader, without any remote fetch.
      name: 'paper-wait-for-noise-texture',
      enforce: 'pre',
      transform(code, id) {
        const file = id.replaceAll('\\', '/').split('?')[0]
        if (!/\/@paper-design\/shaders-react\/dist\/shaders\/(warp|grain-gradient|metaballs)\.js$/.test(file)) return
        const direct = 'u_noiseTexture: getShaderNoiseTexture()'
        if (!code.includes(direct)) return
        return { code: code.replace(direct, direct + '?.src'), map: null }
      },
    },
    react(),
    tailwindcss(),
    VitePWA({
      strategies: 'injectManifest',
      integration: {
        // Keep the worker in one file using Vite 8's output option.
        configureCustomSWViteBuild({ build }) {
          const output = build?.rollupOptions?.output
          if (output && !Array.isArray(output) && output.inlineDynamicImports === true) {
            delete output.inlineDynamicImports
            output.codeSplitting = false
          }
        },
      },
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'autoUpdate',
      injectRegister: false,
      manifest: false, // We use our own manifest.webmanifest in public/
      injectManifest: {
        // ── THE INSTALL DOWNLOADS THE SHELL, NOT THE WHOLE BUILD ──────────
        //
        // This used to precache every JS/CSS/font the build emits: 283 files,
        // ~5 MB, fetched by the service worker right after the first load — on
        // the same connection the customer's page is still using. On a phone
        // that is seconds of contended bandwidth for screens they may never
        // open.
        //
        // Only the shell is precached now: the document, its entry bundle and
        // stylesheet, the pre-paint theme script, the Telegram loader, the PWA
        // manifest and the icons. Every other chunk is hashed and immutable, so
        // the static-assets route (`src/sw.ts`) caches it cache-first on the
        // first request that needs it — same offline behaviour, without paying
        // for the whole app up front.
        globPatterns: [
          'index.html',
          'manifest.webmanifest',
          'theme-bootstrap.js',
          'telegram-webapp-loader.js',
          'icons/**/*',
          'assets/index-*.js',
          'assets/index-*.css',
        ],
        // 271 country flags, ~2 MB, of which a customer sees the handful their
        // operator actually uses. Precaching them would make every first load
        // pay for all of them; the browser fetches each one on demand instead.
        globIgnores: ['**/flags/**'],
      },
      devOptions: {
        enabled: true,
        type: 'module',
      },
    }),
  ],
  resolve: {
    alias: {
      '@': resolve(import.meta.dirname, './src'),
    },
  },
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/api': {
        target: process.env.VITE_API_PROXY_TARGET ?? 'http://localhost:5000',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    // ── No `<link rel="modulepreload">` ───────────────────────────────────────
    //
    // Vite emits one per static import of the entry chunk — a dozen vendor
    // chunks. With this service worker every one of them is DISCARDED, and
    // Chrome says so out loud: "a preload is found, but is not used because it
    // is a cross-world service worker resource mismatch", once per chunk, plus
    // "preloaded ... but not used within a few seconds" for each again.
    //
    // The cause is ours and deliberate elsewhere: `sw.ts` calls `skipWaiting()`
    // on install and `clients.claim()` on activate, so a new worker takes over
    // a page that is already loading. The preloads went out before the claim
    // and the module requests after it, and a preload fetched in one "world"
    // cannot be matched to a request made in the other. That happens on every
    // first visit and after every deploy — exactly the loads a preload was
    // meant to help.
    //
    // The bytes barely matter: `/assets/*` is immutable for a year, so the
    // second fetch is a cache read. What it cost was the optimisation itself,
    // which never applied, and ~130 warnings per load that buried real console
    // errors. Turning the hints off leaves the vendor chunks to the service
    // worker's own cache-first route, which serves them from Cache Storage for
    // everyone except a first-ever visitor — who now pays one extra round trip
    // of waterfall instead of a preload that was going to be thrown away.
    //
    // Keeping the claim and dropping the hints, rather than the reverse: an
    // update that lands on the next navigation is worth more than a marginally
    // faster first paint.
    modulePreload: false,
    // The largest chunk is the three.js / react-three-fiber bundle used by a
    // handful of WebGL card effects. Every effect is `React.lazy`, so that
    // bundle is ONLY fetched when a card actually mounts such an effect — it
    // never blocks first paint. Keep the warning ceiling a touch above it so
    // the intentional lazy payload is quiet while real regressions still warn.
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      input: resolve(import.meta.dirname, 'index.html'),
      output: {
        // Pull stable third-party libraries out of the main entry into their
        // own long-lived, cacheable vendor chunks. This shrinks the app
        // `index` chunk and lets browsers reuse vendors across deploys (app
        // code changes far more often than these libraries).
        //
        // NOTE: three.js / @react-three / postprocessing / ogl are deliberately
        // NOT grouped here — they are reachable only through `React.lazy`
        // effect modules, so leaving them to split naturally keeps each
        // lazily-loaded effect payload small instead of forcing one giant
        // vendor chunk.
        //
        // ── WHY `codeSplitting` AND NOT `manualChunks` ────────────────────
        //
        // `manualChunks` is only half-honoured by this bundler: it named the
        // vendor chunks, but `react/jsx-runtime` — the one module EVERY chunk
        // imports — ended up inside `motion-vendor`. So every page, the entry
        // included, imported the 131 KB framer-motion chunk for its JSX
        // runtime. Pinning the runtime with a `manualChunks` rule changed
        // nothing (same chunk hashes). Explicit groups with priorities are the
        // supported form, and the react group claims the runtime first.
        codeSplitting: {
          groups: [
            // jsx-runtime / jsx-dev-runtime live here — priority over every
            // other group, so no other chunk can swallow them.
            {
              name: 'react-vendor',
              test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/,
              priority: 100,
            },
            { name: 'lottie-vendor', test: /[\\/]node_modules[\\/]lottie-web[\\/]/, priority: 90 },
            {
              name: 'router-vendor',
              test: /[\\/]node_modules[\\/](react-router|react-router-dom|@remix-run)[\\/]/,
              priority: 90,
            },
            { name: 'query-vendor', test: /[\\/]node_modules[\\/]@tanstack[\\/]/, priority: 90 },
            {
              name: 'i18n-vendor',
              test: /[\\/]node_modules[\\/](i18next|react-i18next)[\\/]/,
              priority: 90,
            },
            {
              name: 'motion-vendor',
              test: /[\\/]node_modules[\\/](motion|framer-motion)[\\/]/,
              priority: 90,
            },
            {
              name: 'radix-vendor',
              test: /[\\/]node_modules[\\/](radix-ui|@radix-ui)[\\/]/,
              priority: 90,
            },
            { name: 'qrcode-vendor', test: /[\\/]node_modules[\\/]qrcode[\\/]/, priority: 90 },
            // Keep the extension validator and globe projection off ordinary routes.
            { name: 'extension-schema', test: /[\\/]node_modules[\\/]zod[\\/]/, priority: 90 },
            { name: 'globe-geo', test: /[\\/]node_modules[\\/](d3-geo|d3-array|internmap)[\\/]/, priority: 90 },
            // Everything else, except the WebGL effects left to split
            // naturally (see the note above).
            {
              name: 'vendor',
              test: (id: string) =>
                id.includes('node_modules') &&
                !/[\\/]node_modules[\\/](three|@react-three|postprocessing|ogl)([\\/]|$)/.test(id),
              priority: 0,
            },
          ],
        },
      },
    },
  },
})
