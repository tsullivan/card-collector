// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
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

function setup(cards: CardData | null = data) {
  const memory = new Map<string, string>()
  // Never started, so entries just collect in the queue.
  const queue = new SheetQueue({
    storage: { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => void memory.set(k, v) },
    transport: async () => ({ type: 'ok', action: 'appended', quantity: 1 }),
  })
  const ui = (value: CardData | null) => (
    <Workspace cards={{ data: value, error: null, checkedAt: null }} queue={queue} />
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
  return { queue, user, search, filter, adds, panelImages, loadImages, enter, heading, selectedTile, rerender: (v: CardData | null) => view.rerender(ui(v)) }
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
