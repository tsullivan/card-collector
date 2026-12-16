import { describe, expect, test } from 'vitest'
import { rawCard, rawSets } from './fixtures.ts'
import { classify, transform, transformSet } from './transform.ts'

const TODAY = '2026-11-28'
const SETS = new Map(rawSets.map(transformSet).map((s) => [s.code, s]))
const read = (raw: Parameters<typeof transform>[0]) => transform(raw, TODAY, SETS)

describe('transform', () => {
  test.each([
    ['digital', { digital: true }],
    ['not on paper', { games: ['arena'] }],
    ['unreleased', { released_at: '2026-11-29' }],
    ['an emblem', { layout: 'emblem' }],
    ['art series', { layout: 'art_series' }],
  ])('excludes a record that is %s', (_label, overrides) => {
    expect(read(rawCard(overrides))).toBeNull()
  })

  test('includes cards released today, and lands', () => {
    expect(classify(rawCard({ released_at: TODAY }), TODAY)).toBe('card')
    expect(classify(rawCard({ name: 'Forest', type_line: 'Basic Land — Forest' }), TODAY)).toBe('card')
  })

  test('recognizes tokens by layout or by the word Token', () => {
    expect(classify(rawCard({ layout: 'token', type_line: 'Card' }), TODAY)).toBe('token')
    expect(classify(rawCard({ layout: 'double_faced_token' }), TODAY)).toBe('token')
    expect(classify(rawCard({ layout: 'flip', type_line: 'Token Enchantment — Aura Role' }), TODAY)).toBe('token')
    expect(classify(rawCard({ type_line: 'Creature — Lander' }), TODAY)).toBe('card')
    expect(classify(rawCard({ type_line: 'Tokens Matter' }), TODAY)).toBe('card')
  })

  test('keeps a card’s colors, or the front face’s when only the faces have them', () => {
    expect(read(rawCard({ colors: ['R'] }))!.colors).toEqual(['R'])
    expect(read(rawCard({ colors: [] }))!.colors).toBeUndefined()
    const faces = rawCard({ layout: 'modal_dfc', card_faces: [{ colors: ['W'] }, { colors: ['B'] }] })
    expect(read(faces)!.colors).toEqual(['W'])
  })

  test('keeps the type line, joining the faces when there is no top-level one', () => {
    expect(read(rawCard({ type_line: 'Legendary Creature — Human Wizard' }))!.type).toBe(
      'Legendary Creature — Human Wizard',
    )
    const faces = rawCard({
      layout: 'transform',
      type_line: undefined,
      card_faces: [{ type_line: 'Creature — Human Werewolf' }, { type_line: 'Creature — Werewolf' }],
    })
    expect(read(faces)!.type).toBe('Creature — Human Werewolf // Creature — Werewolf')
  })

  test('keeps a flavor name, from the card or its faces', () => {
    expect(read(rawCard())!.flavorName).toBeUndefined()
    expect(read(rawCard({ name: 'Snap', flavor_name: 'Kushala Daora’s Fury' }))!.flavorName).toBe(
      'Kushala Daora’s Fury',
    )
    const faces = rawCard({ card_faces: [{ name: 'A', flavor_name: 'Front' }, { name: 'B' }] })
    expect(read(faces)!.flavorName).toBe('Front')
  })

  test('keeps compact prices and finishes', () => {
    const p = read(rawCard())!
    expect(p.prices).toEqual({ nonfoil: '2.08', foil: '12.50' })
    expect(p.images).toEqual([{ normal: 'https://img/normal.jpg', large: 'https://img/large.jpg' }])
  })

  const face = (name: string, side: string) => ({
    name,
    type_line: `Token Creature — ${name}`,
    power: '1',
    toughness: '1',
    colors: [side === 'front' ? 'R' : 'W'],
    oracle_text: `${name} text`,
    image_uris: { normal: `https://img/${side}-n.jpg`, large: `https://img/${side}-l.jpg` },
  })

  test('reads double-faced details from the faces', () => {
    const p = read(
      rawCard({
        name: 'Goblin // Soldier',
        layout: 'double_faced_token',
        type_line: undefined,
        image_uris: undefined,
        card_faces: [face('Goblin', 'front'), face('Soldier', 'back')],
      }),
    )!
    expect(p.images.map((i) => i.large)).toEqual(['https://img/front-l.jpg', 'https://img/back-l.jpg'])
    expect(p.faces!.map((f) => [f.name, f.stats, f.colors, f.text])).toEqual([
      ['Goblin', '1/1', 'Red', 'Goblin text'],
      ['Soldier', '1/1', 'White', 'Soldier text'],
    ])
  })

  test('handles a reversible card with no top-level type line', () => {
    const p = read(
      rawCard({
        name: 'Sol Ring // Sol Ring',
        layout: 'reversible_card',
        type_line: undefined,
        image_uris: undefined,
        card_faces: [
          { ...face('Sol Ring', 'front'), type_line: 'Artifact' },
          { ...face('Sol Ring', 'back'), type_line: 'Artifact' },
        ],
      }),
    )!
    expect(p.kind).toBe('card')
    expect(p.images).toHaveLength(2)
  })

  test('works out badges, details rows and whether a printing is ordinary', () => {
    expect(read(rawCard())).toMatchObject({ regular: true, facts: [['Layout', 'Normal'], ['Border', 'Black']] })
    expect(read(rawCard())!.badges).toBeUndefined()
    const special = read(
      rawCard({ finishes: ['foil'], border_color: 'borderless', frame_effects: ['showcase', 'etched'], full_art: true, promo: true }),
    )!
    expect(special.badges).toEqual(['Foil only', 'Etched', 'Borderless', 'Showcase', 'Full art', 'Promo'])
    expect(special.regular).toBeUndefined()
    expect(special.facts!.at(-1)).toEqual(['Frame effects', 'Showcase, Etched'])
    // A token goes by its parent set's type.
    expect(read(rawCard({ layout: 'token', set: 'tm10' }))!.regular).toBe(true)
  })

  test('ranks cards, not tokens', () => {
    expect(read(rawCard({ edhrec_rank: 5 }))!.rank).toBe(5)
    expect(read(rawCard({ edhrec_rank: 5, layout: 'token' }))!.rank).toBeUndefined()
  })

  test('throws when a required field is missing', () => {
    expect(() => read(rawCard({ collector_number: undefined }))).toThrow(/collector_number/)
  })
})
