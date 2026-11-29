/**
 * Dev-only fault injection for sheet requests, e.g.
 * `?faults=sheets:503x2,sheets:lostreplyx1`.
 */
export type FaultKind = number | 'network' | 'hang' | 'lostreply'

export interface Fault {
  kind: FaultKind
  count: number
}

export function parseFaults(search: string): Fault[] {
  const value = new URLSearchParams(search).get('faults') ?? ''
  const faults: Fault[] = []
  for (const part of value.split(',')) {
    const match = /^sheets:(\d{3}|network|hang|lostreply)(?:x(\d+))?$/.exec(part.trim())
    if (!match) continue
    const kind = /^\d/.test(match[1]) ? Number(match[1]) : (match[1] as FaultKind)
    faults.push({ kind, count: Number(match[2] ?? 1) })
  }
  return faults
}

/** Wraps the fetch used for sheet requests. Faults are used up in order. */
export function faultyFetch(realFetch: typeof fetch, faults: Fault[]): typeof fetch {
  const remaining = faults.flatMap((f) => Array<FaultKind>(f.count).fill(f.kind))
  return async (input, init) => {
    const kind = remaining.shift()
    if (kind === undefined) return realFetch(input, init)
    if (typeof kind === 'number') return new Response('Injected fault', { status: kind })
    if (kind === 'network') throw new TypeError('Injected network failure')
    if (kind === 'hang') {
      return new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener('abort', () =>
          reject(new DOMException('Aborted', 'AbortError')),
        )
      })
    }
    // The request really goes out, and writes to the sheet; only the reply is lost.
    await realFetch(input, init)
    throw new TypeError('Injected lost reply')
  }
}
