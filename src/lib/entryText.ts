/** Readable wording for Recent Entries and the entry details dialog. */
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

const LANGUAGE_NAMES: Record<string, string> = {
  en: 'English',
  es: 'Spanish',
  fr: 'French',
  de: 'German',
  it: 'Italian',
  pt: 'Portuguese',
  ja: 'Japanese',
  ko: 'Korean',
  ru: 'Russian',
  zhs: 'Simplified Chinese',
  zht: 'Traditional Chinese',
  ph: 'Phyrexian',
}

/** Some printings use codes outside this list; those are shown as they are. */
export function languageText(code: string): string {
  const name = LANGUAGE_NAMES[code]
  return name ? `${name} (${code})` : code
}

/** `double_faced_token` → `Double faced token`. */
export function words(code: string): string {
  const spaced = code.replace(/_/g, ' ')
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}
