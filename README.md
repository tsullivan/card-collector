# Card Collector MTG

A local app for typing a physical Magic: The Gathering collection into a private Google Sheet. Type
a few letters, press Enter, check the printing, and press Enter again. Saving happens in the
background. You sign in with Google and choose which spreadsheet the cards go to, so one person or
several (on the same computer) can each use their own sheet.

The same app also runs as **Card Collector Pokémon**. See [Pokémon](#pokémon). The rest of this
page describes the Magic one.

## Setup

Needs Node 26 (`nvm use` reads `.nvmrc`).

```sh
npm install
npm run dev
```

The first `npm run dev` downloads Scryfall's daily card file (about 81 MB) and builds the card
index. Open <http://localhost:5173> in Chrome. The address is fixed, because Google only accepts
sign-ins from the address you register. Until Google is set up (next section), the app says so.

| Command | What it does |
|---|---|
| `npm run dev` | Refreshes card data if needed, then starts the app |
| `npm run data` | Refreshes card data only |
| `npm test` | Runs the tests. They never contact Scryfall or Google |
| `npm run build` | Type-checks and bundles (see the warning below) |
| `npm run preview` | Serves the built app at <http://localhost:5173>. Stop `npm run dev` first |
| `npm run lint` | Lints |

## Card data

`npm run data` runs by hand and before every `npm run dev`. It builds `public/data/mtg/` and keeps
the downloaded files in `data-cache/mtg/`.

- Within 24 hours of the last successful check, it uses no network.
- After that, it asks Scryfall for the bulk file list and set list, and downloads the card file
  only if it has changed.
- It also rebuilds from the cached files on a new day, so newly released cards appear.
- If anything fails, the old index is kept and the app still starts. After a "429 rate limited"
  reply, it makes no API requests for 5 minutes.

A running tab doesn't switch data, so reload after a refresh. The header warns you if the last
successful check is more than 48 hours old.

The browser makes no requests to `api.scryfall.com`. Searching uses the local index; images come
from Scryfall's file servers.

If a build is rejected because the card or token count dropped by more than 10% and you know the
drop is real, delete `data-cache/mtg/state.json` and run `npm run data` again.

## Google sign-in and sheets

The app signs in with your Google account and saves through the Google Sheets API. It has no server
and no shared secret. It can only open spreadsheets you choose in Google's file picker, or make
itself (Google's `drive.file` permission). It can't browse the rest of your Drive.

### One-time setup (about 20 minutes)

1. In the [Google Cloud console](https://console.cloud.google.com/), create a project. Under
   **APIs & Services → Library**, enable the **Google Sheets API** and the **Google Picker API**.
2. Open **Google Auth Platform** (older consoles call it the OAuth consent screen). The first visit
   starts a **Project configuration** wizard:
   - Give the app a name and your email as the support and contact address.
   - **Audience:** choose **External**. **Internal** needs a Google Workspace organization, so a
     personal Gmail project can't use it.
   - Afterwards, on the **Audience** page, leave the publishing status as **Testing** and add every
     Google account that will sign in under **Test users**, e.g. yours and Henry's. Only listed
     accounts can sign in.
   - On the **Data Access** page, select **Add or remove scopes** and add `…/auth/drive.file`,
     `openid` and `…/auth/userinfo.email`. Select **Update**, then **Save**. All three are
     non-sensitive, so Google needs no review.
3. On the **Clients** page, **Create client**, type **Web application**. Under **Authorized
   JavaScript origins**, add `http://localhost:5173`. Leave redirect URIs empty. Copy the client ID.
4. **APIs & Services → Credentials → Create credentials → API key**. Under **Application
   restrictions** choose **Websites** and add `http://localhost:5173/*`. Under **API restrictions**
   choose **Restrict key** and tick only the **Google Picker API**. Select **Save**.
5. Find the **project number** (digits) on the project dashboard's Project info card.
6. Copy `.env.example` to `.env.local` and fill in `VITE_GOOGLE_CLIENT_ID`, `VITE_GOOGLE_API_KEY`
   and `VITE_GOOGLE_APP_ID` (the project number). Restart `npm run dev`.

Google shows "Google hasn't verified this app" when you sign in, because the app stays in Testing
mode. That's expected for a personal app: choose **Advanced**, then continue. Leave the Google Drive
box ticked, or the app refuses the sign-in. In Testing mode, Google ends a test user's permission
seven days after they agree to it, so expect to see this screen again about weekly.

### Using it

- **Sign in with Google** on the first screen. The sign-in lasts about an hour and is never saved to
  disk. Close the page and you sign in again.
- **Choose a sheet:** pick a spreadsheet in Google Drive, or **Create a new sheet**, which makes one
  with the `Collection` and `Log` tabs. The sheet icon in the header opens a small menu that shows the
  current sheet and account, switches sheets, chooses another, switches Google account, or signs
  out. Sheets used lately are listed under **Switch to**.
- **Switching Google account** always goes back to choosing a sheet, so one person's cards can't go
  into another's sheet. Each account sees only its own recent sheets.
- **Sign out** forgets the sign-in on this page. It doesn't take away the app's access to the sheets
  you chose, so they don't need choosing again. To remove that access, remove the app from the
  third-party apps list in your Google Account's **Security** page. Expect to choose each sheet
  again afterwards.
- **When the sign-in ends** (about hourly), saving pauses and cards keep queuing. A red banner
  offers **Reconnect**, and the header shows how long is left. Google only allows a new sign-in
  from a click, so it can't be renewed in the background. Pressing Reconnect sends everything that
  was waiting.
- **Decks are per sheet.** Each sheet has its own deck tabs, deck menu and selected deck.
- A sheet someone else owns must be shared with that account as an **Editor** before it can be
  picked.
- **If the app can't open a sheet** (deleted, unshared, or not chosen in this account's picker),
  its entries wait behind a red banner. Entries for other sheets keep saving. The banner offers
  **Choose from Google Drive…**, **Try again** and **Don't save them**.

### Moving from the Apps Script version

1. Before upgrading, make sure Recent Entries shows everything as saved.
2. Sign in, then choose your existing sheet. Its rows, hidden `Key` column and `Log` history keep
   working, so adding to a card you already have still raises that row's quantity.
3. Entries from before the change have no sheet recorded. They stay in Recent Entries, but can't be
   undone or repeated from the app. Fix any of those rows in the sheet by hand. Any that were still
   waiting are marked not saved, so enter them again. One the old version may have saved says to
   check the sheet instead.
4. The deck you had selected carries over to the first sheet you open.
5. In the sheet's Apps Script editor, use **Deploy → Manage deployments → Archive**, so the old web
   address and token stop working. The script and the app shouldn't both write to one sheet. Then
   `apps-script/` and the old `VITE_SHEETS_*` settings can be deleted.

> **Note:** the browser holds the access token and the sheet is written by the page itself, so run
> the app only on your own computer. The API key and client ID aren't secrets, but don't host or
> share `dist/`: it contains a copy of the card index.

### How saving works

- Entries wait in a queue in the browser's storage and are sent one at a time, each to **its own
  sheet**, whichever sheet is chosen now. Retries reuse the same ID.
- Each entry is one read and one write. The write adds the entry's row change and its `Log` row in
  the same batch, and Google applies a batch all or nothing. A retry that finds its ID in `Log`
  gets the first answer back, so nothing is counted twice, even if a reply was lost. Don't delete
  rows from `Log`.
- If a save gets no answer at all (a timeout or a dropped connection), Google may still be applying
  it. So the app waits 90 seconds from the first try before sending it again. If the retry then
  finds the entry was applied twice, it says to check that card.
- **Don't sort a deck tab, or insert or delete rows in it, while cards are saving.** The app finds
  a card's row, then writes to that row number. If the rows move in between, another card's row
  could be changed or deleted. After changing or deleting a row, the app reads it back. If it held
  a different card, the entry says what to check.
- Adding the same printing with the same finish, condition and language raises that row's quantity.
  The hidden `Key` column is how rows are matched, so leave it alone.
- Saves are two or three Sheets requests each. Google allows 60 reads and 60 writes a minute per
  user, far more than typing cards uses. If it asks the app to slow down, entries wait and retry.
- The app only writes to tabs with its header row (`Name … Key`), `Collection` included, or to empty
  ones. It never writes into a tab that has your other data. If `Log` holds something else, nothing
  is saved to that sheet until you rename that tab; the app then makes its own `Log`.
- Don't edit a row by hand while its save is failing. If the app can't tell whether an interrupted
  change was applied, the entry says to check the row. It won't guess.
- Queued entries belong to one browser and one address. Only one tab can enter cards at a time; a
  second tab waits and takes over when the first closes.

### Decks

The **Deck** menu at the top right, next to the save status, chooses where new cards go. Each deck
is a tab with the same columns as `Collection`, which is the default deck. The app remembers the
deck you chose for each sheet.

- **New Deck…** asks for a name. The tab is made when the deck's first card or description is saved.
- **Sync decks from sheet** matches the menu to the sheet: new deck tabs are added, and deleted ones
  are removed. This also happens when you sign in or change sheets. Only tabs with the app's header
  row count, so your other tabs are left alone. If the sheet can't be reached, the menu doesn't
  change.
- Some decks stay in the menu without a tab: new decks with no saved cards yet, decks with entries
  that are still saving or need checking, and the deck that's selected. If you deleted the selected
  deck's tab, choose another deck. Otherwise, adding a card creates the tab again. So does Undo or
  **+1** on one of its old entries.
- Recent Entries covers every sheet and deck. Cards for another sheet are tagged with its name, and
  cards outside Collection with their deck. Undo and **+1** use the entry's own sheet and deck.
- Don't rename a deck tab while its entries are still saving. Those entries would create a new tab
  with the old name.

### Search and Trade

The button at the top left shows the current mode's icon in purple, and opens a menu for switching between
the two modes: an eye for Search, and a hand offering a card for Trade. The app remembers the last one.

- **Search** is for entering cards, as described above.
- **Trade** reads the deck chosen in the **Deck** menu from the sheet and shows its
  cards, with the number of copies on each.
  - As you type in the search box, the list shows only the cards that match every word: name,
    type line (`human`, `legendary`, `enchantment`, `token`), set code or number, such as
    `goblin m10`. When nothing matches, the list is empty. Esc clears the search.
  - The search box also suggests cards in the deck. Choose one with the arrow keys and Enter, or
    click it, to show only that card, printing or set; the chip next to the deck name shows the
    whole deck again. Enter with no suggestion chosen goes to the list and keeps the words.
  - The filter matches the same things, and also the row's finish, condition and language, such
    as `foil`, `lp` or `ja`.
  - The type lines and colors come from the card data, so after updating, `npm run data` (or
    `npm run dev`) rebuilds it once.
  - **info**, after the card count, on empty decks too, shows the whole deck's totals, whatever the list is filtered
    to: its value at the card data's prices (or the sheet's price, when there's none today), how
    many lands, creatures, artifacts, other spells and tokens it holds, the lands by type line,
    and the colors of its nonland cards. Each card counts as one type, by its front face.
  - The same place holds the deck's description, which you type yourself: choose **Add** or
    **Edit**, then **Save** (or ⌘/Ctrl+Enter). Unsaved text is kept if you close it, until you
    switch decks or modes, or reload. The description is saved as a note on the deck tab's first
    cell, so it stays with a renamed tab, and Google Sheets shows it when you hover over `Name`.
  - Hover over **info**, or move to it with the keyboard, to see the description without opening
    anything. Esc hides it. It's read once; opening **info** or choosing **Refresh** reads it again.
  - Click a card, or move to it with the keyboard, to show it and its sheet row in the side panel.
    The panel can't change anything. No card is picked when the list opens.
  - Hover over a card, or move to it with the keyboard, to show its checkbox. Checked cards keep
    their checkbox showing.
  - With the keyboard, Tab past the list's buttons, then Tab and Shift+Tab go through the cards one
    by one. Space or Enter checks the card with focus. The arrow keys also move between cards, and
    Esc goes back to the filter. From the filter, the arrow keys pick a card and move
    to the next one, and Enter checks the picked card.
  - **Transfer…** opens a dialog for choosing the deck to move the checked cards to, and how many of
    each. It starts with every copy. See [Moving cards between decks](#moving-cards-between-decks).
  - The list doesn't update by itself after you add cards. Choose **Refresh**. While entries for the
    deck are still saving, the list header says so.

### Moving cards between decks

In **Trade**, check the cards, choose **Transfer…**, pick the deck to move them to and
change any quantities. **Transfer** writes the move straight away, and the dialog says **Moving…**
until the sheet answers.

- **Limits:** one source deck and one destination deck per transfer, up to 200 rows and 999 copies
  of one card. The destination must be a deck in the **Deck** menu; make a new one with
  **New deck…** first.
- **Checked first:** the app reads both decks again just before writing. If a row is gone, or has
  fewer cards than the dialog showed, nothing changes and the dialog says why. The deck is read
  again so you can see what changed.
- **What changes:** a row the destination already has gets the cards added. Otherwise the new row
  is a copy of the source row (set, links, price, First Added), with its own quantity. A source row
  that reaches 0 is deleted. Everything, including the Log rows, is one write that happens
  completely or not at all.
- **The Log:** each moved card gets its own row, with Operation `transfer` and ID
  `<transfer id>#<n>`. Before and After are the source deck's quantities. Entry says where the card
  went, and Result has both decks' quantities before and after. An undo's Entry names the row it
  undoes in `undoOf`.
- **Recent transfers**, beside the deck, lists each transfer and its cards. **Undo** on a card moves
  just that card back. The list is kept in this browser, for the latest 50 transfers.
- **When the answer is unclear** (no reply, or a network error), the transfer shows as not
  confirmed. **Retry** sends it again with the same ID: if the Log already has it, nothing moves
  twice. After a lost reply, Retry waits a minute or two, because Google may still be saving it.
  If rows were moved in the sheet while the transfer saved, it says to check the sheet by hand;
  **Dismiss** clears that once you have.
- **Agents** (Claude with the Sheets MCP) plan transfers but don't make them. See
  `skills/transfer/SKILL.md`.

## Keyboard

Press `?` outside a text field, or use the header button, to see this in the app.

| Keys | Action |
|---|---|
| `3x bolt`, `3 bolt` | Set the quantity (1–99). Backspace at the start removes it |
| `soi`, `dom`, `msh` | List everything in a set: cards, then its tokens. The grid filter then matches names and numbers |
| `bolt m10`, `m10 bolt` | Only that name's printings in that set |
| `m10 146`, `tm10 1`, `plst CLB-187` | Find a printing by set and collector number |
| Enter in search | Open the printings |
| Arrows in the grid | Move the highlight |
| Tab, Shift+Tab | Go through the printings one by one; the one with focus is highlighted |
| Enter in the grid | Add |
| Shift+Enter | Edit the details first; Enter there adds |
| Option/Alt+F | Change finish |
| Esc on a printing | Go back to the filter |
| Esc in the filter | Clear the filter, then go back to search |
| Cmd/Ctrl+Z in an empty field | Undo the last entry |
| `/` | Focus search |

Enter adds the highlighted printing right away; it doesn't wait for the image. The panel names the
set and collector number while the image loads, and if the image fails or takes more than 5
seconds, the printing's details appear in its place.

## Looking at the interface with fake data (dev only)

`npm run dev:fake` (Pokémon: `npm run dev:pokemon:fake`, port 5176) starts a second dev server at `http://localhost:5174` with a pretend Google:
no sign-in, no real sheets, nothing written anywhere. It uses its own address, so its settings and
queue stay separate from the real app's. Add `?fake=` with any of these, separated by commas:

| Value | Effect |
|---|---|
| `signedin` | Starts signed in, with a sheet chosen |
| `longname` | Long sheet and deck names |
| `decks` | Twelve decks |
| `expired` | The sign-in ends a few seconds after the page loads |

Tim's Collection, Hit List and Night Shift decks hold sample cards from the loaded card data, for
Trade. One Collection row's printing isn't in the card data, to show how such a row
looks.

Without `signedin`, you start at the sign-in screen, and **Choose from Google Drive…** picks a
pretend "Henry MTG Collection". Fake mode is left out of production builds.

## Games

Each game has its own folder, `src/games/mtg/` and `src/games/pokemon/`. The rest of the app works
for any collectible card game and imports the game only as `@game`. The `GAME` environment variable
picks the folder (`mtg` if unset) for `npm run dev`, `npm run dev:fake`, `npm run data` and
`npm run build`. The `:pokemon` commands set it for you.

A game's folder holds:

| File | What it gives |
|---|---|
| `meta.ts` | Name, ports, card source and kinds (Magic: card and token). Read by Node too |
| `source.ts` | Where the card data comes from, and how each record becomes a printing |
| `index.ts` | Logo, wording, finishes, languages, set + number form and deck info |
| `fake.ts` | Sample sheets for `npm run dev:fake` |

`src/games/types.ts` and `src/games/game.ts` say what each must provide. A printing has the same
fields for every game, so anything special about a card is worked out in `source.ts` when the index
is built, not in the app. TypeScript checks the shared code against `src/games/mtg/` (see `paths`
in `tsconfig.app.json`), and the shared tests use Magic's fixtures. Pokémon's own tests are beside
its code.

### Pokémon

```sh
npm run dev:pokemon
```

It opens at <http://localhost:5175>. Before the first sign-in, add that address to the same Google
Cloud project as Magic:

1. **Google Auth Platform → Clients** → your web client → **Authorized JavaScript origins**: add
   `http://localhost:5175`.
2. **APIs & Services → Credentials** → your API key → **Websites**: add `http://localhost:5175/*`.

`.env.local` stays as it is. Then sign in and choose **Create a new sheet**. Keep Pokémon in its own
spreadsheet: the app won't write into a tab made for Magic, or the other way round.

| Command | What it does |
|---|---|
| `npm run dev:pokemon` | Refreshes card data if needed, then starts the app |
| `npm run data:pokemon` | Refreshes card data only |
| `npm run dev:pokemon:fake` | Pretend sheets at port 5176 |
| `npm run build:pokemon` | Type-checks and bundles into `dist/`, replacing a Magic build |
| `npm run preview:pokemon` | Serves the built app at <http://localhost:5175>. Stop `npm run dev:pokemon` first |

**Card data** comes from [TCGCSV](https://tcgcsv.com/docs), a free daily copy of TCGplayer's sets,
cards, pictures and prices. It's one person's project, not an official TCGplayer service, so it
could change or stop. A refresh asks for each set in turn (about 450 requests, about a minute), at
most once a day. Data is kept in `data-cache/pokemon/` and `public/data/pokemon/`.

**Where it differs from Magic:**

- Set and number: `mew 6` and `mew 006/165` both find Scarlet & Violet 151 number 006. Set codes
  are the ones TCGplayer uses, which mostly match the printed ones.
- Finishes are Normal, Unlimited, Holo, Unlimited holo, Reverse holo, 1st Edition and 1st Edition
  holo. A card offers the ones TCGplayer prices, or Normal, Holo and Reverse holo if it prices none.
- There's no popularity ranking, so names are suggested in alphabetical order.
- The sheet's `Details` column names the version (`Illustration Rare`, `Master Ball Pattern`).
- English cards only.

## Testing sheet failures (dev only)

Add `?faults=` to the URL to make the next requests to Google fail. Separate several with commas.

| Value | Effect |
|---|---|
| `sheets:401x1` | The next request gets HTTP 401, as if the sign-in had ended: saving pauses behind the Reconnect banner |
| `sheets:403x1` | HTTP 403, as if the app had lost access to the sheet: the entry fails with a message |
| `sheets:503x2` | The next two requests get HTTP 503, without reaching Google |
| `sheets:networkx1` | A failure with no readable response |
| `sheets:hangx1` | No reply, to test the 30-second timeout |
| `sheets:lostreplyx1` | **Writes to the sheet**, then throws the reply away |

Each entry makes two or three requests, and the deck list check is the first request after sign-in,
so a fault may land on any of them. Sign in first, then reload with `?faults=`. Only requests to the
Sheets API are affected, not the sign-in.
