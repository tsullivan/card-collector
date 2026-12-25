/**
 * What a card game tells the build script and the app's front page. Node loads this side of a game, so nothing
 * here may need the browser. The app's side is in `game.ts`.
 */
import type { Kind, Printing, SetInfo } from '../lib/data/types.ts'

export interface GameMeta {
  /** The game's folder under src/games, and under public/data and data-cache. */
  id: string
  /** The app's name, in the logo's alt text and the page title. */
  name: string
  /** Where cards and prices come from. Also names the sheet's ID and URL columns. */
  source: { name: string; url: string }
  /** Set when a person must download the source's data, as `npm run data` can't: where from. */
  manualDownload?: { url: string }
  /** The kinds of printing, the main one first. */
  kinds: readonly KindDef[]
}

export interface KindDef {
  id: Kind
  /** Written in the sheet's Kind column, and shown on suggestions. */
  label: string
  /** For the build's counts and messages. */
  plural: string
  /** Listed under each face's name, as double-faced tokens are, rather than the full name. */
  byFace?: boolean
  /** Also belongs to its set's parent set, as a token does to the set it came with. */
  underParentSet?: boolean
  /** Tagged apart from the main kind in suggestions and the panel. */
  marked?: boolean
  /** Places kept for it among the suggestions when the main kind would fill them all. */
  reserved?: number
}

/**
 * The build script's network. A 429 reply throws an error with `rateLimited: true`, and then it
 * makes no requests for a while.
 */
export interface Net {
  json(url: string): Promise<unknown>
  text(url: string): Promise<string>
  /** Streams a large file to disk. */
  save(url: string, path: string): Promise<void>
  sleep(ms: number): Promise<void>
}

/** Where a game's cards come from. `scripts/build-data.ts` does the caching and checks around it. */
export interface CardSource {
  /** The service's name, for messages. */
  name: string
  kinds: readonly KindDef[]
  /**
   * Bump when eligibility rules change. The build script then skips the
   * "at least 90% of the previous counts" check once.
   */
  filterVersion: number
  /** File names in the cache folder. */
  files: { cards: string; sets: string }
  /** It comes with the app: read every time, as it costs nothing, and never out of date. */
  local?: boolean
  /** Ends the "Downloading…" message, when the download takes a while. */
  downloadNote?: string
  /** What there is now. `download` puts it all in one card file, for `readCards`. */
  latest(net: Net): Promise<{ updatedAt: string; sets: unknown; download(path: string): Promise<void> }>
  /** The sets, from `latest`'s reply. Throws if it isn't usable. */
  readSets(body: unknown): SetInfo[]
  /** The printings in a downloaded card file that were out by `today` (YYYY-MM-DD). */
  readCards(file: string, sets: SetInfo[], today: string): Promise<Printing[]>
}
