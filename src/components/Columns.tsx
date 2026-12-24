import { useLayoutEffect, useRef } from 'react'
import type { ReactNode } from 'react'

/**
 * The workspace's two columns: the search box and list on the left, the panel on the right.
 * Side by side, each column scrolls by itself. Stacked, they scroll together.
 */
export function Columns({ search, main, aside }: { search: ReactNode; main: ReactNode; aside: ReactNode }) {
  // The search box stays at the top of its column, and the grid's header sticks just below it.
  // Its height changes with zoom and wrapping, so measure it into `--search-height` for them.
  const searchAreaRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const area = searchAreaRef.current
    if (!area) return
    const measure = () => area.parentElement?.style.setProperty('--search-height', `${area.offsetHeight}px`)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(area)
    return () => observer.disconnect()
  }, [])

  return (
    // The scrolling areas are `relative` so that they contain screen-reader-only text, and
    // padded so that focus rings (3px, 2px out) and the panel's flash aren't cut off at the sides.
    <div data-scroller className="relative -mx-1.5 min-h-0 flex-1 overflow-y-auto md:grid md:grid-cols-[minmax(0,1fr)_var(--sidebar-width)] md:grid-rows-[minmax(0,1fr)] md:gap-2 md:overflow-clip">
      <main data-scroller className="relative px-1.5 py-1 md:min-h-0 md:overflow-y-auto">
        {/*
          `-top-1` covers the column's padding, so tiles can't show above the search box. The
          shadow, in the page colour, covers the pixel that rounding can leave above it at some
          zoom levels and screens.
        */}
        <div
          ref={searchAreaRef}
          className="sticky -top-1 z-10 -mt-1 bg-slate-50 pt-1 shadow-[0_-0.25rem_0_var(--color-slate-50)] dark:bg-slate-950 dark:shadow-[0_-0.25rem_0_var(--color-slate-950)]"
        >
          {search}
        </div>
        {main}
      </main>
      <aside className="relative mt-2 px-1.5 py-1 md:mt-0 md:min-h-0 md:overflow-y-auto">{aside}</aside>
    </div>
  )
}
