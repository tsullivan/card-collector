import { CONTROL_CLASS } from './controlClass.ts'
import { capital, words } from '../lib/words.ts'

/** Option values that can't be deck names, which have no control characters. */
const NEW_DECK = '\u0000new'
const SYNC = '\u0000sync'

interface Props {
  decks: string[]
  deck: string
  syncing?: boolean
  onSelect: (deck: string) => void
  /** Without these, the menu only chooses a deck. */
  onNew?: () => void
  onSync?: () => void
}

/** Which deck is shown and new cards go to, plus making a deck and syncing the list. */
export function DeckPicker({ decks, deck, syncing, onSelect, onNew, onSync }: Props) {
  return (
    <label className="flex items-baseline gap-1.5 text-sm">
      <span>{capital(words().deck)}</span>
      <select
        className={`${CONTROL_CLASS} w-auto max-w-56`}
        // The actions never become the value, so the current deck stays shown.
        value={deck}
        onChange={(e) => {
          const value = e.target.value
          if (value === NEW_DECK) onNew?.()
          else if (value === SYNC) onSync?.()
          else onSelect(value)
        }}
      >
        <optgroup label={capital(words().decks)}>
          {decks.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </optgroup>
        {onNew && onSync && (
          <optgroup label="Actions">
            <option value={NEW_DECK}>New {capital(words().deck)}…</option>
            <option value={SYNC} disabled={syncing}>
              {syncing ? `Syncing ${words().decks}…` : `Sync ${words().decks} from sheet`}
            </option>
          </optgroup>
        )}
      </select>
    </label>
  )
}
