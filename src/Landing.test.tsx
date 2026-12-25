// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, test } from 'vitest'
import { Landing } from './Landing.tsx'

afterEach(cleanup)

test('links to each game, keeping the query', () => {
  render(<Landing search="?fake=signedin" />)
  expect(screen.getByRole('link', { name: 'Card Collector MTG' }).getAttribute('href')).toBe('/mtg?fake=signedin')
  expect(screen.getByRole('link', { name: 'Card Collector Pokémon' }).getAttribute('href')).toBe('/pokemon?fake=signedin')
  expect(screen.getByRole('link', { name: 'Card Collector Comics' }).getAttribute('href')).toBe('/comics?fake=signedin')
  expect(screen.getByRole('link', { name: 'Card Collector Dragon Dice' }).getAttribute('href')).toBe('/dragondice?fake=signedin')
})
