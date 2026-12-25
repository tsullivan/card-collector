/** Trade: one deck's cards, to look through, select and transfer. */
import { codeAndNumber } from './lib/codes.ts'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { game } from './games/current.ts'
import { CardGrid } from './components/CardGrid.tsx'
import { PICTURE, PICTURE_IMAGE } from './components/pictures.ts'
import { CardTile } from './components/CardTile.tsx'
import { Columns } from './components/Columns.tsx'
import { DeckInfoDialog } from './components/DeckInfoDialog.tsx'
import { InfoLink } from './components/InfoLink.tsx'
import { EntryPanel } from './components/EntryPanel.tsx'
import { RecentTransfers } from './components/RecentTransfers.tsx'
import { TileBadge, TileBody } from './components/TileBody.tsx'
import { TransferDialog } from './components/TransferDialog.tsx'
import type { CardDataState } from './hooks/useCardData.ts'
import { useDeckDescription } from './hooks/useDeckDescription.ts'
import { useDeckRows } from './hooks/useDeckRows.ts'
import { useHotkeys } from './hooks/useHotkeys.ts'
import { useTransferState } from './hooks/useTransfers.ts'
import { useReveal } from './hooks/useReveal.ts'
import type { SheetRef } from './hooks/useSheets.ts'
import { finishesOf, finishLabel } from './lib/cards.ts'
import type { SetInfo } from './lib/data/types.ts'
import { sameDeck } from './lib/decks.ts'
import { cardCount, copyIds, deckTiles, describeCopy, describeOwned, filterOwned, ownedCards } from './lib/owned.ts'
import type { CardSearch, DeckTile, OwnedCard } from './lib/owned.ts'
import { needsAttention } from './lib/sheets/queue.ts'
import type { QueueState } from './lib/sheets/queue.ts'
import type { DeckDescriptions, DeckReader, DeckRow, TransferReply } from './lib/sheets/transport.ts'
import { savedSort, SORTS, sortOwned, typeGroupOf, typeSubgroupOf } from './lib/sortOwned.ts'
import type { SortId } from './lib/sortOwned.ts'
import { QueuedImg } from './components/QueuedImg.tsx'
import { writePref } from './lib/prefs.ts'
import { transferText } from './lib/transfer.ts'
import type { TransferMove } from './lib/transfer.ts'
import { canUndo } from './lib/transferHistory.ts'
import type { TransferHistory } from './lib/transferHistory.ts'
import { NO_TERMS, searchUrl } from './lib/viewHistory.ts'
import type { Terms } from './lib/viewHistory.ts'
import { capital, cardsText, words } from './lib/words.ts'

const NO_ROWS: DeckRow[] = []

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
      <div className={`overflow-hidden rounded-md ${PICTURE}`}>
        <QueuedImg url={card.imageUrl} priority="screen" size="tile" alt="" className="size-full" imageClassName={PICTURE_IMAGE} />
      </div>
      <div className="mt-1 truncate text-xs font-medium">
        {codeAndNumber(card.set, card.collectorNumber) || card.setName}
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
  tile: DeckTile
  set: SetInfo | undefined
  checked: boolean
  /** How many copies of the row are checked. */
  picked: number
  /** Picked to show in the side panel: by a click, by focus, or with the arrow keys. */
  highlighted: boolean
  onHighlight: (id: string) => void
  onToggle: (tile: DeckTile) => void
}

const OwnedTile = memo(function OwnedTile({ tile, set, checked, picked, highlighted, onHighlight, onToggle }: TileProps) {
  const { card, copy } = tile
  // A row with only some of its copies checked, one by one, in the order that shows them apart.
  const partial = copy === null && picked > 0 && picked < card.quantity
  return (
    <CardTile
      id={tile.id}
      label={
        copy === null
          ? `${describeOwned(card)}${partial ? `, ${picked} of ${card.quantity} selected` : ''}`
          : describeCopy(card, copy)
      }
      highlighted={highlighted}
      checked={checked}
      partial={partial}
      quantity={copy === null ? card.quantity : undefined}
      onHighlight={onHighlight}
      onToggle={() => onToggle(tile)}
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
  /** Set to this mode's way of sending typing back to its filter. */
  focusTypingRef: RefObject<() => void>
  /** The filter and card to show first, such as ones from the address. */
  startTerms: Terms
  /** Set to this mode's way of showing a view from Back or Forward. */
  restoreRef: RefObject<(terms: Terms) => void>
  /** Told where the filter and card stand, for the address bar. */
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

  const [filter, setFilter] = useState(startTerms.filter)
  const [highlightedId, setHighlightedId] = useState<string | null>(startTerms.card)
  // Checked copies, by `copyIds`, so that ones checked one by one stay counted in every order.
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [transferOpen, setTransferOpen] = useState(false)
  const [infoOpen, setInfoOpen] = useState(false)
  // Held here, so unsaved text is still there when the info is reopened.
  const description = useDeckDescription(descriptions, sheet.id, deck)
  const transferState = useTransferState(transfers)

  const filterRef = useRef<HTMLInputElement>(null)
  const columnsRef = useRef(1)
  /** What to scroll to once a change to the filter shows: the active card, or the first one found. */
  const revealRef = useRef<'active' | 'first' | null>(null)
  const reveal = useReveal()

  const [sort, setSort] = useState<SortId>(savedSort)
  const visible = useMemo(
    () => sortOwned(filterOwned(owned, filter, data?.sets ?? null), sort),
    [owned, filter, data, sort],
  )
  // Under headings, each copy has a tile of its own. In the other orders a row's copies share one.
  const apart = sort === 'type'
  const tiles = useMemo(() => deckTiles(visible, apart), [visible, apart])
  // Nothing is highlighted until you pick a card. When the highlighted copy isn't shown, such as
  // after changing the order, its card stays picked.
  const highlightedTile =
    tiles.find((t) => t.id === highlightedId) ??
    tiles.findLast((t) => t.card.id === highlightedId || highlightedId?.startsWith(`${t.card.id}#`)) ??
    null
  const highlighted = highlightedTile?.card ?? null
  // Rows and copies gone after a refresh drop out of the selection by themselves.
  const picked = new Map<string, number>()
  for (const c of owned) {
    const n = copyIds(c).filter((id) => selected.has(id)).length
    if (n) picked.set(c.id, n)
  }
  const selectedCards = owned.filter((c) => picked.has(c.id))
  /** How many tiles are checked, which the Transfer button says. */
  const checkedTiles = apart ? [...picked.values()].reduce((sum, n) => sum + n, 0) : selectedCards.length

  const saving = queueState.items.filter(
    (i) => needsAttention(i) && i.payload.sheetId === sheet.id && sameDeck(i.payload.deck, deck),
  ).length

  const transfer = async ({ moves, cards, to }: { moves: TransferMove[]; cards: number; to: string }): Promise<TransferReply> => {
    if (!transfers) {
      return { type: 'rejected', code: 'not_configured', message: `Moving ${words().cards} needs a Google connection.` }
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

  // The card in the panel, which the address keeps too. Until the deck is read there's nothing to
  // find it in, so the address keeps the one it names.
  const card = state.status === 'ok' ? (highlighted?.id ?? null) : highlightedId
  useEffect(() => {
    onTerms({ ...NO_TERMS, filter, card })
  }, [filter, card, onTerms])

  useLayoutEffect(() => {
    restoreRef.current = (terms: Terms) => {
      setFilter(terms.filter)
      setHighlightedId(terms.card)
    }
  })

  // Clearing the filter brings the rest of the deck back around the active card, which could push it
  // out of sight. Starting the next one shows what it found from the top again.
  const willChange = (was: string, next: string) => {
    if (was === next) return
    if (!next) revealRef.current = 'active'
    else if (!was) revealRef.current = 'first'
  }
  useEffect(() => {
    const id = revealRef.current === 'active' ? highlightedTile?.id : revealRef.current && tiles[0]?.id
    revealRef.current = null
    if (id) reveal(id)
  })

  // A card the mode started with, such as one from a link, is scrolled to once the deck is read.
  const startCardRef = useRef(startTerms.card)
  useEffect(() => {
    if (state.status !== 'ok' || !startCardRef.current) return
    reveal(startCardRef.current)
    startCardRef.current = null
  })

  const focusFilter = () => filterRef.current?.focus()
  useLayoutEffect(() => {
    focusTypingRef.current = focusFilter
  })

  /** Checks or unchecks a tile: its one copy, or for a whole row, all of its copies or none. */
  const toggle = useCallback(
    ({ id, card, copy }: DeckTile) =>
      setSelected((s) => {
        const next = new Set(s)
        if (copy === null) {
          const ids = copyIds(card)
          const any = ids.some((i) => s.has(i))
          for (const i of ids) {
            if (any) next.delete(i)
            else next.add(i)
          }
        } else if (!next.delete(id)) next.add(id)
        return next
      }),
    [],
  )

  useHotkeys({
    suspended: transferOpen || infoOpen || dialogOpen,
    undo: undoLast,
    focusSearch: focusFilter,
    toggleHelp: onToggleHelp,
    cycleFinish: () => {},
  })

  const rowsText = (n: number) => `${n} ${n === 1 ? 'row' : 'rows'}`
  const shownCount =
    visible.length === owned.length
      ? cardsText(cardCount(owned))
      : apart
        ? `${tiles.length} of ${cardsText(cardCount(owned))}`
        : `${visible.length} of ${rowsText(owned.length)}`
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
        sectionLabel={`${capital(words().cards)} in ${words().deck}`}
        listLabel={`${capital(words().cards)} in ${deck}`}
        title={deck}
        count={count}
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
                onClick={() => setSelected(new Set(visible.flatMap(copyIds)))}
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
              Transfer{checkedTiles ? ` (${checkedTiles})` : ''}…
            </button>
          </div>
        }
        items={tiles}
        groupOf={apart ? (t) => typeGroupOf(t.card) : undefined}
        subgroupOf={(t) => typeSubgroupOf(t.card.printing)}
        colorsOf={(t) => t.card.printing?.colors}
        isChecked={(t) => (t.copy === null ? picked.has(t.card.id) : selected.has(t.id))}
        sort={{
          value: sort,
          options: SORTS,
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
            set={t.card.printing ? data?.sets.get(t.card.printing.set) : undefined}
            checked={t.copy === null ? picked.has(t.card.id) : selected.has(t.id)}
            picked={picked.get(t.card.id) ?? 0}
            highlighted={t.id === highlightedTile?.id}
            onHighlight={setHighlightedId}
            onToggle={toggle}
          />
        )}
        multiselectable
        highlightedId={highlightedTile?.id ?? null}
        filter={filter}
        filterLabel={`Filter ${words().cards}`}
        filterPlaceholder={game.text.deckFilter}
        filterRef={filterRef}
        columnsRef={columnsRef}
        emptyText={owned.length ? `No ${words().cards} in ${deck} match.` : `${deck} has no ${words().cards} yet.`}
        onFilterChange={(value) => {
          willChange(filter, value)
          setFilter(value)
        }}
        onHighlight={setHighlightedId}
        onEnter={() => {
          if (highlightedTile) toggle(highlightedTile)
        }}
        onBack={() => {}}
      />
    )
  }

  return (
    <>
      <Columns
        search={null}
        main={main}
        aside={
          <>
            <EntryPanel
              mode="readonly"
              card={highlighted}
              sets={data?.sets ?? null}
              emptyText={
                state.status === 'ok'
                  ? `Choose a ${words().card} to see it here.`
                  : `The ${words().deck}’s ${words().cards} show here.`
              }
              search={{
                href: (search) => searchUrl(deck, search),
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
                focusFilter()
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
          picked={picked}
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
