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
  /** Esc and the backdrop don't close it, such as while something is being saved. */
  locked?: boolean
  children: ReactNode
}

interface Cursor {
  box: HTMLInputElement
  start: number
  end: number
}

/** Where the text cursor is, if a text box has focus. */
function readCursor(): Cursor | null {
  const box = document.activeElement
  if (!(box instanceof HTMLInputElement) || box.selectionStart === null) return null
  return { box, start: box.selectionStart, end: box.selectionEnd ?? box.selectionStart }
}

/**
 * Chrome gives focus back when a modal closes, but a mouse press inside it will
 * have moved the text cursor in there. The text box then looks focused but
 * ignores typing, and has forgotten where its cursor was. So put it back.
 */
function restoreCursor(cursor: Cursor | null): void {
  if (cursor && document.activeElement === cursor.box) {
    cursor.box.setSelectionRange(cursor.start, cursor.end)
  }
}

/** A native modal: keeps focus inside, closes on Esc and then restores focus. */
export function Modal(props: Props) {
  const { dialogRef, initialFocus } = props
  const pressedBackdrop = useRef(false)
  const cursor = useRef<Cursor | null>(null)

  useLayoutEffect(() => {
    const dialog = dialogRef.current!
    if (!dialog.open) {
      cursor.current = readCursor()
      dialog.showModal()
    }
    initialFocus?.current?.focus()
    return () => {
      if (!dialog.open) return
      dialog.close()
      // Before the dialog is removed; no `close` handler runs for it after that.
      restoreCursor(cursor.current)
    }
  }, [dialogRef, initialFocus])

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={props.labelledBy}
      className={`m-auto max-w-none overflow-hidden rounded-xl border border-slate-300 bg-white p-0 text-slate-900 shadow-xl backdrop:bg-black/60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 ${props.className}`}
      onCancel={(e) => {
        if (props.locked) e.preventDefault()
      }}
      // The event arrives late, so ignore it if the dialog has been reopened since.
      onClose={() => {
        if (dialogRef.current?.open) return
        // Every way of closing ends up here, while the dialog is still on the page.
        restoreCursor(cursor.current)
        props.onClose()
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
        if (props.locked) return
        if (pressedBackdrop.current && e.target === e.currentTarget) dialogRef.current?.close()
      }}
    >
      {props.children}
    </dialog>
  )
}
