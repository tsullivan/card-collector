/** Comic books, as the build script and the app's front page see it. */
import type { GameMeta } from '../types.ts'

export const meta: GameMeta = {
  id: 'comics',
  name: 'Card Collector Comics',
  source: { name: 'Grand Comics Database', url: 'https://www.comics.org' },
  manualDownload: { url: 'https://www.comics.org/download/' },
  // Each cover of an issue is a printing of it, so there is one kind.
  kinds: [{ id: 'comic', label: 'Comic', plural: 'comics' }],
}
