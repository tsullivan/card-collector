/** Keyboard shortcuts for the help popover, by mode. */

/** Search and build's keys. */
export const BUILD_SHORTCUTS: [string, string][] = [
  ['3x or 3, then a space', 'Set the quantity (1–99). Backspace at the start removes it'],
  ['soi', 'List everything in a set'],
  ['bolt m10', 'Only that name’s printings in that set'],
  ['m10 146', 'Find a printing by set and collector number'],
  ['↑ ↓', 'Move through suggestions'],
  ['Enter in search', 'Open the printings'],
  ['← → ↑ ↓ in the grid', 'Move the highlight'],
  ['Tab, Shift+Tab', 'Go through the printings, one by one'],
  ['Enter in the grid', 'Add with the panel’s settings'],
  ['Shift+Enter', 'Edit the details first; Enter there adds'],
  ['Option/Alt+F', 'Change finish'],
  ['Esc on a printing', 'Go back to the filter'],
  ['Esc in the filter', 'Clear the filter, then go back to search'],
  ['⌘/Ctrl+Z in an empty field', 'Undo the last entry'],
  ['/', 'Focus search (outside text fields)'],
  ['?', 'Show these shortcuts (outside text fields)'],
]

/** View and manage's keys. */
export const VIEW_SHORTCUTS: [string, string][] = [
  ['bolt, human, legendary, token, m10', 'Show only the cards that match, as you type'],
  ['↓ ↑ in search', 'Choose a suggestion'],
  ['Enter in search', 'Show only the chosen card, printing or set; with none chosen, go to the list'],
  ['Esc in search', 'Clear the search'],
  ['← → ↑ ↓ in the filter', 'Pick a card, then move to the next one'],
  ['Enter in the filter', 'Select or unselect the picked card'],
  ['Tab, Shift+Tab', 'Go through the cards, after the list’s buttons'],
  ['← → ↑ ↓ on a card', 'Go to the next card'],
  ['Space or Enter on a card', 'Select or unselect it'],
  ['Esc on a card', 'Go back to the filter'],
  ['Esc in the filter', 'Clear the filter, then show the whole deck, then go back to search'],
  ['/', 'Focus search (outside text fields)'],
  ['?', 'Show these shortcuts (outside text fields)'],
]
