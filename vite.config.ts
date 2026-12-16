import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import type { GameMeta } from './src/games/types.ts'

// `GAME=… npm run dev` picks the card game. Shared code imports it as `@game`.
const gameDir = resolve(import.meta.dirname, 'src/games', process.env.GAME || 'mtg')
const { meta } = (await import(pathToFileURL(resolve(gameDir, 'meta.ts')).href)) as { meta: GameMeta }

export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'game-title',
      transformIndexHtml: { order: 'pre' as const, handler: (html: string) => html.replace('%GAME_NAME%', meta.name) },
    },
  ],
  resolve: { alias: { '@game': gameDir } },
  // Google only accepts sign-ins from the exact address registered for the app.
  server: { port: mode === 'fake' ? meta.fakePort : meta.port, strictPort: true },
  // So `npm run preview` serves a build there too. It takes `strictPort` from above.
  preview: { port: meta.port },
  test: {
    include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.ts', 'apps-script/**/*.test.ts'],
  },
}))
