/** Fetches, checks and groups the card index. */
import { game } from '../../games/current.ts'
import { buildSetIndex, buildSetNumberIndex } from './lookup.ts'
import type { SetNumberIndex } from './lookup.ts'
import { groupNames } from './rank.ts'
import type { NameEntry } from './rank.ts'
import type { SetMap } from './sets.ts'
import { SCHEMA_VERSION } from './types.ts'
import type { IndexFile, Printing, SetInfo, StatusFile } from './types.ts'
import { capital, words } from '../words.ts'

export const DATA_ERROR_MESSAGE = `${capital(words().data)} missing or invalid. Run \`npm run data\`, then reload.`

export interface CardData {
  names: NameEntry[]
  namesByKey: ReadonlyMap<string, NameEntry>
  sets: SetMap
  bySetNumber: SetNumberIndex
  /** What each set code lists: its printings, plus kinds that belong under it, such as tokens. */
  bySet: ReadonlyMap<string, Printing[]>
  sourceUpdatedAt: string
}

export function prepareCardData(index: IndexFile): CardData {
  return cardDataFrom(index.printings, index.sets, index.sourceUpdatedAt)
}

/** Card data for any list of printings, such as the ones in a deck. */
export function cardDataFrom(
  printings: Printing[],
  setList: Iterable<SetInfo>,
  sourceUpdatedAt: string,
): CardData {
  const names = groupNames(printings)
  const sets: SetMap = new Map([...setList].map((s) => [s.code, s]))
  return {
    names,
    namesByKey: new Map(names.map((n) => [n.key, n])),
    sets,
    bySetNumber: buildSetNumberIndex(printings),
    bySet: buildSetIndex(printings, sets),
    sourceUpdatedAt,
  }
}

function isIndexFile(value: unknown): value is IndexFile {
  const index = value as Partial<IndexFile> | null
  return (
    !!index &&
    index.schemaVersion === SCHEMA_VERSION &&
    typeof index.sourceUpdatedAt === 'string' &&
    Array.isArray(index.sets) &&
    Array.isArray(index.printings) &&
    index.printings.length > 0
  )
}

export async function loadCardData(
  doFetch: typeof fetch = fetch,
  url = `/data/${game.id}/index.json`,
): Promise<CardData> {
  let parsed: unknown
  try {
    const response = await doFetch(url, { cache: 'no-cache' })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    // A dev server may answer with its HTML page, so judge the parsed content.
    parsed = await response.json()
  } catch {
    throw new Error(DATA_ERROR_MESSAGE)
  }
  if (!isIndexFile(parsed)) throw new Error(DATA_ERROR_MESSAGE)
  return prepareCardData(parsed)
}

/** Time of the last successful check, or null if unknown. */
export async function loadStatus(
  doFetch: typeof fetch = fetch,
  url = `/data/${game.id}/status.json`,
): Promise<StatusFile | null> {
  try {
    const response = await doFetch(url, { cache: 'no-store' })
    if (!response.ok) return null
    const body = (await response.json()) as Partial<StatusFile>
    return typeof body.checkedAt === 'string' ? { checkedAt: body.checkedAt } : null
  } catch {
    return null
  }
}
