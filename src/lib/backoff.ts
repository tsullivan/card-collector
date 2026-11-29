/** Exponential backoff with jitter. `n` starts at 0. */
export function backoffDelay(n: number, random = Math.random, base = 1000, cap = 30_000): number {
  return Math.min(cap, base * 2 ** n) * (0.5 + random() * 0.5)
}
