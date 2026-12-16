/** Builds what gets queued for the sheet. Every way of adding uses this. */
import { detailsText, priceFor } from './cards.ts'
import type { Condition } from './cards.ts'
import { kindOf } from './data/kinds.ts'
import type { SetMap } from './data/sets.ts'
import type { Finish, Printing } from './data/types.ts'
import type { EntryPayload } from './sheets/transport.ts'

export interface EntrySettings {
  qty: number
  finish: Finish
  condition: Condition
  language: string
}

/** Where an entry goes: a deck tab in one of the Google spreadsheets. */
export interface Target {
  deck: string
  sheetId: string
  sheetName: string
}

export function buildPayload(
  printing: Printing,
  sets: SetMap,
  settings: EntrySettings,
  target: Target,
): EntryPayload {
  return {
    cardId: printing.id,
    name: printing.name,
    kind: kindOf(printing.kind).label,
    details: detailsText(printing),
    set: printing.set,
    setName: sets.get(printing.set)?.name ?? '',
    collectorNumber: printing.num,
    finish: settings.finish,
    condition: settings.condition,
    language: settings.language,
    quantity: settings.qty,
    priceUsd: priceFor(printing, settings.finish),
    cardUrl: printing.url,
    imageUrl: printing.images[0]?.normal ?? '',
    deck: target.deck,
    sheetId: target.sheetId,
    sheetName: target.sheetName,
  }
}

/**
 * One more card, based on an earlier entry, in the same deck and sheet. Without card data
 * for the printing, the earlier entry's price and card fields are kept, and so
 * is its finish.
 */
export function copyPayload(
  original: EntryPayload,
  printing: Printing | null,
  sets: SetMap | null,
  choice: Omit<EntrySettings, 'qty'>,
): EntryPayload {
  if (printing && sets) return buildPayload(printing, sets, { ...choice, qty: 1 }, original)
  return {
    ...original,
    quantity: 1,
    condition: choice.condition,
    language: choice.language,
  }
}
