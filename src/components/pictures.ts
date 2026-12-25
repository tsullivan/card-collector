/** The shape and background of pictures: a card's, or a white square for icons, which are black. */
import type { CSSProperties } from 'react'
import { game } from '../games/current.ts'
import type { PictureColors } from '../games/game.ts'
import type { Printing } from '../lib/data/types.ts'

// Dark text and spinners too, as the square is white in dark mode.
const SQUARE = 'border border-slate-300 bg-white text-slate-900 dark:border-slate-500'

export const PICTURE = game.squarePictures ? `aspect-square ${SQUARE}` : 'aspect-[5/7] bg-slate-200 dark:bg-slate-800'

/** A small one in a list. A card's has no background of its own. */
export const THUMB = game.squarePictures ? `size-12 ${SQUARE}` : 'h-14 w-10'

/** For the picture itself: some icons fill their frame, so they need a margin. */
export const PICTURE_IMAGE = game.squarePictures ? 'p-[3%]' : ''

export const inkId = (ink: string): string => `ink-${ink.slice(1)}`

/** A printing's picture colors, in a game that colors its pictures. */
export const pictureColors = (printing: Printing | null | undefined): PictureColors | null =>
  (printing && game.pictureColors?.(printing)) || null

/** Styles for a colored picture: its box's background, and the filter that recolors the drawing. */
export function inkStyles(colors: PictureColors | null | undefined): { box?: CSSProperties; image?: CSSProperties } {
  if (!colors) return {}
  const { ink, grounds } = colors
  const [first, second] = grounds
  // Two colors make a 2×2 checkerboard, with the first at the top left. The quarters run clockwise from the top.
  const checks = `conic-gradient(${second} 0% 25%, ${first} 25% 50%, ${second} 50% 75%, ${first} 75% 100%)`
  return {
    box: { background: second ? checks : first },
    image: { filter: `url(#${inkId(ink)})` },
  }
}
