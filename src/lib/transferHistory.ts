/**
 * Recent transfers, and the sending of each one and of each per-card undo. Unlike entries,
 * a transfer is sent at once rather than queued: the dialog waits for it. Each attempt is
 * saved before it's made, so a reload never forgets that something may have reached the sheet,
 * and a retry reuses the id, so the sheet's Log can tell that it already happened.
 */
import { storagePrefix } from '../games/current.ts'
import { SETTLE_MS, REQUEST_TIMEOUT_MS } from './sheets/queue.ts'
import type { Transferer, TransferReply, TransferRequest } from './sheets/transport.ts'
import type { TransferMove } from './transfer.ts'
import { words } from './words.ts'

export const TRANSFERS_KEY = `${storagePrefix()}transfers.v1`
/** Finished transfers kept for the list. */
export const TRANSFER_LIMIT = 50

/**
 * `refused`: nothing was written. `unknown`: it may or may not have been written; see
 * `needsCheck` and `retryAfter`.
 */
export type SendStatus = 'sending' | 'done' | 'refused' | 'unknown'

/** One request's progress: a transfer's, or one card's undo. */
export interface Sending {
  /** Reused on every retry. */
  id: string
  status: SendStatus
  attempts: number
  sentAt?: number
  /** Some attempt got no definite answer, so the sheet may have changed. */
  maybeSent: boolean
  /** Only a look at the sheet can say what happened. */
  needsCheck?: boolean
  /** The warning was cleared after checking by hand. */
  dismissed?: boolean
  /** Not retried before this time: an unanswered attempt may still be running at Google. */
  retryAfter?: number
  error?: string
}

export interface TransferItem {
  /** This card's Log row id: `<transfer id>#<n>`. */
  logId: string
  key: string
  name: string
  set: string
  collectorNumber: string
  finish: string
  condition: string
  language: string
  quantity: number
  /** The row's First Added, which it keeps when moved, so an undo finds it. Absent in older transfers. */
  added?: number | null
  undo: Sending | null
}

export interface TransferRecord extends Sending {
  sheetId: string
  sheetName: string
  from: string
  to: string
  createdAt: number
  /** Kept to send again on a retry. */
  moves: TransferMove[]
  items: TransferItem[]
}

export interface TransferState {
  records: TransferRecord[]
  storageError: boolean
}

export interface NewTransfer {
  sheetId: string
  sheetName: string
  from: string
  to: string
  moves: TransferMove[]
  /** The card shown for each move, in the same order. */
  cards: Omit<TransferItem, 'logId' | 'key' | 'quantity' | 'added' | 'undo'>[]
}

export interface TransferHistoryDeps {
  storage: Pick<Storage, 'getItem' | 'setItem'>
  /** Null when Google isn't set up. */
  transfer: Transferer | null
  now?: () => number
  uuid?: () => string
}

const NOT_STORED: TransferReply = {
  type: 'rejected',
  code: 'storage',
  message: 'This browser can’t store the transfer, so it wasn’t sent. Free some space or allow site storage.',
}

/** Whether a send can be tried again now. */
export function canRetry(s: Sending, now: number): boolean {
  return s.status === 'unknown' && !s.needsCheck && !s.dismissed && (s.retryAfter ?? 0) <= now
}

/** Whether one moved card can be moved back. */
export function canUndo(record: TransferRecord, item: TransferItem): boolean {
  return record.status === 'done' && (item.undo === null || item.undo.status === 'refused')
}

/** A warning that's waiting to be cleared by hand. */
export const canDismiss = (s: Sending) => s.status === 'unknown' && !s.dismissed

export class TransferHistory {
  private records: TransferRecord[] = []
  private storageError = false
  private unreadable = false
  private snapshot!: TransferState
  private listeners = new Set<() => void>()
  private deps: Required<TransferHistoryDeps>
  /** The last request under way or waiting its turn. */
  private last: Promise<TransferReply> | null = null

  constructor(deps: TransferHistoryDeps) {
    this.deps = { now: Date.now, uuid: () => crypto.randomUUID(), ...deps }
    this.load()
    this.publish()
  }

  private load(): void {
    try {
      const raw = this.deps.storage.getItem(TRANSFERS_KEY)
      const stored = raw ? (JSON.parse(raw) as { records?: TransferRecord[] }) : null
      this.records = stored?.records ?? []
      // The page closed mid-request, so that request was never answered and may still be running.
      for (const record of this.records) {
        interrupted(record)
        for (const item of record.items) if (item.undo) interrupted(item.undo)
      }
    } catch {
      // Don't overwrite a list that can't be read.
      this.storageError = true
      this.unreadable = true
    }
  }

  private persist(): boolean {
    if (this.unreadable) return false
    try {
      this.deps.storage.setItem(TRANSFERS_KEY, JSON.stringify({ records: this.records }))
      this.storageError = false
      return true
    } catch {
      this.storageError = true
      return false
    }
  }

  private publish(): void {
    this.snapshot = {
      records: this.records.map((r) => structuredClone(r)),
      storageError: this.storageError,
    }
    for (const listener of this.listeners) listener()
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  getSnapshot = (): TransferState => this.snapshot

  /** Applies a change only if it can be saved. */
  private commit(change: () => void): boolean {
    const before = structuredClone(this.records)
    change()
    const saved = this.persist()
    if (!saved) this.records = before
    this.publish()
    return saved
  }

  private find(id: string): TransferRecord | undefined {
    return this.records.find((r) => r.id === id)
  }

  private item(id: string, logId: string): TransferItem | undefined {
    return this.find(id)?.items.find((i) => i.logId === logId)
  }

  /** Records a transfer and sends it. */
  send(transfer: NewTransfer): Promise<TransferReply> {
    const id = this.deps.uuid()
    const record: TransferRecord = {
      id,
      status: 'sending',
      attempts: 0,
      maybeSent: false,
      sheetId: transfer.sheetId,
      sheetName: transfer.sheetName,
      from: transfer.from,
      to: transfer.to,
      createdAt: this.deps.now(),
      moves: transfer.moves,
      items: transfer.moves.map((move, i) => ({
        ...transfer.cards[i],
        logId: `${id}#${i + 1}`,
        key: move.key,
        quantity: move.quantity,
        added: move.added,
        undo: null,
      })),
    }
    if (!this.commit(() => this.records.push(record))) return Promise.resolve(NOT_STORED)
    return this.attempt(
      () => this.find(id),
      (retry) => ({ id, sheetId: record.sheetId, from: record.from, to: record.to, moves: record.moves, retry }),
    ).then((reply) => {
      // Nothing happened, and the dialog says why, so it isn't kept.
      if (reply.type === 'rejected') this.commit(() => (this.records = this.records.filter((r) => r.id !== id)))
      return reply
    })
  }

  /** Sends a transfer again, with the same id. Null when it can't be retried now. */
  retry(id: string): Promise<TransferReply> | null {
    const record = this.find(id)
    if (!record || !canRetry(record, this.deps.now())) return null
    return this.attempt(
      () => this.find(id),
      (retry) => ({ id, sheetId: record.sheetId, from: record.from, to: record.to, moves: record.moves, retry }),
    )
  }

  /** Moves one card back. Null when it can't be undone. */
  undo(id: string, logId: string): Promise<TransferReply> | null {
    const record = this.find(id)
    const item = this.item(id, logId)
    if (!record || !item || !canUndo(record, item)) return null
    const undoId = this.deps.uuid()
    const saved = this.commit(() => {
      this.item(id, logId)!.undo = { id: undoId, status: 'sending', attempts: 0, maybeSent: false }
    })
    if (!saved) return Promise.resolve(NOT_STORED)
    return this.attempt(() => this.item(id, logId)?.undo ?? undefined, (retry) => undoRequest(record, item, undoId, retry))
  }

  /** Sends an undo again, with the same id. */
  retryUndo(id: string, logId: string): Promise<TransferReply> | null {
    const record = this.find(id)
    const item = this.item(id, logId)
    const undo = item?.undo
    if (!record || !item || !undo || !canRetry(undo, this.deps.now())) return null
    return this.attempt(() => this.item(id, logId)?.undo ?? undefined, (retry) => undoRequest(record, item, undo.id, retry))
  }

  /** Clears a warning after the sheet has been checked by hand. */
  dismiss(id: string, logId?: string): void {
    this.commit(() => {
      const target = logId ? this.item(id, logId)?.undo : this.find(id)
      if (target && canDismiss(target)) target.dismissed = true
    })
  }

  /**
   * Sends one request at a time. Each reads row numbers and then writes to them, so undoing
   * several cards at once could delete the wrong rows.
   */
  private attempt(locate: () => Sending | undefined, build: (retry: boolean) => TransferRequest): Promise<TransferReply> {
    const run = () => this.attemptNow(locate, build)
    const reply = this.last ? this.last.then(run, run) : run()
    this.last = reply
    const done = () => {
      if (this.last === reply) this.last = null
    }
    void reply.then(done, done)
    return reply
  }

  private async attemptNow(
    locate: () => Sending | undefined,
    build: (retry: boolean) => TransferRequest,
  ): Promise<TransferReply> {
    const transfer = this.deps.transfer
    if (!transfer) {
      this.commit(() => settle(locate()!, notSetUp(), this.deps.now()))
      return notSetUp()
    }
    let retry = false
    // Save the attempt before making it. Without that record, don't send.
    const recorded = this.commit(() => {
      const s = locate()!
      retry = s.maybeSent
      s.status = 'sending'
      s.attempts++
      s.sentAt = this.deps.now()
      delete s.error
      delete s.retryAfter
    })
    if (!recorded) return NOT_STORED

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
    let reply: TransferReply
    try {
      reply = await transfer(build(retry), controller.signal)
    } catch (error) {
      reply = { type: 'temporary', message: (error as Error).message, unanswered: true }
    } finally {
      clearTimeout(timer)
    }
    const s = locate()
    if (s) {
      settle(s, reply, this.deps.now())
      this.trim()
      // If this fails, the saved 'sending' record makes a reload treat it as unanswered.
      this.persist()
      this.publish()
    }
    return reply
  }

  /** Keeps the latest finished transfers; unfinished ones are never dropped. */
  private trim(): void {
    const open = (r: TransferRecord) =>
      [r, ...r.items.map((i) => i.undo)].some((s) => s && (s.status === 'sending' || canDismiss(s)))
    const finished = this.records.filter((r) => !open(r))
    const drop = new Set(finished.slice(0, Math.max(0, finished.length - TRANSFER_LIMIT)).map((r) => r.id))
    if (drop.size) this.records = this.records.filter((r) => !drop.has(r.id))
  }
}

const notSetUp = (): TransferReply => ({
  type: 'rejected',
  code: 'not_configured',
  message: `Google isn’t set up, so ${words().cards} can’t be moved.`,
})

function undoRequest(record: TransferRecord, item: TransferItem, id: string, retry: boolean): TransferRequest {
  return {
    id,
    sheetId: record.sheetId,
    from: record.to,
    to: record.from,
    moves: [{ from: record.to, to: record.from, key: item.key, quantity: item.quantity, added: item.added, seen: item.quantity }],
    undoOf: item.logId,
    retry,
  }
}

function interrupted(s: Sending): void {
  if (s.status !== 'sending') return
  s.status = 'unknown'
  s.maybeSent = true
  s.retryAfter = (s.sentAt ?? 0) + SETTLE_MS
  s.error = 'The page closed while this was saving.'
}

/** Records a reply. */
function settle(s: Sending, reply: TransferReply, now: number): void {
  delete s.error
  if (reply.type === 'ok') {
    s.status = 'done'
  } else if (reply.type === 'rejected') {
    // Nothing was written. A retry looks in the Log first, so an earlier attempt wasn't either.
    s.status = 'refused'
    s.error = reply.message
  } else if (reply.type === 'needs_check') {
    s.status = 'unknown'
    s.needsCheck = true
    s.error = reply.message ?? `Check both ${words().decks} in the sheet.`
  } else if (reply.type === 'bad_token') {
    s.status = 'unknown'
    s.error = 'Your Google sign-in ended. Reconnect, then Retry.'
  } else if (reply.type === 'blocked') {
    s.status = 'unknown'
    s.error = reply.message
  } else {
    s.status = 'unknown'
    if (!reply.notWritten) s.maybeSent = true
    // The request may still be running at Google. Once it's finished, the Log can tell.
    if (reply.unanswered) s.retryAfter = (s.sentAt ?? now) + SETTLE_MS
    s.error = reply.message
  }
}
