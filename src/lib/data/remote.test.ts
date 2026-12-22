import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { printing } from '../../test/fixtures.ts'
import { cardDataFrom } from './load.ts'
import type { CardData } from './load.ts'
import { createRemote, SEARCH_DELAY_MS, SERIES_PER_ASK } from './remote.ts'
import type { Printing, SetInfo } from './types.ts'

const set = (code: string): SetInfo => ({ code, name: `Series ${code}`, type: 'series' })
const comic = (id: string, code: string, name: string): Printing => ({ ...printing(code, id, name), id })

const base = cardDataFrom([comic('1', 's1', 'Alpha')], [set('s1')], '2026-12-15T00:00:00Z')

let urls: string[]
let answers: Record<string, Response | (() => Response)>
let seen: CardData[]
let errors: string[]

beforeEach(() => {
  vi.useFakeTimers()
  urls = []
  answers = {}
  seen = []
  errors = []
})
afterEach(() => vi.useRealTimers())

const slice = (sets: SetInfo[], printings: Printing[]) => new Response(JSON.stringify({ sets, printings }))

function remote() {
  return createRemote(base, {
    api: '/comics-api',
    onData: (data) => seen.push(data),
    onError: (message) => errors.push(message),
    doFetch: (async (url: string) => {
      urls.push(url)
      const answer = answers[url] ?? slice([], [])
      return typeof answer === 'function' ? answer() : answer.clone()
    }) as typeof fetch,
  })
}

describe('search', () => {
  it('waits for the typing to pause, then asks once', async () => {
    answers['/comics-api/search?q=beta'] = slice([set('s2')], [comic('2', 's2', 'Beta')])
    const r = remote()
    r.search('b')
    r.search('be')
    r.search('Beta')
    await vi.advanceTimersByTimeAsync(SEARCH_DELAY_MS - 1)
    expect(urls).toEqual([])
    await vi.advanceTimersByTimeAsync(1)
    expect(urls).toEqual(['/comics-api/search?q=beta'])
    expect(seen).toHaveLength(1)
    expect(seen[0]!.sets.has('s1')).toBe(true)
    expect(seen[0]!.sets.has('s2')).toBe(true)
    expect(seen[0]!.names.map((n) => n.name).sort()).toEqual(['Alpha', 'Beta'])
  })

  it('does not ask again for words it has asked, however they are spaced or cased', async () => {
    const r = remote()
    r.search('fantastic  four')
    await vi.advanceTimersByTimeAsync(SEARCH_DELAY_MS)
    r.search('Fantastic Four ')
    await vi.advanceTimersByTimeAsync(SEARCH_DELAY_MS)
    expect(urls).toHaveLength(1)
  })

  it('does not ask for one letter, and sends no new data when nothing is new', async () => {
    const r = remote()
    r.search('f')
    r.search('  ')
    await vi.advanceTimersByTimeAsync(SEARCH_DELAY_MS)
    expect(urls).toEqual([])
    answers['/comics-api/search?q=alpha'] = slice([set('s1')], [comic('1', 's1', 'Alpha')])
    r.search('alpha')
    await vi.advanceTimersByTimeAsync(SEARCH_DELAY_MS)
    expect(urls).toHaveLength(1)
    expect(seen).toEqual([])
  })

  it('says why when the helper cannot answer', async () => {
    answers['/comics-api/search?q=gamma'] = () => new Response(JSON.stringify({ error: 'No Grand Comics Database file.' }), { status: 503 })
    const r = remote()
    r.search('gamma')
    await vi.advanceTimersByTimeAsync(SEARCH_DELAY_MS)
    expect(errors).toEqual(['Couldn’t look up more cards: No Grand Comics Database file.'])
  })
})

describe('a search that failed', () => {
  it('is made again when the words are typed again', async () => {
    answers['/comics-api/search?q=gamma'] = () => new Response('', { status: 500 })
    const r = remote()
    r.search('gamma')
    await vi.advanceTimersByTimeAsync(SEARCH_DELAY_MS)
    answers['/comics-api/search?q=gamma'] = slice([set('s9')], [comic('9', 's9', 'Gamma')])
    r.search('gamma')
    await vi.advanceTimersByTimeAsync(SEARCH_DELAY_MS)
    expect(urls).toHaveLength(2)
    expect(seen).toHaveLength(1)
  })
})

describe('series', () => {
  it('asks for a big deck in groups the helper can answer', async () => {
    const codes = Array.from({ length: SERIES_PER_ASK * 2 + 5 }, (_, i) => `s${1000 + i}`)
    remote().series(codes)
    await vi.advanceTimersByTimeAsync(0)
    expect(urls).toHaveLength(3)
    const asked = urls.map((u) => decodeURIComponent(u.split('codes=')[1]!).split(','))
    expect(asked.map((g) => g.length)).toEqual([SERIES_PER_ASK, SERIES_PER_ASK, 5])
    expect(asked.flat()).toEqual(codes)
  })

  it('asks for the series it does not have, once', async () => {
    answers['/comics-api/series?codes=s2%2Cs3'] = slice([set('s2'), set('s3')], [comic('2', 's2', 'Beta'), comic('3', 's3', 'Gamma')])
    const r = remote()
    r.series(['s1', 's2', 's3', 's2'])
    await vi.advanceTimersByTimeAsync(0)
    expect(urls).toEqual(['/comics-api/series?codes=s2%2Cs3'])
    expect(seen).toHaveLength(1)
    r.series(['s3', 's1'])
    await vi.advanceTimersByTimeAsync(0)
    expect(urls).toHaveLength(1)
  })

  it('asks again after a failure', async () => {
    answers['/comics-api/series?codes=s2'] = () => new Response('', { status: 500 })
    const r = remote()
    r.series(['s2'])
    await vi.advanceTimersByTimeAsync(0)
    expect(errors).toHaveLength(1)
    answers['/comics-api/series?codes=s2'] = slice([set('s2')], [comic('2', 's2', 'Beta')])
    r.series(['s2'])
    await vi.advanceTimersByTimeAsync(0)
    expect(urls).toHaveLength(2)
    expect(seen).toHaveLength(1)
  })
})
