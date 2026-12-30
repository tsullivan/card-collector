// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { prepareCardData } from './lib/data/load.ts'
import { SheetQueue } from './lib/sheets/queue.ts'
import type {
  DeckDescriptions,
  DeckReader,
  DeckRow,
  DeckRowsReply,
  DescriptionReply,
  Transferer,
  TransferReply,
} from './lib/sheets/transport.ts'
import { TransferHistory } from './lib/transferHistory.ts'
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
  deckRow({ row: 4, name: 'Shock', cardId: 'm10-50', collectorNumber: '50', quantity: 2 }),
  deckRow({ row: 5, name: 'Goblin', kind: 'Token', cardId: 'tgk1-4', set: 'tgk1', collectorNumber: '4', quantity: 3 }),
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
  mode = 'trade',
  decks = { Collection: COLLECTION } as Record<string, DeckRow[]>,
  reply,
  withReader = true,
  transfer = async () => ({ type: 'ok', moves: [] }),
  descriptions,
}: {
  mode?: 'trade' | 'search'
  decks?: Record<string, DeckRow[]>
  /** Answers instead of `decks`. */
  reply?: () => DeckRowsReply
  withReader?: boolean
  /** Null: no transfer history, as without Google. */
  transfer?: Transferer | null
  descriptions?: DeckDescriptions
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
  const transferFn = vi.fn<Transferer>(transfer ?? (async () => ({ type: 'ok', moves: [] })))
  let n = 0
  const transfers =
    transfer === null
      ? undefined
      : new TransferHistory({
          storage: { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => void memory.set(k, v) },
          transfer: transferFn,
          uuid: () => `t${++n}`,
        })
  const readDeck = vi.fn<DeckReader>(async (_sheet, deck) => reply?.() ?? { type: 'ok', deck, rows: decks[deck] ?? [] })
  render(
    <Workspace
      cards={{ data, error: null, checkedAt: null }}
      queue={queue}
      sheet={{ id: 'sheet-1', name: 'Tim MTG Collection' }}
      readDeck={withReader ? readDeck : undefined}
      transfers={transfers}
      descriptions={descriptions}
    />,
  )
  const user = userEvent.setup()
  const filter = () => screen.getByRole('textbox', { name: 'Filter cards' }) as HTMLInputElement
  const tiles = () => within(screen.getByRole('listbox', { name: /^Cards in/ })).getAllByRole('option')
  /** The box to click, which is for the mouse and hidden from screen readers. */
  const checkboxOf = (el: HTMLElement) => el.querySelector<HTMLInputElement>('input[type="checkbox"]')!
  /** A tile's card: "4× Lightning Bolt (…)". */
  const cardOf = (el: HTMLElement) => el.getAttribute('aria-label')!
  const tileNames = () => tiles().map(cardOf)
  const tile = (name: RegExp) => tiles().find((t) => name.test(cardOf(t)))!
  const transferButton = () => screen.getByRole('button', { name: /^Transfer/ }) as HTMLButtonElement
  /** Shown without hover or focus. */
  const shown = (el: HTMLElement) => checkboxOf(el).parentElement!.className.split(' ').includes('opacity-100')
  const highlightedTiles = () => tiles().filter((el) => el.className.split(' ').includes('border-indigo-500')).map(cardOf)
  const panel = () => screen.getByRole('region', { name: 'Card panel' })
  const loaded = () => screen.findByRole('listbox', { name: /^Cards in/ })
  return { queue, readDeck, transferFn, transfers, user, filter, tiles, tileNames, tile, cardOf, transferButton, checkboxOf, shown, highlightedTiles, panel, loaded }
}

/** Descriptions kept in memory. */
function descriptionStore(initial = '') {
  let saved = initial
  return {
    read: vi.fn<DeckDescriptions['read']>(async (): Promise<DescriptionReply> => ({ type: 'ok', description: saved })),
    write: vi.fn<DeckDescriptions['write']>(async (_sheet, _deck, description) => {
      saved = description
      return { type: 'ok', description }
    }),
  }
}

describe('switching modes', () => {
  test('the mode menu switches to Trade, and the choice is remembered', async () => {
    const t = setup({ mode: 'search' })
    expect(screen.getByRole('combobox', { name: 'Search cards and tokens' })).toBeTruthy()
    const icon = () => screen.getByRole('button', { name: /^Mode:/ }).querySelector('[data-mode-icon]')?.getAttribute('data-mode-icon')
    // The button shows the current mode's icon.
    expect(icon()).toBe('search')
    await t.user.click(screen.getByRole('button', { name: 'Mode: Search' }))
    const menu = screen.getByRole('dialog', { name: 'Mode' })
    expect(within(menu).getByRole('button', { name: /^Search/ }).getAttribute('aria-pressed')).toBe('true')
    await t.user.click(within(menu).getByRole('button', { name: /^Trade/ }))

    expect(screen.queryByRole('dialog', { name: 'Mode' })).toBeNull()
    await t.loaded()
    expect(document.activeElement).toBe(t.filter())
    expect(storage.get('mtg-typeahead.mode')).toBe('trade')
    expect(screen.getByRole('button', { name: 'Mode: Trade' })).toBeTruthy()
    expect(icon()).toBe('trade')
  })

  test('back in Search, entering works as before', async () => {
    const t = setup()
    await t.loaded()
    await t.user.click(screen.getByRole('button', { name: 'Mode: Trade' }))
    await t.user.click(screen.getByRole('button', { name: /^Search/ }))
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

describe('sorting a deck', () => {
  const MIXED: DeckRow[] = [
    deckRow({ row: 2, name: 'Shock', setName: 'Gamma', cardId: 'm10-50', collectorNumber: '50', priceUsd: '0.5', firstAdded: 100 }),
    deckRow({ row: 3, name: 'Kor Skyfisher', setName: 'Alpha', cardId: 'm10-8', collectorNumber: '8', priceUsd: '0.25', firstAdded: 300 }),
    deckRow({ row: 4, name: 'Ajani Goldmane', setName: 'Beta', cardId: 'm10-9', collectorNumber: '9', priceUsd: '3', firstAdded: 200 }),
  ]
  const order = (t: ReturnType<typeof setup>) => t.tileNames().map((n) => n.replace(/^\d+× | \(.*$/g, ''))

  test('by price and date, and the choice is kept', async () => {
    const t = setup({ decks: { Collection: MIXED } })
    await t.loaded()
    const select = screen.getByRole('combobox', { name: 'Sort by' })
    expect(order(t)).toEqual(['Ajani Goldmane', 'Kor Skyfisher', 'Shock'])
    await t.user.selectOptions(select, 'Price (high to low)')
    expect(order(t)).toEqual(['Ajani Goldmane', 'Shock', 'Kor Skyfisher'])
    await t.user.selectOptions(select, 'Date added (newest)')
    expect(order(t)).toEqual(['Kor Skyfisher', 'Ajani Goldmane', 'Shock'])
    expect(storage.get('mtg-typeahead.sort')).toBe('added')
  })

  test('by set name, with a heading for each group, and the arrow keys cross them', async () => {
    storage.set('mtg-typeahead.sort', 'type')
    const t = setup({ decks: { Collection: MIXED } })
    await t.loaded()
    expect(order(t)).toEqual(['Kor Skyfisher', 'Ajani Goldmane', 'Shock'])
    const list = screen.getByRole('listbox', { name: /^Cards in/ })
    expect(within(list).getAllByRole('button').map((h) => h.getAttribute('aria-label'))).toEqual([
      'Alpha · M10, 1 rows', 'Beta · M10, 1 rows', 'Gamma · M10, 1 rows',
    ])
    // A heading says how many of its cards are selected, once any are.
    await t.user.click(t.checkboxOf(t.tile(/Ajani/)))
    expect(within(list).getAllByRole('button').map((h) => h.getAttribute('aria-label'))).toEqual([
      'Alpha · M10, 1 rows', 'Beta · M10, 1 rows, 1 selected', 'Gamma · M10, 1 rows',
    ])
    expect(within(list).getByText('1 selected')).toBeTruthy()
    await t.user.click(t.filter())
    await t.user.keyboard('{ArrowDown}{ArrowDown}')
    expect(t.highlightedTiles()).toEqual([t.cardOf(t.tile(/Ajani/))])
    await t.user.keyboard('{ArrowDown}{ArrowUp}')
    expect(t.highlightedTiles()).toEqual([t.cardOf(t.tile(/Ajani/))])
  })
})

describe('collapsing a set’s group', () => {
  const ROWS: DeckRow[] = [
    deckRow({ row: 2, name: 'Shock', setName: 'Gamma', cardId: 'm10-50', collectorNumber: '50' }),
    deckRow({ row: 3, name: 'Kor Skyfisher', setName: 'Alpha', cardId: 'm10-8', collectorNumber: '8' }),
    deckRow({ row: 4, name: 'Ajani Goldmane', setName: 'Beta', cardId: 'm10-9', collectorNumber: '9' }),
  ]

  test('hides and shows a group’s cards, and the arrow keys skip hidden ones', async () => {
    storage.set('mtg-typeahead.sort', 'type')
    const t = setup({ decks: { Collection: ROWS } })
    await t.loaded()
    const heading = (name: RegExp) => within(screen.getByRole('listbox', { name: /^Cards in/ })).getByRole('button', { name })
    await t.user.click(heading(/^Beta/))
    expect(heading(/^Beta/).getAttribute('aria-expanded')).toBe('false')
    expect(t.tileNames().map((n) => n.replace(/^\d+× | \(.*$/g, ''))).toEqual(['Kor Skyfisher', 'Shock'])
    await t.user.click(t.filter())
    await t.user.keyboard('{ArrowDown}{ArrowDown}')
    expect(t.highlightedTiles()).toEqual([t.cardOf(t.tile(/Shock/))])
    // Enter on a heading toggles it, and doesn't check a card.
    heading(/^Beta/).focus()
    await t.user.keyboard('{Enter}')
    expect(t.tiles()).toHaveLength(3)
    expect(t.transferButton().disabled).toBe(true)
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
    expect(screen.getByText('10 cards')).toBeTruthy()
  })

  test('info opens the deck’s totals, whatever the list is filtered to', async () => {
    const t = setup()
    await t.loaded()
    await t.user.type(t.filter(), 'shock')
    await t.user.click(screen.getByRole('button', { name: 'Collection info' }))
    const dialog = screen.getByRole('dialog', { name: /^Collection/ })
    expect(dialog.textContent).toContain('10 cards')
    // 4 and 2 nonfoil, 1 foil and 3 tokens at the fixtures' prices.
    expect(within(dialog).getByRole('region', { name: 'Total value' }).textContent).toContain('$12.00')
    const types = within(dialog).getByRole('region', { name: 'Card types' }).querySelector('dl')!
    expect(types.textContent).toBe('Lands0Creatures0Artifacts0Other spells7Tokens3')
    await t.user.click(within(dialog).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog', { name: /^Collection/ })).toBeNull()
    // The mouse never took focus from the filter.
    expect(document.activeElement).toBe(t.filter())
  })

  test('a description can be added, edited and left alone', async () => {
    const store = descriptionStore()
    const t = setup({ descriptions: store })
    await t.loaded()
    await t.user.click(screen.getByRole('button', { name: 'Collection info' }))
    const section = () => within(screen.getByRole('region', { name: 'Description' }))
    const box = () => section().getByRole('textbox', { name: 'Description' }) as HTMLTextAreaElement

    expect(await section().findByText('No description yet.')).toBeTruthy()
    await t.user.click(section().getByRole('button', { name: 'Add description' }))
    expect(document.activeElement).toBe(box())
    await t.user.type(box(), '  Black-Red Removal · Standard ')
    await t.user.click(section().getByRole('button', { name: 'Save' }))
    expect(store.write).toHaveBeenLastCalledWith('sheet-1', 'Collection', 'Black-Red Removal · Standard', expect.any(AbortSignal))
    expect(section().getByText('Black-Red Removal · Standard')).toBeTruthy()
    const edit = () => section().getByRole('button', { name: 'Edit description' })
    expect(document.activeElement).toBe(edit())

    await t.user.click(edit())
    await t.user.type(box(), ', big threats')
    await t.user.click(section().getByRole('button', { name: 'Cancel' }))
    expect(section().getByText('Black-Red Removal · Standard')).toBeTruthy()
    expect(store.write).toHaveBeenCalledTimes(1)

    await t.user.click(edit())
    await t.user.type(box(), '{Enter}Finish with Lizards{Control>}{Enter}{/Control}')
    expect(store.write).toHaveBeenLastCalledWith(
      'sheet-1', 'Collection', 'Black-Red Removal · Standard\nFinish with Lizards', expect.any(AbortSignal),
    )
  })

  test('unsaved text stays after a failed save and closing the info', async () => {
    const store = descriptionStore('Old')
    store.write.mockResolvedValueOnce({ type: 'temporary', message: 'HTTP 503' })
    const t = setup({ descriptions: store })
    await t.loaded()
    const open = () => t.user.click(screen.getByRole('button', { name: 'Collection info' }))
    const section = () => within(screen.getByRole('region', { name: 'Description' }))
    const box = () => section().getByRole('textbox', { name: 'Description' }) as HTMLTextAreaElement

    await open()
    await t.user.click(await section().findByRole('button', { name: 'Edit description' }))
    await t.user.type(box(), ' and new')
    await t.user.click(section().getByRole('button', { name: 'Save' }))
    expect(section().getByRole('alert').textContent).toBe('Not saved. HTTP 503')
    await t.user.click(screen.getByRole('button', { name: 'Close' }))

    await open()
    expect(box().value).toBe('Old and new')
    await t.user.click(section().getByRole('button', { name: 'Save' }))
    expect(section().getByText('Old and new')).toBeTruthy()
  })

  test('a description that can’t be read says so, and can be tried again', async () => {
    const store = descriptionStore('Burn them')
    const working = store.read.getMockImplementation()!
    store.read.mockResolvedValue({ type: 'bad_token' })
    const t = setup({ descriptions: store })
    await t.loaded()
    await t.user.click(screen.getByRole('button', { name: 'Collection info' }))
    const section = within(screen.getByRole('region', { name: 'Description' }))
    expect((await section.findByRole('alert')).textContent).toContain('Your Google sign-in ended.')
    store.read.mockImplementation(working)
    await t.user.click(section.getByRole('button', { name: 'Try again' }))
    expect(await section.findByText('Burn them')).toBeTruthy()
  })

  test('an empty deck has info too, so it can be described', async () => {
    const t = setup({ decks: { Collection: [] }, descriptions: descriptionStore() })
    await t.loaded()
    expect(screen.getByText('0 cards')).toBeTruthy()
    await t.user.click(screen.getByRole('button', { name: 'Collection info' }))
    const section = within(screen.getByRole('region', { name: 'Description' }))
    await t.user.click(await section.findByRole('button', { name: 'Add description' }))
    await t.user.type(section.getByRole('textbox', { name: 'Description' }), 'Ramp')
    await t.user.click(section.getByRole('button', { name: 'Save' }))
    expect(section.getByText('Ramp')).toBeTruthy()
  })

  test('hovering over info shows the description, read once', async () => {
    const store = descriptionStore('Black-Red Removal')
    const t = setup({ descriptions: store })
    await t.loaded()
    const link = screen.getByRole('button', { name: 'Collection info' })
    expect(store.read).not.toHaveBeenCalled()
    await t.user.hover(link)
    const tip = await screen.findByRole('tooltip')
    expect(tip.textContent).toBe('Black-Red Removal')
    expect(link.getAttribute('aria-describedby')).toBe(tip.id)
    // The pointer can move onto it. (userEvent leaves out where the pointer went, as a browser wouldn't.)
    fireEvent.mouseOut(link, { relatedTarget: tip })
    fireEvent.mouseOver(tip, { relatedTarget: link })
    expect(screen.getByRole('tooltip')).toBeTruthy()
    await t.user.unhover(link)
    expect(screen.queryByRole('tooltip')).toBeNull()
    await t.user.hover(link)
    expect(screen.getByRole('tooltip').textContent).toBe('Black-Red Removal')
    expect(store.read).toHaveBeenCalledTimes(1)
    await t.user.click(screen.getByRole('button', { name: 'Refresh' }))
    await t.loaded()
    await t.user.hover(screen.getByRole('button', { name: 'Collection info' }))
    expect(store.read).toHaveBeenCalledTimes(2)
  })

  test('keyboard focus on info shows it too, and Esc hides it without clearing the filter', async () => {
    const t = setup({ descriptions: descriptionStore() })
    await t.loaded()
    const link = screen.getByRole('button', { name: 'Collection info' })
    act(() => link.focus())
    expect((await screen.findByRole('tooltip')).textContent).toBe('No description yet.')
    await t.user.keyboard('{Escape}')
    expect(screen.queryByRole('tooltip')).toBeNull()
    expect(document.activeElement).toBe(link)
    act(() => t.filter().focus())

    // Shown by the pointer while typing elsewhere: Esc only hides it.
    await t.user.type(t.filter(), 'bolt')
    await t.user.hover(link)
    await t.user.keyboard('{Escape}')
    expect(screen.queryByRole('tooltip')).toBeNull()
    expect(t.filter().value).toBe('bolt')

    // Opening the info closes it.
    await t.user.unhover(link)
    await t.user.click(link)
    expect(screen.queryByRole('tooltip')).toBeNull()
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
    const facts = panel.querySelector('dl[aria-label="In this deck"]')!
    expect(within(panel).getByLabelText('Printing details').textContent).toContain('Released2009-07-17')
    expect(facts.textContent).toContain('Quantity1')
    expect(facts.textContent).toContain('FinishFoil')
    expect(facts.textContent).toContain('ConditionLightly Played (LP)')
    expect(within(panel).queryByRole('button')).toBeNull()
    expect(within(panel).queryByRole('textbox')).toBeNull()
    expect(within(panel).queryByRole('combobox')).toBeNull()
  })

  test('a row the card data lacks still shows, from the sheet', async () => {
    const t = setup({
      decks: { Collection: [deckRow({ name: 'Mystery Promo', cardId: 'gone', set: 'xyz', setName: 'Unknown Promos', collectorNumber: '7' })] },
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

describe('filtering a deck', () => {
  test('the filter narrows as you type: name, type line, token, set, finish', async () => {
    const t = setup({
      decks: {
        Collection: [
          ...COLLECTION,
          deckRow({ row: 6, name: 'Kor Skyfisher', cardId: 'm10-8', collectorNumber: '8' }),
          deckRow({ row: 7, name: 'Ajani Goldmane', cardId: 'm10-9', collectorNumber: '9' }),
        ],
      },
    })
    await t.loaded()
    const names = () => t.tiles().map((el) => t.cardOf(el).replace(/ \(.*/, ''))
    expect(t.tiles()).toHaveLength(6)

    await t.user.type(t.filter(), 'soldier')
    expect(names()).toEqual(['1× Kor Skyfisher'])
    await t.user.clear(t.filter())
    await t.user.type(t.filter(), 'Legendary')
    expect(names()).toEqual(['1× Ajani Goldmane'])
    await t.user.clear(t.filter())
    await t.user.type(t.filter(), 'token')
    expect(names()).toEqual(['3× Goblin'])
    await t.user.clear(t.filter())
    await t.user.type(t.filter(), 'foil')
    expect(names()).toEqual(['1× Lightning Bolt'])
    await t.user.clear(t.filter())
    await t.user.type(t.filter(), 'instant m10')
    expect(names()).toEqual(['4× Lightning Bolt', '1× Lightning Bolt', '2× Shock'])
    expect(screen.getByText('3 of 6 rows')).toBeTruthy()
  })

  test('with no match, the list is empty; Esc shows the deck again', async () => {
    const t = setup()
    await t.loaded()
    await t.user.type(t.filter(), 'human')
    expect(screen.getByText('No cards in Collection match.')).toBeTruthy()
    await t.user.keyboard('{Escape}')
    expect(t.filter().value).toBe('')
    expect(t.tiles()).toHaveLength(4)
  })

  test('there is no search box, and / goes to the filter', async () => {
    const t = setup()
    await t.loaded()
    expect(screen.queryByRole('combobox', { name: /search/i })).toBeNull()
    expect(document.activeElement).toBe(t.filter())
    t.filter().blur()
    await t.user.keyboard('/')
    expect(document.activeElement).toBe(t.filter())
    expect(t.filter().value).toBe('')
  })

  describe('with a card active', () => {
    const SHOCK = '2× Shock (M10 #50, Nonfoil, NM, en)'
    /** The cards scrolled to, however many times. jsdom doesn't scroll. */
    let scrolledTo: Set<string | null>
    beforeEach(() => {
      scrolledTo = new Set()
      Element.prototype.scrollIntoView = function () {
        scrolledTo.add(this.getAttribute('aria-label'))
      }
    })
    afterEach(() => {
      delete (Element.prototype as Partial<Element>).scrollIntoView
    })

    test.each([
      ['Esc', async (t: ReturnType<typeof setup>) => t.user.type(t.filter(), '{Escape}')],
      ['deleting the words', async (t: ReturnType<typeof setup>) => t.user.clear(t.filter())],
    ])('clearing the filter with %s keeps it active and in sight', async (_, clear) => {
      const t = setup()
      await t.loaded()
      await t.user.type(t.filter(), 'shock')
      await t.user.click(t.tile(/Shock/))
      scrolledTo = new Set()
      await clear(t)
      expect(t.tiles()).toHaveLength(4)
      expect(t.highlightedTiles()).toEqual([SHOCK])
      expect(within(t.panel()).getByText('Shock')).toBeTruthy()
      expect([...scrolledTo]).toEqual([SHOCK])
    })

    test('the next filter shows its first card, not the place the last one left', async () => {
      const t = setup()
      await t.loaded()
      await t.user.click(t.tile(/Shock/))
      scrolledTo = new Set()
      await t.user.type(t.filter(), 'm10')
      expect([...scrolledTo]).toEqual(['4× Lightning Bolt (M10 #146, Nonfoil, NM, en)'])
    })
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
      expect(t.checkboxOf(tile).parentElement!.className).toContain('group-focus-visible:opacity-100')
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

  test('the cards can be reached and checked with the keyboard alone', async () => {
    const t = setup()
    await t.loaded()
    // Every card is a Tab stop; its box is for the mouse.
    expect(t.tiles().map((el) => el.tabIndex)).toEqual([0, 0, 0, 0])
    expect(t.tiles().map((el) => t.checkboxOf(el).tabIndex)).toEqual([-1, -1, -1, -1])
    expect(t.highlightedTiles()).toEqual([])

    t.filter().focus()
    await t.user.tab() // Sort by
    await t.user.tab() // Select shown
    await t.user.tab() // Refresh; Transfer is off, so it's skipped
    await t.user.tab()
    expect(document.activeElement).toBe(t.tiles()[0])
    // Focus picks the card, for the side panel.
    expect(t.highlightedTiles()).toEqual(['3× Goblin (TGK1 #4, Nonfoil, NM, en)'])

    // Tab goes from card to card, and Space checks the one with focus.
    await t.user.tab()
    await t.user.tab()
    expect(document.activeElement).toBe(t.tiles()[2])
    expect(t.highlightedTiles()).toEqual(['1× Lightning Bolt (M10 #146, Foil, LP, en)'])
    await t.user.keyboard(' ')
    await t.user.tab()
    await t.user.keyboard(' ')
    expect(t.tiles().map((el) => t.checkboxOf(el).checked)).toEqual([false, false, true, true])
    // A checked card is a selected option.
    expect(t.tiles().map((el) => el.getAttribute('aria-selected'))).toEqual(['false', 'false', 'true', 'true'])
    // The panel follows the focus.
    expect(within(t.panel()).getByRole('heading', { name: 'Shock' })).toBeTruthy()
    await t.user.tab({ shift: true })
    await t.user.tab({ shift: true })
    expect(document.activeElement).toBe(t.tiles()[1])

    // The arrow keys also move between cards, and Enter checks one too.
    await t.user.keyboard('{ArrowLeft}{Enter}')
    expect(document.activeElement).toBe(t.tiles()[0])
    expect(t.checkboxOf(t.tiles()[0]).checked).toBe(true)
    expect(t.transferButton().textContent).toBe('Transfer (3)…')

    await t.user.keyboard('{Escape}')
    expect(document.activeElement).toBe(t.filter())
  })

  test('clicking a card focuses it, out of the filter', async () => {
    const t = setup()
    await t.loaded()
    t.filter().focus()
    await t.user.click(t.tile(/Shock/))
    expect(document.activeElement).toBe(t.tile(/Shock/))
    expect(t.highlightedTiles()).toEqual(['2× Shock (M10 #50, Nonfoil, NM, en)'])
    // Typing on a card goes back to the filter.
    await t.user.keyboard('f')
    expect(document.activeElement).toBe(t.filter())
  })

  test('the arrow keys work from anywhere on the page', async () => {
    const t = setup()
    await t.loaded()
    // As after a click on the page: nothing has focus.
    ;(document.activeElement as HTMLElement | null)?.blur()
    expect(document.activeElement).toBe(document.body)
    await t.user.keyboard('{ArrowRight}')
    expect(t.highlightedTiles()).toEqual(['3× Goblin (TGK1 #4, Nonfoil, NM, en)'])
    // The focus goes to the card, so the keys go on from there.
    expect(document.activeElement).toBe(t.tiles()[0])
    await t.user.keyboard('{ArrowRight} ')
    expect(document.activeElement).toBe(t.tiles()[1])
    expect(t.checkboxOf(t.tiles()[1]).checked).toBe(true)

    // At an edge, the arrow still takes the focus to the card.
    ;(document.activeElement as HTMLElement).blur()
    await t.user.keyboard('{ArrowLeft}{ArrowLeft}')
    expect(document.activeElement).toBe(t.tiles()[0])
    ;(document.activeElement as HTMLElement).blur()
    await t.user.keyboard('{ArrowLeft}')
    expect(document.activeElement).toBe(t.tiles()[0])

    // From a button too.
    const refresh = screen.getByRole('button', { name: 'Refresh' })
    refresh.focus()
    await t.user.keyboard('{ArrowLeft}')
    expect(document.activeElement).toBe(t.tiles()[0])

    expect(t.highlightedTiles()).toEqual(['3× Goblin (TGK1 #4, Nonfoil, NM, en)'])
  })

  test('Refresh keeps the list and the focus while the deck is read again', async () => {
    const t = setup()
    await t.loaded()
    await t.user.click(t.tile(/Shock/))
    const reads = t.readDeck.mock.calls.length
    await t.user.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(t.readDeck.mock.calls.length).toBe(reads + 1)
    expect(screen.queryByText('Reading Collection…')).toBeNull()
    expect(document.activeElement).toBe(t.tile(/Shock/))
    await act(async () => {})
    expect(document.activeElement).toBe(t.tile(/Shock/))
    expect(t.highlightedTiles()).toEqual(['2× Shock (M10 #50, Nonfoil, NM, en)'])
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

describe('copies, sorted under headings', () => {
  const byName = (t: ReturnType<typeof setup>) =>
    t.user.selectOptions(screen.getByRole('combobox', { name: 'Sort by' }), 'Name (A to Z)')
  const bolt = 'Lightning Bolt (M10 #146, Nonfoil, NM, en)'

  async function underHeadings(options: Parameters<typeof setup>[0] = {}) {
    storage.set('mtg-typeahead.sort', 'type')
    const t = setup(options)
    await t.loaded()
    return t
  }

  test('each has a tile of its own, and the other orders share one', async () => {
    const t = await underHeadings({ decks: { Collection: [deckRow({ row: 2, quantity: 3 })] } })
    expect(t.tileNames()).toEqual([`${bolt}, copy 1 of 3`, `${bolt}, copy 2 of 3`, `${bolt}, copy 3 of 3`])
    expect(screen.queryByText('3×')).toBeNull()
    await byName(t)
    expect(t.tileNames()).toEqual([`3× ${bolt}`])
    expect(screen.getByText('3×')).toBeTruthy()
  })

  test('are checked one by one, and that many move, in either order', async () => {
    const t = await underHeadings()
    await t.user.click(t.checkboxOf(t.tile(/Goblin.*copy 1 of 3/)))
    await t.user.click(t.checkboxOf(t.tile(/Goblin.*copy 3 of 3/)))
    expect(t.tiles().filter((el) => el.getAttribute('aria-selected') === 'true')).toHaveLength(2)
    expect(t.transferButton().textContent).toBe('Transfer (2)…')

    await byName(t)
    expect(t.cardOf(t.tile(/Goblin/))).toBe('3× Goblin (TGK1 #4, Nonfoil, NM, en), 2 of 3 selected')
    expect(t.checkboxOf(t.tile(/Goblin/)).indeterminate).toBe(true)
    // One tile is checked here.
    expect(t.transferButton().textContent).toBe('Transfer (1)…')
    await t.user.click(t.transferButton())
    const dialog = screen.getByRole('dialog', { name: 'Transfer from Collection' })
    const quantity = within(dialog).getByRole('textbox', { name: 'How many of Goblin to move' }) as HTMLInputElement
    expect(quantity.value).toBe('2')
    await t.user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await act(async () => {})

    // Unchecking the shared tile unchecks every copy.
    await t.user.click(t.checkboxOf(t.tile(/Goblin/)))
    expect(t.transferButton().disabled).toBe(true)
  })

  test('Select shown and the count go by copies', async () => {
    const t = await underHeadings()
    await t.user.click(screen.getByRole('button', { name: 'Select shown' }))
    expect(t.transferButton().textContent).toBe('Transfer (10)…')
    await t.user.type(t.filter(), 'goblin')
    expect(screen.getByText('3 of 10 cards')).toBeTruthy()
  })

  test('the arrow keys step through them, and their card stays picked in another order', async () => {
    const t = await underHeadings({ decks: { Collection: [deckRow({ row: 2, quantity: 3 })] } })
    await t.user.click(t.tiles()[0]!)
    await t.user.keyboard('{ArrowRight}{ArrowRight}')
    expect(t.highlightedTiles()).toEqual([`${bolt}, copy 3 of 3`])
    await byName(t)
    expect(t.highlightedTiles()).toEqual([`3× ${bolt}`])
    expect(within(t.panel()).getByRole('heading', { name: 'Lightning Bolt' })).toBeTruthy()
  })
})

describe('transferring', () => {
  async function openTransfer(options: Parameters<typeof setup>[0] = {}) {
    const t = setup(options)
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

  const chooseBurn = (t: Awaited<ReturnType<typeof openTransfer>>) =>
    t.user.selectOptions(within(t.dialog).getByRole('combobox', { name: 'Move to' }), 'Burn')

  test('moving: the dialog waits, then closes, the deck is read again and the cards are listed', async () => {
    let answer!: (reply: TransferReply) => void
    const t = await openTransfer({ transfer: () => new Promise((resolve) => (answer = resolve)) })
    await chooseBurn(t)
    await t.user.click(t.submit)

    expect(t.status.textContent).toBe('Moving 6 cards from Collection to Burn…')
    expect(t.submit.disabled).toBe(true)
    expect((within(t.dialog).getByRole('button', { name: 'Cancel' }) as HTMLButtonElement).disabled).toBe(true)
    expect(t.transferFn).toHaveBeenCalledWith(
      {
        id: 't1',
        sheetId: 'sheet-1',
        from: 'Collection',
        to: 'Burn',
        moves: [
          { from: 'Collection', to: 'Burn', key: 'm10-146|nonfoil|NM|en', quantity: 4, row: expect.any(Number), added: null, seen: 4 },
          { from: 'Collection', to: 'Burn', key: 'm10-50|nonfoil|NM|en', quantity: 2, row: expect.any(Number), added: null, seen: 2 },
        ],
        retry: false,
      },
      expect.any(AbortSignal),
    )
    const reads = t.readDeck.mock.calls.length
    await act(async () => answer({ type: 'ok', moves: [] }))

    expect(screen.queryByRole('dialog', { name: 'Transfer from Collection' })).toBeNull()
    expect(screen.getByText('Moved 6 cards from Collection to Burn.')).toBeTruthy()
    expect(t.readDeck.mock.calls.length).toBe(reads + 1)
    expect(t.transferButton().disabled).toBe(true)
    const recent = screen.getByRole('region', { name: 'Recent transfers' })
    expect(within(recent).getByText('Collection → Burn')).toBeTruthy()
    expect(within(recent).getAllByRole('button', { name: /^Undo:/ }).map((b) => b.getAttribute('aria-label'))).toEqual([
      'Undo: move 4× Lightning Bolt back to Collection',
      'Undo: move 2× Shock back to Collection',
    ])
    expect(t.queue.getSnapshot().items).toEqual([])
  })

  test('a refusal keeps the dialog open, says why, and shows the deck as it is now', async () => {
    const t = await openTransfer({
      transfer: async () => ({ type: 'rejected', code: 'changed', message: '“Collection” now has 3 of Shock, not 2. Refresh and try again.' }),
    })
    await chooseBurn(t)
    const reads = t.readDeck.mock.calls.length
    await t.user.click(t.submit)
    await act(async () => {})

    expect(screen.getByRole('dialog', { name: 'Transfer from Collection' })).toBeTruthy()
    expect(t.status.textContent).toBe('Not moved: “Collection” now has 3 of Shock, not 2. Refresh and try again.')
    expect(t.readDeck.mock.calls.length).toBe(reads + 1)
    expect(screen.queryByRole('region', { name: 'Recent transfers' })).toBeNull()
  })

  test('an unconfirmed move closes the dialog and shows in Recent transfers with Retry', async () => {
    const t = await openTransfer({ transfer: async () => ({ type: 'temporary', message: 'HTTP 503', notWritten: true }) })
    await chooseBurn(t)
    await t.user.click(t.submit)
    await act(async () => {})

    expect(screen.queryByRole('dialog', { name: 'Transfer from Collection' })).toBeNull()
    expect(screen.getByText('The move from Collection to Burn isn’t confirmed. See Recent transfers.')).toBeTruthy()
    const recent = screen.getByRole('region', { name: 'Recent transfers' })
    expect(within(recent).getByText('not confirmed: HTTP 503')).toBeTruthy()
    expect(within(recent).queryByRole('button', { name: /^Undo/ })).toBeNull()

    t.transferFn.mockResolvedValueOnce({ type: 'ok', moves: [] })
    await t.user.click(within(recent).getByRole('button', { name: 'Retry' }))
    await act(async () => {})
    expect(t.transferFn).toHaveBeenLastCalledWith(expect.objectContaining({ id: 't1' }), expect.any(AbortSignal))
    expect(within(recent).getByText('moved')).toBeTruthy()
  })

  test('Undo moves one card back', async () => {
    const t = await openTransfer()
    await chooseBurn(t)
    await t.user.click(t.submit)
    await act(async () => {})
    const recent = screen.getByRole('region', { name: 'Recent transfers' })
    await t.user.click(within(recent).getByRole('button', { name: 'Undo: move 2× Shock back to Collection' }))
    await act(async () => {})

    expect(t.transferFn).toHaveBeenLastCalledWith(
      expect.objectContaining({
        from: 'Burn',
        to: 'Collection',
        moves: [{ from: 'Burn', to: 'Collection', key: 'm10-50|nonfoil|NM|en', quantity: 2, added: null, seen: 2 }],
        undoOf: 't1#2',
      }),
      expect.any(AbortSignal),
    )
    expect(screen.getByText('Moved 2× Shock back to Collection.')).toBeTruthy()
    expect(within(recent).getByText('moved back to Collection')).toBeTruthy()
    expect(within(recent).getAllByRole('button', { name: /^Undo:/ })).toHaveLength(1)
  })

  test('Undo sends typing back to the filter', async () => {
    const t = await openTransfer()
    await chooseBurn(t)
    await t.user.click(t.submit)
    await act(async () => {})
    const recent = screen.getByRole('region', { name: 'Recent transfers' })
    await t.user.click(within(recent).getByRole('button', { name: 'Undo: move 2× Shock back to Collection' }))
    await act(async () => {})
    expect(document.activeElement).toBe(t.filter())
  })

  test('⌘/Ctrl+Z moves back every card of the newest transfer, once', async () => {
    const t = await openTransfer()
    await chooseBurn(t)
    await t.user.click(t.submit)
    await act(async () => {})
    ;(document.activeElement as HTMLElement | null)?.blur()
    const calls = t.transferFn.mock.calls.length
    fireEvent.keyDown(document.body, { key: 'z', metaKey: true })
    await act(async () => {})

    const undos = t.transferFn.mock.calls.slice(calls).map(([request]) => request.undoOf)
    expect(undos.sort()).toEqual(['t1#1', 't1#2'])
    expect(screen.getByText('Moved 6 cards back to Collection.')).toBeTruthy()
    const recent = screen.getByRole('region', { name: 'Recent transfers' })
    expect(within(recent).queryAllByRole('button', { name: /^Undo:/ })).toHaveLength(0)

    // Nothing left to move back.
    fireEvent.keyDown(document.body, { key: 'z', metaKey: true })
    expect(screen.getByText('Nothing to undo')).toBeTruthy()
    expect(t.transferFn.mock.calls.length).toBe(calls + 2)
  })

  test('without Google, the dialog says moving cards isn’t available', async () => {
    const t = await openTransfer({ transfer: null })
    await chooseBurn(t)
    await t.user.click(t.submit)
    await act(async () => {})
    expect(t.status.textContent).toBe('Not moved: Moving cards needs a Google connection.')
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
