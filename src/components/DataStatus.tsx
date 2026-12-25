import { useEffect, useState } from 'react'
import { capital, words } from '../lib/words.ts'

const STALE_AFTER_MS = 48 * 60 * 60 * 1000
/** For data a person downloads: longer, as it's a big file and a chore. */
const MANUAL_STALE_DAYS = 30

interface Props {
  sourceUpdatedAt: string | null
  checkedAt: string | null
  /** Set when the data is downloaded by hand: where from. Its own age counts then, not the last check. */
  manualDownload?: { url: string }
}

export function DataStatus({ sourceUpdatedAt, checkedAt, manualDownload }: Props) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 10 * 60 * 1000)
    return () => clearInterval(timer)
  }, [])
  const since = manualDownload ? sourceUpdatedAt : checkedAt
  const limit = manualDownload ? MANUAL_STALE_DAYS * 24 * 60 * 60 * 1000 : STALE_AFTER_MS
  const stale = !!since && now - Date.parse(since) > limit
  const date = sourceUpdatedAt ? new Date(sourceUpdatedAt).toLocaleDateString() : null
  return (
    <div className="text-sm text-muted">
      {date ? `${capital(words().data)} from ${date}` : `${capital(words().data)} not loaded`}
      {stale && (
        <span className="ml-2 rounded bg-amber-200 px-1.5 font-medium text-amber-950">
          {manualDownload ? (
            <>
              Over {MANUAL_STALE_DAYS} days old.{' '}
              <a className="underline" href={manualDownload.url} target="_blank" rel="noreferrer">
                Download a newer file
              </a>
              , then run <code>npm run data</code> and reload.
            </>
          ) : (
            <>
              Not checked in over 48 hours. Run <code>npm run data</code> and reload.
            </>
          )}
        </span>
      )}
    </div>
  )
}
