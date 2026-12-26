/** The shared search, filters, sorting and sheets, run with Dragon Dice in place of the default. */
import '../../test/dragondice.ts'
import { describe, expect, test } from 'vitest'
import { detailsText } from '../../lib/cards.ts'
import { copyText } from '../../lib/codes.ts'
import { prepareCardData } from '../../lib/data/load.ts'
import { DECK_COLUMNS } from '../../lib/google/sheetsApi.ts'
import { isDeckHeader } from '../../lib/google/sheetLayout.ts'
import { describeOwned, filterOwned, ownedCards, searchForSet } from '../../lib/owned.ts'
import { printingFacts } from '../../lib/printingFacts.ts'
import { SEARCH_SHORTCUTS } from '../../lib/shortcuts.ts'
import { SORTS, sortOwned, typeGroupOf } from '../../lib/sortOwned.ts'
import { PRINTING_SORTS, sortPrintings } from '../../lib/sortPrintings.ts'
import { filterPrintings, suggest } from '../../lib/suggestions.ts'
import { versionLabel } from '../../lib/versions.ts'
import { deckRow } from '../../test/fixtures.ts'
import { game as comics } from '../comics/index.ts'
import type { InfoSection } from '../game.ts'
import { game as mtg } from '../mtg/index.ts'
import { game as pokemon } from '../pokemon/index.ts'
import { die, index } from './fixtures.ts'
import { game } from './index.ts'
import { ELEMENTS } from './elements.ts'
import { CLASS_ORDER, factOf, SIZE_ORDER } from './transform.ts'

const data = prepareCardData(index)
const { sets } = data

/** A sheet's rows for these dice. */
const rowsOf = (dice: [name: string, quantity: number, condition?: string][]) =>
  dice.map(([name, quantity, condition = 'NM'], i) => {
    const p = die(name)
    return deckRow({
      row: i + 2, cardId: p.id, name, quantity, condition, finish: 'normal',
      set: p.set, setName: sets.get(p.set)!.name, collectorNumber: '', cardUrl: '', priceUsd: '',
    })
  })
const owned = (...dice: Parameters<typeof rowsOf>[0]) => ownedCards(rowsOf(dice), data)

describe('search', () => {
  const setsFound = (typed: string) =>
    suggest(data, typed).items.flatMap((i) => (i.type === 'set' ? [[i.entry.name, i.entry.printings.length]] : []))

  test('lists a whole species by its name', () => {
    expect(setsFound('amazons')).toEqual([['Amazons', 20]])
    expect(setsFound('coral elves')).toEqual([['Coral Elves', 20]])
    expect(setsFound('dragonkin')).toEqual([['Dragonkin', 65]])
  })

  test('lists one land’s terrains, or all of them', () => {
    expect(setsFound('coastland')).toEqual([['Coastland', expect.any(Number)]])
    expect(setsFound('terrains')).toEqual([['Major and Minor Terrains', 76]])
  })

  test('finds a die by name, and reads no set or number in the words', () => {
    const [first] = suggest(data, 'dawn blade').items
    expect(first).toMatchObject({ type: 'name', entry: { name: 'Dawn Blade (Air)' } })
    expect(suggest(data, 'amazons 7')).toMatchObject({ noLookupMatch: false })
  })

  test('links to a die’s species by name', () => {
    expect(searchForSet(die('Fighter'), sets)).toEqual({ query: 'Coral Elves', pick: 'set|coral-elves' })
  })
})

describe('filters', () => {
  const species = index.printings.filter((p) => p.set === 'coral-elves')
  const names = (filter: string) => filterPrintings(species, filter, sets).map((p) => p.name).sort()

  test('find class, size and health', () => {
    expect(names('cavalry')).toEqual(['Eagle Knight', 'Horseman', 'Knight'])
    expect(names('large missile')).toEqual(['Sharpshooter'])
    expect(names('4 health')).toEqual(['Coral Giant', 'Gryphon', 'Leviathan', 'Sprite Swarm', 'Tako'])
  })

  test('find elements, in Trade too', () => {
    expect(names('water')).toHaveLength(20)
    expect(names('fire')).toEqual([])
    const cards = owned(['Fighter', 1], ['Zombie', 1], ['Wyrm (Ivory/Death)', 1], ['Dawn Blade (Air)', 1])
    expect(filterOwned(cards, 'death', sets).map((c) => c.name)).toEqual(['Wyrm (Ivory/Death)', 'Zombie'])
  })
})

describe('what it leaves out', () => {
  test('no dates, prices, finishes, languages or numbers', () => {
    const sorts = [...SORTS, ...PRINTING_SORTS].map((s) => s.id)
    expect(sorts.filter((id) => /price|released/.test(id))).toEqual([])
    const facts = printingFacts(die('Fighter'))
    expect(facts.printing).toEqual([['Class', 'Heavy Melee'], ['Size', 'Small'], ['Health', '1'], ['Points', '1'], ['Elements', 'Air and Water']])
    expect(facts.source).toEqual([])
    expect(versionLabel(die('Fighter'))).toBe('')
    expect(SEARCH_SHORTCUTS.flat().filter((t) => /finish|number|undefined/.test(t))).toEqual([])
  })

  test('so a copy reads as its species and condition', () => {
    const [card] = owned(['Fighter', 3, 'LP'])
    expect(copyText({ ...card!, finish: 'Normal' })).toBe('Coral Elves · LP')
    expect(describeOwned(card!)).toBe('3× Fighter (Coral Elves, Air and Water, LP)')
  })
})

test('the sheet’s Details column says what the die is', () => {
  expect(detailsText(die('Fighter'))).toBe('Small Heavy Melee, Air and Water')
  expect(detailsText(die('Dawn Blade (Air)'))).not.toMatch(/undefined|, *$/)
})

test('the species sort puts species first, then dragons, terrains and items', () => {
  const cards = owned(['Dawn Blade (Air)', 1], ['Coastland City', 1], ['Drake (White)', 1], ['Zombie', 1], ['Seer', 1], ['Dragonfoal (Air)', 1])
  expect(sortOwned(cards, 'type').map(typeGroupOf)).toEqual([
    'Amazons', 'Undead', 'Dragonkin', 'Dragons: Drakes', 'Coastland', 'Items and Artifacts',
  ])
})

describe('the species sort, within a species', () => {
  const names = ['Archer', 'Tako', 'Fighter', 'Bowman', 'Protector', 'Coral Giant', 'Guard', 'Trooper']
  const byClassAndSize = ['Fighter', 'Trooper', 'Protector', 'Guard', 'Bowman', 'Archer', 'Coral Giant', 'Tako']

  test('goes by class, then size, then name, in Search and Trade', () => {
    expect(SORTS.find((s) => s.id === 'type')!.label).toBe('Species/Class or Land')
    expect(sortPrintings(names.map(die), 'type', sets).map((p) => p.name)).toEqual(byClassAndSize)
    expect(sortOwned(owned(...names.map((n): [string, number] => [n, 1])), 'type').map((c) => c.name)).toEqual(byClassAndSize)
  })

  test('puts a die the data lacks at the end', () => {
    const lost = deckRow({ row: 99, name: 'Aaa', cardId: 'gone', set: 'coral-elves', setName: 'Coral Elves' })
    const cards = ownedCards([lost, ...rowsOf([['Tako', 1], ['Fighter', 1]])], data)
    expect(sortOwned(cards, 'type').map((c) => c.name)).toEqual(['Fighter', 'Tako', 'Aaa'])
  })

  test('knows every class and size', () => {
    const facts = (label: string) => new Set(index.printings.map((p) => factOf(p, label)))
    expect([...facts('Class')].filter((c) => !CLASS_ORDER.includes(c))).toEqual([])
    expect([...facts('Size')].filter((s) => !SIZE_ORDER.includes(s))).toEqual([])
  })
})

describe('a sheet made for another game', () => {
  test('is refused, as each game names its own ID column', () => {
    expect(DECK_COLUMNS).toContain('Dragon Dice ID')
    expect(isDeckHeader(DECK_COLUMNS)).toBe(true)
    for (const other of [mtg, pokemon, comics]) {
      const header = DECK_COLUMNS.map((c) => c.replace(game.source.name, other.source.name))
      expect(header).not.toEqual(DECK_COLUMNS)
      expect(isDeckHeader(header), other.name).toBe(false)
    }
  })
})

describe('a die’s pictures are colored as the die is', () => {
  const colorsOf = (name: string) => game.pictureColors!(die(name))
  const [BLUE, GREEN, RED, YELLOW] = ['air', 'water', 'fire', 'earth'].map((e) => ELEMENTS[e]!.color)

  test('white on their element colors', () => {
    expect(colorsOf('Fighter')).toEqual({ ink: '#ffffff', grounds: [BLUE, GREEN] })
    expect(colorsOf('Drake (Fire)')).toEqual({ ink: '#ffffff', grounds: [RED] })
    expect(colorsOf('Footman')).toEqual({ ink: '#ffffff', grounds: [RED, YELLOW] })
  })

  test('purple for Amazons and Ivory dragons, and light green on black and gray for the Undead', () => {
    expect(colorsOf('Seer')).toEqual({ ink: '#6b21a8', grounds: [ELEMENTS.ivory!.color] })
    expect(colorsOf('Wyrm (Ivory)')).toEqual(colorsOf('Seer'))
    expect(colorsOf('Drake (Ivory/Air)')).toEqual({ ink: '#6b21a8', grounds: [ELEMENTS.ivory!.color, BLUE] })
    expect(colorsOf('Zombie')).toEqual({ ink: '#86efac', grounds: ['#0a0a0a', '#4b5563'] })
    // Other Death dice aren't Undead.
    expect(colorsOf('Dragonfoal (Death)')).toMatchObject({ ink: '#ffffff' })
  })

  test('greenish yellow for Swamp Stalkers', () => {
    expect(colorsOf('Annihilator')).toEqual({ ink: '#eef76a', grounds: [ELEMENTS.death!.color, GREEN] })
    // Not the terrains or items that share their elements.
    expect(colorsOf('Dawn Blade (Water)')).toMatchObject({ ink: '#ffffff' })
  })

  test('equipment and artifacts in their element, and medallions on their metal', () => {
    expect(colorsOf('Dawn Blade (Air)')).toEqual({ ink: '#ffffff', grounds: [BLUE] })
    expect(colorsOf('Dragonstaff (Fire)')).toEqual({ ink: '#ffffff', grounds: [RED] })
    expect(colorsOf('Gold Medallion')).toEqual({ ink: '#111827', grounds: ['#d4a52a'] })
  })

  test('light gray for the Water Sandals, and light tan for the Death Trebuchet', () => {
    expect(colorsOf('Winged Sandals (Water)')).toEqual({ ink: '#d1d5db', grounds: [GREEN] })
    expect(colorsOf('Trebuchet (Death)')).toEqual({ ink: '#e3c699', grounds: [ELEMENTS.death!.color] })
    // Only those two.
    expect(colorsOf('Winged Sandals (Death)')).toMatchObject({ ink: '#ffffff' })
    expect(colorsOf('Trebuchet (Water)')).toMatchObject({ ink: '#ffffff' })
  })

  test('as they come for relics and White dice', () => {
    expect(colorsOf('Earthfang')).toBeNull()
    expect(colorsOf('Drake (White)')).toBeNull()
  })

  test('only in colors the page has a filter for', () => {
    const inks = index.printings.map((p) => game.pictureColors!(p)?.ink).filter(Boolean)
    expect([...new Set(inks)].filter((ink) => !game.inks!.includes(ink!))).toEqual([])
  })
})

test('a unit’s dots are its health, and equipment’s are its size', () => {
  const dots = (name: string) => game.rating!(die(name))?.value
  expect(['Footman', 'Sergeant', 'Warlord', 'Behemoth'].map(dots)).toEqual([1, 2, 3, 4])
  expect(game.rating!(die('Warlord'))).toEqual({ value: 3, of: 4, label: '3 of 4 health' })
  expect(game.rating!(die('Dawn Blade (Air)'))).toEqual({ value: 2, of: 4, label: 'Medium equipment' })
  // Artifacts, dragons and terrains have none.
  expect(['Dragonstaff (Air)', 'Drake (Fire)', 'Coastland City'].map(dots)).toEqual([undefined, undefined, undefined])
})

describe('force info', () => {
  const rows = (section: InfoSection | undefined) =>
    section?.type === 'groups' ? [] : section!.rows.map((r) => [r.label, r.cards])

  test('adds up points by species and class, and the dragons they need', () => {
    const [totals, species, classes, others] = game.deckInfo(
      owned(['Fighter', 3], ['Archer', 2], ['Gryphon', 4], ['Zombie', 2], ['Wyrm (Air/Water)', 1], ['Coastland City', 2], ['Dragonfoal (Air)', 1]),
    )
    // 3 + 4 + 16 + 2: one more than 24, so a second dragon is due.
    expect(rows(totals)).toEqual([['Total points', 25], ['Dragons needed', 2], ['Dragons here', 1]])
    expect(species).toMatchObject({
      rows: [{ label: 'Coral Elves', cards: 23, colors: ['air', 'water'] }, { label: 'Undead', cards: 2 }],
    })
    expect(rows(classes)).toEqual([['Monster', 16], ['Heavy Melee', 5], ['Missile', 4]])
    expect(rows(others)).toEqual([['Major Terrains', 2], ['Dragonkin', 1], ['Dragons', 1]])
  })

  test('needs one dragon for exactly 24 points, and counts a White Dragon as two', () => {
    const [totals] = game.deckInfo(owned(['Gryphon', 6], ['Drake (White)', 1]))
    expect(rows(totals)).toEqual([['Total points', 24], ['Dragons needed', 1], ['Dragons here', 2]])
  })

  test('counts medium equipment as three points a pair, whichever dice they are', () => {
    const mediums = index.printings.filter((p) => detailsText(p).startsWith('Medium Equipment')).map((p) => p.name)
    const total = (dice: [string, number][]) => (rows(game.deckInfo(owned(...dice))[0])[0]![1])
    expect(total([[mediums[0]!, 1]])).toBe(2)
    expect(total([[mediums[0]!, 1], [mediums[1]!, 1]])).toBe(3)
    expect(total([[mediums[0]!, 3]])).toBe(5)
    expect(total([[mediums[0]!, 2], [mediums[1]!, 2]])).toBe(6)
  })

  test('says how many dice it doesn’t know, and copes with none', () => {
    const lost = ownedCards([deckRow({ cardId: 'gone', quantity: 2 })], data)
    expect(game.deckInfo(lost)[0]).toMatchObject({ note: expect.stringContaining('2 not in the dice data.') })
    expect(rows(game.deckInfo([])[0])).toEqual([['Total points', 0], ['Dragons needed', 0], ['Dragons here', 0]])
  })
})
