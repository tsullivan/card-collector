import { useEffect, useState, useSyncExternalStore } from 'react'
import { faultyFetch, parseFaults } from '../lib/devFaults.ts'
import { SheetQueue } from '../lib/sheets/queue.ts'
import type { QueueState } from '../lib/sheets/queue.ts'
import { createDeckLister, createTransport } from '../lib/sheets/transport.ts'
import { holdSingleTab } from '../lib/singleTab.ts'

export type TabState =
  | { status: 'checking' }
  | { status: 'blocked' }
  | { status: 'active'; queue: SheetQueue }

function createQueue(): SheetQueue {
  const url = import.meta.env.VITE_SHEETS_WEBAPP_URL as string | undefined
  const token = (import.meta.env.VITE_SHEETS_TOKEN as string | undefined) ?? ''
  let sheetFetch: typeof fetch = (input, init) => fetch(input, init)
  // Dropped from production builds, along with the fault code.
  if (import.meta.env.DEV) {
    sheetFetch = faultyFetch(sheetFetch, parseFaults(window.location.search))
  }
  const queue = new SheetQueue({
    // Looked up on each use, so blocked storage shows the queue's error.
    storage: {
      getItem: (key) => window.localStorage.getItem(key),
      setItem: (key, value) => window.localStorage.setItem(key, value),
    },
    transport: url ? createTransport(url, token, sheetFetch) : null,
    listDecks: url ? createDeckLister(url, token, sheetFetch) : null,
  })
  window.addEventListener('online', queue.wake)
  window.addEventListener('beforeunload', (event) => {
    if (queue.hasUnsaved()) event.preventDefault()
  })
  queue.start()
  return queue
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
        onAcquired: () => setTabState({ status: 'active', queue: createQueue() }),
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
