// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Fragment, StrictMode } from 'react'
import type { ComponentType, ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { prepareCardData } from './lib/data/load.ts'
import type { CardData } from './lib/data/load.ts'
import { ImagePreloader } from './lib/preload.ts'
import { SheetQueue } from './lib/sheets/queue.ts'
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

// jsdom has no modal dialogs. Like a browser, the stand-in sends `close` later.
HTMLDialogElement.prototype.showModal = function () {
  this.open = true
}
HTMLDialogElement.prototype.close = function () {
  if (!this.open) return
  this.open = false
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

function setup(cards: CardData | null = data, Wrapper: ComponentType<{ children: ReactNode }> = Fragment) {
  const memory = new Map<string, string>()
  // Never started, so entries just collect in the queue.
  const queue = new SheetQueue({
    storage: { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => void memory.set(k, v) },
    transport: async () => ({ type: 'ok', action: 'appended', quantity: 1 }),
  })
  const ui = (value: CardData | null) => (
    <Wrapper>
      <Workspace cards={{ data: value, error: null, checkedAt: null }} queue={queue} />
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
  return { details, title, queue, user, search, filter, adds, panelImages, loadImages, enter, heading, selectedTile, rerender: (v: CardData | null) => view.rerender(ui(v)) }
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

  test('before data arrives, Enter is ignored and text is kept', async () => {
    const t = setup(null)
    await t.user.type(t.search(), 'bolt')
    t.enter()
    expect(t.filter()).toBeNull()
    t.rerender(data)
    expect(t.search().value).toBe('bolt')
    expect(screen.getAllByRole('option')[0].textContent).toContain('Lightning Bolt')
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

  test('Enter before the image is ready adds nothing, warns, and is not queued', async () => {
    const t = setup()
    await t.user.type(t.search(), 'bolt')
    t.enter()
    t.enter()
    expect(t.adds()).toHaveLength(0)
    expect(screen.getByRole('alert').textContent).toBe('Not added yet — image loading')
    t.loadImages()
    expect(screen.getByRole('alert').textContent).toBe('')
    expect(t.adds()).toHaveLength(0)
    t.enter()
    expect(t.adds()).toHaveLength(1)
  })

  test('the warning clears on moving to another printing', async () => {
    const t = setup()
    await t.user.type(t.search(), 'bolt')
    t.enter()
    t.enter()
    await t.user.keyboard('{ArrowRight}')
    expect(screen.getByRole('alert').textContent).toBe('')
    await t.user.keyboard('{ArrowLeft}')
    expect(screen.getByRole('alert').textContent).toBe('')
  })

  test('both faces must load', async () => {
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
    fireEvent.load(t.panelImages()[0])
    t.enter()
    expect(t.adds()).toHaveLength(0)
    fireEvent.load(t.panelImages()[1])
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
