import { useEffect, useMemo, useState } from 'react'
import { DEFAULT_DECK, mergeDecks, sameDeck, validateDeckName } from '../lib/decks.ts'
import { readPref, writePref } from '../lib/prefs.ts'
import type { PrefName } from '../lib/prefs.ts'
import { needsAttention } from '../lib/sheets/queue.ts'
import type { QueueState, SheetQueue } from '../lib/sheets/queue.ts'
import type { DecksReply } from '../lib/sheets/transport.ts'

function savedList(name: PrefName): string[] {
  try {
    const list: unknown = JSON.parse(readPref(name) ?? '[]')
    return Array.isArray(list) ? list.filter((d): d is string => typeof d === 'string') : []
  } catch {
    return []
  }
}

function savedChoice(): string {
  const saved = readPref('deck')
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

/** Decks to list even if the sheet has no tab for them. */
function decksInUse(created: string[], items: QueueState['items']): string[] {
  return [...created, ...items.filter(needsAttention).map((i) => i.payload.deck)]
}

/**
 * The deck list and the deck new cards go to. Until the sheet answers, the list
 * is the one saved last time. After that it's the sheet's tabs, plus decks that
 * don't have a tab yet: ones made here, and ones that unfinished entries use.
 * Finished entries don't count, so a deleted tab leaves the list. The selected
 * deck always stays, so cards never go to a different deck without you choosing it.
 */
export function useDecks(queue: SheetQueue, state: QueueState) {
  const [saved] = useState(() => savedList('decks'))
  // Made here, and not in the sheet so far.
  const [created, setCreated] = useState(() => savedList('newDecks'))
  const [selected, setSelected] = useState(savedChoice)

  const { items, sheetDecks } = state
  // Once a new deck has a tab, the sheet decides whether it's listed.
  const waiting = sheetDecks
    ? created.filter((d) => !sheetDecks.some((s) => sameDeck(s, d)))
    : created
  if (waiting.length < created.length) setCreated(waiting)

  const decks = useMemo(
    () => mergeDecks(sheetDecks ?? saved, decksInUse(created, items), [selected]),
    [saved, created, sheetDecks, items, selected],
  )
  // Match the list's spelling of the name.
  const deck = decks.find((d) => sameDeck(d, selected)) ?? DEFAULT_DECK

  useEffect(() => {
    writePref('decks', JSON.stringify(decks.filter((d) => d !== DEFAULT_DECK)))
  }, [decks])
  useEffect(() => {
    writePref('newDecks', JSON.stringify(created))
  }, [created])

  const select = (name: string) => {
    setSelected(name)
    writePref('deck', name)
  }

  return {
    decks,
    deck,
    select,
    create: (name: string) => {
      const trimmed = name.trim()
      setCreated((list) => [...list, trimmed])
      select(trimmed)
    },
    sync: async (): Promise<SyncResult> => {
      const reply = await queue.syncDecks()
      const { items, sheetDecks } = queue.getSnapshot()
      if (reply?.type !== 'ok' || !sheetDecks) {
        return { reply, found: [], removed: [], missing: null }
      }
      const without = (list: string[], other: string[]) =>
        list.filter((d) => !other.some((o) => sameDeck(o, d)))
      const current = mergeDecks(sheetDecks, decksInUse(created, items))
      return {
        reply,
        found: without(sheetDecks, decks),
        removed: without(decks, [...current, deck]),
        missing: without([deck], current)[0] ?? null,
      }
    },
  }
}
