import { useEffect, useLayoutEffect, useRef } from 'react'
import type { KeyboardEvent, ReactNode, RefObject } from 'react'
import { tileId } from './tiles.ts'

interface Props<T> {
  /** The list's element id. */
  listId: string
  /** The section's and the list's accessible names. */
  sectionLabel: string
  listLabel: string
  title: ReactNode
  /** Shown after the title, such as "3 of 12". */
  count: ReactNode
  /** Between the count and the filter, such as a chip. */
  chips?: ReactNode
  /** After the filter, such as buttons that act on the list. */
  actions?: ReactNode
  items: T[]
  getId: (item: T) => string
  /** A `CardTile`, or a memoized component around one. */
  renderTile: (item: T) => ReactNode
  /** Checkboxes rather than one highlighted choice (see `CardTile`). */
  multiselectable?: boolean
  highlightedId: string | null
  filter: string
  filterLabel: string
  filterPlaceholder: string
  filterRef: RefObject<HTMLInputElement | null>
  /** Updated with the number of columns, for preloading neighbors. */
  columnsRef: RefObject<number>
  emptyText: ReactNode
  onFilterChange: (value: string) => void
  onHighlight: (id: string) => void
  /** Enter in the filter, or on a tile. */
  onEnter: (event: KeyboardEvent<HTMLElement>) => void
  /** Esc with the filter already empty. */
  onBack: () => void
  /** Focus the filter when the grid appears. On unless the grid is there from the start. */
  autoFocus?: boolean
}

/**
 * A grid of card tiles under a sticky header with a filter. Typing stays in the filter; the
 * arrow keys move the highlight across the measured columns, and Esc clears, then goes back.
 */
export function CardGrid<T>(props: Props<T>) {
  const { items, getId, highlightedId, filter, filterRef, columnsRef, autoFocus = true } = props
  const gridRef = useRef<HTMLUListElement>(null)
  const headerRef = useRef<HTMLDivElement>(null)
  const index = items.findIndex((item) => getId(item) === highlightedId)

  useLayoutEffect(() => {
    if (autoFocus) filterRef.current?.focus()
  }, [filterRef, autoFocus])

  const columns = () => {
    const template = gridRef.current ? getComputedStyle(gridRef.current).gridTemplateColumns : ''
    return Math.max(1, template.split(' ').filter((c) => c.endsWith('px')).length)
  }

  useEffect(() => {
    columnsRef.current = columns()
    if (highlightedId) {
      // The header wraps onto two lines in a narrow column, so measure it.
      gridRef.current?.style.setProperty('--header-height', `${headerRef.current?.offsetHeight}px`)
      const tile = document.getElementById(tileId(highlightedId))
      tile?.scrollIntoView?.({ block: 'nearest' })
      // Moving with the arrow keys on a tile takes focus along.
      if (tile && gridRef.current?.contains(document.activeElement)) {
        const target = tile.matches('[data-tile-focus]') ? tile : tile.querySelector<HTMLElement>('[data-tile-focus]')
        target?.focus()
      }
    }
  }, [highlightedId, columnsRef])

  const move = (key: string) => {
    if (index < 0) {
      // Nothing highlighted yet: any arrow starts at the first tile.
      if (items[0]) props.onHighlight(getId(items[0]))
      return
    }
    const cols = columns()
    columnsRef.current = cols
    let next = index
    if (key === 'ArrowLeft') next = index - 1
    else if (key === 'ArrowRight') next = index + 1
    else if (key === 'ArrowUp') next = index >= cols ? index - cols : index
    else {
      // From the second-last row, a short last row is still reachable.
      const lastRow = Math.floor((items.length - 1) / cols)
      if (Math.floor(index / cols) < lastRow) next = Math.min(index + cols, items.length - 1)
    }
    const target = items[next]
    if (target) props.onHighlight(getId(target))
  }

  /** Arrows and Enter, the same in the filter and on a tile. True if handled. */
  const moveOrEnter = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key.startsWith('Arrow')) {
      event.preventDefault()
      move(event.key)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (!event.repeat) props.onEnter(event)
    } else return false
    return true
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (moveOrEnter(event)) return
    if (event.key === 'Escape') {
      event.preventDefault()
      if (filter) props.onFilterChange('')
      else props.onBack()
    }
  }

  const onTileKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    if (moveOrEnter(event)) return
    if (event.key === 'Escape') {
      event.preventDefault()
      filterRef.current?.focus()
    } else if (event.key === ' ' && !props.multiselectable) {
      // A focused tile is already picked; don't scroll the column.
      event.preventDefault()
    }
  }

  return (
    <section aria-label={props.sectionLabel} className="mt-3">
      {/* Sticks just below the search box (Columns measures `--search-height`), which itself sits a
          quarter rem above the column's top to cover its padding. */}
      <div ref={headerRef} className="sticky top-[calc(var(--search-height,0px)-0.25rem)] z-10 flex flex-wrap items-center gap-2 bg-slate-50 py-2 dark:bg-slate-950">
        <h2 className="font-semibold">{props.title}</h2>
        <span className="text-sm text-muted">{props.count}</span>
        {props.chips}
        {/* The filter and the actions stay together, at the end of the row. */}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <input
            ref={filterRef}
            aria-label={props.filterLabel}
            aria-controls={props.listId}
            // A multi-select grid's tiles are a list of checkboxes, not options.
            aria-activedescendant={
              !props.multiselectable && index >= 0 && highlightedId ? tileId(highlightedId) : undefined
            }
            autoComplete="off"
            spellCheck={false}
            className="w-56 rounded-md border border-slate-400 bg-white px-2 py-1 text-sm outline-indigo-500 dark:border-slate-500 dark:bg-slate-900"
            placeholder={props.filterPlaceholder}
            value={filter}
            onChange={(e) => props.onFilterChange(e.target.value)}
            onKeyDown={onKeyDown}
          />
          {props.actions}
        </div>
      </div>
      {!items.length && <p className="text-sm text-muted">{props.emptyText}</p>}
      {/* A listbox can't hold controls, so a multi-select grid is a list of tiles with checkboxes. */}
      <ul
        id={props.listId}
        ref={gridRef}
        role={props.multiselectable ? undefined : 'listbox'}
        aria-label={props.listLabel}
        className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-1"
        onKeyDown={onTileKeyDown}
      >
        {items.map(props.renderTile)}
      </ul>
    </section>
  )
}
