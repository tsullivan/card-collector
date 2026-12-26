// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test } from 'vitest'
import { prepareCardData } from '../lib/data/load.ts'
import { buildSnapshot } from '../lib/snapshot.ts'
import { deckRow, indexFile, printing } from '../test/fixtures.ts'
import { publishedGame } from './games.ts'
import { SnapshotDecks } from './SnapshotPage.tsx'

HTMLDialogElement.prototype.showModal = function () {
  this.open = true
}
HTMLDialogElement.prototype.close = function () {
  this.open = false
}
afterEach(cleanup)

const data = prepareCardData(indexFile([printing('m10', '146', 'Lightning Bolt'), printing('m10', '50', 'Shock')]))
const shock = deckRow({ row: 3, name: 'Shock', cardId: 'm10-50', collectorNumber: '50', quantity: 2 })
const snapshot = buildSnapshot(
  [
    { name: 'Collection', description: 'Everything', rows: [deckRow({ quantity: 4 }), shock] },
    { name: 'Burn', description: '', rows: [shock] },
  ],
  data,
  '2026-12-25T12:00:00Z',
)
const show = () => render(<SnapshotDecks snapshot={snapshot} home="/card-collector/" />)
const tiles = () => within(screen.getByRole('listbox')).getAllByRole('option').map((t) => t.getAttribute('aria-label'))

test('shows a deck with nothing to change it', async () => {
  show()
  expect(tiles()).toHaveLength(2)
  await userEvent.click(within(screen.getByRole('listbox')).getAllByRole('option')[0]!)
  expect(within(screen.getByRole('region', { name: 'Card panel' })).getByRole('heading', { name: 'Lightning Bolt' })).toBeTruthy()
  expect(screen.queryAllByRole('checkbox')).toHaveLength(0)
  expect(screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Keyboard shortcuts', 'Collection info'])
  expect(document.body.textContent).not.toMatch(/Transfer|Search for|Refresh|First added|Sign in|New Deck/)
})

test('filters, and changes decks', async () => {
  show()
  await userEvent.type(screen.getByRole('textbox'), 'shock')
  expect(tiles()).toHaveLength(1)
  expect(window.location.search).toContain('filter=shock')
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Deck' }), 'Burn')
  expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('')
  expect(screen.getByRole('listbox', { name: 'Cards in Burn' })).toBeTruthy()
})

test('opens the deck and filter in the address', () => {
  window.history.replaceState(null, '', '/card-collector/mtg/?mode=trade&deck=Collection&filter=bolt')
  show()
  expect(tiles()).toEqual([expect.stringContaining('Lightning Bolt')])
})

test('opens on the first deck with cards', () => {
  render(<SnapshotDecks snapshot={{ ...snapshot, decks: [{ name: 'Empty', description: '', rows: [] }, ...snapshot.decks] }} home="/" />)
  expect(screen.getByRole('listbox', { name: 'Cards in Collection' })).toBeTruthy()
})

test('offers no sort by the dates that are left out', () => {
  render(<SnapshotDecks snapshot={snapshot} home="/" />)
  expect(screen.getByRole('option', { name: 'Name (A to Z)' })).toBeTruthy()
  expect(screen.queryByRole('option', { name: /Date added/ })).toBeNull()
})

test('info has the description, to read only', () => {
  show()
  fireEvent.click(screen.getByRole('button', { name: 'Collection info' }))
  const dialog = document.querySelector('dialog')!
  expect(dialog.textContent).toContain('Everything')
  expect(dialog.textContent).not.toMatch(/Edit|Add/)
})

test('reads the game from an address in the site’s folder', () => {
  const base = '/card-collector/'
  expect(publishedGame('/card-collector/mtg/', base)).toBe('mtg')
  expect(publishedGame('/card-collector/comics/index.html', base)).toBe('comics')
  expect(publishedGame('/card-collector/', base)).toBeNull()
  expect(publishedGame('/mtg', base)).toBeNull()
})
