import { describe, expect, test } from 'vitest'
import { rawGroup, rawPrice, rawProduct } from './fixtures.ts'
import { cardType, parseName, readGroups, readSets, releaseDate, setCodes, setName, transform } from './transform.ts'

const context = { code: 'mew', group: rawGroup() }
const read = (product = rawProduct(), prices = [rawPrice()]) => transform(product, prices, context)

describe('names', () => {
  const name = (full: string, number: string, set = '') => parseName(full, number, set)

  test('drop the number TCGplayer adds, and keep the version apart', () => {
    expect(name('Squirtle - 007/165', '007/165')).toEqual({ name: 'Squirtle', marks: [] })
    expect(name('Pikachu - 025/165 (Master Ball Pattern)', '025/165')).toEqual({ name: 'Pikachu', marks: ['Master Ball Pattern'] })
    expect(name('Chesnaught - XY68 (Prerelease [Staff]', 'XY68')).toEqual({ name: 'Chesnaught', marks: ['Staff', 'Prerelease'] })
    expect(name('Muscle Band - 121/146 - (Pokemon League)', '121/146')).toEqual({ name: 'Muscle Band', marks: ['Pokemon League'] })
    expect(name('Gyarados 21/98', '21/98').name).toBe('Gyarados')
    expect(name('Mew - R/RGB', 'R/RGB').name).toBe('Mew')
    expect(name('Iono - 185/193 - 2024 (Evan Pavelski)', '185/193')).toEqual({ name: 'Iono', marks: ['Evan Pavelski'] })
    expect(name('Victory Medal - 2007-2008', '').marks).toEqual(['2007-2008'])
    expect(name('Charizard ex -196', '196/165').name).toBe('Charizard ex')
  })

  test('spell a name one way, keeping ex and EX apart', () => {
    expect(name('Arceus Lv.X', '95/99').name).toBe('Arceus LV.X')
    expect(name('Ho-oh Ex', '1').name).toBe('Ho-Oh ex')
    expect(name('Ho-Oh EX', '1').name).toBe('Ho-Oh EX')
  })

  test('keep numbers that are part of the name', () => {
    expect(name('Porygon2 - 138 (Cosmos Holo)', '138').name).toBe('Porygon2')
    expect(name('Porygon-Z', '6/100').name).toBe('Porygon-Z')
    expect(name('Pokegear 3.0', '96/102').name).toBe('Pokegear 3.0')
  })

  test('give one name to a basic Energy, and drop a Battle Academy deck', () => {
    expect(name('Basic Fire Energy', '002').name).toBe('Fire Energy')
    expect(name('Basic Fire Energy - Armarouge 2', '', 'Battle Academy 2024').name).toBe('Fire Energy')
    expect(name('Switch - Darkrai Deck', '1', 'Battle Academy').name).toBe('Switch')
  })

  test('keep a bare number only when it is all that tells cards apart', () => {
    expect(name('Pikachu (15)', '15/99').marks).toEqual([])
    expect(name('Water Energy (2)', '').marks).toEqual(['#2'])
  })
})

describe('sets', () => {
  const group = (groupId: number, abbreviation: string, name = abbreviation) => rawGroup({ groupId, abbreviation, name })

  test('give each set its own code, which the oldest of two keeps', () => {
    const codes = setCodes([group(9000, 'ABC'), group(100, 'ABC'), group(1451, 'PR'), group(7, '')])
    expect([...codes]).toEqual(expect.arrayContaining([[100, 'abc'], [9000, 'abc-9000'], [1451, 'xyp'], [7, 'g7']]))
  })

  test('fold a subset into its set, under the set’s name', () => {
    const groups = [group(3020, 'BRS:TG', 'SWSH09: Brilliant Stars Trainer Gallery'), group(2948, 'BRS', 'SWSH09: Brilliant Stars')]
    expect(readSets(groups)).toEqual([{ code: 'brs', name: 'Brilliant Stars', type: 'expansion' }])
  })

  test('shorten set names', () => {
    expect(setName('SV: Scarlet & Violet 151')).toBe('Scarlet & Violet 151')
    expect(setName('ME04: Chaos Rising')).toBe('Chaos Rising')
    expect(setName('XY - Flashfire')).toBe('Flashfire')
    expect(setName('XY Base Set')).toBe('XY Base Set')
  })

  test('date the old sets TCGplayer dates today', () => {
    expect(releaseDate(rawGroup({ groupId: 1422, publishedOn: '2026-12-15T00:00:00' }))).toBe('2004-09-01')
    expect(releaseDate(rawGroup())).toBe('2023-09-22')
  })

  test('leave out sets that aren’t out yet', () => {
    const files = [{ group: rawGroup({ publishedOn: '2027-02-06T00:00:00' }), products: [rawProduct()], prices: [] }]
    expect(readGroups(files, '2026-12-15')).toEqual([])
    expect(readGroups(files, '2027-02-06')).toHaveLength(1)
  })
})

describe('card types', () => {
  test('tell Pokémon, Trainers and Energy apart', () => {
    expect(cardType('Squirtle', { 'Card Type': 'Water', HP: '60', Stage: 'Basic' })).toEqual({ supertype: 'Pokémon', subtype: 'Basic', types: ['Water'] })
    expect(cardType('Sableye', { 'Card Type': 'Darkness Metal', HP: '80', Stage: '1' })).toEqual({ supertype: 'Pokémon', subtype: 'Stage 1', types: ['Darkness', 'Metal'] })
    expect(cardType('Inkay', { HP: '60', Stage: 'Basic' })).toEqual({ supertype: 'Pokémon', subtype: 'Basic', types: [] })
    expect(cardType('Iono', { 'Card Type': 'Trainer - Supporter' })).toMatchObject({ supertype: 'Trainer', subtype: 'Supporter' })
    // A fossil has HP, and is still a Trainer.
    expect(cardType('Dome Fossil', { 'Card Type': 'Item', HP: '40' })).toMatchObject({ supertype: 'Trainer', subtype: 'Item' })
    expect(cardType('Choice Band', { 'Card Type': 'Trainer', Stage: 'Tool' })).toMatchObject({ subtype: 'Pokémon Tool' })
    expect(cardType('Fire Energy', { 'Card Type': 'Basic Energy' })).toEqual({ supertype: 'Energy', subtype: 'Basic', types: ['Fire'] })
    expect(cardType('Fire Energy', { 'Card Type': 'Fire' })).toMatchObject({ supertype: 'Energy', subtype: 'Basic' })
    expect(cardType('Jet Energy', { 'Card Type': 'Special Energy' })).toMatchObject({ supertype: 'Energy', subtype: 'Special' })
  })
})

describe('printings', () => {
  test('carry the generic fields', () => {
    expect(read(rawProduct(), [rawPrice(), rawPrice(502548, 'Reverse Holofoil', null)])).toEqual({
      id: '502548',
      name: 'Squirtle',
      kind: 'card',
      set: 'mew',
      num: '007',
      released: '2023-09-22',
      lang: 'en',
      type: 'Pokémon — Basic — Water',
      colors: ['Water'],
      finishes: ['normal', 'reverse'],
      // The market price, or else the middle one.
      prices: { normal: '0.26', reverse: '0.30' },
      images: [
        {
          normal: 'https://tcgplayer-cdn.tcgplayer.com/product/502548_400w.jpg',
          large: 'https://tcgplayer-cdn.tcgplayer.com/product/502548_in_1000x1000.jpg',
        },
      ],
      url: 'https://www.tcgplayer.com/product/502548',
      regular: true,
      facts: [['Rarity', 'Common'], ['Stage', 'Basic'], ['HP', '60'], ['Type', 'Water'], ['Printed number', '007/165']],
    })
  })

  test('say which version they are', () => {
    const art = read(rawProduct(1, 'Squirtle - 170/165', { Number: '170/165', Rarity: 'Illustration Rare', 'Card Type': 'Water', HP: '60' }))!
    expect(art).toMatchObject({ badges: ['Illustration Rare'], details: 'Illustration Rare' })
    expect(art.regular).toBeUndefined()
    const pattern = read(rawProduct(2, 'Squirtle - 007/165 (Master Ball Pattern)'))!
    expect(pattern.badges).toEqual(['Master Ball Pattern'])
    expect(pattern.regular).toBeUndefined()
    // A stamped or promo set's copy isn't the ordinary one.
    expect(transform(rawProduct(), [], { code: 'm23', group: rawGroup({ name: 'McDonald’s Promos 2023' }) })!.regular).toBeUndefined()
  })

  test('offer every main finish when there’s no price to say which', () => {
    expect(read(rawProduct(), [])).toMatchObject({ finishes: ['normal', 'holo', 'reverse'], prices: {} })
  })

  test('mark a missing number and picture', () => {
    const energy = read(rawProduct(3, 'Fire Energy', { 'Card Type': 'Basic Energy' }, { imageCount: 0 }))!
    expect(energy).toMatchObject({ num: '—', images: [] })
  })

  test('leave out sealed products and code cards', () => {
    expect(read(rawProduct(4, '151 Booster Bundle', {}))).toBeNull()
    expect(read(rawProduct(5, 'Code Card - 151', { Number: '1', Rarity: 'Code Card' }))).toBeNull()
  })
})
