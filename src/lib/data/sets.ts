/** Token set <-> parent set mapping. */
import type { Printing, SetInfo } from './types.ts'

export type SetMap = ReadonlyMap<string, SetInfo>

export function parentCode(setCode: string, sets: SetMap): string | undefined {
  return sets.get(setCode)?.parent
}

/** The set to remember after adding a printing: a token's parent set, if it has one. */
export function preferredSetFor(printing: Printing, sets: SetMap): string {
  if (printing.kind === 'token') return parentCode(printing.set, sets) ?? printing.set
  return printing.set
}

export function matchesPreferred(printing: Printing, preferred: string, sets: SetMap): boolean {
  if (printing.set === preferred) return true
  return printing.kind === 'token' && parentCode(printing.set, sets) === preferred
}

/** `tm10` for `m10`, but only when `tm10` really is a token set under `m10`. */
export function tokenSetCodeFor(parent: string, sets: SetMap): string | undefined {
  const code = `t${parent}`
  const info = sets.get(code)
  return info?.type === 'token' && info.parent === parent ? code : undefined
}
