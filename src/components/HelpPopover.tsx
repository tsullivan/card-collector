import { SEARCH_SHORTCUTS } from '../lib/shortcuts.ts'
import { Popover } from './Popover.tsx'

interface Props {
  open: boolean
  onToggle: () => void
  onClose: () => void
  /** Keys and what they do. Each mode has its own. */
  shortcuts?: [string, string][]
}

export function HelpPopover({ open, onToggle, onClose, shortcuts = SEARCH_SHORTCUTS }: Props) {
  return (
    <Popover
      open={open}
      onOpenChange={(next) => (next ? onToggle() : onClose())}
      buttonLabel="Keyboard shortcuts"
      button={<span className="font-semibold">?</span>}
      panelLabel="Keyboard shortcuts"
      panelClassName="max-h-[75dvh] w-[30rem] overflow-y-auto"
    >
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        {shortcuts.map(([keys, what]) => (
          <div key={keys} className="contents">
            <dt className="font-mono text-sm">{keys}</dt>
            <dd>{what}</dd>
          </div>
        ))}
      </dl>
    </Popover>
  )
}
