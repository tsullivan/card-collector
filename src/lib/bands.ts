/** A printing's colors as the game's bands, such as a die's elements. */
import { game } from '../games/current.ts'

/** The bands to show, or none in a game without them. */
export const bandsOf = (colors: string[] | undefined): { label: string; color: string }[] =>
  (colors ?? []).flatMap((c) => game.bands?.[c] ?? [])

/** Their names, for beside the band: "Air and Water". */
export const bandText = (colors: string[] | undefined): string =>
  bandsOf(colors).map((b) => b.label).join(' and ')

/** The colors that everything here has, such as a species' units. Undefined if they differ. */
export function sharedColors(all: (string[] | undefined)[]): string[] | undefined {
  const [first] = all
  return first && all.every((colors) => colors?.join() === first.join()) ? first : undefined
}
