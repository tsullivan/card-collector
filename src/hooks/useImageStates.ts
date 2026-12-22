import { useSyncExternalStore } from 'react'
import { imageQueue } from '../lib/imageQueue.ts'
import type { ImageState } from '../lib/imageQueue.ts'

/** Each address's place in the image queue, kept up to date. */
export function useImageStates(urls: string[]): ImageState[] {
  const snapshot = useSyncExternalStore(imageQueue.subscribe, () =>
    urls.map((url) => imageQueue.state(url)).join(' '),
  )
  return snapshot ? (snapshot.split(' ') as ImageState[]) : []
}
