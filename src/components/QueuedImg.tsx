import { useEffect, useRef, useState } from 'react'
import { game } from '../games/current.ts'
import type { PictureColors } from '../games/game.ts'
import { useImageStates } from '../hooks/useImageStates.ts'
import { imageQueue } from '../lib/imageQueue.ts'
import type { Priority } from '../lib/imageQueue.ts'
import { noImageText } from '../lib/noImageText.ts'
import { inkStyles } from './pictures.ts'

/** `icon` is a set symbol, `thumb` a small picture in a list. */
type Size = 'icon' | 'thumb' | 'tile' | 'panel'

const SPINNER: Record<Size, string> = { icon: 'size-3', thumb: 'size-6', tile: 'size-12', panel: 'size-16' }

/** Square pictures are on white in dark mode too, so what stands in for one stays dark. */
const STAND_IN = game.squarePictures ? 'text-indigo-700' : 'text-indigo-700 dark:text-indigo-300'

function Spinner({ size }: { size: Size }) {
  return (
    <span aria-hidden className="absolute inset-0 flex items-center justify-center">
      <svg
        data-testid="image-waiting"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="3.5"
        strokeLinecap="round"
        className={`motion-safe:animate-spin ${SPINNER[size]} ${size === 'thumb' || size === 'icon' ? '' : STAND_IN}`}
      >
        <circle cx="12" cy="12" r="9" opacity="0.25" />
        <path d="M12 3a9 9 0 0 1 9 9" />
      </svg>
    </span>
  )
}

/** A card outline with a mountain struck through: the app's stand-in for a picture it can't show. */
export function NoImageArt({ className }: { className: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 50 70"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`${STAND_IN} ${className}`}
    >
      <rect x="3" y="3" width="44" height="64" rx="5" />
      <rect x="10" y="12" width="30" height="28" rx="2" />
      <path d="m10 34 9-10 7 8 5-5 9 10" />
      <path d="M13 50h24M17 58h16" />
      <path d="M9 45 41 8" />
    </svg>
  )
}

/** Whether the element is on screen or close to it. Stays true without IntersectionObserver. */
function useOnScreen(skip: boolean) {
  const ref = useRef<HTMLSpanElement>(null)
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === 'undefined')
  useEffect(() => {
    if (skip || !ref.current || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver((entries) => setSeen(entries.at(-1)!.isIntersecting), {
      rootMargin: '100px',
    })
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [skip])
  return { ref, onScreen: skip || seen }
}

interface Props {
  /** Empty for a card with no picture. */
  url: string
  priority: Priority
  alt: string
  size: Size
  /** The box's size and shape. */
  className: string
  imageClassName?: string
  /** For a drawing the app colors, such as a die's. */
  colors?: PictureColors | null
}

/** An image that waits its turn: a spinner until it's there, and our own stand-in if it can't be. */
export function QueuedImg(props: Props) {
  // A new address starts afresh.
  return <Queued key={props.url} {...props} />
}

function Queued({ url, priority, alt, size, className, imageClassName = '', colors }: Props) {
  // What's in the panel or a dialog is wanted wherever it is scrolled to.
  const always = priority === 'panel' || priority === 'dialog'
  const { ref, onScreen } = useOnScreen(always)
  const [state] = useImageStates([url])
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    if (!url || !onScreen) return
    return imageQueue.want(url, priority)
  }, [url, priority, onScreen])

  const missing = !url || state === 'failed' || state === 'paused'
  const why = missing ? noImageText(state === 'paused' ? imageQueue.pausedUntil(url) : null) : ''
  // A set symbol that can't be shown is just left out: the set code is beside it.
  if (missing && size === 'icon') return null

  const named = alt && (missing || state !== 'ready')
  // What stands in for a picture stays as it is.
  const ink = missing ? {} : inkStyles(colors)
  return (
    <span
      ref={ref}
      className={`relative block overflow-hidden ${className}`}
      style={ink.box}
      {...(named ? { role: 'img', 'aria-label': missing ? `${alt}: ${why}` : `${alt}, waiting` } : {})}
    >
      {missing ? (
        <span className="flex size-full flex-col items-center justify-center gap-1 p-1 text-center" title={why}>
          <NoImageArt className={size === 'thumb' ? 'h-4/5' : 'h-2/5'} />
          {size !== 'thumb' && <span className="text-sm font-semibold">{why}</span>}
        </span>
      ) : (
        <>
          {state === 'ready' && (
            <img
              src={url}
              alt={alt}
              loading={always ? undefined : 'lazy'}
              decoding="async"
              className={`size-full ${imageClassName}`}
              style={ink.image}
              onLoad={() => setLoaded(true)}
              onError={() => imageQueue.fail(url)}
            />
          )}
          {!loaded && <Spinner size={size} />}
        </>
      )}
    </span>
  )
}
