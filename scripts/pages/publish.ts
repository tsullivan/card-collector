/**
 * Reads the sheets, builds the public, read-only site from them, checks it, and puts it on the
 * `gh-pages` branch as that branch's only commit.
 *
 *   npm run pages:publish                Asks which sheets, reads them, and publishes to GitHub
 *   npm run pages:publish -- --no-push   The same, but stops with `gh-pages` updated on this Mac only
 *   npm run pages:build                  Builds `dist-pages/` again from what was last read
 *   npm run pages:build -- --fake        Builds it from pretend sheets, to look at
 */
import { execFileSync } from 'node:child_process'
import { copyFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { loadEnv } from 'vite'
import { GAME_IDS } from '../../src/games/ids.ts'
import { problemsIn } from './check.ts'
import { listDecksOf, readSheets } from './read.ts'
import { askForSheets } from './signIn.ts'
import type { Choice } from './signIn.ts'

const ROOT = resolve(import.meta.dirname, '../..')
const OUT = join(ROOT, 'dist-pages')
const BRANCH = 'gh-pages'
/** Which sheets were last read. Kept to make sure their IDs aren't published. */
const CHOSEN = join(ROOT, 'data-cache/pages-sheets.json')

const flags = new Set(process.argv.slice(2))
const fake = flags.has('--fake')
const buildOnly = flags.has('--build-only') || fake
/** Pretend cards are kept apart, so they can't be published by mistake. */
const FOLDER = join(ROOT, 'data-cache', fake ? 'pages-fake' : 'pages')

const git = (args: string[], env: Record<string, string> = {}): string =>
  execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', env: { ...process.env, ...env } }).trim()

/** The remote for the GitHub repo that the site's address is named after, whatever the remote is called. */
function remote(): string {
  const names = git(['remote']).split('\n').filter(Boolean)
  const found = names.find((name) => /[/:]card-collector(\.git)?$/.test(git(['remote', 'get-url', '--push', name])))
  if (!found) throw new Error('No git remote is for a repo named card-collector. Add one with git remote add, or use --no-push.')
  return found
}

/** Opens Chrome, where the app is used, or else the usual browser. */
function openPage(address: string): void {
  console.log(`Choose the sheets and decks, and sign in, at:\n  ${address}`)
  for (const args of [['-a', 'Google Chrome', address], [address]]) {
    try {
      execFileSync('open', args, { stdio: 'ignore' })
      return
    } catch {
      // The address is above, to open by hand.
    }
  }
}

/** Reads the chosen sheets. Nothing already read is replaced unless they all can be. */
async function read(): Promise<void> {
  let choice: Choice | null = null
  const env = loadEnv('production', ROOT, ['VITE_GOOGLE_CLIENT_ID', 'GCD_DATABASE'])
  if (!fake) {
    const clientId = env.VITE_GOOGLE_CLIENT_ID
    if (!clientId) throw new Error('Google isn’t set up. See “Google sign-in and sheets” in README.md.')
    choice = await askForSheets({
      clientId,
      publishing: !flags.has('--no-push'),
      show: openPage,
      listDecks: (token, sheets) => listDecksOf(ROOT, token, sheets),
    })
    await mkdir(join(ROOT, 'data-cache'), { recursive: true })
    await writeFile(CHOSEN, JSON.stringify(choice.sheets.map(({ id, name }) => ({ id, name }))))
  }
  const games = choice ? GAME_IDS.filter((id) => choice!.sheets.some((s) => s.game === id)) : [...GAME_IDS]
  const texts = new Map<string, string>()
  for (const game of games) {
    const sheets = (choice?.sheets ?? []).filter((s) => s.game === game)
    console.log(`\n${sheets.map((s) => s.name).join(', ') || `Pretend ${game} sheet`}`)
    // Today's prices, and any new cards. At most one download a day.
    if (!fake) execFileSync('node', ['scripts/build-data.ts', game], { cwd: ROOT, stdio: 'inherit' })
    const from = choice ? { token: choice.token, sheets } : null
    const snapshot = await readSheets({ root: ROOT, game, from, env, onProgress: (message) => console.log(`  ${message}`) })
    for (const { name, rows } of snapshot.decks) console.log(`  ${name}: ${rows.reduce((n, row) => n + row.quantity, 0)}`)
    texts.set(game, JSON.stringify(snapshot))
  }
  await rm(FOLDER, { recursive: true, force: true })
  await mkdir(FOLDER, { recursive: true })
  for (const [game, text] of texts) await writeFile(join(FOLDER, `${game}.json`), text)
}

/** This Mac's own values, which must not be on the site. */
async function secrets(): Promise<{ label: string; value: string }[]> {
  const ids = JSON.parse(await readFile(join(ROOT, 'skills/sheet-ids.local'), 'utf8').catch(() => '{}')) as Record<string, string>
  const chosen = JSON.parse(await readFile(CHOSEN, 'utf8').catch(() => '[]')) as { id: string; name: string }[]
  return [
    ...chosen.map(({ id, name }) => ({ label: `the ID of the sheet ${name}`, value: id })),
    ...Object.entries(ids).map(([name, value]) => ({ label: `the ID of the sheet ${name}`, value })),
    ...Object.entries(loadEnv('production', ROOT, ['VITE_GOOGLE_', 'GCD_USERNAME', 'GCD_PASSWORD'])).map(([name, value]) => ({
      label: `the value of ${name}`,
      value,
    })),
  ].filter(({ value }) => value.length >= 6)
}

async function build(): Promise<void> {
  const have = new Set(await readdir(FOLDER).catch(() => [] as string[]))
  const games = GAME_IDS.filter((id) => have.has(`${id}.json`))
  if (!games.length) {
    throw new Error('No sheets have been read yet. Run npm run pages:publish -- --no-push first.')
  }
  const missing = GAME_IDS.filter((id) => !games.includes(id))
  if (missing.length) console.log(`Left off the site: ${missing.join(', ')}`)

  execFileSync('npx', ['vite', 'build', '--config', 'vite.pages.config.ts'], {
    cwd: ROOT,
    stdio: 'inherit',
    env: { ...process.env, VITE_PAGES_GAMES: games.join(',') },
  })
  await mkdir(join(OUT, 'data'), { recursive: true })
  for (const id of games) {
    await copyFile(join(FOLDER, `${id}.json`), join(OUT, 'data', `${id}.json`))
    // A real page for each game, so a link to it or a reload finds one.
    await mkdir(join(OUT, id), { recursive: true })
    await copyFile(join(OUT, 'index.html'), join(OUT, id, 'index.html'))
  }
  // GitHub would otherwise run the files through Jekyll.
  await writeFile(join(OUT, '.nojekyll'), '')

  const icons = new Set(await readdir(join(ROOT, 'public/dice-art')))
  const problems = await problemsIn(OUT, await secrets(), icons)
  if (problems.length) throw new Error(`Not published. The site has things it shouldn’t:\n- ${problems.join('\n- ')}`)
  console.log(`Built and checked dist-pages/ with ${games.join(', ')}.`)
}

/** Commits the folder without touching the files, branch or staged changes you're working on. */
async function commit(): Promise<string> {
  const index = join(ROOT, 'node_modules/.tmp/pages-index')
  await rm(index, { force: true })
  await mkdir(join(ROOT, 'node_modules/.tmp'), { recursive: true })
  const env = { GIT_INDEX_FILE: index }
  git([`--work-tree=${OUT}`, 'add', '--all', '--force', '.'], env)
  const tree = git(['write-tree'], env)
  await rm(index, { force: true })
  // No parent: the branch only ever has the latest site.
  const id = git(['commit-tree', tree, '-m', 'Publish the read-only site'])
  git(['update-ref', `refs/heads/${BRANCH}`, id])
  return id
}

try {
  // Found first, so a missing one is known before signing in.
  const pushTo = buildOnly || flags.has('--no-push') ? null : remote()
  if (fake || !buildOnly) await read()
  await build()
  if (!buildOnly) {
    console.log(`${BRANCH} is now ${(await commit()).slice(0, 7)}.`)
    if (!pushTo) console.log('Not pushed.')
    else {
      execFileSync('git', ['push', '--force', pushTo, BRANCH], { cwd: ROOT, stdio: 'inherit' })
      console.log('Pushed. GitHub takes a minute or two to show it.')
    }
  }
} catch (error) {
  console.error((error as Error).message)
  process.exitCode = 1
}
