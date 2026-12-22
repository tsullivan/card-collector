/**
 * Searching by the barcode on a comic's cover. The Grand Comics Database keeps the 12-digit UPC with
 * the small 5-digit number beside it (issue, cover, printing), or a book's 13-digit EAN. Shared by
 * the search helper and the page.
 *
 * Must only use TypeScript syntax that Node can strip.
 */

/** The digits of a search that is a barcode, such as "7 61941 34172 9 00521", or null. */
export function barcodeDigits(text: string): string | null {
  if (!/^[\d\s-]+$/.test(text)) return null
  const digits = text.replace(/\D/g, '')
  // Shorter than a UPC could be an issue number or a year.
  return digits.length >= 12 ? digits : null
}

/** The codes of a stored barcode, which may be several, as in "9781569312629; 782009032830". */
const codesOf = (stored: string): string[] => stored.split(';').map((code) => code.replace(/\D/g, ''))

/**
 * What to look for, best first: the digits as typed; without the 0 that some scanners put before a
 * UPC; and the UPC alone, when the database doesn't have the number beside it.
 */
export function barcodeTries(digits: string): { start: string; exact: boolean }[] {
  const tries = [{ start: digits, exact: digits.length > 12 }]
  const unpadded = digits.startsWith('0') && (digits.length === 13 || digits.length === 18) ? digits.slice(1) : digits
  if (unpadded !== digits) tries.push({ start: unpadded, exact: unpadded.length > 12 })
  if (unpadded.length > 12) tries.push({ start: unpadded.slice(0, 12), exact: false })
  return tries
}

export const barcodeStartsWith = (stored: string, start: string): boolean => codesOf(stored).some((code) => code.startsWith(start))

/**
 * The items with this barcode. `exact` when the number beside the UPC picked them out, rather than
 * every issue that shares the UPC.
 */
export function matchBarcode<T>(items: Iterable<T>, barcode: (item: T) => string | undefined, digits: string): { found: T[]; exact: boolean } {
  const list = [...items]
  for (const { start, exact } of barcodeTries(digits)) {
    const found = list.filter((item) => barcodeStartsWith(barcode(item) ?? '', start))
    if (found.length) return { found, exact }
  }
  return { found: [], exact: false }
}
