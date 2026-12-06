/**
 * A pretend Google, for looking at the interface without signing in or touching a real sheet.
 * Only used by `npm run dev:fake` (Vite's "fake" mode), which also uses its own address, so its
 * stored settings and queue are separate from the real app's. Dropped from production builds.
 *
 * Add `?fake=` with any of these, separated by commas, to change what's shown:
 *   signedin   start signed in, with Tim's sheet chosen
 *   longname   long sheet and deck names
 *   decks      many decks
 *   expired    the sign-in ends a few seconds after the page loads
 */
import { FakeSheetsApi } from '../test/fakeSheetsApi.ts'
import { GoogleAuth } from '../lib/google/auth.ts'
import type { GisApi } from '../lib/google/auth.ts'
import type { GoogleSession } from '../lib/google/session.ts'
import { SheetPicker } from '../lib/google/picker.ts'
import type { PickerApi } from '../lib/google/picker.ts'
import { COLLECTION_COLUMNS, createSheetsApi } from '../lib/google/sheetsApi.ts'
import { writePref } from '../lib/prefs.ts'

const EMAIL = 'tim@example.com'
const SCOPE = 'https://www.googleapis.com/auth/drive.file openid email'
const TIM = 'fake-tim'
const HENRY = 'fake-henry'

export function createFakeSession(search: string): GoogleSession {
  const flags = new Set((new URLSearchParams(search).get('fake') ?? '').split(',').map((f) => f.trim()))
  const long = flags.has('longname')

  const sheets = new FakeSheetsApi()
  const timName = long ? 'Tim and Henry’s shared Magic collection, all formats, 2026' : 'Tim MTG Collection'
  const decks = long
    ? ['Henry’s Night Shift Pauper deck (sideboard to fix)', 'Hit List']
    : flags.has('decks')
      ? ['Hit List', 'Night Shift', 'Burn', 'Elves', 'Mono White Weenie', 'Pauper Affinity', 'Standard Control',
         'Kitchen Table', 'Goblins', 'Reanimator', 'Tokens', 'Draft Leftovers']
      : ['Hit List', 'Night Shift']
  sheets.addBook(TIM, timName, ['Collection', 'Log', ...decks])
  for (const deck of decks) sheets.put(TIM, deck, [COLLECTION_COLUMNS])
  sheets.addBook(HENRY, 'Henry MTG Collection')

  const gis: GisApi = {
    initTokenClient: (config) => ({
      requestAccessToken: () =>
        void setTimeout(
          () => (config.callback as (r: Record<string, unknown>) => void)({
            access_token: sheets.token,
            expires_in: 3600,
            scope: SCOPE,
          }),
          200,
        ),
    }),
  }
  const auth = new GoogleAuth({
    clientId: 'fake',
    loadGis: async () => gis,
    fetch: (async () => new Response(JSON.stringify({ email: EMAIL }))) as typeof fetch,
  })

  // "Choose from Google Drive" picks Henry's sheet.
  const pickerApi: PickerApi = {
    ViewId: { SPREADSHEETS: 's' },
    DocsViewMode: { LIST: 'l' },
    Action: { PICKED: 'picked', CANCEL: 'cancel' },
    DocsView: class {
      setMode() {}
    },
    PickerBuilder: class {
      private done: (d: { action: string; docs?: { id: string; name: string }[] }) => void = () => {}
      addView() { return this }
      setOAuthToken() { return this }
      setDeveloperKey() { return this }
      setAppId() { return this }
      setTitle() { return this }
      setCallback(cb: typeof this.done) {
        this.done = cb
        return this
      }
      build() {
        return {
          setVisible: () =>
            void setTimeout(() => this.done({ action: 'picked', docs: [{ id: HENRY, name: 'Henry MTG Collection' }] }), 300),
        }
      }
    },
  }
  const picker = new SheetPicker({ apiKey: 'fake', appId: 'fake', loadPicker: async () => pickerApi })

  const api = createSheetsApi({
    getToken: () => auth.getToken(),
    onUnauthorized: () => auth.invalidate(),
    fetch: sheets.fetch,
  })

  if (flags.has('signedin')) {
    writePref('sheet', TIM)
    writePref('sheets', JSON.stringify([{ id: TIM, name: timName, account: EMAIL }]))
    // Sign-in normally needs a click, but this one is pretend.
    void auth.preload().then(() => auth.signIn())
    if (flags.has('expired')) setTimeout(() => auth.invalidate(), 4000)
  }
  return { auth, picker, api }
}
