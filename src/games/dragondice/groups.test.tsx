// @vitest-environment jsdom
import '../../test/dragondice.ts'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useRef, useState } from 'react'
import { afterEach, expect, test } from 'vitest'
import { Inks } from '../../components/Inks.tsx'
import { PrintingGrid } from '../../components/PrintingGrid.tsx'
import type { Printing } from '../../lib/data/types.ts'
import type { PrintingSortId } from '../../lib/sortPrintings.ts'
import { sortPrintings } from '../../lib/sortPrintings.ts'
import { die, index } from './fixtures.ts'

afterEach(cleanup)

const sets = new Map(index.sets.map((s) => [s.code, s]))
const nothing = () => {}

function Grid({ dice, sort = 'type' }: { dice: Printing[]; sort?: PrintingSortId }) {
  return (
    <PrintingGrid
      title="Dice" printings={sortPrintings(dice, sort, sets)} total={dice.length} sets={sets} highlightedId={null}
      filter="" filterRef={useRef(null)} columnsRef={useRef(1)} preferred={null} sort={sort} wholeSet
      onSortChange={nothing} onFilterChange={nothing} onHighlight={nothing} onAdd={nothing} onEditDetails={nothing}
      onBack={nothing} onClearPreferred={nothing}
    />
  )
}
const headings = () => [...document.querySelectorAll('[data-group-toggle]')].map((b) => b.getAttribute('aria-label'))
const shown = () => screen.getAllByRole('option').filter((o) => o.closest('[role=listbox]')?.id === 'printing-grid').length

test('a species has a heading for each class, with its dice from small to large', () => {
  render(<Grid dice={index.printings.filter((p) => p.set === 'firewalkers')} />)
  const classes = ['Heavy Melee', 'Light Melee', 'Cavalry', 'Missile', 'Magic']
  expect(headings()).toEqual([
    'Firewalkers, 20 rows',
    ...classes.map((c) => `Firewalkers, ${c}, 3 rows`),
    'Firewalkers, Monster, 5 rows',
  ])
  const names = screen.getAllByRole('option').map((o) => o.getAttribute('aria-label')?.split(',')[0])
  expect(names.filter((n) => ['Sunburst', 'Sunflare', 'Ashbringer'].includes(n!))).toEqual(['Sunburst', 'Sunflare', 'Ashbringer'])
})

test('items and lands have their own, and dragons, which are one kind each, have none', () => {
  render(<Grid dice={['Drake (Fire)', 'Coastland City', 'Coastland Knoll', 'Sight Stone (Air)', 'Dawn Blade (Air)', 'Dragonstaff (Air)'].map(die)} />)
  expect(headings()).toEqual([
    'Dragons: Drakes, 1 rows',
    'Coastland, 2 rows', 'Coastland, Major Terrain, 1 rows', 'Coastland, Minor Terrain, 1 rows',
    'Items and Artifacts, 3 rows', 'Items and Artifacts, Equipment, 2 rows', 'Items and Artifacts, Artifact, 1 rows',
  ])
})

test('a heading closes only its own dice, and a species closes all of its headings', () => {
  render(<Grid dice={['Fighter', 'Trooper', 'Archer', 'Zombie'].map(die)} />)
  const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
  expect(shown()).toBe(4)
  press('Coral Elves, Heavy Melee, 2 rows')
  expect(shown()).toBe(2)
  press('Coral Elves, 3 rows')
  expect(shown()).toBe(1)
  expect(headings()).toEqual(['Coral Elves, 3 rows', 'Undead, 1 rows', expect.stringMatching(/^Undead, .+, 1 rows$/)])
  press('Coral Elves, 3 rows')
  // The one closed before is still closed.
  expect(shown()).toBe(2)
})

/** A grid that keeps its own highlight, laid out in this many columns, which jsdom can't measure. */
function Walk({ dice }: { dice: Printing[] }) {
  const [id, setId] = useState<string | null>(null)
  return (
    <PrintingGrid
      title="Dice" printings={sortPrintings(dice, 'type', sets)} total={dice.length} sets={sets} highlightedId={id}
      filter="" filterRef={useRef(null)} columnsRef={useRef(1)} preferred={null} sort="type" wholeSet
      onSortChange={nothing} onFilterChange={nothing} onHighlight={setId} onAdd={nothing} onEditDetails={nothing}
      onBack={nothing} onClearPreferred={nothing}
    />
  )
}

test('classes side by side are one row to the arrow keys, and a closed one keeps its place', () => {
  // Two Heavy Melee, one Light Melee, three Cavalry and one Missile die.
  const names = ['Fighter', 'Trooper', 'Guard', 'Horseman', 'Knight', 'Eagle Knight', 'Bowman']
  render(<Walk dice={names.map(die)} />)
  screen.getByRole('listbox').style.gridTemplateColumns = '150px 150px 150px 150px'
  const press = (key: string) => fireEvent.keyDown(screen.getByRole('textbox'), { key })
  const on = () => within(screen.getByRole('listbox')).getByRole('option', { selected: true }).getAttribute('aria-label')?.split(',')[0]
  const go = (...keys: string[]) => (keys.forEach(press), on())

  // Heavy and Light Melee share a row, and Cavalry, which doesn't fit beside them, starts one.
  expect(go('ArrowDown', 'ArrowRight', 'ArrowRight')).toBe('Guard')
  expect(go('ArrowDown')).toBe('Eagle Knight')
  expect(go('ArrowRight')).toBe('Bowman')
  // Nothing above it, so the nearest before.
  expect(go('ArrowUp')).toBe('Guard')

  fireEvent.click(screen.getByRole('button', { name: 'Coral Elves, Heavy Melee, 2 rows' }))
  // Guard is still in the third column, above Eagle Knight.
  expect(go('ArrowDown')).toBe('Eagle Knight')
  expect(go('ArrowLeft', 'ArrowUp')).toBe('Guard')
})

test('a tile’s picture takes the die’s colors', () => {
  render(<><Inks /><Grid dice={['Footman', 'Earthfang'].map(die)} sort="best" /></>)
  const [footman, blade] = [...document.querySelectorAll('li[role=option] img')] as HTMLImageElement[]
  expect(footman!.style.filter).toContain('#ink-ffffff')
  expect(footman!.parentElement!.style.background).toContain('conic-gradient')
  expect(document.getElementById('ink-ffffff')).not.toBeNull()
  // Items stay as they're drawn.
  expect(blade!.style.filter).toBe('')
  expect(blade!.parentElement!.style.background).toBe('')
})

test('a tile shows four dots, filled up to the die’s health, in place of a color band', () => {
  render(<Grid dice={['Sergeant', 'Drake (Fire)'].map(die)} sort="best" />)
  const dots = screen.getByRole('img', { name: '2 of 4 health' }).children
  expect([...dots].map((d) => d.getAttribute('data-filled'))).toEqual(['true', 'true', 'false', 'false'])
  // A dragon has none.
  expect(document.querySelectorAll('[data-filled]')).toHaveLength(4)
  expect(screen.queryByTestId('color-band')).toBeNull()
  expect(screen.getByRole('option', { name: /^Sergeant, .*2 of 4 health/ })).toBeTruthy()
})

test('the other orders have no headings', () => {
  render(<Grid dice={['Fighter', 'Trooper'].map(die)} sort="name" />)
  expect(headings()).toEqual([])
  expect(shown()).toBe(2)
})
