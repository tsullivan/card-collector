import { useEffect, useRef } from 'react'

const SHORTCUTS: [string, string][] = [
  ['3x or 3, then a space', 'Set the quantity (1–99). Backspace at the start removes it'],
  ['soi', 'List everything in a set'],
  ['bolt m10', 'Only that name’s printings in that set'],
  ['m10 146', 'Find a printing by set and collector number'],
  ['↑ ↓', 'Move through suggestions'],
  ['Enter in search', 'Open the printings'],
  ['← → ↑ ↓ in the grid', 'Move the highlight'],
  ['Enter in the grid', 'Add with the panel’s settings'],
  ['Shift+Enter', 'Edit the details first; Enter there adds'],
  ['Option/Alt+F', 'Change finish'],
  ['Esc', 'Clear the filter, then go back to search'],
  ['⌘/Ctrl+Z in an empty field', 'Undo the last entry'],
  ['/', 'Focus search (outside text fields)'],
  ['?', 'Show these shortcuts (outside text fields)'],
]

interface Props {
  open: boolean
  onToggle: () => void
  onClose: () => void
}

export function HelpPopover({ open, onToggle, onClose }: Props) {
  const dialogRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const previous = document.activeElement as HTMLElement | null
    dialogRef.current?.focus()
    return () => previous?.focus()
  }, [open])

  return (
    <div className="relative">
      <button
        type="button"
        aria-label="Keyboard shortcuts"
        aria-expanded={open}
        className="size-8 rounded-full border border-slate-400 font-semibold dark:border-slate-500"
        onClick={onToggle}
      >
        ?
      </button>
      {open && (
        <div
          ref={dialogRef}
          role="dialog"
          aria-label="Keyboard shortcuts"
          tabIndex={-1}
          className="absolute right-0 z-20 mt-2 max-h-[75dvh] w-[30rem] max-w-[90vw] overflow-y-auto rounded-lg border border-slate-300 bg-white p-3 text-sm shadow-lg dark:border-slate-700 dark:bg-slate-900"
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose()
          }}
        >
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
            {SHORTCUTS.map(([keys, what]) => (
              <div key={keys} className="contents">
                <dt className="font-mono text-sm">{keys}</dt>
                <dd>{what}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </div>
  )
}
