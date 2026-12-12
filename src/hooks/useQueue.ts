import { useEffect, useState, useSyncExternalStore } from 'react'
import { getSession } from '../lib/google/session.ts'
import { SheetQueue } from '../lib/sheets/queue.ts'
import type { QueueState } from '../lib/sheets/queue.ts'
import { holdSingleTab } from '../lib/singleTab.ts'
import { TransferHistory } from '../lib/transferHistory.ts'

export type TabState =
  | { status: 'checking' }
  | { status: 'blocked' }
  | { status: 'active'; queue: SheetQueue; transfers: TransferHistory }

// Looked up on each use, so blocked storage shows the queue's error.
const storage = {
  getItem: (key: string) => window.localStorage.getItem(key),
  setItem: (key: string, value: string) => window.localStorage.setItem(key, value),
}

function createStores(): { queue: SheetQueue; transfers: TransferHistory } {
  const google = getSession()
  const queue = new SheetQueue({
    storage,
    transport: google?.api.transport ?? null,
    listDecks: google?.api.listDecks ?? null,
  })
  const transfers = new TransferHistory({ storage, transfer: google?.api.transfer ?? null })
  window.addEventListener('online', queue.wake)
  window.addEventListener('beforeunload', (event) => {
    const moving = transfers.getSnapshot().records.some(
      (r) => r.status === 'sending' || r.items.some((i) => i.undo?.status === 'sending'),
    )
    if (queue.hasUnsaved() || moving) event.preventDefault()
  })
  queue.start()
  return { queue, transfers }
}

let tabState: TabState = { status: 'checking' }
let requested = false
const listeners = new Set<() => void>()

function setTabState(next: TabState): void {
  tabState = next
  for (const listener of listeners) listener()
}

/** Takes the single-tab lock; the queue is only created once this tab holds it. */
export function useTab(): TabState {
  const [, setVersion] = useState(0)
  useEffect(() => {
    const listener = () => setVersion((v) => v + 1)
    listeners.add(listener)
    if (!requested) {
      requested = true
      void holdSingleTab(navigator.locks, {
        onBlocked: () => setTabState({ status: 'blocked' }),
        onAcquired: () => setTabState({ status: 'active', ...createStores() }),
      })
    }
    listener()
    return () => {
      listeners.delete(listener)
    }
  }, [])
  return tabState
}

export function useQueueState(queue: SheetQueue): QueueState {
  return useSyncExternalStore(queue.subscribe, queue.getSnapshot)
}
