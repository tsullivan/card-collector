/**
 * An in-memory stand-in for the parts of the Google Sheets API that the app uses:
 * spreadsheet info, values:batchGet, batchUpdate and create. Like Google, a batch
 * is applied all or nothing, and a request with a bad token gets 401.
 */
type Cell = string | number | null

interface Tab {
  sheetId: number
  title: string
  rows: Cell[][]
  frozen: number
  hidden: number[]
  /** The number format given with each cell, by "row:column" (0-based). */
  formats: Record<string, string>
  /** The number format's pattern, by "row:column", where one was given. */
  patterns: Record<string, string>
  /** Cell notes, by "row:column" (0-based). */
  notes: Record<string, string>
  /** The grid's width. Google makes a tab 26 wide, and refuses a write past it. */
  columns: number
}

interface Book {
  id: string
  title: string
  timeZone: string
  tabs: Tab[]
  nextId: number
}

export interface Recorded {
  method: string
  url: URL
  body: Record<string, unknown> | null
}

const BASE = 'https://sheets.googleapis.com/v4/spreadsheets'

const letters = (text: string) => [...text].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1

export class RequestError extends Error {
  status: number
  reason: string
  constructor(status: number, message: string, reason = '') {
    super(message)
    this.status = status
    this.reason = reason
  }
}

export class FakeSheetsApi {
  books = new Map<string, Book>()
  token = 'good-token'
  requests: Recorded[] = []
  /** Statuses to answer the next requests with, before doing anything. */
  failNext: number[] = []
  /** After the next batch is applied, throw instead of replying. */
  loseNextBatchReply = false
  /** Runs just before the next batch is applied, like an edit made meanwhile. */
  beforeNextBatch: (() => void) | null = null
  private counter = 0

  addBook(id: string, title = 'Test sheet', tabs: string[] = ['Collection', 'Log'], timeZone = 'America/Phoenix'): Book {
    const book: Book = { id, title, timeZone, tabs: [], nextId: 1 }
    this.books.set(id, book)
    for (const name of tabs) this.addTab(book, name)
    return book
  }

  private addTab(book: Book, title: string, columns = 26): Tab {
    if (book.tabs.some((t) => t.title.toLowerCase() === title.toLowerCase())) {
      throw new RequestError(400, `A sheet with the name "${title}" already exists.`)
    }
    const tab: Tab = { sheetId: book.nextId++, title, rows: [], frozen: 0, hidden: [], formats: {}, patterns: {}, notes: {}, columns }
    book.tabs.push(tab)
    return tab
  }

  tab(bookId: string, title: string): Tab | undefined {
    return this.books.get(bookId)?.tabs.find((t) => t.title === title)
  }
  rows(bookId: string, title = 'Collection'): Cell[][] {
    return (this.tab(bookId, title)?.rows ?? []).slice(1).filter((r) => r.some((c) => c !== null && c !== ''))
  }
  /** The note on a tab's first cell. */
  note(bookId: string, title: string): string | undefined {
    return this.tab(bookId, title)?.notes['0:0']
  }
  logRows(bookId: string): Cell[][] {
    return this.rows(bookId, 'Log')
  }
  /** Writes rows straight in, e.g. a header or old data. */
  put(bookId: string, title: string, rows: Cell[][]): void {
    this.tab(bookId, title)!.rows = rows
  }
  count(method: string, path: RegExp): number {
    return this.requests.filter((r) => r.method === method && path.test(r.url.pathname)).length
  }

  fetch: typeof fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    const method = init?.method ?? 'GET'
    const body = init?.body ? (JSON.parse(init.body as string) as Record<string, unknown>) : null
    this.requests.push({ method, url, body })
    const headers = (init?.headers ?? {}) as Record<string, string>
    const reply = (status: number, json: unknown) => new Response(JSON.stringify(json), { status })
    const forced = this.failNext.shift()
    if (forced !== undefined) return reply(forced, { error: { code: forced, message: `Forced ${forced}` } })
    if (headers.Authorization !== `Bearer ${this.token}`) {
      return reply(401, { error: { code: 401, message: 'Invalid Credentials' } })
    }
    try {
      const path = url.href.slice(BASE.length).split('?')[0]
      if (method === 'POST' && path === '') return reply(200, this.create(body!))
      const batch = /^\/([^/:]+):batchUpdate$/.exec(path)
      const values = /^\/([^/]+)\/values:batchGet$/.exec(path)
      const info = /^\/([^/]+)$/.exec(path)
      if (method === 'POST' && batch) {
        const meanwhile = this.beforeNextBatch
        this.beforeNextBatch = null
        meanwhile?.()
        const json = this.batchUpdate(this.book(decodeURIComponent(batch[1])), body!)
        if (this.loseNextBatchReply) {
          this.loseNextBatchReply = false
          throw new TypeError('Lost reply')
        }
        return reply(200, json)
      }
      if (method === 'GET' && values) {
        return reply(200, this.batchGet(this.book(decodeURIComponent(values[1])), url.searchParams))
      }
      if (method === 'GET' && info) {
        const book = this.book(decodeURIComponent(info[1]))
        const range = url.searchParams.get('ranges')
        return reply(200, range ? this.firstNote(book, range) : this.info(book))
      }
      return reply(404, { error: { code: 404, message: 'Not found' } })
    } catch (error) {
      if (error instanceof RequestError) {
        return reply(error.status, {
          error: { code: error.status, message: error.message, errors: [{ reason: error.reason }] },
        })
      }
      throw error
    }
  }

  private book(id: string): Book {
    const book = this.books.get(id)
    if (!book) throw new RequestError(404, 'Requested entity was not found.')
    return book
  }

  private create(body: Record<string, unknown>) {
    const id = `new-${++this.counter}`
    const props = body.properties as { title: string }
    const book = this.addBook(id, props.title, [])
    for (const sheet of (body.sheets ?? []) as { properties: { title: string; gridProperties?: { frozenRowCount?: number; columnCount?: number } } }[]) {
      const tab = this.addTab(book, sheet.properties.title, (sheet.properties.gridProperties as { columnCount?: number } | undefined)?.columnCount)
      tab.frozen = sheet.properties.gridProperties?.frozenRowCount ?? 0
    }
    return { spreadsheetId: id, properties: { title: props.title } }
  }

  private info(book: Book) {
    return {
      properties: { title: book.title, timeZone: book.timeZone },
      sheets: book.tabs.map((t) => ({ properties: { sheetId: t.sheetId, title: t.title, gridProperties: { columnCount: t.columns } } })),
    }
  }

  /** The note on an `A1` range's cell. Like Google, leaves out what isn't there. */
  private firstNote(book: Book, range: string) {
    const match = /^'((?:[^']|'')+)'!A1$/.exec(range)
    const title = match?.[1].replace(/''/g, "'")
    const tab = book.tabs.find((t) => t.title === title)
    if (!tab) throw new RequestError(400, `Unable to parse range: ${range}`)
    const note = tab.notes['0:0']
    return { sheets: [{ data: [note ? { rowData: [{ values: [{ note }] }] } : {}] }] }
  }

  private batchGet(book: Book, params: URLSearchParams) {
    const major = params.get('majorDimension') ?? 'ROWS'
    const valueRanges = params.getAll('ranges').map((range) => {
      const match = /^(?:'((?:[^']|'')+)'|([^!]+))!([A-Z]+)(\d*)(?::([A-Z]+)(\d*))?$/.exec(range)
      if (!match) throw new RequestError(400, `Unable to parse range: ${range}`)
      const title = (match[1] ?? match[2]).replace(/''/g, "'")
      const tab = book.tabs.find((t) => t.title === title)
      if (!tab) throw new RequestError(400, `Unable to parse range: ${range}`)
      const c1 = letters(match[3])
      const c2 = match[5] ? letters(match[5]) : c1
      const r1 = match[4] ? Number(match[4]) - 1 : 0
      // `A1` is one row; `A1:Q` and `J:J` run to the last row, as at Google.
      const r2 = match[6] ? Number(match[6]) - 1 : match[4] && !match[5] ? r1 : tab.rows.length - 1
      const empty = (c: Cell | undefined) => c === undefined || c === null || c === ''
      const trim = (list: (Cell | undefined)[]) => {
        const out = list.map((c) => (empty(c) ? '' : c)) as Cell[]
        while (out.length && out[out.length - 1] === '') out.pop()
        return out
      }
      let values: Cell[][]
      if (major === 'COLUMNS') {
        values = []
        for (let c = c1; c <= c2; c++) {
          const column: (Cell | undefined)[] = []
          for (let r = r1; r <= r2; r++) column.push(tab.rows[r]?.[c])
          values.push(trim(column))
        }
      } else {
        values = []
        for (let r = r1; r <= r2; r++) {
          const row: (Cell | undefined)[] = []
          for (let c = c1; c <= c2; c++) row.push(tab.rows[r]?.[c])
          values.push(trim(row))
        }
      }
      while (values.length && values[values.length - 1].length === 0) values.pop()
      return values.length ? { range, majorDimension: major, values } : { range, majorDimension: major }
    })
    return { valueRanges }
  }

  private batchUpdate(book: Book, body: Record<string, unknown>) {
    const before = structuredClone(book)
    try {
      const replies = (body.requests as Record<string, any>[]).map((request) => this.apply(book, request))
      return { spreadsheetId: book.id, replies }
    } catch (error) {
      // All or nothing.
      Object.assign(book, before)
      throw error
    }
  }

  private tabById(book: Book, sheetId: number): Tab {
    const tab = book.tabs.find((t) => t.sheetId === sheetId)
    if (!tab) throw new RequestError(400, `Invalid requests: No grid with id: ${sheetId}`)
    return tab
  }

  private write(tab: Tab, row: number, column: number, cell: Record<string, any>) {
    if (column >= tab.columns) {
      throw new RequestError(400, `Range (${tab.title}) exceeds grid limits. Max columns: ${tab.columns}`)
    }
    while (tab.rows.length <= row) tab.rows.push([])
    const cells = tab.rows[row]
    while (cells.length <= column) cells.push(null)
    const entered = cell.userEnteredValue as { stringValue?: string; numberValue?: number } | undefined
    cells[column] = entered?.stringValue ?? entered?.numberValue ?? null
    const format = cell.userEnteredFormat?.numberFormat
    if (format?.type) tab.formats[`${row}:${column}`] = format.type
    if (format?.pattern) tab.patterns[`${row}:${column}`] = format.pattern
  }

  private apply(book: Book, request: Record<string, any>): Record<string, unknown> {
    if (request.addSheet) {
      const tab = this.addTab(book, request.addSheet.properties.title, request.addSheet.properties.gridProperties?.columnCount)
      return { addSheet: { properties: { sheetId: tab.sheetId, title: tab.title, gridProperties: { columnCount: tab.columns } } } }
    }
    if (request.updateCells) {
      const { range, rows, fields } = request.updateCells
      const tab = this.tabById(book, range.sheetId)
      if (fields === 'note') {
        const key = `${range.startRowIndex}:${range.startColumnIndex}`
        const note = rows[0].values[0].note as string | undefined
        if (note) tab.notes[key] = note
        else delete tab.notes[key]
        return {}
      }
      rows.forEach((row: { values: Record<string, any>[] }, r: number) =>
        row.values.forEach((cell, c) => this.write(tab, range.startRowIndex + r, range.startColumnIndex + c, cell)),
      )
      return {}
    }
    if (request.appendCells) {
      const { sheetId, rows } = request.appendCells
      const tab = this.tabById(book, sheetId)
      let last = tab.rows.length
      while (last > 0 && tab.rows[last - 1].every((c) => c === null || c === '')) last--
      rows.forEach((row: { values: Record<string, any>[] }, r: number) =>
        row.values.forEach((cell, c) => this.write(tab, last + r, c, cell)),
      )
      return {}
    }
    if (request.appendDimension) {
      const { sheetId, dimension, length } = request.appendDimension
      if (dimension === 'COLUMNS') this.tabById(book, sheetId).columns += length
      return {}
    }
    if (request.deleteDimension) {
      const { range } = request.deleteDimension
      const tab = this.tabById(book, range.sheetId)
      tab.rows.splice(range.startIndex, range.endIndex - range.startIndex)
      return {}
    }
    if (request.updateSheetProperties) {
      const { properties } = request.updateSheetProperties
      this.tabById(book, properties.sheetId).frozen = properties.gridProperties.frozenRowCount
      return {}
    }
    if (request.updateDimensionProperties) {
      const { range } = request.updateDimensionProperties
      this.tabById(book, range.sheetId).hidden.push(range.startIndex)
      return {}
    }
    throw new RequestError(400, `Unsupported request: ${Object.keys(request)[0]}`)
  }
}
