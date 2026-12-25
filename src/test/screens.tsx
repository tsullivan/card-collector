/** Opens the app's main screens as whichever game is set, and collects every word on them. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import { game, storagePrefix } from '../games/current.ts'
import { prepareCardData } from '../lib/data/load.ts'
import type { Printing, SetInfo } from '../lib/data/types.ts'
import { SheetQueue } from '../lib/sheets/queue.ts'
import type { DeckRow } from '../lib/sheets/transport.ts'
import { TransferHistory } from '../lib/transferHistory.ts'
import { capital, words } from '../lib/words.ts'
import { Workspace } from '../Workspace.tsx'
import { indexFile } from './fixtures.ts'

/** Text on the page, and what's only read out or shown on hover. */
function pageWords(): string[] {
  const words: string[] = []
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) words.push(node.textContent ?? '')
  for (const el of document.querySelectorAll('*')) {
    for (const name of ['aria-label', 'title', 'placeholder', 'alt', 'label']) words.push(el.getAttribute(name) ?? '')
  }
  return words.map((w) => w.trim()).filter(Boolean)
}

/** A deck row for a printing. */
export function rowFor(printing: Printing, setName: string, row: number, quantity: number): DeckRow {
  const finish = game.finishes[0]!.id
  return {
    row, quantity, finish, setName,
    key: [printing.id, finish, 'NM', 'en'].join('|'),
    name: printing.name,
    kind: game.kinds[0]!.label,
    details: printing.details ?? '',
    set: printing.set,
    collectorNumber: printing.num,
    condition: 'NM',
    language: 'en',
    priceUsd: '',
    cardId: printing.id,
    cardUrl: printing.url,
    imageUrl: '',
    firstAdded: null,
    lastUpdated: null,
  }
}

/**
 * Goes through Search (suggestions, results, an added entry, its details, the keyboard help) and
 * Trade (a deck, a picked row, one the data lacks, info, a transfer), gathering the words at each stop.
 */
export async function wordsOnScreens(options: { printings: Printing[]; sets: SetInfo[]; query: string }): Promise<string[]> {
  const { printings, sets, query } = options
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
    queueMicrotask(() => this.dispatchEvent(new Event('close')))
  }
  const storage = new Map<string, string>()
  const local = {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => void storage.set(k, v),
    removeItem: (k: string) => void storage.delete(k),
  }
  vi.stubGlobal('localStorage', local)
  storage.set(`${storagePrefix()}sheet.sheet-1.decks`, JSON.stringify(['Second']))
  const data = prepareCardData({ ...indexFile(printings), sets })
  const nameOf = (p: Printing) => sets.find((s) => s.code === p.set)?.name ?? ''
  const rows = [
    ...printings.map((p, i) => rowFor(p, nameOf(p), i + 2, i + 1)),
    { ...rowFor(printings[0]!, '', printings.length + 2, 1), cardId: 'gone', key: 'gone|x|NM|en', name: 'Zz Unknown' },
  ]
  const seen: string[] = []
  const look = () => void seen.push(...pageWords())

  const show = (mode: 'search' | 'trade') => {
    storage.set(`${storagePrefix()}mode`, mode)
    // The address would otherwise bring back the last view.
    window.history.pushState(null, '', '/')
    const queue = new SheetQueue({ storage: local, transport: async () => ({ type: 'ok', action: 'appended', quantity: 1 }), listDecks: null })
    queue.setSheet('sheet-1')
    const transfers = new TransferHistory({ storage: local, transfer: async () => ({ type: 'ok', moves: [] }), uuid: () => 't1' })
    render(
      <Workspace
        cards={{ data, error: null, checkedAt: null }}
        queue={queue}
        sheet={{ id: 'sheet-1', name: 'My sheet' }}
        readDeck={async (_sheet, deck) => ({ type: 'ok', deck, rows })}
        transfers={transfers}
      />,
    )
  }

  const user = userEvent.setup()
  show('search')
  look()
  const picker = screen.getByRole('combobox', { name: capital(words().deck) })
  fireEvent.change(picker, { target: { value: 'Second' } })
  look()
  fireEvent.change(picker, { target: { value: 'Collection' } })
  await user.type(screen.getByRole('combobox', { name: game.text.searchLabel }), query)
  look()
  await user.keyboard('{Enter}')
  look()
  await user.keyboard('{Enter}')
  look()
  fireEvent.click(screen.getAllByRole('button', { name: printings[0]!.name })[0]!)
  look()
  cleanup()

  show('trade')
  await screen.findAllByRole('option', { name: /Zz Unknown/ })
  look()
  for (const tile of screen.getAllByRole('option', { name: /×/ })) {
    fireEvent.click(tile)
    look()
  }
  fireEvent.keyDown(document.body, { key: '?' })
  look()
  fireEvent.keyDown(document.body, { key: '?' })
  fireEvent.click(document.querySelector('[role="option"] input[type="checkbox"]')!)
  fireEvent.click(screen.getByRole('button', { name: /^Transfer/ }))
  look()
  cleanup()
  vi.unstubAllGlobals()
  return [...new Set(seen)]
}
