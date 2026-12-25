/**
 * A pretend Google, for looking at the interface without signing in or touching a real sheet.
 * Only used by `npm run dev:fake` (Vite's "fake" mode), which also uses its own address, so its
 * stored settings and queue are separate from the real app's. Dropped from production builds.
 *
 * Add `?fake=` with any of these, separated by commas, to change what's shown:
 *   signedin   start signed in, with a sheet chosen
 *   longname   long sheet and deck names
 *   decks      many decks
 *   expired    the sign-in ends a few seconds after the page loads
 *
 * The game's `fake.ts` names the sheets and decks and fills some with sample cards from the
 * loaded card data, for Trade. One row's printing isn't in the card data.
 */
import { game } from '../games/current.ts'
import { fake as mtg } from '../games/mtg/fake.ts'
import { fake as pokemon } from '../games/pokemon/fake.ts'
import { fake as comics } from '../games/comics/fake.ts'
import { fake as dragondice } from '../games/dragondice/fake.ts'
import type { GameId } from '../games/ids.ts'
import type { Sample } from '../games/game.ts'
import { FakeSheetsApi } from '../test/fakeSheetsApi.ts'
import { GoogleAuth } from '../lib/google/auth.ts'
import type { GisApi } from '../lib/google/auth.ts'
import type { GoogleSession } from '../lib/google/session.ts'
import { SheetPicker } from '../lib/google/picker.ts'
import type { PickerApi } from '../lib/google/picker.ts'
import { DECK_COLUMNS, createSheetsApi } from '../lib/google/sheetsApi.ts'
import { sheetSerial } from '../lib/google/sheetTime.ts'
import { loadCardData } from '../lib/data/load.ts'
import type { CardData } from '../lib/data/load.ts'
import { kindOf, mainKind } from '../lib/data/kinds.ts'
import { buildPayload } from '../lib/entryPayload.ts'
import { writePref } from '../lib/prefs.ts'
import { sortedPrintings } from '../lib/suggestions.ts'

const EMAIL = 'tim@example.com'
const SCOPE = 'https://www.googleapis.com/auth/drive.file openid email'
const TIM = 'fake-tim'
const HENRY = 'fake-henry'

type Cell = string | number | null

/** Sheet rows for the samples the card data has, in the app's column order. */
function sampleRows(data: CardData, samples: Sample[], clock: number): Cell[][] {
  const rows: Cell[][] = []
  for (const sample of samples) {
    const entry = data.namesByKey.get(`${sample.kind ?? mainKind()}|${sample.name}`)
    const finish = sample.finish ?? game.finishes[0]!.id
    const printing = entry && sortedPrintings(entry).find((p) => p.finishes.includes(finish) && p.lang === 'en')
    if (!printing) continue
    const p = buildPayload(
      printing,
      data.sets,
      { qty: sample.qty, finish, condition: sample.condition ?? 'NM', language: sample.language ?? 'en' },
      { deck: '', sheetId: '', sheetName: '' },
    )
    const key = [p.cardId, p.finish, p.condition, p.language].join('|')
    rows.push([
      p.name, p.kind, p.details, p.set, p.setName, p.collectorNumber, p.finish, p.condition,
      p.language, p.quantity, p.priceUsd === '' ? null : Number(p.priceUsd), p.cardId,
      p.cardUrl, p.imageUrl, clock - rows.length, clock, key,
    ])
  }
  return rows
}

export function createFakeSession(search: string): GoogleSession {
  const fake = { mtg, pokemon, comics, dragondice }[game.id as GameId]
  const flags = new Set((new URLSearchParams(search).get('fake') ?? '').split(',').map((f) => f.trim()))
  const long = flags.has('longname')

  const sheets = new FakeSheetsApi()
  const timName = long ? fake.longSheetName : fake.sheetName
  const decks = long ? fake.decks.long : flags.has('decks') ? fake.decks.many : fake.decks.usual
  sheets.addBook(TIM, timName, ['Collection', 'Log', ...decks])
  for (const deck of decks) sheets.put(TIM, deck, [DECK_COLUMNS])
  for (const [tab, note] of Object.entries(fake.notes)) {
    const sheet = sheets.tab(TIM, tab)
    if (sheet) sheet.notes['0:0'] = note
  }
  sheets.addBook(HENRY, fake.friendSheetName)

  // Reads wait for the sample cards, which need the card data.
  const seeded = loadCardData()
    .then((data) => {
      const clock = sheetSerial(new Date(), 'America/Phoenix')
      for (const [deck, samples] of Object.entries(fake.samples)) {
        if (!sheets.tab(TIM, deck)) continue
        const rows = sampleRows(data, samples, clock)
        if (deck === 'Collection') {
          rows.push([
            'Mystery Promo', kindOf(mainKind()).label, '', 'pxyz', 'Unknown Promos', '7', game.finishes[0]!.id, 'NM', 'en', 1, null,
            'not-in-card-data', '', '', clock, clock, `not-in-card-data|${game.finishes[0]!.id}|NM|en`,
          ])
        }
        sheets.put(TIM, deck, [DECK_COLUMNS, ...rows])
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

  // "Choose from Google Drive" picks a friend's sheet.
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
            void setTimeout(() => this.done({ action: 'picked', docs: [{ id: HENRY, name: fake.friendSheetName }] }), 300),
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
