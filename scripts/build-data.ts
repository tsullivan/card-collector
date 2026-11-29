/**
 * Refreshes Scryfall's bulk card file (at most once a day) and builds
 * public/data/index.json from it. Run with `npm run data`.
 *
 * Must only use TypeScript syntax that Node can strip.
 */
import { createReadStream, createWriteStream } from 'node:fs'
import { access, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { StringDecoder } from 'node:string_decoder'
import { pathToFileURL } from 'node:url'
import { createGunzip } from 'node:zlib'
import { localDate, transform, transformSet } from '../src/lib/data/transform.ts'
import type { RawCard, RawSet } from '../src/lib/data/transform.ts'
import { FILTER_VERSION, SCHEMA_VERSION } from '../src/lib/data/types.ts'
import type { IndexFile, Printing, SetInfo, StatusFile } from '../src/lib/data/types.ts'

const API = 'https://api.scryfall.com'
const HEADERS = { Accept: 'application/json', 'User-Agent': 'local-card-index/1.0' }
const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000
const RATE_LIMIT_PAUSE_MS = 5 * 60 * 1000
const API_SPACING_MS = 500
const API_TIMEOUT_MS = 15_000
const DOWNLOAD_TIMEOUT_MS = 10 * 60 * 1000
const MIN_COUNT_RATIO = 0.9

interface Counts {
  cards: number
  tokens: number
}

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

/** Streams a gzipped JSON Lines file, one line at a time. */
async function eachLine(path: string, onLine: (line: string, n: number) => void): Promise<void> {
  await pipeline(createReadStream(path), createGunzip(), async (source) => {
    const decoder = new StringDecoder('utf8')
    let rest = ''
    let n = 0
    for await (const chunk of source) {
      const lines = (rest + decoder.write(chunk as Buffer)).split('\n')
      rest = lines.pop()!
      for (const line of lines) {
        n++
        if (line.trim()) onLine(line, n)
      }
    }
    rest += decoder.end()
    if (rest.trim()) onLine(rest, n + 1)
  })
}

async function buildPrintings(cardFile: string, today: string): Promise<Printing[]> {
  const printings: Printing[] = []
  await eachLine(cardFile, (line, n) => {
    let raw: RawCard
    try {
      raw = JSON.parse(line) as RawCard
    } catch {
      throw new Error(`Line ${n} of the card file isn't valid JSON`)
    }
    const printing = transform(raw, today)
    if (printing) printings.push(printing)
  })
  return printings
}

async function readSets(path: string): Promise<SetInfo[]> {
  const body = JSON.parse(await readFile(path, 'utf8')) as { data?: RawSet[] }
  if (!body.data?.length) throw new Error('The sets response has no sets')
  return body.data.map(transformSet)
}

export async function runBuild(options: BuildOptions): Promise<BuildOutcome> {
  const {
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
    cards: join(cacheDir, 'default_cards.jsonl.gz'),
    sets: join(cacheDir, 'sets.json'),
    newCards: join(cacheDir, 'default_cards.jsonl.gz.tmp'),
    newSets: join(cacheDir, 'sets.json.new'),
    index: join(outDir, 'index.json'),
    newIndex: join(outDir, 'index.json.tmp'),
    status: join(outDir, 'status.json'),
  }
  await mkdir(cacheDir, { recursive: true })
  await mkdir(outDir, { recursive: true })

  const state: BuildState = (await readJson<BuildState>(paths.state)) ?? {}
  const saveState = () => writeAtomic(paths.state, JSON.stringify(state, null, 2))
  const saveStatus = async () => {
    if (!state.lastSuccessfulCheck) return
    const status: StatusFile = { checkedAt: state.lastSuccessfulCheck }
    await writeAtomic(paths.status, JSON.stringify(status))
  }
  const outcome: BuildOutcome = { ok: true, built: false, downloaded: false, warnings: [] }
  const problem = (message: string) => {
    outcome.warnings.push(message)
    warn(`Warning: ${message}`)
  }

  const today = localDate(now())

  /**
   * Builds into a temporary file, checks it, then renames everything into place.
   * `fresh` means the card and set files being used were just downloaded.
   */
  const build = async (cardFile: string, setFile: string, sourceUpdatedAt: string) => {
    const started = performance.now()
    const sets = await readSets(setFile)
    const printings = await buildPrintings(cardFile, today)
    const counts: Counts = { cards: 0, tokens: 0 }
    for (const p of printings) counts[p.kind === 'card' ? 'cards' : 'tokens']++
    if (!counts.cards || !counts.tokens) {
      throw new Error(`Expected both cards and tokens, got ${counts.cards} and ${counts.tokens}`)
    }
    if (state.counts && state.filterVersion === FILTER_VERSION) {
      for (const key of ['cards', 'tokens'] as const) {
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
      filterVersion: FILTER_VERSION,
      counts,
    })
    outcome.built = true
    outcome.counts = counts
    const seconds = ((performance.now() - started) / 1000).toFixed(1)
    log(`Built the index: ${counts.cards} card and ${counts.tokens} token printings in ${seconds} s.`)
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
  const checkDue = !(age >= 0 && age < CHECK_INTERVAL_MS) || (needsRebuild && !haveCache)

  const apiJson = async (path: string): Promise<unknown> => {
    const response = await doFetch(`${API}${path}`, {
      headers: HEADERS,
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    })
    if (response.status === 429) {
      state.rateLimitedAt = now().toISOString()
      await saveState()
      throw new Error("Scryfall returned 429 (rate limited). Not retrying; pausing API requests for 5 minutes.")
    }
    if (!response.ok) throw new Error(`Scryfall ${path} returned HTTP ${response.status}`)
    return response.json()
  }

  const refresh = async () => {
    const bulk = (await apiJson('/bulk-data')) as {
      data?: { type: string; updated_at?: string; jsonl_download_uri?: string }[]
    }
    const entry = bulk.data?.find((d) => d.type === 'default_cards')
    if (!entry?.updated_at || !entry.jsonl_download_uri) {
      throw new Error('The bulk data list has no usable default_cards entry')
    }
    await sleep(API_SPACING_MS)
    const sets = await apiJson('/sets')
    await writeFile(paths.newSets, JSON.stringify(sets))

    if (entry.updated_at === state.sourceUpdatedAt && (await exists(paths.cards))) {
      await readSets(paths.newSets)
      await rename(paths.newSets, paths.sets)
    } else {
      log("Downloading Scryfall's card file…")
      const response = await doFetch(entry.jsonl_download_uri, {
        headers: { ...HEADERS, Accept: '*/*' },
        signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
      })
      if (!response.ok || !response.body) {
        throw new Error(`The card file download returned HTTP ${response.status}`)
      }
      await pipeline(Readable.fromWeb(response.body), createWriteStream(paths.newCards))
      await build(paths.newCards, paths.newSets, entry.updated_at)
      await rename(paths.newCards, paths.cards)
      await rename(paths.newSets, paths.sets)
      state.sourceUpdatedAt = entry.updated_at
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
        `Scryfall rate limited an earlier request. Skipping the check for ${Math.ceil(pausedFor / 1000)} more seconds.`,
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

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = resolve(import.meta.dirname, '..')
  const outcome = await runBuild({
    cacheDir: join(root, 'data-cache'),
    outDir: join(root, 'public', 'data'),
  })
  if (!outcome.ok) process.exitCode = 1
}
