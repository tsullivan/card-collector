/** Helpers for card tiles. */
import { variantBadges } from '../lib/cards.ts'
import type { Printing, SetInfo } from '../lib/data/types.ts'

/** The element id of a tile, for `aria-activedescendant` and scrolling. */
export const tileId = (id: string) => `tile-${id}`

/** The accessible name of a tile: name, set, number and badges. */
export function tileLabel(printing: Printing, set: SetInfo | undefined, extra: string[] = []): string {
  return [printing.name, set?.name, `${printing.set.toUpperCase()} #${printing.num}`, ...variantBadges(printing), ...extra]
    .filter(Boolean)
    .join(', ')
}
