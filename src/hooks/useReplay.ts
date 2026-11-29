import { useEffect } from 'react'
import type { RefObject } from 'react'

/** Restarts a CSS animation whenever `count` goes up. */
export function useReplay(
  ref: RefObject<HTMLElement | null>,
  count: number,
  className: string,
): void {
  useEffect(() => {
    const element = ref.current
    if (!count || !element) return
    element.classList.remove(className)
    void element.offsetWidth
    element.classList.add(className)
  }, [ref, count, className])
}
