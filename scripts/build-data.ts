/**
 * Refreshes a game's bulk card file (at most once a day) and builds
 * public/data/<game>/index.json from it. `npm run data` does every game; `npm run data -- pokemon`
 * does one.
 *
 * Must only use TypeScript syntax that Node can strip.
 */
import { execFile } from 'node:child_process'
import { createWriteStream } from 'node:fs'
import { access, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { pathToFileURL } from 'node:url'
import { parseEnv, promisify } from 'node:util'
import { databaseDate, findDatabase, GCD_FOLDER } from '../src/games/comics/database.ts'
import { meta as comics } from '../src/games/comics/meta.ts'
import { GAME_IDS } from '../src/games/ids.ts'
import type { CardSource, Net } from '../src/games/types.ts'
import { SCHEMA_VERSION } from '../src/lib/data/types.ts'
import type { IndexFile, StatusFile } from '../src/lib/data/types.ts'

const HEADERS = { Accept: 'application/json', 'User-Agent': 'local-card-index/1.0' }
const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000
const RATE_LIMIT_PAUSE_MS = 5 * 60 * 1000
const API_TIMEOUT_MS = 15_000
const DOWNLOAD_TIMEOUT_MS = 10 * 60 * 1000
const MIN_COUNT_RATIO = 0.9

/** Printings of each kind, by its plural. */
type Counts = Record<string, number>

export interface BuildState {
  lastSuccessfulCheck?: string
  rateLimitedAt?: string
  /** `updated_at` of the cached card file. */
  sourceUpdatedAt?: string
  builtDate?: string
  builtSchemaVersion?: number
  filterVersion?: number
  counts?: Counts
}

export interface BuildOptions {
  source: CardSource
  cacheDir: string
  outDir: string
  fetch?: typeof fetch
  now?: () => Date
  sleep?: (ms: number) => Promise<void>
  log?: (message: string) => void
  warn?: (message: string) => void
}

export interface BuildOutcome {
  /** False only when there's no usable index at all. */
  ok: boolean
  built: boolean
  downloaded: boolean
  warnings: string[]
  counts?: Counts
}

const exists = (path: string) => access(path).then(() => true, () => false)

async function readJson<T>(path: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as T
  } catch {
    return null
  }
}

async function writeAtomic(path: string, content: string): Promise<void> {
  await writeFile(`${path}.tmp`, content)
  await rename(`${path}.tmp`, path)
}

/** Today's date in the local time zone, as YYYY-MM-DD. */
export function localDate(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

export async function runBuild(options: BuildOptions): Promise<BuildOutcome> {
  const {
    source,
    cacheDir,
    outDir,
    fetch: doFetch = fetch,
    now = () => new Date(),
    sleep = (ms) => new Promise<void>((done) => setTimeout(done, ms)),
    log = console.log,
    warn = console.warn,
  } = options

  const paths = {
    state: join(cacheDir, 'state.json'),
    cards: join(cacheDir, source.files.cards),
    sets: join(cacheDir, source.files.sets),
    newCards: join(cacheDir, `${source.files.cards}.tmp`),
    newSets: join(cacheDir, `${source.files.sets}.new`),
    index: join(outDir, 'index.json'),
    newIndex: join(outDir, 'index.json.tmp'),
    status: join(outDir, 'status.json'),
  }
  await mkdir(cacheDir, { recursive: true })
  await mkdir(outDir, { recursive: true })

  const state: BuildState = (await readJson<BuildState>(paths.state)) ?? {}
  const saveState = () => writeAtomic(paths.state, JSON.stringify(state, null, 2))
  const saveStatus = async () => {
    // What comes with the app is never due a check, so the page has none to warn about.
    if (!state.lastSuccessfulCheck || source.local) return
    const status: StatusFile = { checkedAt: state.lastSuccessfulCheck }
    await writeAtomic(paths.status, JSON.stringify(status))
  }
  const outcome: BuildOutcome = { ok: true, built: false, downloaded: false, warnings: [] }
  const problem = (message: string) => {
    outcome.warnings.push(message)
    warn(`Warning: ${message}`)
  }

  const today = localDate(now())
  const readSets = async (path: string) => source.readSets(JSON.parse(await readFile(path, 'utf8')))

  /**
   * Builds into a temporary file, checks it, then renames everything into place.
   * `fresh` means the card and set files being used were just downloaded.
   */
  const build = async (cardFile: string, setFile: string, sourceUpdatedAt: string) => {
    const started = performance.now()
    const sets = await readSets(setFile)
    const printings = await source.readCards(cardFile, sets, today)
    const counts: Counts = Object.fromEntries(source.kinds.map((k) => [k.plural, 0]))
    const plurals = new Map(source.kinds.map((k) => [k.id, k.plural]))
    for (const p of printings) counts[plurals.get(p.kind)!]++
    const keys = Object.keys(counts)
    if (keys.some((key) => !counts[key])) {
      throw new Error(`Expected some of every kind, got ${keys.map((key) => `${counts[key]} ${key}`).join(', ')}`)
    }
    if (state.counts && state.filterVersion === source.filterVersion) {
      for (const key of keys) {
        if (counts[key] < state.counts[key] * MIN_COUNT_RATIO) {
          throw new Error(`The ${key} count dropped from ${state.counts[key]} to ${counts[key]}`)
        }
      }
    }
    const index: IndexFile = {
      schemaVersion: SCHEMA_VERSION,
      builtAt: now().toISOString(),
      sourceUpdatedAt,
      sets,
      printings,
    }
    await writeFile(paths.newIndex, JSON.stringify(index))
    await rename(paths.newIndex, paths.index)
    Object.assign(state, {
      builtDate: today,
      builtSchemaVersion: SCHEMA_VERSION,
      filterVersion: source.filterVersion,
      counts,
    })
    outcome.built = true
    outcome.counts = counts
    const seconds = ((performance.now() - started) / 1000).toFixed(1)
    const tally = source.kinds.map((k) => `${counts[k.plural]} ${k.id}`).join(' and ')
    log(`Built the index: ${tally} printings in ${seconds} s.`)
  }

  const haveCache = (await exists(paths.cards)) && (await exists(paths.sets))
  const needsRebuild =
    state.builtDate !== today ||
    state.builtSchemaVersion !== SCHEMA_VERSION ||
    !(await exists(paths.index))
  const age = state.lastSuccessfulCheck
    ? now().getTime() - Date.parse(state.lastSuccessfulCheck)
    : Infinity
  // A recent check means no network, unless there's nothing to rebuild from.
  const checkDue = source.local || !(age >= 0 && age < CHECK_INTERVAL_MS) || (needsRebuild && !haveCache)

  const apiGet = async (url: string): Promise<Response> => {
    const response = await doFetch(url, {
      headers: HEADERS,
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    })
    if (response.status === 429) {
      state.rateLimitedAt = now().toISOString()
      await saveState()
      throw Object.assign(
        new Error(`${source.name} returned 429 (rate limited). Not retrying; pausing API requests for 5 minutes.`),
        { rateLimited: true },
      )
    }
    if (!response.ok) throw new Error(`${source.name} ${new URL(url).pathname} returned HTTP ${response.status}`)
    return response
  }

  const net: Net = {
    sleep,
    json: async (url) => (await apiGet(url)).json(),
    text: async (url) => (await apiGet(url)).text(),
    async save(url, path) {
      const response = await doFetch(url, {
        headers: { ...HEADERS, Accept: '*/*' },
        signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
      })
      if (!response.ok || !response.body) {
        throw new Error(`The card file download returned HTTP ${response.status}`)
      }
      await pipeline(Readable.fromWeb(response.body), createWriteStream(path))
    },
  }

  const refresh = async () => {
    const { updatedAt, sets, download } = await source.latest(net)
    await writeFile(paths.newSets, JSON.stringify(sets))

    if (!source.local && updatedAt === state.sourceUpdatedAt && (await exists(paths.cards))) {
      await readSets(paths.newSets)
      await rename(paths.newSets, paths.sets)
    } else {
      if (!source.local) log(`Downloading ${source.name}'s card file…${source.downloadNote ?? ''}`)
      await download(paths.newCards)
      await build(paths.newCards, paths.newSets, updatedAt)
      await rename(paths.newCards, paths.cards)
      await rename(paths.newSets, paths.sets)
      state.sourceUpdatedAt = updatedAt
      outcome.downloaded = true
    }
    state.lastSuccessfulCheck = now().toISOString()
    delete state.rateLimitedAt
  }

  if (checkDue) {
    const pausedFor = state.rateLimitedAt
      ? Date.parse(state.rateLimitedAt) + RATE_LIMIT_PAUSE_MS - now().getTime()
      : 0
    if (pausedFor > 0) {
      problem(
        `${source.name} rate limited an earlier request. Skipping the check for ${Math.ceil(pausedFor / 1000)} more seconds.`,
      )
    } else {
      try {
        await refresh()
        await saveState()
      } catch (error) {
        problem(`Couldn't refresh card data: ${(error as Error).message}`)
      }
    }
  }

  const rebuildStillNeeded =
    !outcome.built &&
    (state.builtDate !== today ||
      state.builtSchemaVersion !== SCHEMA_VERSION ||
      !(await exists(paths.index)))
  if (rebuildStillNeeded && (await exists(paths.cards)) && (await exists(paths.sets))) {
    try {
      await build(paths.cards, paths.sets, state.sourceUpdatedAt ?? '')
      await saveState()
    } catch (error) {
      problem(`Couldn't rebuild the index from cached files: ${(error as Error).message}`)
    }
  }

  for (const path of [paths.newCards, paths.newSets, paths.newIndex]) {
    await rm(path, { force: true })
  }

  if (await exists(paths.index)) {
    await saveStatus()
    if (outcome.warnings.length) warn('Keeping the existing index.')
    else if (!outcome.built) log('Card data is up to date.')
  } else {
    outcome.ok = false
    warn('There is no card index. Fix the problem above and run `npm run data` again.')
  }
  return outcome
}

/** The series the comics index starts with. The page asks the helper for any others. */
const STARTER_SERIES = ['192395', '225304', '239381']

export interface ComicsOptions {
  outDir: string
  env: Record<string, string | undefined>
  /** Where GCD files are kept. */
  folder?: string
  log?: (message: string) => void
  warn?: (message: string) => void
}

/**
 * Rebuilds the comics index, for the series it already has, from the newest GCD file on this Mac.
 * GCD's download needs a person to sign in, so this can't fetch a newer file, and says so.
 * Returns whether it rebuilt. The page works without an index, so a failure is only a warning.
 */
export async function refreshComics(options: ComicsOptions): Promise<boolean> {
  const { outDir, env, folder = GCD_FOLDER, log = console.log, warn = console.warn } = options
  const file = await findDatabase(env, folder)
  if (!file) {
    warn(`comics: No Grand Comics Database file. Download the SQLite one from ${comics.manualDownload!.url} and put its .db in ${folder}`)
    return false
  }
  const old = await readJson<IndexFile>(join(outDir, 'index.json'))
  const ids = old?.sets?.map((set) => set.code.replace(/^s/, '')) ?? []
  const script = join(import.meta.dirname, 'comics-index.ts')
  try {
    const series = (ids.length ? ids : STARTER_SERIES).join(',')
    const { stdout } = await promisify(execFile)(process.execPath, [script, '--series', series, '--out', outDir, file])
    log(stdout.trim())
    log(
      `comics: Using GCD's file from ${localDate(await databaseDate(file))}. For newer comics, download one from ${comics.manualDownload!.url} into ${folder} and run this again.`,
    )
    return true
  } catch (error) {
    warn(`comics: Couldn't build the index from ${file}: ${(error as Error).message}`)
    return false
  }
}

/** What `.env.local` sets, as the app reads it. */
async function localEnv(root: string): Promise<Record<string, string | undefined>> {
  return parseEnv(await readFile(join(root, '.env.local'), 'utf8').catch(() => ''))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = resolve(import.meta.dirname, '..')
  const asked = process.argv.slice(2)
  const unknown = asked.filter((id) => !(GAME_IDS as readonly string[]).includes(id))
  if (unknown.length) {
    console.error(`No game called ${unknown.join(', ')}. The games are: ${GAME_IDS.join(', ')}.`)
    process.exit(1)
  }
  const games = asked.length ? asked : GAME_IDS
  let failed = 0
  for (const game of games) {
    if (game === 'comics') {
      await refreshComics({ outDir: join(root, 'public', 'data', game), env: await localEnv(root) })
      continue
    }
    const module = (await import(`../src/games/${game}/source.ts`).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ERR_MODULE_NOT_FOUND') return null
      throw error
    })) as { source: CardSource } | null
    if (!module) {
      console.log(`${game}: no card source, so nothing to download`)
      continue
    }
    const { source } = module
    const say = (to: (line: string) => void) => (line: string) => to(`${game}: ${line}`)
    const outcome = await runBuild({
      source,
      cacheDir: join(root, 'data-cache', game),
      outDir: join(root, 'public', 'data', game),
      log: say(console.log),
      warn: say(console.warn),
    })
    if (!outcome.ok) failed++
  }
  // One game without data still leaves the others usable, so `npm run dev` goes ahead.
  if (failed === games.length) process.exitCode = 1
}
