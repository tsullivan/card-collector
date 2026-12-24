/**
 * Finding the Grand Comics Database file on this Mac. GCD's download page needs a person to sign
 * in, so nothing here fetches one. Node only. Must only use TypeScript syntax that Node can strip.
 */
import { readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'

export const GCD_FOLDER = join(homedir(), 'comics-data', 'gcd')

/** Where the GCD file is: `GCD_DATABASE`, or the newest `.db` in `~/comics-data/gcd`. */
export async function findDatabase(env: Record<string, string | undefined>, folder = GCD_FOLDER): Promise<string | null> {
  if (env.GCD_DATABASE) return env.GCD_DATABASE
  const newest = (await readdir(folder).catch(() => [] as string[])).filter((f) => f.endsWith('.db')).sort().at(-1)
  return newest ? join(folder, newest) : null
}

/** The day of GCD's data: the date GCD names the file by, or else when the file was written. */
export async function databaseDate(file: string): Promise<Date> {
  const named = /^(\d{4})-(\d{2})-(\d{2})/.exec(basename(file))
  // Local midnight, so the page shows the same day as the file's name.
  return named ? new Date(Number(named[1]), Number(named[2]) - 1, Number(named[3])) : (await stat(file)).mtime
}
