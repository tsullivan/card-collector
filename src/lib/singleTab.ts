import { storagePrefix } from '../games/current.ts'

/** Allows one active tab at a time, using an exclusive lock held for the tab's life. */
export const LOCK_NAME = `${storagePrefix()}active-tab`

export interface LockCallbacks {
  /** Another tab holds the lock; this one is waiting. */
  onBlocked: () => void
  /** This tab now holds the lock. Load stored state only from here. */
  onAcquired: () => void
}

type Locks = Pick<LockManager, 'request'>

const forever = () => new Promise<never>(() => {})

export async function holdSingleTab(
  locks: Locks,
  { onBlocked, onAcquired }: LockCallbacks,
  hold: () => Promise<unknown> = forever,
): Promise<void> {
  let acquired = false
  await locks.request(LOCK_NAME, { ifAvailable: true }, async (lock) => {
    if (!lock) return
    acquired = true
    onAcquired()
    await hold()
  })
  if (acquired) return
  onBlocked()
  await locks.request(LOCK_NAME, async () => {
    onAcquired()
    await hold()
  })
}
