// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { Connected } from './App.tsx'
import { GoogleAuth } from './lib/google/auth.ts'
import type { GisApi } from './lib/google/auth.ts'
import { SheetPicker } from './lib/google/picker.ts'
import type { PickerApi } from './lib/google/picker.ts'
import { createSheetsApi } from './lib/google/sheetsApi.ts'
import { SheetQueue } from './lib/sheets/queue.ts'
import { FakeSheetsApi } from './test/fakeSheetsApi.ts'
import { payload } from './test/fixtures.ts'

// jsdom has no modal dialogs.
HTMLDialogElement.prototype.showModal = function () {
  this.open = true
}
HTMLDialogElement.prototype.close = function () {
  if (!this.open) return
  this.open = false
  queueMicrotask(() => this.dispatchEvent(new Event('close')))
}

const cards = { data: null, error: null, checkedAt: null }

beforeEach(() => {
  const memory = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => memory.get(k) ?? null,
    setItem: (k: string, v: string) => void memory.set(k, v),
    removeItem: (k: string) => void memory.delete(k),
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

type Docs = { id: string; name: string }[]

function setup() {
  const sheets = new FakeSheetsApi()
  sheets.addBook('sheet-1', 'Tim MTG Collection')
  sheets.addBook('sheet-2', 'Henry MTG Collection')

  const requests: Record<string, unknown>[] = []
  let grant: (response: Record<string, unknown>) => void = () => {}
  const gis: GisApi = {
    initTokenClient: (config) => {
      grant = config.callback as typeof grant
      return { requestAccessToken: (overrides) => void requests.push(overrides ?? {}) }
    },
  }
  const auth = new GoogleAuth({
    clientId: 'c',
    loadGis: async () => gis,
    fetch: (async () => new Response(JSON.stringify({ email: 'tim@example.com' }))) as typeof fetch,
  })

  let answer: (docs: Docs | null) => void = () => {}
  const pickerApi: PickerApi = {
    ViewId: { SPREADSHEETS: 's' },
    DocsViewMode: { LIST: 'l' },
    Action: { PICKED: 'picked', CANCEL: 'cancel' },
    DocsView: class {
      setMode() {}
    },
    PickerBuilder: class {
      addView() { return this }
      setOAuthToken() { return this }
      setDeveloperKey() { return this }
      setAppId() { return this }
      setTitle() { return this }
      setCallback(cb: (d: { action: string; docs?: Docs }) => void) {
        answer = (docs) => cb(docs ? { action: 'picked', docs } : { action: 'cancel' })
        return this
      }
      build() { return { setVisible() {} } }
    },
  }
  const picker = new SheetPicker({ apiKey: 'k', appId: '1', loadPicker: async () => pickerApi })
  const api = createSheetsApi({
    getToken: () => auth.getToken(),
    onUnauthorized: () => auth.invalidate(),
    fetch: (input, init) => {
      // The fake accepts the token that the sign-in handed out.
      sheets.token = auth.getToken() ?? 'none'
      return sheets.fetch(input, init)
    },
  })
  const queue = new SheetQueue({
    storage: { getItem: (k) => localStorage.getItem(k), setItem: (k, v) => localStorage.setItem(k, v) },
    transport: api.transport,
    listDecks: api.listDecks,
  })
  queue.start()
  render(<Connected cards={cards} queue={queue} session={{ auth, picker, api }} />)
  const user = userEvent.setup()
  const signIn = async (token = 'tok-1') => {
    await user.click(await screen.findByRole('button', { name: 'Sign in with Google' }))
    await act(async () => grant({ access_token: token, expires_in: 3600 }))
  }
  const menu = () => screen.getByRole('combobox', { name: 'Sheet' }) as HTMLSelectElement
  const search = () => screen.findByRole('combobox', { name: 'Search cards and tokens' })
  /** Signs in and picks a sheet from Drive. */
  const start = async (sheet: Docs[number] = { id: 'sheet-1', name: 'Tim MTG Collection' }) => {
    await signIn()
    await user.click(await screen.findByRole('button', { name: 'Choose from Google Drive…' }))
    await act(async () => answer([sheet]))
    await search()
  }
  return {
    sheets, requests, auth, queue, user, signIn, start, menu, search,
    grant: (r: Record<string, unknown>) => act(async () => grant(r)),
    answer: (d: Docs | null) => act(async () => answer(d)),
  }
}

describe('connecting', () => {
  test('sign in, choose a sheet from Drive, then enter cards', async () => {
    const t = setup()
    expect(await screen.findByRole('button', { name: 'Sign in with Google' })).toBeTruthy()
    await t.signIn()
    expect(await screen.findByText('tim@example.com')).toBeTruthy()
    await t.user.click(screen.getByRole('button', { name: 'Choose from Google Drive…' }))
    await t.answer([{ id: 'sheet-1', name: 'Tim MTG Collection' }])
    await t.search()
    expect(t.menu().value).toBe('sheet-1')
    expect(localStorage.getItem('mtg-typeahead.sheet')).toBe('sheet-1')
    // The deck list was read from the chosen sheet.
    await waitFor(() => expect(t.queue.getSnapshot().sheetDecks).toEqual(['Collection']))
  })

  test('closing the picker chooses nothing', async () => {
    const t = setup()
    await t.signIn()
    await t.user.click(await screen.findByRole('button', { name: 'Choose from Google Drive…' }))
    await t.answer(null)
    expect(screen.getByRole('button', { name: 'Choose from Google Drive…' })).toBeTruthy()
    expect(screen.queryByRole('combobox', { name: 'Search cards and tokens' })).toBeNull()
  })

  test('a sheet used before is remembered, so the next visit only needs a sign-in', async () => {
    let t = setup()
    await t.start({ id: 'sheet-2', name: 'Henry MTG Collection' })
    cleanup()

    t = setup()
    expect(screen.queryByRole('combobox', { name: 'Search cards and tokens' })).toBeNull()
    await t.signIn()
    await t.search()
    expect(t.menu().value).toBe('sheet-2')
  })

  test('creating a sheet makes it and switches to it', async () => {
    const t = setup()
    await t.signIn()
    await t.user.click(await screen.findByRole('button', { name: 'Create a new sheet…' }))
    const dialog = await screen.findByRole('dialog', { name: 'New collection sheet' })
    const name = within(dialog).getByRole('textbox', { name: 'Name' })
    await t.user.clear(name)
    await t.user.type(name, 'Family cards{Enter}')
    await t.search()
    expect(within(t.menu()).getByRole('option', { name: 'Family cards' })).toBeTruthy()
    const created = [...t.sheets.books.values()].find((b) => b.title === 'Family cards')!
    expect(created.tabs.map((tab) => tab.title)).toEqual(['Collection', 'Log'])
  })

  test('a failed sign-in explains itself', async () => {
    const t = setup()
    await t.user.click(await screen.findByRole('button', { name: 'Sign in with Google' }))
    await t.grant({ error: 'access_denied' })
    expect((await screen.findByRole('alert')).textContent).toContain('access')
  })

  test('entries waiting from an earlier visit are mentioned, and sent after signing in', async () => {
    let t = setup()
    await t.start()
    t.auth.signOut()
    // Back at the start, with something waiting.
    t.queue.add(payload({ sheetId: 'sheet-1' }))
    // Sending was refused for want of a token, so the entry is stored as waiting.
    await waitFor(() => expect(t.queue.getSnapshot().paused).toBe('bad_token'))
    t.queue.stop()
    cleanup()

    t = setup()
    expect(await screen.findByText(/1 entry is waiting to be saved/)).toBeTruthy()
    await t.signIn()
    await waitFor(() => expect(t.sheets.rows('sheet-1')).toHaveLength(1))
  })
})

describe('when the sign-in ends', () => {
  test('saving pauses behind a Reconnect banner, and resumes after reconnecting', async () => {
    const t = setup()
    await t.start()
    t.auth.invalidate()
    t.queue.add(payload({ sheetId: 'sheet-1', quantity: 2 }))
    const banner = await screen.findByText(/Google sign-in ended\. 1 entry is waiting/)
    expect(t.sheets.rows('sheet-1')).toHaveLength(0)
    expect(screen.getByText('Waiting to save 1…')).toBeTruthy()

    t.requests.length = 0
    await t.user.click(within(banner.closest('p')!).getByRole('button', { name: 'Reconnect' }))
    // Same account, no chooser.
    expect(t.requests).toEqual([{ prompt: '', login_hint: 'tim@example.com' }])
    await t.grant({ access_token: 'tok-2', expires_in: 3600 })
    await waitFor(() => expect(t.sheets.rows('sheet-1')).toHaveLength(1))
    expect(t.sheets.rows('sheet-1')[0][9]).toBe(2)
    await waitFor(() => expect(screen.queryByText(/Google sign-in ended/)).toBeNull())
    expect(screen.getByText('All saved')).toBeTruthy()
  })

  test('the header shows when it has ended', async () => {
    const t = await (async () => {
      const x = setup()
      await x.start()
      return x
    })()
    expect(screen.queryByRole('button', { name: 'Reconnect' })).toBeNull()
    t.auth.invalidate()
    expect(await screen.findByText('Signed out')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Reconnect' })).toBeTruthy()
  })
})

describe('switching sheets', () => {
  test('each sheet gets its own entries, and entries for another sheet are tagged', async () => {
    const t = setup()
    await t.start()
    t.queue.add(payload({ sheetId: 'sheet-1' }))
    await waitFor(() => expect(t.sheets.rows('sheet-1')).toHaveLength(1))

    // Choose Henry's sheet from the picker.
    await t.user.selectOptions(t.menu(), 'Choose from Google Drive…')
    await t.answer([{ id: 'sheet-2', name: 'Henry MTG Collection' }])
    await waitFor(() => expect(t.menu().value).toBe('sheet-2'))
    t.queue.add(payload({ sheetId: 'sheet-2', sheetName: 'Henry MTG Collection' }))
    await waitFor(() => expect(t.sheets.rows('sheet-2')).toHaveLength(1))
    expect(t.sheets.rows('sheet-1')).toHaveLength(1)

    // Back to Tim's, from the sheets used lately.
    await t.user.selectOptions(t.menu(), 'sheet-1')
    expect(t.menu().value).toBe('sheet-1')
    const recent = screen.getByRole('region', { name: 'Recent entries' })
    expect(within(recent).getByText('Henry MTG Collection')).toBeTruthy()
    await waitFor(() => expect(t.queue.getSnapshot().sheetDecks).toEqual(['Collection']))
  })

  test('signing out returns to the start', async () => {
    const t = setup()
    await t.start()
    await t.user.selectOptions(t.menu(), 'Sign out')
    expect(await screen.findByRole('button', { name: 'Sign in with Google' })).toBeTruthy()
    expect(localStorage.getItem('mtg-typeahead.sheet')).toBeNull()
  })
})
