/** Small comic fixtures. Tests never open the Grand Comics Database. */
import type { Printing } from '../../lib/data/types.ts'
import { transform } from './transform.ts'
import type { RawIssue } from './transform.ts'

export const rawIssue = (overrides: Partial<RawIssue> = {}): RawIssue => ({
  id: 2763388,
  seriesId: 225304,
  seriesName: 'Fantastic Four',
  yearBegan: 2025,
  number: '2 (728)',
  publicationDate: 'October 2025',
  keyDate: '2025-10-00',
  onSaleDate: '2025-08-13',
  pageCount: 36,
  barcode: '75960621122700211',
  variantName: '',
  isVariant: false,
  publisher: 'Marvel Worldwide Inc.',
  ...overrides,
})

export const comic = (overrides: Partial<RawIssue> = {}): Printing => transform(rawIssue(overrides))
