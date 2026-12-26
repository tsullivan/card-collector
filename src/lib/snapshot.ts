/**
 * What the public, read-only site shows of one sheet: its decks, and the card data for just the
 * cards in them. `npm run pages:publish` makes it (`src/pages/collectSnapshot.ts`) and the Pages site reads it.
 *
 * Everything here is published, so each field is named one by one: a column added to the sheet
 * later stays private until it's added here too.
 */
import { game } from '../games/current.ts'
import { findById } from './data/lookup.ts'
import type { CardData } from './data/load.ts'
import type { Printing, SetInfo } from './data/types.ts'
import type { DeckRow } from './sheets/transport.ts'

export const SNAPSHOT_VERSION = 1

/** A deck's row without when it was added or changed. */
export type SnapshotRow = Omit<DeckRow, 'firstAdded' | 'lastUpdated'>

export interface SnapshotDeck {
  name: string
  description: string
  rows: SnapshotRow[]
}

export interface Snapshot {
  version: typeof SNAPSHOT_VERSION
  game: string
  exportedAt: string
  /** When the card data, and so its prices, are from. */
  sourceUpdatedAt: string
  decks: SnapshotDeck[]
  sets: SetInfo[]
  printings: Printing[]
}

/** The game's own columns, such as a comic's writers. Notes, and any others, are left out. */
function publicExtras(extras: Record<string, string> | undefined): Record<string, string> | undefined {
  const kept = (game.details?.columns ?? []).flatMap((column) => {
    const value = extras?.[column]
    return value ? [[column, value] as const] : []
  })
  return kept.length ? Object.fromEntries(kept) : undefined
}

function publicRow(row: DeckRow): SnapshotRow {
  const extras = publicExtras(row.extras)
  return {
    row: row.row,
    key: row.key,
    name: row.name,
    kind: row.kind,
    details: row.details,
    set: row.set,
    setName: row.setName,
    collectorNumber: row.collectorNumber,
    finish: row.finish,
    condition: row.condition,
    language: row.language,
    quantity: row.quantity,
    priceUsd: row.priceUsd,
    cardId: row.cardId,
    cardUrl: row.cardUrl,
    imageUrl: game.localPictures ? '' : row.imageUrl,
    ...(extras ? { extras } : {}),
  }
}

/** The printing without pictures that aren't ours to publish. */
function publicPrinting(printing: Printing): Printing {
  if (!game.localPictures) return printing
  return {
    ...printing,
    images: [],
    ...(printing.sides ? { sides: printing.sides.map(([words]): [string, string] => [words, '']) } : {}),
  }
}

export function buildSnapshot(
  decks: { name: string; description: string; rows: DeckRow[] }[],
  data: CardData,
  exportedAt: string,
): Snapshot {
  const printings = new Map<string, Printing>()
  const sets = new Map<string, SetInfo>()
  for (const { rows } of decks) {
    for (const row of rows) {
      const printing = findById(data.bySetNumber, row.set, row.collectorNumber, row.cardId)
      if (!printing || printings.has(printing.id)) continue
      printings.set(printing.id, publicPrinting(printing))
      // A token's set comes with its parent, which the filter and the headings use.
      let set = data.sets.get(printing.set)
      while (set && !sets.has(set.code)) {
        sets.set(set.code, set)
        set = set.parent ? data.sets.get(set.parent) : undefined
      }
    }
  }
  return {
    version: SNAPSHOT_VERSION,
    game: game.id,
    exportedAt,
    sourceUpdatedAt: data.sourceUpdatedAt,
    decks: decks.map(({ name, description, rows }) => ({ name, description, rows: rows.map(publicRow) })),
    sets: [...sets.values()],
    printings: [...printings.values()],
  }
}

export function isSnapshot(value: unknown, gameId: string): value is Snapshot {
  const s = value as Partial<Snapshot> | null
  return (
    !!s &&
    s.version === SNAPSHOT_VERSION &&
    s.game === gameId &&
    typeof s.exportedAt === 'string' &&
    Array.isArray(s.decks) &&
    s.decks.length > 0 &&
    Array.isArray(s.sets) &&
    Array.isArray(s.printings)
  )
}

/** A snapshot's row as the rest of the app reads rows. */
export const deckRowOf = (row: SnapshotRow): DeckRow => ({ ...row, firstAdded: null, lastUpdated: null })
