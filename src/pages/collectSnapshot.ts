/**
 * Reads every deck in a sheet for the public site. `npm run pages:publish` runs this in Node, with
 * the game set first (see `scripts/pages/read.ts`).
 */
import { game } from '../games/current.ts'
import { cardDataFrom } from '../lib/data/load.ts'
import type { CardData } from '../lib/data/load.ts'
import { findById } from '../lib/data/lookup.ts'
import { SERIES_PER_ASK } from '../lib/data/remote.ts'
import type { Printing, SetInfo } from '../lib/data/types.ts'
import { buildSnapshot } from '../lib/snapshot.ts'
import type { Snapshot } from '../lib/snapshot.ts'
import { REQUEST_TIMEOUT_MS } from '../lib/sheets/queue.ts'
import { sameDeck } from '../lib/decks.ts'
import type { DeckDescriptions, DeckLister, DeckReader, DeckRow } from '../lib/sheets/transport.ts'

export interface ExportOptions {
  /** Read in this order. Each one's decks follow the last one's. */
  sheets: { id: string; name: string; /** Only these, if given. */ decks?: string[] }[]
  listDecks: DeckLister
  data: CardData
  readDeck: DeckReader
  descriptions: DeckDescriptions
  onProgress: (message: string) => void
  doFetch?: typeof fetch
  wait?: (ms: number) => Promise<void>
}

/** A big sheet can reach Google's limit of 60 reads a minute, so a failed read is tried again. */
const TRIES = 4
const RETRY_MS = 20_000
/** What may go away by itself. A sheet that can't be opened won't. */
const BUSY = /slow down|quota|HTTP 5\d\d|Network error|took too long/i

type Failed = { type: 'temporary' | 'not_a_deck'; message: string } | { type: 'bad_token' }

async function answered<R extends { type: 'ok' } | Failed>(
  ask: (signal: AbortSignal) => Promise<R>,
  what: string,
  { onProgress, wait = (ms) => new Promise((done) => setTimeout(done, ms)) }: Pick<ExportOptions, 'onProgress' | 'wait'>,
): Promise<Extract<R, { type: 'ok' }>> {
  for (let n = 1; ; n++) {
    const reply = await ask(AbortSignal.timeout(REQUEST_TIMEOUT_MS))
    if (reply.type === 'ok') return reply as Extract<R, { type: 'ok' }>
    const failed = reply as Failed
    if (failed.type === 'bad_token') throw new Error('Your Google sign-in ended. Run the command again.')
    if (failed.type === 'not_a_deck' || n === TRIES || !BUSY.test(failed.message)) throw new Error(`Couldn’t read ${what}: ${failed.message}`)
    onProgress(`Google didn’t answer for ${what}. Trying again in ${RETRY_MS / 1000} seconds…`)
    await wait(RETRY_MS)
  }
}

/** For a game whose helper holds its card data: every series the rows name. */
async function remoteData(rows: DeckRow[], base: CardData, doFetch: typeof fetch): Promise<CardData> {
  const codes = [...new Set(rows.map((row) => row.set).filter(Boolean))]
  const printings = new Map<string, Printing>()
  const sets = new Map<string, SetInfo>()
  for (let i = 0; i < codes.length; i += SERIES_PER_ASK) {
    const response = await doFetch(`/${game.id}-api/series?codes=${encodeURIComponent(codes.slice(i, i + SERIES_PER_ASK).join(','))}`)
    const body = (await response.json().catch(() => null)) as { error?: string; sets?: SetInfo[]; printings?: Printing[] } | null
    if (!response.ok || !body?.sets || !body.printings) throw new Error(body?.error ?? `The helper answered HTTP ${response.status}.`)
    for (const set of body.sets) sets.set(set.code, set)
    for (const printing of body.printings) printings.set(printing.id, printing)
  }
  return cardDataFrom([...printings.values()], sets.values(), base.sourceUpdatedAt)
}

/** The rows, with the game's details looked up for those saved without any, if the data knows the card. */
async function withDetails(rows: DeckRow[], data: CardData): Promise<DeckRow[]> {
  const { details } = game
  if (!details) return rows
  const out: DeckRow[] = []
  for (const row of rows) {
    const has = details.columns.some((column) => row.extras?.[column])
    const known = !has && findById(data.bySetNumber, row.set, row.collectorNumber, row.cardId)
    out.push(!known ? row : { ...row, extras: { ...row.extras, ...(await details.load(known.id)) } })
  }
  return out
}

/**
 * Tells apart decks with the same name in different sheets, as every sheet has a Collection:
 * "Collection (My Wishlist)". Sheets with the same name too are numbered.
 */
export function deckNames(decks: { name: string; sheet: string }[]): string[] {
  const count = (list: string[], name: string) => list.filter((n) => sameDeck(n, name)).length
  const bare = decks.map((d) => d.name)
  const named = decks.map((d) => (count(bare, d.name) > 1 ? `${d.name} (${d.sheet})` : d.name))
  const used: string[] = []
  return named.map((name) => {
    let unique = name
    for (let n = 2; count(used, unique); n++) unique = `${name} ${n}`
    used.push(unique)
    return unique
  })
}

/** The decks a sheet has, to choose from. */
export async function namesOfDecks(
  sheet: { id: string; name: string },
  options: Pick<ExportOptions, 'listDecks' | 'onProgress' | 'wait'>,
): Promise<string[]> {
  return (await answered((signal) => options.listDecks(sheet.id, signal), `the tabs of ${sheet.name}`, options)).decks
}

export async function collectSnapshot(options: ExportOptions): Promise<Snapshot> {
  const { sheets, readDeck, descriptions, onProgress, doFetch = (...args) => fetch(...args) } = options
  const decks: { name: string; sheet: string; description: string; rows: DeckRow[] }[] = []
  for (const { id, name: sheet, decks: only } of sheets) {
    const all = await namesOfDecks({ id, name: sheet }, options)
    const names = only ? all.filter((name) => only.some((o) => sameDeck(o, name))) : all
    for (const [i, deck] of names.entries()) {
      onProgress(`Reading ${deck} from ${sheet} (${i + 1} of ${names.length})…`)
      const read = await answered((signal) => readDeck(id, deck, signal), deck, options)
      const about = await answered((signal) => descriptions.read(id, deck, signal), `${deck}’s description`, options)
      decks.push({ name: read.deck, sheet, description: about.description, rows: read.rows })
    }
  }
  for (const [i, name] of deckNames(decks).entries()) decks[i]!.name = name
  onProgress('Looking up card data…')
  const data = game.remote ? await remoteData(decks.flatMap((d) => d.rows), options.data, doFetch) : options.data
  for (const deck of decks) deck.rows = await withDetails(deck.rows, data)
  return buildSnapshot(decks, data, new Date().toISOString())
}
