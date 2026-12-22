// @vitest-environment jsdom
import '../test/comics.ts'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { game } from '../games/current.ts'
import { CardDetails } from './CardDetails.tsx'

const original = game.details!
const columns = original.columns
let load: ReturnType<typeof vi.fn<(id: string) => Promise<Record<string, string>>>>

const blank = Object.fromEntries(columns.map((c) => [c, '']))

beforeEach(() => {
  load = vi.fn(async () => ({ ...blank, Writers: 'David Michelinie', Characters: 'Venom; Spider-Man' }))
  game.details = { columns, load }
})
afterEach(() => {
  cleanup()
  game.details = original
})

test('reads a comic’s details once, and lists only what has text, in order', async () => {
  const { rerender } = render(<CardDetails cardId="44451" />)
  expect(screen.getByRole('status').textContent).toBe('Reading details…')
  const terms = (await screen.findAllByRole('term')).map((t) => t.textContent)
  expect(terms).toEqual(['Writers', 'Characters'])
  expect(screen.getByText('David Michelinie')).toBeTruthy()
  expect(screen.getByText('Venom; Spider-Man')).toBeTruthy()
  rerender(<CardDetails cardId="44451" />)
  expect(load).toHaveBeenCalledTimes(1)
})

test('uses what the sheet row already holds, without asking', () => {
  render(<CardDetails cardId="44451" saved={{ ...blank, Writers: 'Stan Lee' }} />)
  expect(screen.getByText('Stan Lee')).toBeTruthy()
  expect(load).not.toHaveBeenCalled()
})

test('says so when there is nothing recorded', async () => {
  load.mockResolvedValue(blank)
  render(<CardDetails cardId="1" />)
  expect(await screen.findByText('No details recorded.')).toBeTruthy()
})

test('says why when the helper cannot answer', async () => {
  load.mockRejectedValue(new Error('No Grand Comics Database file.'))
  render(<CardDetails cardId="2" />)
  expect(await screen.findByText('Details unavailable: No Grand Comics Database file.')).toBeTruthy()
})

test('shows a new comic’s details, not the last one’s', async () => {
  load.mockImplementation(async (id) => ({ ...blank, Writers: `Writer of ${id}` }))
  const { rerender } = render(<CardDetails cardId="10" />)
  expect(await screen.findByText('Writer of 10')).toBeTruthy()
  rerender(<CardDetails cardId="11" />)
  expect(screen.queryByText('Writer of 10')).toBeNull()
  expect(await screen.findByText('Writer of 11')).toBeTruthy()
})

test('shows nothing for a game without details', () => {
  game.details = undefined
  const { container } = render(<CardDetails cardId="1" />)
  expect(container.innerHTML).toBe('')
})
