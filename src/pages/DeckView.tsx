/** One deck of a snapshot: Trade's grid and side panel, with nothing to check, move or change. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { CardGrid } from '../components/CardGrid.tsx'
import { Columns } from '../components/Columns.tsx'
import { DeckInfoDialog } from '../components/DeckInfoDialog.tsx'
import { EntryPanel } from '../components/EntryPanel.tsx'
import { InfoLink } from '../components/InfoLink.tsx'
import { OwnedTile } from '../components/OwnedTile.tsx'
import { game } from '../games/current.ts'
import { useHotkeys } from '../hooks/useHotkeys.ts'
import { useReveal } from '../hooks/useReveal.ts'
import type { CardData } from '../lib/data/load.ts'
import { cardCount, deckTiles, filterOwned, ownedCards } from '../lib/owned.ts'
import { writePref } from '../lib/prefs.ts'
import { deckRowOf } from '../lib/snapshot.ts'
import type { SnapshotDeck } from '../lib/snapshot.ts'
import { isGrouped, kindGroupOf, savedSort, SORTS, sortOwned, typeGroupOf, typeSubgroupOf } from '../lib/sortOwned.ts'
import type { SortId } from '../lib/sortOwned.ts'
import { NO_TERMS } from '../lib/viewHistory.ts'
import type { Terms } from '../lib/viewHistory.ts'
import { capital, cardsText, words } from '../lib/words.ts'

/** The site has no dates added to sort by. */
const PAGE_SORTS = SORTS.filter(({ id }) => id !== 'added' && id !== 'added-old')
const firstSort = (): SortId => {
  const saved = savedSort()
  return PAGE_SORTS.some(({ id }) => id === saved) ? saved : 'name'
}

interface Props {
  deck: SnapshotDeck
  data: CardData
  /** The filter and card to show first, such as ones from the address. */
  startTerms: Terms
  /** Set to this deck's way of showing a view from Back or Forward. */
  restoreRef: RefObject<(terms: Terms) => void>
  focusFilterRef: RefObject<() => void>
  /** Told where the filter and card stand, for the address bar. */
  onTerms: (terms: Terms) => void
  onToggleHelp: () => void
}

export function DeckView({ deck, data, startTerms, restoreRef, focusFilterRef, onTerms, onToggleHelp }: Props) {
  const owned = useMemo(() => ownedCards(deck.rows.map(deckRowOf), data), [deck, data])
  const [filter, setFilter] = useState(startTerms.filter)
  const [highlightedId, setHighlightedId] = useState<string | null>(startTerms.card)
  const [infoOpen, setInfoOpen] = useState(false)
  const [sort, setSort] = useState<SortId>(firstSort)
  const filterRef = useRef<HTMLInputElement>(null)
  const columnsRef = useRef(1)
  const reveal = useReveal()
  /** What to scroll to once a change to the filter shows: the active card, or the first one found. */
  const revealRef = useRef<'active' | 'first' | null>(startTerms.card ? 'active' : null)

  const visible = useMemo(() => sortOwned(filterOwned(owned, filter, data.sets), sort), [owned, filter, data, sort])
  // Under headings, each copy has a tile of its own. In the other orders a row's copies share one.
  const apart = isGrouped(sort)
  const tiles = useMemo(() => deckTiles(visible, apart), [visible, apart])
  const highlighted =
    tiles.find((t) => t.id === highlightedId) ??
    tiles.findLast((t) => t.card.id === highlightedId || highlightedId?.startsWith(`${t.card.id}#`)) ??
    null
  const card = highlighted?.card ?? null

  const cardId = card?.id ?? null
  useEffect(() => {
    onTerms({ ...NO_TERMS, filter, card: cardId })
  }, [filter, cardId, onTerms])

  useLayoutEffect(() => {
    restoreRef.current = (terms) => {
      setFilter(terms.filter)
      setHighlightedId(terms.card)
    }
    focusFilterRef.current = () => filterRef.current?.focus()
  })

  useEffect(() => {
    const id = revealRef.current === 'active' ? highlighted?.id : revealRef.current && tiles[0]?.id
    revealRef.current = null
    if (id) reveal(id)
  })

  useHotkeys({
    suspended: infoOpen,
    undo: () => {},
    focusSearch: () => filterRef.current?.focus(),
    toggleHelp: onToggleHelp,
    cycleFinish: () => {},
  })

  const total = cardsText(cardCount(owned))
  const shown =
    visible.length === owned.length
      ? total
      : apart
        ? `${tiles.length} of ${total}`
        : `${visible.length} of ${owned.length} ${owned.length === 1 ? 'row' : 'rows'}`

  return (
    <>
      <Columns
        search={null}
        main={
          <CardGrid
            listId="deck-grid"
            sectionLabel={`${capital(words().cards)} in ${words().deck}`}
            listLabel={`${capital(words().cards)} in ${deck.name}`}
            title={deck.name}
            count={
              <>
                <span>{shown}</span>
                {' · '}
                <InfoLink
                  deck={deck.name}
                  description={deck.description ? { state: { status: 'ok', text: deck.description }, ensure: () => {} } : null}
                  onOpen={() => setInfoOpen(true)}
                />
              </>
            }
            items={tiles}
            groupOf={apart ? (t) => (sort === 'kind' ? kindGroupOf : typeGroupOf)(t.card) : undefined}
            subgroupOf={sort === 'type' ? (t) => typeSubgroupOf(t.card.printing) : undefined}
            colorsOf={(t) => t.card.printing?.colors}
            sort={{
              value: sort,
              options: PAGE_SORTS,
              onChange: (next) => {
                setSort(next as SortId)
                writePref('sort', next)
              },
            }}
            getId={(t) => t.id}
            renderTile={(t) => (
              <OwnedTile
                key={t.id}
                tile={t}
                set={t.card.printing ? data.sets.get(t.card.printing.set) : undefined}
                highlighted={t.id === highlighted?.id}
                onHighlight={setHighlightedId}
              />
            )}
            highlightedId={highlighted?.id ?? null}
            filter={filter}
            filterLabel={`Filter ${words().cards}`}
            filterPlaceholder={game.text.deckFilter}
            filterRef={filterRef}
            columnsRef={columnsRef}
            emptyText={owned.length ? `No ${words().cards} in ${deck.name} match.` : `${deck.name} has no ${words().cards} yet.`}
            onFilterChange={(value) => {
              // Clearing brings the whole deck back around the active card; starting shows the first found.
              if (!value) revealRef.current = 'active'
              else if (!filter) revealRef.current = 'first'
              setFilter(value)
            }}
            onHighlight={setHighlightedId}
            onEnter={() => {}}
            onBack={() => {}}
            // On a phone, focus would open the keyboard over the page.
            autoFocus={!window.matchMedia?.('(pointer: coarse)').matches}
          />
        }
        aside={
          <EntryPanel mode="readonly" viewOnly card={card} sets={data.sets} emptyText={`Choose a ${words().card} to see it here.`} />
        }
      />
      {infoOpen && (
        <DeckInfoDialog
          deck={deck.name}
          cards={owned}
          description={deck.description ? <p className="break-words whitespace-pre-line">{deck.description}</p> : null}
          pricesUpdatedAt={data.sourceUpdatedAt}
          onClose={() => setInfoOpen(false)}
        />
      )}
    </>
  )
}
