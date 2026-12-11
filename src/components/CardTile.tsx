import type { ReactNode } from 'react'
import { tileId } from './tiles.ts'

interface Props {
  id: string
  /** The card, for screen readers, e.g. "Lightning Bolt, Magic 2010, M10 #146". */
  label: string
  /** Picked: shown in the side panel, and what Enter acts on. */
  highlighted: boolean
  /**
   * Multi-select grids only: whether the card is checked. With it, the tile has a checkbox,
   * which is what takes focus. Without it, the tile is an option of a listbox and takes focus itself.
   */
  checked?: boolean
  /** Copies, shown as a badge, e.g. "4×". */
  quantity?: number
  onHighlight: (id: string) => void
  onToggle?: (id: string) => void
  /** What the tile shows: image, set and number, badges. */
  children: ReactNode
}

const FOCUS_RING =
  'focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 dark:focus-visible:outline-indigo-300'

/**
 * One card in a grid, in every mode. Every tile is a Tab stop: Tab goes through the cards in
 * order, and focusing one picks it. Its focusable element has `data-tile-focus`, so the grid's
 * arrow keys can move focus along. A click picks it but leaves focus in the filter.
 * Memoize the grid's own tile component around it, since its children are new on every render.
 */
export function CardTile({
  id,
  label,
  highlighted,
  checked,
  quantity,
  onHighlight,
  onToggle,
  children,
}: Props) {
  const multi = checked !== undefined
  return (
    <li
      id={tileId(id)}
      role={multi ? undefined : 'option'}
      aria-selected={multi ? undefined : highlighted}
      aria-label={multi ? undefined : label}
      tabIndex={multi ? undefined : 0}
      data-tile-focus={multi ? undefined : true}
      // The top margin keeps a highlighted tile clear of the sticky search box and header.
      className={`group relative cursor-pointer scroll-mx-2 scroll-mt-[calc(var(--search-height,0px)+var(--header-height,3rem)+0.5rem)] scroll-mb-2 rounded-lg border-2 p-1 [contain-intrinsic-size:auto_240px] [content-visibility:auto] ${
        // With checkboxes, the tint means checked; otherwise it's part of the highlight.
        highlighted ? `border-indigo-500 ${multi ? '' : 'bg-indigo-500/15'}` : 'border-transparent'
      } ${multi ? 'has-checked:bg-indigo-500/15' : FOCUS_RING}`}
      // Clicks leave focus where it was, in the filter, where typing and the arrow keys work.
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => onHighlight(id)}
      onFocus={multi ? undefined : () => onHighlight(id)}
    >
      {multi && (
        // Shown on hover and with keyboard focus, and always once checked, so a selection
        // stays visible.
        <span
          className={`absolute top-2 left-2 z-[1] grid place-items-center rounded-md bg-white p-1 shadow-md ring-2 ring-slate-600 dark:bg-slate-900 dark:ring-slate-300 ${
            checked ? 'opacity-100' : 'opacity-0 group-focus-within:opacity-100 group-hover:opacity-100'
          }`}
        >
          <input
            type="checkbox"
            data-tile-focus
            aria-label={`Select ${label}`}
            checked={checked}
            className={`size-5 cursor-pointer accent-indigo-600 ${FOCUS_RING} focus-visible:outline-offset-3`}
            onClick={(e) => e.stopPropagation()}
            onFocus={() => onHighlight(id)}
            onChange={() => onToggle?.(id)}
          />
        </span>
      )}
      {quantity !== undefined && (
        <span className="absolute top-2 right-2 z-[1] rounded-md bg-slate-900/85 px-1.5 text-sm font-bold text-white">
          {quantity}×
        </span>
      )}
      {children}
    </li>
  )
}
