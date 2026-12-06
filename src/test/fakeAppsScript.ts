/** Loads the real Code.gs with `vm` and in-memory stand-ins for Apps Script. */
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

type Cell = string | number | Date

export class FakeSheet {
  rows: Cell[][] = []
  formulas = new Set<string>()
  formats = new Map<string, string>()
  hidden: number[] = []
  name: string
  /** Called before each change; throw from it to simulate a crash. */
  beforeWrite: () => void = () => {}
  /** Cells set without the plain-text format become formulas, as in Sheets. */
  ignoreTextFormat = false

  constructor(name: string) {
    this.name = name
  }

  getName() {
    return this.name
  }
  getLastRow() {
    return this.rows.length
  }
  setFrozenRows() {}
  hideColumns(column: number) {
    this.hidden.push(column)
  }
  deleteRow(row: number) {
    this.beforeWrite()
    this.rows.splice(row - 1, 1)
    this.formats.clear()
  }

  private set(row: number, column: number, value: Cell) {
    while (this.rows.length < row) this.rows.push([])
    const cell = `${row}:${column}`
    this.formulas.delete(cell)
    if (typeof value === 'string' && value.startsWith("'")) {
      value = value.slice(1)
    } else if (
      typeof value === 'string' &&
      /^[=+]/.test(value) &&
      (this.ignoreTextFormat || this.formats.get(cell) !== '@')
    ) {
      this.formulas.add(cell)
    }
    this.rows[row - 1][column - 1] = value
  }

  getRange(row: number, column: number, numRows = 1, numColumns = 1) {
    const read = (r: number, c: number): Cell => this.rows[r - 1]?.[c - 1] ?? ''
    const range = {
      getRow: () => row,
      getValue: () => (this.formulas.has(`${row}:${column}`) ? '#ERROR!' : read(row, column)),
      getFormula: () => (this.formulas.has(`${row}:${column}`) ? String(read(row, column)) : ''),
      getValues: () =>
        Array.from({ length: numRows }, (_, i) =>
          Array.from({ length: numColumns }, (_, j) => read(row + i, column + j)),
        ),
      setValue: (value: Cell) => {
        this.beforeWrite()
        this.set(row, column, value)
        return range
      },
      setValues: (values: Cell[][]) => {
        this.beforeWrite()
        values.forEach((line, i) => line.forEach((v, j) => this.set(row + i, column + j, v)))
        return range
      },
      setNumberFormat: (format: string) => {
        for (let r = row; r < row + numRows; r++) {
          for (let c = column; c < column + numColumns; c++) this.formats.set(`${r}:${c}`, format)
        }
        return range
      },
      createTextFinder: (text: string) => {
        const finder = {
          matchEntireCell: () => finder,
          matchCase: () => finder,
          findNext: () => {
            for (let r = row; r < row + numRows; r++) {
              if (String(read(r, column)) === text) return this.getRange(r, column)
            }
            return null
          },
        }
        return finder
      },
    }
    return range
  }
}

export function loadCodeGs(token: string | null = 'secret') {
  const sheets = new Map<string, FakeSheet>()
  const events: string[] = []
  const lock = {
    held: false,
    busy: false,
    waitLock() {
      if (this.busy) throw new Error('Lock timeout')
      this.held = true
      events.push('lock')
    },
    releaseLock() {
      this.held = false
      events.push('unlock')
    },
  }
  const book = {
    getSheetByName: (name: string) => {
      events.push(`${lock.held ? 'locked' : 'unlocked'} read ${name}`)
      return sheets.get(name) ?? null
    },
    getSheets: () => {
      events.push(`${lock.held ? 'locked' : 'unlocked'} read all`)
      return [...sheets.values()]
    },
    insertSheet: (name: string) => {
      const sheet = new FakeSheet(name)
      sheets.set(name, sheet)
      return sheet
    },
  }
  const context: Record<string, unknown> = {
    SpreadsheetApp: { getActiveSpreadsheet: () => book, flush: () => events.push('flush') },
    LockService: { getScriptLock: () => lock },
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => token }) },
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: (content: string) => ({
        getContent: () => content,
        setMimeType() {
          return this
        },
      }),
    },
    Utilities: { getUuid: () => 'uuid' },
    Logger: { log: (message: string) => events.push(`log ${message}`) },
    console: { error: () => {} },
  }
  const source = readFileSync(new URL('../../apps-script/Code.gs', import.meta.url), 'utf8')
  runInNewContext(source, context)

  const doPost = (body: unknown) =>
    JSON.parse(
      (context.doPost as (e: unknown) => { getContent(): string })({
        postData: { contents: typeof body === 'string' ? body : JSON.stringify(body) },
      }).getContent(),
    )

  return {
    context,
    sheets,
    events,
    lock,
    doPost,
    /** A deck's data rows, without the header. */
    rows: (deck = 'Collection') => sheets.get(deck)?.rows.slice(1) ?? [],
    logRows: () => sheets.get('Log')?.rows.slice(1) ?? [],
  }
}
