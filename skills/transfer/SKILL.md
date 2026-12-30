---
name: transfer
description: Plan moving or trading Magic cards between decks (tabs) of the Tim MTG Collection Google Sheet. Use when asked to move, transfer or trade cards between decks, empty a box into a deck, or work out what to move. Agents plan the moves; Tim carries them out in the app.
---

# Moving cards between decks

**Agents plan transfers. They never carry them out.** Tim carries out every move in the app
(mtg_typeahead), which checks each row, logs one `Log` row per moved card and offers per-card
undo.

## Never write a move yourself

Don't change deck tabs or the `Log` tab to move cards, even though the Sheets MCP could:

- no `update_values`, `append_values`, `batch_clear_values` or `insert_dimension` on a deck tab or `Log`;
- no `update_spreadsheet` requests (`updateCells`, `appendCells`, `deleteDimension`) on them.

Direct edits skip the app's Key checks, leave no `Log` rows and can't be undone from the app. If
someone asks you to just do it, explain this and give them the move list instead.

## The sheet

- **Spreadsheet:** Tim MTG Collection. Its ID is in `skills/sheet-ids.local`, which git ignores.
  If that file is missing, ask Tim for the sheet's link or ID. Never write the ID in a file git tracks.
- **Deck tabs** have 17 columns, A–Q: Name, Kind, Details, Set, Set Name, Collector #, Finish,
  Condition, Language, Quantity (J), Price USD (each), Scryfall ID, Scryfall URL, Image URL,
  First Added, Last Updated, Key (Q, hidden).
- **Key** is `scryfallId|finish|condition|language`, such as `abc…|nonfoil|NM|en`. A row is the
  same card in two decks only when the Keys match. Match on Key, not on name.
- **A deck can have several rows with one Key.** Each add makes its own row, dated in First Added,
  so add up the quantities of all rows with a Key to count a deck's copies. Older rows may hold
  copies added at different times.
- **`Log`** has ID, Time, Operation, Entry, Key, Before, After, Status, Result. A transfer writes
  one row per moved row: Operation `transfer`, ID `<transfer id>#<n>`, Before/After are the
  source deck's copies over all rows with that Key, and Entry and Result are JSON with both decks.
- Tabs that don't start with the deck header (such as wish lists) aren't decks. The app can't
  move cards into or out of them.

## Planning a transfer

1. List the tabs with `get_spreadsheet` (fields `sheets.properties.title`).
2. Read each deck you need with `get_values` on `'<tab>'!A1:Q`.
3. Work out the moves. For each one, give the card name, set and collector number, finish,
   condition, language, and how many to move. Check that the source rows have that many between
   them. If it matters which copies move, give their First Added too.
4. Give Tim the list grouped by **source → destination**, with the total number of cards for each
   group. One group is one transfer in the app.

**Limits for one transfer:**
- one source deck and one destination deck;
- up to 200 rows;
- up to 999 copies of one card;
- the destination must already be a deck in the app. If it isn't, Tim makes it first with
  **New deck…** in the app.

## How Tim carries it out

1. In the app, switch to **Trade** and choose the source deck.
2. Check the cards to move. The filter and search narrow the list.
3. Choose **Transfer…**, pick the destination deck and change any quantities that aren't moving
   every copy.
4. Choose **Transfer**. The app re-reads both decks first. If a row now has fewer cards than the
   dialog showed, it refuses and nothing changes. Refresh and try again.
5. Each moved card shows in **Recent transfers**, with its own **Undo**.

## Afterwards

When Tim says a transfer is done, check it:

- read both tabs again with `get_values`;
- read the newest rows of `Log` and look for Operation `transfer`;
- report anything that doesn't match the plan. Don't fix it with a direct edit: suggest Undo or
  another transfer in the app.
