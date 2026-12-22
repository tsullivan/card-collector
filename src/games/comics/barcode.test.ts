import { describe, expect, it } from 'vitest'
import { barcodeDigits, matchBarcode } from './barcode.ts'

describe('barcodeDigits', () => {
  it('reads a barcode as printed, and nothing shorter or with words', () => {
    expect(barcodeDigits('7 61941 34172 9')).toBe('761941341729')
    expect(barcodeDigits('7 61941 34172 9 00521')).toBe('76194134172900521')
    expect(barcodeDigits('2099 1996')).toBeNull()
    expect(barcodeDigits('batgirl 761941341729')).toBeNull()
  })
})

describe('matchBarcode', () => {
  const stored = ['76194134172900111', '76194134172900121', '76194134172900211', undefined]
  const match = (digits: string) => matchBarcode(stored, (code) => code, digits)

  it('picks out an issue by the number beside the UPC', () => {
    expect(match('76194134172900121')).toEqual({ found: ['76194134172900121'], exact: true })
    expect(match('761941341729001').found).toHaveLength(2)
  })
  it('gives every issue of a UPC', () => {
    expect(match('761941341729')).toMatchObject({ exact: false })
    expect(match('761941341729').found).toHaveLength(3)
    expect(match('76194134172909911')).toMatchObject({ exact: false })
  })
})
