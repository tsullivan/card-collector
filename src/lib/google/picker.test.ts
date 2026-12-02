import { describe, expect, test, vi } from 'vitest'
import { readGoogleConfig } from './config.ts'
import { SheetPicker } from './picker.ts'
import type { PickerApi } from './picker.ts'

function fakePicker() {
  const log: Record<string, unknown> = {}
  let callback: (data: { action: string; docs?: { id: string; name: string }[] }) => void = () => {}
  const visible = vi.fn()
  const api: PickerApi = {
    ViewId: { SPREADSHEETS: 'spreadsheets' },
    DocsViewMode: { LIST: 'list' },
    Action: { PICKED: 'picked', CANCEL: 'cancel' },
    DocsView: class {
      constructor(id: string) {
        log.view = id
      }
      setMode(mode: string) {
        log.mode = mode
      }
    },
    PickerBuilder: class {
      addView(view: unknown) {
        log.addedView = view
        return this
      }
      setOAuthToken(token: string) {
        log.token = token
        return this
      }
      setDeveloperKey(key: string) {
        log.key = key
        return this
      }
      setAppId(id: string) {
        log.appId = id
        return this
      }
      setTitle(title: string) {
        log.title = title
        return this
      }
      setCallback(cb: typeof callback) {
        callback = cb
        return this
      }
      build() {
        return { setVisible: visible }
      }
    },
  }
  return { api, log, visible, answer: (data: Parameters<typeof callback>[0]) => callback(data) }
}

describe('picker', () => {
  test('shows spreadsheets only, with the token, key and project number', async () => {
    const p = fakePicker()
    const picker = new SheetPicker({ apiKey: 'key-1', appId: '123', loadPicker: async () => p.api })
    const pending = picker.pick('tok')
    await vi.waitFor(() => expect(p.visible).toHaveBeenCalledWith(true))
    expect(p.log).toMatchObject({ view: 'spreadsheets', mode: 'list', token: 'tok', key: 'key-1', appId: '123' })
    p.answer({ action: 'loaded' })
    p.answer({ action: 'picked', docs: [{ id: 'abc', name: 'Henry MTG Collection' }] })
    expect(await pending).toEqual({ id: 'abc', name: 'Henry MTG Collection' })
  })

  test('closing it chooses nothing', async () => {
    const p = fakePicker()
    const picker = new SheetPicker({ apiKey: 'k', appId: '1', loadPicker: async () => p.api })
    const pending = picker.pick('tok')
    await vi.waitFor(() => expect(p.visible).toHaveBeenCalled())
    p.answer({ action: 'cancel' })
    expect(await pending).toBeNull()
  })

  test('loads Google’s picker once, and tries again after a failed load', async () => {
    const p = fakePicker()
    const load = vi.fn<() => Promise<PickerApi>>().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(p.api)
    const picker = new SheetPicker({ apiKey: 'k', appId: '1', loadPicker: load })
    await expect(picker.preload()).rejects.toThrow('offline')
    await picker.preload()
    await picker.preload()
    expect(load).toHaveBeenCalledTimes(2)
  })
})

describe('config', () => {
  test('needs all three values', () => {
    const env = { VITE_GOOGLE_CLIENT_ID: ' id ', VITE_GOOGLE_API_KEY: 'key', VITE_GOOGLE_APP_ID: '123' }
    expect(readGoogleConfig(env)).toEqual({ clientId: 'id', apiKey: 'key', appId: '123' })
    expect(readGoogleConfig({ ...env, VITE_GOOGLE_API_KEY: '' })).toBeNull()
    expect(readGoogleConfig({ ...env, VITE_GOOGLE_APP_ID: undefined })).toBeNull()
    expect(readGoogleConfig({})).toBeNull()
  })
})
