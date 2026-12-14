// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Fragment, StrictMode, useRef } from 'react'
import type { ComponentType, ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { Modal } from './components/Modal.tsx'
import { prepareCardData } from './lib/data/load.ts'
import type { CardData } from './lib/data/load.ts'
import { ImagePreloader } from './lib/preload.ts'
import { SheetQueue } from './lib/sheets/queue.ts'
import type { DeckLister } from './lib/sheets/transport.ts'
import { indexFile, printing, token } from './test/fixtures.ts'
import { Workspace } from './Workspace.tsx'

const data = prepareCardData(
  indexFile([
    printing('fdc', '163', 'Lightning Bolt', { released: '2026-10-02', finishes: ['nonfoil'], rank: 159 }),
    printing('m10', '146', 'Lightning Bolt', { rank: 159 }),
    printing('slc', '83', 'Lightning Bolt', { released: '2026-11-01', border: 'borderless', rank: 159 }),
    printing('m10', '1', 'Boltwave', { rank: 900 }),
    token('tgk1', '4', ['Goblin', 'Soldier']),
  ]),
)

// jsdom has no modal dialogs. The stand-in copies what matters in Chrome: `close`
// is sent later, and focus returns to the element that had it. A text box gets
// focus back with its cursor lost, as happens after a press inside the dialog.
const returnFocusTo = new WeakMap<HTMLDialogElement, Element | null>()
HTMLDialogElement.prototype.showModal = function () {
  returnFocusTo.set(this, document.activeElement)
  this.open = true
}
HTMLDialogElement.prototype.close = function () {
  if (!this.open) return
  this.open = false
  const previous = returnFocusTo.get(this)
  if (previous instanceof HTMLElement && previous.isConnected) {
    previous.focus()
    if (previous instanceof HTMLInputElement) previous.setSelectionRange(0, 0)
  }
  queueMicrotask(() => this.dispatchEvent(new Event('close')))
}

const preloads: string[][] = []

beforeEach(() => {
  const storage = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => storage.set(k, v),
    removeItem: (k: string) => storage.delete(k),
  })
  preloads.length = 0
  vi.spyOn(ImagePreloader.prototype, 'want').mockImplementation((urls) => {
    preloads.push(urls)
  })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function setup(
  cards: CardData | null = data,
  Wrapper: ComponentType<{ children: ReactNode }> = Fragment,
  listDecks: DeckLister | null = null,
  sheet = { id: 'sheet-1', name: 'Tim MTG Collection' },
) {
  const memory = new Map<string, string>()
  const broken = { storage: false }
  // Never started, so entries just collect in the queue.
  const queue = new SheetQueue({
    storage: {
      getItem: (k) => memory.get(k) ?? null,
      setItem: (k, v) => {
        if (broken.storage) throw new Error('QuotaExceededError')
        memory.set(k, v)
      },
    },
    transport: async () => ({ type: 'ok', action: 'appended', quantity: 1 }),
    listDecks,
  })
  queue.setSheet(sheet.id)
  const ui = (value: CardData | null) => (
    <Wrapper>
      <Workspace
        cards={{ data: value, error: null, checkedAt: null }}
        queue={queue}
        sheet={sheet}
      />
    </Wrapper>
  )
  const view = render(ui(cards))
  const user = userEvent.setup()
  const search = () => screen.getByRole('combobox', { name: 'Search cards and tokens' }) as HTMLInputElement
  const filter = () => screen.queryByRole('textbox', { name: 'Filter printings' }) as HTMLInputElement | null
  const adds = () => queue.getSnapshot().items.filter((i) => i.op === 'add' && i.status !== 'undone')
  const panelImages = () => [...document.querySelectorAll('[aria-label="Entry panel"] img')] as HTMLImageElement[]
  const loadImages = () => panelImages().forEach((img) => fireEvent.load(img))
  const enter = (extra: object = {}) =>
    fireEvent.keyDown(document.activeElement!, { key: 'Enter', ...extra })
  const heading = () => screen.queryByRole('heading', { level: 2, name: /Bolt|Goblin/ })
  const selectedTile = () => document.querySelector('#printing-grid [aria-selected="true"]')?.id
  const details = () => screen.queryByRole('dialog', { name: /Bolt|Goblin/ })
  const title = (name: string) => screen.getAllByRole('button', { name })[0]
  return { broken, details, title, queue, user, search, filter, adds, panelImages, loadImages, enter, heading, selectedTile, rerender: (v: CardData | null) => view.rerender(ui(v)) }
}

describe('keyboard', () => {
  test('type, Enter, Enter adds the newest regular printing', async () => {
    const t = setup()
    await t.user.type(t.search(), 'bolt')
    t.enter()
    expect(document.activeElement).toBe(t.filter())
    expect(t.selectedTile()).toBe('tile-fdc-163')
    t.loadImages()
    t.enter()
    expect(t.adds().map((i) => i.payload.scryfallId)).toEqual(['fdc-163'])
    expect(document.activeElement).toBe(t.search())
    expect(t.search().value).toBe('')
  })

  test('Tab goes through the printings; Enter adds the one with focus, Esc returns to the filter', async () => {
    const t = setup()
    await t.user.type(t.search(), 'bolt')
    t.enter()
    const tiles = [...document.querySelectorAll<HTMLElement>('#printing-grid [role="option"]')]
    expect(tiles.length).toBeGreaterThan(1)
    expect(tiles.every((tile) => tile.tabIndex === 0)).toBe(true)

    // Past the grid header's controls, Tab lands on the first printing.
    for (let i = 0; i < 5 && !tiles.includes(document.activeElement as HTMLElement); i++) await t.user.tab()
    expect(document.activeElement).toBe(tiles[0])
    await t.user.tab()
    expect(document.activeElement).toBe(tiles[1])
    // Focus picks the printing, as the arrow keys would.
    expect(t.selectedTile()).toBe(tiles[1].id)
    await t.user.tab({ shift: true })
    expect(t.selectedTile()).toBe(tiles[0].id)

    await t.user.keyboard('{Escape}')
    expect(document.activeElement).toBe(t.filter())
    await t.user.tab()
    for (let i = 0; i < 5 && !tiles.includes(document.activeElement as HTMLElement); i++) await t.user.tab()
    await t.user.tab()
    t.loadImages()
    await t.user.keyboard('{Enter}')
    expect(t.adds().map((i) => `tile-${i.payload.scryfallId}`)).toEqual([tiles[1].id])
  })

  test('before data arrives, Enter is ignored and text is kept', async () => {
    const t = setup(null)
    await t.user.type(t.search(), 'bolt')
    t.enter()
    expect(t.filter()).toBeNull()
    t.rerender(data)
    expect(t.search().value).toBe('bolt')
    expect(within(screen.getByRole('listbox')).getAllByRole('option')[0].textContent).toContain('Lightning Bolt')
    expect(t.filter()).toBeNull()
  })

  test('Enter always acts on the current text', async () => {
    const t = setup()
    await t.user.type(t.search(), 'bolt')
    await t.user.keyboard('{ArrowDown}')
    fireEvent.change(t.search(), { target: { value: 'goblin' } })
    t.enter()
    expect(screen.getByRole('heading', { level: 2, name: 'Goblin' })).toBeTruthy()
  })

  test("Enter adds right away, without waiting for the image", async () => {
    const t = setup()
    await t.user.type(t.search(), 'bolt')
    t.enter()
    t.enter()
    expect(t.adds()).toHaveLength(1)
    expect(t.adds()[0].payload).toMatchObject({ name: 'Lightning Bolt' })
    expect(screen.queryByText(/image loading/)).toBeNull()
  })

  test('both faces show, and adding needs neither to load', async () => {
    const two = prepareCardData(
      indexFile([
        token('tgk1', '4', ['Goblin', 'Soldier'], {
          images: [{ normal: 'a', large: 'https://img/a' }, { normal: 'b', large: 'https://img/b' }],
        }),
      ]),
    )
    const t = setup(two)
    await t.user.type(t.search(), 'goblin')
    t.enter()
    expect(t.panelImages()).toHaveLength(2)
    t.enter()
    expect(t.adds()).toHaveLength(1)
    expect(t.adds()[0].payload).toMatchObject({ kind: 'Token', details: '1/1 White // 1/1 White' })
  })

  test.each(['fails', 'takes over 5 s'])('a placeholder allows Enter when the image %s', async (how) => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const t = setup()
    fireEvent.change(t.search(), { target: { value: 'bolt' } })
    t.enter()
    expect(screen.queryByTestId('image-placeholder')).toBeNull()
    if (how === 'fails') fireEvent.error(t.panelImages()[0])
    else await act(() => vi.advanceTimersByTimeAsync(5000))
    expect(screen.getByTestId('image-placeholder').textContent).toContain('FDC #163')
    t.enter()
    expect(t.adds()).toHaveLength(1)
  })

  test('preloads: the likely printing from search, and neighbors in the grid', async () => {
    const t = setup()
    await t.user.type(t.search(), 'bolt')
    // The panel itself loads the printing the grid would highlight.
    expect(t.panelImages()[0].src).toBe('https://img/fdc-163-l.jpg')
    t.enter()
    expect(preloads.at(-1)).toEqual(['https://img/m10-146-l.jpg', 'https://img/slc-83-l.jpg'])
  })

  test('held keys neither accept nor add', async () => {
    const t = setup()
    await t.user.type(t.search(), 'bolt')
    t.enter({ repeat: true })
    expect(t.filter()).toBeNull()
    t.enter()
    t.loadImages()
    t.enter({ repeat: true })
    expect(t.adds()).toHaveLength(0)
  })

  test('Option+F cycles finishes, even when it types ƒ', async () => {
    const t = setup()
    await t.user.type(t.search(), 'bolt')
    t.enter()
    await t.user.type(t.filter()!, 'm10')
    expect(t.selectedTile()).toBe('tile-m10-146')
    fireEvent.keyDown(t.filter()!, { key: 'ƒ', code: 'KeyF', altKey: true })
    t.loadImages()
    t.enter()
    expect(t.adds()[0].payload).toMatchObject({ finish: 'foil', priceUsd: '3.00' })
  })

  test('Option+F never types into the filter, even with one finish', async () => {
    const t = setup()
    await t.user.type(t.search(), 'bolt')
    t.enter()
    const passed = fireEvent.keyDown(t.filter()!, { key: 'ƒ', code: 'KeyF', altKey: true })
    expect(passed).toBe(false)
  })

  test('the quantity chip applies once, and Backspace removes it', async () => {
    const t = setup()
    await t.user.type(t.search(), '3x bolt')
    expect(screen.getByText('×3')).toBeTruthy()
    expect(t.search().value).toBe('bolt')
    t.search().setSelectionRange(0, 0)
    fireEvent.keyDown(t.search(), { key: 'Backspace' })
    expect(screen.queryByText('×3')).toBeNull()
    await t.user.clear(t.search())
    await t.user.type(t.search(), '3 bolt')
    t.enter()
    t.loadImages()
    t.enter()
    expect(t.adds()[0].payload.quantity).toBe(3)
    expect(screen.queryByText('×3')).toBeNull()
  })

  test('remembers the preferred set, and the chip clears it', async () => {
    const t = setup()
    await t.user.type(t.search(), 'm10 146')
    t.enter()
    expect(t.selectedTile()).toBe('tile-m10-146')
    t.loadImages()
    t.enter()
    await t.user.type(t.search(), 'bolt')
    t.enter()
    expect(t.selectedTile()).toBe('tile-m10-146')
    await t.user.click(screen.getByRole('button', { name: 'Preferring M10 ✕' }))
    expect(t.selectedTile()).toBe('tile-fdc-163')
  })

  test('Esc clears the filter, then returns to search', async () => {
    const t = setup()
    await t.user.type(t.search(), 'bolt')
    t.enter()
    await t.user.type(t.filter()!, 'm10')
    await t.user.keyboard('{Escape}')
    expect(t.filter()!.value).toBe('')
    await t.user.keyboard('{Escape}')
    expect(t.filter()).toBeNull()
    expect(document.activeElement).toBe(t.search())
    expect(t.search().value).toBe('bolt')
  })

  test('focusing search keeps the printings; Enter goes back to them, ↓ and Esc close them', async () => {
    const t = setup()
    await t.user.type(t.search(), 'bolt')
    t.enter()
    await t.user.keyboard('{ArrowRight}')
    const chosen = t.selectedTile()
    // A click in search leaves the grid, its highlight and its filter as they were.
    await t.user.click(t.search())
    expect(t.filter()).not.toBeNull()
    expect(t.selectedTile()).toBe(chosen)
    t.enter()
    expect(document.activeElement).toBe(t.filter())
    expect(t.selectedTile()).toBe(chosen)

    // ↓ in search goes back to the suggestions.
    await t.user.click(t.search())
    await t.user.keyboard('{ArrowDown}')
    expect(t.filter()).toBeNull()
    expect(document.activeElement).toBe(t.search())
    expect(screen.getByRole('listbox', { name: 'Suggestions' }).children.length).toBeGreaterThan(0)

    // Esc closes the printings and keeps the words; a second Esc clears them.
    t.enter()
    await t.user.click(t.search())
    await t.user.keyboard('{Escape}')
    expect(t.filter()).toBeNull()
    expect(t.search().value).toBe('bolt')
    await t.user.keyboard('{Escape}')
    expect(t.search().value).toBe('')
  })

  test('Shift+Enter edits details, and Enter there adds', async () => {
    const t = setup()
    await t.user.type(t.search(), 'bolt')
    t.enter()
    t.loadImages()
    t.enter({ shiftKey: true })
    expect(document.activeElement).toBe(screen.getByLabelText(/Quantity/))
    await t.user.keyboard('12')
    await t.user.selectOptions(screen.getByLabelText('Condition'), 'LP')
    await t.user.selectOptions(screen.getByLabelText('Language'), 'ja')
    t.enter()
    expect(t.adds()[0].payload).toMatchObject({ quantity: 12, condition: 'LP', language: 'ja' })
    expect(localStorage.getItem('mtg-typeahead.condition')).toBe('LP')
    expect(localStorage.getItem('mtg-typeahead.language')).toBe('ja')
  })

  test('a non-English printing never changes the saved language', async () => {
    const japanese = prepareCardData(indexFile([printing('m10', '9', 'Boltwave', { lang: 'ja' })]))
    const t = setup(japanese)
    await t.user.type(t.search(), 'boltwave')
    t.enter()
    const select = screen.getByLabelText('Language') as HTMLSelectElement
    expect(select.value).toBe('ja')
    await t.user.selectOptions(select, 'fr')
    expect(localStorage.getItem('mtg-typeahead.language')).toBeNull()
  })

  async function addOne(t: ReturnType<typeof setup>) {
    await t.user.type(t.search(), 'bolt')
    t.enter()
    t.loadImages()
    t.enter()
  }
  const cmdZ = (extra: object = {}) =>
    fireEvent.keyDown(document.activeElement!, { key: 'z', metaKey: true, ...extra })

  test('Cmd+Z in an empty field undoes, once per press', async () => {
    const t = setup()
    await addOne(t)
    await addOne(t)
    cmdZ({ repeat: true })
    expect(t.adds()).toHaveLength(2)
    cmdZ()
    expect(t.adds()).toHaveLength(1)
    expect(screen.getByText(/^Undoing 1× Lightning Bolt/)).toBeTruthy()
  })

  test('Cmd+Z in text is left to the browser', async () => {
    const t = setup()
    await addOne(t)
    await t.user.type(t.search(), 'bo')
    expect(cmdZ()).toBe(true)
    expect(t.adds()).toHaveLength(1)
  })

  test('/ and ? only act outside text fields', async () => {
    const t = setup()
    await t.user.type(t.search(), '1/1?')
    expect(t.search().value).toBe('1/1?')
    expect(screen.queryByRole('dialog')).toBeNull()
    t.search().blur()
    await t.user.keyboard('?')
    expect(screen.getByRole('dialog')).toBeTruthy()
    await t.user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    ;(document.activeElement as HTMLElement).blur()
    await t.user.keyboard('/')
    expect(document.activeElement).toBe(t.search())
  })
})

describe('entry details', () => {
  async function add(t: ReturnType<typeof setup>, query: string) {
    await t.user.type(t.search(), query)
    t.enter()
    t.loadImages()
    t.enter()
  }
  const cmdZ = () => fireEvent.keyDown(document.activeElement!, { key: 'z', metaKey: true })

  test('a title opens the details, and Close dismisses them', async () => {
    const t = setup()
    await add(t, '3x bolt')
    expect(t.details()).toBeNull()
    await t.user.click(t.title('Lightning Bolt'))
    const text = t.details()!.textContent!
    for (const part of [
      'Lightning Bolt',
      'Quantity3',
      'FinishNonfoil',
      'ConditionNear Mint (NM)',
      'LanguageEnglish (en)',
      'Price each, when added$1.00',
      'Statussaving…',
      'Set',
      'FDC',
      'Collector number163',
      'Released2026-10-02',
      'Prices in card dataNonfoil $1.00',
      'EDHREC popularity rank159',
    ]) {
      expect(text).toContain(part)
    }
    await t.user.click(screen.getByRole('button', { name: 'Close' }))
    expect(t.details()).toBeNull()
  })

  test('shows token faces', async () => {
    const t = setup()
    await add(t, 'goblin')
    await t.user.click(t.title('Goblin // Soldier'))
    const text = t.details()!.textContent!
    expect(text).toContain('Token Creature — Goblin')
    expect(text).toContain('Token Creature — Soldier')
    expect(text).toContain('1/1 · White')
  })

  test('falls back to the saved details when the printing is unavailable', async () => {
    const t = setup()
    await add(t, 'goblin')
    t.rerender(null)
    await t.user.click(t.title('Goblin // Soldier'))
    const text = t.details()!.textContent!
    expect(text).toContain('Token details1/1 White // 1/1 White')
    expect(text).toContain('only the details saved with the entry')
    expect(screen.getByRole('link', { name: 'Open on Scryfall' })).toBeTruthy()
  })

  test('clicking the backdrop dismisses; clicking inside does not', async () => {
    const t = setup()
    await add(t, 'bolt')
    await t.user.click(t.title('Lightning Bolt'))
    await t.user.click(screen.getByText('Your entry'))
    expect(t.details()).not.toBeNull()
    // A drag that starts inside and ends on the backdrop keeps it open.
    fireEvent.mouseDown(screen.getByText('Your entry'))
    fireEvent.click(t.details()!)
    await act(async () => {})
    expect(t.details()).not.toBeNull()
    await t.user.click(t.details()!)
    expect(t.details()).toBeNull()
  })

  test('shortcuts leave the page behind it alone', async () => {
    const t = setup()
    await add(t, 'bolt')
    await t.user.click(t.title('Lightning Bolt'))
    const close = screen.getByRole('button', { name: 'Close' })
    close.focus()
    // Prevented, so the browser's own undo can't edit a field behind the dialog.
    expect(cmdZ()).toBe(false)
    fireEvent.keyDown(close, { key: '?' })
    fireEvent.keyDown(close, { key: '/' })
    expect(t.adds()).toHaveLength(1)
    expect(screen.queryByRole('dialog', { name: 'Keyboard shortcuts' })).toBeNull()
    expect(document.activeElement).toBe(close)
    await t.user.click(close)
    t.search().focus()
    cmdZ()
    expect(t.adds()).toHaveLength(0)
  })

  test('clicking a title keeps the stage and the focus', async () => {
    const t = setup()
    await add(t, 'bolt')
    await t.user.type(t.search(), 'bolt')
    t.enter()
    const filter = t.filter()!
    expect(fireEvent.mouseDown(t.title('Lightning Bolt'))).toBe(false)
    expect(document.activeElement).toBe(filter)
  })

  test("stays open in Strict Mode, where it's opened twice", async () => {
    const t = setup(data, StrictMode)
    await add(t, 'bolt')
    await t.user.click(t.title('Lightning Bolt'))
    await act(async () => {})
    expect(t.details()).not.toBeNull()
  })
})

describe('Scryfall section', () => {
  const section = (name: string) =>
    screen.getByRole('heading', { level: 3, name }).closest('section')!.textContent!

  async function open(t: ReturnType<typeof setup>) {
    await t.user.type(t.search(), 'm10 146')
    t.enter()
    t.loadImages()
    t.enter()
    await t.user.click(t.title('Lightning Bolt'))
  }

  test('holds the release date, prices, popularity and link', async () => {
    const t = setup()
    await open(t)
    expect(section('Scryfall')).toBe(
      'ScryfallReleased2009-07-17Prices in card dataNonfoil $1.00 · Foil $3.00' +
        'EDHREC popularity rank159Open on Scryfall',
    )
    for (const moved of ['Released', 'Prices', 'popularity', 'Open on Scryfall']) {
      expect(section('Printing')).not.toContain(moved)
    }
    // Last in its column.
    const column = screen.getByRole('heading', { name: 'Scryfall' }).closest('section')!
    expect(column.nextElementSibling).toBeNull()
  })

  test('has only the link without card data', async () => {
    const t = setup()
    await t.user.type(t.search(), 'm10 146')
    t.enter()
    t.loadImages()
    t.enter()
    t.rerender(null)
    await t.user.click(t.title('Lightning Bolt'))
    expect(section('Scryfall')).toBe('ScryfallOpen on Scryfall')
  })
})

describe('+1', () => {
  const versions = prepareCardData(
    indexFile([
      printing('m10', '146'),
      printing('m10', '350', 'Lightning Bolt', {
        border: 'borderless',
        finishes: ['foil'],
        prices: { usd_foil: '9.00' },
      }),
      printing('m10', '400', 'Lightning Bolt', { lang: 'ja' }),
      printing('fdc', '163', 'Lightning Bolt', { released: '2026-10-02' }),
      printing('m10', '1', 'Boltwave'),
    ]),
  )

  /** Adds `query`'s printing, then presses +1 on that entry. */
  async function openRepeat(
    t: ReturnType<typeof setup>,
    query = 'm10 146',
    change: () => Promise<void> = async () => {},
  ) {
    await t.user.type(t.search(), query)
    t.enter()
    t.loadImages()
    await change()
    ;(t.filter() ?? t.search()).focus()
    t.enter()
    await t.user.click(plusOne()[0])
  }
  const plusOne = () => screen.queryAllByRole('button', { name: /^Add another/ })
  const dialog = () => screen.queryByRole('dialog', { name: 'Add 1 more copy?' })
  const button = (name: string) => screen.getByRole('button', { name })
  const addButton = () => button('Add 1 copy')
  const field = (name: string) => within(dialog()!).getByLabelText(name) as HTMLSelectElement
  const options = (name: string) => [...field(name).options].map((o) => o.textContent)
  const image = () => dialog()!.querySelector('img')!
  const says = (text: string) => dialog()!.textContent!.includes(text)
  const SAME = 'Adds to the same sheet row.'
  const DIFFERENT = 'Differs from this entry, so it uses a different sheet row.'

  test("shows the entry's values, focuses Add and adds nothing yet", async () => {
    const t = setup(versions)
    await openRepeat(t, '3 m10 146')
    expect(document.activeElement).toBe(addButton())
    expect(field('Version').value).toBe('m10-146')
    expect(field('Finish').value).toBe('nonfoil')
    expect(field('Condition').value).toBe('NM')
    expect(field('Language').value).toBe('en')
    expect(says('Price: $1.00')).toBe(true)
    expect(says(SAME)).toBe(true)
    expect(within(dialog()!).queryByRole('textbox')).toBeNull()
    expect(t.adds()).toHaveLength(1)
  })

  test('confirming a 3× entry adds exactly one identical copy', async () => {
    const t = setup(versions)
    await openRepeat(t, '3 m10 146')
    await t.user.click(addButton())
    expect(dialog()).toBeNull()
    const [first, second] = t.adds()
    expect(second.id).not.toBe(first.id)
    expect(first.payload.quantity).toBe(3)
    expect(second.payload).toEqual({ ...first.payload, quantity: 1 })
    expect(screen.getByText('Added 1× Lightning Bolt')).toBeTruthy()
    expect(plusOne()).toHaveLength(2)
  })

  test('Cancel and the backdrop add nothing', async () => {
    const t = setup(versions)
    await openRepeat(t)
    await t.user.click(button('Cancel'))
    expect(dialog()).toBeNull()
    await t.user.click(plusOne()[0])
    await t.user.click(dialog()!)
    expect(dialog()).toBeNull()
    expect(t.adds()).toHaveLength(1)
  })

  test('the second click of a double-click neither dismisses nor confirms', async () => {
    const t = setup(versions)
    await openRepeat(t)
    // In a browser, an unprevented press on the backdrop takes focus from Add.
    expect(fireEvent.mouseDown(dialog()!, { detail: 2 })).toBe(false)
    for (const target of [dialog()!, button('Cancel'), addButton()]) {
      fireEvent.mouseDown(target, { detail: 2 })
      fireEvent.click(target, { detail: 2 })
    }
    await act(async () => {})
    expect(dialog()).not.toBeNull()
    expect(t.adds()).toHaveLength(1)
  })

  test('adds only once, however fast Add is clicked', async () => {
    const t = setup(versions)
    await openRepeat(t)
    const add = addButton()
    act(() => {
      fireEvent.click(add, { detail: 1 })
      fireEvent.click(add, { detail: 1 })
    })
    await act(async () => {})
    expect(t.adds()).toHaveLength(2)
  })

  test('turns off page shortcuts', async () => {
    const t = setup(versions)
    await openRepeat(t)
    expect(fireEvent.keyDown(addButton(), { key: 'z', metaKey: true })).toBe(false)
    fireEvent.keyDown(addButton(), { key: '?' })
    expect(t.adds()).toHaveLength(1)
    expect(screen.queryByRole('dialog', { name: 'Keyboard shortcuts' })).toBeNull()
  })

  test('a storage failure keeps it open', async () => {
    const t = setup(versions)
    await openRepeat(t)
    t.broken.storage = true
    await t.user.click(addButton())
    expect(dialog()).not.toBeNull()
    expect(says('Not added: the save queue couldn’t be stored.')).toBe(true)
    expect(t.adds()).toHaveLength(1)
    t.broken.storage = false
    await t.user.click(addButton())
    expect(t.adds()).toHaveLength(2)
  })

  test('leaves the search, grid and focus as they were', async () => {
    const t = setup(versions)
    await t.user.type(t.search(), 'm10 146')
    t.enter()
    t.loadImages()
    t.enter()
    await t.user.type(t.search(), '2 bolt')
    t.enter()
    await t.user.type(t.filter()!, 'm10')
    const filter = t.filter()!
    await t.user.click(plusOne()[0])
    await t.user.click(addButton())
    expect(t.filter()).toBe(filter)
    expect(filter.value).toBe('m10')
    expect(t.search().value).toBe('bolt')
    expect(screen.getByText('×2')).toBeTruthy()
    expect(fireEvent.mouseDown(plusOne()[0])).toBe(false)
  })

  test('updates the preferred set, but not the saved condition or language', async () => {
    const t = setup(versions)
    await openRepeat(t)
    localStorage.removeItem('mtg-typeahead.preferredSet')
    await t.user.selectOptions(field('Condition'), 'HP')
    await t.user.selectOptions(field('Language'), 'de')
    await t.user.click(addButton())
    expect(t.adds()[1].payload).toMatchObject({ condition: 'HP', language: 'de' })
    expect(localStorage.getItem('mtg-typeahead.preferredSet')).toBe('m10')
    expect(localStorage.getItem('mtg-typeahead.condition')).toBeNull()
    expect(localStorage.getItem('mtg-typeahead.language')).toBeNull()
  })

  test('says whether the copy goes to the same sheet row', async () => {
    const t = setup(versions)
    await openRepeat(t)
    for (const [name, other, back] of [
      ['Version', 'm10-400', 'm10-146'],
      ['Finish', 'foil', 'nonfoil'],
      ['Condition', 'LP', 'NM'],
      ['Language', 'fr', 'en'],
    ]) {
      await t.user.selectOptions(field(name), other)
      expect(says(DIFFERENT)).toBe(true)
      await t.user.selectOptions(field(name), back)
      // Choosing a language keeps it, even across versions; here it matches again.
      expect(says(SAME)).toBe(true)
    }
  })

  test('changing version updates the image, price and finishes', async () => {
    const t = setup(versions)
    await openRepeat(t)
    // Same set only: nothing from fdc.
    expect(options('Version')).toEqual([
      '#146 Regular',
      '#350 Foil only, Borderless',
      '#400 Regular · Japanese (ja)',
    ])
    await t.user.selectOptions(field('Version'), 'm10-350')
    expect(image().src).toBe('https://img/m10-350-l.jpg')
    expect(says('Price: $9.00')).toBe(true)
    expect(options('Finish')).toEqual(['Foil'])
    expect(says('Nonfoil isn’t available for this version, so Foil is selected.')).toBe(true)
    // Going back restores your finish.
    await t.user.selectOptions(field('Version'), 'm10-146')
    expect(field('Finish').value).toBe('nonfoil')
    expect(says('isn’t available')).toBe(false)
  })

  test("a version's own language applies unless you picked one", async () => {
    const t = setup(versions)
    await openRepeat(t)
    await t.user.selectOptions(field('Version'), 'm10-400')
    expect(field('Language').value).toBe('ja')
    await t.user.selectOptions(field('Version'), 'm10-146')
    expect(field('Language').value).toBe('en')
    await t.user.selectOptions(field('Language'), 'de')
    await t.user.selectOptions(field('Version'), 'm10-400')
    expect(field('Language').value).toBe('de')
  })

  test("a language that came from the original's printing doesn't carry over", async () => {
    const t = setup(versions)
    await openRepeat(t, 'm10 400')
    expect(field('Language').value).toBe('ja')
    await t.user.selectOptions(field('Version'), 'm10-146')
    expect(field('Language').value).toBe('en')
  })

  test('a changed version can be added before its image appears', async () => {
    const t = setup(versions)
    await openRepeat(t)
    await t.user.selectOptions(field('Version'), 'm10-350')
    expect(image()).toBeTruthy()
    await t.user.click(addButton())
    expect(dialog()).toBeNull()
    expect(t.adds()).toHaveLength(2)
    expect(t.adds()[1].payload).toMatchObject({
      scryfallId: 'm10-350', collectorNumber: '350', finish: 'foil', priceUsd: '9.00', quantity: 1,
    })
  })

  test('a failed image shows the details and allows adding', async () => {
    const t = setup(versions)
    await openRepeat(t)
    await t.user.selectOptions(field('Version'), 'm10-350')
    fireEvent.error(image())
    expect(within(dialog()!).getByTestId('image-placeholder').textContent).toContain('M10 #350')
    await t.user.click(addButton())
    expect(t.adds()).toHaveLength(2)
  })

  test('a single version is plain text', async () => {
    const t = setup(versions)
    await openRepeat(t, 'boltwave')
    expect(within(dialog()!).queryByLabelText('Version')).toBeNull()
    expect(says('#1 Regular')).toBe(true)
  })

  test('without card data, the version and finish are fixed', async () => {
    const t = setup(versions)
    await openRepeat(t, '3 m10 146')
    await t.user.click(button('Cancel'))
    t.rerender(null)
    await t.user.click(plusOne()[0])
    expect(within(dialog()!).queryByLabelText('Version')).toBeNull()
    expect(field('Finish').disabled).toBe(true)
    await t.user.selectOptions(field('Condition'), 'MP')
    await t.user.click(addButton())
    const [first, second] = t.adds()
    expect(second.payload).toEqual({ ...first.payload, quantity: 1, condition: 'MP' })
  })

  test('undone entries have no +1', async () => {
    const t = setup(versions)
    await openRepeat(t)
    await t.user.click(button('Cancel'))
    await t.user.click(button('Undo'))
    expect(plusOne()).toHaveLength(0)
  })
})

describe('the text cursor after a dialog closes', () => {
  /** Adds an entry, then leaves the cursor in the middle of "bolt". */
  async function setupCursor(Wrapper?: ComponentType<{ children: ReactNode }>) {
    const t = setup(data, Wrapper)
    await t.user.type(t.search(), 'bolt')
    t.enter()
    t.loadImages()
    t.enter()
    await t.user.type(t.search(), 'bolt')
    t.search().setSelectionRange(2, 2)
    return t
  }
  const press = (t: Awaited<ReturnType<typeof setupCursor>>, name: string | RegExp) =>
    t.user.click(screen.getByRole('button', { name }))
  const details = (t: Awaited<ReturnType<typeof setupCursor>>) =>
    t.user.click(t.title('Lightning Bolt'))

  test.each<[string, (t: Awaited<ReturnType<typeof setupCursor>>) => Promise<void>]>([
    ['details, Close', async (t) => (await details(t), press(t, 'Close'))],
    ['details, backdrop', async (t) => (await details(t), t.user.click(t.details()!))],
    ['+1, Cancel', async (t) => (await press(t, /^Add another/), press(t, 'Cancel'))],
    ['+1, Add 1 copy', async (t) => (await press(t, /^Add another/), press(t, 'Add 1 copy'))],
    [
      // Esc closes a native dialog without going through any button.
      '+1, Esc',
      async (t) => {
        await press(t, /^Add another/)
        const dialog = screen.getByRole<HTMLDialogElement>('dialog', { name: 'Add 1 more copy?' })
        await act(async () => dialog.close())
      },
    ],
  ])('is put back after %s', async (_label, openAndClose) => {
    const t = await setupCursor()
    await openAndClose(t)
    await act(async () => {})
    expect(document.querySelector('dialog')).toBeNull()
    expect(document.activeElement).toBe(t.search())
    expect([t.search().selectionStart, t.search().selectionEnd]).toEqual([2, 2])
  })

  test('is put back in Strict Mode, with text selected', async () => {
    const t = await setupCursor(StrictMode)
    t.search().setSelectionRange(1, 3)
    await details(t)
    await press(t, 'Close')
    expect([t.search().selectionStart, t.search().selectionEnd]).toEqual([1, 3])
  })

  test('is put back if the dialog is removed without being closed first', () => {
    // As when the entry on show is trimmed from history.
    function Page({ open }: { open: boolean }) {
      const dialogRef = useRef<HTMLDialogElement>(null)
      return (
        <>
          <input aria-label="Box" defaultValue="bolt" />
          {open && (
            <Modal labelledBy="title" dialogRef={dialogRef} className="" onClose={() => {}}>
              <h2 id="title">Dialog</h2>
            </Modal>
          )}
        </>
      )
    }
    const view = render(<Page open={false} />)
    const box = screen.getByLabelText<HTMLInputElement>('Box')
    box.focus()
    box.setSelectionRange(2, 2)
    view.rerender(<Page open />)
    view.rerender(<Page open={false} />)
    expect([box.selectionStart, box.selectionEnd]).toEqual([2, 2])
  })
})

describe('decks', () => {
  const deckMenu = () => screen.getByRole('combobox', { name: 'Deck' }) as HTMLSelectElement
  const dialog = () => screen.queryByRole('dialog', { name: 'New deck' })
  const nameBox = () => within(dialog()!).getByRole('textbox', { name: 'Name' })
  const message = (text: string) => screen.queryByText(text)

  async function addBolt(t: ReturnType<typeof setup>) {
    await t.user.type(t.search(), 'm10 146')
    t.enter()
    t.loadImages()
    t.enter()
  }

  async function newDeck(t: ReturnType<typeof setup>, name: string) {
    await t.user.selectOptions(deckMenu(), 'New Deck…')
    await t.user.type(nameBox(), `${name}{Enter}`)
  }

  test('Collection is the default, and its entries have no tag', async () => {
    const t = setup()
    expect(deckMenu().value).toBe('Collection')
    await addBolt(t)
    expect(t.adds()[0].payload.deck).toBe('Collection')
    expect(message('Added 1× Lightning Bolt')).toBeTruthy()
    expect(screen.queryByText('Deck:')).toBeNull()
  })

  test('New Deck makes a deck, selects it and returns to search', async () => {
    const t = setup()
    await t.user.selectOptions(deckMenu(), 'New Deck…')
    expect(document.activeElement).toBe(nameBox())
    // Page shortcuts are off while naming it.
    screen.getByRole('button', { name: 'Cancel' }).focus()
    await t.user.keyboard('?')
    expect(screen.queryByRole('dialog', { name: 'Keyboard shortcuts' })).toBeNull()
    await t.user.type(nameBox(), '  Burn  {Enter}')
    await act(async () => {})
    expect(dialog()).toBeNull()
    expect(deckMenu().value).toBe('Burn')
    expect(document.activeElement).toBe(t.search())
    expect(message('Adding cards to Burn')).toBeTruthy()

    await addBolt(t)
    expect(t.adds()[0].payload.deck).toBe('Burn')
    expect(message('Added 1× Lightning Bolt to Burn')).toBeTruthy()
    const row = screen.getByRole('region', { name: 'Recent entries' })
    expect(within(row).getByText('Burn')).toBeTruthy()
  })

  test.each([
    ['', 'Enter a name.'],
    ['collection', 'There’s already a deck called “Collection”.'],
    ['LOG', '“Log” is used by the sheet itself.'],
    ['x'.repeat(101), 'Use at most 100 characters.'],
  ])('rejects the name %j', async (name, error) => {
    const t = setup()
    await t.user.selectOptions(deckMenu(), 'New Deck…')
    if (name) await t.user.type(nameBox(), name)
    await t.user.click(screen.getByRole('button', { name: 'Create' }))
    expect(within(dialog()!).getByRole('alert').textContent).toBe(error)
    expect(nameBox().getAttribute('aria-invalid')).toBe('true')
    await t.user.click(screen.getByRole('button', { name: 'Cancel' }))
    await act(async () => {})
    expect(dialog()).toBeNull()
    expect(deckMenu().value).toBe('Collection')
  })

  test('choosing a deck returns to search, and the choice is remembered', async () => {
    let t = setup()
    await newDeck(t, 'Burn')
    await newDeck(t, 'Elves')
    await act(async () => {})
    await t.user.selectOptions(deckMenu(), 'Burn')
    expect(document.activeElement).toBe(t.search())
    cleanup()
    t = setup()
    expect(deckMenu().value).toBe('Burn')
    expect([...deckMenu().options].map((o) => o.value).slice(0, 3)).toEqual([
      'Collection',
      'Burn',
      'Elves',
    ])
  })

  test("each sheet keeps its own decks and selected deck", async () => {
    let t = setup()
    await newDeck(t, 'Burn')
    await act(async () => {})
    expect(deckMenu().value).toBe('Burn')
    expect(localStorage.getItem('mtg-typeahead.sheet.sheet-1.deck')).toBe('Burn')
    expect(localStorage.getItem('mtg-typeahead.deck')).toBeNull()
    // Another sheet starts with only Collection.
    cleanup()
    localStorage.setItem('mtg-typeahead.sheet.sheet-1.deck', 'Burn')
    t = setup(data, Fragment, null, { id: 'sheet-2', name: 'Henry MTG Collection' })
    expect(deckMenu().value).toBe('Collection')
    expect([...deckMenu().options].map((o) => o.value)).not.toContain('Burn')
  })

  test("entries go to the sheet shown, and entries for another sheet are tagged", async () => {
    const t = setup(data, Fragment, null, { id: 'sheet-2', name: 'Henry MTG Collection' })
    await addBolt(t)
    expect(t.adds()[0].payload).toMatchObject({ sheetId: 'sheet-2', sheetName: 'Henry MTG Collection' })
    expect(screen.queryByText('Sheet:')).toBeNull()
    t.queue.setSheet('sheet-1')
    cleanup()
  })

  test("+1 adds to the entry's own deck", async () => {
    const t = setup()
    await newDeck(t, 'Burn')
    await act(async () => {})
    await addBolt(t)
    await t.user.selectOptions(deckMenu(), 'Collection')
    await t.user.click(screen.getAllByRole('button', { name: /^Add another/ })[0])
    const repeat = screen.getByRole('dialog', { name: 'Add 1 more copy?' })
    expect(repeat.textContent).toContain('Deck: Burn')
    await t.user.click(within(repeat).getByRole('button', { name: 'Add 1 copy' }))
    expect(t.adds().map((i) => i.payload.deck)).toEqual(['Burn', 'Burn'])
  })

  test('Sync adds tabs from the sheet and keeps the selected deck', async () => {
    const answers = [['Collection', 'Burn'], ['Collection', 'Burn', 'Elves', 'Goblins']]
    const t = setup(data, Fragment, async () => ({ type: 'ok', decks: answers.shift()! }))
    // The queue isn't started, so only the manual sync asks.
    await t.user.selectOptions(deckMenu(), 'Sync decks from sheet')
    await act(async () => {})
    expect(message('Found 1 new deck: Burn')).toBeTruthy()
    await t.user.selectOptions(deckMenu(), 'Burn')
    await t.user.selectOptions(deckMenu(), 'Sync decks from sheet')
    await act(async () => {})
    expect(message('Found 2 new decks: Elves, Goblins')).toBeTruthy()
    expect(deckMenu().value).toBe('Burn')
    expect(document.activeElement).toBe(t.search())
  })

  const listed = () =>
    [...deckMenu().querySelectorAll('optgroup[label="Decks"] option')].map((o) => o.textContent)
  const sync = async (t: ReturnType<typeof setup>) => {
    await t.user.selectOptions(deckMenu(), 'Sync decks from sheet')
    await act(async () => {})
  }
  const remember = (...decks: string[]) =>
    localStorage.setItem('mtg-typeahead.sheet.sheet-1.decks', JSON.stringify(decks))

  test('Sync removes a deleted deck, even with saved entries, and it stays gone', async () => {
    remember('Burn', 'Elves')
    let tabs = ['Collection', 'Burn', 'Elves']
    const lister: DeckLister = async () => ({ type: 'ok', decks: tabs })
    const t = setup(data, Fragment, lister)
    await t.user.selectOptions(deckMenu(), 'Burn')
    await addBolt(t)
    await act(async () => t.queue.start())
    expect(t.adds()[0].status).toBe('saved')
    await t.user.selectOptions(deckMenu(), 'Elves')

    tabs = ['Collection', 'Elves']
    await sync(t)
    expect(message('Removed 1 deck: Burn')).toBeTruthy()
    expect(listed()).toEqual(['Collection', 'Elves'])
    expect(t.adds()).toHaveLength(1)
    await sync(t)
    expect(message('Decks are up to date.')).toBeTruthy()

    cleanup()
    setup()
    expect(listed()).toEqual(['Collection', 'Elves'])
  })

  test('the check made when the sheet opens removes deleted decks too', async () => {
    remember('Burn', 'Elves')
    const t = setup(data, Fragment, async () => ({ type: 'ok', decks: ['Collection', 'Elves'] }))
    expect(listed()).toEqual(['Collection', 'Burn', 'Elves'])
    // The connection does this once you're signed in and a sheet is chosen.
    await act(async () => void (await t.queue.syncDecks()))
    expect(listed()).toEqual(['Collection', 'Elves'])
  })

  test('Sync keeps a new deck with no cards, even after a reload', async () => {
    const lister: DeckLister = async () => ({ type: 'ok', decks: ['Collection'] })
    let t = setup(data, Fragment, lister)
    await newDeck(t, 'Burn')
    await act(async () => {})
    await t.user.selectOptions(deckMenu(), 'Collection')
    await sync(t)
    expect(message('Decks are up to date.')).toBeTruthy()
    expect(listed()).toEqual(['Collection', 'Burn'])

    cleanup()
    t = setup(data, Fragment, lister)
    await sync(t)
    expect(listed()).toEqual(['Collection', 'Burn'])
  })

  test('a new deck stays after its first save, until its tab is deleted', async () => {
    const t = setup(data, Fragment, async () => ({ type: 'ok', decks: ['Collection'] }))
    await act(async () => void (await t.queue.syncDecks()))
    await newDeck(t, 'Burn')
    await act(async () => {})
    await addBolt(t)
    await act(async () => t.queue.start())
    expect(t.adds()[0].status).toBe('saved')
    await t.user.selectOptions(deckMenu(), 'Collection')
    expect(listed()).toEqual(['Collection', 'Burn'])
    await sync(t)
    expect(message('Removed 1 deck: Burn')).toBeTruthy()
    expect(listed()).toEqual(['Collection'])
  })

  test('Sync keeps a deck that unsaved entries use', async () => {
    remember('Burn')
    const t = setup(data, Fragment, async () => ({ type: 'ok', decks: ['Collection'] }))
    await t.user.selectOptions(deckMenu(), 'Burn')
    await addBolt(t)
    await t.user.selectOptions(deckMenu(), 'Collection')
    await sync(t)
    expect(listed()).toEqual(['Collection', 'Burn'])
  })

  test('a deleted deck stays selected, with a warning, until you choose another', async () => {
    remember('Burn')
    const t = setup(data, Fragment, async () => ({ type: 'ok', decks: ['Collection'] }))
    await t.user.selectOptions(deckMenu(), 'Burn')
    await sync(t)
    expect(
      message('“Burn” is selected but isn’t in the sheet. Adding a card will create it again.'),
    ).toBeTruthy()
    expect(deckMenu().value).toBe('Burn')
    await t.user.selectOptions(deckMenu(), 'Collection')
    expect(listed()).toEqual(['Collection'])
  })

  test("a sync that can't reach the sheet removes nothing", async () => {
    remember('Burn')
    const t = setup(data, Fragment, async () => ({ type: 'temporary', message: 'HTTP 503' }))
    await sync(t)
    expect(listed()).toEqual(['Collection', 'Burn'])
  })

  test("Sync says when the sheet can't be reached", async () => {
    const t = setup(data, Fragment, async () => ({ type: 'temporary', message: 'HTTP 503' }))
    await t.user.selectOptions(deckMenu(), 'Sync decks from sheet')
    await act(async () => {})
    expect(message('Couldn’t reach the sheet: HTTP 503')).toBeTruthy()
  })
})

describe('preloader', () => {
  test('keeps few loads running and cancels unneeded ones', () => {
    vi.restoreAllMocks()
    const made: { src: string }[] = []
    const preloader = new ImagePreloader(() => {
      const loader = { src: '' }
      made.push(loader)
      return loader
    })
    preloader.want(['a', 'b', 'c', 'd', 'e'])
    expect(made.map((l) => l.src)).toEqual(['a', 'b', 'c', 'd'])
    preloader.want(['b', 'f'])
    expect(made.map((l) => l.src)).toEqual(['', 'b', '', '', 'f'])
  })
})
