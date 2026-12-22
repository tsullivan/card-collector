import { useEffect, useState } from 'react'
import { game } from '../games/current.ts'
import { cardDataFrom, loadCardData, loadStatus } from '../lib/data/load.ts'
import type { CardData } from '../lib/data/load.ts'
import { createRemote } from '../lib/data/remote.ts'
import type { Remote } from '../lib/data/remote.ts'

export interface CardDataState {
  data: CardData | null
  error: string | null
  checkedAt: string | null
  /** For a game that asks a helper for its cards: how to ask. */
  remote?: Remote
  /** Why the helper couldn't answer. */
  remoteError?: string | null
}

// Fetched once per page load and kept in memory.
let dataPromise: Promise<CardData> | null = null

/** What `remote` asks the page to do when it has more cards. */
type Listener = (state: Pick<CardDataState, 'data' | 'remote' | 'remoteError'>) => void
const listeners = new Set<Listener>()
let remoteState: Pick<CardDataState, 'data' | 'remote' | 'remoteError'> | null = null

function start(): Promise<CardData> {
  if (!game.remote) return loadCardData()
  // The loaded index is only a start, and the game works without one.
  return loadCardData()
    .catch(() => cardDataFrom([], [], new Date().toISOString()))
    .then((base) => {
      const tell = (next: Partial<NonNullable<typeof remoteState>>) => {
        remoteState = { ...remoteState!, ...next }
        for (const listener of listeners) listener(remoteState)
      }
      const remote = createRemote(base, {
        api: `/${game.id}-api`,
        onData: (data) => tell({ data }),
        onError: (message) => tell({ remoteError: message }),
      })
      remoteState = { data: base, remote, remoteError: null }
      return base
    })
}

export function useCardData(): CardDataState {
  const [state, setState] = useState<CardDataState>({ data: null, error: null, checkedAt: null })
  useEffect(() => {
    let live = true
    dataPromise ??= start()
    const listener: Listener = (next) => live && setState((s) => ({ ...s, ...next }))
    listeners.add(listener)
    dataPromise.then(
      (data) => live && setState((s) => ({ ...s, ...(remoteState ?? { data }) })),
      (error: Error) => live && setState((s) => ({ ...s, error: error.message })),
    )
    void loadStatus().then(
      (status) => live && setState((s) => ({ ...s, checkedAt: status?.checkedAt ?? null })),
    )
    return () => {
      live = false
      listeners.delete(listener)
    }
  }, [])
  return state
}
