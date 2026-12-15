import { describe, expect, test } from 'vitest'
import { rawCard } from '../../test/fixtures.ts'
import { classify, transform } from './transform.ts'

const TODAY = '2026-11-28'

describe('transform', () => {
  test.each([
    ['digital', { digital: true }],
    ['not on paper', { games: ['arena'] }],
    ['unreleased', { released_at: '2026-11-29' }],
    ['an emblem', { layout: 'emblem' }],
    ['art series', { layout: 'art_series' }],
  ])('excludes a record that is %s', (_label, overrides) => {
    expect(transform(rawCard(overrides), TODAY)).toBeNull()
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
    expect(transform(rawCard({ colors: ['R'] }), TODAY)!.colors).toEqual(['R'])
    expect(transform(rawCard({ colors: [] }), TODAY)!.colors).toBeUndefined()
    const faces = rawCard({ layout: 'modal_dfc', card_faces: [{ colors: ['W'] }, { colors: ['B'] }] })
    expect(transform(faces, TODAY)!.colors).toEqual(['W'])
  })

  test('keeps the type line, joining the faces when there is no top-level one', () => {
    expect(transform(rawCard({ type_line: 'Legendary Creature — Human Wizard' }), TODAY)!.type).toBe(
      'Legendary Creature — Human Wizard',
    )
    const faces = rawCard({
      layout: 'transform',
      type_line: undefined,
      card_faces: [{ type_line: 'Creature — Human Werewolf' }, { type_line: 'Creature — Werewolf' }],
    })
    expect(transform(faces, TODAY)!.type).toBe('Creature — Human Werewolf // Creature — Werewolf')
  })

  test('keeps a flavor name, from the card or its faces', () => {
    expect(transform(rawCard(), TODAY)!.flavorName).toBeUndefined()
    expect(transform(rawCard({ name: 'Snap', flavor_name: 'Kushala Daora’s Fury' }), TODAY)!.flavorName).toBe(
      'Kushala Daora’s Fury',
    )
    const faces = rawCard({ card_faces: [{ name: 'A', flavor_name: 'Front' }, { name: 'B' }] })
    expect(transform(faces, TODAY)!.flavorName).toBe('Front')
  })

  test('keeps compact prices and finishes', () => {
    const p = transform(rawCard(), TODAY)!
    expect(p.prices).toEqual({ usd: '2.08', usd_foil: '12.50' })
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
    const p = transform(
      rawCard({
        name: 'Goblin // Soldier',
        layout: 'double_faced_token',
        type_line: undefined,
        image_uris: undefined,
        card_faces: [face('Goblin', 'front'), face('Soldier', 'back')],
      }),
      TODAY,
    )!
    expect(p.images.map((i) => i.large)).toEqual(['https://img/front-l.jpg', 'https://img/back-l.jpg'])
    expect(p.faces!.map((f) => [f.name, f.colors, f.text])).toEqual([
      ['Goblin', ['R'], 'Goblin text'],
      ['Soldier', ['W'], 'Soldier text'],
    ])
  })

  test('handles a reversible card with no top-level type line', () => {
    const p = transform(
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
      TODAY,
    )!
    expect(p.kind).toBe('card')
    expect(p.images).toHaveLength(2)
  })

  test('throws when a required field is missing', () => {
    expect(() => transform(rawCard({ collector_number: undefined }), TODAY)).toThrow(/collector_number/)
  })
})
