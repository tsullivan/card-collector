import { useCallback, useEffect, useState } from 'react'
import { imagesFor } from '../lib/cards.ts'
import type { Printing } from '../lib/data/types.ts'

export const IMAGE_WAIT_MS = 5000

/** `placeholder`: the image failed or is slow, so the details are shown instead. */
export type ImageStatus = 'loading' | 'shown' | 'placeholder'

interface Progress {
  id: string | null
  loaded: string[]
  gaveUp: boolean
}

const fresh = (id: string | null): Progress => ({ id, loaded: [], gaveUp: false })

/** Tracks whether the panel is showing the highlighted printing yet. */
export function usePanelImage(printing: Printing | null) {
  const id = printing?.id ?? null
  const [stored, setProgress] = useState<Progress>(() => fresh(id))
  // Adjust during render, so a new printing never inherits "shown".
  let progress = stored
  if (stored.id !== id) {
    progress = fresh(id)
    setProgress(progress)
  }

  useEffect(() => {
    if (!id) return
    const timer = setTimeout(
      () => setProgress((p) => (p.id === id ? { ...p, gaveUp: true } : p)),
      IMAGE_WAIT_MS,
    )
    return () => clearTimeout(timer)
  }, [id])

  const onLoad = useCallback(
    (url: string) =>
      setProgress((p) =>
        p.id === id && !p.loaded.includes(url) ? { ...p, loaded: [...p.loaded, url] } : p,
      ),
    [id],
  )
  const onError = useCallback(
    () => setProgress((p) => (p.id === id ? { ...p, gaveUp: true } : p)),
    [id],
  )

  const images = printing ? imagesFor(printing) : []
  let status: ImageStatus = 'loading'
  if (images.length && images.every((i) => progress.loaded.includes(i.large))) status = 'shown'
  else if (printing && (progress.gaveUp || !images.length)) status = 'placeholder'
  return { status, onLoad, onError }
}
