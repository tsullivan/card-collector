/** What a force adds up to: its points, by species and class, and the dragons it needs. */
import type { Printing } from '../../lib/data/types.ts'
import type { OwnedCard } from '../../lib/owned.ts'
import type { InfoSection, Tally } from '../game.ts'
import { factOf } from './transform.ts'

/** A force brings one dragon for each of these, or part of one. */
const POINTS_PER_DRAGON = 24

const isMediumEquipment = (printing: Printing) =>
  factOf(printing, 'Class') === 'Equipment' && factOf(printing, 'Size') === 'Medium'

const byCount = (a: Tally, b: Tally) => b.cards - a.cards || a.label.localeCompare(b.label)

export function deckInfo(owned: OwnedCard[]): InfoSection[] {
  const groups = new Map<string, Tally>()
  const classes = new Map<string, Tally>()
  const others = new Map<string, Tally>()
  const add = (tallies: Map<string, Tally>, label: string, n: number, colors?: string[]) => {
    const tally = tallies.get(label) ?? { label, cards: 0, ...(colors ? { colors } : {}) }
    tally.cards += n
    // A band only where everything under the label shares it, as a species does.
    if (tally.colors?.join() !== colors?.join()) delete tally.colors
    tallies.set(label, tally)
  }
  let points = 0
  let dragons = 0
  /** Medium equipment, which costs three points a pair. */
  let mediums = 0
  /** Rows the dice data lacks. */
  let unknown = 0

  for (const { printing, quantity, setName } of owned) {
    if (!printing) {
      unknown += quantity
      continue
    }
    const each = Number(factOf(printing, 'Points'))
    if (each) {
      // The first of a pair is two points and the second one, whichever dice they are.
      const medium = isMediumEquipment(printing)
      const cost = medium ? Math.ceil(((mediums + quantity) * 3) / 2) - Math.ceil((mediums * 3) / 2) : each * quantity
      if (medium) mediums += quantity
      points += cost
      add(groups, setName, cost, printing.colors)
      add(classes, factOf(printing, 'Class'), cost)
      continue
    }
    if (printing.kind === 'dragon') dragons += quantity * (printing.colors?.[0] === 'white' ? 2 : 1)
    add(others, printing.kind === 'dragon' ? 'Dragons' : printing.kind === 'terrain' ? `${factOf(printing, 'Class')}s` : 'Dragonkin', quantity)
  }

  const none = 'No units or items.'
  return [
    {
      title: 'Points',
      type: 'counts',
      rows: [
        { label: 'Total points', cards: points },
        { label: 'Dragons needed', cards: Math.ceil(points / POINTS_PER_DRAGON) },
        { label: 'Dragons here', cards: dragons },
      ],
      note: [
        `One dragon for each ${POINTS_PER_DRAGON} points or part of that. A White Dragon counts as two. Units and items have points; dragons, Dragonkin and terrains don’t.`,
        unknown ? `${unknown} not in the dice data.` : '',
      ].filter(Boolean).join(' '),
    },
    { title: 'Points by species', type: 'bars', rows: [...groups.values()].sort(byCount), empty: none },
    { title: 'Points by class', type: 'bars', rows: [...classes.values()].sort(byCount), empty: none },
    ...(others.size ? [{ title: 'Dice without points', type: 'counts' as const, rows: [...others.values()].sort(byCount) }] : []),
  ]
}
