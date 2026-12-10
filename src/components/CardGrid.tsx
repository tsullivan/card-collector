import { useEffect, useLayoutEffect, useRef } from 'react'
import type { KeyboardEvent, ReactNode, RefObject } from 'react'
import { tileId } from './tiles.ts'

interface GridTileProps {
  id: string
  /** Single-select grids: the highlight. Multi-select grids: whether it's checked. */
  selected: boolean
  label: string
  /** Extra classes, such as `group` or a highlight style. */
  className?: string
  onClick: () => void
  children: ReactNode
}

/** One tile's list item. Its content comes from the grid that uses it. */
export function GridTile({ id, selected, label, className = '', onClick, children }: GridTileProps) {
  return (
    <li
      id={tileId(id)}
      role="option"
      aria-selected={selected}
      aria-label={label}
      // The top margin keeps a highlighted tile clear of the sticky search box and header.
      className={`cursor-pointer scroll-mx-2 scroll-mt-[calc(var(--search-height,0px)+var(--header-height,3rem)+0.5rem)] scroll-mb-2 rounded-lg border-2 border-transparent p-1 [contain-intrinsic-size:auto_240px] [content-visibility:auto] ${className}`}
      // Clicks leave focus in the filter, where the arrow keys work.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {children}
    </li>
  )
}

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
  renderTile: (item: T) => ReactNode
  /** Checkboxes rather than one highlighted choice. */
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
  /** Enter in the filter. */
  onEnter: (event: KeyboardEvent<HTMLInputElement>) => void
  /** Esc with the filter already empty. */
  onBack: () => void
}

/**
 * A grid of card tiles under a sticky header with a filter. Typing stays in the filter; the
 * arrow keys move the highlight across the measured columns, and Esc clears, then goes back.
 */
export function CardGrid<T>(props: Props<T>) {
  const { items, getId, highlightedId, filter, filterRef, columnsRef } = props
  const gridRef = useRef<HTMLUListElement>(null)
  const headerRef = useRef<HTMLDivElement>(null)
  const index = items.findIndex((item) => getId(item) === highlightedId)

  useLayoutEffect(() => {
    filterRef.current?.focus()
  }, [filterRef])

  const columns = () => {
    const template = gridRef.current ? getComputedStyle(gridRef.current).gridTemplateColumns : ''
    return Math.max(1, template.split(' ').filter((c) => c.endsWith('px')).length)
  }

  useEffect(() => {
    columnsRef.current = columns()
    if (highlightedId) {
      // The header wraps onto two lines in a narrow column, so measure it.
      gridRef.current?.style.setProperty('--header-height', `${headerRef.current?.offsetHeight}px`)
      document.getElementById(tileId(highlightedId))?.scrollIntoView?.({ block: 'nearest' })
    }
  }, [highlightedId, columnsRef])

  const move = (key: string) => {
    if (index < 0) return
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

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key.startsWith('Arrow')) {
      event.preventDefault()
      move(event.key)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (event.repeat) return
      props.onEnter(event)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      if (filter) props.onFilterChange('')
      else props.onBack()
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
        <input
          ref={filterRef}
          aria-label={props.filterLabel}
          aria-controls={props.listId}
          aria-activedescendant={index >= 0 && highlightedId ? tileId(highlightedId) : undefined}
          autoComplete="off"
          spellCheck={false}
          className="ml-auto w-56 rounded-md border border-slate-400 bg-white px-2 py-1 text-sm outline-indigo-500 dark:border-slate-500 dark:bg-slate-900"
          placeholder={props.filterPlaceholder}
          value={filter}
          onChange={(e) => props.onFilterChange(e.target.value)}
          onKeyDown={onKeyDown}
        />
        {props.actions}
      </div>
      {!items.length && <p className="text-sm text-muted">{props.emptyText}</p>}
      <ul
        id={props.listId}
        ref={gridRef}
        role="listbox"
        aria-label={props.listLabel}
        aria-multiselectable={props.multiselectable || undefined}
        className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-1"
      >
        {items.map(props.renderTile)}
      </ul>
    </section>
  )
}
