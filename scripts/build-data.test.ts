import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { rawCard, rawSets } from '../src/games/mtg/fixtures.ts'
import { source } from '../src/games/mtg/source.ts'
import { rawGroup, rawPrice, rawProduct } from '../src/games/pokemon/fixtures.ts'
import { source as dice } from '../src/games/dragondice/source.ts'
import { source as pokemon } from '../src/games/pokemon/source.ts'
import { runBuild } from './build-data.ts'

const lines = (cards: number, tokens: number) =>
  [
    ...Array.from({ length: cards }, (_, i) => rawCard({ id: `c${i}` })),
    ...Array.from({ length: tokens }, (_, i) =>
      rawCard({ id: `t${i}`, layout: 'token', set: 'tm10' }),
    ),
  ]
    .map((c) => JSON.stringify(c))
    .join('\n') + '\n'

let dir: string
let clock: Date
let updatedAt: string
let file: Buffer
let apiStatus: number
let calls: string[]

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'build-data-'))
  clock = new Date(2026, 10, 28, 9)
  updatedAt = 'v1'
  file = gzipSync(lines(10, 10))
  apiStatus = 200
  calls = []
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const fakeFetch = (async (input: unknown) => {
  const url = String(input)
  calls.push(url)
  if (url.endsWith('/bulk-data')) {
    return Response.json(
      { data: [{ type: 'default_cards', updated_at: updatedAt, jsonl_download_uri: 'https://data/file' }] },
      { status: apiStatus },
    )
  }
  if (url.endsWith('/sets')) return Response.json({ data: rawSets })
  return new Response(new Uint8Array(file))
}) as typeof fetch

const build = () =>
  runBuild({
    source,
    cacheDir: join(dir, 'cache'),
    outDir: join(dir, 'out'),
    fetch: fakeFetch,
    now: () => clock,
    sleep: async () => {},
    log: () => {},
    warn: () => {},
  })
const index = () => readFileSync(join(dir, 'out/index.json'), 'utf8')
const later = (hours: number) => (clock = new Date(clock.getTime() + hours * 3_600_000))

describe('build script', () => {
  test('first run downloads and builds; a recent check uses no network', async () => {
    expect(await build()).toMatchObject({ ok: true, built: true, downloaded: true, counts: { cards: 10, tokens: 10 } })
    expect(existsSync(join(dir, 'out/status.json'))).toBe(true)
    calls = []
    later(1)
    expect(await build()).toMatchObject({ ok: true, built: false })
    expect(calls).toEqual([])
  })

  test('an unchanged updated_at skips the download', async () => {
    await build()
    calls = []
    later(25)
    expect(await build()).toMatchObject({ downloaded: false, built: true, warnings: [] })
    expect(calls.map((c) => c.split('/').pop())).toEqual(['bulk-data', 'sets'])
  })

  test('a new local date rebuilds from cache', async () => {
    clock = new Date(2026, 10, 28, 23, 30)
    await build()
    calls = []
    later(1)
    expect(await build()).toMatchObject({ built: true, downloaded: false })
    expect(calls).toEqual([])
  })

  test('a new schema version, or a missing index, rebuilds from cache', async () => {
    await build()
    const statePath = join(dir, 'cache/state.json')
    const { writeFileSync } = await import('node:fs')
    const state = JSON.parse(readFileSync(statePath, 'utf8'))
    writeFileSync(statePath, JSON.stringify({ ...state, builtSchemaVersion: 0 }))
    calls = []
    expect(await build()).toMatchObject({ built: true })
    rmSync(join(dir, 'out/index.json'))
    expect(await build()).toMatchObject({ built: true })
    expect(calls).toEqual([])
  })

  test.each([
    ['a truncated file', () => gzipSync(lines(10, 10)).subarray(0, 60)],
    ['a bad line', () => gzipSync(lines(10, 10) + '{nope\n')],
    ['a large drop in records', () => gzipSync(lines(10, 8))],
    ['no tokens', () => gzipSync(lines(10, 0))],
  ])('%s keeps the old index and cache', async (_label, bad) => {
    await build()
    const before = index()
    const cache = readFileSync(join(dir, 'cache/default_cards.jsonl.gz'))
    later(25)
    updatedAt = 'v2'
    file = bad()
    const outcome = await build()
    expect(outcome.ok).toBe(true)
    expect(outcome.warnings.length).toBeGreaterThan(0)
    expect(outcome.downloaded).toBe(false)
    // Rebuilt from the old cached file, because the date changed.
    expect(JSON.parse(index()).printings).toEqual(JSON.parse(before).printings)
    expect(readFileSync(join(dir, 'cache/default_cards.jsonl.gz'))).toEqual(cache)
    expect(existsSync(join(dir, 'cache/default_cards.jsonl.gz.tmp'))).toBe(false)
  })

  test('a failure with no old index is an error', async () => {
    file = gzipSync('{nope\n')
    expect((await build()).ok).toBe(false)
    expect(existsSync(join(dir, 'out/index.json'))).toBe(false)
  })

  test("a 429 isn't retried and pauses API requests for 5 minutes", async () => {
    apiStatus = 429
    expect((await build()).ok).toBe(false)
    expect(calls).toHaveLength(1)
    calls = []
    apiStatus = 200
    later(4 / 60)
    await build()
    expect(calls).toEqual([])
    later(2 / 60)
    expect((await build()).ok).toBe(true)
    expect(calls.length).toBeGreaterThan(0)
  })
})

describe('a source with a request per set', () => {
  /** The second set's group ID. Its prices fail while `failures` lasts. */
  let second: number
  let failures: number
  let status: number

  const tcgcsv = (async (input: unknown) => {
    const url = String(input)
    calls.push(url)
    if (url.endsWith('/last-updated.txt')) return new Response('2026-11-28T20:00:00+0000\n')
    if (url.endsWith('/groups')) {
      const groups = [rawGroup(), rawGroup({ groupId: second, name: 'SV: Black Bolt', abbreviation: 'BLK' })]
      return Response.json({ success: true, results: groups })
    }
    if (url.endsWith(`/${second}/prices`) && failures-- > 0) return new Response('', { status })
    const id = url.includes(`/${second}/`) ? 2 : 1
    return Response.json({ success: true, results: url.endsWith('/products') ? [rawProduct(id)] : [rawPrice(id)] })
  }) as typeof fetch

  const buildPokemon = () =>
    runBuild({
      source: pokemon,
      cacheDir: join(dir, 'cache'),
      outDir: join(dir, 'out'),
      fetch: tcgcsv,
      now: () => clock,
      sleep: async () => {},
      log: () => {},
      warn: () => {},
    })

  beforeEach(() => {
    second = 24000
    failures = 0
    status = 503
  })

  test('downloads every set into one card file', async () => {
    expect(await buildPokemon()).toMatchObject({ ok: true, downloaded: true, counts: { cards: 2 } })
    expect(calls).toHaveLength(6)
    expect(JSON.parse(index())).toMatchObject({
      sourceUpdatedAt: '2026-11-28T20:00:00.000Z',
      sets: [{ code: 'mew' }, { code: 'blk' }],
      printings: [{ id: '1', set: 'mew' }, { id: '2', set: 'blk' }],
    })
  })

  test('tries a failed request once more', async () => {
    failures = 1
    expect(await buildPokemon()).toMatchObject({ ok: true, downloaded: true, warnings: [] })
  })

  test('tries again for a set whose ID has 429 in it, as that isn’t a rate limit', async () => {
    second = 1429
    failures = 1
    expect(await buildPokemon()).toMatchObject({ ok: true, downloaded: true, warnings: [] })
  })

  test('keeps the old index when a set keeps failing, and doesn’t retry a rate limit', async () => {
    await buildPokemon()
    const before = index()
    calls = []
    later(25)
    // Unchanged data isn't downloaded again.
    expect(await buildPokemon()).toMatchObject({ downloaded: false, warnings: [] })
    expect(calls).toHaveLength(2)

    rmSync(join(dir, 'cache'), { recursive: true })
    failures = 9
    status = 429
    calls = []
    later(25)
    const outcome = await buildPokemon()
    expect(outcome.warnings[0]).toContain('429')
    expect(calls.filter((c) => c.endsWith('/24000/prices'))).toHaveLength(1)
    expect(JSON.parse(index()).printings).toEqual(JSON.parse(before).printings)
  })
})

describe('Dragon Dice', () => {
  test('is built from the file in the project, with no network and no wait for a new day', async () => {
    const out = join(dir, 'out')
    const options = {
      source: { ...dice },
      cacheDir: join(dir, 'cache'),
      outDir: out,
      fetch: (async () => {
        throw new Error('It went online')
      }) as typeof fetch,
      now: () => clock,
      log: () => {},
      warn: () => {},
    }
    expect(await runBuild(options)).toMatchObject({ ok: true, built: true, warnings: [], counts: { units: 383, dragons: 44, terrains: 76, items: 105 } })
    // The page warns of data that hasn't been checked lately, which means nothing here.
    expect(existsSync(join(out, 'status.json'))).toBe(false)

    // A changed catalogue shows at once.
    later(1)
    options.source = { ...dice, readCards: async (...args) => (await dice.readCards(...args)).map((p) => ({ ...p, name: `New ${p.name}` })) }
    expect(await runBuild(options)).toMatchObject({ ok: true, warnings: [] })
    expect(index()).toContain('"New Fighter"')
  })
})
