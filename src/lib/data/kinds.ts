/** The game's kinds of printing, such as cards and tokens. */
import { game } from '../../games/current.ts'
import type { KindDef } from '../../games/types.ts'
import type { Kind, Printing } from './types.ts'

export function kindOf(id: Kind): KindDef {
  return game.kinds.find((k) => k.id === id) ?? game.kinds[0]!
}

/** The kind most printings are, such as cards. */
export const mainKind = (): Kind => game.kinds[0]!.id

/** Where a kind comes among the game's kinds, for ordering. */
export const kindOrder = (id: Kind): number => game.kinds.findIndex((k) => k.id === id)

/**
 * The names a printing is listed under: each face's for a kind listed by face, otherwise the
 * full name, with `A // A` as `A`.
 */
export function namesOf(printing: Printing): string[] {
  const parts = printing.name.split(' // ')
  if (kindOf(printing.kind).byFace) return [...new Set(printing.faces?.map((f) => f.name) ?? parts)]
  return [parts.every((part) => part === parts[0]) ? parts[0]! : printing.name]
}
