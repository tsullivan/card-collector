/** How a printing's set code and number read in the app. */
import { game } from '../games/current.ts'

/** A set code in capitals, or nothing for a game whose codes mean nothing to read, such as a comic's series. */
export const setCode = (code: string): string => (game.noSetCodes ? '' : code.toUpperCase())

/** "MH3 #12", or just "#12" where set codes aren't shown. */
export const codeAndNumber = (code: string, num: string): string => [setCode(code), `#${num}`].filter(Boolean).join(' ')
