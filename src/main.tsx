import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { game } from '@game'
import './index.css'
import App from './App.tsx'

document.documentElement.style.setProperty('--watermark', `url("${game.watermarkUrl}")`)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
