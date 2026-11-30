import { useId, useRef, useState } from 'react'
import { usePanelImage } from '../hooks/usePanelImage.ts'
import { useReplay } from '../hooks/useReplay.ts'
import {
  defaultFinish,
  defaultLanguage,
  FINISH_LABELS,
  finishesOf,
  LANGUAGES,
  languageChoices,
} from '../lib/cards.ts'
import type { Condition } from '../lib/cards.ts'
import type { CardData } from '../lib/data/load.ts'
import type { Finish, Printing } from '../lib/data/types.ts'
import { copyPayload } from '../lib/entryPayload.ts'
import { sheetKey } from '../lib/sheets/queue.ts'
import type { EntryPayload } from '../lib/sheets/transport.ts'
import { sameSetVersions, versionLabel } from '../lib/versions.ts'
import { CONTROL_CLASS } from './controlClass.ts'
import { Field } from './Field.tsx'
import { Modal } from './Modal.tsx'
import { PrintingImage } from './PrintingImage.tsx'
import { VariantFields } from './VariantFields.tsx'

interface Props {
  /** The entry being repeated. */
  original: EntryPayload
  data: CardData | null
  /** The original's printing, if the loaded card data has it. */
  printing: Printing | null
  /** Returns false if the entry couldn't be queued. */
  onAdd: (payload: EntryPayload, printing: Printing | null) => boolean
  onClose: () => void
}

/** Confirms adding one more card, which may differ a little from the original. */
export function ConfirmRepeat({ original, data, printing, onAdd, onClose }: Props) {
  const [versionId, setVersionId] = useState(original.scryfallId)
  // What you picked is kept, even while a version can't offer it.
  const [wantedFinish, setWantedFinish] = useState<Finish>(original.finish)
  const [condition, setCondition] = useState(original.condition as Condition)
  const [chosenLanguage, setChosenLanguage] = useState<string | null>(null)
  const [blocked, setBlocked] = useState(0)
  const [failed, setFailed] = useState(false)
  const [brokenImage, setBrokenImage] = useState(false)

  const dialogRef = useRef<HTMLDialogElement>(null)
  const addRef = useRef<HTMLButtonElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const added = useRef(false)
  const titleId = useId()

  const versions = data && printing ? sameSetVersions(data, printing) : []
  const version = versions.find((v) => v.id === versionId) ?? printing
  const isOriginal = versionId === original.scryfallId

  let finishes: Finish[] = version ? finishesOf(version) : [original.finish]
  // The card data may have changed since; what was added stays on offer.
  if (isOriginal && !finishes.includes(original.finish)) finishes = [...finishes, original.finish]
  const finish =
    !version || finishes.includes(wantedFinish) ? wantedFinish : defaultFinish(version)

  let language = chosenLanguage ?? original.language
  if (chosenLanguage === null && !isOriginal && version) {
    // A language that only came from the original's printing doesn't carry over.
    const base = printing && printing.lang !== 'en' ? 'en' : original.language
    language = defaultLanguage(version, base)
  }
  const offered = version ? languageChoices(version) : LANGUAGES
  const languages = offered.includes(language) ? offered : [...offered, language]

  const payload = copyPayload(original, version, data?.sets ?? null, {
    finish,
    condition,
    language,
  })
  const sameRow = sheetKey(payload) === sheetKey(original)

  const image = usePanelImage(version)
  useReplay(bodyRef, blocked, 'animate-shake')
  // The original was seen when it was added; a different version hasn't been yet.
  const waitingForImage = !isOriginal && image.status === 'loading'
  const warning = blocked && waitingForImage ? 'Not added yet — image loading' : ''

  const close = () => dialogRef.current?.close()

  const confirm = () => {
    if (added.current) return
    if (waitingForImage) {
      setBlocked((n) => n + 1)
      return
    }
    if (!onAdd(payload, version)) {
      setFailed(true)
      return
    }
    added.current = true
    close()
  }

  return (
    <Modal
      labelledBy={titleId}
      dialogRef={dialogRef}
      initialFocus={addRef}
      className="w-[min(34rem,calc(100vw-2rem))]"
      onClose={onClose}
    >
      <div ref={bodyRef} className="max-h-[calc(100dvh-2rem)] overflow-y-auto p-4">
        <h2 id={titleId} className="text-lg font-bold">
          Add 1 more copy?
        </h2>
        <div className="mt-3 grid items-start gap-4 sm:grid-cols-[13rem_1fr]">
          <div className="mx-auto w-full max-w-64">
            {version ? (
              <PrintingImage
                printing={version}
                setName={data?.sets.get(version.set)?.name}
                status={image.status}
                onLoad={image.onLoad}
                onError={image.onError}
              />
            ) : original.imageUrl && !brokenImage ? (
              <img
                src={original.imageUrl}
                alt={original.name}
                className="aspect-[5/7] w-full rounded-xl bg-slate-200 dark:bg-slate-800"
                onError={() => setBrokenImage(true)}
              />
            ) : (
              <p className="py-8 text-center text-sm text-slate-500">Image unavailable</p>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <div>
              <p className="font-semibold">{payload.name}</p>
              <p className="text-sm text-slate-500">
                {payload.setName || 'Unknown set'} · {payload.set.toUpperCase()} #
                {payload.collectorNumber}
              </p>
            </div>
            {versions.length > 1 && data ? (
              <Field label="Version">
                <select
                  className={CONTROL_CLASS}
                  value={versionId}
                  onChange={(e) => {
                    setVersionId(e.target.value)
                    setBlocked(0)
                  }}
                >
                  {versions.map((v) => (
                    <option key={v.id} value={v.id}>
                      {versionLabel(v, data.sets)}
                    </option>
                  ))}
                </select>
              </Field>
            ) : (
              <div className="text-sm">
                <p>Version</p>
                <p className="font-medium">
                  {version && data
                    ? versionLabel(version, data.sets)
                    : `#${original.collectorNumber}`}
                </p>
              </div>
            )}
            <VariantFields
              finishes={finishes}
              finish={finish}
              finishLocked={!version}
              condition={condition}
              languages={languages}
              language={language}
              onFinish={setWantedFinish}
              onCondition={setCondition}
              onLanguage={setChosenLanguage}
            />
            {finish !== wantedFinish && (
              <p role="status" className="text-sm font-medium text-amber-700 dark:text-amber-300">
                {FINISH_LABELS[wantedFinish]} isn’t available for this version, so{' '}
                {FINISH_LABELS[finish]} is selected.
              </p>
            )}
            <p className="text-sm">
              Deck: <span className="font-semibold">{original.deck}</span>
            </p>
            <p className="text-sm">
              Price:{' '}
              <span className="font-semibold">
                {payload.priceUsd ? `$${payload.priceUsd}` : 'Not available'}
              </span>
            </p>
            <p role="status" className="text-sm text-slate-500">
              {sameRow
                ? 'Adds to the same sheet row.'
                : 'Differs from this entry, so it uses a different sheet row.'}
            </p>
          </div>
        </div>
        <p
          role="alert"
          className={
            warning || failed
              ? 'mt-3 rounded-md bg-amber-200 px-2 py-1 text-sm font-semibold text-amber-950'
              : 'sr-only'
          }
        >
          {failed ? 'Not added: the save queue couldn’t be stored.' : warning}
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            className="cursor-pointer rounded-md border border-slate-300 px-4 py-2 dark:border-slate-700"
            // Here and below, a second click is left over from the double-click
            // that opened this.
            onClick={(e) => {
              if (e.detail <= 1) close()
            }}
          >
            Cancel
          </button>
          <button
            ref={addRef}
            type="button"
            className="cursor-pointer rounded-md bg-indigo-600 px-4 py-2 font-semibold text-white"
            onClick={(e) => {
              if (e.detail <= 1) confirm()
            }}
          >
            Add 1 copy
          </button>
        </div>
      </div>
    </Modal>
  )
}
