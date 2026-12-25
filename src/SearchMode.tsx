/** Search: search → grid → details, then add to the selected deck. */
import { codeAndNumber } from './lib/codes.ts'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { Columns } from './components/Columns.tsx'
import { ConfirmRepeat } from './components/ConfirmRepeat.tsx'
import { EntryDetails } from './components/EntryDetails.tsx'
import { EntryPanel } from './components/EntryPanel.tsx'
import { PrintingGrid } from './components/PrintingGrid.tsx'
import { game } from './games/current.ts'
import { RecentEntries } from './components/RecentEntries.tsx'
import { SearchBar } from './components/SearchBar.tsx'
import type { SearchTo } from './components/SearchLinks.tsx'
import type { CardDataState } from './hooks/useCardData.ts'
import { useHotkeys } from './hooks/useHotkeys.ts'
import { useNameSearch } from './hooks/useNameSearch.ts'
import type { SheetRef } from './hooks/useSheets.ts'
import {
  CONDITIONS,
  defaultFinish,
  defaultLanguage,
  initialHighlight,
  nextFinish,
} from './lib/cards.ts'
import type { Condition } from './lib/cards.ts'
import type { CardData } from './lib/data/load.ts'
import { findById } from './lib/data/lookup.ts'
import { deckSuffix } from './lib/decks.ts'
import type { NameEntry } from './lib/data/rank.ts'
import { preferredSetFor } from './lib/data/sets.ts'
import type { Finish, Printing } from './lib/data/types.ts'
import { buildPayload } from './lib/entryPayload.ts'
import type { EntrySettings } from './lib/entryPayload.ts'
import { searchForSet } from './lib/owned.ts'
import { parseQuantity, withQuantity } from './lib/parseQuery.ts'
import { readPref, writePref } from './lib/prefs.ts'
import { recentEntries } from './lib/sheets/queue.ts'
import type { QueueState, SheetQueue } from './lib/sheets/queue.ts'
import { useScrollMemory } from './hooks/useScrollMemory.ts'
import type { ScrollMemory } from './hooks/useScrollMemory.ts'
import { sameDeck } from './lib/decks.ts'
import type { EntryPayload } from './lib/sheets/transport.ts'
import { savedPrintingSort, sortPrintings } from './lib/sortPrintings.ts'
import type { PrintingSortId } from './lib/sortPrintings.ts'
import { filterPrintings, firstPrinting, sortedPrintings, suggestionByKey } from './lib/suggestions.ts'
import type { Suggestion } from './lib/suggestions.ts'
import { NO_TERMS, searchUrl, tradeUrl } from './lib/viewHistory.ts'
import type { Terms } from './lib/viewHistory.ts'

interface GridStage {
  /** The suggestion that opened it. */
  key: string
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

/** Printings the address names, not open yet. */
interface Pending {
  pick: string
  filter: string
  /** The card that was active. */
  card: string | null
  /** The card data that didn't have them. */
  tried?: CardData
}

const pendingFor = ({ pick, filter, card }: Terms): Pending | null => (pick ? { pick, filter, card } : null)

interface Choice<T> {
  printingId: string
  value: T
}

function savedCondition(): Condition {
  const saved = readPref('condition') as Condition | null
  return saved && CONDITIONS.includes(saved) ? saved : 'NM'
}

export function SearchMode({
  cards,
  queue,
  queueState,
  sheet,
  deck,
  focusTypingRef,
  startTerms,
  restoreRef,
  onTerms,
  decks,
  onTradeCard,
  scrollMemory,
  dialogOpen,
  onMessage,
  onToggleHelp,
}: {
  cards: CardDataState
  queue: SheetQueue
  queueState: QueueState
  /** The spreadsheet new cards go to. */
  sheet: SheetRef
  /** The deck new cards go to. */
  deck: string
  /** Set to this mode's way of sending typing back to its search box or filter. */
  focusTypingRef: RefObject<() => void>
  /** The search to show first, such as one from the address. */
  startTerms: Terms
  /** Set to this mode's way of showing a search from Back or Forward. */
  restoreRef: RefObject<(terms: Terms) => void>
  /** Told where the search stands, for the address bar. */
  onTerms: (terms: Terms, replace?: boolean) => void
  /** Every deck. */
  decks: string[]
  /** Goes to a deck in Trade with this card active. Without it, there's no Trade to go to. */
  onTradeCard?: (deck: string, card: string) => void
  /** Kept above this mode, so it lasts through a visit to Trade. */
  scrollMemory: ScrollMemory
  /** A dialog the workspace owns is open, so page shortcuts wait. */
  dialogOpen: boolean
  onMessage: (message: string) => void
  onToggleHelp: () => void
}) {
  const { data } = cards

  // The address keeps a quantity in front of the words, as typed: "2 NCC 205".
  const [text, setText] = useState(() => parseQuantity(startTerms.q).text)
  const [qty, setQty] = useState<number | null>(() => parseQuantity(startTerms.q).qty)
  const [active, setActive] = useState(0)
  const [grid, setGrid] = useState<GridStage | null>(null)
  /** Printings from the address, to open once the card data is there to find them in. */
  const [pending, setPending] = useState<Pending | null>(() => pendingFor(startTerms))
  const [condition, setCondition] = useState(savedCondition)
  const [language, setLanguage] = useState(() => readPref('language') ?? 'en')
  const [preferred, setPreferred] = useState(() => readPref('preferredSet'))
  const [finishChoice, setFinishChoice] = useState<Choice<Finish> | null>(null)
  const [languageChoice, setLanguageChoice] = useState<Choice<string> | null>(null)
  const [added, setAdded] = useState(0)
  const [detailsId, setDetailsId] = useState<string | null>(null)
  const [repeatId, setRepeatId] = useState<string | null>(null)

  const searchRef = useRef<HTMLInputElement>(null)
  const filterRef = useRef<HTMLInputElement>(null)
  const quantityRef = useRef<HTMLInputElement>(null)
  const columnsRef = useRef(1)

  const suggestions = useNameSearch(data, text)
  const { remote, remoteError } = cards
  useEffect(() => remote?.search(text), [remote, text])
  const messageRef = useRef(onMessage)
  useLayoutEffect(() => {
    messageRef.current = onMessage
  })
  useEffect(() => {
    if (remoteError) messageRef.current(remoteError)
  }, [remoteError])

  const sorted = grid ? sortedPrintings(grid.entry) : null
  const gridFilter = grid?.filter ?? ''
  const wholeSet = !!grid?.wholeSet
  const [printingSort, setPrintingSort] = useState<PrintingSortId>(savedPrintingSort)
  const visible = useMemo(
    () => (sorted && data ? sortPrintings(filterPrintings(sorted, gridFilter, data.sets, wholeSet), printingSort, data.sets) : []),
    [sorted, gridFilter, data, wholeSet, printingSort],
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

  const focusSearch = () => searchRef.current?.focus()
  /** Where typing goes: the grid's filter while it's open, otherwise search. */
  const focusTyping = () => (grid ? filterRef : searchRef).current?.focus()
  useLayoutEffect(() => {
    focusTypingRef.current = focusTyping
  })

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
    setPending(null)
    setFinishChoice(null)
    setLanguageChoice(null)
  }

  const gridFor = (suggestion: Suggestion, filter = '', chosenId: string | null = null): GridStage => ({
    key: suggestion.key,
    entry: suggestion.entry,
    hitId: suggestion.type === 'lookup' ? suggestion.printing.id : undefined,
    wholeSet: suggestion.type === 'set',
    // A grid already limited to one set has no use for the preferred one.
    preferred: suggestion.type !== 'lookup' && suggestion.set ? null : preferred,
    filter,
    chosenId,
  })

  const accept = (suggestion: Suggestion) => {
    onMessage('')
    setPending(null)
    setGrid(gridFor(suggestion, suggestion.type === 'set' ? '' : suggestion.filter))
  }

  /** Shows a search from Back, Forward or a link, in place of the one here. */
  const showSearch = (terms: Terms) => {
    const typed = parseQuantity(terms.q)
    setText(typed.text)
    setQty(typed.qty)
    setActive(0)
    setFinishChoice(null)
    setLanguageChoice(null)
    setGrid(null)
    setPending(pendingFor(terms))
    if (!terms.pick) wantSearchFocus.current = true
    onMessage('')
  }
  const { recall, restore } = useScrollMemory(scrollMemory, !!grid, !!startTerms.pick)
  useLayoutEffect(() => {
    restoreRef.current = (terms: Terms) => {
      recall()
      showSearch(terms)
    }
  })
  useLayoutEffect(() => restore(grid?.chosenId ?? null))

  const searchTo: SearchTo = {
    href: (search) => searchUrl(deck, search),
    onOpen: ({ query, pick }) => showSearch({ ...NO_TERMS, q: query, pick }),
  }
  /** Where an entry's deck link goes. None for another sheet's entry, or a deck that's gone. */
  const tradeTo = (payload: EntryPayload) => {
    if (!onTradeCard || payload.sheetId !== sheet.id || !decks.some((d) => sameDeck(d, payload.deck))) return undefined
    // A deck row's Key, which is also its id in Trade.
    const card = [payload.cardId, payload.finish, payload.condition, payload.language].join('|')
    return { href: tradeUrl(payload.deck, card), onOpen: () => onTradeCard(payload.deck, card) }
  }
  // Nowhere to go when that set is what's open.
  const setOpen = !!data && !!printing && !!grid && searchForSet(printing, data.sets)?.pick === grid.key

  if (pending && data && pending.tried !== data) {
    const suggestion = suggestionByKey(data, pending.pick)
    if (suggestion) {
      setPending(null)
      setGrid(gridFor(suggestion, pending.filter, pending.card))
    } else {
      // Kept, so the address doesn't change by itself: that would end Forward.
      setPending({ ...pending, tried: data })
    }
  }

  // Until the printings it names open, the address keeps them.
  const pick = grid?.key ?? pending?.pick ?? null
  const filterText = grid?.filter ?? pending?.filter ?? ''
  const card = grid ? printingId : (pending?.card ?? null)
  useEffect(() => {
    onTerms({ q: qty === null ? text : withQuantity(qty, text), pick, filter: filterText, card })
  }, [text, qty, pick, filterText, card, onTerms])

  /** Queues an entry, however it was made. False if it couldn't be stored. */
  const enqueue = (payload: EntryPayload, source: Printing | null): boolean => {
    if (!queue.add(payload)) return false
    if (data && source && !game.oneSetEach) {
      const nextPreferred = preferredSetFor(source, data.sets)
      setPreferred(nextPreferred)
      writePref('preferredSet', nextPreferred)
    }
    setAdded((n) => n + 1)
    onMessage(`Added ${payload.quantity}× ${payload.name}${deckSuffix(payload.deck, 'to')}`)
    return true
  }

  const add = () => {
    if (!data || !printing || !settings) return
    if (!enqueue(buildPayload(printing, data.sets, settings, {
          deck,
          sheetId: sheet.id,
          sheetName: sheet.name,
        }), printing)) {
      onMessage('Not added: the save queue couldn’t be stored.')
      return
    }
    setText('')
    setQty(null)
    setActive(0)
    backToSearch()
  }

  const describe = (p: EntryPayload) =>
    `${p.quantity}× ${p.name} (${codeAndNumber(p.set, p.collectorNumber)})${deckSuffix(p.deck, 'from')}`

  const undoLast = () => {
    const item = queue.undoLast()
    onMessage(item ? `Undoing ${describe(item.payload)}` : 'Nothing to undo')
  }

  const undo = (id: string) => {
    const item = queueState.items.find((i) => i.id === id)
    if (item && queue.undo(id)) onMessage(`Undoing ${describe(item.payload)}`)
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
    (data && findById(data.bySetNumber, p.set, p.collectorNumber, p.cardId)) || null

  useHotkeys({
    suspended: !!detailsEntry || !!repeatEntry || dialogOpen,
    undo: undoLast,
    focusSearch: () => {
      if (grid) backToSearch()
      else focusSearch()
    },
    toggleHelp: onToggleHelp,
    cycleFinish: () => {
      if (printing && settings) chooseFinish(nextFinish(printing, settings.finish))
    },
  })

  return (
    <>
      <Columns
        search={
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
              onMessage('')
              if (grid) setGrid(null)
              setPending(null)
            }}
            // Focusing search leaves the printings open; typing, ↑ ↓ or Esc closes them.
            onActiveChange={(index) => {
              if (grid) backToSearch()
              else setActive(index)
            }}
            onAccept={(suggestion) => {
              // The printings are already open for these words: go to them.
              if (grid) filterRef.current?.focus()
              else accept(suggestion)
            }}
            onRemoveQty={() => setQty(null)}
            onClear={() => {
              if (grid) {
                backToSearch()
                return
              }
              setText('')
              setQty(null)
              setActive(0)
              setPending(null)
            }}
            onFocus={() => {}}
          />
        }
        main={
          data &&
          grid && (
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
              sort={printingSort}
              onSortChange={(next) => {
                setPrintingSort(next)
                writePref('printingSort', next)
              }}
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
          )
        }
        aside={
          <>
            <EntryPanel
              printing={printing}
              sets={data?.sets ?? null}
              settings={settings}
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
              search={setOpen ? undefined : searchTo}
            />
            <RecentEntries
              items={queueState.items}
              currentSheetId={sheet.id}
              colorsOf={(p) => printingOf(p)?.colors}
              onOpen={setDetailsId}
              onRepeat={setRepeatId}
              onUndo={undo}
              onRetry={(id) => queue.retry(id)}
              onDismiss={(id) => queue.dismiss(id)}
            />
          </>
        }
      />
      {detailsEntry && (
        <EntryDetails
          key={detailsEntry.item.id}
          entry={detailsEntry}
          printing={printingOf(detailsEntry.item.payload)}
          sets={data?.sets ?? null}
          search={searchTo}
          trade={tradeTo(detailsEntry.item.payload)}
          onRepeat={() => setRepeatId(detailsEntry.item.id)}
          onUndo={() => undo(detailsEntry.item.id)}
          onClose={() => setDetailsId(null)}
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
    </>
  )
}
