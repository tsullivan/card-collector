/** Builds the public, read-only site. Run it through `npm run pages:build`, which adds the data. */
import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url))

export default defineConfig({
  root: at('src/pages'),
  // The repo's name, which GitHub Pages serves it under.
  base: '/card-collector/',
  plugins: [react(), tailwindcss()],
  // `public/` has the card indexes and the dice icons, which aren't for publishing.
  publicDir: false,
  // `.env.local` stays out of it.
  envDir: false,
  build: { outDir: at('dist-pages'), emptyOutDir: true, target: 'es2023' },
  preview: { port: 5175, strictPort: true },
})
