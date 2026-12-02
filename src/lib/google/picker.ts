/** Google's file picker, limited to spreadsheets. Picking a file gives this app access to it. */
import { loadScript } from './loadScript.ts'

const API_URL = 'https://apis.google.com/js/api.js'

export interface PickedSheet {
  id: string
  name: string
}

/** The parts of `google.picker` that are used. */
export interface PickerApi {
  ViewId: { SPREADSHEETS: string }
  DocsViewMode: { LIST: string }
  Action: { PICKED: string; CANCEL: string }
  DocsView: new (viewId: string) => { setMode(mode: string): unknown }
  PickerBuilder: new () => PickerBuilder
}

interface PickerBuilder {
  addView(view: unknown): PickerBuilder
  setOAuthToken(token: string): PickerBuilder
  setDeveloperKey(key: string): PickerBuilder
  setAppId(id: string): PickerBuilder
  setTitle(title: string): PickerBuilder
  setCallback(callback: (data: PickerData) => void): PickerBuilder
  build(): { setVisible(visible: boolean): void }
}

interface PickerData {
  action: string
  docs?: { id: string; name: string }[]
}

const defaultLoadPicker = async (): Promise<PickerApi> => {
  await loadScript(API_URL)
  const gapi = (window as unknown as { gapi?: { load(name: string, done: () => void): void } }).gapi
  if (!gapi) throw new Error('Google’s file picker didn’t load.')
  await new Promise<void>((resolve) => gapi.load('picker', resolve))
  const picker = (window as unknown as { google?: { picker?: PickerApi } }).google?.picker
  if (!picker) throw new Error('Google’s file picker didn’t load.')
  return picker
}

export interface PickerDeps {
  apiKey: string
  appId: string
  loadPicker?: () => Promise<PickerApi>
}

export class SheetPicker {
  private api: PickerApi | null = null
  private loading: Promise<PickerApi> | null = null
  private deps: Required<PickerDeps>

  constructor(deps: PickerDeps) {
    this.deps = { loadPicker: defaultLoadPicker, ...deps }
  }

  preload(): Promise<PickerApi> {
    this.loading ??= this.deps.loadPicker().then(
      (api) => (this.api = api),
      (error: Error) => {
        this.loading = null
        throw error
      },
    )
    return this.loading
  }

  /** Shows the picker. Resolves with the chosen spreadsheet, or null if it was closed. */
  async pick(token: string): Promise<PickedSheet | null> {
    const api = this.api ?? (await this.preload())
    return new Promise((resolve) => {
      const view = new api.DocsView(api.ViewId.SPREADSHEETS)
      // Google recommends the list view when the app only has access to chosen files.
      view.setMode(api.DocsViewMode.LIST)
      new api.PickerBuilder()
        .addView(view)
        .setOAuthToken(token)
        .setDeveloperKey(this.deps.apiKey)
        .setAppId(this.deps.appId)
        .setTitle('Choose a collection sheet')
        .setCallback((data) => {
          if (data.action === api.Action.PICKED && data.docs?.[0]) {
            resolve({ id: data.docs[0].id, name: data.docs[0].name })
          } else if (data.action === api.Action.CANCEL) resolve(null)
        })
        .build()
        .setVisible(true)
    })
  }
}
