/**
 * Times in a sheet. A date cell holds the clock reading in the sheet's time zone, which means
 * nothing without the zone, so the zone is named wherever a time is shown.
 */

export interface SheetTime {
  /** Days since 1899-12-30, as the clock reads in the sheet's time zone. */
  serial: number
  /** What that zone is called then, such as "UTC" or "MST". */
  zone: string
}

const DAY_MS = 86_400_000
/** The serial of 1970-01-01. */
const UNIX_EPOCH = 25_569
/** The furthest a `Date` reaches from 1970. */
const DATE_RANGE_MS = 8.64e15

/** The sheet's time zone, or UTC if this browser doesn't know it. */
function knownZone(timeZone: string): string {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone })
    return timeZone
  } catch {
    return 'UTC'
  }
}

/** The spreadsheet date for a moment, as the clock reads in the sheet's time zone. */
export function sheetSerial(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: knownZone(timeZone),
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(date)
  const get = (type: string) => Number(parts.find((p) => p.type === type)!.value)
  const ms = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'))
  return ms / DAY_MS + UNIX_EPOCH
}

function zoneName(date: Date, timeZone: string): string {
  const format = new Intl.DateTimeFormat('en-US', { timeZone: knownZone(timeZone), timeZoneName: 'short' })
  return format.formatToParts(date).find((p) => p.type === 'timeZoneName')!.value
}

/** A moment, as a cell holds it. */
export const sheetTime = (date: Date, timeZone: string): SheetTime => ({
  serial: sheetSerial(date, timeZone),
  zone: zoneName(date, timeZone),
})

/** The moment a date in the sheet was written, in ms since 1970, or null if it is no date. */
export function sheetInstant(serial: number, timeZone: string): number | null {
  const reading = (serial - UNIX_EPOCH) * DAY_MS
  if (!(Math.abs(reading) < DATE_RANGE_MS / 2)) return null
  const offset = (sheetSerial(new Date(reading), timeZone) - serial) * DAY_MS
  return Math.round((reading - offset) / 1000) * 1000
}

/** A date already in the sheet, with what the zone was called then. */
export function sheetTimeAt(serial: number, timeZone: string): SheetTime {
  const reading = (serial - UNIX_EPOCH) * DAY_MS
  // A number typed into the cell that is no date. Half the range leaves room for the offset.
  if (!(Math.abs(reading) < DATE_RANGE_MS / 2)) return { serial, zone: '' }
  // The moment the clock read this. Next to a clock change it may be an hour out.
  const offset = (sheetSerial(new Date(reading), timeZone) - serial) * DAY_MS
  return { serial, zone: zoneName(new Date(reading - offset), timeZone) }
}
