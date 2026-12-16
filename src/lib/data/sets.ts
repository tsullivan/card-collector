/** Sets and their parent sets, such as a token set's. */
import { kindOf } from './kinds.ts'
import type { Printing, SetInfo } from './types.ts'

export type SetMap = ReadonlyMap<string, SetInfo>

export function parentCode(setCode: string, sets: SetMap): string | undefined {
  return sets.get(setCode)?.parent
}

/** The set to remember after adding a printing: a token's parent set, if it has one. */
export function preferredSetFor(printing: Printing, sets: SetMap): string {
  if (kindOf(printing.kind).underParentSet) return parentCode(printing.set, sets) ?? printing.set
  return printing.set
}

export function matchesPreferred(printing: Printing, preferred: string, sets: SetMap): boolean {
  if (printing.set === preferred) return true
  return !!kindOf(printing.kind).underParentSet && parentCode(printing.set, sets) === preferred
}
