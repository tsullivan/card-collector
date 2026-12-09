import { memo, useEffect, useLayoutEffect, useRef } from 'react'
import type { KeyboardEvent, RefObject } from 'react'
import { tokenDetails, variantBadges } from '../lib/cards.ts'
import type { SetMap } from '../lib/data/sets.ts'
import type { Printing, SetInfo } from '../lib/data/types.ts'

interface TileProps {
  printing: Printing
  set: SetInfo | undefined
  selected: boolean
  /** For grids of different cards. */
  showName: boolean
  onSelect: (id: string) => void
}

const Tile = memo(function Tile({ printing, set, selected, showName, onSelect }: TileProps) {
  const image = printing.images[0]
  const badges = variantBadges(printing)
  const details = tokenDetails(printing)
  const code = `${printing.set.toUpperCase()} #${printing.num}`
  return (
    <li
      id={`tile-${printing.id}`}
      role="option"
      aria-selected={selected}
      aria-label={[printing.name, set?.name, code, ...badges].filter(Boolean).join(', ')}
      // The top margin keeps a highlighted tile clear of the sticky search box and header.
      className="cursor-pointer scroll-mx-2 scroll-mt-[calc(var(--search-height,0px)+var(--header-height,3rem)+0.5rem)] scroll-mb-2 rounded-lg border-2 border-transparent p-1 [contain-intrinsic-size:auto_240px] [content-visibility:auto] aria-selected:border-indigo-500 aria-selected:bg-indigo-500/15"
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => onSelect(printing.id)}
    >
      <div className="aspect-[5/7] overflow-hidden rounded-md bg-slate-200 dark:bg-slate-800">
        {image && (
          <img src={image.normal} alt="" loading="lazy" decoding="async" className="size-full" />
        )}
      </div>
      <div className="mt-1 flex items-center gap-1 text-xs font-medium">
        {set?.icon && (
          <img src={set.icon} alt="" loading="lazy" className="size-3.5 dark:invert" />
        )}
        <span className="truncate">{code}</span>
      </div>
      {showName && <div className="truncate text-sm">{printing.name}</div>}
      {details.length > 0 && (
        <div className="text-xs text-muted">
          {details.length > 1 && <div className="font-semibold">Double-faced</div>}
          {details.map((face, i) => (
            <div key={i}>
              <div className="truncate">
                {details.length > 1 && `${face.name} `}
                {[face.pt, face.colors].filter(Boolean).join(' · ')}
              </div>
              {face.text && <div className="truncate italic">{face.text}</div>}
            </div>
          ))}
        </div>
      )}
      {badges.length > 0 && (
        <div className="mt-0.5 flex flex-wrap gap-1">
          {badges.map((badge) => (
            <span
              key={badge}
              className="rounded bg-slate-200 px-1 text-xs font-medium dark:bg-slate-700"
            >
              {badge}
            </span>
          ))}
        </div>
      )}
    </li>
  )
})

interface Props {
  title: string
  printings: Printing[]
  total: number
  sets: SetMap
  highlightedId: string | null
  filter: string
  filterRef: RefObject<HTMLInputElement | null>
  /** Updated with the number of columns, for preloading neighbors. */
  columnsRef: RefObject<number>
  preferred: string | null
  onFilterChange: (value: string) => void
  /** Everything in one set, rather than one card's printings. */
  wholeSet: boolean
  onHighlight: (id: string) => void
  onAdd: () => void
  onEditDetails: () => void
  onBack: () => void
  onClearPreferred: () => void
}

export function PrintingGrid(props: Props) {
  const { printings, highlightedId, filter, filterRef, columnsRef } = props
  const gridRef = useRef<HTMLUListElement>(null)
  const headerRef = useRef<HTMLDivElement>(null)
  const index = printings.findIndex((p) => p.id === highlightedId)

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
      document.getElementById(`tile-${highlightedId}`)?.scrollIntoView?.({ block: 'nearest' })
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
      const lastRow = Math.floor((printings.length - 1) / cols)
      if (Math.floor(index / cols) < lastRow) next = Math.min(index + cols, printings.length - 1)
    }
    const target = printings[next]
    if (target) props.onHighlight(target.id)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key.startsWith('Arrow')) {
      event.preventDefault()
      move(event.key)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (event.repeat) return
      if (event.shiftKey) props.onEditDetails()
      else props.onAdd()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      if (filter) props.onFilterChange('')
      else props.onBack()
    }
  }

  return (
    <section aria-label="Printings" className="mt-3">
      {/* Sticks just below the search box (Workspace measures `--search-height`), which itself sits a
          quarter rem above the column's top to cover its padding. */}
      <div ref={headerRef} className="sticky top-[calc(var(--search-height,0px)-0.25rem)] z-10 flex flex-wrap items-center gap-2 bg-slate-50 py-2 dark:bg-slate-950">
        <h2 className="font-semibold">{props.title}</h2>
        <span className="text-sm text-muted">
          {printings.length === props.total
            ? `${props.total} printing${props.total === 1 ? '' : 's'}`
            : `${printings.length} of ${props.total}`}
        </span>
        {props.preferred && (
          <button
            type="button"
            className="rounded-full border border-indigo-400 px-2 py-0.5 text-xs"
            onMouseDown={(e) => e.preventDefault()}
            onClick={props.onClearPreferred}
          >
            Preferring {props.preferred.toUpperCase()} ✕
          </button>
        )}
        <input
          ref={filterRef}
          aria-label="Filter printings"
          aria-controls="printing-grid"
          aria-activedescendant={index >= 0 ? `tile-${highlightedId}` : undefined}
          autoComplete="off"
          spellCheck={false}
          className="ml-auto w-56 rounded-md border border-slate-400 bg-white px-2 py-1 text-sm outline-indigo-500 dark:border-slate-500 dark:bg-slate-900"
          placeholder={props.wholeSet ? 'Filter: name, number, 1/1' : 'Filter: set, number, 1/1, red'}
          value={filter}
          onChange={(e) => props.onFilterChange(e.target.value)}
          onKeyDown={onKeyDown}
        />
      </div>
      {!printings.length && <p className="text-sm text-muted">No printings match the filter.</p>}
      <ul
        id="printing-grid"
        ref={gridRef}
        role="listbox"
        aria-label={`${props.title} printings`}
        className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-1"
      >
        {printings.map((p) => (
          <Tile
            key={p.id}
            printing={p}
            set={props.sets.get(p.set)}
            selected={p.id === highlightedId}
            showName={props.wholeSet}
            onSelect={props.onHighlight}
          />
        ))}
      </ul>
    </section>
  )
}
