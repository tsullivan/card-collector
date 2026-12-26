/**
 * How a die's icons are colored, as on the die: its element colors behind a white drawing. Ivory
 * dice, which are the Amazons and some dragons, are drawn in purple, the Swamp Stalkers in a greenish
 * yellow, and the Undead in light green on black and gray. A few items have a color of their own.
 */
import type { Printing } from '../../lib/data/types.ts'
import type { PictureColors } from '../game.ts'
import { ELEMENTS } from './elements.ts'

const WHITE = '#ffffff'
const PURPLE = '#6b21a8'
const GREEN = '#86efac'
const BLACK = '#111827'
const YELLOW = '#eef76a'
const LIGHT_GRAY = '#d1d5db'
const LIGHT_TAN = '#e3c699'
export const INKS = [WHITE, PURPLE, GREEN, BLACK, YELLOW, LIGHT_GRAY, LIGHT_TAN]

/** Items drawn in something other than white. */
const ITEM_INKS: Record<string, string> = {
  'Winged Sandals (Water)': LIGHT_GRAY,
  'Trebuchet (Death)': LIGHT_TAN,
}

/** Medallions have no element: each is drawn on its metal. */
const METALS: Record<string, string> = {
  'Bronze Medallion': '#b87333',
  'Silver Medallion': '#c0c6cf',
  'Gold Medallion': '#d4a52a',
}

const UNDEAD_GROUNDS = ['#0a0a0a', '#4b5563']

export function pictureColors({ name, set, colors }: Printing): PictureColors | null {
  const metal = METALS[name]
  if (metal) return { ink: BLACK, grounds: [metal] }
  // Relics have no element, and a White die's drawing couldn't be white. Both stay black on white.
  if (!colors?.length || colors.includes('white')) return null
  if (set === 'undead') return { ink: GREEN, grounds: UNDEAD_GROUNDS }
  const grounds = colors.map((c) => ELEMENTS[c]!.color)
  if (set === 'swamp-stalkers') return { ink: YELLOW, grounds }
  return { ink: ITEM_INKS[name] ?? (colors.includes('ivory') ? PURPLE : WHITE), grounds }
}
