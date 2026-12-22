import { useCallback, useEffect, useRef } from 'react'
import { tileId } from '../components/tiles.ts'

/** Frames it takes for a list that just changed to settle, and a few more (about a tenth of a second). */
const FRAMES = 8

/**
 * Scrolls a card's tile into sight, for after the list around it changes. Tiles have a guessed
 * height until they're drawn, and the search box's height is measured a frame late, so the tile
 * can still move after the first scroll. It's followed until that settles.
 */
export function useReveal(): (id: string) => void {
  const frameRef = useRef(0)
  useEffect(() => () => cancelAnimationFrame(frameRef.current), [])
  return useCallback((id: string) => {
    cancelAnimationFrame(frameRef.current)
    let left = FRAMES
    const look = () => {
      document.getElementById(tileId(id))?.scrollIntoView?.({ block: 'nearest' })
      if (left-- > 0) frameRef.current = requestAnimationFrame(look)
    }
    look()
  }, [])
}
