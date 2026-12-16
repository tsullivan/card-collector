import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { setGame } from './games/current.ts'
import { gameFromPath, loadGame } from './games/registry.ts'
import { Landing } from './Landing.tsx'

const root = createRoot(document.getElementById('root')!)
const id = gameFromPath(window.location.pathname)

if (!id) {
  root.render(
    <StrictMode>
      <Landing search={window.location.search} />
    </StrictMode>,
  )
} else {
  const game = await loadGame(id)
  setGame(game)
  document.title = game.name
  document.documentElement.style.setProperty('--watermark', `url("${game.watermarkUrl}")`)
  // Loaded only now, as parts of the app read the game as soon as they're imported.
  const { default: App } = await import('./App.tsx')
  root.render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}
