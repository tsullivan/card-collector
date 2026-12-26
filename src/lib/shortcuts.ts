/** Keyboard shortcuts for the help popover, by mode. */
import { game } from '../games/current.ts'

const { examples } = game.text
const { card, cards, printing, printings, set } = game.text.words

/** Search mode's keys. */
export const SEARCH_SHORTCUTS: [string, string][] = [
  ['3x or 3, then a space', 'Set the quantity (1–99). Backspace at the start removes it'],
  [examples.set, `List everything in a ${set}`],
  [examples.nameInSet, `Only that name’s ${printings} in that ${set}`],
  ...(examples.setNumber
    ? [[examples.setNumber, `Find a ${printing} by ${set} and collector number`] as [string, string]]
    : []),
  ['↑ ↓ in search', `Move through suggestions; with the ${printings} open, show the suggestions again`],
  ['Enter in search', `Open the ${printings}, or go to them if they’re open`],
  ['Esc in search', `Close the ${printings}; with them closed, clear the search`],
  ['← → ↑ ↓', `Move the highlight: from the filter, a ${printing} or the page, but not from search or other fields`],
  ['Tab, Shift+Tab', `Go through the ${printings}, one by one`],
  [`Typing on a ${printing}`, 'Type in the filter'],
  ['Enter in the grid', 'Add with the panel’s settings'],
  ['Shift+Enter', 'Edit the details first; Enter there adds'],
  ...(game.conditionOnly ? [] : [['Option/Alt+F', 'Change finish'] as [string, string]]),
  [`Esc on a ${printing}`, 'Go back to the filter'],
  ['Esc in the filter', 'Clear the filter, then go back to search'],
  ['⌘/Ctrl+Z in an empty field', 'Undo the last entry'],
  ['/', 'Focus search (outside text fields)'],
  ['?', 'Show these shortcuts (outside text fields)'],
]

/** The public site's keys: Trade's, without the ones that change something. */
export const VIEW_SHORTCUTS: [string, string][] = [
  [examples.deckFilter, `Show only the ${cards} that match, as you type`],
  ['← → ↑ ↓', `Pick a ${card}, then move to the next one: from the filter, a ${card} or the page, but not from other fields`],
  ['Tab, Shift+Tab', `Go through the ${cards}, one by one`],
  [`Typing on a ${card}`, 'Type in the filter'],
  [`Esc on a ${card}`, 'Go back to the filter'],
  ['Esc in the filter', 'Clear the filter'],
  ['/', 'Focus the filter (outside text fields)'],
  ['?', 'Show these shortcuts (outside text fields)'],
]

/** Trade mode's keys. */
export const TRADE_SHORTCUTS: [string, string][] = [
  [examples.deckFilter, `Show only the ${cards} that match, as you type`],
  ['← → ↑ ↓', `Pick a ${card}, then move to the next one: from the filter, a ${card} or the page, but not from other fields`],
  ['Enter in the filter', `Select or unselect the picked ${card}`],
  ['Tab, Shift+Tab', `Go through the ${cards}, after the list’s buttons`],
  [`Space or Enter on a ${card}`, 'Select or unselect it'],
  [`Typing on a ${card}`, 'Type in the filter'],
  [`Esc on a ${card}`, 'Go back to the filter'],
  ['Esc in the filter', 'Clear the filter'],
  ['⌘/Ctrl+Z in an empty field', 'Undo the last transfer'],
  ['/', 'Focus the filter (outside text fields)'],
  ['?', 'Show these shortcuts (outside text fields)'],
]
