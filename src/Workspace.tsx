/** The entry screen: search → grid → details. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { ConfirmRepeat } from './components/ConfirmRepeat.tsx'
import { DataStatus } from './components/DataStatus.tsx'
import { DeckPicker } from './components/DeckPicker.tsx'
import { EntryDetails } from './components/EntryDetails.tsx'
import { EntryPanel } from './components/EntryPanel.tsx'
import { HelpPopover } from './components/HelpPopover.tsx'
import { Logo } from './components/Logo.tsx'
import { NewDeckDialog } from './components/NewDeckDialog.tsx'
import { PrintingGrid } from './components/PrintingGrid.tsx'
import { RecentEntries } from './components/RecentEntries.tsx'
import { SearchBar } from './components/SearchBar.tsx'
import { AccountStatus, SheetMenu } from './components/SheetMenu.tsx'
import { NewSheetDialog } from './components/StartScreens.tsx'
import type { CardDataState } from './hooks/useCardData.ts'
import type { Connection } from './hooks/useConnection.ts'
import { useDecks } from './hooks/useDecks.ts'
import { useHotkeys } from './hooks/useHotkeys.ts'
import { useNameSearch } from './hooks/useNameSearch.ts'
import { usePanelImage } from './hooks/usePanelImage.ts'
import { useQueueState } from './hooks/useQueue.ts'
import type { SheetRef } from './hooks/useSheets.ts'
import {
  CONDITIONS,
  defaultFinish,
  defaultLanguage,
  initialHighlight,
  nextFinish,
} from './lib/cards.ts'
import type { Condition } from './lib/cards.ts'
import { findById } from './lib/data/lookup.ts'
import { deckSuffix } from './lib/decks.ts'
import type { NameEntry } from './lib/data/rank.ts'
import { preferredSetFor } from './lib/data/sets.ts'
import type { Finish, Printing } from './lib/data/types.ts'
import { buildPayload } from './lib/entryPayload.ts'
import type { EntrySettings } from './lib/entryPayload.ts'
import { parseQuantity } from './lib/parseQuery.ts'
import { ImagePreloader } from './lib/preload.ts'
import { readPref, writePref } from './lib/prefs.ts'
import { recentEntries, unsavedCount } from './lib/sheets/queue.ts'
import type { QueueState, SheetQueue } from './lib/sheets/queue.ts'
import type { EntryPayload } from './lib/sheets/transport.ts'
import { filterPrintings, firstPrinting, sortedPrintings } from './lib/suggestions.ts'
import type { Suggestion } from './lib/suggestions.ts'

interface GridStage {
  entry: NameEntry
  /** From a set + number lookup. */
  hitId?: string
  /** Everything in a set, not one card's printings. */
  wholeSet: boolean
  /** The preferred set when the grid opened. */
  preferred: string | null
  filter: string
  /** Set once you move the highlight yourself. */
  chosenId: string | null
}

interface Choice<T> {
  printingId: string
  value: T
}

function savedCondition(): Condition {
  const saved = readPref('condition') as Condition | null
  return saved && CONDITIONS.includes(saved) ? saved : 'NM'
}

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
      text: 'Entries are queued but not sent: Google isn’t set up. Add the VITE_GOOGLE_… values to .env.local, then restart npm run dev.',
    })
  }
  if (state.storageError) {
    banners.push({
      text: 'The save queue can’t use browser storage, so new entries are blocked. Free some space or allow site storage, then try again.',
    })
  }
  if (state.nonJsonReplies) {
    banners.push({
      text: 'Google keeps replying with something unexpected. Check your connection, then reload.',
    })
  }
  return banners.map(({ text, action }) => (
    <p key={text} role="status" className="mb-2 rounded-md bg-red-100 px-3 py-2 text-sm text-red-900 dark:bg-red-950 dark:text-red-100">
      {text}
      {action}
    </p>
  ))
}

function SaveIndicator({ state }: { state: QueueState }) {
  const unknown = state.items.filter((i) => i.status === 'unknown' && !i.dismissed).length
  const saving = unsavedCount(state.items) - unknown
  const parts = [
    saving ? `${state.paused ? 'Waiting to save' : 'Saving'} ${saving}…` : '',
    unknown ? `${unknown} to check` : '',
  ].filter(Boolean)
  return (
    <span aria-live="polite" className={`text-sm ${unknown ? 'font-semibold text-red-600 dark:text-red-400' : 'text-muted'}`}>
      {parts.join(' · ') || 'All saved'}
    </span>
  )
}

export function Workspace({
  cards,
  queue,
  sheet,
  connection,
}: {
  cards: CardDataState
  queue: SheetQueue
  /** The spreadsheet new cards go to. */
  sheet: SheetRef
  /** Sign-in and sheet controls. Without it, the header just doesn't offer them. */
  connection?: Connection
}) {
  const { data } = cards
  const queueState = useQueueState(queue)
  const decks = useDecks(queue, queueState, sheet.id)

  const [text, setText] = useState('')
  const [qty, setQty] = useState<number | null>(null)
  const [active, setActive] = useState(0)
  const [grid, setGrid] = useState<GridStage | null>(null)
  const [condition, setCondition] = useState(savedCondition)
  const [language, setLanguage] = useState(() => readPref('language') ?? 'en')
  const [preferred, setPreferred] = useState(() => readPref('preferredSet'))
  const [finishChoice, setFinishChoice] = useState<Choice<Finish> | null>(null)
  const [languageChoice, setLanguageChoice] = useState<Choice<string> | null>(null)
  const [added, setAdded] = useState(0)
  const [message, setMessage] = useState('')
  const [helpOpen, setHelpOpen] = useState(false)
  const [detailsId, setDetailsId] = useState<string | null>(null)
  const [repeatId, setRepeatId] = useState<string | null>(null)
  const [newDeckOpen, setNewDeckOpen] = useState(false)
  const [newSheetOpen, setNewSheetOpen] = useState(false)
  const [syncing, setSyncing] = useState(false)

  const searchRef = useRef<HTMLInputElement>(null)
  const filterRef = useRef<HTMLInputElement>(null)
  const quantityRef = useRef<HTMLInputElement>(null)
  const columnsRef = useRef(1)
  const [preloader] = useState(() => new ImagePreloader())

  // The search box stays at the top of its column, and the grid's header sticks just below it.
  // Its height changes with zoom and wrapping, so measure it into `--search-height` for them.
  const searchAreaRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const area = searchAreaRef.current
    if (!area) return
    const measure = () => area.parentElement?.style.setProperty('--search-height', `${area.offsetHeight}px`)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(area)
    return () => observer.disconnect()
  }, [])

  const suggestions = useNameSearch(data, text)

  const sorted = grid ? sortedPrintings(grid.entry) : null
  const gridFilter = grid?.filter ?? ''
  const wholeSet = !!grid?.wholeSet
  const visible = useMemo(
    () => (sorted && data ? filterPrintings(sorted, gridFilter, data.sets, wholeSet) : []),
    [sorted, gridFilter, data, wholeSet],
  )

  // What Enter will add (grid), or what the grid would highlight first (search).
  let printing: Printing | null = null
  if (data && grid) {
    printing =
      visible.find((p) => p.id === grid.chosenId) ??
      visible[initialHighlight(visible, data.sets, { hitId: grid.hitId, preferred: grid.preferred })] ??
      null
  } else if (data && suggestions.items[active]) {
    printing = firstPrinting(data, suggestions.items[active], preferred)
  }
  const printingId = printing?.id ?? null

  const image = usePanelImage(printing)

  const settings: EntrySettings | null = printing && {
    qty: qty ?? 1,
    finish:
      finishChoice?.printingId === printing.id ? finishChoice.value : defaultFinish(printing),
    condition,
    language:
      languageChoice?.printingId === printing.id
        ? languageChoice.value
        : defaultLanguage(printing, language),
  }

  useEffect(() => {
    if (!grid) {
      preloader.want([])
      return
    }
    const index = visible.findIndex((p) => p.id === printingId)
    if (index < 0) return
    const cols = columnsRef.current
    const offsets = cols > 1 ? [1, -1, cols, -cols] : [1, -1]
    preloader.want(offsets.flatMap((o) => visible[index + o]?.images.map((i) => i.large) ?? []))
  }, [grid, visible, printingId, preloader])

  const focusSearch = () => searchRef.current?.focus()
  /** Where typing goes: the grid's filter while it's open, otherwise search. */
  const focusTyping = () => (grid ? filterRef : searchRef).current?.focus()

  // Focus search once the grid has gone.
  const wantSearchFocus = useRef(false)
  useLayoutEffect(() => {
    if (!grid && wantSearchFocus.current) {
      wantSearchFocus.current = false
      focusSearch()
    }
  })

  const backToSearch = () => {
    wantSearchFocus.current = true
    setGrid(null)
    setFinishChoice(null)
    setLanguageChoice(null)
  }

  const accept = (suggestion: Suggestion) => {
    setMessage('')
    setGrid({
      entry: suggestion.entry,
      hitId: suggestion.type === 'lookup' ? suggestion.printing.id : undefined,
      wholeSet: suggestion.type === 'set',
      // A grid already limited to one set has no use for the preferred one.
      preferred: suggestion.type !== 'lookup' && suggestion.set ? null : preferred,
      filter: '',
      chosenId: null,
    })
  }

  /** Queues an entry, however it was made. False if it couldn't be stored. */
  const enqueue = (payload: EntryPayload, source: Printing | null): boolean => {
    if (!queue.add(payload)) return false
    if (data && source) {
      const nextPreferred = preferredSetFor(source, data.sets)
      setPreferred(nextPreferred)
      writePref('preferredSet', nextPreferred)
    }
    setAdded((n) => n + 1)
    setMessage(`Added ${payload.quantity}× ${payload.name}${deckSuffix(payload.deck, 'to')}`)
    return true
  }

  const add = () => {
    if (!data || !printing || !settings) return
    if (!enqueue(buildPayload(printing, data.sets, settings, {
          deck: decks.deck,
          sheetId: sheet.id,
          sheetName: sheet.name,
        }), printing)) {
      setMessage('Not added: the save queue couldn’t be stored.')
      return
    }
    setText('')
    setQty(null)
    setActive(0)
    backToSearch()
  }

  const describe = (p: EntryPayload) =>
    `${p.quantity}× ${p.name} (${p.set.toUpperCase()} #${p.collectorNumber})${deckSuffix(p.deck, 'from')}`

  const selectDeck = (deck: string) => {
    decks.select(deck)
    setMessage(`Adding cards to ${deck}`)
    // Otherwise the next keystrokes would pick a deck by name.
    focusTyping()
  }

  const syncDecks = async () => {
    setSyncing(true)
    setMessage('Syncing decks…')
    const { reply, found, removed, missing } = await decks.sync()
    setSyncing(false)
    if (!reply) setMessage('No sheet is chosen, so there are no decks to sync.')
    else if (reply.type === 'ok') {
      const count = (list: string[], word = '') =>
        `${list.length} ${word}${list.length === 1 ? 'deck' : 'decks'}: ${list.join(', ')}`
      const parts = [
        found.length ? `Found ${count(found, 'new ')}` : '',
        removed.length ? `Removed ${count(removed)}` : '',
        missing
          ? `“${missing}” is selected but isn’t in the sheet. Adding a card will create it again.`
          : '',
      ].filter(Boolean)
      setMessage(parts.join(' · ') || 'Decks are up to date.')
    } else if (reply.type === 'bad_token') {
      setMessage('Your Google sign-in ended. Choose Reconnect.')
    } else if (reply.type === 'unsupported') {
      setMessage(`Couldn’t read the sheet: ${reply.message}`)
    } else setMessage(`Couldn’t reach the sheet: ${reply.message}`)
  }

  const undoLast = () => {
    const item = queue.undoLast()
    setMessage(item ? `Undoing ${describe(item.payload)}` : 'Nothing to undo')
  }

  const undo = (id: string) => {
    const item = queueState.items.find((i) => i.id === id)
    if (item && queue.undo(id)) setMessage(`Undoing ${describe(item.payload)}`)
    focusTyping()
  }

  const chooseFinish = (value: Finish) => {
    if (printing) setFinishChoice({ printingId: printing.id, value })
  }

  // Looked up on each render, so a dialog follows its entry's save status.
  const entries = detailsId || repeatId ? recentEntries(queueState.items) : []
  const detailsEntry = entries.find((e) => e.item.id === detailsId)
  const repeatEntry = entries.find((e) => e.item.id === repeatId)
  // Old entries are trimmed from history; don't keep pointing at one.
  if (detailsId && !detailsEntry) setDetailsId(null)
  if (repeatId && !repeatEntry) setRepeatId(null)

  const printingOf = (p: EntryPayload): Printing | null =>
    (data && findById(data.bySetNumber, p.set, p.collectorNumber, p.scryfallId)) || null

  useHotkeys({
    suspended: !!detailsEntry || !!repeatEntry || newDeckOpen || newSheetOpen,
    undo: undoLast,
    focusSearch: () => {
      if (grid) backToSearch()
      else focusSearch()
    },
    toggleHelp: () => setHelpOpen((o) => !o),
    cycleFinish: () => {
      if (printing && settings) chooseFinish(nextFinish(printing, settings.finish))
    },
  })

  return (
    // Exactly one window tall, so the page never scrolls; the areas inside do.
    // `overflow-clip` also stops focus or `scrollIntoView` from shifting the page.
    <div className="relative mx-auto flex h-dvh max-w-7xl flex-col overflow-clip px-4 pt-5 pb-2">
      {/*
        One row; it only wraps when the window is too narrow to fit it. The text shares the logo's
        baseline (the logo's bottom edge), and the round buttons centre on the text.
      */}
      <header className="mb-1 flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <Logo />
        <DataStatus sourceUpdatedAt={data?.sourceUpdatedAt ?? null} checkedAt={cards.checkedAt} />
        <div className="ml-auto flex flex-wrap items-baseline gap-x-4 gap-y-1">
          {connection && <AccountStatus connection={connection} />}
          <DeckPicker
            decks={decks.decks}
            deck={decks.deck}
            syncing={syncing}
            onSelect={selectDeck}
            onNew={() => setNewDeckOpen(true)}
            onSync={() => {
              void syncDecks()
              focusTyping()
            }}
          />
          <SaveIndicator state={queueState} />
          <div className="flex items-center gap-x-4 self-center">
            {connection && (
              <SheetMenu
                connection={connection}
                sheet={sheet}
                onCreate={() => setNewSheetOpen(true)}
                onDone={focusTyping}
              />
            )}
            <HelpPopover
              open={helpOpen}
              onToggle={() => setHelpOpen((o) => !o)}
              onClose={() => setHelpOpen(false)}
            />
          </div>
        </div>
      </header>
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

      {/*
        Side by side, each column scrolls by itself. Stacked, they scroll together.
        The scrolling areas are `relative` so that they contain screen-reader-only
        text, and padded so that focus rings and the panel's flash aren't cut off.
      */}
      <div className="relative -mx-1 min-h-0 flex-1 overflow-y-auto md:grid md:grid-cols-[minmax(0,1fr)_var(--sidebar-width)] md:grid-rows-[minmax(0,1fr)] md:gap-2 md:overflow-clip">
        <main className="relative p-1 md:min-h-0 md:overflow-y-auto">
          {/*
            `-top-1` covers the column's padding, so tiles can't show above the search box. The
            shadow, in the page colour, covers the pixel that rounding can leave above it at some
            zoom levels and screens.
          */}
          <div
            ref={searchAreaRef}
            className="sticky -top-1 z-10 -mt-1 bg-slate-50 pt-1 shadow-[0_-0.25rem_0_var(--color-slate-50)] dark:bg-slate-950 dark:shadow-[0_-0.25rem_0_var(--color-slate-950)]"
          >
            <SearchBar
              data={data}
              loading={!data && !cards.error}
              inputRef={searchRef}
              text={text}
              qty={qty}
              suggestions={suggestions}
              active={active}
              open={!grid}
              onChange={(value) => {
                const parsed = parseQuantity(value)
                if (parsed.qty !== null) setQty(parsed.qty)
                setText(parsed.text)
                setActive(0)
                setMessage('')
                if (grid) setGrid(null)
              }}
              onActiveChange={setActive}
              onAccept={accept}
              onRemoveQty={() => setQty(null)}
              onClear={() => {
                setText('')
                setQty(null)
                setActive(0)
              }}
              onFocus={() => {
                if (grid) backToSearch()
              }}
            />
          </div>
          {data && grid && (
            <PrintingGrid
              key={grid.entry.key}
              title={grid.entry.name}
              wholeSet={wholeSet}
              printings={visible}
              total={grid.entry.printings.length}
              sets={data.sets}
              highlightedId={printingId}
              filter={grid.filter}
              filterRef={filterRef}
              columnsRef={columnsRef}
              preferred={grid.preferred}
              onFilterChange={(filter) => setGrid((g) => g && { ...g, filter })}
              onHighlight={(id) => setGrid((g) => g && { ...g, chosenId: id })}
              onAdd={add}
              onEditDetails={() => quantityRef.current?.focus()}
              onBack={backToSearch}
              onClearPreferred={() => {
                setPreferred(null)
                writePref('preferredSet', null)
                setGrid((g) => g && { ...g, preferred: null })
              }}
            />
          )}
        </main>
        <aside className="relative mt-2 p-1 md:mt-0 md:min-h-0 md:overflow-y-auto">
          <EntryPanel
            printing={printing}
            sets={data?.sets ?? null}
            settings={settings}
            imageStatus={image.status}
            onImageLoad={image.onLoad}
            onImageError={image.onError}
            added={added}
            quantityRef={quantityRef}
            onQuantity={setQty}
            onFinish={chooseFinish}
            onCondition={(value) => {
              setCondition(value)
              writePref('condition', value)
            }}
            onLanguage={(value) => {
              if (!printing) return
              setLanguageChoice({ printingId: printing.id, value })
              // A non-English printing doesn't change the saved preference.
              if (printing.lang === 'en') {
                setLanguage(value)
                writePref('language', value)
              }
            }}
            onAdd={add}
            onBack={focusTyping}
          />
          <RecentEntries
            items={queueState.items}
            currentSheetId={sheet.id}
            onOpen={setDetailsId}
            onRepeat={setRepeatId}
            onUndo={undo}
            onRetry={(id) => queue.retry(id)}
            onDismiss={(id) => queue.dismiss(id)}
          />
        </aside>
      </div>
      <footer className="pt-2 text-xs text-muted">
        Card data and images from{' '}
        <a className="underline" href="https://scryfall.com" target="_blank" rel="noreferrer">
          Scryfall
        </a>
        . This app isn’t produced or endorsed by Scryfall. Magic: The Gathering is © Wizards of the
        Coast.
      </footer>
      {detailsEntry && (
        <EntryDetails
          key={detailsEntry.item.id}
          entry={detailsEntry}
          printing={printingOf(detailsEntry.item.payload)}
          onClose={() => setDetailsId(null)}
        />
      )}
      {newDeckOpen && (
        <NewDeckDialog
          decks={decks.decks}
          onCreate={(name) => {
            decks.create(name)
            setMessage(`Adding cards to ${name.trim()}`)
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
      {repeatEntry && (
        <ConfirmRepeat
          key={repeatEntry.item.id}
          original={repeatEntry.item.payload}
          data={data}
          printing={printingOf(repeatEntry.item.payload)}
          onAdd={enqueue}
          onClose={() => setRepeatId(null)}
        />
      )}
    </div>
  )
}
