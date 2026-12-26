/**
 * Asks, in the browser, for a Google sign-in and which sheets and decks to publish. It's a small page at the
 * app's own address, `http://localhost:5173`, for two reasons: Google accepts sign-ins only from
 * there, and the browser keeps the list of sheets chosen in the app there.
 *
 * The token goes from that page to this process and is never saved.
 */
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import type { IncomingMessage } from 'node:http'
import { GAME_IDS } from '../../src/games/ids.ts'
import type { GameId } from '../../src/games/ids.ts'

export const PORT = 5173
const DRIVE = 'https://www.googleapis.com/auth/drive.file'

export interface Sheet {
  game: GameId
  id: string
  name: string
}

export interface Choice {
  token: string
  /** The sheets to publish, any number for each game. A game with none is left off the site. */
  sheets: (Sheet & { decks: string[] })[]
}

export type DeckNames = (token: string, sheets: Sheet[]) => Promise<string[][]>

const TITLES: Record<GameId, string> = { mtg: 'Magic', pokemon: 'Pokémon', comics: 'Comics', dragondice: 'Dragon Dice' }

/** Runs in the browser. Sheet names go in as text, never as HTML. */
const PAGE_SCRIPT = `
const $ = (id) => document.getElementById(id)
const say = $('say')
const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback } catch { return fallback } }
const titles = Object.fromEntries(setup.games)
const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's')

/** A box with a title, and a checkbox for each choice. */
function group(where, title, choices, none) {
  const set = document.createElement('fieldset'), legend = document.createElement('legend')
  legend.append(title)
  set.append(legend)
  for (const { text, checked, value } of choices) {
    const label = document.createElement('label'), box = document.createElement('input')
    box.type = 'checkbox'
    box.checked = checked
    box.choice = value
    label.append(box, text)
    set.append(label)
  }
  if (!choices.length) set.append(none)
  where.append(set)
}
const ticked = (where) => [...where.querySelectorAll('input:checked')].map((box) => box.choice)

// Step 1: the sheets. The browser has the ones used in the app.
const lastSheets = read('pages.sheets', {})
let found = 0
for (const [game, title] of setup.games) {
  const sheets = read(game + '-typeahead.sheets', []).filter((s) => s && typeof s.id === 'string' && typeof s.name === 'string')
  found += sheets.length
  const wanted = Array.isArray(lastSheets[game]) ? lastSheets[game] : [localStorage.getItem(game + '-typeahead.sheet')]
  group($('sheet-list'), title, sheets.map((s) => ({
    text: s.account ? s.name + ' (' + s.account + ')' : s.name,
    checked: wanted.includes(s.id),
    // The sheet's own name, without the account: it may be on the site.
    value: { game, id: s.id, name: s.name },
  })), 'No sheets used in this browser')
}
if (!found) say.textContent = 'This browser has no sheets from the app. Copy this page’s address into the browser where you use the app.'

const fail = (message) => { say.textContent = message; $('sign-in').disabled = false; $('publish').disabled = false }
const send = async (what) => {
  const reply = await fetch(location.pathname, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(what) }).catch(() => null)
  if (!reply) throw new Error('The command didn’t answer. Run it again.')
  const body = await reply.json().catch(() => ({}))
  if (!reply.ok) throw new Error(body.error || 'The command didn’t understand. Run it again.')
  return body
}

let token, client
const script = document.createElement('script')
script.src = 'https://accounts.google.com/gsi/client'
script.onerror = () => fail('Google sign-in didn’t load. Check your connection, then reload.')
script.onload = () => {
  client = google.accounts.oauth2.initTokenClient({
    client_id: setup.clientId,
    scope: setup.scope,
    error_callback: (e) => fail(e.type === 'popup_failed_to_open' ? 'Your browser blocked the sign-in window. Allow pop-ups for this page and try again.' : 'The sign-in didn’t finish. Try again.'),
    callback: (r) => {
      if (r.error || !r.access_token) return fail(r.error_description || 'The sign-in didn’t finish. Try again.')
      if (!(r.scope || '').split(' ').includes(setup.drive)) return fail('Leave the box for Google Drive files ticked, then try again.')
      token = r.access_token
      void showDecks().catch((error) => fail(error.message))
    },
  })
  $('sign-in').disabled = !found
}
document.head.append(script)

$('sheets').onsubmit = (event) => {
  event.preventDefault()
  if (!ticked($('sheets')).length) return fail('Tick at least one sheet.')
  $('sign-in').disabled = true
  say.textContent = 'Waiting for Google…'
  client.requestAccessToken({ prompt: '' })
}

// Step 2: the decks in those sheets.
let listed = []
async function showDecks() {
  const sheets = ticked($('sheets'))
  say.textContent = 'Reading the lists of decks…'
  const { decks } = await send({ token, sheets })
  localStorage.setItem('pages.sheets', JSON.stringify(Object.fromEntries(setup.games.map(([game]) => [game, sheets.filter((s) => s.game === game).map((s) => s.id)]))))
  listed = sheets.map((sheet, i) => ({ ...sheet, names: decks[i] }))
  const last = read('pages.decks', {})
  $('deck-list').replaceChildren()
  for (const sheet of listed) {
    const before = last[sheet.id]
    group($('deck-list'), titles[sheet.game] + ': ' + sheet.name, sheet.names.map((name) => {
      const isNew = before && !(name in before)
      return {
        text: isNew ? name + ' (new)' : name,
        // Everything at first, except what's plainly not for show.
        checked: before && name in before ? before[name] : name.toLowerCase() !== 'trash',
        value: { id: sheet.id, game: sheet.game, name },
      }
    }), 'No decks')
  }
  $('sheets').hidden = true
  $('decks').hidden = false
  say.textContent = ''
  count()
  $('decks-title').focus()
}
function count() {
  const n = ticked($('decks')).length
  $('publish').textContent = setup.verb + ' ' + plural(n, 'deck')
  $('publish').disabled = !n
}
$('decks').onchange = count
$('back').onclick = () => {
  $('decks').hidden = true
  $('sheets').hidden = false
  $('sign-in').disabled = false
  say.textContent = ''
}
$('decks').onsubmit = async (event) => {
  event.preventDefault()
  $('publish').disabled = true
  const picks = ticked($('decks'))
  const has = (sheet, name) => picks.some((p) => p.id === sheet.id && p.game === sheet.game && p.name === name)
  const last = read('pages.decks', {})
  for (const sheet of listed) last[sheet.id] = Object.fromEntries(sheet.names.map((name) => [name, has(sheet, name)]))
  localStorage.setItem('pages.decks', JSON.stringify(last))
  const sheets = listed
    .map(({ names, ...sheet }) => ({ ...sheet, decks: names.filter((name) => has(sheet, name)) }))
    .filter((sheet) => sheet.decks.length)
  try {
    await send({ token, sheets })
    $('decks').hidden = true
    say.textContent = 'You can close this tab and go back to the terminal.'
  } catch (error) {
    fail(error.message)
  }
}
`

export function signInPage(clientId: string, publishing: boolean): string {
  const verb = publishing ? 'Publish' : 'Build with'
  const setup = { clientId, verb, drive: DRIVE, scope: `${DRIVE} openid email`, games: GAME_IDS.map((id) => [id, TITLES[id]]) }
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Publish the public site</title>
<style>
  :root { color-scheme: light dark }
  body { font: 1.25rem/1.5 system-ui, sans-serif; max-width: 38rem; margin: 3rem auto; padding: 0 1rem }
  fieldset { margin: 1rem 0; padding: .25rem 1rem .5rem; border: 2px solid #64748b; border-radius: .5rem }
  legend { font-weight: 700; padding: 0 .5rem }
  label { display: flex; gap: .75rem; align-items: center; padding: .4rem 0; cursor: pointer }
  input { width: 1.5rem; height: 1.5rem; flex: none; accent-color: #4338ca }
  button { font: inherit; padding: .5rem .75rem; border-radius: .5rem; border: 2px solid #64748b; width: 100% }
  button { background: #4338ca; color: #fff; border-color: #4338ca; font-weight: 600; margin-top: 1rem; cursor: pointer }
  button.plain { background: transparent; color: inherit; border-color: #64748b }
  [hidden] { display: none !important }
  h2:focus { outline: none }
  button:disabled { background: #64748b; border-color: #64748b; cursor: not-allowed }
  :focus-visible { outline: 4px solid #818cf8; outline-offset: 2px }
</style>
<h1>Publish the public site</h1>
<form id="sheets">
  <p>Tick the sheets to choose decks from. You pick the decks after you sign in.</p>
  <div id="sheet-list"></div>
  <button id="sign-in" disabled>Sign in with Google</button>
</form>
<form id="decks" hidden>
  <h2 id="decks-title" tabindex="-1">Which decks?</h2>
  <p>The decks you tick ${publishing ? 'become public' : 'go in the site'}, with their descriptions. Notes and dates added are left out.</p>
  <div id="deck-list"></div>
  <button id="publish"></button>
  <button id="back" type="button" class="plain">Back to sheets</button>
</form>
<p id="say" role="status"></p>
<script>const setup = ${JSON.stringify(setup).replace(/</g, '\\u003c')}
${PAGE_SCRIPT}</script>
</html>`
}

const isName = (value: unknown): value is string => typeof value === 'string' && value !== ''

/**
 * What the page sent, or null if it isn't what the page sends. First come sheets without decks, to
 * ask what's in them, and then the sheets with the decks chosen.
 */
export function readChoice(text: string): { token: string; sheets: (Sheet & { decks?: string[] })[] } | null {
  let value: { token?: unknown; sheets?: unknown } | null
  try {
    value = JSON.parse(text) as typeof value
  } catch {
    return null
  }
  const { token, sheets } = value ?? {}
  if (!isName(token) || !Array.isArray(sheets) || !sheets.length) return null
  const seen = new Set<string>()
  const read: (Sheet & { decks?: string[] })[] = []
  for (const sheet of sheets as Partial<Sheet & { decks: unknown }>[]) {
    if (!sheet || !GAME_IDS.includes(sheet.game!) || !isName(sheet.id) || !isName(sheet.name)) return null
    if (seen.has(`${sheet.game} ${sheet.id}`)) return null
    seen.add(`${sheet.game} ${sheet.id}`)
    const { game, id, name, decks } = sheet
    if (decks !== undefined && !(Array.isArray(decks) && decks.length && decks.every(isName))) return null
    read.push({ game: game!, id, name, ...(decks ? { decks: decks as string[] } : {}) })
  }
  return { token, sheets: read }
}

/** Every sheet has its decks, so this is the final choice. */
const isFinal = (choice: { token: string; sheets: (Sheet & { decks?: string[] })[] }): choice is Choice =>
  choice.sheets.every((sheet) => sheet.decks)

async function bodyOf(req: IncomingMessage): Promise<string> {
  let text = ''
  for await (const chunk of req as AsyncIterable<Buffer>) {
    text += chunk.toString('utf8')
    if (text.length > 100_000) return ''
  }
  return text
}

/** Serves the page until it's answered. `show` is given its address, to open. */
export function askForSheets(
  options: { clientId: string; publishing: boolean; listDecks: DeckNames; show: (address: string) => void; port?: number },
): Promise<Choice> {
  const page = signInPage(options.clientId, options.publishing)
  // Only the page this process opened knows the path, so nothing else can answer for it.
  const path = `/publish-${randomBytes(16).toString('hex')}`
  const port = options.port ?? PORT
  const origin = `http://localhost:${port}`
  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      const end = (status: number, body = '') => {
        res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'origin' })
        res.end(body)
      }
      if (req.url !== path || req.headers.host !== `localhost:${port}`) return end(404)
      if (req.method === 'GET') return end(200, page)
      if (req.method !== 'POST' || req.headers.origin !== origin) return end(403)
      void bodyOf(req).then(async (text) => {
        const choice = readChoice(text)
        if (!choice) return end(400, '{}')
        if (!isFinal(choice)) {
          try {
            return end(200, JSON.stringify({ decks: await options.listDecks(choice.token, choice.sheets) }))
          } catch (error) {
            return end(502, JSON.stringify({ error: (error as Error).message }))
          }
        }
        res.on('finish', () => {
          server.close()
          server.closeAllConnections()
          resolve(choice)
        })
        end(200, '{}')
      })
    })
    server.on('error', (error: NodeJS.ErrnoException) =>
      reject(error.code === 'EADDRINUSE' ? new Error(`Port ${port} is in use. Stop npm run dev, then run this again.`) : error),
    )
    server.listen(port, 'localhost', () => options.show(origin + path))
  })
}
