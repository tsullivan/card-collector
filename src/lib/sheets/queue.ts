/**
 * A persisted outbox with one sequential worker. Every change is saved to
 * storage, and the attempt count is saved before each request, so a reload
 * never forgets that something may have reached the sheet.
 */
import { storagePrefix } from '../../games/current.ts'
import { backoffDelay } from '../backoff.ts'
import { DEFAULT_DECK, sameDeck } from '../decks.ts'
import type {
  DeckLister,
  DecksReply,
  EntryPayload,
  Op,
  Reply,
  SheetAction,
  Transport,
} from './transport.ts'

export const STORAGE_KEY = `${storagePrefix()}queue.v1`
export const MAX_ATTEMPTS = 8
export const REQUEST_TIMEOUT_MS = 30_000
export const HISTORY_LIMIT = 200
/**
 * How long after an unanswered request starts before it's sent again. Google may still be
 * running it, and only once it has finished can the Log say whether it was applied.
 */
export const SETTLE_MS = 90_000
/** After this many non-JSON replies in a row, suggest checking the deployment. */
const NON_JSON_HINT_AFTER = 3

export type Status = 'pending' | 'sending' | 'saved' | 'failed' | 'unknown' | 'undone'

export interface QueueItem {
  /** Reused on every retry, so the server can't apply it twice. */
  id: string
  op: Op
  payload: EntryPayload
  status: Status
  /** Requests started over the item's whole life. 0 means it was never sent. */
  attempts: number
  /** `attempts` when the current round of retries began. */
  retryBase: number
  /** Some request got no definite answer, so the sheet may have changed. */
  maybeSent: boolean
  undoRequested: boolean
  result: { action: SheetAction; quantity: number } | null
  createdAt: number
  error?: string
  needsCheck?: boolean
  dismissed?: boolean
  /** On an add: the id of the adjustment that undoes it. */
  adjustId?: string
  /** On an adjust: the id of the add it undoes. */
  undoOf?: string
  /** Counts up with each confirmed save, to find the latest reply. */
  savedOrder?: number
  /** When the latest attempt started. */
  sentAt?: number
  /** Not sent again before this time, because an unanswered attempt may still be running. */
  notBefore?: number
}

/** A spreadsheet whose entries are held back until it can be used again. */
export interface BlockedSheet {
  sheetId: string
  sheetName: string
  message: string
  /** Entries waiting for it. */
  count: number
}

export interface QueueState {
  items: QueueItem[]
  /** Why sending is stopped, if it is. */
  paused: 'bad_token' | 'not_configured' | null
  storageError: boolean
  nonJsonReplies: boolean
  /**
   * The deck tabs the current sheet last reported, plus any saved to since. Null
   * before it has answered, and after the sheet changes.
   */
  sheetDecks: string[] | null
  /** The sheet `sheetDecks` is about. */
  deckSheetId: string | null
  /** Sheets whose entries are waiting because the sheet can't be used. */
  blocked: BlockedSheet[]
}

export type UndoState =
  | 'undoing'
  /** Retries ran out; the id in `retryId` can be retried. */
  | 'undo_unconfirmed'
  /** Rejected or needs a manual check: fix the sheet by hand. */
  | 'undo_failed'
  | 'undone'

export interface Entry {
  item: QueueItem
  undo: UndoState | null
  canUndo: boolean
  /** Item to retry, if retrying makes sense. */
  retryId: string | null
  /** Item whose "check the row" warning can be dismissed. */
  dismissId: string | null
  /** Whether "+1" makes sense: the entry still counts as added. */
  canRepeat: boolean
  /**
   * The sheet row's quantity from the latest save. Only on the newest entry for
   * that row, and only while it can be trusted.
   */
  sheetTotal: number | null
}

export interface QueueDeps {
  storage: Pick<Storage, 'getItem' | 'setItem'>
  /** Null when the web app URL isn't configured. */
  transport: Transport | null
  /** Asked for the deck tabs of the current sheet. */
  listDecks?: DeckLister | null
  now?: () => number
  random?: () => number
  uuid?: () => string
}

/** Not finished: still saving, or its result still needs checking. */
export function needsAttention(item: QueueItem): boolean {
  return (
    item.status === 'pending' ||
    item.status === 'sending' ||
    (item.status === 'unknown' && !item.dismissed)
  )
}

export class SheetQueue {
  private items: QueueItem[] = []
  private paused: QueueState['paused']
  private storageError = false
  private unreadable = false
  private nonJsonStreak = 0
  private snapshot!: QueueState
  private listeners = new Set<() => void>()
  private running = false
  private started = false
  private wakeSleeper: (() => void) | null = null
  private deps: Required<QueueDeps>
  /** The sheet new entries go to, which the deck list is about. Entries keep their own. */
  private sheetId: string | null = null
  private sheetDecks: string[] | null = null
  /** The deck of each save to the current sheet since it was chosen, in order. */
  private savedDecks: string[] = []
  private blocked = new Map<string, { sheetName: string; message: string }>()

  constructor(deps: QueueDeps) {
    this.deps = {
      now: Date.now,
      random: Math.random,
      uuid: () => crypto.randomUUID(),
      listDecks: null,
      ...deps,
    }
    this.paused = deps.transport ? null : 'not_configured'
    this.load()
    this.publish()
  }

  private load(): void {
    try {
      const raw = this.deps.storage.getItem(STORAGE_KEY)
      const stored = raw ? (JSON.parse(raw) as { items?: QueueItem[] }) : null
      this.items = (stored?.items ?? []).map((stored) => {
        const saved = withCardFields(stored.payload)
        // Saved before decks existed, everything went to Collection. Saved before sheets
        // could be chosen, entries have no sheet, so they can't be sent or undone.
        const payload = {
          ...saved,
          deck: saved.deck || DEFAULT_DECK,
          sheetId: saved.sheetId ?? '',
          sheetName: saved.sheetName ?? '',
        }
        const item = { ...stored, payload }
        // The page closed mid-request, so that request was never answered and may still be running.
        if (item.status !== 'sending') return item
        const pending = { ...item, status: 'pending' as const, maybeSent: true }
        // An entry without a sheet is refused without contacting Google, so there's nothing to wait for.
        if (!payload.sheetId) return pending
        return { ...pending, notBefore: (item.sentAt ?? this.deps.now()) + SETTLE_MS }
      })
    } catch {
      // Don't overwrite a queue that can't be read.
      this.storageError = true
      this.unreadable = true
    }
  }

  private persist(): boolean {
    if (this.unreadable) return false
    try {
      this.deps.storage.setItem(STORAGE_KEY, JSON.stringify({ items: this.items }))
      this.storageError = false
      return true
    } catch {
      this.storageError = true
      return false
    }
  }

  private publish(): void {
    this.snapshot = {
      items: this.items.map((item) => ({ ...item })),
      paused: this.paused,
      storageError: this.storageError,
      nonJsonReplies: this.nonJsonStreak >= NON_JSON_HINT_AFTER,
      sheetDecks: this.sheetDecks,
      deckSheetId: this.sheetId,
      blocked: [...this.blocked].map(([sheetId, { sheetName, message }]) => ({
        sheetId,
        sheetName,
        message,
        count: this.items.filter((i) => i.payload.sheetId === sheetId && needsAttention(i)).length,
      })),
    }
    for (const listener of this.listeners) listener()
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  getSnapshot = (): QueueState => this.snapshot

  private find(id: string): QueueItem | undefined {
    return this.items.find((item) => item.id === id)
  }

  /** Applies a change only if it can be saved. */
  private commit(change: () => void): boolean {
    const before = this.items.map((item) => ({ ...item }))
    change()
    const saved = this.persist()
    if (!saved) this.items = before
    this.publish()
    return saved
  }

  private newItem(op: Op, payload: EntryPayload, extra: Partial<QueueItem> = {}): QueueItem {
    return {
      id: this.deps.uuid(),
      op,
      payload,
      status: 'pending',
      attempts: 0,
      retryBase: 0,
      maybeSent: false,
      undoRequested: false,
      result: null,
      createdAt: this.deps.now(),
      ...extra,
    }
  }

  /** Returns false if the entry couldn't be stored, in which case it isn't queued. */
  add(payload: EntryPayload): boolean {
    const saved = this.commit(() => {
      this.items.push(this.newItem('add', payload))
      this.trim()
    })
    if (saved) void this.run()
    return saved
  }

  /** Undoes an add. Returns false if it can't be undone. */
  undo(id: string): boolean {
    const item = this.find(id)
    if (!item || !canUndo(item)) return false
    const saved = this.commit(() => {
      const target = this.find(id)!
      if (target.status === 'failed' || (target.status === 'pending' && target.attempts === 0)) {
        // Nothing reached the sheet, so there's nothing to subtract.
        target.status = 'undone'
      } else if (target.status === 'saved') {
        target.undoRequested = true
        this.queueAdjust(target)
      } else {
        // It may be in the sheet: confirm it first, then subtract.
        target.undoRequested = true
        if (target.status === 'unknown') requeue(target)
      }
    })
    if (saved) void this.run()
    return saved
  }

  /** Undoes the most recent add that can still be undone. */
  undoLast(): QueueItem | null {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const item = this.items[i]
      if (item.op === 'add' && canUndo(item)) {
        const copy = { ...item }
        return this.undo(item.id) ? copy : null
      }
    }
    return null
  }

  retry(id: string): void {
    const item = this.find(id)
    if (!item || item.status !== 'unknown' || item.needsCheck || item.dismissed) return
    if (this.commit(() => requeue(this.find(id)!))) void this.run()
  }

  /** Clears an "unknown" warning after the row has been checked by hand. */
  dismiss(id: string): void {
    const item = this.find(id)
    if (!item || item.status !== 'unknown') return
    this.commit(() => {
      this.find(id)!.dismissed = true
    })
  }

  hasUnsaved(): boolean {
    return this.items.some(needsAttention)
  }

  start(): void {
    this.started = true
    void this.run()
  }

  stop(): void {
    this.started = false
    this.wakeSleeper?.()
  }

  /**
   * Cuts any backoff wait short, for when the connection comes back. New entries
   * don't do this: they'd use up the waiting item's attempts.
   */
  wake = (): void => {
    this.wakeSleeper?.()
    void this.run()
  }

  private queueAdjust(add: QueueItem): void {
    const adjust = this.newItem(
      'adjust',
      { ...add.payload, quantity: -add.payload.quantity },
      { undoOf: add.id },
    )
    add.adjustId = adjust.id
    this.items.push(adjust)
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer)
        this.wakeSleeper = null
        resolve()
      }
      const timer = setTimeout(done, ms)
      this.wakeSleeper = done
    })
  }

  /** Makes one request, giving up after the timeout. */
  private async request<T extends Reply | DecksReply>(
    call: (signal: AbortSignal) => Promise<T>,
  ): Promise<T | { type: 'temporary'; message: string; unanswered?: boolean }> {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<{ type: 'temporary'; message: string; unanswered: boolean }>((resolve) => {
      timer = setTimeout(() => {
        controller.abort()
        resolve({ type: 'temporary', message: 'Timed out', unanswered: true })
      }, REQUEST_TIMEOUT_MS)
    })
    try {
      return await Promise.race([call(controller.signal), timeout])
    } catch (error) {
      return { type: 'temporary', message: (error as Error).message }
    } finally {
      clearTimeout(timer)
    }
  }

  private send(item: QueueItem): Promise<Reply> {
    return this.request((signal) =>
      this.deps.transport!(
        { id: item.id, op: item.op, entry: item.payload, retry: item.maybeSent },
        signal,
      ),
    )
  }

  /**
   * Records what the sheet said about decks. `savesBefore` is how many saves
   * there were when it was asked: its list may be missing tabs made after that.
   */
  private applyDecks(reply: DecksReply, savesBefore: number): void {
    if (reply.type === 'ok') {
      this.sheetDecks = this.savedDecks.slice(savesBefore).reduce(withDeck, reply.decks)
    } else if (reply.type === 'bad_token') {
      this.paused = 'bad_token'
    }
    this.publish()
  }

  /** Chooses the sheet that new entries go to. The deck list is cleared until it's asked for again. */
  setSheet(sheetId: string | null): void {
    if (sheetId === this.sheetId) return
    this.sheetId = sheetId
    this.sheetDecks = null
    this.savedDecks = []
    this.publish()
  }

  /**
   * Asks the current sheet for its deck tabs. Null when there's no sheet to ask.
   * Entries don't wait for this: they're sent to their own sheets.
   */
  async syncDecks(): Promise<DecksReply | null> {
    const sheetId = this.sheetId
    const listDecks = this.deps.listDecks
    if (!listDecks || !this.deps.transport || !sheetId) return null
    const savesBefore = this.savedDecks.length
    const reply = await this.request((signal) => listDecks(sheetId, signal))
    // The sheet was changed while this was under way, so the answer is about the wrong one.
    if (this.sheetId !== sheetId) return reply
    this.applyDecks(reply, savesBefore)
    return reply
  }

  /**
   * Starts sending again after a sign-in or after a sheet is chosen again. Anything
   * that was refused, including held-back sheets, is tried once more.
   */
  resume(): void {
    if (this.paused === 'bad_token' || this.blocked.size) {
      if (this.paused === 'bad_token') this.paused = null
      this.blocked.clear()
      this.publish()
    }
    this.wake()
  }

  /** Tries a held-back sheet's entries again. */
  retrySheet(sheetId: string): void {
    if (!this.blocked.delete(sheetId)) return
    this.publish()
    this.wake()
  }

  /**
   * Gives up on a held-back sheet's waiting entries. Ones that never reached it are not
   * saved; ones that may have are left to check.
   */
  abandonSheet(sheetId: string): void {
    if (!this.blocked.has(sheetId)) return
    this.commit(() => {
      this.blocked.delete(sheetId)
      for (const item of this.items) {
        if (item.payload.sheetId !== sheetId || item.status !== 'pending') continue
        if (item.maybeSent) {
          item.status = 'unknown'
          item.error = 'Not confirmed: this app couldn’t open the sheet. An earlier attempt may have saved it.'
        } else {
          item.status = item.undoRequested ? 'undone' : 'failed'
          item.error = 'Not saved: this app couldn’t open the sheet.'
        }
      }
    })
  }

  private async run(): Promise<void> {
    if (this.running) return
    this.running = true
    try {
      while (this.started && !this.paused) {
        // In order, so an undo still follows its add. A held-back sheet's entries wait.
        const item = this.items.find((i) => i.status === 'pending' && !this.blocked.has(i.payload.sheetId))
        if (!item) break
        const wait = (item.notBefore ?? 0) - this.deps.now()
        if (wait > 0) {
          // Waking cuts this short, so check again afterwards.
          await this.sleep(wait)
          continue
        }
        const id = item.id
        // Save the attempt before making it. Without that record, don't send.
        const recorded = this.commit(() => {
          const target = this.find(id)!
          target.status = 'sending'
          target.attempts++
          target.sentAt = this.deps.now()
        })
        if (!recorded) break

        const reply = await this.send(this.find(id)!)
        const delay = this.settle(id, reply)
        if (delay !== null) await this.sleep(delay)
      }
    } finally {
      this.running = false
    }
  }

  /** Records a reply. Returns how long to wait before retrying, if retrying. */
  private settle(id: string, reply: Reply): number | null {
    const item = this.find(id)
    if (!item) return null
    let delay: number | null = null
    this.nonJsonStreak =
      reply.type === 'temporary' && reply.nonJson ? this.nonJsonStreak + 1 : 0
    delete item.error

    if (reply.type === 'ok') {
      item.status = 'saved'
      item.result = { action: reply.action, quantity: reply.quantity }
      // A save makes its deck's tab if there isn't one.
      if (item.payload.sheetId === this.sheetId) {
        this.savedDecks.push(item.payload.deck)
        if (this.sheetDecks) this.sheetDecks = withDeck(this.sheetDecks, item.payload.deck)
      }
      item.savedOrder = 1 + Math.max(0, ...this.items.map((i) => i.savedOrder ?? 0))
      if (item.op === 'add' && item.undoRequested) this.queueAdjust(item)
      if (item.undoOf) {
        const add = this.find(item.undoOf)
        if (add) add.status = 'undone'
      }
    } else if (reply.type === 'rejected' && reply.code === 'no_sheet' && item.maybeSent) {
      // From before sheets could be chosen. The old version may have saved it, so
      // only a look at the sheet can tell, whether or not an undo was asked for.
      item.status = 'unknown'
      item.needsCheck = true
      item.error = 'The earlier version of this app may have saved this. Check the sheet.'
    } else if (reply.type === 'rejected') {
      // For an add awaiting undo, "nothing was written" is as good as undone.
      item.status = item.undoRequested ? 'undone' : 'failed'
      item.error = reply.message
    } else if (reply.type === 'needs_check') {
      item.status = 'unknown'
      item.needsCheck = true
      item.error = reply.message ?? 'Check this row in the sheet'
    } else if (reply.type === 'bad_token' || reply.type === 'blocked') {
      if (reply.type === 'bad_token') this.paused = 'bad_token'
      else this.blocked.set(item.payload.sheetId, { sheetName: item.payload.sheetName, message: reply.message })
      item.status = 'pending'
      if (item.maybeSent) {
        // An earlier attempt may have been saved. Its Log id makes a resend safe, so it waits.
        item.retryBase = item.attempts
      } else {
        // Refused outright, so it counts as never sent.
        item.attempts = 0
        item.retryBase = 0
      }
    } else {
      if (!reply.notWritten) item.maybeSent = true
      // The request may still be running at Google. Once it's finished, the Log can tell.
      if (reply.unanswered) item.notBefore = (item.sentAt ?? this.deps.now()) + SETTLE_MS
      item.error = reply.message
      const tries = item.attempts - item.retryBase
      if (tries >= MAX_ATTEMPTS) {
        item.status = 'unknown'
      } else {
        item.status = 'pending'
        delay = backoffDelay(tries - 1, this.deps.random)
      }
    }

    this.trim()
    // If this fails, the saved 'sending' record makes a reload resend the same id.
    this.persist()
    this.publish()
    return delay
  }

  /** Keeps the latest finished entries; unfinished ones are never dropped. */
  private trim(): void {
    const byId = new Map(this.items.map((i) => [i.id, i]))
    const isFinished = (i: QueueItem) => !needsAttention(i)
    const finished = this.items.filter((add) => {
      if (add.op !== 'add' || !isFinished(add)) return false
      const adjust = add.adjustId ? byId.get(add.adjustId) : undefined
      return !adjust || isFinished(adjust)
    })
    const drop = new Set<string>()
    for (const add of finished.slice(0, Math.max(0, finished.length - HISTORY_LIMIT))) {
      drop.add(add.id)
      if (add.adjustId) drop.add(add.adjustId)
    }
    if (drop.size) this.items = this.items.filter((i) => !drop.has(i.id))
  }
}

/** Entries saved before other games were possible named the card's ID and URL after Scryfall. */
function withCardFields(saved: EntryPayload & { scryfallId?: string; scryfallUrl?: string }): EntryPayload {
  const { scryfallId, scryfallUrl, ...payload } = saved
  return {
    ...payload,
    cardId: payload.cardId ?? scryfallId ?? '',
    cardUrl: payload.cardUrl ?? scryfallUrl ?? '',
  }
}

function withDeck(decks: string[], deck: string): string[] {
  return decks.some((d) => sameDeck(d, deck)) ? decks : [...decks, deck]
}

function requeue(item: QueueItem): void {
  item.status = 'pending'
  item.retryBase = item.attempts
  delete item.error
}

/** An entry can be undone once, unless only a manual check can say what happened. */
export function canUndo(item: QueueItem): boolean {
  return (
    item.op === 'add' &&
    item.status !== 'undone' &&
    !item.undoRequested &&
    !item.adjustId &&
    !item.needsCheck &&
    !item.dismissed &&
    // Entries from before sheets could be chosen don't say where they went.
    item.payload.sheetId !== ''
  )
}

function undoState(add: QueueItem, adjust: QueueItem | undefined): UndoState | null {
  if (add.status === 'undone') return 'undone'
  if (adjust) {
    if (adjust.status === 'saved') return 'undone'
    if (adjust.status === 'failed' || adjust.needsCheck || adjust.dismissed) return 'undo_failed'
    return adjust.status === 'unknown' ? 'undo_unconfirmed' : 'undoing'
  }
  if (!add.undoRequested) return null
  if (add.needsCheck || add.dismissed) return 'undo_failed'
  return add.status === 'unknown' ? 'undo_unconfirmed' : 'undoing'
}

/** Identifies a sheet row: its spreadsheet and deck tab, plus the Key column's value. */
export function sheetKey(payload: EntryPayload): string {
  return [
    payload.sheetId,
    payload.deck,
    payload.cardId,
    payload.finish,
    payload.condition,
    payload.language,
  ].join('|')
}

/**
 * The quantity in each sheet row, from the replies. A row is left out when the
 * latest reply may not match the sheet any more.
 */
function sheetTotals(items: QueueItem[]): Map<string, number> {
  const rows = new Map<string, QueueItem[]>()
  for (const item of items) {
    const key = sheetKey(item.payload)
    const row = rows.get(key)
    if (row) row.push(item)
    else rows.set(key, [item])
  }
  const totals = new Map<string, number>()
  for (const [key, row] of rows) {
    // Something is still on its way.
    if (row.some(needsAttention)) continue
    let latest = -1
    row.forEach((item, i) => {
      if (!item.result) return
      if (latest < 0 || (item.savedOrder ?? 0) >= (row[latest].savedOrder ?? 0)) latest = i
    })
    if (latest < 0) continue
    const item = row[latest]
    // A retried save can be answered with the reply from its first attempt,
    // which may be old by now. So can one that a retried save overtook.
    const retried = (i: QueueItem) => i.retryBase > 0
    if (retried(item) || (item.maybeSent && row.some((i) => i.result && retried(i)))) continue
    // Later signs that the sheet differs: an unconfirmed save, or a failed undo.
    const doubt = row
      .slice(latest + 1)
      .some((i) => i.status === 'unknown' || (i.op === 'adjust' && i.status === 'failed'))
    if (doubt) continue
    totals.set(key, item.result!.quantity)
  }
  return totals
}

/** One row per add, newest first, for Recent Entries. */
export function recentEntries(items: QueueItem[]): Entry[] {
  const byId = new Map(items.map((i) => [i.id, i]))
  const totals = sheetTotals(items)
  const entries: Entry[] = []
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i]
    if (item.op !== 'add') continue
    const adjust = item.adjustId ? byId.get(item.adjustId) : undefined
    const unknown = [item, adjust].find((x) => x?.status === 'unknown' && !x.dismissed)
    const undo = undoState(item, adjust)
    const key = sheetKey(item.payload)
    entries.push({
      item,
      undo,
      canUndo: canUndo(item),
      retryId: unknown && !unknown.needsCheck ? unknown.id : null,
      dismissId: unknown ? unknown.id : null,
      canRepeat: undo === null && item.status !== 'failed' && item.payload.sheetId !== '',
      sheetTotal: totals.get(key) ?? null,
    })
    // Only the newest entry for a row shows its total.
    totals.delete(key)
  }
  return entries
}

export function unsavedCount(items: QueueItem[]): number {
  return items.filter(needsAttention).length
}
