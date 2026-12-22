/** Shared tests run as Magic. A game's own tests set theirs, as `test/pokemon.ts` does. */
import { beforeEach } from 'vitest'
import { imageQueue } from '../lib/imageQueue.ts'
import { setGame } from '../games/current.ts'
import { game } from '../games/mtg/index.ts'

setGame(game)

// The app keeps its search in the address. Each test starts from a clean one, with no entries
// ahead left by a test that ended on Back.
beforeEach(() => {
  if (typeof window === 'undefined') return
  window.history.pushState(null, '', '/')
  window.history.replaceState(null, '', '/')
})

// jsdom never loads images. Here each one is ready as soon as it's asked for, so a test drives
// `load` and `error` on the `<img>` itself. The queue's own tests make their own queues.
beforeEach(() => {
  imageQueue.reset({
    spacingMs: 0,
    load: (_url, done) => done({ ok: true }),
    schedule: (run, ms) => void (ms === 0 ? run() : setTimeout(run, ms)),
  })
})
