import { describe, expect, test } from 'vitest'
import { game } from '../../games/current.ts'
import { indexFile, printing, setMap, token } from '../../test/fixtures.ts'
import { initialHighlight, defaultFinish, defaultLanguage, languageChoices, priceFor, variantBadges } from '../cards.ts'
import { backoffDelay } from '../backoff.ts'
import { parseQuery } from '../parseQuery.ts'
import { filterPrintings, sortedPrintings, suggest } from '../suggestions.ts'
import { sameSetVersions, versionLabel } from '../versions.ts'
import { DATA_ERROR_MESSAGE, loadCardData, prepareCardData } from './load.ts'
import { buildSetNumberIndex, comparePrintings, findBySetNumber } from './lookup.ts'
import { searchNames } from './rank.ts'
import { preferredSetFor } from './sets.ts'

describe('loading', () => {
  const load = (response: Response) => loadCardData((async () => response) as typeof fetch)

  test.each([
    ['missing', new Response('Not found', { status: 404 })],
    ['an HTML page', new Response('<!doctype html><html></html>')],
    ['the wrong version', Response.json({ ...indexFile([printing('m10', '1')]), schemaVersion: 0 })],
  ])('a file that is %s shows the data error', async (_label, response) => {
    await expect(load(response)).rejects.toThrow(DATA_ERROR_MESSAGE)
  })

  test('loads and groups a valid file', async () => {
    const data = await load(Response.json(indexFile([printing('m10', '1')])))
    expect(data.names).toHaveLength(1)
  })
})

describe('names', () => {
  // Ranks are real values from Scryfall's data.
  const card = (name: string, rank?: number, set = 'fdc', num = name) =>
    printing(set, num, name, rank === undefined ? {} : { rank })
  const data = prepareCardData(
    indexFile([
      card('Lightning Bolt', 159),
      card('Bolt Bend', 1200),
      card('Boltwave', 900),
      card('Lightning Boltcaster Test'),
      card('Treasure'),
      card('Treasure Vault', 300),
      card('Dwarven Treasurebolt', 20000),
      card('Fire // Ice', 500),
      card('Ice', 9000),
      card('Æther Vial', 400),
      card('Sol Ring // Sol Ring', undefined, 'slc', '1'),
      card('Sol Ring', 1, 'fdc', '2'),
      token('tm10', '3', 'Treasure'),
      token('tgk1', '4', ['Goblin', 'Soldier']),
      ...Array.from({ length: 12 }, (_, i) => card(`Zombie Lord ${i}`, 100 + i)),
      ...['Zombie', 'Zombie Army', 'Zombie Giant', 'Zombie Knight'].map((n, i) =>
        token('tm10', `z${i}`, i === 0 ? 'Zombie Horror' : n),
      ),
    ]),
  )
  const names = (q: string) => searchNames(data.names, q).map((e) => `${e.name}${e.kind === 'token' ? ' [T]' : ''}`)

  test('ranks the most popular word-start match first', () => {
    expect(names('bolt')[0]).toBe('Lightning Bolt')
  })

  test('every typed word starts a word in the name', () => {
    expect(names('li bo')[0]).toBe('Lightning Bolt')
  })

  test('matches inside a word rank last', () => {
    expect(names('bolt').at(-1)).toBe('Dwarven Treasurebolt')
  })

  test('exact full names come before exact face names', () => {
    expect(names('ice').slice(0, 2)).toEqual(['Ice', 'Fire // Ice'])
  })

  test('ignores case, accents and punctuation', () => {
    expect(names('AETHER vial')).toEqual(['Æther Vial'])
    expect(names('fire/ice')[0]).toBe('Fire // Ice')
  })

  test('lists the Treasure token before the unranked Treasure card', () => {
    expect(names('treasure').slice(0, 2)).toEqual(['Treasure [T]', 'Treasure'])
  })

  test('finds either face of a double-faced token', () => {
    expect(names('goblin')).toEqual(['Goblin [T]'])
    expect(names('soldier')).toEqual(['Soldier [T]'])
  })

  test('keeps up to three places for tokens', () => {
    const result = names('zombie')
    expect(result).toHaveLength(10)
    expect(result.filter((n) => n.endsWith('[T]'))).toHaveLength(3)
  })

  test('groups reversible cards with identical face names', () => {
    expect(data.namesByKey.get('card|Sol Ring')!.printings).toHaveLength(2)
    expect(data.namesByKey.has('card|Sol Ring // Sol Ring')).toBe(false)
  })
})

describe('parseQuery', () => {
  test.each([
    ['3x bolt', 3, 'bolt', null],
    ['3 bolt', 3, 'bolt', null],
    ['m10 146', null, 'm10 146', { set: 'm10', num: '146' }],
    ['tm10 1', null, 'tm10 1', { set: 'tm10', num: '1' }],
    ['plst CLB-187', null, 'plst CLB-187', { set: 'plst', num: 'CLB-187' }],
    ['1996 World Champion', null, '1996 World Champion', null],
    ['2x2 100', null, '2x2 100', { set: '2x2', num: '100' }],
    ['2xm 100', null, '2xm 100', { set: '2xm', num: '100' }],
    ['3 m10 146', 3, 'm10 146', { set: 'm10', num: '146' }],
    ['bolt', null, 'bolt', null],
  ])('%s', (input, qty, text, lookup) => {
    expect(parseQuery(input)).toEqual({ qty, text, lookup })
  })
})

describe('lookup', () => {
  const data = prepareCardData(
    indexFile([
      printing('plst', 'CLB-187'),
      printing('m10', '1', 'Ajani Goldmane'),
      token('tm10', '1', 'Avatar'),
    ]),
  )
  const find = (set: string, num: string) =>
    findBySetNumber(data.bySetNumber, data.sets, set, num).map((p) => p.name)

  test('ignores case', () => {
    expect(find('plst', 'clb-187')).toEqual(['Lightning Bolt'])
    expect(find('PLST', 'CLB-187')).toEqual(['Lightning Bolt'])
  })

  test('prefers exact case, and otherwise returns every match', () => {
    const index = buildSetNumberIndex([printing('x', '1a'), printing('x', '1A', 'Other')])
    expect(findBySetNumber(index, setMap, 'x', '1A').map((p) => p.num)).toEqual(['1A'])
    const mixed = buildSetNumberIndex([printing('x', '1ab'), printing('x', '1AB', 'Other')])
    expect(findBySetNumber(mixed, setMap, 'x', '1Ab')).toHaveLength(2)
  })

  test('a parent set lookup returns the card, then the token', () => {
    expect(find('m10', '1')).toEqual(['Ajani Goldmane', 'Avatar'])
    expect(find('tm10', '1')).toEqual(['Avatar'])
  })

  test('a lookup that finds nothing falls back to name search', () => {
    expect(suggest(data, 'ajani 9999')).toMatchObject({ items: [], noLookupMatch: true })
    const numbered = prepareCardData(indexFile([printing('m10', '5', 'Agent 47x')]))
    const result = suggest(numbered, 'agent 47x')
    expect(result.noLookupMatch).toBe(false)
    expect(result.items.map((i) => i.type)).toEqual(['name'])
  })
})

describe('versions', () => {
  const data = prepareCardData(
    indexFile([
      printing('m10', '350', 'Lightning Bolt', { border: 'borderless', fullArt: true }),
      printing('m10', '146'),
      printing('m10', '20', 'Lightning Bolt', { lang: 'ja' }),
      printing('fdc', '163'),
      token('tm10', '2', 'Soldier'),
      token('tm10', '10', 'Soldier', {
        faces: [{ name: 'Soldier', typeLine: 'Token', stats: '2/2', colors: 'Red', text: '' }],
      }),
      token('tm10', '3', ['Goblin', 'Soldier']),
    ]),
  )
  const byId = (id: string) => data.names.flatMap((n) => n.printings).find((p) => p.id === id)!
  const labels = (id: string) =>
    sameSetVersions(data, byId(id)).map((p) => versionLabel(p))

  test('lists the same set only, in number order', () => {
    expect(labels('m10-146')).toEqual([
      '#20 Regular · Japanese (ja)',
      '#146 Regular',
      '#350 Borderless, Full art',
    ])
    expect(labels('fdc-163')).toEqual(['#163 Regular'])
  })

  test('tokens need the same full name, and show power, toughness and color', () => {
    expect(labels('tm10-2')).toEqual(['#2 Regular · 1/1 White', '#10 Regular · 2/2 Red'])
    expect(labels('tm10-3')).toEqual(['#3 Regular · 1/1 White // 1/1 White'])
  })
})

describe('cards and sets', () => {
  test('prices follow the finish and may be blank', () => {
    const p = printing('m10', '1', 'x', { prices: { nonfoil: '1.00' } })
    expect(priceFor(p, 'nonfoil')).toBe('1.00')
    expect(priceFor(p, 'foil')).toBe('')
  })

  test('default finish and language', () => {
    expect(defaultFinish(printing('m10', '1', 'x', { finishes: ['etched', 'foil'] }))).toBe('foil')
    expect(defaultFinish(printing('m10', '1', 'x', { finishes: ['etched'] }))).toBe('etched')
    expect(defaultLanguage(printing('m10', '1'), 'de')).toBe('de')
    const quenya = printing('m10', '1', 'x', { lang: 'qya' })
    expect(defaultLanguage(quenya, 'de')).toBe('qya')
    expect(languageChoices(quenya)).toContain('qya')
  })

  test('badges', () => {
    const p = printing('m10', '1', 'x', {
      finishes: ['foil'], border: 'borderless', effects: ['showcase', 'extendedart'], fullArt: true, promo: true,
    })
    expect(variantBadges(p)).toEqual(['Foil only', 'Borderless', 'Showcase', 'Extended art', 'Full art', 'Promo'])
  })

  test('maps token sets to parents, including other code shapes', () => {
    expect(preferredSetFor(token('tm10', '1', 'a'), setMap)).toBe('m10')
    expect(preferredSetFor(token('smsh', '1', 'a'), setMap)).toBe('msh')
    expect(preferredSetFor(token('tgk1', '1', 'a'), setMap)).toBe('tgk1')
    expect(preferredSetFor(printing('tm10', '1'), setMap)).toBe('tm10')
    expect(game.companionSet('m10', setMap)).toBe('tm10')
    expect(game.companionSet('msh', setMap)).toBeUndefined()
  })

  test('orders newest first, then set, then natural collector number', () => {
    const list = [
      printing('m10', '10'),
      printing('m10', '2'),
      printing('abc', '5'),
      printing('zzz', '1', 'x', { released: '2020-01-01' }),
    ].sort(comparePrintings)
    expect(list.map((p) => p.id)).toEqual(['zzz-1', 'abc-5', 'm10-2', 'm10-10'])
  })

  const highlighted = (list: ReturnType<typeof printing>[], options = {}) =>
    list[initialHighlight(list, setMap, options)].id

  test('highlights a lookup hit, then the preferred set', () => {
    const list = [
      printing('fdc', '1'),
      printing('m10', '300', 'x', { promo: true }),
      printing('m10', '20'),
      printing('m10', '100'),
      printing('m10', '3', 'x', { border: 'borderless' }),
    ]
    expect(highlighted(list, { hitId: 'm10-100', preferred: 'fdc' })).toBe('m10-100')
    // Several matches: regular first, then the lowest number.
    expect(highlighted(list, { preferred: 'm10' })).toBe('m10-20')
    expect(highlighted(list, { preferred: 'xyz' })).toBe('fdc-1')
  })

  test('the default skips special printings and falls back to the first', () => {
    const special = [
      printing('slc', '1'),
      printing('plst', '2'),
      printing('m10', '3', 'x', { promo: true }),
      printing('m10', '4', 'x', { border: 'borderless' }),
      printing('m10', '5', 'x', { effects: ['showcase'] }),
      printing('m10', '6', 'x', { fullArt: true }),
    ]
    expect(highlighted([...special, printing('fdc', '163')])).toBe('fdc-163')
    expect(highlighted(special)).toBe('slc-1')
  })

  test("a token uses its parent set's type", () => {
    expect(token('tm10', '1', 'a').regular).toBe(true)
    expect(token('tgk1', '1', 'a').regular).toBeUndefined()
  })

  test('filters by set, parent set, set name, number, power/toughness and color', () => {
    const list = [token('tm10', '2', 'Soldier'), token('tgk1', '4', ['Goblin', 'Soldier']), printing('fdc', '20')]
    const filtered = (q: string) => filterPrintings(list, q, setMap).map((p) => p.set)
    expect(filtered('m10')).toEqual(['tm10'])
    expect(filtered('guild kit')).toEqual(['tgk1'])
    expect(filtered('4')).toEqual(['tgk1'])
    expect(filtered('1/1')).toEqual(['tm10', 'tgk1'])
    expect(filtered('white')).toEqual(['tm10', 'tgk1'])
    expect(filtered('')).toHaveLength(3)
  })

  test('filters by the labels under a tile', () => {
    const list = [
      printing('m10', '1', 'x', { border: 'borderless' }),
      printing('m10', '2', 'x', { effects: ['extendedart'] }),
      printing('m10', '3', 'x'),
    ]
    const filtered = (q: string) => filterPrintings(list, q, setMap).map((p) => p.num)
    expect(filtered('borderless')).toEqual(['1'])
    expect(filtered('extended art')).toEqual(['2'])
  })

  test('backoff doubles up to the cap, with jitter', () => {
    expect(backoffDelay(0, () => 1)).toBe(1000)
    expect(backoffDelay(3, () => 0)).toBe(4000)
    expect(backoffDelay(20, () => 1)).toBe(30_000)
  })
})

describe('set code search', () => {
  const data = prepareCardData({
    ...indexFile([
      printing('m10', '146', 'Lightning Bolt'),
      printing('m10', '2', 'Angel of Mercy'),
      printing('lea', '161', 'Lightning Bolt'),
      printing('one', '5', 'Ring Mouse'),
      printing('ltr', '246', 'The One Ring'),
      token('tm10', '1', 'Avatar'),
    ]),
  })
  const found = (text: string) =>
    suggest(data, text).items.map((i) => {
      const set = i.type !== 'lookup' && i.set ? ` [${i.set}]` : ''
      return `${i.type} ${i.entry.name}${set}`
    })

  test('a set code lists the set, cards in number order before tokens', () => {
    const [first] = suggest(data, 'M10').items
    expect(first).toMatchObject({ type: 'set', set: 'm10' })
    expect(sortedPrintings(first.entry).map((p) => p.name)).toEqual([
      'Angel of Mercy',
      'Lightning Bolt',
      'Avatar',
    ])
  })

  test('a name lists every set; a name and a code, only that set', () => {
    const [all] = suggest(data, 'lightning bolt').items
    expect(all.entry.printings).toHaveLength(2)
    for (const text of ['lightning bolt m10', 'm10 bolt']) {
      const [only] = suggest(data, text).items
      expect(only).toMatchObject({ type: 'name', set: 'm10' })
      expect(only.entry.printings.map((p) => p.set)).toEqual(['m10'])
    }
    expect(found('avatar m10')).toEqual(['name Avatar [m10]'])
  })

  test('a name containing a set code comes before the set reading', () => {
    expect(found('one ring')).toEqual(['name The One Ring', 'name Ring Mouse [one]'])
  })

  test('a set code offers its own set before sets whose names begin with it', () => {
    const named = prepareCardData({
      ...indexFile([printing('dom', '1', 'Karn'), printing('dmu', '1', 'Jaya'), printing('dmu', '2', 'Dominaria')]),
      sets: [
        { code: 'dom', name: 'Dominaria', type: 'expansion' },
        { code: 'dmu', name: 'Dominaria United', type: 'expansion' },
      ],
    })
    const keys = (text: string) => suggest(named, text).items.map((i) => i.key)
    expect(keys('dom').slice(0, 2)).toEqual(['set|dom', 'set|dmu'])
    // A card's full name still comes first, then the set with that name, then longer ones.
    expect(keys('dominaria')).toEqual(['card|Dominaria', 'set|dom', 'set|dmu'])
    expect(suggest(named, 'dominaria united').items[0]!.entry.name).toMatch(/^Dominaria United \(\d{4}\)$/)
  })

  test('the whole-set filter matches names and numbers', () => {
    const [set] = suggest(data, 'm10').items
    const filter = (text: string) =>
      filterPrintings(sortedPrintings(set.entry), text, data.sets, true).map((p) => p.name)
    expect(filter('angel')).toEqual(['Angel of Mercy'])
    expect(filter('146')).toEqual(['Lightning Bolt'])
  })
})
