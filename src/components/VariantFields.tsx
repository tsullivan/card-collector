import { CONDITIONS, FINISH_LABELS } from '../lib/cards.ts'
import type { Condition } from '../lib/cards.ts'
import type { Finish } from '../lib/data/types.ts'
import { CONTROL_CLASS } from './controlClass.ts'
import { Field } from './Field.tsx'

interface Props {
  finishes: Finish[]
  finish: Finish
  finishLocked?: boolean
  finishHint?: string
  condition: Condition
  languages: string[]
  language: string
  onFinish: (finish: Finish) => void
  onCondition: (condition: Condition) => void
  onLanguage: (language: string) => void
}

/** Finish, condition and language: what can differ between copies of a printing. */
export function VariantFields(props: Props) {
  return (
    <>
      <Field label="Finish" hint={props.finishHint}>
        <select
          className={CONTROL_CLASS}
          value={props.finish}
          disabled={props.finishLocked}
          onChange={(e) => props.onFinish(e.target.value as Finish)}
        >
          {props.finishes.map((f) => (
            <option key={f} value={f}>
              {FINISH_LABELS[f]}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Condition">
        <select
          className={CONTROL_CLASS}
          value={props.condition}
          onChange={(e) => props.onCondition(e.target.value as Condition)}
        >
          {CONDITIONS.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </Field>
      <Field label="Language">
        <select
          className={CONTROL_CLASS}
          value={props.language}
          onChange={(e) => props.onLanguage(e.target.value)}
        >
          {props.languages.map((l) => (
            <option key={l}>{l}</option>
          ))}
        </select>
      </Field>
    </>
  )
}
