import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

// A real dist/app/ folder breaks the phone app on the server: `serve -s` lists the folder instead of answering /app/ with
// index.html. Fail the build if anything would create one (keep /app files at the top level, e.g. /app-sw.js).
const noAppFolder = (): Plugin => ({
  name: 'no-app-folder',
  buildStart() {
    if (existsSync(resolve(__dirname, 'public', 'app'))) {
      throw new Error('public/app/ must not exist: `serve -s` would list it instead of serving the phone app at /app/')
    }
  },
})

// The dashboard talks to the backend through VITE_API_URL (.env / .env.production).
// Dev server port comes from VITE_DEV_PORT so nothing is hardcoded here.
// One page serves the dashboard (/) and the shop-floor phone app (/app…); src/main.tsx picks by path. base is absolute so
// /app/ served by a single-page fallback (serve -s on the server) still finds /assets/….
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  return {
    plugins: [react(), noAppFolder()],
    base: '/',
    server: { port: env.VITE_DEV_PORT ? Number(env.VITE_DEV_PORT) : undefined },
    preview: { port: env.VITE_DEV_PORT ? Number(env.VITE_DEV_PORT) : undefined },
    build: { outDir: 'dist', chunkSizeWarningLimit: 1200 },
  }
})
