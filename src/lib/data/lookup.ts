/** Printings of one name, and set + collector number lookup. */
import { game } from '../../games/current.ts'
import { kindOf } from './kinds.ts'
import { parentCode } from './sets.ts'
import type { SetMap } from './sets.ts'
import type { Printing } from './types.ts'

const natural = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })

export function compareNumbers(a: string, b: string): number {
  return natural.compare(a, b)
}

/** By name, with any numbers in it in order: "#2" comes before "#10". */
export function compareNames(a: string, b: string): number {
  return natural.compare(a, b)
}

/** Newest first; then set code; then collector number in natural order. */
export function comparePrintings(a: Printing, b: Printing): number {
  if (a.released !== b.released) return a.released < b.released ? 1 : -1
  if (a.set !== b.set) return a.set < b.set ? -1 : 1
  return compareNumbers(a.num, b.num)
}

const lookupKey = (set: string, num: string) => `${set.toLowerCase()} ${game.numberKey(num.toLowerCase())}`

export type SetNumberIndex = ReadonlyMap<string, Printing[]>

export function buildSetNumberIndex(printings: Printing[]): SetNumberIndex {
  const index = new Map<string, Printing[]>()
  for (const printing of printings) {
    const key = lookupKey(printing.set, printing.num)
    const list = index.get(key)
    if (list) list.push(printing)
    else index.set(key, [printing])
  }
  return index
}

/** Printings by set code. A token is also listed under its parent set. */
export function buildSetIndex(printings: Printing[], sets: SetMap): Map<string, Printing[]> {
  const index = new Map<string, Printing[]>()
  const add = (code: string, printing: Printing) => {
    const list = index.get(code)
    if (list) list.push(printing)
    else index.set(code, [printing])
  }
  for (const printing of printings) {
    add(printing.set, printing)
    const parent = kindOf(printing.kind).underParentSet ? parentCode(printing.set, sets) : undefined
    if (parent && parent !== printing.set) add(parent, printing)
  }
  return index
}

/** The printing with this ID, looked up by its set and number. */
export function findById(
  index: SetNumberIndex,
  set: string,
  num: string,
  id: string,
): Printing | undefined {
  return index.get(lookupKey(set, num))?.find((p) => p.id === id)
}

/**
 * Exact-case collector number first; otherwise every match ignoring case. Where a game pads
 * numbers, "3" and "003" are both exact: one set can print both, on different cards.
 */
function findOne(index: SetNumberIndex, set: string, num: string): Printing[] {
  const candidates = index.get(lookupKey(set, num)) ?? []
  const same = candidates.filter((p) => game.numberKey(p.num) === game.numberKey(num))
  if (!same.length) return candidates
  // As typed first.
  return [...same.filter((p) => p.num === num), ...same.filter((p) => p.num !== num)]
}

/**
 * Matches for a set + number lookup. For a parent set code, the card comes
 * first and, in Magic, the parent's token with the same number second.
 */
export function findBySetNumber(
  index: SetNumberIndex,
  sets: SetMap,
  set: string,
  num: string,
): Printing[] {
  const code = set.toLowerCase()
  const direct = findOne(index, code, num)
  const companion = game.companionSet(code, sets)
  return companion ? [...direct, ...findOne(index, companion, num)] : direct
}
