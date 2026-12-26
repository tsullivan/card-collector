import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { DeckDescription } from '../hooks/useDeckDescription.ts'

/** What the link needs of a description: its text, and a way to ask for it. */
export type Peek = Pick<DeckDescription, 'state' | 'ensure'>

interface Props {
  deck: string
  /** Null when there are no descriptions to show. */
  description: Peek | null
  onOpen: () => void
}

function peekText({ state }: Peek): string {
  if (state.status === 'error') return 'Couldn’t read the description.'
  if (state.status !== 'ok') return 'Reading description…'
  return state.text || 'No description yet.'
}

/** The "info" link. Hovering over it or focusing it shows the deck's description. */
export function InfoLink({ deck, description, onOpen }: Props) {
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const popRef = useRef<HTMLSpanElement>(null)
  const id = useId()
  const open = !!description && (hovered || focused)

  const close = () => {
    setHovered(false)
    setFocused(false)
  }

  // Esc hides it wherever typing is, and does nothing else while it shows.
  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      setHovered(false)
      setFocused(false)
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [open])

  // Pulled left if it would stick out of the card list.
  useLayoutEffect(() => {
    const pop = popRef.current
    const list = pop?.closest('section')
    if (!pop || !list) return
    pop.style.translate = ''
    const over = pop.getBoundingClientRect().right - list.getBoundingClientRect().right
    if (over > 0) pop.style.translate = `${-over}px`
  })

  const show = (set: (on: boolean) => void) => {
    set(true)
    description?.ensure()
  }

  return (
    // The popover is inside, so the pointer can move onto it.
    <span className="relative inline-block" onMouseEnter={() => show(setHovered)} onMouseLeave={() => setHovered(false)}>
      <button
        type="button"
        aria-label={`${deck} info`}
        aria-haspopup="dialog"
        aria-describedby={open ? id : undefined}
        className="cursor-pointer font-semibold text-indigo-700 underline underline-offset-2 dark:text-indigo-300"
        onMouseDown={(e) => e.preventDefault()}
        onFocus={() => show(setFocused)}
        onBlur={() => setFocused(false)}
        onClick={() => {
          close()
          onOpen()
        }}
      >
        info
      </button>
      {open && (
        // The padding bridges the gap to the link.
        <span ref={popRef} className="absolute top-full left-0 z-20 block w-80 max-w-[80vw] pt-2">
          <span
            id={id}
            role="tooltip"
            className="block max-h-[50vh] overflow-y-auto rounded-lg border border-slate-400 bg-white p-3 text-base font-normal break-words whitespace-pre-line text-slate-900 shadow-lg dark:border-slate-500 dark:bg-slate-900 dark:text-slate-100"
          >
            {peekText(description)}
          </span>
        </span>
      )}
    </span>
  )
}
