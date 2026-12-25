import { useId, useRef } from 'react'
import type { ReactNode } from 'react'
import { game } from '../games/current.ts'
import { finishLabel, variantBadges } from '../lib/cards.ts'
import { bandText } from '../lib/bands.ts'
import { setCode } from '../lib/codes.ts'
import type { SetMap } from '../lib/data/sets.ts'
import type { Printing } from '../lib/data/types.ts'
import type { PictureColors } from '../games/game.ts'
import { conditionText, languageText, statusText } from '../lib/entryText.ts'
import { printingFacts } from '../lib/printingFacts.ts'
import type { Entry } from '../lib/sheets/queue.ts'
import { CardDetails } from './CardDetails.tsx'
import { ColorBand } from './ColorBand.tsx'
import { Badges, CardFaces, DetailList } from './Metadata.tsx'
import { Modal } from './Modal.tsx'
import { PICTURE, PICTURE_IMAGE, pictureColors } from './pictures.ts'
import { QueuedImg } from './QueuedImg.tsx'
import { Sides } from './Sides.tsx'
import { SearchLinks } from './SearchLinks.tsx'
import type { SearchTo } from './SearchLinks.tsx'
import { capital, words } from '../lib/words.ts'

interface Props {
  entry: Entry
  /** From the loaded card data. Null if it isn't loaded or no longer has this printing. */
  printing: Printing | null
  sets: SetMap | null
  /** Links to search for the card and its set. */
  search: SearchTo
  /** A link to the entry's card in its deck in Trade. Without it, the deck is only named. */
  trade?: { href: string; onOpen: () => void }
  /** As on the entry in Recent entries: "+1" asks before adding, over this dialog. */
  onRepeat: () => void
  onUndo: () => void
  onClose: () => void
}

const ACTION_CLASS =
  'h-8 shrink-0 cursor-pointer rounded-md border border-slate-400 px-3 text-sm font-medium dark:border-slate-500'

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
      <DetailList rows={rows} className="mt-1 gap-y-0.5" />
      {children}
    </section>
  )
}

function Images({ urls, name, colors }: { urls: string[]; name: string; colors: PictureColors | null }) {
  return (
    <div className="flex flex-col gap-2">
      {(urls.length ? urls : ['']).map((url, i) => (
        <QueuedImg
          key={url}
          url={url}
          priority="dialog"
          size="panel"
          alt={urls.length > 1 ? `${name}, face ${i + 1}` : name}
          className={`w-full rounded-xl ${PICTURE}`}
          imageClassName={PICTURE_IMAGE}
          colors={colors}
        />
      ))}
    </div>
  )
}

/** Everything readable about one entry, in a modal dialog. */
export function EntryDetails({ entry, printing, sets, search, trade, onRepeat, onUndo, onClose }: Props) {
  const { payload, createdAt, error, status } = entry.item
  const dialogRef = useRef<HTMLDialogElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const titleId = useId()

  const close = () => dialogRef.current?.close()

  const badges = printing ? variantBadges(printing) : []
  const images = printing?.images.length
    ? printing.images.map((i) => i.large)
    : [payload.imageUrl].filter(Boolean)

  const entryRows: [string, ReactNode][] = [
    [
      capital(words().deck),
      trade ? (
        <a
          className="font-medium underline"
          href={trade.href}
          onClick={(event) => {
            // A new tab, window or download keeps the link's own address.
            if (event.defaultPrevented || event.button !== 0) return
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
            event.preventDefault()
            close()
            trade.onOpen()
          }}
        >
          {payload.deck}
        </a>
      ) : (
        payload.deck
      ),
    ],
    ...(payload.sheetName ? [['Sheet', payload.sheetName] as [string, string]] : []),
    ['Quantity', payload.quantity],
    ...(game.conditionOnly ? [] : [['Finish', finishLabel(payload.finish)] as [string, ReactNode]]),
    ['Condition', conditionText(payload.condition)],
    ...(game.conditionOnly ? [] : [['Language', languageText(payload.language)] as [string, ReactNode]]),
    ...(game.noPrices
      ? []
      : [['Price each, when added', payload.priceUsd ? `$${payload.priceUsd}` : 'Not available'] as [string, ReactNode]]),
    ['Added', new Date(createdAt).toLocaleString(undefined, { timeZoneName: 'short' })],
    ['Status', statusText(entry)],
  ]
  // A failed entry's reason is already part of its status.
  if (error && status !== 'failed') entryRows.push(['Last problem', error])

  const setName = payload.setName || `Unknown ${words().set}`
  const code = setCode(payload.set)
  const printingRows: [string, ReactNode][] = [
    [capital(words().set), code ? `${setName} (${code})` : setName],
    ...(payload.collectorNumber ? [['Collector number', payload.collectorNumber] as [string, ReactNode]] : []),
  ]
  const sourceRows: [string, ReactNode][] = []
  if (printing) {
    const facts = printingFacts(printing)
    printingRows.push(...facts.printing)
    sourceRows.push(...facts.source)
  } else if (payload.details) {
    printingRows.push([game.text.detailsLabel, payload.details])
  }

  return (
    <Modal
      labelledBy={titleId}
      dialogRef={dialogRef}
      // Not "+1" or "Undo", where a stray Enter would change the sheet.
      initialFocus={closeRef}
      className="w-[min(48rem,calc(100vw-2rem))]"
      onClose={onClose}
    >
      <div className="flex max-h-[calc(100dvh-2rem)] flex-col">
        <header className="flex items-start gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <div className="mr-auto">
            <h2 id={titleId} className="text-lg font-bold">
              {payload.name}
            </h2>
            <Badges kind={payload.kind} badges={badges} />
            {bandText(printing?.colors) && (
              <p className="mt-1.5 flex items-center gap-2 text-sm">
                <ColorBand colors={printing?.colors} className="flex h-4 w-16" />
                {bandText(printing?.colors)}
              </p>
            )}
          </div>
          {entry.canRepeat && (
            <button
              type="button"
              aria-haspopup="dialog"
              aria-label={`Add another ${payload.name}`}
              title={`Add another ${payload.name}`}
              className={ACTION_CLASS}
              onClick={(e) => {
                // A second click is left over from the double-click that opened this.
                if (e.detail <= 1) onRepeat()
              }}
            >
              +1
            </button>
          )}
          {entry.canUndo && (
            <button
              type="button"
              className={ACTION_CLASS}
              onClick={(e) => {
                if (e.detail > 1) return
                onUndo()
                // This button goes away, so focus needs somewhere to be.
                closeRef.current?.focus()
              }}
            >
              Undo
            </button>
          )}
          <button
            ref={closeRef}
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
            <Images urls={images} name={payload.name} colors={pictureColors(printing)} />
          </div>
          <div className="flex flex-col gap-4">
            <CardFaces faces={printing?.faces} />
            <Sides sides={printing?.sides} colors={pictureColors(printing)} />
            <Rows title="Your entry" rows={entryRows} />
            <Rows title={capital(words().printing)} rows={printingRows}>
              <SearchLinks
                card={{ printing, name: payload.name, quantity: payload.quantity }}
                sets={sets}
                search={{
                  href: search.href,
                  // The dialog is in the way of the search, so it closes first.
                  onOpen: (target) => {
                    close()
                    search.onOpen(target)
                  },
                }}
              />
            </Rows>
            {!printing && (
              <p className="text-sm text-muted">
                This {words().printing} isn’t in the loaded {words().data}, so only the details saved
                with the entry are shown.
              </p>
            )}
            {/* Such as a comic's writers and characters. */}
            <CardDetails cardId={payload.cardId} />
            {(sourceRows.length > 0 || payload.cardUrl) && (
              <Rows title={game.source.name} rows={sourceRows}>
                {payload.cardUrl && (
                  <a
                    className="mt-1 inline-block text-sm underline"
                    href={payload.cardUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open on {game.source.name}
                  </a>
                )}
              </Rows>
            )}
          </div>
        </div>
      </div>
    </Modal>
  )
}
