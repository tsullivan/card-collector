/** What a box of comics holds: its publishers and decades, counting each copy. */
import type { OwnedCard } from '../../lib/owned.ts'
import type { InfoSection, Tally } from '../game.ts'

const UNKNOWN = 'Not recorded'

const byCount = (a: Tally, b: Tally) => b.cards - a.cards || a.label.localeCompare(b.label)

const rows = (counts: Map<string, number>): Tally[] =>
  [...counts].map(([label, cards]) => ({ label, cards })).sort(byCount)

export function deckInfo(owned: OwnedCard[]): InfoSection[] {
  const publishers = new Map<string, number>()
  const decades = new Map<string, number>()
  /** Rows the comic data lacks. */
  let unknown = 0
  for (const { printing, quantity } of owned) {
    if (!printing) {
      unknown += quantity
      continue
    }
    publishers.set(printing.type || UNKNOWN, (publishers.get(printing.type || UNKNOWN) ?? 0) + quantity)
    const decade = /^\d{3}/.test(printing.released) ? `${printing.released.slice(0, 3)}0s` : UNKNOWN
    decades.set(decade, (decades.get(decade) ?? 0) + quantity)
  }
  const note = unknown ? `${unknown} not in the comic data` : undefined
  return [
    { title: 'Publishers', type: 'counts', rows: rows(publishers), ...(note ? { note } : {}) },
    { title: 'Decades', type: 'counts', rows: rows(decades).sort((a, b) => a.label.localeCompare(b.label)) },
  ]
}
