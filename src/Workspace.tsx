/** The workspace: header, messages and footer around the current mode. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { game } from './games/current.ts'
import { SearchMode } from './SearchMode.tsx'
import { Inks } from './components/Inks.tsx'
import { Columns } from './components/Columns.tsx'
import { ExportDialog } from './components/ExportDialog.tsx'
import { ModeMenu } from './components/ModeMenu.tsx'
import { NewDeckDialog } from './components/NewDeckDialog.tsx'
import { NewSheetDialog } from './components/StartScreens.tsx'
import { WorkspaceHeader } from './components/WorkspaceHeader.tsx'
import type { ScrollMemory } from './hooks/useScrollMemory.ts'
import type { CardDataState } from './hooks/useCardData.ts'
import type { Connection } from './hooks/useConnection.ts'
import { useDecks } from './hooks/useDecks.ts'
import { useQueueState } from './hooks/useQueue.ts'
import type { SheetRef } from './hooks/useSheets.ts'
import { sameDeck } from './lib/decks.ts'
import type { CardSearch } from './lib/owned.ts'
import { savedMode } from './lib/modes.ts'
import type { Mode } from './lib/modes.ts'
import { writePref } from './lib/prefs.ts'
import { SEARCH_SHORTCUTS, TRADE_SHORTCUTS } from './lib/shortcuts.ts'
import { unsavedCount } from './lib/sheets/queue.ts'
import type { QueueState, SheetQueue } from './lib/sheets/queue.ts'
import type { DeckDescriptions, DeckLister, DeckReader } from './lib/sheets/transport.ts'
import type { TransferHistory } from './lib/transferHistory.ts'
import { linkedView, NO_TERMS, termsOf, ViewHistory } from './lib/viewHistory.ts'
import type { Terms } from './lib/viewHistory.ts'
import { TradeMode } from './TradeMode.tsx'
import { capital, words } from './lib/words.ts'

const BANNER_BUTTON = 'ml-3 cursor-pointer rounded-md bg-red-700 px-3 py-1 font-semibold text-white'
const BANNER_BUTTON_2 =
  'ml-2 cursor-pointer rounded-md border border-red-700 px-3 py-1 font-semibold dark:border-red-300'

function QueueBanners({
  state,
  onReconnect,
  onChooseSheet,
  onRetrySheet,
  onAbandonSheet,
}: {
  state: QueueState
  onReconnect?: () => void
  /** Opens Google Drive, to choose a sheet again. */
  onChooseSheet?: () => void
  onRetrySheet: (sheetId: string) => void
  onAbandonSheet: (sheetId: string) => void
}) {
  const banners: { text: string; action?: ReactNode }[] = []
  if (state.paused === 'bad_token') {
    const waiting = unsavedCount(state.items)
    banners.push({
      text: `Google sign-in ended. ${
        waiting
          ? `${waiting} ${waiting === 1 ? 'entry is' : 'entries are'} waiting and will be saved after you reconnect.`
          : 'Reconnect to keep saving.'
      }`,
      action: onReconnect && (
        <button type="button" className={BANNER_BUTTON} onClick={onReconnect}>
          Reconnect
        </button>
      ),
    })
  }
  for (const sheet of state.blocked) {
    const name = sheet.sheetName ? `“${sheet.sheetName}”` : 'A sheet'
    banners.push({
      text: `${name}: ${sheet.message} ${sheet.count} ${
        sheet.count === 1 ? 'entry is' : 'entries are'
      } waiting for it.`,
      action: (
        <>
          {onChooseSheet && (
            <button type="button" className={BANNER_BUTTON} onClick={onChooseSheet}>
              Choose from Google Drive…
            </button>
          )}
          <button
            type="button"
            className={onChooseSheet ? BANNER_BUTTON_2 : BANNER_BUTTON}
            onClick={() => onRetrySheet(sheet.sheetId)}
          >
            Try again
          </button>
          <button type="button" className={BANNER_BUTTON_2} onClick={() => onAbandonSheet(sheet.sheetId)}>
            Don’t save them
          </button>
        </>
      ),
    })
  }
  if (state.paused === 'not_configured') {
    banners.push({
      text: `Entries are queued but not sent: Google isn’t set up. Add the VITE_GOOGLE_… values to .env.local, then restart npm run dev.`,
    })
  }
  if (state.storageError) {
    banners.push({
      text: 'The save queue can’t use browser storage, so new entries are blocked. Free some space or allow site storage, then try again.',
    })
  }
  return banners.map(({ text, action }) => (
    <p key={text} role="status" className="mb-2 rounded-md bg-red-100 px-3 py-2 text-sm text-red-900 dark:bg-red-950 dark:text-red-100">
      {text}
      {action}
    </p>
  ))
}

export function Workspace({
  cards,
  queue,
  sheet,
  connection,
  readDeck,
  descriptions,
  listDecks,
  transfers,
}: {
  cards: CardDataState
  queue: SheetQueue
  /** The spreadsheet new cards go to. */
  sheet: SheetRef
  /** Sign-in and sheet controls. Without it, the header just doesn't offer them. */
  connection?: Connection
  /** Reads a deck's cards, for Trade. Without it, that mode says so. */
  readDeck?: DeckReader
  /** Reads and writes deck descriptions. Without it, a deck's info has none. */
  descriptions?: DeckDescriptions
  /** Lists the sheet's decks, for exporting them. */
  listDecks?: DeckLister
  /** Recent transfers, for moving cards in Trade. Without it, that mode says so. */
  transfers?: TransferHistory
}) {
  const { data } = cards
  const queueState = useQueueState(queue)
  // What the address asked for when the page opened.
  const [linked] = useState(() => linkedView(sheet.id))
  const decks = useDecks(queue, queueState, sheet.id, linked.deck)

  const [mode, setMode] = useState<Mode>(() => linked.mode ?? savedMode())
  /** The search a mode starts with when it appears: none, unless Back or Forward brought it. */
  const [startTerms, setStartTerms] = useState(() => termsOf(linked))
  const [history] = useState(() => new ViewHistory(sheet.id))
  const [message, setMessage] = useState('')
  const [scrollMemory] = useState<ScrollMemory>(() => new Map())
  // A linked deck the sheet turned out not to have.
  const [reportedDeck, setReportedDeck] = useState<string | null>(null)
  if (decks.rejected && decks.rejected !== reportedDeck) {
    setReportedDeck(decks.rejected)
    setMessage(`The link’s ${words().deck} “${decks.rejected}” isn’t in this sheet. Showing ${decks.deck}.`)
  }
  const [helpOpen, setHelpOpen] = useState(false)
  const [newDeckOpen, setNewDeckOpen] = useState(false)
  const [newSheetOpen, setNewSheetOpen] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  // The dev server saves the export, so a built app can't offer it.
  const canExport = import.meta.env.DEV && !!data && !!listDecks && !!readDeck && !!descriptions

  /** Sends typing back where the current mode keeps it. The mode sets this. */
  const focusTypingRef = useRef<() => void>(() => {})
  const focusTyping = () => focusTypingRef.current()
  /** Shows a search from Back or Forward in the mode that's open. The mode sets this. */
  const restoreRef = useRef<(terms: Terms) => void>(() => {})

  const { deck } = decks
  /** The mode tells this where its search stands, for the address bar. */
  const showTerms = useCallback(
    (terms: Terms, replace?: boolean) => history.show({ ...termsOf(terms), mode, deck }, replace),
    [history, mode, deck],
  )
  // Trade without a Google connection has no mode to say so.
  const tradeMissing = mode === 'trade' && !readDeck
  useEffect(() => {
    if (tradeMissing) showTerms(NO_TERMS)
  }, [tradeMissing, showTerms])

  /** Back or Forward: shows the mode, deck and search the entry holds. */
  const onPop = () => {
    history.popped()
    const view = linkedView(sheet.id)
    const nextMode = view.mode ?? mode
    // Only a deck still in the list, so going back never makes one.
    const nextDeck = (view.deck && decks.decks.find((d) => sameDeck(d, view.deck!))) || deck
    const terms = termsOf(view)
    if (nextMode !== mode) {
      setMode(nextMode)
      writePref('mode', nextMode)
      setMessage('')
    }
    if (nextDeck !== deck) decks.select(nextDeck)
    setStartTerms(terms)
    // A mode that stays open shows the search itself; one that appears starts with it.
    if (nextMode === mode && (mode === 'search' || nextDeck === deck)) restoreRef.current(terms)
    // If the entry's deck is gone, or it was another sheet's, the address shows what's open instead.
    history.show({ ...terms, mode: nextMode, deck: nextDeck }, true)
  }
  const onPopRef = useRef(onPop)
  useLayoutEffect(() => {
    onPopRef.current = onPop
  })
  useEffect(() => {
    const listener = () => onPopRef.current()
    window.addEventListener('popstate', listener)
    return () => window.removeEventListener('popstate', listener)
  }, [])

  /** From a card in Trade: Search, with these words typed in and the card's printings open. */
  const searchCard = ({ query, pick }: CardSearch) => {
    setMode('search')
    writePref('mode', 'search')
    setMessage('')
    setStartTerms({ ...NO_TERMS, q: query, pick })
  }

  /** From an entry in Search: its deck in Trade, with the card active. */
  const tradeCard = (name: string, card: string) => {
    // The list's own spelling of the deck's name.
    const found = decks.decks.find((d) => sameDeck(d, name)) ?? name
    setMode('trade')
    writePref('mode', 'trade')
    setMessage('')
    if (found !== deck) decks.select(found)
    setStartTerms({ ...NO_TERMS, card })
  }

  const selectDeck = (deck: string) => {
    decks.select(deck)
    // Trade shows the deck afresh, without the last one's search.
    setStartTerms(NO_TERMS)
    setMessage(`${mode === 'trade' ? 'Showing' : `Adding ${words().cards} to`} ${deck}`)
    // Otherwise the next keystrokes would pick a deck by name.
    focusTyping()
  }

  const syncDecks = async () => {
    setSyncing(true)
    setMessage(`Syncing ${words().decks}…`)
    const { reply, found, removed, missing } = await decks.sync()
    setSyncing(false)
    if (!reply) setMessage(`No sheet is chosen, so there are no ${words().decks} to sync.`)
    else if (reply.type === 'ok') {
      const count = (list: string[], word = '') =>
        `${list.length} ${word}${list.length === 1 ? words().deck : words().decks}: ${list.join(', ')}`
      const parts = [
        found.length ? `Found ${count(found, 'new ')}` : '',
        removed.length ? `Removed ${count(removed)}` : '',
        missing
          ? `“${missing}” is selected but isn’t in the sheet. Adding a ${words().card} will create it again.`
          : '',
      ].filter(Boolean)
      setMessage(parts.join(' · ') || `${capital(words().decks)} are up to date.`)
    } else if (reply.type === 'bad_token') {
      setMessage('Your Google sign-in ended. Choose Reconnect.')
    } else setMessage(`Couldn’t reach the sheet: ${reply.message}`)
  }

  return (
    // Exactly one window tall, so the page never scrolls; the areas inside do.
    // `overflow-clip` also stops focus or `scrollIntoView` from shifting the page.
    // Wide enough for a grid's twelve columns beside the panel, and no wider.
    <div className="relative mx-auto flex h-dvh max-w-[146rem] flex-col overflow-clip px-4 pt-5 pb-2">
      <Inks />
      <WorkspaceHeader
        leading={
          <ModeMenu
            mode={mode}
            onChange={(next) => {
              setMode(next)
              writePref('mode', next)
              setMessage('')
              setStartTerms(NO_TERMS)
            }}
          />
        }
        sourceUpdatedAt={data?.sourceUpdatedAt ?? null}
        checkedAt={cards.checkedAt}
        connection={connection}
        sheet={sheet}
        queueState={queueState}
        decks={decks.decks}
        deck={decks.deck}
        syncing={syncing}
        onSelectDeck={selectDeck}
        onNewDeck={() => setNewDeckOpen(true)}
        onSyncDecks={() => {
          void syncDecks()
          focusTyping()
        }}
        onCreateSheet={() => setNewSheetOpen(true)}
        onDone={focusTyping}
        help={{
          open: helpOpen,
          onToggle: () => setHelpOpen((o) => !o),
          onClose: () => setHelpOpen(false),
          shortcuts: mode === 'trade' ? TRADE_SHORTCUTS : SEARCH_SHORTCUTS,
        }}
      />
      {cards.error && (
        <p role="alert" className="mb-2 rounded-md bg-red-100 px-3 py-2 text-red-900 dark:bg-red-950 dark:text-red-100">
          {cards.error}
        </p>
      )}
      {connection?.error && (
        <p role="alert" className="mb-2 rounded-md bg-red-100 px-3 py-2 text-sm text-red-900 dark:bg-red-950 dark:text-red-100">
          {connection.error}
          <button type="button" className={BANNER_BUTTON_2} onClick={connection.clearError}>
            Dismiss
          </button>
        </p>
      )}
      <QueueBanners
        state={queueState}
        onReconnect={connection?.signIn}
        onChooseSheet={connection && (() => void connection.pickFromDrive())}
        onRetrySheet={(id) => queue.retrySheet(id)}
        onAbandonSheet={(id) => queue.abandonSheet(id)}
      />
      {/* Exactly one line kept free, so the page doesn't move when a message appears. */}
      <p aria-live="polite" className="min-h-lh text-sm text-muted">
        {message}
      </p>

      {mode === 'search' ? (
        <SearchMode
          cards={cards}
          queue={queue}
          queueState={queueState}
          sheet={sheet}
          deck={decks.deck}
          focusTypingRef={focusTypingRef}
          startTerms={startTerms}
          restoreRef={restoreRef}
          onTerms={showTerms}
          decks={decks.decks}
          onTradeCard={readDeck ? tradeCard : undefined}
          scrollMemory={scrollMemory}
          dialogOpen={newDeckOpen || newSheetOpen}
          onMessage={setMessage}
          onToggleHelp={() => setHelpOpen((o) => !o)}
        />
      ) : readDeck ? (
        <TradeMode
          // A deck of its own: search, filter and selection start over.
          key={`${sheet.id}\n${decks.deck}`}
          cards={cards}
          sheet={sheet}
          deck={decks.deck}
          decks={decks.decks}
          queueState={queueState}
          readDeck={readDeck}
          descriptions={descriptions}
          transfers={transfers ?? null}
          focusTypingRef={focusTypingRef}
          startTerms={startTerms}
          restoreRef={restoreRef}
          onTerms={showTerms}
          onSearchCard={searchCard}
          onExport={canExport ? () => setExportOpen(true) : undefined}
          dialogOpen={newDeckOpen || newSheetOpen || exportOpen}
          onMessage={setMessage}
          onToggleHelp={() => setHelpOpen((o) => !o)}
        />
      ) : (
        <Columns
          search={null}
          main={<p className="mt-4 text-sm text-muted">Viewing a {words().deck} needs a Google connection.</p>}
          aside={null}
        />
      )}
      <footer className="pt-2 text-xs text-muted">
        {capital(words().data)} and images from{' '}
        <a className="underline" href={game.source.url} target="_blank" rel="noreferrer">
          {game.source.name}
        </a>
        . {game.disclaimer}
      </footer>
      {canExport && exportOpen && (
        <ExportDialog
          sheet={sheet}
          data={data}
          listDecks={listDecks}
          readDeck={readDeck}
          descriptions={descriptions}
          onClose={() => {
            setExportOpen(false)
            focusTyping()
          }}
        />
      )}
      {newDeckOpen && (
        <NewDeckDialog
          decks={decks.decks}
          onCreate={(name) => {
            decks.create(name)
            setStartTerms(NO_TERMS)
            setMessage(`${mode === 'trade' ? 'Showing' : `Adding ${words().cards} to`} ${name.trim()}`)
          }}
          onClose={() => {
            setNewDeckOpen(false)
            // Focus went back to the deck menu; typing belongs in search.
            focusTyping()
          }}
        />
      )}
      {newSheetOpen && connection && (
        <NewSheetDialog
          onCreate={(name) => void connection.createSheet(name)}
          onClose={() => {
            setNewSheetOpen(false)
            focusTyping()
          }}
        />
      )}
    </div>
  )
}
