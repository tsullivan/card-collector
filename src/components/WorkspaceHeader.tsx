import type { ReactNode } from 'react'
import type { Connection } from '../hooks/useConnection.ts'
import type { SheetRef } from '../hooks/useSheets.ts'
import { unsavedCount } from '../lib/sheets/queue.ts'
import type { QueueState } from '../lib/sheets/queue.ts'
import { game } from '../games/current.ts'
import { DataStatus } from './DataStatus.tsx'
import { DeckPicker } from './DeckPicker.tsx'
import { HelpPopover } from './HelpPopover.tsx'
import { Logo } from './Logo.tsx'
import { AccountStatus, SheetMenu } from './SheetMenu.tsx'

function SaveIndicator({ state }: { state: QueueState }) {
  const unknown = state.items.filter((i) => i.status === 'unknown' && !i.dismissed).length
  const saving = unsavedCount(state.items) - unknown
  const parts = [
    saving ? `${state.paused ? 'Waiting to save' : 'Saving'} ${saving}…` : '',
    unknown ? `${unknown} to check` : '',
  ].filter(Boolean)
  return (
    <span aria-live="polite" className={`text-sm ${unknown ? 'font-semibold text-red-600 dark:text-red-400' : 'text-muted'}`}>
      {parts.join(' · ') || 'All saved'}
    </span>
  )
}

interface Props {
  /** Before the logo, such as the mode menu. */
  leading?: ReactNode
  sourceUpdatedAt: string | null
  checkedAt: string | null
  connection?: Connection
  sheet: SheetRef
  queueState: QueueState
  decks: string[]
  deck: string
  syncing: boolean
  onSelectDeck: (deck: string) => void
  onNewDeck: () => void
  onSyncDecks: () => void
  onCreateSheet: () => void
  /** Sends typing back to the active search box. */
  onDone: () => void
  help: {
    open: boolean
    onToggle: () => void
    onClose: () => void
    shortcuts?: [string, string][]
  }
}

/** The page header, the same in every mode. */
export function WorkspaceHeader(props: Props) {
  const { connection } = props
  return (
    // One row; it only wraps when the window is too narrow to fit it. The text shares the logo's
    // baseline (the logo's bottom edge), and the round buttons centre on the text.
    <header className="mb-1 flex flex-wrap items-baseline gap-x-4 gap-y-1">
      {props.leading && <div className="flex items-center gap-x-4 self-center">{props.leading}</div>}
      <Logo />
      <DataStatus
        sourceUpdatedAt={props.sourceUpdatedAt}
        checkedAt={props.checkedAt}
        manualDownload={game.manualDownload}
      />
      <div className="ml-auto flex flex-wrap items-baseline gap-x-4 gap-y-1">
        {connection && <AccountStatus connection={connection} />}
        <DeckPicker
          decks={props.decks}
          deck={props.deck}
          syncing={props.syncing}
          onSelect={props.onSelectDeck}
          onNew={props.onNewDeck}
          onSync={props.onSyncDecks}
        />
        <SaveIndicator state={props.queueState} />
        <div className="flex items-center gap-x-4 self-center">
          {connection && (
            <SheetMenu
              connection={connection}
              sheet={props.sheet}
              onCreate={props.onCreateSheet}
              onDone={props.onDone}
            />
          )}
          <HelpPopover {...props.help} />
        </div>
      </div>
    </header>
  )
}
