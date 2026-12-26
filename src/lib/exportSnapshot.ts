/** Reads every deck in a sheet and saves what the Pages site shows of it on this Mac. Dev only. */
import { game } from '../games/current.ts'
import { cardDataFrom } from './data/load.ts'
import type { CardData } from './data/load.ts'
import { findById } from './data/lookup.ts'
import { SERIES_PER_ASK } from './data/remote.ts'
import type { Printing, SetInfo } from './data/types.ts'
import { buildSnapshot } from './snapshot.ts'
import type { Snapshot } from './snapshot.ts'
import { REQUEST_TIMEOUT_MS } from './sheets/queue.ts'
import type { DeckDescriptions, DeckReader, DeckRow } from './sheets/transport.ts'

export interface ExportOptions {
  sheetId: string
  decks: string[]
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

type Failed = { type: 'temporary' | 'not_a_deck'; message: string } | { type: 'bad_token' }

async function answered<R extends { type: 'ok' } | Failed>(
  ask: (signal: AbortSignal) => Promise<R>,
  what: string,
  { onProgress, wait = (ms) => new Promise((done) => setTimeout(done, ms)) }: ExportOptions,
): Promise<Extract<R, { type: 'ok' }>> {
  for (let n = 1; ; n++) {
    const reply = await ask(AbortSignal.timeout(REQUEST_TIMEOUT_MS))
    if (reply.type === 'ok') return reply as Extract<R, { type: 'ok' }>
    const failed = reply as Failed
    if (failed.type === 'bad_token') throw new Error('Your Google sign-in ended. Choose Reconnect, then export again.')
    if (failed.type === 'not_a_deck' || n === TRIES) throw new Error(`Couldn’t read ${what}: ${failed.message}`)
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

export async function collectSnapshot(options: ExportOptions): Promise<Snapshot> {
  const { sheetId, readDeck, descriptions, onProgress, doFetch = (...args) => fetch(...args) } = options
  const decks: { name: string; description: string; rows: DeckRow[] }[] = []
  for (const [i, deck] of options.decks.entries()) {
    onProgress(`Reading ${deck} (${i + 1} of ${options.decks.length})…`)
    const read = await answered((signal) => readDeck(sheetId, deck, signal), deck, options)
    const about = await answered((signal) => descriptions.read(sheetId, deck, signal), `${deck}’s description`, options)
    decks.push({ name: read.deck, description: about.description, rows: read.rows })
  }
  onProgress('Looking up card data…')
  const data = game.remote ? await remoteData(decks.flatMap((d) => d.rows), options.data, doFetch) : options.data
  for (const deck of decks) deck.rows = await withDetails(deck.rows, data)
  return buildSnapshot(decks, data, new Date().toISOString())
}

/** Saves it through the dev server. Resolves to the file's path. */
export async function saveSnapshot(snapshot: Snapshot, doFetch: typeof fetch = (...args) => fetch(...args)): Promise<string> {
  const response = await doFetch(`/pages-export/${snapshot.game}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(snapshot),
  })
  const body = (await response.json().catch(() => null)) as { file?: string; error?: string } | null
  if (!response.ok || !body?.file) throw new Error(body?.error ?? `The dev server answered HTTP ${response.status}.`)
  return body.file
}
