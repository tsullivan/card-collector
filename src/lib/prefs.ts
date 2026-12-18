import { storagePrefix } from '../games/current.ts'

/** Settings that stay between entries and reloads. Storage may be unavailable. */
const PREFIX = storagePrefix()

export type PrefName =
  | 'condition'
  | 'language'
  | 'preferredSet'
  | 'deck'
  | 'decks'
  | 'newDecks'
  | 'sheet'
  | 'sheets'
  | 'mode'
  | 'sort'
  | 'printingSort'

/** Deck settings belong to one spreadsheet, so Tim's decks don't show up in Henry's. */
const key = (name: PrefName, sheetId?: string) =>
  PREFIX + (sheetId ? `sheet.${sheetId}.` : '') + name

export function readPref(name: PrefName, sheetId?: string): string | null {
  try {
    return window.localStorage.getItem(key(name, sheetId))
  } catch {
    return null
  }
}

export function writePref(name: PrefName, value: string | null, sheetId?: string): void {
  try {
    if (value === null) window.localStorage.removeItem(key(name, sheetId))
    else window.localStorage.setItem(key(name, sheetId), value)
  } catch {
    // The setting just won't survive a reload.
  }
}

/**
 * Deck settings used to be kept for the whole app. The first sheet opened since they've
 * been kept per sheet takes them over, so the selected deck doesn't quietly reset.
 */
export function adoptAppDeckPrefs(sheetId: string): void {
  for (const name of ['deck', 'decks', 'newDecks'] as const) {
    const old = readPref(name)
    if (old === null) continue
    if (readPref(name, sheetId) === null) writePref(name, old, sheetId)
    writePref(name, null)
  }
}
