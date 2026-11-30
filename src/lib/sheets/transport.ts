/** Sends one queue operation to the Apps Script web app and classifies the reply. */
import type { Finish } from '../data/types.ts'

export type Op = 'add' | 'adjust'
export type SheetAction = 'appended' | 'merged' | 'adjusted' | 'deleted'

/** Everything the sheet and Recent Entries need. Never re-read from card data. */
export interface EntryPayload {
  scryfallId: string
  name: string
  kind: 'Card' | 'Token'
  details: string
  set: string
  setName: string
  collectorNumber: string
  finish: Finish
  condition: string
  language: string
  /** 1–99 for an add; negative for the adjustment that undoes it. */
  quantity: number
  /** USD each, or '' when unknown. */
  priceUsd: string
  scryfallUrl: string
  imageUrl: string
  /** The deck, which is the sheet tab the row goes in. */
  deck: string
}

export interface SendRequest {
  id: string
  op: Op
  entry: EntryPayload
}

export type Reply =
  | { type: 'ok'; action: SheetAction; quantity: number }
  /** May or may not have been written, unless `notWritten`. Safe to resend. */
  | { type: 'temporary'; message: string; nonJson?: boolean; notWritten?: boolean }
  /** Refused: nothing was written. */
  | { type: 'rejected'; code: string; message: string }
  /** The sheet may hold the change, and only a person can tell. */
  | { type: 'needs_check' }
  | { type: 'bad_token' }

export type Transport = (request: SendRequest, signal: AbortSignal) => Promise<Reply>

const ACTIONS: SheetAction[] = ['appended', 'merged', 'adjusted', 'deleted']

/** Apps Script can't set status codes, so its errors are classified by `code`. */
export function classifyReply(status: number, body: string): Reply {
  if (status < 200 || status >= 300) return { type: 'temporary', message: `HTTP ${status}` }
  let data: {
    ok?: unknown
    action?: unknown
    quantity?: unknown
    code?: unknown
    retryable?: unknown
    message?: unknown
  }
  try {
    data = JSON.parse(body)
  } catch {
    return { type: 'temporary', message: 'The reply was not JSON', nonJson: true }
  }
  if (data?.ok === true && ACTIONS.includes(data.action as SheetAction)) {
    return { type: 'ok', action: data.action as SheetAction, quantity: Number(data.quantity) }
  }
  if (data?.ok === false && typeof data.code === 'string') {
    if (data.code === 'bad_token') return { type: 'bad_token' }
    if (data.code === 'needs_check') return { type: 'needs_check' }
    const message = typeof data.message === 'string' ? data.message : data.code
    if (data.retryable === true) {
      // `busy` means the lock was never taken, so nothing happened.
      return { type: 'temporary', message, notWritten: data.code === 'busy' }
    }
    return { type: 'rejected', code: data.code, message }
  }
  return { type: 'temporary', message: 'Unexpected reply' }
}

export function createTransport(url: string, token: string, doFetch: typeof fetch): Transport {
  return async ({ id, op, entry }, signal) => {
    try {
      const response = await doFetch(url, {
        method: 'POST',
        // A "simple" content type avoids a CORS pre-check, which Apps Script can't answer.
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ token, id, op, entry }),
        signal,
      })
      return classifyReply(response.status, await response.text())
    } catch (error) {
      return {
        type: 'temporary',
        message: signal.aborted ? 'Timed out' : `Network error: ${(error as Error).message}`,
      }
    }
  }
}
