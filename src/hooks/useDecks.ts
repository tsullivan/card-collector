import { useEffect, useMemo, useState } from 'react'
import { DEFAULT_DECK, mergeDecks, sameDeck, validateDeckName } from '../lib/decks.ts'
import { adoptAppDeckPrefs, readPref, writePref } from '../lib/prefs.ts'
import type { PrefName } from '../lib/prefs.ts'
import { needsAttention } from '../lib/sheets/queue.ts'
import type { QueueState, SheetQueue } from '../lib/sheets/queue.ts'
import type { DecksReply } from '../lib/sheets/transport.ts'

function savedList(name: PrefName, sheetId: string): string[] {
  try {
    const list: unknown = JSON.parse(readPref(name, sheetId) ?? '[]')
    return Array.isArray(list) ? list.filter((d): d is string => typeof d === 'string') : []
  } catch {
    return []
  }
}

function savedChoice(sheetId: string): string {
  const saved = readPref('deck', sheetId)
  return saved && !validateDeckName(saved, []) ? saved : DEFAULT_DECK
}

export interface SyncResult {
  /** Null when no sheet is configured. */
  reply: DecksReply | null
  /** Decks the sheet has that the list didn't. */
  found: string[]
  /** Decks dropped from the list because their tabs are gone. */
  removed: string[]
  /** The selected deck, if its tab is gone. Adding a card would make it again. */
  missing: string | null
}

/** The tabs the queue knows of, if they're this sheet's. */
function decksOf(state: QueueState, sheetId: string): string[] | null {
  return state.deckSheetId === sheetId ? state.sheetDecks : null
}

/** Decks to list even if the sheet has no tab for them. */
function decksInUse(created: string[], items: QueueState['items'], sheetId: string): string[] {
  const here = items.filter((i) => needsAttention(i) && i.payload.sheetId === sheetId)
  return [...created, ...here.map((i) => i.payload.deck)]
}

/**
 * The deck list and the deck new cards go to, for one spreadsheet. The caller starts this
 * over for another sheet, e.g. with `key`. Until the sheet answers, the list
 * is the one saved last time. After that it's the sheet's tabs, plus decks that
 * don't have a tab yet: ones made here, and ones that unfinished entries use.
 * Finished entries don't count, so a deleted tab leaves the list. The selected
 * deck always stays, so cards never go to a different deck without you choosing it.
 */
export function useDecks(
  queue: SheetQueue,
  state: QueueState,
  sheetId: string,
  /**
   * A deck the address asks for. One this browser hasn't seen in the sheet is shown until the
   * sheet's tabs say it isn't one, so a link works on a fresh browser and a typo makes no deck.
   */
  linked: string | null = null,
) {
  // Before anything reads this sheet's deck settings.
  useState(() => adoptAppDeckPrefs(sheetId))
  const [saved] = useState(() => savedList('decks', sheetId))
  // Made here, and not in the sheet so far.
  const [created, setCreated] = useState(() => savedList('newDecks', sheetId))
  const [start] = useState(() => {
    const name = linked?.trim()
    if (!name || validateDeckName(name, [])) return { deck: savedChoice(sheetId), unconfirmed: null }
    const known = [...saved, ...created, DEFAULT_DECK].find((d) => sameDeck(d, name))
    return known ? { deck: known, unconfirmed: null } : { deck: name, unconfirmed: name }
  })
  const [selected, setSelected] = useState(start.deck)
  /** The linked deck, until the sheet's tabs show whether it's one. */
  const [unconfirmed, setUnconfirmed] = useState(start.unconfirmed)
  /** A linked deck the sheet doesn't have, which was put back to the usual one. */
  const [rejected, setRejected] = useState<string | null>(null)

  const { items } = state
  // Right after a switch, the queue may still hold the last sheet's tabs. They don't count here.
  const sheetDecks = decksOf(state, sheetId)
  // Once a new deck has a tab, the sheet decides whether it's listed.
  const waiting = sheetDecks
    ? created.filter((d) => !sheetDecks.some((s) => sameDeck(s, d)))
    : created
  if (waiting.length < created.length) setCreated(waiting)

  if (unconfirmed && sheetDecks) {
    setUnconfirmed(null)
    const real = mergeDecks(sheetDecks, decksInUse(created, items, sheetId))
    if (!real.some((d) => sameDeck(d, unconfirmed))) {
      setSelected(savedChoice(sheetId))
      setRejected(unconfirmed)
    }
  }

  const decks = useMemo(
    () => mergeDecks(sheetDecks ?? saved, decksInUse(created, items, sheetId), [selected]),
    [saved, created, sheetDecks, items, selected, sheetId],
  )
  // Match the list's spelling of the name.
  const deck = decks.find((d) => sameDeck(d, selected)) ?? DEFAULT_DECK

  useEffect(() => {
    // A linked deck isn't remembered until the sheet has it.
    const kept = decks.filter((d) => d !== DEFAULT_DECK && !(unconfirmed && sameDeck(d, unconfirmed)))
    writePref('decks', JSON.stringify(kept), sheetId)
  }, [decks, sheetId, unconfirmed])
  useEffect(() => {
    writePref('newDecks', JSON.stringify(created), sheetId)
  }, [created, sheetId])

  const select = (name: string) => {
    setSelected(name)
    setUnconfirmed(null)
    setRejected(null)
    writePref('deck', name, sheetId)
  }

  return {
    decks,
    deck,
    rejected,
    select,
    create: (name: string) => {
      const trimmed = name.trim()
      setCreated((list) => [...list, trimmed])
      select(trimmed)
    },
    sync: async (): Promise<SyncResult> => {
      const reply = await queue.syncDecks()
      const snapshot = queue.getSnapshot()
      const { items } = snapshot
      const sheetDecks = decksOf(snapshot, sheetId)
      if (reply?.type !== 'ok' || !sheetDecks) {
        return { reply, found: [], removed: [], missing: null }
      }
      const without = (list: string[], other: string[]) =>
        list.filter((d) => !other.some((o) => sameDeck(o, d)))
      const current = mergeDecks(sheetDecks, decksInUse(created, items, sheetId))
      return {
        reply,
        found: without(sheetDecks, decks),
        removed: without(decks, [...current, deck]),
        missing: without([deck], current)[0] ?? null,
      }
    },
  }
}
