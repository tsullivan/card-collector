/**
 * Reads one game's sheets into a snapshot, with the app's own code for reading sheets. That code is
 * written for the browser, so Vite loads it here, and requests for the dev server's own addresses
 * (the card index and the comics helper) are answered from this Mac's files.
 */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createServer } from 'vite'
import type { ViteDevServer } from 'vite'
import { createSliceService } from '../../src/games/comics/server.ts'
import type { GameId } from '../../src/games/ids.ts'

/** As much of a snapshot as this side looks at. */
export interface ReadSnapshot {
  game: string
  decks: { name: string; rows: { quantity: number }[] }[]
}

export interface ReadOptions {
  root: string
  game: GameId
  /** Null reads the pretend sheet that `npm run dev:fake` shows. */
  from: { token: string; sheets: { id: string; name: string; decks: string[] }[] } | null
  /** `GCD_DATABASE`, if it's set. */
  env: Record<string, string>
  onProgress: (message: string) => void
}

/** Answers what the dev server would. */
function localFetch(root: string, env: Record<string, string>, outside: typeof fetch): typeof fetch {
  const comics = createSliceService(env)
  return async (input, init) => {
    if (typeof input !== 'string' || !input.startsWith('/')) return outside(input, init)
    const url = new URL(input, 'http://local')
    const index = /^\/data\/([a-z]+)\/index\.json$/.exec(url.pathname)
    if (index) return new Response(await readFile(join(root, 'public/data', index[1]!, 'index.json')))
    const details = /^\/comics-api\/details\/(\d+)$/.exec(url.pathname)
    const reply = details
      ? await comics.details(details[1]!)
      : url.pathname === '/comics-api/series'
        ? await comics.byCodes((url.searchParams.get('codes') ?? '').split(',').filter(Boolean))
        : ({ status: 404, error: 'No such address.' } as const)
    return Response.json(reply.status === 200 ? reply.slice : { error: reply.error }, { status: reply.status })
  }
}

/** Runs something with the app's code loaded as one game. */
async function withGame<T>(root: string, game: GameId, run: (load: ViteDevServer['ssrLoadModule']) => Promise<T>): Promise<T> {
  // A server of its own for each game, as shared code reads the game when it's first loaded.
  const vite = await createServer({
    root,
    configFile: false,
    envDir: false,
    appType: 'custom',
    logLevel: 'error',
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  })
  try {
    const { setGame } = await vite.ssrLoadModule('/src/games/current.ts')
    const { loadGame } = await vite.ssrLoadModule('/src/games/registry.ts')
    setGame(await loadGame(game))
    return await run((url) => vite.ssrLoadModule(url))
  } finally {
    await vite.close()
  }
}

/** The names of the decks in each sheet, in the order given. */
export function listDecksOf(
  root: string,
  token: string,
  sheets: { game: GameId; id: string; name: string }[],
): Promise<string[][]> {
  return Promise.all(
    sheets.map((sheet) =>
      withGame(root, sheet.game, async (load) => {
        const { createSheetsApi } = await load('/src/lib/google/sheetsApi.ts')
        const { namesOfDecks } = await load('/src/pages/collectSnapshot.ts')
        const { listDecks } = createSheetsApi({ getToken: () => token })
        return (await namesOfDecks(sheet, { listDecks, onProgress: (message: string) => console.log(message) })) as string[]
      }),
    ),
  )
}

export async function readSheets({ root, game, from, env, onProgress }: ReadOptions): Promise<ReadSnapshot> {
  const outside = globalThis.fetch
  globalThis.fetch = localFetch(root, env, outside)
  let signOut = () => {}
  try {
    return await withGame(root, game, async (load) => {
      const { loadCardData } = await load('/src/lib/data/load.ts')
      const { collectSnapshot } = await load('/src/pages/collectSnapshot.ts')
      let api: Record<string, unknown>
      let sheets: { id: string; name: string; decks?: string[] }[] = [{ id: 'fake-tim', name: 'Pretend sheet' }]
      if (from) {
        const { createSheetsApi } = await load('/src/lib/google/sheetsApi.ts')
        api = createSheetsApi({ getToken: () => from.token })
        sheets = from.sheets
      } else {
        const { createFakeSession } = await load('/src/dev/fakeSession.ts')
        const session = createFakeSession('?fake=signedin')
        while (!session.auth.getToken()) await new Promise((done) => setTimeout(done, 50))
        api = session.api
        // Its hour-long timer would keep this process running.
        signOut = () => session.auth.signOut()
      }
      return (await collectSnapshot({
        sheets,
        data: await loadCardData(),
        listDecks: api.listDecks,
        readDeck: api.readDeck,
        descriptions: api.descriptions,
        onProgress,
      })) as ReadSnapshot
    })
  } finally {
    signOut()
    globalThis.fetch = outside
  }
}
