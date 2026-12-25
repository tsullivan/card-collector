import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { FAILED_MS, HOLD_MS, ImageQueue, TIMEOUT_MS } from './imageQueue.ts'
import type { LoadResult } from './imageQueue.ts'

let asked: string[]
let answers: Map<string, (result: LoadResult) => void>
let queue: ImageQueue

const make = () =>
  new ImageQueue({
    load: (url, done) => {
      asked.push(url)
      answers.set(url, done)
    },
  })
const answer = (url: string, result: LoadResult = { ok: true }) => answers.get(url)!(result)
const wait = (ms = 0) => vi.advanceTimersByTimeAsync(ms)

beforeEach(() => {
  vi.useFakeTimers()
  const storage = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => storage.set(k, v),
  })
  asked = []
  answers = new Map()
  queue = make()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('image queue', () => {
  test('starts one a second, once the last has finished', async () => {
    queue.want('a', 'screen')
    queue.want('b', 'screen')
    queue.want('c', 'screen')
    await wait()
    expect(asked).toEqual(['a'])
    answer('a')
    await wait(999)
    expect(asked).toEqual(['a'])
    await wait(1)
    expect(asked).toEqual(['a', 'b'])
    await wait(HOLD_MS - 1)
    expect(asked).toEqual(['a', 'b'])
    await wait(2)
    expect(asked).toEqual(['a', 'b', 'c'])
  })

  test('takes a dialog, then the panel, then the screen, then icons', async () => {
    for (const [url, priority] of [['i', 'icon'], ['s', 'screen'], ['p', 'panel'], ['d', 'dialog']] as const) {
      queue.want(url, priority)
    }
    for (const url of ['d', 'p', 's', 'i']) {
      await wait(1000)
      expect(asked.at(-1)).toBe(url)
      answer(url)
    }
  })

  test('asks once for a shared address, at its highest priority', async () => {
    queue.want('a', 'screen')
    queue.want('b', 'screen')
    queue.want('b', 'panel')
    await wait()
    answer('b')
    await wait(1000)
    answer('a')
    await wait(5000)
    expect(asked).toEqual(['b', 'a'])
  })

  test('has pictures that come with the app ready at once, and never asks for them', async () => {
    const die = '/dice-art/amazons-seer.svg'
    expect(queue.state(die)).toBe('ready')
    queue.want(die, 'panel')
    queue.want('a', 'screen')
    queue.want('/comics-api/cover/1', 'screen')
    await wait()
    expect(asked).toEqual(['a'])
    // One that can't be shown is tried again later, like the rest.
    queue.fail(die)
    expect(queue.state(die)).toBe('failed')
    await wait(FAILED_MS)
    expect(queue.state(die)).toBe('ready')
  })

  test('drops what nothing wants before it starts, and keeps a started one', async () => {
    const releaseA = queue.want('a', 'screen')
    const releaseB = queue.want('b', 'screen')
    await wait()
    releaseA()
    releaseB()
    answer('a')
    await wait(5000)
    expect(asked).toEqual(['a'])
    expect(queue.state('a')).toBe('ready')
  })

  test('remembers what loaded, into the next visit', async () => {
    queue.want('a', 'screen')
    await wait()
    answer('a')
    const next = make()
    expect(next.state('a')).toBe('ready')
    next.want('a', 'panel')
    await wait(5000)
    expect(asked).toEqual(['a'])
  })

  test('gives up after a while, and retries on a pick or later', async () => {
    queue.want('a', 'screen')
    await wait(TIMEOUT_MS)
    expect(queue.state('a')).toBe('failed')
    queue.want('a', 'screen')
    await wait(2000)
    expect(asked).toEqual(['a'])
    queue.want('a', 'panel')
    await wait()
    expect(asked).toEqual(['a', 'a'])
    answer('a', { ok: false })
    await wait(FAILED_MS)
    expect(asked).toEqual(['a', 'a', 'a'])
  })

  test('pauses a server that says to slow down, and no other', async () => {
    queue.want('/covers/1', 'screen')
    queue.want('/covers/2', 'screen')
    queue.want('https://elsewhere/x', 'screen')
    await wait()
    answer('/covers/1', { ok: false, retryAfter: 60 })
    expect(queue.state('/covers/2')).toBe('paused')
    await wait(1000)
    expect(asked).toEqual(['/covers/1', 'https://elsewhere/x'])
    answer('https://elsewhere/x')
    await wait(59_001)
    expect(asked.at(-1)).toBe('/covers/1')
  })
})
