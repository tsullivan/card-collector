/** The public, read-only site: one page per game, each showing the last exported snapshot. */
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './site.css'
import { setGame } from '../games/current.ts'
import { loadGame } from '../games/registry.ts'
import { Landing } from '../Landing.tsx'
import { forPages, PUBLISHED, publishedGame } from './games.ts'

const BASE = import.meta.env.BASE_URL
const root = createRoot(document.getElementById('root')!)
const id = publishedGame(window.location.pathname, BASE)

if (!id) {
  root.render(
    <StrictMode>
      <Landing games={PUBLISHED} hrefOf={(game) => `${BASE}${game}/`} />
    </StrictMode>,
  )
} else {
  const game = forPages(await loadGame(id))
  setGame(game)
  document.title = game.name
  document.documentElement.style.setProperty('--watermark', `url("${game.watermarkUrl}")`)
  // Loaded only now, as parts of the app read the game as soon as they're imported.
  const { SnapshotPage } = await import('./SnapshotPage.tsx')
  root.render(
    <StrictMode>
      <SnapshotPage url={`${BASE}data/${id}.json`} home={BASE} />
    </StrictMode>,
  )
}
