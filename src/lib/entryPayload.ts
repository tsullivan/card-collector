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
  }
}
