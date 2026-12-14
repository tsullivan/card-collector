import type { ReactNode } from 'react'
import { tileId } from './tiles.ts'

interface Props {
  id: string
  /** The card, for screen readers, e.g. "Lightning Bolt, Magic 2010, M10 #146". */
  label: string
  /** Picked: shown in the side panel, and what Enter acts on. */
  highlighted: boolean
  /**
   * Multi-select grids only: whether the card is checked. With it, the tile shows a checkbox to
   * click, and its option is selected when checked. Either way, the tile itself takes focus.
   */
  checked?: boolean
  /** Copies, shown as a badge, e.g. "4×". */
  quantity?: number
  onHighlight: (id: string) => void
  onToggle?: (id: string) => void
  /** What the tile shows: image, set and number, badges. */
  children: ReactNode
}

/**
 * Keyboard focus: a thick dashed ring in the text colour, set apart from the tile. The picked
 * tile has a solid indigo border instead, so the two look different in shape and colour.
 */
const FOCUS_RING =
  'focus-visible:outline-4 focus-visible:outline-offset-3 focus-visible:outline-dashed focus-visible:outline-slate-900 dark:focus-visible:outline-white'

/**
 * One card in a grid, in every mode: an option of the grid's listbox. Every tile is a Tab stop:
 * Tab goes through the cards in order, and focusing one picks it, as does a click. It has
 * `data-tile-focus`, so the grid's arrow keys can move focus along.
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
      role="option"
      // With checkboxes, selected means checked; the highlight is where the focus is.
      aria-selected={multi ? checked : highlighted}
      aria-label={label}
      tabIndex={0}
      data-tile-focus
      // The top margin keeps a highlighted tile clear of the sticky search box and header.
      className={`group relative cursor-pointer scroll-mx-2 scroll-mt-[calc(var(--search-height,0px)+var(--header-height,3rem)+0.5rem)] scroll-mb-2 rounded-lg border-2 p-1 [contain-intrinsic-size:auto_240px] [content-visibility:auto] ${
        // With checkboxes, the tint means checked; otherwise it's part of the highlight.
        highlighted ? `border-indigo-500 ${multi ? '' : 'bg-indigo-500/15'}` : 'border-transparent'
      } ${multi ? 'has-checked:bg-indigo-500/15' : ''} ${FOCUS_RING}`}
      // A click focuses the tile, which picks it, and takes focus out of the filter.
      onClick={() => onHighlight(id)}
      onFocus={() => onHighlight(id)}
    >
      {multi && (
        // Shown on hover and with keyboard focus, and always once checked, so a selection
        // stays visible. It's for the mouse: the tile's option says whether it's checked, and
        // Space or Enter on the tile checks it.
        <span
          aria-hidden="true"
          className={`absolute top-2 left-2 z-[1] grid place-items-center rounded-md bg-white p-1 shadow-md ring-2 ring-slate-600 dark:bg-slate-900 dark:ring-slate-300 ${
            checked ? 'opacity-100' : 'opacity-0 group-focus-visible:opacity-100 group-hover:opacity-100'
          }`}
        >
          <input
            type="checkbox"
            tabIndex={-1}
            checked={checked}
            className="size-5 cursor-pointer accent-indigo-600"
            // Checking a card from its box leaves the focus and the highlight where they were.
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => e.stopPropagation()}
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
