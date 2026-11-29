import type { KeyboardEvent, RefObject } from 'react'
import type { CardData } from '../lib/data/load.ts'
import type { Suggestion, Suggestions } from '../lib/suggestions.ts'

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
  onRemoveQty: () => void
  onClear: () => void
  onFocus: () => void
}

function KindTag({ kind }: { kind: 'card' | 'token' }) {
  return (
    <span
      className={`ml-auto shrink-0 rounded px-1.5 py-0.5 text-xs font-medium ${
        kind === 'token'
          ? 'bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-100'
          : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
      }`}
    >
      {kind === 'token' ? 'Token' : 'Card'}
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
      if (!suggestions.items.length) return
      const step = event.key === 'ArrowDown' ? 1 : -1
      props.onActiveChange((active + step + suggestions.items.length) % suggestions.items.length)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (event.repeat || !data || input.value !== text) return
      const suggestion = suggestions.items[active]
      if (suggestion) props.onAccept(suggestion)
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
    <div>
      <div className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-500/40 dark:border-slate-700 dark:bg-slate-900">
        {qty !== null && (
          <span className="rounded bg-indigo-600 px-2 py-0.5 text-sm font-semibold text-white">
            ×{qty}
          </span>
        )}
        <input
          ref={inputRef}
          autoFocus
          role="combobox"
          aria-label="Search cards and tokens"
          aria-expanded={items.length > 0}
          aria-controls="suggestions"
          aria-autocomplete="list"
          aria-activedescendant={items[active] ? `suggestion-${active}` : undefined}
          autoComplete="off"
          spellCheck={false}
          className="min-w-0 flex-1 bg-transparent py-2.5 text-lg outline-none"
          placeholder="Name, or set and number (m10 146). Prefix a quantity: 3x bolt"
          value={text}
          onChange={(e) => props.onChange(e.target.value)}
          onKeyDown={onKeyDown}
          onFocus={props.onFocus}
        />
        {props.loading && <span className="text-sm text-slate-500">Loading cards…</span>}
      </div>
      {open && suggestions.noLookupMatch && (
        <p className="mt-2 text-sm text-slate-500">No eligible printing for that set and number.</p>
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
                {item.printing.images[0] && (
                  <img src={item.printing.images[0].normal} alt="" className="h-14 w-10 rounded" />
                )}
                <span>
                  {item.printing.name}
                  <span className="ml-2 text-sm opacity-70">
                    {item.printing.set.toUpperCase()} #{item.printing.num}
                  </span>
                </span>
                <KindTag kind={item.printing.kind} />
              </>
            ) : (
              <>
                <span>{item.entry.name}</span>
                <KindTag kind={item.entry.kind} />
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
