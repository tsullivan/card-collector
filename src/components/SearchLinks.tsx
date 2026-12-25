/** Links from a card to Search, for its printings and for its set. */
import type { SetMap } from '../lib/data/sets.ts'
import { searchFor, searchForSet } from '../lib/owned.ts'
import type { CardSearch, SearchableCard } from '../lib/owned.ts'
import { words } from '../lib/words.ts'

export interface SearchTo {
  /** Where the link goes, so it can open in a new tab. */
  href: (search: CardSearch) => string
  /** A plain click: search here instead. */
  onOpen: (search: CardSearch) => void
}

/** Goes to Search with the target's words typed in and its printings open, as after Enter. */
export function SearchLink({ target, label, search }: { target: CardSearch; label: string; search: SearchTo }) {
  return (
    <a
      className="font-medium underline"
      href={search.href(target)}
      // Enter follows the link; in the entry panel it must not also add the card.
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.stopPropagation()
      }}
      onClick={(event) => {
        // A new tab, window or download keeps the link's own address.
        if (event.defaultPrevented || event.button !== 0) return
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
        event.preventDefault()
        search.onOpen(target)
      }}
    >
      {label}
    </a>
  )
}

/** This printing, so Search shows this version in its side panel, and its whole set. */
export function SearchLinks({
  card,
  sets,
  search,
}: {
  card: SearchableCard
  sets: SetMap | null
  search: SearchTo
}) {
  const set = sets && card.printing && searchForSet(card.printing, sets)
  return (
    <p className="mt-3 flex flex-col items-start text-sm">
      <SearchLink target={searchFor(card)} label={words().searchLink} search={search} />
      {set && <SearchLink target={set} label={`Search for ${words().set}`} search={search} />}
    </p>
  )
}
