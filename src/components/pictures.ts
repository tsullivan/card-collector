/** The shape and background of pictures: a card's, or a white square for icons, which are black. */
import { game } from '../games/current.ts'

// Dark text and spinners too, as the square is white in dark mode.
const SQUARE = 'border border-slate-300 bg-white text-slate-900 dark:border-slate-500'

export const PICTURE = game.squarePictures ? `aspect-square ${SQUARE}` : 'aspect-[5/7] bg-slate-200 dark:bg-slate-800'

/** A small one in a list. A card's has no background of its own. */
export const THUMB = game.squarePictures ? `size-12 ${SQUARE}` : 'h-14 w-10'

/** For the picture itself: some icons fill their frame, so they need a margin. */
export const PICTURE_IMAGE = game.squarePictures ? 'p-[3%]' : ''
