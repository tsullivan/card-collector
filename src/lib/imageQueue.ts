/**
 * Every card image the app shows goes through here, so the image servers get at most one request
 * a second. The next starts once a second has passed since the last one did, and that one has
 * finished or run a while: the comics helper looks covers up one at a time.
 *
 * Order: an open dialog's image, then the side panel's, then what's on screen, then set icons.
 * Within a level, first asked goes first.
 */

export const SPACING_MS = 1000
/** How long a request holds back the next one. */
export const HOLD_MS = 5000
/** How long before a request with no answer counts as failed. */
export const TIMEOUT_MS = 30_000
/** How long a failure is believed. */
export const FAILED_MS = 10 * 60 * 1000
/** Addresses remembered from earlier visits, which the browser should still have. */
const REMEMBER = 3000
const REMEMBER_KEY = 'card-collector:images'

export type Priority = 'dialog' | 'panel' | 'screen' | 'icon'
const RANK: Record<Priority, number> = { dialog: 3, panel: 2, screen: 1, icon: 0 }

/** `paused`: the server asked for no more until later. */
export type ImageState = 'waiting' | 'loading' | 'paused' | 'ready' | 'failed'

export type LoadResult = { ok: true } | { ok: false; retryAfter?: number }
export type Loader = (url: string, done: (result: LoadResult) => void) => void

export interface QueueOptions {
  load?: Loader
  spacingMs?: number
  schedule?: (run: () => void, ms: number) => void
  now?: () => number
}

interface Item {
  url: string
  state: 'idle' | 'loading' | 'ready' | 'failed'
  wants: Set<{ rank: number }>
  order: number
}

/**
 * The app's own addresses are fetched, so a "slow down" answer can be read; the `<img>` that follows
 * then comes from the browser's cache. Other servers' images can't be fetched this way.
 */
const browserLoad: Loader = (url, done) => {
  if (url.startsWith('/')) {
    fetch(url).then(
      async (reply) => {
        if (reply.ok) {
          await reply.blob()
          done({ ok: true })
        } else {
          const retryAfter = reply.status === 503 ? Number(reply.headers.get('Retry-After')) : 0
          done({ ok: false, retryAfter: retryAfter || undefined })
        }
      },
      () => done({ ok: false }),
    )
    return
  }
  const image = new Image()
  image.onload = () => done({ ok: true })
  image.onerror = () => done({ ok: false })
  image.src = url
}

/** Pictures that come with the app: no server to go easy on, so they're ready at once. */
const comesWithApp = (url: string) => url.startsWith('/dice-art/')

/** Addresses that share a server's limit: everything up to the last slash of the app's own. */
const groupOf = (url: string) => (url.startsWith('/') ? url.slice(0, url.lastIndexOf('/') + 1) : null)

export class ImageQueue {
  private items = new Map<string, Item>()
  private listeners = new Set<() => void>()
  private paused = new Map<string, number>()
  private remembered: Set<string> | null = null
  private load!: Loader
  private spacingMs!: number
  private schedule!: (run: () => void, ms: number) => void
  private now!: () => number
  private order = 0
  /** Bumped by `reset`, so old timers and answers are ignored. */
  private round = 0
  private lastStart = -Infinity
  private holding: string | null = null
  private wakeAt = Infinity
  private pumping = false

  constructor(options: QueueOptions = {}) {
    this.reset(options)
  }

  /** Forgets everything, for tests. */
  reset(options: QueueOptions = {}): void {
    this.round++
    this.items.clear()
    this.paused.clear()
    this.remembered = null
    this.load = options.load ?? browserLoad
    this.spacingMs = options.spacingMs ?? SPACING_MS
    this.schedule = options.schedule ?? ((run, ms) => void setTimeout(run, ms))
    this.now = options.now ?? (() => Date.now())
    this.lastStart = -Infinity
    this.holding = null
    this.wakeAt = Infinity
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  state(url: string): ImageState {
    const item = this.items.get(url)
    if (item?.state === 'ready' || item?.state === 'failed' || item?.state === 'loading') return item.state
    if (comesWithApp(url) || this.memory().has(url)) return 'ready'
    return this.pausedUntil(url) ? 'paused' : 'waiting'
  }

  /** When a paused address will be asked for again, or null. */
  pausedUntil(url: string): number | null {
    const group = groupOf(url)
    const until = group ? this.paused.get(group) : undefined
    return until && until > this.now() ? until : null
  }

  /** Asks for an image. Call the result when it's no longer wanted: an unstarted request is dropped. */
  want(url: string, priority: Priority): () => void {
    let item = this.items.get(url)
    if (!item) {
      item = { url, state: 'idle', wants: new Set(), order: this.order++ }
      this.items.set(url, item)
    }
    // Picking a card again retries its image.
    if (item.state === 'failed' && RANK[priority] >= RANK.panel) {
      item.state = 'idle'
      this.changed()
    }
    const want = { rank: RANK[priority] }
    item.wants.add(want)
    // Later, so that everything one render asks for is ranked before the first goes.
    this.wake(0)
    return () => {
      item.wants.delete(want)
      if (!item.wants.size && item.state === 'idle') this.items.delete(url)
    }
  }

  /** An `<img>` couldn't show an address that was thought to be ready. */
  fail(url: string): void {
    this.memory().delete(url)
    this.save()
    let item = this.items.get(url)
    if (!item) {
      item = { url, state: 'idle', wants: new Set(), order: this.order++ }
      this.items.set(url, item)
    }
    this.failed(item)
    this.changed()
  }

  private failed(item: Item): void {
    item.state = 'failed'
    const round = this.round
    this.schedule(() => {
      if (round !== this.round || item.state !== 'failed') return
      item.state = 'idle'
      if (!item.wants.size) this.items.delete(item.url)
      this.changed()
      this.wake(0)
    }, FAILED_MS)
  }

  private wake(ms: number): void {
    const at = this.now() + ms
    if (at >= this.wakeAt) return
    this.wakeAt = at
    const round = this.round
    this.schedule(() => {
      if (round !== this.round) return
      if (this.wakeAt === at) this.wakeAt = Infinity
      this.pump()
    }, ms)
  }

  private next(): Item | null {
    let best: Item | null = null
    let bestRank = -1
    for (const item of this.items.values()) {
      if (item.state !== 'idle' || !item.wants.size) continue
      if (comesWithApp(item.url) || this.memory().has(item.url) || this.pausedUntil(item.url)) continue
      const rank = Math.max(...[...item.wants].map((w) => w.rank))
      if (rank > bestRank || (rank === bestRank && item.order < best!.order)) {
        best = item
        bestRank = rank
      }
    }
    return best
  }

  private pump(): void {
    if (this.pumping) return
    this.pumping = true
    while (this.holding === null) {
      const item = this.next()
      if (!item) break
      const wait = this.lastStart + this.spacingMs - this.now()
      if (wait > 0) {
        this.wake(wait)
        break
      }
      this.start(item)
    }
    this.pumping = false
  }

  private start(item: Item): void {
    const { url } = item
    const round = this.round
    let settled = false
    item.state = 'loading'
    this.lastStart = this.now()
    this.holding = url
    const release = () => {
      if (round !== this.round || this.holding !== url) return
      this.holding = null
      this.wake(0)
    }
    const done = (result: LoadResult) => {
      if (round !== this.round || settled) return
      settled = true
      if (result.ok) {
        item.state = 'ready'
        this.memory().add(url)
        this.save()
      } else if (result.retryAfter && groupOf(url)) {
        item.state = 'idle'
        this.pause(groupOf(url)!, result.retryAfter * 1000)
      } else this.failed(item)
      this.changed()
      release()
    }
    this.changed()
    this.load(url, done)
    if (!settled) {
      this.schedule(release, HOLD_MS)
      this.schedule(() => done({ ok: false }), TIMEOUT_MS)
    }
  }

  private pause(group: string, ms: number): void {
    this.paused.set(group, this.now() + ms)
    const round = this.round
    this.schedule(() => {
      if (round !== this.round) return
      this.paused.delete(group)
      this.changed()
      this.wake(0)
    }, ms)
  }

  private changed(): void {
    for (const listener of this.listeners) listener()
  }

  private memory(): Set<string> {
    if (this.remembered) return this.remembered
    let saved: unknown
    try {
      saved = JSON.parse(localStorage.getItem(REMEMBER_KEY) ?? '[]')
    } catch {
      saved = []
    }
    return (this.remembered = new Set(Array.isArray(saved) ? (saved as string[]) : []))
  }

  private save(): void {
    try {
      localStorage.setItem(REMEMBER_KEY, JSON.stringify([...this.memory()].slice(-REMEMBER)))
    } catch {
      // Full or unavailable: the images are only asked for again next visit.
    }
  }
}

export const imageQueue = new ImageQueue()
