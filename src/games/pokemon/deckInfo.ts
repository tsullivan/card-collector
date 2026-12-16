/** What a Pokémon deck holds: its card types, Pokémon stages and types, Trainers and Energy. */
import type { OwnedCard } from '../../lib/owned.ts'
import type { InfoSection, Tally } from '../game.ts'
import { ENERGY_TYPES } from './transform.ts'

/** Stages that every list shows, as deck building turns on them. */
const MAIN_STAGES = ['Basic', 'Stage 1', 'Stage 2']
const UNKNOWN = 'Not recorded'

const byCount = (a: Tally, b: Tally) => b.cards - a.cards || a.label.localeCompare(b.label)

/** Where a value comes in a fixed order, with anything else after it. */
const place = (order: string[], label: string) => {
  const at = order.indexOf(label)
  return at < 0 ? order.length : at
}

const add = (counts: Map<string, number>, key: string, n: number) => counts.set(key, (counts.get(key) ?? 0) + n)

/** Each group with the names that make it up, most cards first. */
function groups(byGroup: Map<string, Map<string, number>>) {
  return [...byGroup]
    .map(([label, names]) => {
      const list = [...names].map(([name, cards]) => ({ label: name, cards })).sort(byCount)
      return { label, cards: list.reduce((sum, n) => sum + n.cards, 0), names: list }
    })
    .sort(byCount)
}

export function deckInfo(owned: OwnedCard[]): InfoSection[] {
  let pokemon = 0
  let trainers = 0
  let energy = 0
  /** Rows the card data lacks, so their types aren't known. */
  let unknown = 0
  const stages = new Map<string, number>()
  const types = new Map<string, number>()
  const trainerKinds = new Map<string, Map<string, number>>()
  const energyKinds = new Map<string, Map<string, number>>()

  const addName = (into: Map<string, Map<string, number>>, group: string, name: string, n: number) => {
    const names = into.get(group) ?? new Map<string, number>()
    add(names, name, n)
    into.set(group, names)
  }

  for (const card of owned) {
    const n = card.quantity
    const printing = card.printing
    if (!printing) {
      unknown += n
      continue
    }
    const [supertype, subtype] = printing.type.split(' — ')
    if (supertype === 'Trainer') {
      trainers += n
      addName(trainerKinds, subtype || 'Other', card.name, n)
    } else if (supertype === 'Energy') {
      energy += n
      addName(energyKinds, subtype === 'Basic' ? 'Basic Energy' : 'Special Energy', card.name, n)
    } else {
      pokemon += n
      add(stages, printing.facts?.find(([label]) => label === 'Stage')?.[1] ?? UNKNOWN, n)
      add(types, printing.colors?.join(' / ') || UNKNOWN, n)
    }
  }

  const cardTypes: Tally[] = [
    { label: 'Pokémon', cards: pokemon },
    { label: 'Trainers', cards: trainers },
    { label: 'Energy', cards: energy },
  ]
  if (unknown) cardTypes.push({ label: 'Not in card data', cards: unknown })

  const otherStages = [...stages.keys()].filter((s) => !MAIN_STAGES.includes(s)).sort()

  return [
    { type: 'counts', title: 'Card types', rows: cardTypes },
    {
      type: 'counts',
      title: 'Pokémon stages',
      rows: [...MAIN_STAGES, ...otherStages].map((label) => ({ label, cards: stages.get(label) ?? 0 })),
    },
    {
      type: 'bars',
      title: 'Pokémon types',
      // In the usual order, then dual types and the unrecorded.
      rows: [...types]
        .map(([label, cards]) => ({ label, cards }))
        .sort((a, b) => place(ENERGY_TYPES, a.label) - place(ENERGY_TYPES, b.label) || a.label.localeCompare(b.label)),
      empty: 'No Pokémon.',
    },
    { type: 'groups', title: 'Trainers', groups: groups(trainerKinds), empty: 'No Trainers.' },
    { type: 'groups', title: 'Energy', groups: groups(energyKinds), empty: 'No Energy.' },
  ]
}
