import { useEffect, useRef } from 'react'

const NON_TEXT_INPUTS = new Set(['button', 'checkbox', 'radio', 'submit', 'reset'])

export function isTextField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target instanceof HTMLInputElement) return !NON_TEXT_INPUTS.has(target.type)
  return (
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    target.isContentEditable
  )
}

export interface HotkeyHandlers {
  undo: () => void
  focusSearch: () => void
  toggleHelp: () => void
  cycleFinish: () => void
  /** True while a modal dialog is open. */
  suspended: boolean
}

/** Page-wide shortcuts. */
export function useHotkeys(handlers: HotkeyHandlers): void {
  const ref = useRef(handlers)
  useEffect(() => {
    ref.current = handlers
  })
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const { target } = event
      // A held Enter must not keep pressing a focused button.
      if (event.key === 'Enter' && event.repeat) {
        event.preventDefault()
        return
      }
      if (ref.current.suspended) {
        // Nothing behind a dialog may change, including by the browser's own undo.
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
          event.preventDefault()
        }
        return
      }
      if ((event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey) {
        if (event.key.toLowerCase() !== 'z') return
        // Inside text, this stays normal text undo.
        const hasText =
          (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) &&
          target.value !== ''
        if (hasText) return
        event.preventDefault()
        // Holding the keys to clear text must not go on to remove entries.
        if (!event.repeat) ref.current.undo()
        return
      }
      // Check the physical key: Option+F types "ƒ" on a Mac.
      if (event.altKey && event.code === 'KeyF') {
        // Even with only one finish, don't let the "ƒ" into a text field.
        event.preventDefault()
        ref.current.cycleFinish()
        return
      }
      if (event.metaKey || event.ctrlKey || event.altKey || isTextField(target)) return
      if (event.key === '/') {
        event.preventDefault()
        ref.current.focusSearch()
      } else if (event.key === '?') {
        event.preventDefault()
        ref.current.toggleHelp()
      }
    }
    // Capture, so a held Enter is stopped before any component sees it.
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [])
}
