/** Settings that stay between entries and reloads. Storage may be unavailable. */
const PREFIX = 'mtg-typeahead.'

export type PrefName = 'condition' | 'language' | 'preferredSet' | 'deck' | 'decks' | 'newDecks'

export function readPref(name: PrefName): string | null {
  try {
    return window.localStorage.getItem(PREFIX + name)
  } catch {
    return null
  }
}

export function writePref(name: PrefName, value: string | null): void {
  try {
    if (value === null) window.localStorage.removeItem(PREFIX + name)
    else window.localStorage.setItem(PREFIX + name, value)
  } catch {
    // The setting just won't survive a reload.
  }
}
