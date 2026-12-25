/** How a printing's set and number, and what tells its copies apart, read in the app. */
import { game } from '../games/current.ts'

/** A set code in capitals, or nothing for a game whose codes mean nothing to read, such as a comic's series. */
export const setCode = (code: string): string => (game.noSetCodes ? '' : code.toUpperCase())

/** "MH3 #12", or just "#12" where set codes aren't shown. Nothing for a die, which has neither. */
export const codeAndNumber = (code: string, num: string): string =>
  [setCode(code), num && `#${num}`].filter(Boolean).join(' ')

interface Copy {
  set: string
  /** Shown in place of the code and number where there are none. */
  setName?: string
  collectorNumber: string
  /** As it should read. */
  finish: string
  condition: string
  language: string
}

/** "MH3 #12 · Foil · LP · ja", or "Coral Elves · LP" for a die. */
export const copyText = ({ set, setName, collectorNumber, finish, condition, language }: Copy, separator = ' · '): string =>
  [codeAndNumber(set, collectorNumber) || setName, ...(game.conditionOnly ? [condition] : [finish, condition, language])]
    .filter(Boolean)
    .join(separator)

/** For messages about the sheet's rows, which show every game's set codes: "MH3 #12", or a die's "Coral Elves". */
export const rowPlace = (set: string, num: string, setName: string): string =>
  num ? `${set.toUpperCase()} #${num}` : setName || set.toUpperCase()
