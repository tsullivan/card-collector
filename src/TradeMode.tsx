/** Trade: one deck's cards, to look through, select and transfer. */
import { codeAndNumber } from './lib/codes.ts'
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { game } from './games/current.ts'
import { CardGrid } from './components/CardGrid.tsx'
import { CardTile } from './components/CardTile.tsx'
import { Columns } from './components/Columns.tsx'
import { DeckInfoDialog } from './components/DeckInfoDialog.tsx'
import { InfoLink } from './components/InfoLink.tsx'
import { EntryPanel } from './components/EntryPanel.tsx'
import { RecentTransfers } from './components/RecentTransfers.tsx'
import { SearchBar } from './components/SearchBar.tsx'
import { TileBadge, TileBody } from './components/TileBody.tsx'
import { TransferDialog } from './components/TransferDialog.tsx'
import type { CardDataState } from './hooks/useCardData.ts'
import type { CardData } from './lib/data/load.ts'
import { useDeckDescription } from './hooks/useDeckDescription.ts'
import { useDeckRows } from './hooks/useDeckRows.ts'
import { useHotkeys } from './hooks/useHotkeys.ts'
import { useNameSearch } from './hooks/useNameSearch.ts'
import { useTransferState } from './hooks/useTransfers.ts'
import { usePanelImage } from './hooks/usePanelImage.ts'
import { useReveal } from './hooks/useReveal.ts'
import type { SheetRef } from './hooks/useSheets.ts'
import { finishesOf, finishLabel } from './lib/cards.ts'
import type { SetInfo } from './lib/data/types.ts'
import { sameDeck } from './lib/decks.ts'
import {
  cardCount,
  describeOwned,
  filterOwned,
  ownedCardData,
  ownedCards,
  scopeOf,
} from './lib/owned.ts'
import type { CardSearch, OwnedCard, Scope } from './lib/owned.ts'
import { needsAttention } from './lib/sheets/queue.ts'
import type { QueueState } from './lib/sheets/queue.ts'
import type { DeckDescriptions, DeckReader, DeckRow, TransferReply } from './lib/sheets/transport.ts'
import { savedSort, SORTS, sortOwned, typeGroupOf } from './lib/sortOwned.ts'
import type { SortId } from './lib/sortOwned.ts'
import { writePref } from './lib/prefs.ts'
import { transferText } from './lib/transfer.ts'
import type { TransferMove } from './lib/transfer.ts'
import { suggestionByKey } from './lib/suggestions.ts'
import { canUndo } from './lib/transferHistory.ts'
import type { TransferHistory } from './lib/transferHistory.ts'
import { NO_TERMS, urlFor } from './lib/viewHistory.ts'
import type { Terms } from './lib/viewHistory.ts'

const NO_ROWS: DeckRow[] = []

/** An "Only …" the address names, not shown yet. */
interface PendingScope {
  key: string
  /** The deck's card data that didn't have it. */
  tried?: CardData
}

const pendingFor = (key: string | null): PendingScope | null => (key ? { key } : null)

const ACTION_BUTTON =
  'cursor-pointer rounded-md border border-slate-400 px-2 py-1 text-sm disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-500'

/**
 * The row's own variant, as badges. The plain finish, NM and English go without saying, and so does
 * the finish of a printing that comes in only one ("Foil only" already says it).
 */
function rowBadges(card: OwnedCard): string[] {
  const onlyFinish = !!card.printing && finishesOf(card.printing).length === 1
  return [
    card.finish !== game.finishes[0]!.id && !onlyFinish ? finishLabel(card.finish) : '',
    card.condition !== 'NM' ? card.condition : '',
    card.language !== 'en' ? card.language.toUpperCase() : '',
  ].filter(Boolean)
}

/** A tile for a row the loaded card data doesn't have. */
function RowTileBody({ card }: { card: OwnedCard }) {
  return (
    <>
      <div className="aspect-[5/7] overflow-hidden rounded-md bg-slate-200 dark:bg-slate-800">
        {card.imageUrl && <img src={card.imageUrl} alt="" loading="lazy" decoding="async" className="size-full" />}
      </div>
      <div className="mt-1 truncate text-xs font-medium">
        {codeAndNumber(card.set, card.collectorNumber)}
      </div>
      <div className="truncate text-sm">{card.name}</div>
      {rowBadges(card).length > 0 && (
        <div className="mt-0.5 flex flex-wrap gap-1">
          {rowBadges(card).map((badge) => (
            <TileBadge key={badge}>{badge}</TileBadge>
          ))}
        </div>
      )}
    </>
  )
}

interface TileProps {
  card: OwnedCard
  set: SetInfo | undefined
  checked: boolean
  /** Picked to show in the side panel: by a click, by focus, or with the arrow keys. */
  highlighted: boolean
  onHighlight: (id: string) => void
  onToggle: (id: string) => void
}

const OwnedTile = memo(function OwnedTile({ card, set, checked, highlighted, onHighlight, onToggle }: TileProps) {
  return (
    <CardTile
      id={card.id}
      label={describeOwned(card)}
      highlighted={highlighted}
      checked={checked}
      quantity={card.quantity}
      onHighlight={onHighlight}
      onToggle={onToggle}
    >
      {card.printing ? (
        <TileBody printing={card.printing} set={set} showName extraBadges={rowBadges(card)} />
      ) : (
        <RowTileBody card={card} />
      )}
    </CardTile>
  )
})

export function TradeMode({
  cards: cardState,
  sheet,
  deck,
  decks,
  queueState,
  readDeck,
  descriptions,
  transfers,
  focusTypingRef,
  startTerms,
  restoreRef,
  onTerms,
  onSearchCard,
  dialogOpen,
  onMessage,
  onToggleHelp,
}: {
  cards: CardDataState
  sheet: SheetRef
  /** The deck shown. */
  deck: string
  /** Every deck, for choosing where a transfer goes. */
  decks: string[]
  queueState: QueueState
  readDeck: DeckReader
  descriptions?: DeckDescriptions
  /** Recent transfers, which also sends them. Null when moving cards isn't available. */
  transfers: TransferHistory | null
  /** Set to this mode's way of sending typing back to its search box. */
  focusTypingRef: RefObject<() => void>
  /** The search to show first, such as one from the address. */
  startTerms: Terms
  /** Set to this mode's way of showing a search from Back or Forward. */
  restoreRef: RefObject<(terms: Terms) => void>
  /** Told where the search stands, for the address bar. */
  onTerms: (terms: Terms, replace?: boolean) => void
  /** Goes to Search with these words typed in, and this suggestion open if there is one. */
  onSearchCard: (search: CardSearch) => void
  /** A dialog the workspace owns is open, so page shortcuts wait. */
  dialogOpen: boolean
  onMessage: (message: string) => void
  onToggleHelp: () => void
}) {
  const { data } = cardState
  const { state, reload } = useDeckRows(readDeck, sheet.id, deck)
  const rows = state.status === 'ok' ? state.rows : NO_ROWS
  const { remote } = cardState
  useEffect(() => remote?.series(rows.map((row) => row.set)), [remote, rows])
  const owned = useMemo(() => ownedCards(rows, data), [rows, data])
  const ownedData = useMemo(() => (data && state.status === 'ok' ? ownedCardData(data, owned) : null), [data, owned, state.status])

  const [text, setText] = useState(startTerms.q)
  // No suggestion is chosen until the arrow keys pick one, so Enter keeps what the words show.
  const [active, setActive] = useState(-1)
  const [scope, setScope] = useState<Scope | null>(null)
  /** An "Only …" from the address, to show once the deck's cards are there to find it in. */
  const [pendingScope, setPendingScope] = useState(() => pendingFor(startTerms.pick))
  const [filter, setFilter] = useState(startTerms.filter)
  const [highlightedId, setHighlightedId] = useState<string | null>(startTerms.card)
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [transferOpen, setTransferOpen] = useState(false)
  const [infoOpen, setInfoOpen] = useState(false)
  // Held here, so unsaved text is still there when the info is reopened.
  const description = useDeckDescription(descriptions, sheet.id, deck)
  const transferState = useTransferState(transfers)

  const searchRef = useRef<HTMLInputElement>(null)
  const filterRef = useRef<HTMLInputElement>(null)
  const columnsRef = useRef(1)
  /** What to scroll to once a change to the search shows: the active card, or the first one found. */
  const revealRef = useRef<'active' | 'first' | null>(null)
  const reveal = useReveal()

  const suggestions = useNameSearch(ownedData, text)
  const scoped = useMemo(
    () => (scope ? owned.filter((c) => c.printing && scope.printingIds.has(c.printing.id)) : owned),
    [owned, scope],
  )
  // The search's words narrow the list as you type, as the filter's do.
  const searched = useMemo(() => filterOwned(scoped, text, data?.sets ?? null), [scoped, text, data])
  const [sort, setSort] = useState<SortId>(savedSort)
  const visible = useMemo(
    () => sortOwned(filterOwned(searched, filter, data?.sets ?? null), sort),
    [searched, filter, data, sort],
  )
  // Nothing is highlighted until you pick a card.
  const highlighted = visible.find((c) => c.id === highlightedId) ?? null
  // Rows gone after a refresh drop out of the selection by themselves.
  const selectedCards = owned.filter((c) => selected.has(c.id))
  const image = usePanelImage(highlighted?.printing ?? null)

  const saving = queueState.items.filter(
    (i) => needsAttention(i) && i.payload.sheetId === sheet.id && sameDeck(i.payload.deck, deck),
  ).length

  const transfer = async ({ moves, cards, to }: { moves: TransferMove[]; cards: number; to: string }): Promise<TransferReply> => {
    if (!transfers) {
      return { type: 'rejected', code: 'not_configured', message: 'Moving cards needs a Google connection.' }
    }
    // The dialog makes one move per selected card, in the same order.
    const reply = await transfers.send({
      sheetId: sheet.id,
      sheetName: sheet.name,
      from: deck,
      to,
      moves,
      cards: selectedCards.map((c) => ({
        name: c.name,
        set: c.set,
        collectorNumber: c.collectorNumber,
        finish: c.finish,
        condition: c.condition,
        language: c.language,
      })),
    })
    if (reply.type === 'ok') {
      onMessage(`Moved ${transferText(cards, deck, to)}.`)
      setSelected(new Set())
    } else if (reply.type !== 'rejected') {
      onMessage(`The move from ${deck} to ${to} isn’t confirmed. See Recent transfers.`)
      setSelected(new Set())
    }
    // Refused because a row changed: show the deck as it is now. Otherwise show the move.
    if (reply.type !== 'rejected' || reply.code === 'changed' || reply.code === 'missing_row') reload()
    return reply
  }

  /** After an undo or retry: says how it went, and shows the deck again if it changed. */
  const settled = (record: { from: string; to: string }, done: string, reply: TransferReply | null) => {
    if (!reply) return
    if (reply.type === 'ok') onMessage(done)
    else if (reply.type === 'rejected') onMessage(`Not moved: ${reply.message}`)
    else onMessage('Not confirmed. See Recent transfers.')
    if (sameDeck(record.from, deck) || sameDeck(record.to, deck)) reload()
  }

  const undoMove = (id: string, logId: string, again = false) => {
    const record = transferState.records.find((r) => r.id === id)
    const item = record?.items.find((i) => i.logId === logId)
    if (!transfers || !record || !item) return
    const send = again ? transfers.retryUndo(id, logId) : transfers.undo(id, logId)
    void send?.then((reply) =>
      settled(record, `Moved ${item.quantity}× ${item.name} back to ${record.from}.`, reply),
    )
  }

  /** ⌘/Ctrl+Z: moves back every card of the newest transfer in this sheet that can still go back. */
  const undoLast = () => {
    const record = transferState.records.findLast(
      (r) => r.sheetId === sheet.id && r.items.some((i) => canUndo(r, i)),
    )
    if (!transfers || !record) {
      onMessage('Nothing to undo')
      return
    }
    const items = record.items.filter((i) => canUndo(record, i))
    const cards = items.reduce((n, i) => n + i.quantity, 0)
    onMessage(`Moving back ${transferText(cards, record.to, record.from)}…`)
    void Promise.all(items.map((i) => transfers.undo(record.id, i.logId))).then((replies) => {
      if (replies.every((r) => r?.type === 'ok')) onMessage(`Moved ${cardsText(cards)} back to ${record.from}.`)
      else if (replies.some((r) => r?.type === 'rejected')) onMessage('Not all moved back. See Recent transfers.')
      else onMessage('Not confirmed. See Recent transfers.')
      if (sameDeck(record.from, deck) || sameDeck(record.to, deck)) reload()
    })
  }

  const retryTransfer = (id: string) => {
    const record = transferState.records.find((r) => r.id === id)
    if (!transfers || !record) return
    const cards = record.items.reduce((n, i) => n + i.quantity, 0)
    void transfers.retry(id)?.then((reply) => settled(record, `Moved ${transferText(cards, record.from, record.to)}.`, reply))
  }

  if (pendingScope && ownedData && pendingScope.tried !== ownedData) {
    const suggestion = suggestionByKey(ownedData, pendingScope.key)
    if (suggestion) {
      setPendingScope(null)
      setScope(scopeOf(suggestion))
    } else {
      // Kept, so the address doesn't change by itself: that would end Forward.
      setPendingScope({ ...pendingScope, tried: ownedData })
    }
  }

  // Until the "Only …" it names shows, the address keeps it.
  const pick = scope?.key ?? pendingScope?.key ?? null
  // The card in the panel, which the address keeps too. Until the deck is read there's nothing to
  // find it in, so the address keeps the one it names.
  const card = state.status === 'ok' ? (highlighted?.id ?? null) : highlightedId
  useEffect(() => {
    onTerms({ q: text, pick, filter, card })
  }, [text, pick, filter, card, onTerms])

  useLayoutEffect(() => {
    restoreRef.current = (terms: Terms) => {
      setText(terms.q)
      setActive(-1)
      setFilter(terms.filter)
      setHighlightedId(terms.card)
      setScope(null)
      setPendingScope(pendingFor(terms.pick))
    }
  })

  // Clearing a search brings the rest of the deck back around the active card, which could push it
  // out of sight. Starting the next one shows what it found from the top again.
  const willChange = (was: string, next: string) => {
    if (was === next) return
    if (!next) revealRef.current = 'active'
    else if (!was) revealRef.current = 'first'
  }
  useEffect(() => {
    const id = revealRef.current === 'active' ? highlighted?.id : revealRef.current && visible[0]?.id
    revealRef.current = null
    if (id) reveal(id)
  })

  const focusSearch = () => searchRef.current?.focus()
  /** Where typing goes: the filter once the deck is showing, otherwise search. */
  const focusTyping = () => (filterRef.current ?? searchRef.current)?.focus()
  useLayoutEffect(() => {
    focusTypingRef.current = focusSearch
  })

  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s)
      if (!next.delete(id)) next.add(id)
      return next
    })

  /** Shows the whole deck again. The active card is in it, so it stays active. */
  const clearScope = () => {
    revealRef.current = 'active'
    setScope(null)
    setPendingScope(null)
  }

  useHotkeys({
    suspended: transferOpen || infoOpen || dialogOpen,
    undo: undoLast,
    focusSearch,
    toggleHelp: onToggleHelp,
    cycleFinish: () => {},
  })

  const rowsText = (n: number) => `${n} ${n === 1 ? 'row' : 'rows'}`
  const cardsText = (n: number) => `${n} ${n === 1 ? 'card' : 'cards'}`
  const shownCount =
    visible.length === scoped.length
      ? cardsText(cardCount(scoped))
      : `${visible.length} of ${rowsText(scoped.length)}`
  const notes = [
    saving ? `${saving} still saving: Refresh when they’re done` : '',
    state.status === 'ok' && state.refreshing ? 'Refreshing…' : '',
  ].filter(Boolean)
  // Colors and types come from the card data, so there's no info to offer without it.
  const hasInfo = !!data && state.status === 'ok'
  const count = (
    <>
      <span>{shownCount}</span>
      {hasInfo && (
        <>
          {' · '}
          <InfoLink deck={deck} description={description} onOpen={() => setInfoOpen(true)} />
        </>
      )}
      {notes.map((note) => ` · ${note}`)}
    </>
  )

  let main
  if (state.status === 'loading') {
    main = <p className="mt-4 text-sm text-muted" role="status">Reading {deck}…</p>
  } else if (state.status === 'error') {
    main = (
      <p role="alert" className="mt-4 rounded-md bg-red-100 px-3 py-2 text-sm text-red-900 dark:bg-red-950 dark:text-red-100">
        {state.message}
        <button
          type="button"
          className="ml-3 cursor-pointer rounded-md bg-red-700 px-3 py-1 font-semibold text-white"
          onClick={reload}
        >
          Try again
        </button>
      </p>
    )
  } else {
    main = (
      <CardGrid
        listId="owned-grid"
        sectionLabel="Cards in deck"
        listLabel={`Cards in ${deck}`}
        title={deck}
        count={count}
        chips={
          scope && (
            <button
              type="button"
              aria-label={`Showing only ${scope.label}. Show all of ${deck}`}
              className="cursor-pointer rounded-full border border-indigo-400 px-2 py-0.5 text-sm"
              onMouseDown={(e) => e.preventDefault()}
              onClick={clearScope}
            >
              Only {scope.label} ✕
            </button>
          )
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {selectedCards.length ? (
              <button
                type="button"
                className={ACTION_BUTTON}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setSelected(new Set())}
              >
                Clear selection
              </button>
            ) : (
              <button
                type="button"
                className={ACTION_BUTTON}
                disabled={!visible.length}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setSelected(new Set(visible.map((c) => c.id)))}
              >
                Select shown
              </button>
            )}
            <button
              type="button"
              className={ACTION_BUTTON}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                reload()
                description?.forget()
              }}
            >
              Refresh
            </button>
            <button
              type="button"
              aria-haspopup="dialog"
              className="cursor-pointer rounded-md bg-indigo-600 px-3 py-1 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:bg-slate-400 dark:disabled:bg-slate-600"
              disabled={!selectedCards.length}
              onClick={() => setTransferOpen(true)}
            >
              Transfer{selectedCards.length ? ` (${selectedCards.length})` : ''}…
            </button>
          </div>
        }
        items={visible}
        groupOf={sort === 'type' ? typeGroupOf : undefined}
        isChecked={(c) => selected.has(c.id)}
        sort={{
          value: sort,
          options: SORTS,
          onChange: (next) => {
            setSort(next as SortId)
            writePref('sort', next)
          },
        }}
        getId={(c) => c.id}
        renderTile={(c) => (
          <OwnedTile
            key={c.id}
            card={c}
            set={c.printing ? data?.sets.get(c.printing.set) : undefined}
            checked={selected.has(c.id)}
            highlighted={c.id === highlighted?.id}
            onHighlight={setHighlightedId}
            onToggle={toggle}
          />
        )}
        multiselectable
        highlightedId={highlighted?.id ?? null}
        filter={filter}
        filterLabel="Filter cards"
        filterPlaceholder={game.text.deckFilter}
        filterRef={filterRef}
        columnsRef={columnsRef}
        emptyText={owned.length ? `No cards in ${deck} match.` : `${deck} has no cards yet.`}
        onFilterChange={(value) => {
          willChange(filter, value)
          setFilter(value)
        }}
        onHighlight={setHighlightedId}
        onEnter={() => {
          if (highlighted) toggle(highlighted.id)
        }}
        onBack={() => {
          if (scope) clearScope()
          else focusSearch()
        }}
        autoFocus={false}
      />
    )
  }

  return (
    <>
      <Columns
        search={
          <SearchBar
            data={ownedData}
            loading={state.status === 'loading' || (!data && !cardState.error)}
            inputRef={searchRef}
            text={text}
            qty={null}
            // An empty list already says nothing matches.
            suggestions={{ ...suggestions, noLookupMatch: false }}
            active={active}
            open
            label="Search this deck"
            placeholder={`Find in ${deck}: name, type, set code. Also ${game.text.examples.setNumber}`}
            onChange={(value) => {
              willChange(text, value)
              setText(value)
              setActive(-1)
            }}
            onActiveChange={setActive}
            onAccept={(suggestion) => {
              setScope(scopeOf(suggestion))
              setPendingScope(null)
              setText('')
              setActive(-1)
              setFilter('')
              setHighlightedId(null)
              // The arrow keys and Enter work from the filter.
              filterRef.current?.focus()
            }}
            // The words stay, narrowing the list; the arrow keys and Tab work from the filter.
            onEnterText={() => filterRef.current?.focus()}
            onRemoveQty={() => {}}
            onClear={() => {
              willChange(text, '')
              setText('')
              setActive(-1)
            }}
            onFocus={() => {}}
          />
        }
        main={main}
        aside={
          <>
            <EntryPanel
              mode="readonly"
              card={highlighted}
              sets={data?.sets ?? null}
              imageStatus={image.status}
              onImageLoad={image.onLoad}
              onImageError={image.onError}
              emptyText={state.status === 'ok' ? 'Choose a card to see it here.' : 'The deck’s cards show here.'}
              search={{
                href: ({ query, pick }) =>
                  urlFor({ ...NO_TERMS, mode: 'search', deck, q: query, pick }, window.location.href),
                onOpen: onSearchCard,
              }}
            />
            <RecentTransfers
              records={transferState.records}
              sheetId={sheet.id}
              onRetry={retryTransfer}
              onUndo={(id, logId) => {
                undoMove(id, logId)
                // As in Search, typing goes back where it was.
                focusTyping()
              }}
              onRetryUndo={(id, logId) => undoMove(id, logId, true)}
              onDismiss={(id, logId) => transfers?.dismiss(id, logId)}
            />
          </>
        }
      />
      {infoOpen && data && (
        <DeckInfoDialog
          deck={deck}
          cards={owned}
          description={description}
          pricesUpdatedAt={data.sourceUpdatedAt}
          onClose={() => setInfoOpen(false)}
        />
      )}
      {transferOpen && (
        <TransferDialog
          from={deck}
          decks={decks}
          cards={selectedCards}
          onTransfer={transfer}
          onClose={() => {
            setTransferOpen(false)
            // The Transfer button is disabled now, so typing goes back to the filter.
            filterRef.current?.focus()
          }}
        />
      )}
    </>
  )
}
