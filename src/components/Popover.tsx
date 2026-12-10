import { useCallback, useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { ROUND_BUTTON } from './controlClass.ts'
import { PopoverCloseContext } from './popoverClose.ts'
import type { PopoverClose } from './popoverClose.ts'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The button's accessible name. */
  buttonLabel: string
  /** What the button shows, such as an icon. */
  button: ReactNode
  /** A tooltip for the button. */
  title?: string
  disabled?: boolean
  /** The panel's accessible name. */
  panelLabel: string
  /** Width and other panel classes. */
  panelClassName?: string
  /** Which edge of the button the panel lines up with. */
  align?: 'left' | 'right'
  /** Tabbing or clicking away closes it. */
  closeOnBlur?: boolean
  /** Content can close the popover with `usePopoverClose`. */
  children: ReactNode
}

/**
 * A header button with a small panel below it. The panel takes focus when it opens and gives
 * it back when it closes, unless an action has sent it elsewhere. Esc closes it.
 */
export function Popover(props: Props) {
  const { open, onOpenChange } = props
  const panel = useRef<HTMLDivElement>(null)
  // Set by an action that sends focus elsewhere itself.
  const skipRestore = useRef(false)

  useEffect(() => {
    if (!open) return
    const previous = document.activeElement as HTMLElement | null
    skipRestore.current = false
    panel.current?.focus()
    return () => {
      if (!skipRestore.current) previous?.focus()
    }
  }, [open])

  const close = useCallback<PopoverClose>(
    ({ restoreFocus = true } = {}) => {
      skipRestore.current = !restoreFocus
      onOpenChange(false)
    },
    [onOpenChange],
  )

  return (
    <div
      className="relative"
      onBlur={(e) => {
        if (props.closeOnBlur && open && !e.currentTarget.contains(e.relatedTarget)) onOpenChange(false)
      }}
    >
      <button
        type="button"
        aria-label={props.buttonLabel}
        title={props.title}
        aria-expanded={open}
        disabled={props.disabled}
        className={ROUND_BUTTON}
        onClick={() => onOpenChange(!open)}
      >
        {props.button}
      </button>
      {open && (
        <div
          ref={panel}
          role="dialog"
          aria-label={props.panelLabel}
          tabIndex={-1}
          className={`absolute ${props.align === 'left' ? 'left-0' : 'right-0'} z-20 mt-2 max-w-[90vw] rounded-lg border border-slate-300 bg-white p-3 text-sm shadow-lg dark:border-slate-700 dark:bg-slate-900 ${props.panelClassName ?? ''}`}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              onOpenChange(false)
              e.stopPropagation()
            }
          }}
        >
          <PopoverCloseContext value={close}>{props.children}</PopoverCloseContext>
        </div>
      )}
    </div>
  )
}
