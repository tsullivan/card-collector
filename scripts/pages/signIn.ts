/**
 * Asks, in the browser, which sheets to publish and for a Google sign-in. It's a small page at the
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

export interface Choice {
  token: string
  /** The sheets to publish, any number for each game. A game with none is left off the site. */
  sheets: { game: GameId; id: string; name: string }[]
}

const TITLES: Record<GameId, string> = { mtg: 'Magic', pokemon: 'Pokémon', comics: 'Comics', dragondice: 'Dragon Dice' }

/** Runs in the browser. Sheet names go in as text, never as HTML. */
const PAGE_SCRIPT = `
const form = document.querySelector('form'), say = document.querySelector('#say'), button = document.querySelector('button')
const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback } catch { return fallback } }
const last = read('pages.sheets', {})
let found = 0
for (const [game, title] of setup.games) {
  const sheets = read(game + '-typeahead.sheets', []).filter((s) => s && typeof s.id === 'string' && typeof s.name === 'string')
  found += sheets.length
  const wanted = Array.isArray(last[game]) ? last[game] : [localStorage.getItem(game + '-typeahead.sheet')]
  const set = document.createElement('fieldset'), legend = document.createElement('legend')
  legend.append(title)
  set.append(legend)
  for (const s of sheets) {
    const label = document.createElement('label'), box = document.createElement('input')
    box.type = 'checkbox'
    box.name = game
    box.value = s.id
    box.checked = wanted.includes(s.id)
    box.sheetName = s.name
    label.append(box, s.account ? s.name + ' (' + s.account + ')' : s.name)
    set.append(label)
  }
  if (!sheets.length) set.append('No sheets used in this browser')
  document.querySelector('#games').append(set)
}
if (!found) say.textContent = 'This browser has no sheets from the app. Copy this page’s address into the browser where you use the app.'
// The sheet's own name, without the account shown beside it: it may be on the site.
const chosen = () => [...form.querySelectorAll('input:checked')].map((box) => ({ game: box.name, id: box.value, name: box.sheetName }))
const fail = (message) => { say.textContent = message; button.disabled = false }
let client
const script = document.createElement('script')
script.src = 'https://accounts.google.com/gsi/client'
script.onerror = () => fail('Google sign-in didn’t load. Check your connection, then reload.')
script.onload = () => {
  client = google.accounts.oauth2.initTokenClient({
    client_id: setup.clientId,
    scope: setup.scope,
    error_callback: (e) => fail(e.type === 'popup_failed_to_open' ? 'Your browser blocked the sign-in window. Allow pop-ups for this page and try again.' : 'The sign-in didn’t finish. Try again.'),
    callback: async (r) => {
      if (r.error || !r.access_token) return fail(r.error_description || 'The sign-in didn’t finish. Try again.')
      if (!(r.scope || '').split(' ').includes(setup.drive)) return fail('Leave the box for Google Drive files ticked, then try again.')
      const sheets = chosen()
      localStorage.setItem('pages.sheets', JSON.stringify(Object.fromEntries(setup.games.map(([game]) => [game, sheets.filter((s) => s.game === game).map((s) => s.id)]))))
      const reply = await fetch(location.pathname, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: r.access_token, sheets }) }).catch(() => null)
      if (!reply?.ok) return fail('The command didn’t answer. Run it again.')
      form.hidden = true
      say.textContent = 'Signed in. You can close this tab and go back to the terminal.'
    },
  })
  button.disabled = !found
}
document.head.append(script)
form.onsubmit = (event) => {
  event.preventDefault()
  if (!chosen().length) return fail('Choose at least one sheet.')
  button.disabled = true
  say.textContent = 'Waiting for Google…'
  client.requestAccessToken({ prompt: '' })
}
`

export function signInPage(clientId: string, publishing: boolean): string {
  const setup = { clientId, drive: DRIVE, scope: `${DRIVE} openid email`, games: GAME_IDS.map((id) => [id, TITLES[id]]) }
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
  button:disabled { background: #64748b; border-color: #64748b; cursor: not-allowed }
  :focus-visible { outline: 4px solid #818cf8; outline-offset: 2px }
</style>
<h1>Publish the public site</h1>
<form>
  <p>Every deck in the sheets you choose ${publishing ? 'becomes public' : 'is read for the site'}, with its description. Notes and dates added are left out. Tick as many sheets as you like. A game with none ticked is left off the site.</p>
  <div id="games"></div>
  <button disabled>Sign in with Google and ${publishing ? 'publish' : 'build'}</button>
</form>
<p id="say" role="status"></p>
<script>const setup = ${JSON.stringify(setup).replace(/</g, '\\u003c')}
${PAGE_SCRIPT}</script>
</html>`
}

/** What the page sent, or null if it isn't what the page sends. */
export function readChoice(text: string): Choice | null {
  let value: Partial<Choice> | null
  try {
    value = JSON.parse(text) as Partial<Choice> | null
  } catch {
    return null
  }
  const { token, sheets } = value ?? {}
  if (typeof token !== 'string' || !token || !Array.isArray(sheets) || !sheets.length) return null
  const seen = new Set<string>()
  for (const sheet of sheets) {
    if (!sheet || !GAME_IDS.includes(sheet.game)) return null
    if (typeof sheet.id !== 'string' || !sheet.id || typeof sheet.name !== 'string') return null
    if (seen.has(`${sheet.game} ${sheet.id}`)) return null
    seen.add(`${sheet.game} ${sheet.id}`)
  }
  return { token, sheets }
}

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
  options: { clientId: string; publishing: boolean; show: (address: string) => void; port?: number },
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
      void bodyOf(req).then((text) => {
        const choice = readChoice(text)
        if (!choice) return end(400)
        res.on('finish', () => {
          server.close()
          server.closeAllConnections()
          resolve(choice)
        })
        end(200)
      })
    })
    server.on('error', (error: NodeJS.ErrnoException) =>
      reject(error.code === 'EADDRINUSE' ? new Error(`Port ${port} is in use. Stop npm run dev, then run this again.`) : error),
    )
    server.listen(port, 'localhost', () => options.show(origin + path))
  })
}
