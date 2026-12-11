/** The workspace's modes. */
import { readPref } from './prefs.ts'

export type Mode = 'build' | 'view'

export const MODES: { mode: Mode; label: string; description: string }[] = [
  { mode: 'build', label: 'Search and build', description: 'Find printings and add them to a deck.' },
  { mode: 'view', label: 'View and manage', description: 'See a deck’s cards and move them to another deck.' },
]

/** The mode used last, or Search and build. */
export function savedMode(): Mode {
  return readPref('mode') === 'view' ? 'view' : 'build'
}
