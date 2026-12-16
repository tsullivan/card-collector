/** What a Magic deck holds: its card types, land types and colors. */
import type { OwnedCard } from '../../lib/owned.ts'
import type { InfoSection, Tally } from '../game.ts'
import { colorNames } from './transform.ts'

const WUBRG = ['W', 'U', 'B', 'R', 'G']

/** Sorts one-color before two-color and so on, in WUBRG order, with colorless last. */
function colorOrder(colors: string[]): string {
  return `${colors.length || 9}${colors.map((c) => WUBRG.indexOf(c)).join('')}`
}

const byCount = (a: Tally, b: Tally) => b.cards - a.cards || a.label.localeCompare(b.label)

export function deckInfo(owned: OwnedCard[]): InfoSection[] {
  // These six add up to the deck's cards.
  let lands = 0
  let creatures = 0
  /** Artifacts that are neither lands nor creatures. */
  let artifacts = 0
  let otherSpells = 0
  let tokens = 0
  /** Rows the card data lacks, so their types aren't known. */
  let unknown = 0
  /** By type line, then by name. */
  const landTypes = new Map<string, Map<string, number>>()
  /** Nonland cards by color or color combination. */
  const colorGroups = new Map<string, Tally>()

  for (const card of owned) {
    const n = card.quantity
    if (card.kind.toLowerCase() === 'token' || card.printing?.kind === 'token') {
      tokens += n
      continue
    }
    if (!card.printing) {
      unknown += n
      continue
    }
    // The front face decides, as when the card is in a library or hand.
    const typeLine = card.printing.type.split(' // ')[0]!
    const types = typeLine.split(' — ')[0]!.split(' ')
    if (types.includes('Land')) {
      lands += n
      const names = landTypes.get(typeLine) ?? new Map<string, number>()
      names.set(card.name, (names.get(card.name) ?? 0) + n)
      landTypes.set(typeLine, names)
      continue
    }
    if (types.includes('Creature')) creatures += n
    else if (types.includes('Artifact')) artifacts += n
    else otherSpells += n

    const colors = [...(card.printing.colors ?? [])].sort((a, b) => WUBRG.indexOf(a) - WUBRG.indexOf(b))
    const order = colorOrder(colors)
    const group = colorGroups.get(order) ?? { label: colorNames(colors), cards: 0 }
    group.cards += n
    colorGroups.set(order, group)
  }

  const types: Tally[] = [
    { label: 'Lands', cards: lands },
    { label: 'Creatures', cards: creatures },
    { label: 'Artifacts', cards: artifacts },
    { label: 'Other spells', cards: otherSpells },
  ]
  if (tokens) types.push({ label: 'Tokens', cards: tokens })
  if (unknown) types.push({ label: 'Not in card data', cards: unknown })

  return [
    {
      type: 'counts',
      title: 'Card types',
      rows: types,
      note: 'Each card counts once: artifact creatures as creatures, artifact lands as lands.',
    },
    {
      type: 'groups',
      title: 'Land types',
      // Most cards first.
      groups: [...landTypes]
        .map(([label, names]) => {
          const list = [...names].map(([name, cards]) => ({ label: name, cards })).sort(byCount)
          return { label, cards: list.reduce((sum, l) => sum + l.cards, 0), names: list }
        })
        .sort(byCount),
      empty: 'No lands.',
    },
    {
      type: 'bars',
      title: 'Colors of nonland cards',
      // One color first, then more, then none.
      rows: [...colorGroups].sort(([a], [b]) => a.localeCompare(b)).map(([, tally]) => tally),
      empty: 'No nonland cards.',
    },
  ]
}
