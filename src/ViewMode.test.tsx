// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { prepareCardData } from './lib/data/load.ts'
import { SheetQueue } from './lib/sheets/queue.ts'
import type { DeckReader, DeckRow, DeckRowsReply } from './lib/sheets/transport.ts'
import { deckRow, indexFile, printing, token } from './test/fixtures.ts'
import { Workspace } from './Workspace.tsx'

const data = prepareCardData(
  indexFile([
    printing('m10', '146', 'Lightning Bolt'),
    printing('fdc', '163', 'Lightning Bolt'),
    printing('m10', '1', 'Boltwave'),
    printing('m10', '50', 'Shock'),
    token('tgk1', '4', 'Goblin'),
    printing('m10', '8', 'Kor Skyfisher', { type: 'Creature — Kor Soldier' }),
    printing('m10', '9', 'Ajani Goldmane', { type: 'Legendary Planeswalker — Ajani' }),
  ]),
)

const COLLECTION: DeckRow[] = [
  deckRow({ row: 2, quantity: 4 }),
  deckRow({ row: 3, finish: 'foil', condition: 'LP', quantity: 1 }),
  deckRow({ row: 4, name: 'Shock', scryfallId: 'm10-50', collectorNumber: '50', quantity: 2 }),
  deckRow({ row: 5, name: 'Goblin', kind: 'Token', scryfallId: 'tgk1-4', set: 'tgk1', collectorNumber: '4', quantity: 3 }),
]

// jsdom has no modal dialogs; see Workspace.test.tsx.
const returnFocusTo = new WeakMap<HTMLDialogElement, Element | null>()
HTMLDialogElement.prototype.showModal = function () {
  returnFocusTo.set(this, document.activeElement)
  this.open = true
}
HTMLDialogElement.prototype.close = function () {
  if (!this.open) return
  this.open = false
  const previous = returnFocusTo.get(this)
  if (previous instanceof HTMLElement && previous.isConnected) previous.focus()
  queueMicrotask(() => this.dispatchEvent(new Event('close')))
}

let storage: Map<string, string>

beforeEach(() => {
  storage = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => storage.set(k, v),
    removeItem: (k: string) => storage.delete(k),
  })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function setup({
  mode = 'view',
  decks = { Collection: COLLECTION } as Record<string, DeckRow[]>,
  reply,
  withReader = true,
}: {
  mode?: 'view' | 'build'
  decks?: Record<string, DeckRow[]>
  /** Answers instead of `decks`. */
  reply?: () => DeckRowsReply
  withReader?: boolean
} = {}) {
  storage.set('mtg-typeahead.mode', mode)
  // Burn is a deck in the menu, so transfers have somewhere to go.
  storage.set('mtg-typeahead.sheet.sheet-1.decks', JSON.stringify(['Burn']))
  const memory = new Map<string, string>()
  const queue = new SheetQueue({
    storage: { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => void memory.set(k, v) },
    transport: async () => ({ type: 'ok', action: 'appended', quantity: 1 }),
    listDecks: null,
  })
  queue.setSheet('sheet-1')
  const readDeck = vi.fn<DeckReader>(async (_sheet, deck) => reply?.() ?? { type: 'ok', deck, rows: decks[deck] ?? [] })
  render(
    <Workspace
      cards={{ data, error: null, checkedAt: null }}
      queue={queue}
      sheet={{ id: 'sheet-1', name: 'Tim MTG Collection' }}
      readDeck={withReader ? readDeck : undefined}
    />,
  )
  const user = userEvent.setup()
  const search = () => screen.getByRole('combobox', { name: 'Search this deck' }) as HTMLInputElement
  const filter = () => screen.getByRole('textbox', { name: 'Filter cards' }) as HTMLInputElement
  const tiles = () => within(screen.getByRole('list', { name: /^Cards in/ })).getAllByRole('listitem')
  const checkboxOf = (el: HTMLElement) => within(el).getByRole('checkbox') as HTMLInputElement
  /** A tile's card, from its checkbox: "4× Lightning Bolt (…)". */
  const cardOf = (el: HTMLElement) => checkboxOf(el).getAttribute('aria-label')!.replace(/^Select /, '')
  const tileNames = () => tiles().map(cardOf)
  const tile = (name: RegExp) => tiles().find((t) => name.test(cardOf(t)))!
  const transferButton = () => screen.getByRole('button', { name: /^Transfer/ }) as HTMLButtonElement
  /** Shown without hover or focus. */
  const shown = (el: HTMLElement) => checkboxOf(el).parentElement!.className.split(' ').includes('opacity-100')
  const highlightedTiles = () => tiles().filter((el) => el.className.split(' ').includes('border-indigo-500')).map(cardOf)
  const panel = () => screen.getByRole('region', { name: 'Card panel' })
  const loaded = () => screen.findByRole('list', { name: /^Cards in/ })
  return { queue, readDeck, user, search, filter, tiles, tileNames, tile, cardOf, transferButton, checkboxOf, shown, highlightedTiles, panel, loaded }
}

describe('switching modes', () => {
  test('the mode menu switches to View and manage, and the choice is remembered', async () => {
    const t = setup({ mode: 'build' })
    expect(screen.getByRole('combobox', { name: 'Search cards and tokens' })).toBeTruthy()
    const icon = () => screen.getByRole('button', { name: /^Mode:/ }).querySelector('[data-mode-icon]')?.getAttribute('data-mode-icon')
    // The button shows the current mode's icon.
    expect(icon()).toBe('build')
    await t.user.click(screen.getByRole('button', { name: 'Mode: Search and build' }))
    const menu = screen.getByRole('dialog', { name: 'Mode' })
    expect(within(menu).getByRole('button', { name: /^Search and build/ }).getAttribute('aria-pressed')).toBe('true')
    await t.user.click(within(menu).getByRole('button', { name: /^View and manage/ }))

    expect(screen.queryByRole('dialog', { name: 'Mode' })).toBeNull()
    await t.loaded()
    expect(document.activeElement).toBe(t.search())
    expect(storage.get('mtg-typeahead.mode')).toBe('view')
    expect(screen.getByRole('button', { name: 'Mode: View and manage' })).toBeTruthy()
    expect(icon()).toBe('view')
    // The tooltip says which mode this is, what it does, and what a click does.
    expect(screen.getByTestId('mode-tooltip').textContent).toBe(
      'View and manageSee a deck’s cards and move them to another deck.Click to change mode, such as to Search and build.',
    )
  })

  test('back in Search and build, entering works as before', async () => {
    const t = setup()
    await t.loaded()
    await t.user.click(screen.getByRole('button', { name: 'Mode: View and manage' }))
    await t.user.click(screen.getByRole('button', { name: /^Search and build/ }))
    const search = screen.getByRole('combobox', { name: 'Search cards and tokens' })
    expect(document.activeElement).toBe(search)
    await t.user.type(search, 'shock{Enter}{Enter}')
    expect(t.queue.getSnapshot().items.map((i) => i.payload.name)).toEqual(['Shock'])
  })

  test('help shows the mode’s own keys', async () => {
    const t = setup()
    await t.loaded()
    await t.user.click(screen.getByRole('button', { name: 'Keyboard shortcuts' }))
    expect(screen.getByText('Select or unselect the picked card')).toBeTruthy()
    expect(screen.queryByText('Undo the last entry')).toBeNull()
  })
})

describe('viewing a deck', () => {
  test('reads the selected deck and lists its rows by name, with quantities', async () => {
    const t = setup()
    expect(screen.getByText('Reading Collection…')).toBeTruthy()
    await t.loaded()
    expect(t.readDeck).toHaveBeenCalledWith('sheet-1', 'Collection', expect.any(AbortSignal))
    expect(t.tileNames()).toEqual([
      '3× Goblin (TGK1 #4, Nonfoil, NM, en)',
      '4× Lightning Bolt (M10 #146, Nonfoil, NM, en)',
      '1× Lightning Bolt (M10 #146, Foil, LP, en)',
      '2× Shock (M10 #50, Nonfoil, NM, en)',
    ])
    expect(screen.getByText('4 rows · 10 cards')).toBeTruthy()
  })

  test('the side panel is read-only, and shows the card you pick', async () => {
    const t = setup()
    await t.loaded()
    const panel = t.panel()
    // Nothing is picked at first.
    expect(panel.textContent).toBe('Choose a card to see it here.')
    expect(t.highlightedTiles()).toEqual([])
    await t.user.click(t.tile(/Foil, LP/))
    expect(t.highlightedTiles()).toEqual(['1× Lightning Bolt (M10 #146, Foil, LP, en)'])
    expect(within(panel).getByRole('heading', { name: 'Lightning Bolt' })).toBeTruthy()
    const facts = panel.querySelector('dl')!
    expect(facts.textContent).toContain('Quantity1')
    expect(facts.textContent).toContain('FinishFoil')
    expect(facts.textContent).toContain('ConditionLightly Played (LP)')
    expect(within(panel).queryByRole('button')).toBeNull()
    expect(within(panel).queryByRole('textbox')).toBeNull()
    expect(within(panel).queryByRole('combobox')).toBeNull()
  })

  test('a row the card data lacks still shows, from the sheet', async () => {
    const t = setup({
      decks: { Collection: [deckRow({ name: 'Mystery Promo', scryfallId: 'gone', set: 'xyz', setName: 'Unknown Promos', collectorNumber: '7' })] },
    })
    await t.loaded()
    expect(t.tileNames()).toEqual(['1× Mystery Promo (XYZ #7, Nonfoil, NM, en)'])
    await t.user.click(t.tiles()[0])
    expect(screen.getByText('This printing isn’t in the loaded card data.')).toBeTruthy()
  })

  test('changing deck reads that deck', async () => {
    const t = setup()
    await t.loaded()
    fireEvent.change(screen.getByRole('combobox', { name: 'Deck' }), { target: { value: 'Burn' } })
    expect(await screen.findByText('Burn has no cards yet.')).toBeTruthy()
    expect(t.readDeck).toHaveBeenLastCalledWith('sheet-1', 'Burn', expect.any(AbortSignal))
    expect(screen.getByText('Showing Burn')).toBeTruthy()
  })

  test('a failed read says why, and Try again reads again', async () => {
    let fail = true
    const t = setup({
      reply: () => (fail ? { type: 'temporary', message: 'HTTP 503' } : { type: 'ok', deck: 'Collection', rows: COLLECTION }),
    })
    expect((await screen.findByRole('alert')).textContent).toContain('Couldn’t read the sheet: HTTP 503')
    fail = false
    await t.user.click(screen.getByRole('button', { name: 'Try again' }))
    await t.loaded()
    expect(t.tiles()).toHaveLength(4)
  })

  test('without a Google connection, it says so', () => {
    setup({ withReader: false })
    expect(screen.getByText('Viewing a deck needs a Google connection.')).toBeTruthy()
  })
})

describe('searching a deck', () => {
  test('only offers cards in the deck, and choosing one narrows the list', async () => {
    const t = setup()
    await t.loaded()
    await t.user.type(t.search(), 'bolt')
    const suggestions = within(screen.getByRole('listbox', { name: 'Suggestions' })).getAllByRole('option')
    // Boltwave is in the card data, but not in the deck.
    expect(suggestions.map((s) => s.textContent)).toEqual(['Lightning BoltCard'])
    // None is chosen until the arrow keys pick one.
    expect(suggestions[0].getAttribute('aria-selected')).toBe('false')
    await t.user.keyboard('{ArrowDown}{Enter}')

    expect(t.search().value).toBe('')
    expect(document.activeElement).toBe(t.filter())
    expect(t.tileNames()).toEqual([
      '4× Lightning Bolt (M10 #146, Nonfoil, NM, en)',
      '1× Lightning Bolt (M10 #146, Foil, LP, en)',
    ])
    expect(screen.getByRole('button', { name: /Showing only Lightning Bolt/ })).toBeTruthy()
  })

  test('the filter narrows further; Esc clears it, then the search, then returns to search', async () => {
    const t = setup()
    await t.loaded()
    await t.user.type(t.search(), 'bolt{ArrowDown}{Enter}')
    await t.user.type(t.filter(), 'foil')
    expect(t.tileNames()).toEqual(['1× Lightning Bolt (M10 #146, Foil, LP, en)'])
    expect(screen.getByText('1 of 2 rows')).toBeTruthy()
    await t.user.keyboard('{Escape}')
    expect(t.tiles()).toHaveLength(2)
    await t.user.keyboard('{Escape}')
    expect(t.tiles()).toHaveLength(4)
    await t.user.keyboard('{Escape}')
    expect(document.activeElement).toBe(t.search())
  })

  test('the words narrow the list as you type: name, type line, token, set', async () => {
    const t = setup({
      decks: {
        Collection: [
          ...COLLECTION,
          deckRow({ row: 6, name: 'Kor Skyfisher', scryfallId: 'm10-8', collectorNumber: '8' }),
          deckRow({ row: 7, name: 'Ajani Goldmane', scryfallId: 'm10-9', collectorNumber: '9' }),
        ],
      },
    })
    await t.loaded()
    const names = () => t.tiles().map((el) => t.cardOf(el).replace(/ \(.*/, ''))
    expect(t.tiles()).toHaveLength(6)

    await t.user.type(t.search(), 'soldier')
    expect(names()).toEqual(['1× Kor Skyfisher'])
    // No suggestion is chosen, so Enter keeps the words and goes to the list.
    await t.user.keyboard('{Enter}')
    expect(document.activeElement).toBe(t.filter())
    expect(t.search().value).toBe('soldier')
    expect(names()).toEqual(['1× Kor Skyfisher'])

    await t.user.clear(t.search())
    await t.user.type(t.search(), 'Legendary')
    expect(names()).toEqual(['1× Ajani Goldmane'])
    await t.user.clear(t.search())
    await t.user.type(t.search(), 'token')
    expect(names()).toEqual(['3× Goblin'])
    await t.user.clear(t.search())
    await t.user.type(t.search(), 'instant m10')
    expect(names()).toEqual(['4× Lightning Bolt', '1× Lightning Bolt', '2× Shock'])
    expect(screen.getByText('3 of 6 rows')).toBeTruthy()
  })

  test('with no match, the list is empty; Esc in search shows the deck again', async () => {
    const t = setup()
    await t.loaded()
    await t.user.type(t.search(), 'human')
    expect(screen.queryByRole('list', { name: /^Cards in/ })?.querySelectorAll('li') ?? []).toHaveLength(0)
    expect(screen.getByText('No cards in Collection match.')).toBeTruthy()
    // The empty list says it; the search doesn't add its own message.
    expect(screen.queryByText('No eligible printing for that set and number.')).toBeNull()
    await t.user.keyboard('{Escape}')
    expect(t.search().value).toBe('')
    expect(t.tiles()).toHaveLength(4)
  })

  test('the chip shows the whole deck again', async () => {
    const t = setup()
    await t.loaded()
    await t.user.type(t.search(), 'shock{ArrowDown}{Enter}')
    expect(t.tiles()).toHaveLength(1)
    await t.user.click(screen.getByRole('button', { name: /Showing only Shock/ }))
    expect(t.tiles()).toHaveLength(4)
  })
})

describe('selecting', () => {
  test('a checkbox shows only on hover or focus, and stays once checked', async () => {
    const t = setup()
    await t.loaded()
    // No card is singled out at first, the first one included.
    expect(t.tiles().map(t.shown)).toEqual([false, false, false, false])
    for (const tile of t.tiles()) {
      expect(t.checkboxOf(tile).parentElement!.className).toContain('group-hover:opacity-100')
      expect(t.checkboxOf(tile).parentElement!.className).toContain('group-focus-within:opacity-100')
    }

    // Arrow keys in the filter start at the first card and move the highlight; Enter checks it.
    t.filter().focus()
    await t.user.keyboard('{ArrowRight}')
    expect(t.highlightedTiles()).toEqual(['3× Goblin (TGK1 #4, Nonfoil, NM, en)'])
    // A highlight alone doesn't show the checkbox.
    expect(t.shown(t.tiles()[0])).toBe(false)
    await t.user.keyboard('{ArrowRight}{Enter}')
    expect(t.checkboxOf(t.tiles()[1]).checked).toBe(true)
    await t.user.keyboard('{ArrowRight}')
    expect(t.shown(t.tiles()[1])).toBe(true)
    await t.user.keyboard('{ArrowLeft}{Enter}')
    expect(t.checkboxOf(t.tiles()[1]).checked).toBe(false)
    expect(t.shown(t.tiles()[1])).toBe(false)
  })

  test('the checkboxes can be reached and used with the keyboard alone', async () => {
    const t = setup()
    await t.loaded()
    const boxes = () => t.tiles().map(t.checkboxOf)
    // Every card's checkbox is a Tab stop.
    expect(boxes().map((b) => b.tabIndex)).toEqual([0, 0, 0, 0])
    expect(t.highlightedTiles()).toEqual([])

    t.filter().focus()
    await t.user.tab() // Select shown
    await t.user.tab() // Refresh; Transfer is off, so it's skipped
    await t.user.tab()
    expect(document.activeElement).toBe(boxes()[0])
    // Focus picks the card, for the side panel.
    expect(t.highlightedTiles()).toEqual(['3× Goblin (TGK1 #4, Nonfoil, NM, en)'])

    // Tab goes from card to card, and Space checks the one with focus.
    await t.user.tab()
    await t.user.tab()
    expect(document.activeElement).toBe(boxes()[2])
    expect(t.highlightedTiles()).toEqual(['1× Lightning Bolt (M10 #146, Foil, LP, en)'])
    await t.user.keyboard(' ')
    await t.user.tab()
    await t.user.keyboard(' ')
    expect(boxes().map((b) => b.checked)).toEqual([false, false, true, true])
    // The panel follows the focus.
    expect(within(t.panel()).getByRole('heading', { name: 'Shock' })).toBeTruthy()
    await t.user.tab({ shift: true })
    await t.user.tab({ shift: true })
    expect(document.activeElement).toBe(boxes()[1])

    // The arrow keys also move between cards, and Enter checks one too.
    await t.user.keyboard('{ArrowLeft}{Enter}')
    expect(document.activeElement).toBe(boxes()[0])
    expect(boxes()[0].checked).toBe(true)
    expect(t.transferButton().textContent).toBe('Transfer (3)…')

    await t.user.keyboard('{Escape}')
    expect(document.activeElement).toBe(t.filter())
  })

  test('clicking a checkbox toggles it without moving the highlight', async () => {
    const t = setup()
    await t.loaded()
    await t.user.click(t.tile(/Goblin/))
    await t.user.click(t.checkboxOf(t.tile(/Shock/)))
    expect(t.checkboxOf(t.tile(/Shock/)).checked).toBe(true)
    expect(t.highlightedTiles()).toEqual(['3× Goblin (TGK1 #4, Nonfoil, NM, en)'])
    expect(within(t.panel()).getByRole('heading', { name: 'Goblin' })).toBeTruthy()
  })

  test('Transfer is off until something is selected, and counts the rows', async () => {
    const t = setup()
    await t.loaded()
    expect(t.transferButton().disabled).toBe(true)
    await t.user.click(t.checkboxOf(t.tile(/Shock/)))
    await t.user.click(t.checkboxOf(t.tile(/Foil, LP/)))
    expect(t.transferButton().disabled).toBe(false)
    expect(t.transferButton().textContent).toBe('Transfer (2)…')
    await t.user.click(screen.getByRole('button', { name: 'Clear selection' }))
    expect(t.transferButton().disabled).toBe(true)
    await t.user.click(screen.getByRole('button', { name: 'Select shown' }))
    expect(t.transferButton().textContent).toBe('Transfer (4)…')
  })
})

describe('transferring', () => {
  async function openTransfer() {
    const t = setup()
    await t.loaded()
    await t.user.click(t.checkboxOf(t.tile(/^4× Lightning Bolt/)))
    await t.user.click(t.checkboxOf(t.tile(/Shock/)))
    await t.user.click(t.transferButton())
    const dialog = screen.getByRole('dialog', { name: 'Transfer from Collection' })
    const submit = within(dialog).getByRole('button', { name: 'Transfer' }) as HTMLButtonElement
    const status = within(dialog).getByRole('status')
    const quantity = (name: string) => within(dialog).getByRole('textbox', { name: `How many of ${name} to move` }) as HTMLInputElement
    return { ...t, dialog, submit, status, quantity }
  }

  test('starts with every copy, and waits for a deck', async () => {
    const t = await openTransfer()
    expect(document.activeElement).toBe(within(t.dialog).getByRole('combobox', { name: 'Move to' }))
    expect(within(t.dialog).getAllByRole('option').map((o) => o.textContent)).toEqual(['Choose a deck…', 'Burn'])
    expect(t.quantity('Lightning Bolt').value).toBe('4')
    expect(t.quantity('Shock').value).toBe('2')
    expect(t.submit.disabled).toBe(true)
    expect(t.status.textContent).toBe('Choose the deck to move them to.')
    expect(screen.getByRole('textbox', { name: 'Filter cards' })).toBeTruthy()
  })

  test('checks the quantities as you type', async () => {
    const t = await openTransfer()
    await t.user.selectOptions(within(t.dialog).getByRole('combobox', { name: 'Move to' }), 'Burn')
    expect(t.status.textContent).toBe('Moves 6 cards from Collection to Burn.')
    await t.user.clear(t.quantity('Lightning Bolt'))
    await t.user.type(t.quantity('Lightning Bolt'), '5')
    expect(t.status.textContent).toBe('Collection has only 4 of Lightning Bolt.')
    expect(t.quantity('Lightning Bolt').getAttribute('aria-invalid')).toBe('true')
    expect(t.submit.disabled).toBe(true)
    await t.user.clear(t.quantity('Lightning Bolt'))
    expect(t.status.textContent).toBe('Enter how many of Lightning Bolt to move.')
    await t.user.type(t.quantity('Lightning Bolt'), '3')
    expect(t.status.textContent).toBe('Moves 5 cards from Collection to Burn.')
    expect(t.submit.disabled).toBe(false)
  })

  test('confirming says it isn’t connected yet, writes nothing, and clears the selection', async () => {
    const t = await openTransfer()
    await t.user.selectOptions(within(t.dialog).getByRole('combobox', { name: 'Move to' }), 'Burn')
    await t.user.click(t.submit)
    await act(async () => {})

    expect(screen.queryByRole('dialog', { name: 'Transfer from Collection' })).toBeNull()
    expect(screen.getByText('Transfer isn’t connected to the sheet yet. It would move 6 cards from Collection to Burn.')).toBeTruthy()
    expect(t.queue.getSnapshot().items).toEqual([])
    expect(t.transferButton().disabled).toBe(true)
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Filter cards' }))
  })

  test('Cancel changes nothing, and page shortcuts wait while it’s open', async () => {
    const t = await openTransfer()
    await t.user.keyboard('?')
    expect(screen.queryByRole('dialog', { name: 'Keyboard shortcuts' })).toBeNull()
    await t.user.click(within(t.dialog).getByRole('button', { name: 'Cancel' }))
    await act(async () => {})
    expect(screen.queryByRole('dialog', { name: 'Transfer from Collection' })).toBeNull()
    expect(t.transferButton().textContent).toBe('Transfer (2)…')
  })
})
