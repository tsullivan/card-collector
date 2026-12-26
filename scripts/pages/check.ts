/** Looks through a built Pages site for anything that mustn't be published. */
import { readdir, readFile } from 'node:fs/promises'
import { join, relative } from 'node:path'

const DECK_KEYS = ['name', 'description', 'rows']
const ROW_KEYS = [
  'row', 'key', 'name', 'kind', 'details', 'set', 'setName', 'collectorNumber', 'finish', 'condition',
  'language', 'quantity', 'priceUsd', 'cardId', 'cardUrl', 'imageUrl', 'extras',
]

/** Text that has no business on the site, and what it would mean. */
const FORBIDDEN: [RegExp, string][] = [
  [/\/dice-art\/[a-z]/i, 'a Dragon Dice icon’s address'],
  [/\/comics-api\/cover/i, 'a comic cover’s address'],
  [/AIza[\w-]{30,}|\.apps\.googleusercontent\.com/, 'a Google key or client ID'],
  [/(sheets|www)\.googleapis\.com|accounts\.google\.com|docs\.google\.com\/spreadsheets/, 'Google sign-in, saving code or a sheet’s address'],
  [/[\w.+-]+@(gmail|googlemail|icloud|me|outlook|hotmail|yahoo)\.com/i, 'an email address'],
]

async function filesIn(folder: string): Promise<string[]> {
  const entries = await readdir(folder, { withFileTypes: true, recursive: true })
  return entries.filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name))
}

/** `secrets` are this Mac's own values, such as sheet IDs. Problems name them only by label. */
export async function problemsIn(
  folder: string,
  secrets: { label: string; value: string }[],
  icons: ReadonlySet<string>,
): Promise<string[]> {
  const problems: string[] = []
  for (const path of await filesIn(folder)) {
    const file = relative(folder, path)
    if (icons.has(path.split('/').at(-1)!)) problems.push(`${file} is a Dragon Dice icon`)
    const text = await readFile(path, 'utf8')
    for (const [pattern, what] of FORBIDDEN) if (pattern.test(text)) problems.push(`${file} has ${what}`)
    for (const { label, value } of secrets) if (text.includes(value)) problems.push(`${file} has ${label}`)
    if (!/^data\/.*\.json$/.test(file)) continue
    const { decks } = JSON.parse(text) as { decks: Record<string, unknown>[] }
    const extra = new Set<string>()
    for (const deck of decks) {
      for (const key of Object.keys(deck)) if (!DECK_KEYS.includes(key)) extra.add(key)
      for (const row of deck.rows as Record<string, unknown>[]) {
        for (const key of Object.keys(row)) if (!ROW_KEYS.includes(key)) extra.add(key)
        for (const key of Object.keys((row.extras as object | undefined) ?? {})) if (/^notes?$/i.test(key)) extra.add(key)
      }
    }
    if (extra.size) problems.push(`${file} has private fields: ${[...extra].join(', ')}`)
  }
  return problems
}
