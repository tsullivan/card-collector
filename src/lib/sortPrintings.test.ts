import { describe, expect, test } from 'vitest'
import { printing } from '../test/fixtures.ts'
import { sortPrintings } from './sortPrintings.ts'

const a = printing('m10', '1', 'Alpha', { released: '2010-07-16', type: 'Instant', prices: { nonfoil: '5.00' } })
const b = printing('m10', '2', 'Bravo', { released: '2020-01-01', type: 'Creature — Elf', prices: { nonfoil: '0.50' } })
const c = printing('m10', '3', 'Charlie', { released: '', type: 'Land', prices: {} })
const all = [a, b, c]
const names = (sort: Parameters<typeof sortPrintings>[1]) => sortPrintings(all, sort, new Map()).map((p) => p.name)

describe('sorting printings', () => {
  test('best match keeps the order given', () => {
    expect(sortPrintings(all, 'best', new Map())).toBe(all)
  })
  test('by name, release date and price, a missing value last', () => {
    expect(names('name-desc')).toEqual(['Charlie', 'Bravo', 'Alpha'])
    expect(names('released')).toEqual(['Bravo', 'Alpha', 'Charlie'])
    expect(names('released-old')).toEqual(['Alpha', 'Bravo', 'Charlie'])
    expect(names('price')).toEqual(['Alpha', 'Bravo', 'Charlie'])
    expect(names('price-low')).toEqual(['Bravo', 'Alpha', 'Charlie'])
  })
  test('by name, numbers in a name go in number order', () => {
    const issues = ['10', '2', '1'].map((n) => printing('ac', n, `Action Comics #${n}`))
    const sorted = (sort: 'name' | 'name-desc') => sortPrintings(issues, sort, new Map()).map((p) => p.num)
    expect(sorted('name')).toEqual(['1', '2', '10'])
    expect(sorted('name-desc')).toEqual(['10', '2', '1'])
  })
  test('by type, in set name order, then by name inside a set', () => {
    const sets = new Map([
      ['m10', { code: 'm10', name: 'Magic 2010', type: 'core' }],
      ['ala', { code: 'ala', name: 'Shards of Alara', type: 'expansion' }],
    ])
    const list = [printing('ala', '1', 'Delta'), printing('m10', '2', 'Swamp'), printing('m10', '3', 'Forest')]
    expect(sortPrintings(list, 'type', sets).map((p) => p.name)).toEqual(['Forest', 'Swamp', 'Delta'])
  })
})
