import { describe, expect, test } from 'vitest'
import { sheetSerial, sheetTime, sheetTimeAt } from './sheetTime.ts'

const ZONE = 'America/New_York'
const JULY = new Date('2026-07-15T12:00:00Z')
const JANUARY = new Date('2027-01-15T12:00:00Z')

describe('sheet times', () => {
  test('a moment is named for what the zone was then', () => {
    expect(sheetTime(JULY, ZONE).zone).toBe('EDT')
    expect(sheetTime(JANUARY, ZONE).zone).toBe('EST')
  })

  test('so is a date read back from the sheet', () => {
    expect(sheetTimeAt(sheetSerial(JULY, ZONE), ZONE).zone).toBe('EDT')
    expect(sheetTimeAt(sheetSerial(JANUARY, ZONE), ZONE).zone).toBe('EST')
  })

  test('a number that is no date gets no zone', () => {
    expect(sheetTimeAt(1.7e12, 'UTC')).toEqual({ serial: 1.7e12, zone: '' })
  })
})
