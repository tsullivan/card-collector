import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent, ReactNode, RefObject } from 'react'
import { bandText, sharedColors } from '../lib/bands.ts'
import { ColorBand } from './ColorBand.tsx'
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
  /** A "Sort by" select, right after the filter, so it's in the same place in every grid. */
  sort?: { value: string; options: readonly { id: string; label: string }[]; onChange: (id: string) => void }
  /** After the filter, such as buttons that act on the list. */
  actions?: ReactNode
  items: T[]
  getId: (item: T) => string
  /** A `CardTile`, or a memoized component around one. */
  renderTile: (item: T) => ReactNode
  /** Sets of items listed under a heading each, such as a card type. Items in a group are together. */
  groupOf?: (item: T) => string
  /** A smaller heading within a group, such as a die's class, or '' for none. Only used with `groupOf`. */
  subgroupOf?: (item: T) => string
  /** An item's band, such as a die's elements. A heading shows one that all its items share. */
  colorsOf?: (item: T) => string[] | undefined
  /** Whether an item is checked, so a group's heading can say how many of its items are. */
  isChecked?: (item: T) => boolean
  /** Several cards can be checked, not just one picked (see `CardTile`). */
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
  /** Enter in the filter, or on a tile. In a multi-select grid, also Space on a tile. */
  onEnter: (event: KeyboardEvent<HTMLElement>) => void
  /** Esc with the filter already empty. */
  onBack: () => void
  /** Focus the filter when the grid appears. On unless the grid is there from the start. */
  autoFocus?: boolean
}

/** Where the arrow keys already mean something, so the grid leaves them alone. */
const OWNS_ARROWS =
  'input, select, textarea, [contenteditable], dialog, [role="dialog"], [role="combobox"], [role="listbox"], [role="menu"], [role="radiogroup"], [role="slider"], [role="tablist"]'

/**
 * One to twelve columns, by the grid's own width: as many as fit with tiles at least 9.5rem wide,
 * 0.25rem apart. Each step has the grid's class, and the class of a block that wide within it.
 * They're written out so that Tailwind finds them.
 */
const STEPS = [
  ['grid-cols-1', 'col-span-1'],
  ['@min-[19.25rem]:grid-cols-2', '@min-[19.25rem]:col-span-2'],
  ['@min-[29rem]:grid-cols-3', '@min-[29rem]:col-span-3'],
  ['@min-[38.75rem]:grid-cols-4', '@min-[38.75rem]:col-span-4'],
  ['@min-[48.5rem]:grid-cols-5', '@min-[48.5rem]:col-span-5'],
  ['@min-[58.25rem]:grid-cols-6', '@min-[58.25rem]:col-span-6'],
  ['@min-[68rem]:grid-cols-7', '@min-[68rem]:col-span-7'],
  ['@min-[77.75rem]:grid-cols-8', '@min-[77.75rem]:col-span-8'],
  ['@min-[87.5rem]:grid-cols-9', '@min-[87.5rem]:col-span-9'],
  ['@min-[97.25rem]:grid-cols-10', '@min-[97.25rem]:col-span-10'],
  ['@min-[107rem]:grid-cols-11', '@min-[107rem]:col-span-11'],
  ['@min-[116.75rem]:grid-cols-12', '@min-[116.75rem]:col-span-12'],
] as const

const COLUMNS = STEPS.map(([grid]) => grid).join(' ')

/** A column for each tile, up to all of the grid's. */
const spanOf = (tiles: number) => STEPS.slice(0, tiles).map(([, span]) => span).join(' ')

/** The items under one heading within a group, or under a group's own when it has none within. */
interface Run<T> {
  key: string
  group: string | undefined
  /** The heading within the group, or '' for none. */
  title: string
  items: T[]
}

/** A heading within a group, smaller than the group's own, above its own tiles. */
function Subheading<T>({ group, title, items, isChecked, open, onToggle }: {
  group: string
  title: string
  items: T[]
  isChecked?: (item: T) => boolean
  open: boolean
  onToggle: () => void
}) {
  const checked = isChecked ? items.filter(isChecked).length : 0
  return (
    // Inset as far as a tile's picture, which also parts it from the next heading along. One
    // that wraps makes the others as tall, so they line up at the bottom.
    <div className="col-span-full mx-1.5 mt-1 flex flex-col justify-end border-b border-slate-300 dark:border-slate-600">
      <button
        type="button"
        data-group-toggle
        aria-expanded={open}
        aria-label={`${group}, ${title}, ${items.length} rows${checked ? `, ${checked} selected` : ''}`}
        className="flex w-full cursor-pointer flex-wrap items-center gap-x-1 rounded-md py-0.5 text-left text-base font-medium"
        onMouseDown={(e) => e.preventDefault()}
        onClick={onToggle}
      >
        <span aria-hidden="true" className="w-3.5">{open ? '▾' : '▸'}</span>
        <span>{title}</span>
        <span className="text-sm font-normal text-muted">({items.length})</span>
        {checked > 0 && <span className="text-sm font-semibold text-indigo-700 dark:text-indigo-300">{checked} selected</span>}
      </button>
    </div>
  )
}

/**
 * A grid of card tiles under a sticky header with a filter. The arrow keys move the highlight
 * across the measured columns, from the filter, a tile, or anywhere else on the page that
 * doesn't use them itself. Typing on a tile goes to the filter, and Esc clears, then goes back.
 */
export function CardGrid<T>(props: Props<T>) {
  const { getId, highlightedId, filter, filterRef, columnsRef, autoFocus = true } = props
  // Groups, and headings within them, whose cards are hidden under their heading.
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set())
  const allItems = props.items
  const subgroupOf = (item: T) => (props.groupOf && props.subgroupOf?.(item)) || ''
  /** Names one heading within a group, apart from the same one in another. */
  const subgroupKey = (item: T) => `${props.groupOf?.(item)}\n${subgroupOf(item)}`
  const items = props.groupOf
    ? allItems.filter((item) => !collapsed.has(props.groupOf!(item)) && !collapsed.has(subgroupKey(item)))
    : allItems
  const toggleGroup = (group: string) =>
    setCollapsed((was) => {
      const next = new Set(was)
      if (!next.delete(group)) next.add(group)
      return next
    })
  // In order, as they show. Without groups, everything is in one run.
  const runs: Run<T>[] = []
  for (const item of allItems) {
    const key = subgroupKey(item)
    const last = runs[runs.length - 1]
    if (last?.key === key) last.items.push(item)
    else runs.push({ key, group: props.groupOf?.(item), title: subgroupOf(item), items: [item] })
  }
  const gridRef = useRef<HTMLUListElement>(null)
  const headerRef = useRef<HTMLDivElement>(null)
  const index = items.findIndex((item) => getId(item) === highlightedId)
  // Set when an arrow key pressed outside the grid should take focus to the new highlight.
  const focusNextRef = useRef(false)

  useLayoutEffect(() => {
    if (autoFocus) filterRef.current?.focus()
  }, [filterRef, autoFocus])

  const columns = () => {
    const template = gridRef.current ? getComputedStyle(gridRef.current).gridTemplateColumns : ''
    return Math.max(1, template.split(' ').filter((c) => c.endsWith('px')).length)
  }

  /** Focus a tile's focusable element: the tile itself. */
  const focusTile = (id: string) => {
    const tile = document.getElementById(tileId(id))
    const target = tile?.matches('[data-tile-focus]') ? tile : tile?.querySelector<HTMLElement>('[data-tile-focus]')
    target?.focus()
  }

  useEffect(() => {
    columnsRef.current = columns()
    const takeFocus = focusNextRef.current
    focusNextRef.current = false
    if (highlightedId) {
      // The header wraps onto two lines in a narrow column, so measure it.
      gridRef.current?.style.setProperty('--header-height', `${headerRef.current?.offsetHeight}px`)
      const tile = document.getElementById(tileId(highlightedId))
      tile?.scrollIntoView?.({ block: 'nearest' })
      // Moving with the arrow keys on a tile, or from outside the grid, takes focus along.
      if (takeFocus || gridRef.current?.contains(document.activeElement)) focusTile(highlightedId)
    }
  }, [highlightedId, columnsRef])

  /**
   * The rows as they show, each tile as its place in `items` and its column. A group starts a new
   * row. The blocks under its headings sit side by side while they fit, and a closed one keeps
   * its place.
   */
  const layOut = (cols: number) => {
    const rows: { at: number; column: number }[][] = []
    let at = 0
    // The columns left beside the last block, and that block's group.
    let free = 0
    let beside: string | undefined
    for (const run of runs) {
      if (run.group !== undefined && collapsed.has(run.group)) continue
      const width = Math.min(run.items.length, cols)
      if (!run.title || run.group !== beside || width > free) {
        rows.push([])
        free = cols
      }
      const start = cols - free
      if (!collapsed.has(run.key)) {
        run.items.forEach((_, i) => {
          if (i && i % cols === 0) rows.push([])
          rows[rows.length - 1]!.push({ at: at++, column: start + (i % cols) })
        })
      }
      free = run.title ? free - width : 0
      beside = run.group
    }
    return rows.filter((row) => row.length)
  }

  /** Moves the highlight, and returns the tile it's on (the same one at an edge), or null with no tiles. */
  const move = (key: string): string | null => {
    if (index < 0) {
      // Nothing highlighted yet: any arrow starts at the first tile.
      const first = items[0] ? getId(items[0]) : null
      if (first) props.onHighlight(first)
      return first
    }
    const cols = columns()
    columnsRef.current = cols
    let next = index
    if (key === 'ArrowLeft') next = index - 1
    else if (key === 'ArrowRight') next = index + 1
    else {
      const rows = layOut(cols)
      const row = rows.findIndex((r) => r.some((tile) => tile.at === index))
      const { column } = rows[row]!.find((tile) => tile.at === index)!
      const to = rows[key === 'ArrowUp' ? row - 1 : row + 1]
      // To the same column, or the nearest before it, so a short row is still reachable.
      if (to) next = (to.findLast((tile) => tile.column <= column) ?? to[0]!).at
    }
    const target = items[next]
    if (!target) return getId(items[index])
    props.onHighlight(getId(target))
    return getId(target)
  }

  // The arrow keys work wherever the focus is, such as after a click on the page, unless it's
  // somewhere that uses them itself. They take the focus to the highlighted tile, so Tab, Enter
  // and Space go on from there.
  const pageArrowRef = useRef<(event: globalThis.KeyboardEvent) => void>(() => {})
  useLayoutEffect(() => {
    pageArrowRef.current = (event) => {
      if (!event.key.startsWith('Arrow') || event.defaultPrevented) return
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
      const target = event.target
      if (target instanceof Element && (target.closest(OWNS_ARROWS) || gridRef.current?.contains(target))) return
      // Not while a modal dialog is open, wherever the focus has got to.
      if (document.querySelector('dialog[open]')) return
      event.preventDefault()
      const id = move(event.key)
      if (!id) return
      if (id === highlightedId) focusTile(id)
      else focusNextRef.current = true
    }
  })
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => pageArrowRef.current(event)
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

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
    // On a group's heading, Enter and Space press its button.
    const onHeading = event.target instanceof Element && event.target.closest('[data-group-toggle]')
    if (event.defaultPrevented || (onHeading && (event.key === 'Enter' || event.key === ' ')) || moveOrEnter(event)) return
    if (event.key === 'Escape') {
      event.preventDefault()
      filterRef.current?.focus()
    } else if (event.key === ' ') {
      // Space checks a tile in a multi-select grid. Either way, it mustn't scroll the column.
      event.preventDefault()
      if (props.multiselectable && !event.repeat) props.onEnter(event)
    } else if (event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
      // Typing goes to the filter. With the focus moved during the key press, the browser
      // types the character there.
      filterRef.current?.focus()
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
            aria-activedescendant={index >= 0 && highlightedId ? tileId(highlightedId) : undefined}
            autoComplete="off"
            spellCheck={false}
            className="w-56 rounded-md border border-slate-400 bg-white px-2 py-1 text-sm outline-indigo-500 dark:border-slate-500 dark:bg-slate-900"
            placeholder={props.filterPlaceholder}
            value={filter}
            onChange={(e) => props.onFilterChange(e.target.value)}
            onKeyDown={onKeyDown}
          />
          {props.sort && (
            <label className="flex items-center gap-1 text-sm">
              Sort by
              <select
                className="rounded-md border border-slate-400 bg-white px-2 py-1 text-sm outline-indigo-500 dark:border-slate-500 dark:bg-slate-900"
                value={props.sort.value}
                onChange={(e) => props.sort!.onChange(e.target.value)}
              >
                {props.sort.options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {props.actions}
        </div>
      </div>
      {!allItems.length && <p className="text-sm text-muted">{props.emptyText}</p>}
      {/* The columns go by this box's width. */}
      <div className="@container">
        {/* In a multi-select grid, an option's selected state is its check, and focus is the highlight. */}
        <ul
          id={props.listId}
          ref={gridRef}
          role="listbox"
          aria-multiselectable={props.multiselectable || undefined}
          aria-label={props.listLabel}
          // Room above the first row for a tile's focus ring, which the sticky header would cover.
          className={`grid ${COLUMNS} gap-1 pt-1.5`}
          onKeyDown={onTileKeyDown}
        >
          {runs.map((run, r) => {
          const { group, key, title: subgroup } = run
          const first = group !== undefined && runs[r - 1]?.group !== group
          const open = group === undefined || !collapsed.has(group)
          const inGroup = first ? allItems.filter((x) => props.groupOf!(x) === group) : []
          const checked = props.isChecked ? inGroup.filter(props.isChecked).length : 0
          const colors = props.colorsOf && sharedColors(inGroup.map(props.colorsOf))
          // A year ending a heading, as in "Saga (2012)", is in lighter type than the title.
          const [, title = group, year] = (first && /^(.*) (\(\d{4}\))$/.exec(group)) || []
          const tiles =
            open && !collapsed.has(key)
              ? run.items.map((item) => <Fragment key={getId(item)}>{props.renderTile(item)}</Fragment>)
              : null
          return (
            <Fragment key={key}>
              {first && (
                <li role="presentation" className="col-span-full mt-2 border-b border-slate-400 first:mt-0">
                  <button
                    type="button"
                    data-group-toggle
                    aria-expanded={open}
                    aria-label={`${group}, ${inGroup.length} rows${checked ? `, ${checked} selected` : ''}`}
                    className="flex w-full cursor-pointer items-center gap-2 rounded-md px-1 py-1 text-left text-base font-semibold"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => toggleGroup(group)}
                  >
                    <span aria-hidden="true" className="w-4">{open ? '▾' : '▸'}</span>
                    <span>
                      {title}
                      {year && <span className="font-normal"> {year}</span>}
                    </span>
                    <ColorBand colors={colors} className="flex h-4 w-16 shrink-0" />
                    <span className="text-sm font-normal text-muted">
                      {[bandText(colors), `(${inGroup.length})`].filter(Boolean).join(' ')}
                    </span>
                    {checked > 0 && <span className="text-sm font-semibold text-indigo-700 dark:text-indigo-300">{checked} selected</span>}
                  </button>
                </li>
              )}
              {open && subgroup ? (
                // A block on the grid's own columns, one per tile, so blocks sit side by side.
                // Its two rows are the grid's too: the headings, and then the tiles.
                <li
                  role="group"
                  aria-label={subgroup}
                  className={`row-span-2 grid grid-cols-subgrid grid-rows-subgrid ${spanOf(run.items.length)}`}
                >
                  <Subheading
                    group={group!}
                    title={subgroup}
                    items={run.items}
                    isChecked={props.isChecked}
                    open={!collapsed.has(key)}
                    onToggle={() => toggleGroup(key)}
                  />
                  {tiles && (
                    <ul role="presentation" className="col-span-full grid grid-cols-subgrid gap-y-1">
                      {tiles}
                    </ul>
                  )}
                </li>
              ) : (
                tiles
              )}
            </Fragment>
          )
        })}
        </ul>
      </div>
    </section>
  )
}
