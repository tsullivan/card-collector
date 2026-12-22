/**
 * The comics helper, which runs inside `npm run dev` on this Mac. Cover pictures come from the
 * Grand Comics Database, whose links are signed and expire, so the page asks here instead:
 * `/comics-api/cover/<issue id>` looks up a fresh link, saves the picture in `data-cache/comics/`
 * and sends it. Each picture is looked up once, and then comes from disk.
 *
 * GCD allows 30 lookups an hour without an account and 2,000 a day with one, so `GCD_USERNAME` and
 * `GCD_PASSWORD` in `.env.local` are used when set. They are only ever sent to comics.org, by this
 * code, never to the page. The token GCD gives back is kept in `data-cache/comics/token`, as GCD
 * limits how often one can sign in, and a restart of the server shouldn't need a new one.
 *
 * The same helper searches the Grand Comics Database file on this Mac, which is far too big for the
 * page: `/comics-api/search?q=fantastic+four` answers with the issues of the series those words
 * name, and `/comics-api/series?codes=s225304,s192395` with those series, as a sheet's rows name
 * them. `/comics-api/details/<issue id>` answers with what GCD says of one issue besides its dates:
 * credits, characters, genre and story. The file is the newest `.db` in `~/comics-data/gcd`, or `GCD_DATABASE` in `.env.local`.
 *
 * Node only. Must only use TypeScript syntax that Node can strip.
 */
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { readDetails } from './details.ts'
import type { IssueDetails } from './details.ts'
import { createSearch } from './search.ts'
import type { Db, Slice } from './search.ts'

const API = 'https://www.comics.org/api/v2'
const USER_AGENT = 'card-collector-local/1.0'
/** The gap between lookups, to stay well under GCD's limits. */
const SPACING_MS = 1100
/** How long to leave GCD alone after it says to, when it doesn't say for how long. */
const DEFAULT_COOLDOWN_S = 600
/** The biggest cover picture kept and served. GCD's are well under a megabyte. */
const MAX_PICTURE_BYTES = 10 * 1024 * 1024
/** How long "has no cover" is believed: covers are added to GCD over time, new issues' last. */
const NO_COVER_MS = 24 * 60 * 60 * 1000

export interface CoverReply {
  status: number
  type?: string
  body?: Uint8Array
  /** Seconds, for a 503. */
  retryAfter?: number
}

export interface CoverOptions {
  /** Where pictures are kept. */
  dir: string
  /** Where the account's token is kept, so a restart doesn't sign in again. */
  tokenFile?: string
  username?: string
  password?: string
  fetch?: typeof fetch
  now?: () => number
  sleep?: (ms: number) => Promise<void>
}

export function createCoverService(options: CoverOptions): (id: string) => Promise<CoverReply> {
  const doFetch = options.fetch ?? fetch
  const now = options.now ?? Date.now
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)))
  const { dir } = options
  let token: string | null = null
  /** Set when GCD refused the account, so it isn't tried again until the server restarts. */
  let refused = false
  /** Set when GCD limited sign-ins: lookups go without the account until then. */
  let signInBlockedUntil = 0
  let tokenRead = false
  let coolUntil = 0
  let lastLookup = 0
  /** One lookup at a time, in order. */
  let queue: Promise<unknown> = Promise.resolve()
  /** Asked for already, so a page that wants a picture twice gets one lookup. */
  const inFlight = new Map<string, Promise<CoverReply>>()

  const headers = (extra: Record<string, string> = {}) => ({ 'User-Agent': USER_AGENT, Accept: 'application/json', ...extra })

  /** Seconds to wait, from a reply that says so in its header or its words. */
  async function waitFrom(reply: Response): Promise<number> {
    const text = await reply.text().catch(() => '')
    return Number(reply.headers.get('Retry-After')) || Number(/(\d+) seconds/.exec(text)?.[1]) || DEFAULT_COOLDOWN_S
  }

  /** Signs in, unless there is a token already. Returns a reply to give if it can't. */
  async function signIn(): Promise<CoverReply | null> {
    if (!options.username || !options.password || refused || now() < signInBlockedUntil) return null
    if (!tokenRead && options.tokenFile) {
      tokenRead = true
      token = (await readFile(options.tokenFile, 'utf8').catch(() => '')).trim() || null
    }
    if (token) return null
    const reply = await doFetch(`${API}/auth/token/`, {
      method: 'POST',
      headers: headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ username: options.username, password: options.password }),
    })
    if (reply.status === 429) {
      const seconds = await waitFrom(reply)
      signInBlockedUntil = now() + seconds * 1000
      console.warn(`comics: GCD limits how often an account signs in. Covers go without it, at 30 an hour, for ${seconds} seconds.`)
      return null
    }
    if (!reply.ok) {
      refused = true
      console.warn(
        `comics: GCD refused the sign-in (HTTP ${reply.status}). Check GCD_USERNAME and GCD_PASSWORD in .env.local. Covers go on without an account, at 30 an hour.`,
      )
      return null
    }
    token = ((await reply.json()) as { token?: string }).token ?? null
    if (token && options.tokenFile) {
      await mkdir(dirname(options.tokenFile), { recursive: true })
      await writeFile(options.tokenFile, token, { mode: 0o600 })
    }
    return null
  }

  async function lookup(id: string): Promise<Response | CoverReply> {
    const wait = lastLookup + SPACING_MS - now()
    if (wait > 0) await sleep(wait)
    lastLookup = now()
    const ask = () =>
      doFetch(`${API}/issues/${id}/`, { headers: headers(token ? { Authorization: `Token ${token}` } : {}) })
    const stopped = await signIn()
    if (stopped) return stopped
    let reply = await ask()
    if (reply.status === 401 && token) {
      // A token that no longer works: sign in again, once.
      token = null
      const again = await signIn()
      if (again) return again
      reply = await ask()
    }
    return reply
  }

  async function fetchCover(id: string): Promise<CoverReply> {
    const file = join(dir, `${id}.jpg`)
    const none = join(dir, `${id}.none`)
    try {
      return { status: 200, type: 'image/jpeg', body: await readFile(file) }
    } catch {}
    const marked = await stat(none).catch(() => null)
    if (marked && now() - marked.mtimeMs < NO_COVER_MS) return { status: 404 }
    if (now() < coolUntil) return { status: 503, retryAfter: Math.ceil((coolUntil - now()) / 1000) }

    let reply: Response
    try {
      const got = await lookup(id)
      if (!(got instanceof Response)) return got
      reply = got
    } catch (error) {
      console.warn(`comics: could not reach GCD for issue ${id} (${(error as Error).message})`)
      return { status: 502 }
    }
    if (reply.status === 429) {
      const seconds = Number(reply.headers.get('Retry-After')) || DEFAULT_COOLDOWN_S
      coolUntil = now() + seconds * 1000
      console.warn(`comics: GCD says too many lookups. Covers wait ${seconds} seconds. An account in .env.local allows more.`)
      return { status: 503, retryAfter: seconds }
    }
    if (reply.status === 404) {
      await mkdir(dir, { recursive: true })
      await writeFile(none, '')
      return { status: 404 }
    }
    if (!reply.ok) {
      console.warn(`comics: GCD answered HTTP ${reply.status} for issue ${id}`)
      return { status: 502 }
    }
    const url = ((await reply.json()) as { cover_url?: string }).cover_url ?? ''
    // Only ever pictures from comics.org.
    if (!/^https:\/\/[a-z0-9-]+\.comics\.org\/img\//.test(url)) {
      await mkdir(dir, { recursive: true })
      await writeFile(none, '')
      return { status: 404 }
    }
    const picture = await doFetch(url, { headers: { 'User-Agent': USER_AGENT } })
    if (!picture.ok) {
      console.warn(`comics: the picture for issue ${id} answered HTTP ${picture.status}`)
      return { status: 502 }
    }
    // Only a picture, of a sensible size: it is served from the app's own address.
    const type = picture.headers.get('Content-Type') ?? 'image/jpeg'
    const size = Number(picture.headers.get('Content-Length') ?? 0)
    if (!/^image\/(jpeg|png|webp|gif)\b/i.test(type) || size > MAX_PICTURE_BYTES) {
      console.warn(`comics: the picture for issue ${id} isn't a picture of a fit size (${type || 'no type'}, ${size} bytes)`)
      return { status: 502 }
    }
    const body = new Uint8Array(await picture.arrayBuffer())
    if (body.length > MAX_PICTURE_BYTES) {
      console.warn(`comics: the picture for issue ${id} is too big (${body.length} bytes)`)
      return { status: 502 }
    }
    await mkdir(dir, { recursive: true })
    await writeFile(file, body)
    return { status: 200, type, body }
  }

  return (id) => {
    if (!/^\d{1,9}$/.test(id)) return Promise.resolve({ status: 400 })
    const running = inFlight.get(id)
    if (running) return running
    const next = queue.then(() => fetchCover(id))
    queue = next.catch(() => {})
    const tracked = next.finally(() => inFlight.delete(id))
    inFlight.set(id, tracked)
    return tracked
  }
}

/** Where the GCD file is: `GCD_DATABASE`, or the newest `.db` in `~/comics-data/gcd`. */
async function findDatabase(env: Record<string, string>): Promise<string | null> {
  if (env.GCD_DATABASE) return env.GCD_DATABASE
  const folder = join(homedir(), 'comics-data', 'gcd')
  const newest = (await readdir(folder).catch(() => [] as string[])).filter((f) => f.endsWith('.db')).sort().at(-1)
  return newest ? join(folder, newest) : null
}

export type SliceReply<T = Slice> = { status: 200; slice: T } | { status: 400 | 404 | 503; error: string }

interface Opened {
  search: ReturnType<typeof createSearch>
  db: Db
}

/** Opens the GCD file when first asked, so a server that never searches doesn't read it. */
export function createSliceService(env: Record<string, string>): {
  search(text: string): Promise<SliceReply>
  byCodes(codes: string[]): Promise<SliceReply>
  details(id: string): Promise<SliceReply<IssueDetails>>
} {
  let opened: Promise<Opened | string> | null = null
  const open = () =>
    (opened ??= (async () => {
      const file = await findDatabase(env)
      if (!file) return 'No Grand Comics Database file. Download it from comics.org into ~/comics-data/gcd, or set GCD_DATABASE in .env.local.'
      try {
        const { DatabaseSync } = await import('node:sqlite')
        const db = new DatabaseSync(file, { readOnly: true })
        return { search: createSearch(db), db }
      } catch (error) {
        return `Could not open ${file} (${(error as Error).message}).`
      }
    })())
  const run = async <T>(ask: (opened: Opened) => T | null): Promise<SliceReply<T>> => {
    const got = await open()
    if (typeof got === 'string') {
      // Try again on the next ask, as the file may have been put there since.
      opened = null
      return { status: 503, error: got }
    }
    const answer = ask(got)
    return answer === null ? { status: 404, error: 'No such issue.' } : { status: 200, slice: answer }
  }
  /** Each comic's details are read once. */
  const known = new Map<number, IssueDetails>()
  return {
    search: (text) => (text.trim().length < 2 ? Promise.resolve({ status: 400, error: 'Give at least two letters.' }) : run((o) => o.search.search(text))),
    byCodes: (codes) => run((o) => o.search.byCodes(codes)),
    details: (id) => {
      if (!/^\d{1,9}$/.test(id)) return Promise.resolve({ status: 400, error: 'Give an issue number.' })
      const cached = known.get(Number(id))
      if (cached) return Promise.resolve({ status: 200, slice: cached })
      return run((o) => {
        const details = readDetails(o.db, Number(id))
        if (details) known.set(Number(id), details)
        return details
      })
    },
  }
}

/** A Vite plugin, so `npm run dev` and `npm run dev:fake` serve the covers. */
export function comicsHelper(env: Record<string, string>, root: string) {
  const service = createCoverService({
    dir: join(root, 'data-cache', 'comics', 'covers'),
    tokenFile: join(root, 'data-cache', 'comics', 'token'),
    username: env.GCD_USERNAME,
    password: env.GCD_PASSWORD,
  })
  const slices = createSliceService(env)
  const sendSlice = (res: ServerResponse, reply: Promise<SliceReply<unknown>>) =>
    reply.then(
      (r) => {
        res.statusCode = r.status
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify(r.status === 200 ? r.slice : { error: r.error }))
      },
      (error: Error) => {
        console.warn(`comics: search failed (${error.message})`)
        res.statusCode = 500
        res.end()
      },
    )
  return {
    name: 'comics-helper',
    configureServer(server: { middlewares: { use(path: string, handler: (req: IncomingMessage, res: ServerResponse) => void): void } }) {
      const params = (req: IncomingMessage) => new URL(req.url ?? '/', 'http://helper').searchParams
      server.middlewares.use('/comics-api/search', (req, res) => {
        sendSlice(res, slices.search(params(req).get('q') ?? ''))
      })
      server.middlewares.use('/comics-api/series', (req, res) => {
        sendSlice(res, slices.byCodes((params(req).get('codes') ?? '').split(',').filter(Boolean)))
      })
      server.middlewares.use('/comics-api/details', (req, res) => {
        const id = (req.url ?? '').replace(/^\//, '').split(/[?/]/)[0] ?? ''
        sendSlice(res, slices.details(id))
      })
      server.middlewares.use('/comics-api/cover', (req, res) => {
        const id = (req.url ?? '').replace(/^\//, '').split(/[?/]/)[0] ?? ''
        service(id).then(
          (reply) => {
            res.statusCode = reply.status
            if (reply.retryAfter) res.setHeader('Retry-After', String(reply.retryAfter))
            if (reply.body) {
              res.setHeader('Content-Type', reply.type ?? 'image/jpeg')
              res.setHeader('Cache-Control', 'max-age=86400')
              res.end(reply.body)
            } else res.end()
          },
          () => {
            res.statusCode = 500
            res.end()
          },
        )
      })
    },
  }
}
