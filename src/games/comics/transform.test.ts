import { describe, expect, test } from 'vitest'
import { rawIssue } from './fixtures.ts'
import { releaseDate, seriesInfo, shortNumber, transform } from './transform.ts'

describe('an issue', () => {
  test('becomes a printing named for its series and number', () => {
    const printing = transform(rawIssue())
    expect(printing).toMatchObject({
      id: '2763388',
      name: 'Fantastic Four #2',
      kind: 'comic',
      set: 's225304',
      num: '2 (728)',
      released: '2025-08-13',
      type: 'Marvel Worldwide Inc.',
      finishes: ['normal'],
      prices: {},
      url: 'https://www.comics.org/issue/2763388/',
      published: '2025-10',
      images: [{ normal: '/comics-api/cover/2763388', large: '/comics-api/cover/2763388' }],
      regular: true,
    })
    expect(printing.facts).toEqual([
      ['Cover date', 'October 2025'],
      ['On sale', '2025-08-13'],
      ['Pages', '36'],
      ['Barcode', '75960621122700211'],
      ['Printed number', '2 (728)'],
    ])
  })

  test('has no printed number when the number is plain', () => {
    const printing = transform(rawIssue({ number: '300', pageCount: null, barcode: '', onSaleDate: '1988' }))
    expect(printing.name).toBe('Fantastic Four #300')
    expect(printing.facts).toEqual([['Cover date', 'October 2025']])
  })

  test('is a variant cover when GCD lists it as another issue', () => {
    const printing = transform(rawIssue({ id: 2764023, isVariant: true, variantName: 'Peach Momoko Cover' }))
    expect(printing.name).toBe('Fantastic Four #2')
    expect(printing.badges).toEqual(['Peach Momoko Cover'])
    expect(printing.details).toBe('Peach Momoko Cover')
    expect(printing.regular).toBeUndefined()
  })

  test('is still a variant when its cover has no description', () => {
    expect(transform(rawIssue({ isVariant: true })).details).toBe('Variant')
  })

  test('belongs to a series named with its first year', () => {
    expect(seriesInfo(rawIssue())).toEqual({ code: 's225304', name: 'Fantastic Four (2025)', type: 'series' })
    expect(seriesInfo(rawIssue({ yearBegan: null })).name).toBe('Fantastic Four')
  })
})

test('the cover date is kept to its month, or year', () => {
  expect(transform(rawIssue({ keyDate: '1977-12-00' })).published).toBe('1977-12')
  expect(transform(rawIssue({ keyDate: '1977-00-00' })).published).toBe('1977')
  expect(transform(rawIssue({ keyDate: '' })).published).toBeUndefined()
  expect(transform(rawIssue({ keyDate: '0000-00-00' })).published).toBeUndefined()
})

test('a number is said without the count in brackets', () => {
  expect(shortNumber('2 (728)')).toBe('2')
  expect(shortNumber('300')).toBe('300')
  expect(shortNumber('1')).toBe('1')
})

describe('release date', () => {
  test('is the on-sale date when it is complete', () => {
    expect(releaseDate('2012-03-14', '2012-03-00')).toBe('2012-03-14')
  })
  test('falls back to the cover date, with unknown parts as the first', () => {
    expect(releaseDate('1991', '1991-07-00')).toBe('1991-07-01')
    expect(releaseDate('', '1977-12-00')).toBe('1977-12-01')
    expect(releaseDate('1949', '')).toBe('1949-01-01')
  })
  test('is empty with no year', () => {
    expect(releaseDate('', '')).toBe('')
    expect(releaseDate('?', '0000-00-00')).toBe('')
  })
})
