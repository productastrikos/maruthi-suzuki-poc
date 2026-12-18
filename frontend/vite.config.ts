import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// The dashboard talks to the backend through VITE_API_URL (.env / .env.production).
// Dev server port comes from VITE_DEV_PORT so nothing is hardcoded here.
// One page serves the dashboard (/) and the shop-floor phone app (/app…); src/main.tsx picks by path. base is absolute so
// /app/ served by a single-page fallback (serve -s on the server) still finds /assets/….
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  return {
    plugins: [react()],
    base: '/',
    server: { port: env.VITE_DEV_PORT ? Number(env.VITE_DEV_PORT) : undefined },
    preview: { port: env.VITE_DEV_PORT ? Number(env.VITE_DEV_PORT) : undefined },
    build: { outDir: 'dist', chunkSizeWarningLimit: 1200 },
  }
})
