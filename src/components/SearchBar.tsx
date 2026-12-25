import { bandText, sharedColors } from '../lib/bands.ts'
import { codeAndNumber, setCode } from '../lib/codes.ts'
import { QueuedImg } from './QueuedImg.tsx'
import type { KeyboardEvent, RefObject } from 'react'
import { game } from '../games/current.ts'
import { kindOf } from '../lib/data/kinds.ts'
import type { CardData } from '../lib/data/load.ts'
import type { Kind } from '../lib/data/types.ts'
import type { Suggestion, Suggestions } from '../lib/suggestions.ts'
import { capital, words } from '../lib/words.ts'
import { ColorBand } from './ColorBand.tsx'
import { PICTURE_IMAGE, pictureColors, THUMB } from './pictures.ts'

interface Props {
  data: CardData | null
  loading: boolean
  inputRef: RefObject<HTMLInputElement | null>
  text: string
  qty: number | null
  suggestions: Suggestions
  active: number
  open: boolean
  onChange: (value: string) => void
  onActiveChange: (index: number) => void
  onAccept: (suggestion: Suggestion) => void
  /**
   * Enter with no suggestion chosen. With it, `active` may be -1: no suggestion is chosen until
   * the arrow keys pick one.
   */
  onEnterText?: () => void
  onRemoveQty: () => void
  onClear: () => void
  onFocus: () => void
  /** The box's accessible name. */
  label?: string
  placeholder?: string
}

/** A suggestion's band, such as a species' elements, when everything it opens has the same. */
const colorsOf = (item: Suggestion) =>
  sharedColors((item.type === 'lookup' ? [item.printing] : item.entry.printings).map((p) => p.colors))

/** A suggestion's kind, or "Set" for everything in a set. */
function KindTag({ kind }: { kind: Kind | null }) {
  const def = kind === null ? null : kindOf(kind)
  return (
    <span
      className={`ml-auto shrink-0 rounded px-1.5 py-0.5 text-xs font-medium ${
        def?.marked
          ? 'bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-100'
          : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
      }`}
    >
      {def?.label ?? capital(words().set)}
    </span>
  )
}

export function SearchBar(props: Props) {
  const { data, inputRef, text, qty, suggestions, active, open } = props
  const items = open ? suggestions.items : []

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const input = event.currentTarget
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const n = suggestions.items.length
      if (!n) return
      const step = event.key === 'ArrowDown' ? 1 : -1
      props.onActiveChange(active < 0 ? (step > 0 ? 0 : n - 1) : (active + step + n) % n)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (event.repeat || !data || input.value !== text) return
      const suggestion = suggestions.items[active]
      if (suggestion) props.onAccept(suggestion)
      else props.onEnterText?.()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      props.onClear()
    } else if (
      event.key === 'Backspace' &&
      qty !== null &&
      input.selectionStart === 0 &&
      input.selectionEnd === 0
    ) {
      event.preventDefault()
      props.onRemoveQty()
    }
  }

  return (
    // No wider than the column was before the page grew for the grid, so that a suggestion's
    // kind stays near its name.
    <div className="max-w-[53.5rem]">
      <div className="flex items-center gap-2 rounded-lg border border-slate-400 bg-white px-3 focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-500/60 dark:border-slate-500 dark:bg-slate-900">
        {qty !== null && (
          <span className="rounded bg-indigo-600 px-2 py-0.5 text-sm font-semibold text-white">
            ×{qty}
          </span>
        )}
        <input
          ref={inputRef}
          autoFocus
          role="combobox"
          aria-label={props.label ?? game.text.searchLabel}
          aria-expanded={items.length > 0}
          aria-controls="suggestions"
          aria-autocomplete="list"
          aria-activedescendant={items[active] ? `suggestion-${active}` : undefined}
          autoComplete="off"
          spellCheck={false}
          className="min-w-0 flex-1 bg-transparent py-2.5 text-lg outline-none"
          placeholder={props.placeholder ?? game.text.searchPlaceholder}
          value={text}
          onChange={(e) => props.onChange(e.target.value)}
          onKeyDown={onKeyDown}
          onFocus={props.onFocus}
        />
        {props.loading && <span className="text-sm text-muted">Loading {words().cards}…</span>}
      </div>
      {open && suggestions.noLookupMatch && (
        <p className="mt-2 text-sm text-muted">No eligible {words().printing} for that {words().set} and number.</p>
      )}
      <ul
        id="suggestions"
        role="listbox"
        aria-label="Suggestions"
        className={
          items.length
            ? 'mt-1 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900'
            : ''
        }
      >
        {items.map((item, i) => (
          <li
            key={item.key}
            id={`suggestion-${i}`}
            role="option"
            aria-selected={i === active}
            className="flex cursor-pointer items-center gap-3 px-3 py-1.5 aria-selected:bg-indigo-600 aria-selected:text-white"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => props.onAccept(item)}
          >
            {item.type === 'lookup' ? (
              <>
                <QueuedImg
                  url={item.printing.images[0]?.large ?? ''}
                  priority="screen"
                  size="thumb"
                  alt=""
                  className={`shrink-0 rounded ${THUMB}`}
                  imageClassName={PICTURE_IMAGE}
                  colors={pictureColors(item.printing)}
                />
                <span>
                  {item.printing.name}
                  <span className="ml-2 text-sm opacity-85">
                    {codeAndNumber(item.printing.set, item.printing.num)}
                  </span>
                </span>
                <KindTag kind={item.printing.kind} />
              </>
            ) : item.type === 'set' ? (
              <>
                <span>
                  {item.entry.name}
                  <span className="ml-2 text-sm opacity-85">
                    {[setCode(item.set), `all ${item.entry.printings.length}`, bandText(colorsOf(item))].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <ColorBand colors={colorsOf(item)} className="flex h-4 w-12 shrink-0" />
                <KindTag kind={null} />
              </>
            ) : (
              <>
                <span>
                  {item.entry.name}
                  {item.set && setCode(item.set) && <span className="ml-2 text-sm opacity-85">{setCode(item.set)} only</span>}
                  {game.oneSetEach && (
                    <span className="ml-2 text-sm opacity-85">
                      {[data?.sets.get(item.entry.printings[0]!.set)?.name, bandText(colorsOf(item))].filter(Boolean).join(' · ')}
                    </span>
                  )}
                </span>
                <ColorBand colors={colorsOf(item)} className="flex h-4 w-12 shrink-0" />
                <KindTag kind={item.entry.kind} />
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
