/** Readable wording for Recent Entries and the entry details dialog. */
import { game } from '../games/current.ts'
import type { Entry } from './sheets/queue.ts'

export function statusText(entry: Entry): string {
  const total = entry.sheetTotal === null ? '' : ` · sheet total ${entry.sheetTotal}`
  return `${saveText(entry)}${total}`
}

function saveText({ item, undo }: Entry): string {
  if (undo === 'undone') return 'undone'
  if (undo === 'undoing') return 'undoing…'
  if (undo === 'undo_unconfirmed') return 'undo not confirmed'
  if (undo === 'undo_failed') return 'undo failed — fix the sheet by hand'
  if (item.status === 'saved') return item.result?.action === 'merged' ? 'merged' : 'added'
  if (item.status === 'failed') return `failed: ${item.error ?? 'rejected'}`
  if (item.status === 'unknown') {
    if (item.dismissed) return 'unconfirmed (dismissed)'
    if (item.needsCheck) return 'check this row in the sheet'
    return 'may not be saved — check the sheet'
  }
  return 'saving…'
}

const CONDITION_NAMES: Record<string, string> = {
  NM: 'Near Mint',
  LP: 'Lightly Played',
  MP: 'Moderately Played',
  HP: 'Heavily Played',
  DMG: 'Damaged',
}

export function conditionText(code: string): string {
  const name = CONDITION_NAMES[code]
  return name ? `${name} (${code})` : code
}

/** Some printings use codes outside the game's list; those are shown as they are. */
export function languageText(code: string): string {
  const name = game.languages.find((l) => l.code === code)?.name
  return name ? `${name} (${code})` : code
}
