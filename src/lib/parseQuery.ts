/** Quantity prefix and set + collector number pattern in the search box. */
import { game } from '../games/current.ts'

export interface SetNumberQuery {
  set: string
  num: string
}

export interface ParsedQuery {
  /** Quantity from a `3 ` or `3x ` prefix, if there is one. */
  qty: number | null
  /** The text to search, without the prefix. */
  text: string
  lookup: SetNumberQuery | null
}

// The space is required, so set codes such as 2xm, 10e and 40k aren't quantities.
const QUANTITY = /^\s*([1-9]\d?)(x?)\s+/i

export function parseQuantity(input: string): { qty: number | null; text: string } {
  const match = QUANTITY.exec(input)
  if (!match) return { qty: null, text: input }
  // Where barcodes are searched, "7 61941 34172 9" begins with a number too: without an "x", it is a
  // quantity only once a word follows.
  if (game.findBarcode && !match[2] && !/^[^\d\s-]/.test(input.slice(match[0].length))) return { qty: null, text: input }
  return { qty: Number(match[1]), text: input.slice(match[0].length) }
}

/**
 * A quantity in front of the words, so `parseQuantity` reads both back: "2 NCC 205", or "2x 52
 * (2006)" where the words' own number would make the "2" part of the name.
 */
export function withQuantity(qty: number, text: string): string {
  const plain = `${qty} ${text}`
  return parseQuantity(plain).qty === qty ? plain : `${qty}x ${text}`
}

export function parseQuery(input: string): ParsedQuery {
  const { qty, text } = parseQuantity(input)
  return { qty, text, lookup: game.parseSetNumber(text) }
}
