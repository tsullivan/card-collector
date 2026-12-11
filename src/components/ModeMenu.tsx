import { useState } from 'react'
import { MODES } from '../lib/modes.ts'
import type { Mode } from '../lib/modes.ts'
import { MENU_ITEM } from './controlClass.ts'
import { ModeIcon } from './ModeIcon.tsx'
import { Popover } from './Popover.tsx'
import { usePopoverClose } from './popoverClose.ts'

function ModeChoices({ mode, onChange }: { mode: Mode; onChange: (mode: Mode) => void }) {
  const close = usePopoverClose()
  return (
    <div role="group" aria-label="Mode">
      <p className="px-2 pb-1 text-muted">Mode</p>
      {MODES.map((m) => (
        <button
          key={m.mode}
          type="button"
          aria-pressed={m.mode === mode}
          className={`${MENU_ITEM} flex items-start gap-2 aria-pressed:bg-indigo-50 dark:aria-pressed:bg-indigo-950`}
          onClick={() => {
            // The mode's search box takes focus when it appears.
            close({ restoreFocus: m.mode === mode })
            if (m.mode !== mode) onChange(m.mode)
          }}
        >
          <span aria-hidden="true" className="w-4 shrink-0 text-base font-bold text-indigo-700 dark:text-indigo-300">
            {m.mode === mode ? '✓' : ''}
          </span>
          <ModeIcon mode={m.mode} className="mt-0.5 size-6 shrink-0" />
          <span>
            <span className="block text-base font-semibold">{m.label}</span>
            <span className="block text-muted">{m.description}</span>
          </span>
        </button>
      ))}
    </div>
  )
}

/**
 * The button at the start of the header, showing the current mode's icon, for switching modes.
 * Hover or keyboard focus shows a large tooltip: the mode, what it does, and what a click does.
 * The browser's own tooltip is small and slow, so the button has no `title`.
 */
export function ModeMenu({ mode, onChange }: { mode: Mode; onChange: (mode: Mode) => void }) {
  const [open, setOpen] = useState(false)
  const current = MODES.find((m) => m.mode === mode)!
  const other = MODES.find((m) => m.mode !== mode)!
  return (
    <span className="group relative">
      <Popover
        open={open}
        onOpenChange={setOpen}
        buttonLabel={`Mode: ${current.label}`}
        button={<ModeIcon mode={mode} className="size-6" />}
        panelLabel="Mode"
        panelClassName="w-80"
        align="left"
        closeOnBlur
      >
        <ModeChoices mode={mode} onChange={onChange} />
      </Popover>
      {!open && (
        // Screen readers get the mode from the button's name, and the choices from the menu.
        <span
          aria-hidden="true"
          data-testid="mode-tooltip"
          className="pointer-events-none invisible absolute top-full left-0 z-20 mt-2 w-72 rounded-lg border border-slate-300 bg-white px-3 py-2 text-left shadow-lg group-hover:visible group-has-focus-visible:visible dark:border-slate-600 dark:bg-slate-900"
        >
          <span className="flex items-center gap-2 text-base font-semibold">
            <ModeIcon mode={mode} className="size-5 shrink-0" />
            {current.label}
          </span>
          <span className="mt-1 block text-sm">{current.description}</span>
          <span className="mt-2 block text-sm text-muted">
            Click to change mode, such as to {other.label}.
          </span>
        </span>
      )}
    </span>
  )
}
