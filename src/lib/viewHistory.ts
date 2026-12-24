/**
 * The address bar and the browser's Back and Forward: the mode, the deck and the search are kept in
 * the address, so going back shows the search before.
 */
import type { Mode } from './modes.ts'
import type { CardSearch } from './owned.ts'

/** One mode's search: the search box, the suggestion chosen from it, and the filter. Trade has only the filter. */
export interface Terms {
  q: string
  /** The chosen suggestion's key: the printings open in Search. */
  pick: string | null
  filter: string
  /** The active card: Trade's side panel, or Search's open printings. Picking one isn't a step. */
  card: string | null
}

export interface View extends Terms {
  mode: Mode
  deck: string
}

export const NO_TERMS: Terms = { q: '', pick: null, filter: '', card: null }

/** Just the search, from something that holds more. */
export const termsOf = ({ q, pick, filter, card }: Terms): Terms => ({ q, pick, filter, card })

/** What the address says. Anything it leaves out is null. */
export interface LinkedView extends Terms {
  mode: Mode | null
  deck: string | null
}

const KEYS = ['mode', 'deck', 'q', 'pick', 'filter', 'card'] as const

/** Typing with shorter pauses than this changes the same entry, so Back skips whole words. */
export const PAUSE_MS = 1000

export function readView(search: string): LinkedView {
  const params = new URLSearchParams(search)
  const mode = params.get('mode')
  return {
    mode: mode === 'search' || mode === 'trade' ? mode : null,
    deck: params.get('deck') || null,
    q: params.get('q') ?? '',
    pick: params.get('pick') || null,
    filter: params.get('filter') ?? '',
    card: params.get('card') || null,
  }
}

/** The address for a view. Other parameters, such as `fake`, stay. */
export function urlFor(view: View, href: string): string {
  const url = new URL(href)
  const params = url.searchParams
  for (const key of KEYS) params.delete(key)
  params.set('mode', view.mode)
  params.set('deck', view.deck)
  if (view.q) params.set('q', view.q)
  if (view.pick) params.set('pick', view.pick)
  if (view.filter) params.set('filter', view.filter)
  if (view.card) params.set('card', view.card)
  return `${url.pathname}?${params}${url.hash}`
}

/** The address of a search for a card or set, for a link to it. */
export const searchUrl = (deck: string, { query, pick }: CardSearch): string =>
  urlFor({ ...NO_TERMS, mode: 'search', deck, q: query, pick }, window.location.href)

/** The address of a deck in Trade with one of its cards active, for a link to it. */
export const tradeUrl = (deck: string, card: string): string =>
  urlFor({ ...NO_TERMS, mode: 'trade', deck, card }, window.location.href)

/** Which spreadsheet an entry was made for. Its deck means nothing in another one. */
interface EntryState {
  sheet: string
  /** Tells entries apart, so what isn't in the address, such as the scroll, can be kept for each. */
  id: string
}

const newId = () => Math.random().toString(36).slice(2)

/** The current entry's id, or null for one this app didn't write. */
export function entryId(): string | null {
  const state: unknown = window.history.state
  return state && typeof state === 'object' && 'id' in state && typeof state.id === 'string' ? state.id : null
}

function entrySheet(): string | null {
  const state: unknown = window.history.state
  return state && typeof state === 'object' && 'sheet' in state && typeof state.sheet === 'string'
    ? state.sheet
    : null
}

/**
 * What the address asks this sheet for. An entry made for another sheet gives only its mode.
 * A typed or shared address has no sheet, so it's taken as this one's.
 */
export function linkedView(sheetId: string): LinkedView {
  const view = readView(window.location.search)
  const sheet = entrySheet()
  return sheet === null || sheet === sheetId ? view : { ...view, ...NO_TERMS, deck: null }
}

/** Writes views to the browser's history, for one sheet. */
export class ViewHistory {
  private first = true
  /** The box being typed in, and when its last change was. */
  private typing: { field: 'q' | 'filter'; at: number } | null = null

  private readonly sheetId: string
  private readonly now: () => number

  constructor(sheetId: string, now: () => number = Date.now) {
    this.sheetId = sheetId
    this.now = now
  }

  /**
   * Shows the view in the address bar. Each step is a new entry; typing changes the entry it
   * started until it pauses. With `replace`, or the first time, the current entry changes.
   */
  show(view: View, replace = false): void {
    const state: EntryState = { sheet: this.sheetId, id: entryId() ?? newId() }
    const shown = readView(window.location.search)
    const changed = KEYS.filter((key) => view[key] !== shown[key])
    const first = this.first
    this.first = false
    if (!changed.length) {
      if (entrySheet() !== this.sheetId) window.history.replaceState(state, '', window.location.href)
      return
    }
    // Picking a card isn't a step: Back from another page shows the card, not a view before it.
    // Nor does the active card count when something else changes with it, such as the filter.
    const steps = changed.filter((key) => key !== 'card')
    if (!steps.length) {
      window.history.replaceState(state, '', urlFor(view, window.location.href))
      return
    }
    const boxes = steps.filter((key) => key === 'q' || key === 'filter')
    // The box typed in. A key that also closes the printings changes more, and starts the words.
    const typed = boxes.filter((key) => view[key] !== '')
    const field = steps.length === 1 ? (boxes[0] ?? null) : typed.length === 1 ? typed[0]! : null
    const now = this.now()
    // Emptying a box is a step of its own, so the words before it stay one Back away.
    const sameWords =
      steps.length === 1 &&
      !!field &&
      this.typing?.field === field &&
      now - this.typing.at < PAUSE_MS &&
      view[field] !== ''
    this.typing = field ? { field, at: now } : null
    const url = urlFor(view, window.location.href)
    if (replace || first || sameWords) window.history.replaceState(state, '', url)
    else window.history.pushState({ ...state, id: newId() }, '', url)
  }

  /** After Back or Forward. Typing then starts a new entry instead of changing that one. */
  popped(): void {
    this.typing = null
  }
}
