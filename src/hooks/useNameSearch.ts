import { useMemo } from 'react'
import type { CardData } from '../lib/data/load.ts'
import { suggest } from '../lib/suggestions.ts'
import type { Suggestions } from '../lib/suggestions.ts'

const NONE: Suggestions = { items: [], noLookupMatch: false }

/**
 * Computed during render, never deferred, so the list on screen always matches
 * the text Enter acts on.
 */
export function useNameSearch(data: CardData | null, text: string): Suggestions {
  return useMemo(() => (data && text.trim() ? suggest(data, text.trim()) : NONE), [data, text])
}
