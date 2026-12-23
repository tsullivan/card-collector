import { useCardDetails } from '../hooks/useCardDetails.ts'
import { DetailList } from './Metadata.tsx'

interface Props {
  cardId: string
  /** What the sheet row already holds, such as a comic's credits. */
  saved?: Record<string, string>
}

/** Facts the card data lacks and the game's helper knows, such as a comic's writers and characters. */
export function CardDetails({ cardId, saved }: Props) {
  const view = useCardDetails(cardId, saved)
  if (view.status === 'none') return null
  if (view.status === 'loading') {
    return (
      <p role="status" className="mt-3 text-sm text-muted">
        Reading details…
      </p>
    )
  }
  if (view.status === 'failed') {
    return <p className="mt-3 text-sm text-muted">Details unavailable: {view.message}</p>
  }
  if (!view.rows.length) return <p className="mt-3 text-sm text-muted">No details recorded.</p>
  return <DetailList label="Details" rows={view.rows} className="mt-3 gap-y-1" />
}
