import { useEffect } from 'react'
import { game } from '../games/current.ts'
import { useImageStates } from '../hooks/useImageStates.ts'
import { imagesFor } from '../lib/cards.ts'
import { codeAndNumber } from '../lib/codes.ts'
import type { Printing } from '../lib/data/types.ts'
import { imageQueue } from '../lib/imageQueue.ts'
import { noImageText } from '../lib/noImageText.ts'
import { PICTURE, PICTURE_IMAGE, pictureColors } from './pictures.ts'
import { NoImageArt, QueuedImg } from './QueuedImg.tsx'
import { WordPicture } from './WordPicture.tsx'

interface Props {
  printing: Printing
  setName: string | undefined
  priority: 'panel' | 'dialog'
}

/** Every face of a printing, or its details if the images can't be shown. */
export function PrintingImage({ printing, setName, priority }: Props) {
  const images = imagesFor(printing)
  const states = useImageStates(images.map((i) => i.large))
  const unshowable = states.findIndex((s) => s === 'failed' || s === 'paused')
  const missing = !images.length || unshowable >= 0
  // The stand-in takes the pictures' place, so their retry is asked for here.
  const addresses = images.map((i) => i.large).join(' ')
  useEffect(() => {
    const releases = addresses.split(' ').filter(Boolean).map((url) => imageQueue.want(url, priority))
    return () => releases.forEach((release) => release())
  }, [addresses, priority, printing.id])

  if (!images.length && game.squarePictures) {
    return <WordPicture printing={printing} className={`mx-auto w-1/2 rounded-xl text-lg ${PICTURE}`} />
  }
  if (missing) {
    const until = states[unshowable] === 'paused' ? imageQueue.pausedUntil(images[unshowable]!.large) : null
    return (
      <div className="flex justify-center">
        <div
          data-testid="image-placeholder"
          className={`flex ${game.squarePictures ? 'aspect-square' : 'aspect-[5/7]'} w-4/5 max-w-64 flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-500 p-3 text-center`}
        >
          <NoImageArt className="h-1/4" />
          <p className="mt-2 text-base font-semibold">{noImageText(until)}</p>
          <p className="mt-2 text-lg font-bold">{printing.name}</p>
          <p className="text-base">{codeAndNumber(printing.set, printing.num)}</p>
          <p className="text-base">{setName}</p>
          {game.noPictureText && printing.url && (
            <a className="mt-2 text-base font-semibold underline" href={printing.url} target="_blank" rel="noreferrer">
              See it at {game.source.name}
            </a>
          )}
        </div>
      </div>
    )
  }
  return (
    <div className="flex justify-center gap-2">
      {images.map((image, i) => (
        <QueuedImg
          key={image.large}
          url={image.large}
          priority={priority}
          size="panel"
          alt={`${printing.name}${images.length > 1 ? `, face ${i + 1}` : ''}`}
          className={`min-w-0 rounded-xl ${PICTURE} ${
            images.length > 1 ? 'w-1/2' : 'w-4/5 max-w-64'
          }`}
          imageClassName={PICTURE_IMAGE}
          colors={pictureColors(printing)}
        />
      ))}
    </div>
  )
}
