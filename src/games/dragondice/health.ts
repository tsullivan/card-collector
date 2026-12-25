/** A die's health as dots out of four. Equipment has no health, so its size is shown the same way. */
import type { Printing } from '../../lib/data/types.ts'
import type { Rating } from '../game.ts'
import { factOf, SIZE_ORDER } from './transform.ts'

export function healthRating(printing: Printing): Rating | null {
  const of = 4
  if (printing.kind === 'unit') {
    const value = Number(factOf(printing, 'Health'))
    return value ? { value, of, label: `${value} of ${of} health` } : null
  }
  const size = factOf(printing, 'Size')
  // Artifacts, medallions and relics have no size.
  return printing.kind === 'item' && size ? { value: SIZE_ORDER.indexOf(size), of, label: `${size} equipment` } : null
}
