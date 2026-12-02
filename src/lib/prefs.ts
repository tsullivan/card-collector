/** Settings that stay between entries and reloads. Storage may be unavailable. */
const PREFIX = 'mtg-typeahead.'

export type PrefName =
  | 'condition'
  | 'language'
  | 'preferredSet'
  | 'deck'
  | 'decks'
  | 'newDecks'
  | 'sheet'
  | 'sheets'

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
