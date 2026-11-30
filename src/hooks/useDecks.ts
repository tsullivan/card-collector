import { useEffect, useMemo, useState } from 'react'
import { DEFAULT_DECK, mergeDecks, validateDeckName } from '../lib/decks.ts'
import { readPref, writePref } from '../lib/prefs.ts'
import type { QueueState, SheetQueue } from '../lib/sheets/queue.ts'
import type { DecksReply } from '../lib/sheets/transport.ts'

function savedList(): string[] {
  try {
    const list: unknown = JSON.parse(readPref('decks') ?? '[]')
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
}

/**
 * The deck list and the deck new cards go to. The list is everything this
 * browser knows of: decks made here, tabs the sheet reported, and decks that
 * queued entries use. It's saved, so it's there before the sheet answers.
 */
export function useDecks(queue: SheetQueue, state: QueueState) {
  const [created, setCreated] = useState(savedList)
  const [selected, setSelected] = useState(savedChoice)

  const { items, sheetDecks } = state
  const decks = useMemo(
    () => mergeDecks(created, sheetDecks ?? [], items.map((i) => i.payload.deck), [selected]),
    [created, sheetDecks, items, selected],
  )
  // Match the list's spelling of the name.
  const deck = decks.find((d) => d.toLowerCase() === selected.toLowerCase()) ?? DEFAULT_DECK

  useEffect(() => {
    writePref('decks', JSON.stringify(decks.filter((d) => d !== DEFAULT_DECK)))
  }, [decks])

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
      const known = new Set(decks.map((d) => d.toLowerCase()))
      const reply = await queue.syncDecks()
      const found =
        reply?.type === 'ok' ? reply.decks.filter((d) => !known.has(d.toLowerCase())) : []
      return { reply, found }
    },
  }
}
