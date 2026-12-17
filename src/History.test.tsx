// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { prepareCardData } from './lib/data/load.ts'
import type { CardData } from './lib/data/load.ts'
import { SheetQueue } from './lib/sheets/queue.ts'
import type { DeckLister, DeckReader, DeckRow } from './lib/sheets/transport.ts'
import { suggest, suggestionByKey } from './lib/suggestions.ts'
import { readView } from './lib/viewHistory.ts'
import { deckRow, indexFile, printing, token } from './test/fixtures.ts'
import { Workspace } from './Workspace.tsx'

const data = prepareCardData(
  indexFile([
    printing('m10', '146', 'Lightning Bolt'),
    printing('fdc', '163', 'Lightning Bolt'),
    printing('m10', '1', 'Boltwave'),
    printing('m10', '50', 'Shock'),
    token('tgk1', '4', 'Goblin'),
  ]),
)

const DECKS: Record<string, DeckRow[]> = {
  Collection: [
    deckRow({ row: 2, quantity: 4 }),
    deckRow({ row: 3, name: 'Shock', cardId: 'm10-50', collectorNumber: '50', quantity: 2 }),
  ],
  Burn: [deckRow({ row: 2, name: 'Shock', cardId: 'm10-50', collectorNumber: '50', quantity: 1 })],
}

let storage: Map<string, string>

beforeEach(() => {
  storage = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => storage.set(k, v),
    removeItem: (k: string) => storage.delete(k),
  })
  storage.set('mtg-typeahead.sheet.sheet-1.decks', JSON.stringify(['Burn']))
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function setup({
  address,
  cards = data,
  listDecks = null,
}: { address?: string; cards?: CardData | null; listDecks?: DeckLister | null } = {}) {
  if (address) window.history.replaceState(null, '', address)
  const memory = new Map<string, string>()
  const queue = new SheetQueue({
    storage: { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => void memory.set(k, v) },
    transport: async () => ({ type: 'ok', action: 'appended', quantity: 1 }),
    listDecks,
  })
  queue.setSheet('sheet-1')
  const readDeck = vi.fn<DeckReader>(async (_sheet, deck) => ({ type: 'ok', deck, rows: DECKS[deck] ?? [] }))
  const ui = (value: CardData | null) => (
    <Workspace
      cards={{ data: value, error: null, checkedAt: null }}
      queue={queue}
      sheet={{ id: 'sheet-1', name: 'Tim MTG Collection' }}
      readDeck={readDeck}
    />
  )
  const view = render(ui(cards))
  const user = userEvent.setup()
  return {
    user,
    queue,
    readDeck,
    rerender: (value: CardData | null) => view.rerender(ui(value)),
    /** What the address bar holds. */
    address: () => readView(window.location.search),
    entries: () => window.history.length,
  }
}

/** Back (-1) or Forward (1), as the browser's buttons do. */
async function go(delta: number) {
  await act(async () => {
    const popped = new Promise((resolve) => window.addEventListener('popstate', resolve, { once: true }))
    window.history.go(delta)
    await popped
  })
}

const searchBox = () => screen.getByRole('combobox', { name: 'Search cards and tokens' }) as HTMLInputElement
const printingsFilter = () => screen.queryByRole('textbox', { name: 'Filter printings' }) as HTMLInputElement | null
const printingsOpen = () => !!document.getElementById('printing-grid')
const deckSearch = () => screen.getByRole('combobox', { name: 'Search this deck' }) as HTMLInputElement
const cardsFilter = () => screen.getByRole('textbox', { name: 'Filter cards' }) as HTMLInputElement
const deckTiles = () => within(screen.getByRole('listbox', { name: /^Cards in/ })).getAllByRole('option')
const deckLoaded = () => screen.findByRole('listbox', { name: /^Cards in/ })
const deckMenu = () => screen.getByRole('combobox', { name: 'Deck' }) as HTMLSelectElement
const modeButton = () => screen.getByRole('button', { name: /^Mode:/ })
const highlightedCards = () =>
  deckTiles()
    .filter((tile) => tile.className.split(' ').includes('border-indigo-500'))
    .map((tile) => tile.getAttribute('aria-label'))

async function switchMode(user: ReturnType<typeof userEvent.setup>, to: 'Search' | 'Trade') {
  await user.click(modeButton())
  await user.click(within(screen.getByRole('dialog', { name: 'Mode' })).getByRole('button', { name: new RegExp(`^${to}`) }))
}

describe('the address', () => {
  test('shows the mode and deck from the start, without adding an entry', () => {
    const before = window.history.length
    const t = setup()
    expect(t.address()).toMatchObject({ mode: 'search', deck: 'Collection', q: '', pick: null })
    expect(t.entries()).toBe(before)
  })
})

describe('Search', () => {
  test('Back steps through the filter, the printings and the search; Forward brings them back', async () => {
    const t = setup()
    const start = t.entries()
    await t.user.type(searchBox(), 'bolt{Enter}')
    expect(t.address()).toMatchObject({ q: 'bolt', pick: 'card|Lightning Bolt' })
    await t.user.type(printingsFilter()!, 'm10')
    expect(t.address().filter).toBe('m10')
    // The search, the printings and the filter: one entry each, however many keys were typed.
    expect(t.entries()).toBe(start + 3)

    await go(-1)
    expect(printingsFilter()!.value).toBe('')
    expect(printingsOpen()).toBe(true)
    await go(-1)
    expect(printingsOpen()).toBe(false)
    expect(searchBox().value).toBe('bolt')
    await go(-1)
    expect(searchBox().value).toBe('')

    await go(1)
    expect(searchBox().value).toBe('bolt')
    await go(1)
    await go(1)
    expect(printingsOpen()).toBe(true)
    expect(printingsFilter()!.value).toBe('m10')
    expect(t.entries()).toBe(start + 3)
  })

  test('typing after Back makes a new entry, so the one gone back to stays', async () => {
    const t = setup()
    await t.user.type(searchBox(), 'bolt')
    await t.user.clear(searchBox())
    await t.user.type(searchBox(), 'shock')
    // Emptying the box and typing again is one step: the words before stay one Back away.
    await go(-1)
    expect(searchBox().value).toBe('bolt')
    await t.user.type(searchBox(), 'wave')
    expect(t.address().q).toBe('boltwave')
    await go(-1)
    expect(searchBox().value).toBe('bolt')
  })

  test('an address opens its printings and filter once the card data arrives', async () => {
    const t = setup({ address: '/?mode=search&q=bolt&pick=card%7CLightning+Bolt&filter=fdc', cards: null })
    expect(searchBox().value).toBe('bolt')
    expect(printingsOpen()).toBe(false)
    // Still waiting, so the address keeps the printings.
    expect(t.address().pick).toBe('card|Lightning Bolt')
    t.rerender(data)
    expect(printingsOpen()).toBe(true)
    expect(printingsFilter()!.value).toBe('fdc')
  })

  test('printings from a set and number search open again by their key', () => {
    for (const text of ['m10 146', 'm10', 'bolt m10', 'goblin']) {
      for (const suggestion of suggest(data, text).items) {
        const found = suggestionByKey(data, suggestion.key)
        expect(found?.type).toBe(suggestion.type)
        expect(found?.entry.printings.map((p) => p.id)).toEqual(suggestion.entry.printings.map((p) => p.id))
      }
    }
    expect(suggestionByKey(data, 'card|No Such Card')).toBeNull()
    expect(suggestionByKey(data, 'id|nope')).toBeNull()
  })

  test('a card the data doesn’t have leaves the address as it is', async () => {
    const t = setup({ address: '/?mode=search&deck=Collection&q=zap&pick=card%7CZap' })
    expect(printingsOpen()).toBe(false)
    expect(searchBox().value).toBe('zap')
    expect(t.address().pick).toBe('card|Zap')
    // Typing starts over from the words.
    await t.user.type(searchBox(), 's')
    expect(t.address()).toMatchObject({ q: 'zaps', pick: null })
  })
})

describe('modes', () => {
  test('switching is an entry; Back shows the last mode with its search', async () => {
    const t = setup()
    await t.user.type(searchBox(), 'bolt{Enter}')
    await switchMode(t.user, 'Trade')
    await deckLoaded()
    expect(t.address()).toMatchObject({ mode: 'trade', q: '', pick: null })

    await go(-1)
    expect(modeButton().getAttribute('aria-label')).toBe('Mode: Search')
    expect(searchBox().value).toBe('bolt')
    expect(printingsOpen()).toBe(true)
    expect(storage.get('mtg-typeahead.mode')).toBe('search')

    await go(1)
    expect(modeButton().getAttribute('aria-label')).toBe('Mode: Trade')
    await deckLoaded()
    expect(deckSearch().value).toBe('')
  })

  test('an address opens its mode', async () => {
    storage.set('mtg-typeahead.mode', 'search')
    setup({ address: '/?mode=trade&deck=Collection' })
    await deckLoaded()
    expect(modeButton().getAttribute('aria-label')).toBe('Mode: Trade')
  })
})

describe('decks', () => {
  test('choosing one is an entry; Back chooses the last one again', async () => {
    const t = setup()
    await t.user.type(searchBox(), 'bolt')
    const before = t.entries()
    await t.user.selectOptions(deckMenu(), 'Burn')
    expect(t.address()).toMatchObject({ deck: 'Burn', q: 'bolt' })
    expect(t.entries()).toBe(before + 1)

    await go(-1)
    expect(deckMenu().value).toBe('Collection')
    expect(searchBox().value).toBe('bolt')
    await go(1)
    expect(deckMenu().value).toBe('Burn')
  })

  test('in Trade, Back shows the last deck with its search', async () => {
    const t = setup({ address: '/?mode=trade&deck=Collection' })
    await deckLoaded()
    await t.user.type(cardsFilter(), 'shock')
    await t.user.selectOptions(deckMenu(), 'Burn')
    await deckLoaded()
    expect(t.address()).toMatchObject({ deck: 'Burn', filter: '' })

    await go(-1)
    await deckLoaded()
    expect(deckMenu().value).toBe('Collection')
    expect(cardsFilter().value).toBe('shock')
    expect(deckTiles()).toHaveLength(1)
  })

  test('a linked deck the browser hasn’t seen is used once the sheet has it', async () => {
    const lister: DeckLister = async () => ({ type: 'ok', decks: ['Collection', 'Hit List'] })
    const t = setup({ address: '/?mode=search&deck=Hit+List', listDecks: lister })
    // Shown at once, though this browser has no saved list with it.
    expect(deckMenu().value).toBe('Hit List')
    expect(t.address().deck).toBe('Hit List')
    await act(() => t.queue.syncDecks())
    expect(deckMenu().value).toBe('Hit List')
    expect(storage.get('mtg-typeahead.sheet.sheet-1.decks')).toContain('Hit List')
    expect(screen.queryByText(/isn’t in this sheet/)).toBeNull()
  })

  test('a linked deck the sheet doesn’t have goes back to the usual one, and says so', async () => {
    const lister: DeckLister = async () => ({ type: 'ok', decks: ['Collection', 'Burn'] })
    const t = setup({ address: '/?mode=search&deck=Typo', listDecks: lister })
    expect([...deckMenu().options].map((o) => o.value)).toContain('Typo')
    await act(() => t.queue.syncDecks())
    expect(deckMenu().value).toBe('Collection')
    expect([...deckMenu().options].map((o) => o.value)).not.toContain('Typo')
    expect(screen.getByText('The link’s deck “Typo” isn’t in this sheet. Showing Collection.')).toBeTruthy()
    expect(t.address().deck).toBe('Collection')
    // Never remembered, so the next visit doesn't list it.
    expect(storage.get('mtg-typeahead.sheet.sheet-1.decks')).not.toContain('Typo')
  })

  test('a linked deck that can’t be checked yet isn’t remembered', () => {
    setup({ address: '/?mode=search&deck=Maybe' })
    expect(deckMenu().value).toBe('Maybe')
    expect(storage.get('mtg-typeahead.sheet.sheet-1.decks')).not.toContain('Maybe')
    expect(storage.has('mtg-typeahead.sheet.sheet-1.deck')).toBe(false)
  })

  test('a link with an unusable deck name is ignored', () => {
    setup({ address: '/?mode=search&deck=Log' })
    expect(deckMenu().value).toBe('Collection')
  })

  test('choosing a deck by hand ends the wait for the sheet', async () => {
    const lister: DeckLister = async () => ({ type: 'ok', decks: ['Collection', 'Burn'] })
    const t = setup({ address: '/?mode=search&deck=Typo', listDecks: lister })
    await t.user.selectOptions(deckMenu(), 'Burn')
    await act(() => t.queue.syncDecks())
    expect(deckMenu().value).toBe('Burn')
    expect(screen.queryByText(/isn’t in this sheet/)).toBeNull()
  })

  test('an entry from another sheet doesn’t choose its deck', async () => {
    window.history.replaceState({ sheet: 'sheet-2' }, '', '/?mode=search&deck=Burn&q=bolt')
    const t = setup()
    expect(deckMenu().value).toBe('Collection')
    expect(searchBox().value).toBe('')
    expect(t.address()).toMatchObject({ deck: 'Collection', q: '' })
    expect(window.history.state).toEqual({ sheet: 'sheet-1' })
  })
})

describe('Trade', () => {
  test('“Only …” and the filter are entries; Back and Forward show them again', async () => {
    const t = setup({ address: '/?mode=trade&deck=Collection' })
    await deckLoaded()
    await t.user.type(deckSearch(), 'lightning{ArrowDown}{Enter}')
    expect(t.address()).toMatchObject({ q: '', pick: 'card|Lightning Bolt' })
    expect(deckTiles()).toHaveLength(1)
    await t.user.click(screen.getByRole('button', { name: /Showing only Lightning Bolt/ }))
    expect(t.address().pick).toBeNull()
    expect(deckTiles()).toHaveLength(2)

    await go(-1)
    expect(screen.getByRole('button', { name: /Showing only Lightning Bolt/ })).toBeTruthy()
    expect(deckTiles()).toHaveLength(1)
    await go(-1)
    expect(deckSearch().value).toBe('lightning')
    expect(screen.queryByRole('button', { name: /Showing only/ })).toBeNull()
    await go(1)
    await go(1)
    expect(deckTiles()).toHaveLength(2)
    // The deck was read once: Back and Forward in one deck don't read it again.
    expect(t.readDeck).toHaveBeenCalledTimes(1)
  })

  test('an address shows its “Only …” once the deck has been read', async () => {
    const t = setup({ address: '/?mode=trade&deck=Collection&pick=card%7CShock&filter=m10' })
    expect(t.address().pick).toBe('card|Shock')
    await deckLoaded()
    expect(screen.getByRole('button', { name: /Showing only Shock/ })).toBeTruthy()
    expect(cardsFilter().value).toBe('m10')
    expect(deckTiles()).toHaveLength(1)
  })

  test('the card in the panel is in the address, and picking one is not a step', async () => {
    const t = setup({ address: '/?mode=trade&deck=Collection' })
    await deckLoaded()
    const before = t.entries()
    await t.user.click(deckTiles()[0])
    expect(t.address().card).toBe('m10-146|nonfoil|NM|en')
    await t.user.click(deckTiles()[1])
    expect(t.address().card).toBe('m10-50|nonfoil|NM|en')
    expect(t.entries()).toBe(before)
  })

  test('Back to a deck shows the card that was in its panel', async () => {
    const t = setup({ address: '/?mode=trade&deck=Collection' })
    await deckLoaded()
    await t.user.click(deckTiles()[1])
    await t.user.selectOptions(deckMenu(), 'Burn')
    await deckLoaded()
    expect(t.address().card).toBeNull()

    await go(-1)
    await deckLoaded()
    expect(deckMenu().value).toBe('Collection')
    expect(highlightedCards()).toEqual([expect.stringContaining('Shock')])
    expect(t.address().card).toBe('m10-50|nonfoil|NM|en')
  })

  test('an address shows its card once the deck has been read', async () => {
    const t = setup({ address: '/?mode=trade&deck=Collection&card=m10-50%7Cnonfoil%7CNM%7Cen' })
    expect(t.address().card).toBe('m10-50|nonfoil|NM|en')
    await deckLoaded()
    expect(highlightedCards()).toEqual([expect.stringContaining('Shock')])
  })

  test('a card the deck no longer holds leaves the address without stepping', async () => {
    const t = setup({ address: '/?mode=trade&deck=Collection&card=gone%7Cnonfoil%7CNM%7Cen' })
    const before = t.entries()
    await deckLoaded()
    expect(highlightedCards()).toEqual([])
    expect(t.address().card).toBeNull()
    expect(t.entries()).toBe(before)
  })
})
