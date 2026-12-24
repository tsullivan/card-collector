// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, expect, test } from 'vitest'
import { setGame } from '../games/current.ts'
import { game as comics } from '../games/comics/index.ts'
import { game as mtg } from '../games/mtg/index.ts'
import type { Entry } from '../lib/sheets/queue.ts'
import { payload } from '../test/fixtures.ts'
import { EntryDetails } from './EntryDetails.tsx'

// jsdom has no modal dialogs.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
})

afterEach(() => {
  cleanup()
  setGame(mtg)
})

const show = () => {
  const entry = {
    item: { id: '1', createdAt: 0, status: 'saved', payload: payload({ set: 's500', setName: 'Vampirella (2017)' }) },
  } as unknown as Entry
  render(
    <EntryDetails entry={entry} printing={null} sets={null} search={{ href: () => '#', onOpen: () => {} }} onRepeat={() => {}} onUndo={() => {}} onClose={() => {}} />,
  )
}

test('a comic’s series has no code beside its name, and its details are read', async () => {
  setGame({ ...comics, details: { ...comics.details!, load: async () => ({ [comics.details!.columns[0]!]: 'Someone' }) } })
  show()
  expect(screen.getByText('Vampirella (2017)')).toBeTruthy()
  expect(await screen.findByText('Someone')).toBeTruthy()
})

test('a set code is shown where codes can be read', () => {
  show()
  expect(screen.getByText('Vampirella (2017) (S500)')).toBeTruthy()
})
