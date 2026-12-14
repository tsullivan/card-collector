import { useEffect, useState } from 'react'
import { REQUEST_TIMEOUT_MS } from '../lib/sheets/queue.ts'
import type { DeckReader, DeckRow, DeckRowsReply } from '../lib/sheets/transport.ts'

export type DeckRowsState =
  | { status: 'loading' }
  /** `refreshing`: these are the rows from before a reload, until it answers. */
  | { status: 'ok'; rows: DeckRow[]; refreshing?: boolean }
  | { status: 'error'; message: string }

function stateOf(reply: DeckRowsReply): DeckRowsState {
  switch (reply.type) {
    case 'ok':
      return { status: 'ok', rows: reply.rows }
    case 'not_a_deck':
      return { status: 'error', message: reply.message }
    case 'bad_token':
      return { status: 'error', message: 'Your Google sign-in ended. Choose Reconnect, then Try again.' }
    default:
      return { status: 'error', message: `Couldn’t read the sheet: ${reply.message}` }
  }
}

/**
 * The rows of one deck tab, read when the deck changes and on `reload`. A read that's
 * out of date by the time it answers is dropped. While a reload is out, the deck's rows stay,
 * so the list, and the focus in it, don't go away.
 */
export function useDeckRows(read: DeckReader, sheetId: string, deck: string) {
  const [version, setVersion] = useState(0)
  const request = `${sheetId}\n${deck}\n${version}`
  // Keyed by the request it answers, so another deck shows as loading at once.
  const [result, setResult] = useState<{ request: string; state: DeckRowsState } | null>(null)

  useEffect(() => {
    let live = true
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
    const done = (state: DeckRowsState) => {
      if (live) setResult({ request, state })
    }
    read(sheetId, deck, controller.signal).then(
      (reply) =>
        done(controller.signal.aborted ? { status: 'error', message: 'Couldn’t read the sheet: it took too long.' } : stateOf(reply)),
      (error: Error) => done({ status: 'error', message: `Couldn’t read the sheet: ${error.message}` }),
    )
    return () => {
      live = false
      clearTimeout(timer)
      controller.abort()
    }
  }, [read, sheetId, deck, request])

  let state: DeckRowsState = { status: 'loading' }
  if (result?.request === request) state = result.state
  else if (result?.state.status === 'ok' && result.request.startsWith(`${sheetId}\n${deck}\n`)) {
    state = { ...result.state, refreshing: true }
  }
  return { state, reload: () => setVersion((v) => v + 1) }
}
