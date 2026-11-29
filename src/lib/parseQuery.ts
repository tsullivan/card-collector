/** Quantity prefix and set + collector number pattern in the search box. */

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
const QUANTITY = /^\s*([1-9]\d?)x?\s+/i
const SET_NUMBER = /^([a-z0-9]{2,6})\s+(\S*\d\S*)$/i

export function parseQuantity(input: string): { qty: number | null; text: string } {
  const match = QUANTITY.exec(input)
  if (!match) return { qty: null, text: input }
  return { qty: Number(match[1]), text: input.slice(match[0].length) }
}

export function parseSetNumber(text: string): SetNumberQuery | null {
  const match = SET_NUMBER.exec(text.trim())
  return match ? { set: match[1], num: match[2] } : null
}

export function parseQuery(input: string): ParsedQuery {
  const { qty, text } = parseQuantity(input)
  return { qty, text, lookup: parseSetNumber(text) }
}
