/** Asks the comics helper what GCD says of an issue. Each issue is asked once, and kept. */
import { DETAIL_COLUMNS } from './details.ts'
import type { IssueDetails } from './details.ts'

export function createDetailsLoader(doFetch: typeof fetch = (...args) => fetch(...args)): (issueId: string) => Promise<IssueDetails> {
  const kept = new Map<string, Promise<IssueDetails>>()
  return (issueId) => {
    const have = kept.get(issueId)
    if (have) return have
    const asking = (async () => {
      const response = await doFetch(`/comics-api/details/${encodeURIComponent(issueId)}`)
      // GCD doesn't know the issue: there's nothing to add, and nothing to wait for.
      if (response.status === 404) return Object.fromEntries(DETAIL_COLUMNS.map((column) => [column, ''])) as IssueDetails
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null
        throw new Error(body?.error ?? `HTTP ${response.status}`)
      }
      return (await response.json()) as IssueDetails
    })()
    kept.set(issueId, asking)
    // A failed ask is made again next time.
    asking.catch(() => kept.delete(issueId))
    return asking
  }
}
