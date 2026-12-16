import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss()],
  // Google only accepts sign-ins from the exact address registered for the app. Fake mode has its
  // own, so its stored settings and queue stay apart.
  server: { port: mode === 'fake' ? 5174 : 5173, strictPort: true },
  // So `npm run preview` serves a build there too. It takes `strictPort` from above.
  preview: { port: 5173 },
  test: {
    include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.ts', 'apps-script/**/*.test.ts'],
    setupFiles: ['src/test/setup.ts'],
  },
}))
