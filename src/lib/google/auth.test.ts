import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { EXPIRY_MARGIN_MS, GoogleAuth, SCOPES } from './auth.ts'
import type { GisApi } from './auth.ts'

beforeEach(() => vi.useFakeTimers({ now: new Date('2026-12-01T10:00:00Z') }))
afterEach(() => vi.useRealTimers())

type Callback = (response: Record<string, unknown>) => void
type ErrorCallback = (error: { type?: string; message?: string }) => void

function fakeGoogle(options: { email?: string | null; emails?: string[] } = {}) {
  const calls: { prompt?: string; login_hint?: string }[] = []
  let callback: Callback = () => {}
  let errorCallback: ErrorCallback = () => {}
  let config: Record<string, unknown> = {}
  const gis: GisApi = {
    initTokenClient(c) {
      config = c
      callback = c.callback as Callback
      errorCallback = c.error_callback as ErrorCallback
      return { requestAccessToken: (overrides) => void calls.push(overrides ?? {}) }
    },
  }
  const userinfo = vi.fn(async (_url: string, init?: RequestInit) => {
    const headers = (init?.headers ?? {}) as Record<string, string>
    expect(headers.Authorization).toMatch(/^Bearer /)
    if (options.email === null) return new Response('no', { status: 500 })
    const email = options.emails?.shift() ?? options.email ?? 'tim@example.com'
    return new Response(JSON.stringify({ email }))
  })
  const auth = new GoogleAuth({
    clientId: 'client-1',
    loadGis: async () => gis,
    fetch: userinfo as unknown as typeof fetch,
  })
  return {
    auth,
    calls,
    userinfo,
    config: () => config,
    token: (extra: Record<string, unknown> = {}) =>
      callback({ access_token: 'tok-1', expires_in: 3600, ...extra }),
    fail: (error: { type?: string; message?: string }) => errorCallback(error),
    respond: (response: Record<string, unknown>) => callback(response),
  }
}

async function ready(g: ReturnType<typeof fakeGoogle>) {
  await g.auth.preload()
  return g
}

describe('sign-in', () => {
  test('asks only for files this app opens, plus the account email', async () => {
    const g = await ready(fakeGoogle())
    expect(g.config()).toMatchObject({ client_id: 'client-1', scope: SCOPES })
    expect(SCOPES.split(' ')).toEqual(['https://www.googleapis.com/auth/drive.file', 'openid', 'email'])
  })

  test('requests a token inside the click once loaded, and reports signing in', async () => {
    const g = await ready(fakeGoogle())
    g.auth.signIn()
    // Synchronous: no waiting between the click and Google's window.
    expect(g.calls).toEqual([{ prompt: '' }])
    expect(g.auth.getSnapshot().status).toBe('signing_in')
  })

  test('loads Google first if that hasn’t happened yet', async () => {
    const g = fakeGoogle()
    g.auth.signIn()
    expect(g.calls).toEqual([])
    await vi.advanceTimersByTimeAsync(0)
    expect(g.calls).toEqual([{ prompt: '' }])
  })

  test('a token signs in, can be used, and the account is named', async () => {
    const g = await ready(fakeGoogle())
    g.auth.signIn()
    g.token()
    await vi.advanceTimersByTimeAsync(0)
    expect(g.auth.getSnapshot()).toMatchObject({
      status: 'signed_in',
      email: 'tim@example.com',
      everSignedIn: true,
      error: null,
      expiresAt: Date.now() + 3600_000,
    })
    expect(g.auth.getToken()).toBe('tok-1')
  })

  test('the app works without the email if it can’t be fetched', async () => {
    const g = await ready(fakeGoogle({ email: null }))
    g.token()
    await vi.advanceTimersByTimeAsync(0)
    expect(g.auth.getSnapshot()).toMatchObject({ status: 'signed_in', email: null })
  })

  test('expires a minute early, and the status follows', async () => {
    const g = await ready(fakeGoogle())
    g.token()
    await vi.advanceTimersByTimeAsync(3600_000 - EXPIRY_MARGIN_MS - 1000)
    expect(g.auth.getSnapshot().status).toBe('signed_in')
    expect(g.auth.getToken()).toBe('tok-1')
    await vi.advanceTimersByTimeAsync(1000)
    expect(g.auth.getSnapshot().status).toBe('expired')
    expect(g.auth.getToken()).toBeNull()
    expect(g.auth.getSnapshot().everSignedIn).toBe(true)
  })

  test('reconnecting reuses the account and skips the account chooser', async () => {
    const g = await ready(fakeGoogle())
    g.token()
    await vi.advanceTimersByTimeAsync(3600_000)
    g.auth.signIn()
    expect(g.calls.at(-1)).toEqual({ prompt: '', login_hint: 'tim@example.com' })
    g.token({ access_token: 'tok-2' })
    expect(g.auth.getToken()).toBe('tok-2')
    expect(g.auth.getSnapshot().status).toBe('signed_in')
  })

  test('switching account asks which account', async () => {
    const g = await ready(fakeGoogle())
    g.token()
    await vi.advanceTimersByTimeAsync(0)
    g.auth.signIn({ switchAccount: true })
    expect(g.calls.at(-1)).toEqual({ prompt: 'select_account' })
  })

  test('a switch forgets the old account at once, and counts the switch', async () => {
    const g = await ready(fakeGoogle({ emails: ['tim@example.com', 'henry@example.com'] }))
    g.token()
    await vi.advanceTimersByTimeAsync(0)
    expect(g.auth.getSnapshot()).toMatchObject({ email: 'tim@example.com', switches: 0 })
    g.auth.signIn({ switchAccount: true })
    g.token({ access_token: 'tok-2' })
    // Not named until Google says who it is, so Reconnect can't ask for the old account.
    expect(g.auth.getSnapshot()).toMatchObject({ status: 'signed_in', email: null, switches: 1 })
    await vi.advanceTimersByTimeAsync(0)
    expect(g.auth.getSnapshot().email).toBe('henry@example.com')
  })

  test('a switch that fails keeps the account, and the next sign-in is no switch', async () => {
    const g = await ready(fakeGoogle())
    g.token()
    await vi.advanceTimersByTimeAsync(0)
    g.auth.signIn({ switchAccount: true })
    g.fail({ type: 'popup_closed' })
    expect(g.auth.getSnapshot()).toMatchObject({ email: 'tim@example.com', switches: 0 })
    g.auth.signIn()
    g.token({ access_token: 'tok-2' })
    expect(g.auth.getSnapshot()).toMatchObject({ email: 'tim@example.com', switches: 0 })
  })

  test('a sign-in without access to Drive files is refused', async () => {
    const g = await ready(fakeGoogle())
    g.auth.signIn()
    g.token({ scope: 'openid email https://www.googleapis.com/auth/userinfo.email' })
    expect(g.auth.getToken()).toBeNull()
    expect(g.auth.getSnapshot()).toMatchObject({ status: 'signed_out', error: expect.stringContaining('Google Drive') })
    g.auth.signIn()
    g.token({ scope: `${SCOPES.split(' ')[0]} openid email` })
    expect(g.auth.getToken()).toBe('tok-1')
  })

  test('a closed or blocked window explains itself, and keeps the earlier state', async () => {
    const g = await ready(fakeGoogle())
    g.auth.signIn()
    g.fail({ type: 'popup_closed' })
    expect(g.auth.getSnapshot()).toMatchObject({ status: 'signed_out', error: expect.stringContaining('closed') })
    g.auth.signIn()
    g.fail({ type: 'popup_failed_to_open' })
    expect(g.auth.getSnapshot().error).toContain('blocked')

    g.token()
    await vi.advanceTimersByTimeAsync(3600_000)
    g.auth.signIn()
    g.fail({ type: 'popup_closed' })
    // Signed in before, so it's still a reconnect, not a first sign-in.
    expect(g.auth.getSnapshot().status).toBe('expired')
  })

  test('a refusal from Google is reported', async () => {
    const g = await ready(fakeGoogle())
    g.auth.signIn()
    g.respond({ error: 'access_denied' })
    expect(g.auth.getSnapshot()).toMatchObject({ status: 'signed_out', error: expect.stringContaining('access') })
    g.respond({ access_token: 'x', error: 'invalid_request', error_description: 'Bad thing' })
    expect(g.auth.getSnapshot().error).toBe('Bad thing')
    expect(g.auth.getToken()).toBeNull()
  })

  test('a token that Google refused is dropped, and the state says expired', async () => {
    const g = await ready(fakeGoogle())
    g.token()
    g.auth.invalidate()
    expect(g.auth.getToken()).toBeNull()
    expect(g.auth.getSnapshot()).toMatchObject({ status: 'expired', expiresAt: null })
    // Nothing to invalidate the second time.
    const seen = g.auth.getSnapshot()
    g.auth.invalidate()
    expect(g.auth.getSnapshot()).toBe(seen)
  })

  test('signing out forgets the token and starts over, without revoking access', async () => {
    const g = await ready(fakeGoogle())
    g.token()
    await vi.advanceTimersByTimeAsync(0)
    g.auth.signOut()
    // Revoking would also take away access to every sheet chosen so far.
    expect(g.userinfo).toHaveBeenCalledTimes(1)
    expect(g.auth.getSnapshot()).toEqual({
      status: 'signed_out', email: null, expiresAt: null, error: null, everSignedIn: false, switches: 0,
    })
    expect(g.auth.getToken()).toBeNull()
    // The old timer can't change a signed-out state.
    await vi.advanceTimersByTimeAsync(3600_000)
    expect(g.auth.getSnapshot().status).toBe('signed_out')
  })

  test('if Google’s script can’t load, the error shows and a later click tries again', async () => {
    let fail = true
    const auth = new GoogleAuth({
      clientId: 'c',
      loadGis: async () => {
        if (fail) throw new Error('Couldn’t load accounts.google.com. Check your connection.')
        return { initTokenClient: () => ({ requestAccessToken: () => {} }) } as unknown as GisApi
      },
    })
    await expect(auth.preload()).rejects.toThrow('Check your connection')
    expect(auth.getSnapshot().error).toContain('Check your connection')
    fail = false
    auth.signIn()
    await vi.advanceTimersByTimeAsync(0)
    expect(auth.getSnapshot()).toMatchObject({ status: 'signing_in', error: null })
  })

  test('notifies subscribers, and stops after unsubscribing', async () => {
    const g = await ready(fakeGoogle())
    const listener = vi.fn()
    const off = g.auth.subscribe(listener)
    g.token()
    expect(listener).toHaveBeenCalled()
    off()
    listener.mockClear()
    g.auth.signOut()
    expect(listener).not.toHaveBeenCalled()
  })
})
