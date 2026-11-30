/** Builds what gets queued for the sheet. Every way of adding uses this. */
import { detailsText, priceFor } from './cards.ts'
import type { Condition } from './cards.ts'
import type { SetMap } from './data/sets.ts'
import type { Finish, Printing } from './data/types.ts'
import type { EntryPayload } from './sheets/transport.ts'

export interface EntrySettings {
  qty: number
  finish: Finish
  condition: Condition
  language: string
}

export function buildPayload(
  printing: Printing,
  sets: SetMap,
  settings: EntrySettings,
  deck: string,
): EntryPayload {
  return {
    scryfallId: printing.id,
    name: printing.name,
    kind: printing.kind === 'token' ? 'Token' : 'Card',
    details: detailsText(printing),
    set: printing.set,
    setName: sets.get(printing.set)?.name ?? '',
    collectorNumber: printing.num,
    finish: settings.finish,
    condition: settings.condition,
    language: settings.language,
    quantity: settings.qty,
    priceUsd: priceFor(printing, settings.finish),
    scryfallUrl: printing.url,
    imageUrl: printing.images[0]?.normal ?? '',
    deck,
  }
}

/**
 * One more card, based on an earlier entry, in the same deck. Without card data
 * for the printing, the earlier entry's price and card fields are kept, and so
 * is its finish.
 */
export function copyPayload(
  original: EntryPayload,
  printing: Printing | null,
  sets: SetMap | null,
  choice: Omit<EntrySettings, 'qty'>,
): EntryPayload {
  if (printing && sets) return buildPayload(printing, sets, { ...choice, qty: 1 }, original.deck)
  return {
    ...original,
    quantity: 1,
    condition: choice.condition,
    language: choice.language,
  }
}
