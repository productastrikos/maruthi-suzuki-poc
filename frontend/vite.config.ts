import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'

// The dashboard talks to the backend through VITE_API_URL (.env / .env.production).
// Dev server port comes from VITE_DEV_PORT so nothing is hardcoded here.
// Two pages: the dashboard (index.html, /) and the shop-floor phone app (app/index.html, /app/).
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  return {
    plugins: [react()],
    base: './',
    server: { port: env.VITE_DEV_PORT ? Number(env.VITE_DEV_PORT) : undefined },
    preview: { port: env.VITE_DEV_PORT ? Number(env.VITE_DEV_PORT) : undefined },
    build: {
      outDir: 'dist', chunkSizeWarningLimit: 1200,
      rollupOptions: {
        input: {
          main: fileURLToPath(new URL('./index.html', import.meta.url)),
          app: fileURLToPath(new URL('./app/index.html', import.meta.url)),
        },
      },
    },
  }
})
