import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { tileId } from '../components/tiles.ts'
import { entryId } from '../lib/viewHistory.ts'

/** How far down each scrolling column was, for each history entry. */
export type ScrollMemory = Map<string, number[]>

/** As in `useReveal`: tiles take a few frames to reach their real height. */
const FRAMES = 8

const scrollers = () => [...document.querySelectorAll<HTMLElement>('[data-scroller]')]

/**
 * Keeps the columns' scroll for the current history entry while a grid is open, and puts it back
 * when Back or Forward returns to that entry.
 */
export function useScrollMemory(memory: ScrollMemory, open: boolean, startsFromHistory: boolean) {
  // What the entry this mode started from had.
  const [initial] = useState(() => (startsFromHistory ? { tops: memory.get(entryId() ?? '') ?? null } : null))
  /** What to put back once the grid is open. */
  const wanted = useRef<{ tops: number[] | null } | null>(initial)
  const frame = useRef(0)

  useLayoutEffect(() => {
    if (!open) return
    const record = () => {
      const id = entryId()
      if (id) memory.set(id, scrollers().map((el) => el.scrollTop))
    }
    // Scrolling doesn't bubble, so it's caught on the way down.
    document.addEventListener('scroll', record, true)
    return () => document.removeEventListener('scroll', record, true)
  }, [memory, open])

  /** Call on Back or Forward, before anything changes: notes the entry's scroll. */
  const recall = useCallback(() => {
    wanted.current = { tops: memory.get(entryId() ?? '') ?? null }
  }, [memory])

  /** Call after each render. With no scroll kept, such as after a reload, shows the active card. */
  const restore = (activeId: string | null) => {
    if (!open || !wanted.current) return
    const { tops } = wanted.current
    wanted.current = null
    cancelAnimationFrame(frame.current)
    let left = FRAMES
    const apply = () => {
      if (tops) scrollers().forEach((el, i) => (el.scrollTop = tops[i] ?? 0))
      else if (activeId) document.getElementById(tileId(activeId))?.scrollIntoView?.({ block: 'nearest' })
      if (left-- > 0) frame.current = requestAnimationFrame(apply)
    }
    apply()
  }

  return { recall, restore }
}
