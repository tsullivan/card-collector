import { useLayoutEffect, useRef } from 'react'
import type { ReactNode, RefObject } from 'react'

interface Props {
  labelledBy: string
  /** Close with `dialogRef.current.close()`, so that focus is restored. */
  dialogRef: RefObject<HTMLDialogElement | null>
  /** Focused on opening, instead of the first control. */
  initialFocus?: RefObject<HTMLElement | null>
  /** Width and other layout classes. */
  className: string
  onClose: () => void
  children: ReactNode
}

/** A native modal: keeps focus inside, closes on Esc and then restores focus. */
export function Modal(props: Props) {
  const { dialogRef, initialFocus } = props
  const pressedBackdrop = useRef(false)

  useLayoutEffect(() => {
    const dialog = dialogRef.current!
    if (!dialog.open) dialog.showModal()
    initialFocus?.current?.focus()
    return () => {
      if (dialog.open) dialog.close()
    }
  }, [dialogRef, initialFocus])

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={props.labelledBy}
      className={`m-auto max-w-none overflow-hidden rounded-xl border border-slate-300 bg-white p-0 text-slate-900 shadow-xl backdrop:bg-black/60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 ${props.className}`}
      // The event arrives late, so ignore it if the dialog has been reopened since.
      onClose={() => {
        if (!dialogRef.current?.open) props.onClose()
      }}
      // Only a press that starts and ends on the backdrop closes, not a text selection.
      onMouseDown={(e) => {
        pressedBackdrop.current = e.target === e.currentTarget
        // The second press of a double-click mustn't move focus or select text.
        if (pressedBackdrop.current && e.detail > 1) e.preventDefault()
      }}
      onClick={(e) => {
        // The second click of a double-click is left over from opening the dialog.
        if (e.detail > 1) return
        if (pressedBackdrop.current && e.target === e.currentTarget) dialogRef.current?.close()
      }}
    >
      {props.children}
    </dialog>
  )
}
