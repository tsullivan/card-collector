/**
 * Saves what **Export for Pages…** sends, as `<folder>/<game>.json`. Part of `npm run dev` only.
 * What's saved gets published, so only this app's own pages may send it.
 */
import { mkdir, rename, writeFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join, relative } from 'node:path'
import { GAME_IDS } from '../../src/games/ids.ts'

const MAX_BYTES = 64 * 1024 * 1024

export async function saveExport(
  request: { method?: string; path: string; origin?: string; host?: string; type?: string },
  body: () => Promise<string>,
  folder: string,
): Promise<{ status: number; file?: string; error?: string }> {
  if (request.method !== 'POST') return { status: 405, error: 'Send it with POST.' }
  if (!request.host || request.origin !== `http://${request.host}` || !request.type?.startsWith('application/json')) {
    return { status: 403, error: 'Only the app itself can export.' }
  }
  const id = GAME_IDS.find((game) => request.path === `/${game}`)
  if (!id) return { status: 404, error: 'No such game.' }
  let snapshot: { game?: unknown } | null
  const text = await body()
  try {
    snapshot = JSON.parse(text) as { game?: unknown } | null
  } catch {
    snapshot = null
  }
  if (snapshot?.game !== id) return { status: 400, error: 'That isn’t an export of this game.' }
  await mkdir(folder, { recursive: true })
  const file = join(folder, `${id}.json`)
  // Whole or not at all, so a stopped export can't leave half a file to publish.
  await writeFile(`${file}.new`, text)
  await rename(`${file}.new`, file)
  return { status: 200, file }
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length
    if (size > MAX_BYTES) throw new Error('The export is too big.')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}

/** Fake mode saves elsewhere, so pretend cards can't be published by mistake. */
export const exportFolder = (root: string, mode: string): string =>
  join(root, 'data-cache', mode === 'fake' ? 'pages-fake' : 'pages')

export function pagesExport(root: string, mode: string) {
  return {
    name: 'pages-export',
    configureServer(server: { middlewares: { use(path: string, handler: (req: IncomingMessage, res: ServerResponse) => void): void } }) {
      server.middlewares.use('/pages-export', (req, res) => {
        const { origin, host } = req.headers
        const request = { method: req.method, path: req.url ?? '', origin, host, type: req.headers['content-type'] }
        saveExport(request, () => readBody(req), exportFolder(root, mode))
          .catch((error: Error) => ({ status: 500, file: undefined, error: error.message }))
          .then(({ status, file, error }) => {
            res.statusCode = status
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify(file ? { file: relative(root, file) } : { error }))
          })
      })
    },
  }
}
