// The installable web app (phones, via the browser) and `npm run dev:web`.
// The preload bridge is replaced by src/renderer/src/platform/web-shim.ts.
// `npm run build:web` writes out/web; CRANKHOG_WEB_BASE sets the path it is
// served from (GitHub Pages serves it under /CrankHog/).
import { resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import pkg from './package.json' with { type: 'json' }

/** Manifest, icons and home-screen tags: the web build only, so the desktop app's page is unchanged. */
function installable(): Plugin {
  return {
    name: 'crankhog-installable',
    transformIndexHtml: {
      order: 'post',
      handler: (html) =>
        html.replace(
          '</head>',
          [
            '<link rel="manifest" href="manifest.webmanifest" />',
            '<meta name="theme-color" content="#111d36" />',
            '<meta name="apple-mobile-web-app-capable" content="yes" />',
            '<meta name="mobile-web-app-capable" content="yes" />',
            '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />',
            '<meta name="apple-mobile-web-app-title" content="CrankHog" />',
            '<link rel="apple-touch-icon" href="icons/apple-touch-icon.png" />',
            '<link rel="icon" type="image/png" sizes="192x192" href="icons/icon-192.png" />',
            '</head>',
          ].join('\n    '),
        ),
    },
  }
}

// The cloud project for the web and iPhone builds, where the page itself talks
// to Supabase (platform/web-shim.ts). The publishable key is public by design.
const cloud =
  process.env.CRANKHOG_SUPABASE_URL && process.env.CRANKHOG_SUPABASE_KEY ? { url: process.env.CRANKHOG_SUPABASE_URL, key: process.env.CRANKHOG_SUPABASE_KEY } : null

export default defineConfig({
  root: resolve(__dirname, 'src/renderer'),
  base: process.env.CRANKHOG_WEB_BASE ?? '/',
  publicDir: resolve(__dirname, 'src/renderer/web-public'),
  resolve: {
    alias: {
      '@core': resolve(__dirname, 'src/core'),
      '@shared': resolve(__dirname, 'src/shared'),
      '@renderer': resolve(__dirname, 'src/renderer/src'),
      '@cloud': resolve(__dirname, 'src/cloud'),
    },
  },
  define: { __CRANKHOG_WEB__: 'true', __CRANKHOG_VERSION__: JSON.stringify(pkg.version), __CRANKHOG_CLOUD__: JSON.stringify(cloud) },
  plugins: [react(), tailwindcss(), installable()],
  server: { port: 5198, strictPort: true },
  build: {
    // the iPhone app's copy builds to out/ios-web (CRANKHOG_WEB_OUT), next to the Pages one
    outDir: resolve(__dirname, process.env.CRANKHOG_WEB_OUT ?? 'out/web'),
    emptyOutDir: true,
    // the phone app is one page; the mini-HUD is desktop-only
    rollupOptions: { input: { index: resolve(__dirname, 'src/renderer/index.html') } },
  },
})
