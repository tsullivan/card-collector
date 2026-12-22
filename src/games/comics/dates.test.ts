import { describe, expect, test } from 'vitest'
import { comic } from './fixtures.ts'
import { matchesDate, parseDateWord, splitDate } from './dates.ts'

describe('a date word', () => {
  test('is a year, a month, or both', () => {
    expect(parseDateWord('2025')).toEqual({ year: '2025' })
    expect(parseDateWord('October')).toEqual({ month: '10' })
    expect(parseDateWord('oct')).toEqual({ month: '10' })
    expect(parseDateWord('sept')).toEqual({ month: '09' })
    expect(parseDateWord('10/2025')).toEqual({ month: '10', year: '2025' })
    expect(parseDateWord('2025-1')).toEqual({ month: '01', year: '2025' })
  })

  test('is not anything else', () => {
    for (const word of ['ma', 'four', '2', '300', '13/2025', '0/2025', '1899', '2101', 'marvel', 'fantastic']) {
      expect(parseDateWord(word)).toBeNull()
    }
  })
})

describe('a date ending the search', () => {
  test('is split from the name', () => {
    expect(splitDate('fantastic four october 2025')).toEqual({ name: 'fantastic four', date: 'october 2025' })
    expect(splitDate('fantastic four 4 dec 2025')).toEqual({ name: 'fantastic four 4', date: 'dec 2025' })
    expect(splitDate('fantastic four 2025')).toEqual({ name: 'fantastic four', date: '2025' })
    expect(splitDate('fantastic four march')).toEqual({ name: 'fantastic four', date: 'march' })
    expect(splitDate('saga 1 3/2012')).toEqual({ name: 'saga 1', date: '3/2012' })
    expect(splitDate('saga 2025 october')).toEqual({ name: 'saga', date: '2025 october' })
  })

  test('takes one month and one year at most', () => {
    expect(splitDate('saga october 2025 2026')).toEqual({ name: 'saga october 2025', date: '2026' })
    expect(splitDate('saga may june')).toEqual({ name: 'saga may', date: 'june' })
  })

  test('leaves a name for the series', () => {
    expect(splitDate('october 2025')).toEqual({ name: 'october', date: '2025' })
    expect(splitDate('2025')).toBeNull()
    expect(splitDate('fantastic four 2')).toBeNull()
    expect(splitDate('  ')).toBeNull()
  })
})

describe('matching a comic', () => {
  const october = comic({ keyDate: '2025-10-00' })
  const yearOnly = comic({ keyDate: '1977-00-00' })
  const noDate = comic({ keyDate: '' })

  test('by year, month, or both', () => {
    expect(matchesDate(october, '2025')).toBe(true)
    expect(matchesDate(october, '2024')).toBe(false)
    expect(matchesDate(october, 'october')).toBe(true)
    expect(matchesDate(october, 'oct')).toBe(true)
    expect(matchesDate(october, 'november')).toBe(false)
    expect(matchesDate(october, '10/2025')).toBe(true)
    expect(matchesDate(october, '2025-11')).toBe(false)
  })

  test('uses the cover date, not the on-sale date', () => {
    // On sale in August, with an October cover.
    expect(matchesDate(october, 'august')).toBe(false)
  })

  test('with only a year known, by that year', () => {
    expect(matchesDate(yearOnly, '1977')).toBe(true)
    expect(matchesDate(yearOnly, 'december')).toBe(false)
  })

  test('not at all without a date', () => {
    expect(matchesDate(noDate, '2025')).toBe(false)
  })

  test('says nothing for a word that is no date', () => {
    expect(matchesDate(october, 'four')).toBeNull()
    expect(matchesDate(october, '2')).toBeNull()
  })
})
