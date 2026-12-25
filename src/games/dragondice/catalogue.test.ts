/** The catalogue that `scripts/dice/export.py` writes. */
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { ELEMENTS } from './elements.ts'
import { catalogue, die, index, isPicture, PUBLIC } from './fixtures.ts'
import { fake } from './fake.ts'
import { meta } from './meta.ts'

const { dice, groups } = catalogue
const countOf = (values: string[]) => {
  const counts: Record<string, number> = {}
  for (const v of values) counts[v] = (counts[v] ?? 0) + 1
  return counts
}

describe('the catalogue', () => {
  test('has every die once: the IDs are in people’s sheets, and a name opens one die', () => {
    expect(new Set(dice.map((d) => d.id)).size).toBe(dice.length)
    expect(new Set(dice.map((d) => d.name)).size).toBe(dice.length)
    // The ID is part of a sheet's Key, which is split at each "|".
    expect(dice.filter((d) => !/^[a-z0-9-]+$/.test(d.id))).toEqual([])
  })

  test('has as many of each as it should', () => {
    expect(countOf(dice.map((d) => d.kind))).toEqual({ unit: 383, dragon: 44, terrain: 76, item: 105 })
    const inGroup = countOf(dice.map((d) => d.group))
    const species = groups.slice(0, 12).map((g) => g.code)
    expect(species).toEqual([
      'amazons', 'coral-elves', 'dwarves', 'feral', 'firewalkers', 'frostwings', 'goblins', 'lava-elves', 'scalders',
      'swamp-stalkers', 'treefolk', 'undead',
    ])
    expect(species.map((code) => inGroup[code])).toEqual(species.map(() => 20))
    expect(inGroup).toMatchObject({ dragonkin: 65, eldarim: 78, drakes: 22, wyrms: 22, items: 105 })
  })

  test('puts every die in a known group and kind, with known elements', () => {
    const codes = new Set(groups.map((g) => g.code))
    const kinds = new Set(meta.kinds.map((k) => k.id))
    expect(dice.filter((d) => !codes.has(d.group) || !kinds.has(d.kind))).toEqual([])
    expect(dice.flatMap((d) => d.elements ?? []).filter((e) => !ELEMENTS[e])).toEqual([])
    expect(groups.filter((g) => g.parent && !codes.has(g.parent))).toEqual([])
  })

  test('has a picture of every die, and of every face but two', () => {
    expect(index.printings.filter((p) => !isPicture(p.images[0]!.large)).map((p) => p.name)).toEqual([])
    const faces = index.printings.flatMap((p) => p.sides!.map(([words, icon]) => ({ die: p.name, words, icon })))
    expect(faces.filter((f) => !f.words)).toEqual([])
    expect(faces.filter((f) => !isPicture(f.icon)).map((f) => `${f.die}: ${f.words}`)).toEqual(['Smolderer: Magic 4', 'Smolderer: Magic 3'])
  })

  test('brings no picture it doesn’t use', () => {
    const used = new Set(dice.flatMap((d) => [d.art, ...d.faces.map(([, icon]) => icon)]).filter(Boolean).map((icon) => `${icon}.svg`))
    const files = readdirSync(join(PUBLIC, 'dice-art'))
    expect(files.filter((f) => !used.has(f))).toEqual([])
  })

  test('has a unit’s health as its points, and none for what a force doesn’t count', () => {
    for (const d of dice) {
      if (d.group === 'dragonkin' || d.kind === 'dragon' || d.kind === 'terrain') expect(d.points, d.id).toBeUndefined()
      else if (d.kind === 'unit') expect(d.points, d.id).toBe(d.health)
      else expect(d.points, d.id).toBeGreaterThan(0)
    }
  })

  test('has the source’s mistakes put right', () => {
    const sides = (name: string) => die(name).sides!.map(([words]) => words)
    expect(sides('Dragonlord')).toEqual(expect.arrayContaining(['Cantrip', 'Fly', 'Smite', 'Sneak Attack', 'Tame a Dragon']))
    expect(sides('Dragonne Knight')).toContain('Paw 6')
    expect(sides('Dragonstaff (Air)')).toContain('Summon Dragon')
    // It called these Forest, with elements that didn't match.
    expect(index.printings.filter((p) => /forest/i.test(p.name))).toEqual([])
  })
})

test('the sample sheets only name dice that exist', () => {
  for (const { name, kind = 'unit' } of Object.values(fake.samples).flat()) expect(die(name).kind, name).toBe(kind)
})
