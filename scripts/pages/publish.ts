/**
 * Builds the public, read-only site from the last exports, checks it, and puts it on the
 * `gh-pages` branch as that branch's only commit.
 *
 *   npm run pages:build                  Builds and checks `dist-pages/` only
 *   npm run pages:publish                Also updates `gh-pages` and pushes it to GitHub
 *   npm run pages:publish -- --no-push   Also updates `gh-pages`, on this Mac only
 *
 * `--fake` builds from what `npm run dev:fake` exported, to look at. It never publishes.
 */
import { execFileSync } from 'node:child_process'
import { copyFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { loadEnv } from 'vite'
import { GAME_IDS } from '../../src/games/ids.ts'
import { problemsIn } from './check.ts'
import { exportFolder } from './exportPlugin.ts'

const ROOT = resolve(import.meta.dirname, '../..')
const OUT = join(ROOT, 'dist-pages')
const BRANCH = 'gh-pages'

const flags = new Set(process.argv.slice(2))
const fake = flags.has('--fake')
const buildOnly = flags.has('--build-only') || fake

const git = (args: string[], env: Record<string, string> = {}): string =>
  execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', env: { ...process.env, ...env } }).trim()

/** This Mac's own values, which must not be on the site. */
async function secrets(): Promise<{ label: string; value: string }[]> {
  const ids = JSON.parse(await readFile(join(ROOT, 'skills/sheet-ids.local'), 'utf8').catch(() => '{}')) as Record<string, string>
  return [
    ...Object.entries(ids).map(([name, value]) => ({ label: `the ID of the sheet ${name}`, value })),
    ...Object.entries(loadEnv('production', ROOT, ['VITE_GOOGLE_', 'GCD_USERNAME', 'GCD_PASSWORD'])).map(([name, value]) => ({
      label: `the value of ${name}`,
      value,
    })),
  ].filter(({ value }) => value.length >= 6)
}

async function build(): Promise<void> {
  const from = exportFolder(ROOT, fake ? 'fake' : '')
  const have = new Set(await readdir(from).catch(() => [] as string[]))
  const games = GAME_IDS.filter((id) => have.has(`${id}.json`))
  if (!games.length) {
    throw new Error('Nothing is exported yet. In npm run dev, open a game’s Trade view and choose Export for Pages…')
  }
  const missing = GAME_IDS.filter((id) => !games.includes(id))
  if (missing.length) console.log(`Not exported, so left out: ${missing.join(', ')}`)

  execFileSync('npx', ['vite', 'build', '--config', 'vite.pages.config.ts'], {
    cwd: ROOT,
    stdio: 'inherit',
    env: { ...process.env, VITE_PAGES_GAMES: games.join(',') },
  })
  await mkdir(join(OUT, 'data'), { recursive: true })
  for (const id of games) {
    await copyFile(join(from, `${id}.json`), join(OUT, 'data', `${id}.json`))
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
  await build()
  if (!buildOnly) {
    console.log(`${BRANCH} is now ${(await commit()).slice(0, 7)}.`)
    if (flags.has('--no-push')) console.log('Not pushed.')
    else {
      execFileSync('git', ['push', '--force', 'origin', BRANCH], { cwd: ROOT, stdio: 'inherit' })
      console.log('Pushed. GitHub takes a minute or two to show it.')
    }
  }
} catch (error) {
  console.error((error as Error).message)
  process.exitCode = 1
}
