import { useState } from 'react'
import { ChooseSheetScreen, SetupNeeded, SignInScreen } from './components/StartScreens.tsx'
import { useCardData } from './hooks/useCardData.ts'
import type { CardDataState } from './hooks/useCardData.ts'
import { useConnection } from './hooks/useConnection.ts'
import { useTab, useQueueState } from './hooks/useQueue.ts'
import { getSession } from './lib/google/session.ts'
import type { GoogleSession } from './lib/google/session.ts'
import { unsavedCount } from './lib/sheets/queue.ts'
import type { SheetQueue } from './lib/sheets/queue.ts'
import type { TransferHistory } from './lib/transferHistory.ts'
import { Workspace } from './Workspace.tsx'

/** Sign-in first, then the sheet, then entering cards. */
export function Connected({
  cards,
  queue,
  transfers,
  session,
}: {
  cards: CardDataState
  queue: SheetQueue
  /** Recent transfers. Without it, Trade can't move cards. */
  transfers?: TransferHistory
  session: GoogleSession
}) {
  const connection = useConnection(queue, session)
  const queueState = useQueueState(queue)
  const { auth, current } = connection
  // Once signed in, an ended sign-in only pauses saving. The workspace stays up with its banner.
  if (!auth.everSignedIn) {
    return <SignInScreen connection={connection} waiting={unsavedCount(queueState.items)} />
  }
  if (!current) return <ChooseSheetScreen connection={connection} />
  return (
    <Workspace
      key={current.id}
      cards={cards}
      queue={queue}
      sheet={current}
      connection={connection}
      readDeck={session.api.readDeck}
      descriptions={session.api.descriptions}
      listDecks={session.api.listDecks}
      transfers={transfers}
    />
  )
}

export default function App() {
  const cards = useCardData()
  const tab = useTab()
  const [session] = useState(getSession)
  if (tab.status === 'active') {
    if (!session) return <SetupNeeded />
    return <Connected cards={cards} queue={tab.queue} transfers={tab.transfers} session={session} />
  }
  if (tab.status === 'blocked') {
    return (
      <div role="alert" className="mx-auto mt-24 max-w-md px-4 text-center">
        <h1 className="text-xl font-bold">Already open in another tab</h1>
        <p className="mt-2 text-muted">
          This tab takes over automatically when the other one closes.
        </p>
      </div>
    )
  }
  return null
}
