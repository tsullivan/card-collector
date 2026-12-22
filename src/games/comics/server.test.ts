import { mkdtemp, readFile, readdir, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { createCoverService, createSliceService } from './server.ts'

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])
const COVER = 'https://files1.comics.org/img/gcd/covers_by_id/1786/w400/1786192.jpg?verify=abc'

let dir: string
let calls: { url: string; init?: RequestInit }[]
let issue: Response | (() => Response)

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'covers-'))
  calls = []
  issue = new Response(JSON.stringify({ cover_url: COVER }), { status: 200 })
})
afterEach(() => rm(dir, { recursive: true, force: true }))

function service(extra: Partial<Parameters<typeof createCoverService>[0]> = {}) {
  let clock = 1_000_000
  return createCoverService({
    dir,
    now: () => clock,
    sleep: async (ms) => void (clock += ms),
    fetch: (async (url: string, init?: RequestInit) => {
      calls.push({ url, init })
      if (url.endsWith('/auth/token/')) return new Response(JSON.stringify({ token: 't0ken' }))
      if (url.includes('/api/v2/issues/')) return typeof issue === 'function' ? issue() : issue.clone()
      return new Response(JPEG, { headers: { 'Content-Type': 'image/jpeg' } })
    }) as typeof fetch,
    ...extra,
  })
}

describe('a cover', () => {
  test('is looked up, fetched and kept on disk', async () => {
    const reply = await service()('2763388')
    expect(reply.status).toBe(200)
    expect(reply.type).toBe('image/jpeg')
    expect([...reply.body!]).toEqual([...JPEG])
    expect(calls.map((c) => c.url)).toEqual(['https://www.comics.org/api/v2/issues/2763388/', COVER])
    expect([...(await readFile(join(dir, '2763388.jpg')))]).toEqual([...JPEG])
  })

  test('comes from disk the second time, with no lookup', async () => {
    const s = service()
    await s('2763388')
    calls.length = 0
    expect((await s('2763388')).status).toBe(200)
    expect(calls).toEqual([])
  })

  test('is looked up once when asked for twice at the same time', async () => {
    const s = service()
    const both = await Promise.all([s('5'), s('5')])
    expect(both.map((r) => r.status)).toEqual([200, 200])
    expect(calls.filter((c) => c.url.includes('/issues/'))).toHaveLength(1)
  })

  test('is never looked up for an id that is not a number', async () => {
    for (const id of ['', 'abc', '../x', '12/../3', '1234567890']) expect((await service()(id)).status).toBe(400)
    expect(calls).toEqual([])
  })
})

describe('without a cover', () => {
  test('an empty address is remembered, so it is not asked again', async () => {
    issue = new Response(JSON.stringify({ cover_url: '' }))
    const s = service()
    expect((await s('7')).status).toBe(404)
    calls.length = 0
    expect((await s('7')).status).toBe(404)
    expect(calls).toEqual([])
    expect(await readdir(dir)).toEqual(['7.none'])
  })

  test('is asked for again a day later, as covers are added to GCD over time', async () => {
    issue = new Response(JSON.stringify({ cover_url: '' }))
    const first = service({ now: Date.now })
    expect((await first('6')).status).toBe(404)
    const marker = join(dir, '6.none')
    // Fresh: believed.
    calls.length = 0
    expect((await service({ now: Date.now })('6')).status).toBe(404)
    expect(calls).toEqual([])
    // A day and an hour old: asked again, and now it has a cover.
    const old = new Date(Date.now() - 25 * 60 * 60 * 1000)
    await utimes(marker, old, old)
    issue = new Response(JSON.stringify({ cover_url: COVER }))
    expect((await service({ now: Date.now })('6')).status).toBe(200)
    expect(calls.some((c) => c.url.includes('/issues/6/'))).toBe(true)
  })

  test('an address that is not on comics.org is never fetched', async () => {
    issue = new Response(JSON.stringify({ cover_url: 'https://evil.example/img/a.jpg' }))
    expect((await service()('8')).status).toBe(404)
    expect(calls.map((c) => c.url)).toEqual(['https://www.comics.org/api/v2/issues/8/'])
  })

  test('an issue GCD does not have is remembered', async () => {
    issue = new Response('', { status: 404 })
    expect((await service()('9')).status).toBe(404)
    expect(await readdir(dir)).toEqual(['9.none'])
  })
})

describe('when GCD says too many', () => {
  test('covers wait, and nothing is asked until then', async () => {
    issue = () => new Response('', { status: 429, headers: { 'Retry-After': '120' } })
    const s = service()
    expect(await s('10')).toEqual({ status: 503, retryAfter: 120 })
    calls.length = 0
    const again = await s('11')
    expect(again.status).toBe(503)
    expect(again.retryAfter).toBeGreaterThan(0)
    expect(calls).toEqual([])
    expect(await readdir(dir)).toEqual([])
  })

  test('with no time given, waits ten minutes', async () => {
    issue = () => new Response('', { status: 429 })
    expect((await service()('12')).retryAfter).toBe(600)
  })
})

describe('with an account', () => {
  test('signs in once and sends the token with each lookup', async () => {
    const s = service({ username: 'someone', password: 'secret' })
    await s('20')
    await s('21')
    const logins = calls.filter((c) => c.url.endsWith('/auth/token/'))
    expect(logins).toHaveLength(1)
    expect(JSON.parse(String(logins[0]!.init!.body))).toEqual({ username: 'someone', password: 'secret' })
    const lookups = calls.filter((c) => c.url.includes('/issues/'))
    expect(lookups.map((c) => (c.init!.headers as Record<string, string>).Authorization)).toEqual(['Token t0ken', 'Token t0ken'])
  })

  test('never sends the account with the picture request', async () => {
    await service({ username: 'someone', password: 'secret' })('22')
    const picture = calls.find((c) => c.url === COVER)!
    expect(JSON.stringify(picture.init)).not.toMatch(/secret|t0ken|Authorization/)
  })

  test('goes on without the account when GCD refuses the sign-in, and says so once', async () => {
    const warnings: string[] = []
    const warn = console.warn
    console.warn = (line: string) => void warnings.push(line)
    try {
      const s = service({
        username: 'someone',
        password: 'wrong',
        fetch: (async (url: string, init?: RequestInit) => {
          calls.push({ url, init })
          if (url.endsWith('/auth/token/')) return new Response('', { status: 401 })
          if (url.includes('/issues/')) return new Response(JSON.stringify({ cover_url: COVER }))
          return new Response(JPEG)
        }) as typeof fetch,
      })
      expect((await s('23')).status).toBe(200)
      expect((await s('24')).status).toBe(200)
      expect(calls.filter((c) => c.url.endsWith('/auth/token/'))).toHaveLength(1)
      const lookup = calls.find((c) => c.url.includes('/issues/'))!
      expect(JSON.stringify(lookup.init)).not.toMatch(/Authorization/)
      expect(warnings).toHaveLength(1)
      expect(warnings[0]).toMatch(/refused the sign-in \(HTTP 401\)/)
      expect(warnings[0]).not.toMatch(/wrong|someone/)
    } finally {
      console.warn = warn
    }
  })

  test('goes without the account while GCD limits sign-ins, and tries again after', async () => {
    const warn = console.warn
    console.warn = () => {}
    try {
      let signIns = 0
      let clock = 1_000_000
      const s = service({
        username: 'someone',
        password: 'secret',
        now: () => clock,
        fetch: (async (url: string, init?: RequestInit) => {
          calls.push({ url, init })
          if (url.endsWith('/auth/token/')) {
            signIns++
            return new Response('{"detail":"Request was throttled. Expected available in 3181 seconds."}', { status: 429 })
          }
          return url.includes('/issues/') ? new Response(JSON.stringify({ cover_url: COVER })) : new Response(JPEG)
        }) as typeof fetch,
      })
      expect((await s('25')).status).toBe(200)
      expect((await s('26')).status).toBe(200)
      expect(signIns).toBe(1)
      expect(JSON.stringify(calls.filter((c) => c.url.includes('/issues/')).map((c) => c.init))).not.toMatch(/Authorization/)
      clock += 3_182_000
      await s('28')
      expect(signIns).toBe(2)
    } finally {
      console.warn = warn
    }
  })

  test('keeps the token for the next time the server starts', async () => {
    const tokenFile = join(dir, 'token')
    await service({ username: 'someone', password: 'secret', tokenFile })('29')
    expect((await readFile(tokenFile, 'utf8')).trim()).toBe('t0ken')
    calls.length = 0
    await service({ username: 'someone', password: 'secret', tokenFile })('40')
    expect(calls.some((c) => c.url.endsWith('/auth/token/'))).toBe(false)
    expect((calls.find((c) => c.url.includes('/issues/'))!.init!.headers as Record<string, string>).Authorization).toBe('Token t0ken')
  })

  test('signs in again, once, when the kept token no longer works', async () => {
    const tokenFile = join(dir, 'token')
    await writeFile(tokenFile, 'old')
    let first = true
    const s = service({
      username: 'someone',
      password: 'secret',
      tokenFile,
      fetch: (async (url: string, init?: RequestInit) => {
        calls.push({ url, init })
        if (url.endsWith('/auth/token/')) return new Response('{"token":"fresh"}')
        if (url.includes('/issues/')) {
          const sent = (init!.headers as Record<string, string>).Authorization
          if (sent === 'Token old' && first) {
            first = false
            return new Response('', { status: 401 })
          }
          return new Response(JSON.stringify({ cover_url: COVER }))
        }
        return new Response(JPEG)
      }) as typeof fetch,
    })
    expect((await s('41')).status).toBe(200)
    expect(calls.filter((c) => c.url.endsWith('/auth/token/'))).toHaveLength(1)
    expect((await readFile(tokenFile, 'utf8')).trim()).toBe('fresh')
  })

  test('says which step failed when a lookup or a picture is refused', async () => {
    const warnings: string[] = []
    const warn = console.warn
    console.warn = (line: string) => void warnings.push(line)
    try {
      issue = new Response('', { status: 500 })
      expect((await service()('50')).status).toBe(502)
      issue = new Response(JSON.stringify({ cover_url: COVER }))
      const s = service({
        fetch: (async (url: string) =>
          url.includes('/issues/') ? new Response(JSON.stringify({ cover_url: COVER })) : new Response('', { status: 403 })) as typeof fetch,
      })
      expect((await s('51')).status).toBe(502)
      expect(warnings).toEqual(['comics: GCD answered HTTP 500 for issue 50', 'comics: the picture for issue 51 answered HTTP 403'])
    } finally {
      console.warn = warn
    }
  })
})

describe('what is served as a cover', () => {
  const picture = (response: Response) =>
    service({
      fetch: (async (url: string) => (url.includes('/issues/') ? new Response(JSON.stringify({ cover_url: COVER })) : response)) as typeof fetch,
    })

  test('is refused when it is not a picture, and not kept', async () => {
    const warn = console.warn
    console.warn = () => {}
    try {
      const reply = await picture(new Response('<script>alert(1)</script>', { headers: { 'Content-Type': 'text/html' } }))('60')
      expect(reply.status).toBe(502)
      expect(await readdir(dir)).toEqual([])
    } finally {
      console.warn = warn
    }
  })

  test('is refused when it is far too big, by its length or its bytes', async () => {
    const warn = console.warn
    console.warn = () => {}
    try {
      const told = await picture(new Response(JPEG, { headers: { 'Content-Type': 'image/jpeg', 'Content-Length': String(50 * 1024 * 1024) } }))('61')
      expect(told.status).toBe(502)
      const big = new Uint8Array(11 * 1024 * 1024)
      const sent = await picture(new Response(big, { headers: { 'Content-Type': 'image/jpeg' } }))('62')
      expect(sent.status).toBe(502)
      expect(await readdir(dir)).toEqual([])
    } finally {
      console.warn = warn
    }
  })

  test('is served with its own picture type', async () => {
    const reply = await picture(new Response(JPEG, { headers: { 'Content-Type': 'image/png' } }))('63')
    expect(reply).toMatchObject({ status: 200, type: 'image/png' })
  })
})

test('lookups are spaced out', async () => {
  const waits: number[] = []
  let clock = 5_000_000
  const s = createCoverService({
    dir,
    now: () => clock,
    sleep: async (ms) => void (waits.push(ms), (clock += ms)),
    fetch: (async (url: string) =>
      url.includes('/issues/') ? new Response(JSON.stringify({ cover_url: COVER })) : new Response(JPEG)) as typeof fetch,
  })
  await Promise.all([s('30'), s('31'), s('32')])
  expect(waits.length).toBeGreaterThanOrEqual(2)
  expect(waits.every((ms) => ms > 0 && ms <= 1100)).toBe(true)
})

describe('the search service', () => {
  const env = { GCD_DATABASE: join(tmpdir(), 'no-such-gcd-file.db') }

  test('says what is missing when there is no database', async () => {
    const slices = createSliceService(env)
    const reply = await slices.search('fantastic four')
    expect(reply.status).toBe(503)
    expect('error' in reply && reply.error).toMatch(/Could not open/)
    expect((await slices.byCodes(['s1'])).status).toBe(503)
  })

  test('details need an issue number and the database', async () => {
    const slices = createSliceService(env)
    expect((await slices.details('abc')).status).toBe(400)
    expect((await slices.details('44451')).status).toBe(503)
  })

  test('wants at least two letters', async () => {
    expect((await createSliceService(env).search(' a ')).status).toBe(400)
  })
})
