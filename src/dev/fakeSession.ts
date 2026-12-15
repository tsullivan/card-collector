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
 *
 * Tim's Collection, Hit List and Night Shift hold sample cards from the loaded card data,
 * for Trade. One row's printing isn't in the card data.
 */
import { FakeSheetsApi } from '../test/fakeSheetsApi.ts'
import { GoogleAuth } from '../lib/google/auth.ts'
import type { GisApi } from '../lib/google/auth.ts'
import type { GoogleSession } from '../lib/google/session.ts'
import { SheetPicker } from '../lib/google/picker.ts'
import type { PickerApi } from '../lib/google/picker.ts'
import { COLLECTION_COLUMNS, createSheetsApi, sheetSerial } from '../lib/google/sheetsApi.ts'
import { loadCardData } from '../lib/data/load.ts'
import type { CardData } from '../lib/data/load.ts'
import type { Finish } from '../lib/data/types.ts'
import { buildPayload } from '../lib/entryPayload.ts'
import type { Condition } from '../lib/cards.ts'
import { writePref } from '../lib/prefs.ts'
import { sortedPrintings } from '../lib/suggestions.ts'

const EMAIL = 'tim@example.com'
const SCOPE = 'https://www.googleapis.com/auth/drive.file openid email'
const TIM = 'fake-tim'
const HENRY = 'fake-henry'

type Cell = string | number | null

interface Sample {
  name: string
  qty: number
  finish?: Finish
  condition?: Condition
  language?: string
  token?: boolean
}

const SAMPLES: Record<string, Sample[]> = {
  Collection: [
    { name: 'Lightning Bolt', qty: 4 },
    { name: 'Lightning Bolt', qty: 1, finish: 'foil', condition: 'LP' },
    { name: 'Counterspell', qty: 2 },
    { name: 'Llanowar Elves', qty: 3, condition: 'MP' },
    { name: 'Sol Ring', qty: 1, finish: 'foil' },
    { name: 'Brainstorm', qty: 4, language: 'ja' },
    { name: 'Delver of Secrets', qty: 2 },
    { name: 'Swords to Plowshares', qty: 1 },
    { name: 'Dark Ritual', qty: 3 },
    { name: 'Giant Growth', qty: 6, condition: 'HP' },
    { name: 'Goblin', qty: 5, token: true },
    { name: 'Treasure', qty: 8, token: true },
  ],
  'Hit List': [
    { name: 'Thoughtseize', qty: 1 },
    { name: 'Fatal Push', qty: 2, finish: 'foil' },
  ],
  'Night Shift': [
    { name: 'Kor Skyfisher', qty: 4 },
    { name: 'Ninja of the Deep Hours', qty: 3 },
    { name: 'Snap', qty: 2 },
  ],
}

/** Sheet rows for the samples the card data has, in the app's column order. */
function sampleRows(data: CardData, samples: Sample[], clock: number): Cell[][] {
  const rows: Cell[][] = []
  for (const sample of samples) {
    const entry = data.namesByKey.get(`${sample.token ? 'token' : 'card'}|${sample.name}`)
    const finish = sample.finish ?? 'nonfoil'
    const printing = entry && sortedPrintings(entry).find((p) => p.finishes.includes(finish) && p.lang === 'en')
    if (!printing) continue
    const p = buildPayload(
      printing,
      data.sets,
      { qty: sample.qty, finish, condition: sample.condition ?? 'NM', language: sample.language ?? 'en' },
      { deck: '', sheetId: '', sheetName: '' },
    )
    const key = [p.scryfallId, p.finish, p.condition, p.language].join('|')
    rows.push([
      p.name, p.kind, p.details, p.set, p.setName, p.collectorNumber, p.finish, p.condition,
      p.language, p.quantity, p.priceUsd === '' ? null : Number(p.priceUsd), p.scryfallId,
      p.scryfallUrl, p.imageUrl, clock - rows.length, clock, key,
    ])
  }
  return rows
}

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
  const nightShift = sheets.tab(TIM, 'Night Shift')
  if (nightShift) {
    nightShift.notes['0:0'] =
      'White-Blue Ninjas · Pauper. Bounce with Kor Skyfisher and Ninja of the Deep Hours.'
  }
  sheets.addBook(HENRY, 'Henry MTG Collection')

  // Reads wait for the sample cards, which need the card data.
  const seeded = loadCardData()
    .then((data) => {
      const clock = sheetSerial(new Date(), 'America/Phoenix')
      for (const [deck, samples] of Object.entries(SAMPLES)) {
        if (!sheets.tab(TIM, deck)) continue
        const rows = sampleRows(data, samples, clock)
        if (deck === 'Collection') {
          rows.push([
            'Mystery Promo', 'Card', '', 'pxyz', 'Unknown Promos', '7', 'nonfoil', 'NM', 'en', 1, null,
            'not-in-card-data', '', '', clock, clock, 'not-in-card-data|nonfoil|NM|en',
          ])
        }
        sheets.put(TIM, deck, [COLLECTION_COLUMNS, ...rows])
      }
    })
    .catch(() => {})
  const fetchWhenSeeded: typeof fetch = async (input, init) => {
    await seeded
    return sheets.fetch(input, init)
  }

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
    fetch: fetchWhenSeeded,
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
