import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { loadEnv } from 'vite'
import { defineConfig } from 'vitest/config'
import { pagesExport } from './scripts/pages/exportPlugin.ts'
import { comicsHelper } from './src/games/comics/server.ts'

export default defineConfig(({ mode }) => ({
  // The comics helper fetches cover pictures, with the GCD account in `.env.local` if there is one.
  plugins: [
    react(),
    tailwindcss(),
    comicsHelper(loadEnv(mode, process.cwd(), 'GCD_'), process.cwd()),
    pagesExport(process.cwd(), mode),
  ],
  // Google only accepts sign-ins from the exact address registered for the app. Fake mode has its
  // own, so its stored settings and queue stay apart.
  server: { port: mode === 'fake' ? 5174 : 5173, strictPort: true },
  // So `npm run preview` serves a build there too. It takes `strictPort` from above.
  preview: { port: 5173 },
  test: {
    include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.ts'],
    setupFiles: ['src/test/setup.ts'],
  },
}))
