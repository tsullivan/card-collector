import { useId, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { game } from '@game'
import {
  FINISH_LABELS,
  finishesOf,
  priceFor,
  tokenDetails,
  variantBadges,
} from '../lib/cards.ts'
import type { Printing } from '../lib/data/types.ts'
import { conditionText, languageText, statusText, words } from '../lib/entryText.ts'
import type { Entry } from '../lib/sheets/queue.ts'
import { Modal } from './Modal.tsx'

interface Props {
  entry: Entry
  /** From the loaded card data. Null if it isn't loaded or no longer has this printing. */
  printing: Printing | null
  onClose: () => void
}

function Rows({
  title,
  rows,
  children,
}: {
  title: string
  rows: [string, ReactNode][]
  children?: ReactNode
}) {
  return (
    <section>
      <h3 className="font-semibold">{title}</h3>
      <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted">{label}</dt>
            <dd className="break-words">{value}</dd>
          </div>
        ))}
      </dl>
      {children}
    </section>
  )
}

function Images({ urls, name }: { urls: string[]; name: string }) {
  const [failed, setFailed] = useState<string[]>([])
  const shown = urls.filter((url) => !failed.includes(url))
  if (!shown.length) {
    return (
      <p className="flex aspect-[5/7] items-center justify-center rounded-xl border-2 border-dashed border-slate-400 text-sm text-muted">
        Image unavailable
      </p>
    )
  }
  return (
    <div className="flex flex-col gap-2">
      {shown.map((url, i) => (
        <img
          key={url}
          src={url}
          alt={shown.length > 1 ? `${name}, face ${i + 1}` : name}
          className="aspect-[5/7] w-full rounded-xl bg-slate-200 dark:bg-slate-800"
          onError={() => setFailed((f) => [...f, url])}
        />
      ))}
    </div>
  )
}

/** Everything readable about one entry, in a modal dialog. */
export function EntryDetails({ entry, printing, onClose }: Props) {
  const { payload, createdAt, error, status } = entry.item
  const dialogRef = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  const close = () => dialogRef.current?.close()

  const faces = printing ? tokenDetails(printing) : []
  const badges = printing ? variantBadges(printing) : []
  const images = printing?.images.length
    ? printing.images.map((i) => i.large)
    : [payload.imageUrl].filter(Boolean)

  const entryRows: [string, ReactNode][] = [
    ['Deck', payload.deck],
    ...(payload.sheetName ? [['Sheet', payload.sheetName] as [string, string]] : []),
    ['Quantity', payload.quantity],
    ['Finish', FINISH_LABELS[payload.finish]],
    ['Condition', conditionText(payload.condition)],
    ['Language', languageText(payload.language)],
    ['Price each, when added', payload.priceUsd ? `$${payload.priceUsd}` : 'Not available'],
    ['Added', new Date(createdAt).toLocaleString()],
    ['Status', statusText(entry)],
  ]
  // A failed entry's reason is already part of its status.
  if (error && status !== 'failed') entryRows.push(['Last problem', error])

  const printingRows: [string, ReactNode][] = [
    ['Set', `${payload.setName || 'Unknown set'} (${payload.set.toUpperCase()})`],
    ['Collector number', payload.collectorNumber],
  ]
  const sourceRows: [string, ReactNode][] = []
  if (printing) {
    const prices = finishesOf(printing)
      .map((f) => {
        const price = priceFor(printing, f)
        return `${FINISH_LABELS[f]} ${price ? `$${price}` : '—'}`
      })
      .join(' · ')
    printingRows.push(
      ['Printed language', languageText(printing.lang)],
      ['Layout', words(printing.layout)],
    )
    if (printing.border) printingRows.push(['Border', words(printing.border)])
    if (printing.effects) {
      printingRows.push(['Frame effects', printing.effects.map(words).join(', ')])
    }
    sourceRows.push(['Released', printing.released], ['Prices in card data', prices])
    if (printing.kind === 'card' && printing.rank !== undefined) {
      sourceRows.push([game.text.rankLabel, printing.rank])
    }
  } else if (payload.details) {
    printingRows.push([game.text.detailsLabel, payload.details])
  }

  return (
    <Modal
      labelledBy={titleId}
      dialogRef={dialogRef}
      className="w-[min(48rem,calc(100vw-2rem))]"
      onClose={onClose}
    >
      <div className="flex max-h-[calc(100dvh-2rem)] flex-col">
        <header className="flex items-start gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <div className="mr-auto">
            <h2 id={titleId} className="text-lg font-bold">
              {payload.name}
            </h2>
            <div className="mt-0.5 flex flex-wrap gap-1">
              <span className="rounded bg-amber-200 px-1.5 text-xs font-semibold text-amber-950">
                {payload.kind}
              </span>
              {badges.map((badge) => (
                <span key={badge} className="rounded bg-slate-200 px-1.5 text-xs dark:bg-slate-700">
                  {badge}
                </span>
              ))}
            </div>
          </div>
          <button
            type="button"
            aria-label="Close"
            className="size-8 shrink-0 cursor-pointer rounded-full border border-slate-400 dark:border-slate-500"
            onClick={close}
          >
            ✕
          </button>
        </header>
        <div className="grid min-h-0 items-start gap-4 overflow-y-auto p-4 sm:grid-cols-[minmax(0,18rem)_1fr]">
          <div className="mx-auto w-full max-w-72">
            <Images urls={images} name={payload.name} />
          </div>
          <div className="flex flex-col gap-4">
            {faces.map((face, i) => (
              <section key={i}>
                <h3 className="font-semibold">{face.name}</h3>
                <p className="text-sm">{face.typeLine}</p>
                <p className="text-sm font-medium">
                  {[face.pt, face.colors].filter(Boolean).join(' · ')}
                </p>
                {face.text && <p className="mt-1 text-sm whitespace-pre-line">{face.text}</p>}
              </section>
            ))}
            <Rows title="Your entry" rows={entryRows} />
            <Rows title="Printing" rows={printingRows} />
            {!printing && (
              <p className="text-sm text-muted">
                This printing isn’t in the loaded card data, so only the details saved with the
                entry are shown.
              </p>
            )}
            <Rows title={game.source.name} rows={sourceRows}>
              <a
                className="mt-1 inline-block text-sm underline"
                href={payload.cardUrl}
                target="_blank"
                rel="noreferrer"
              >
                Open on {game.source.name}
              </a>
            </Rows>
          </div>
        </div>
      </div>
    </Modal>
  )
}
