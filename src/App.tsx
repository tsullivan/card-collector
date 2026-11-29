import { useCardData } from './hooks/useCardData.ts'
import { useTab } from './hooks/useQueue.ts'
import { Workspace } from './Workspace.tsx'

export default function App() {
  const cards = useCardData()
  const tab = useTab()
  if (tab.status === 'active') return <Workspace cards={cards} queue={tab.queue} />
  if (tab.status === 'blocked') {
    return (
      <div role="alert" className="mx-auto mt-24 max-w-md px-4 text-center">
        <h1 className="text-xl font-bold">Already open in another tab</h1>
        <p className="mt-2 text-slate-600 dark:text-slate-400">
          This tab takes over automatically when the other one closes.
        </p>
      </div>
    )
  }
  return null
}
