# Card Collector

A local app for typing a physical Magic: The Gathering or Pokémon collection into a private Google Sheet. Type
a few letters, press Enter, check the printing, and press Enter again. Saving happens in the
background. You sign in with Google and choose which spreadsheet the cards go to, so one person or
several (on the same computer) can each use their own sheet.

Each game has its own address, and <http://localhost:5173> lets you choose:

- <http://localhost:5173/mtg>: **Card Collector MTG**
- <http://localhost:5173/pokemon>: **Card Collector Pokémon**
- <http://localhost:5173/comics>: **Card Collector Comics**
- <http://localhost:5173/dragondice>: **Card Collector Dragon Dice**

Each keeps its own queue, settings and recent sheets, and they can be open in separate tabs at once.
Where this page speaks of Magic's cards, see [Pokémon](#pokémon) and [Dragon Dice](#dragon-dice) for
the differences.

## Setup

Needs Node 26 (`nvm use` reads `.nvmrc`).

```sh
npm install
npm run dev
```

The first `npm run dev` downloads Scryfall's daily card file (about 81 MB) and Pokémon's card data
(about a minute), and builds both card indexes. Open <http://localhost:5173> in Chrome. The address is fixed, because Google only accepts
sign-ins from the address you register. Until Google is set up (next section), the app says so.

| Command | What it does |
|---|---|
| `npm run dev` | Refreshes card data if needed, then starts the app |
| `npm run data` | Refreshes card data only. `npm run data -- pokemon` (or `mtg`, `comics`, `dragondice`) does one game |
| `npm test` | Runs the tests. They never contact Scryfall or Google |
| `npm run build` | Type-checks and bundles (see the warning below) |
| `npm run preview` | Serves the built app, both games, at <http://localhost:5173>. Stop `npm run dev` first |
| `npm run lint` | Lints |
| `npm run pages:build` | Builds and checks the public site again, from the sheets last read (see [The public site](#the-public-site)) |
| `npm run pages:preview` | Serves that build at <http://localhost:5175/card-collector/> |
| `npm run pages:publish` | Reads your sheets, builds and checks the site, and puts it online |

## Card data

`npm run data` runs by hand and before every `npm run dev`. For each game it builds
`public/data/<game>/` and keeps the downloaded files in `data-cache/<game>/`. This section
describes Magic; see [Pokémon](#pokémon) for the other.

- Within 24 hours of the last successful check, it uses no network.
- After that, it asks Scryfall for the bulk file list and set list, and downloads the card file
  only if it has changed.
- It also rebuilds from the cached files on a new day, so newly released cards appear.
- If anything fails, the old index is kept and the app still starts. After a "429 rate limited"
  reply, it makes no API requests for 5 minutes.

A running tab doesn't switch data, so reload after a refresh. The header warns you if the last
successful check is more than 48 hours old.

Comics are different: the Grand Comics Database (GCD) only gives its file to a person who signs in,
so `npm run data` can't download it. To update comics, download the SQLite file from
<https://www.comics.org/download/>, put its `.db` in `~/comics-data/gcd` (keep GCD's name, which
starts with the date), run `npm run data`, and reload. The newest file there is used; the running
app picks it up without a restart. The header shows the file's date, and warns when it is more than
30 days old.

Dragon Dice needs no download: its catalogue comes with the app, and is read again each time.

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
- **Times** in a sheet are in the sheet's time zone, and each one says which, such as `UTC` or
  `MST`. A sheet the app creates is set to UTC. Times written before this was added have no label.
- A sheet someone else owns must be shared with that account as an **Editor** before it can be
  picked.
- **If the app can't open a sheet** (deleted, unshared, or not chosen in this account's picker),
  its entries wait behind a red banner. Entries for other sheets keep saving. The banner offers
  **Choose from Google Drive…**, **Try again** and **Don't save them**.

> **Note:** the browser holds the access token and the sheet is written by the page itself, so run
> the app only on your own computer. The API key and client ID aren't secrets, but don't host or
> share `dist/`: it contains a copy of the card index and the Dragon Dice icons. The public site is a
> separate build, `dist-pages/`, made to be shared.

### How saving works

- Entries wait in a queue in the browser's storage and are sent one at a time, each to **its own
  sheet**, whichever sheet is chosen now. Retries reuse the same ID.
- Each entry is one read and one write (an undo reads a little more). The write adds the entry's row change and its `Log` row in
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
- **Each add makes its own row**, even when the deck already has that card, so **First Added** is
  right for every copy. An add with a quantity, such as `3x bolt`, is one row of 3. Rows added
  before this change keep the quantities and dates they had.
- **Undo** takes away the row its add made. If that row has moved to another deck, Undo fails and says
  so, and the card's other rows are left alone.
- The hidden `Key` column says which card a row is, and **First Added** tells a card's rows apart, so
  leave both alone.
- The **sheet total** in Recent Entries, and Before and After in the `Log`, count a deck's copies of
  that card (same finish, condition and language) over all of its rows.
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
- An entry's details, opened by its name, have **+1** and **Undo** beside the close button.
- In an entry's details, the deck's name is a link to Trade, with that card picked. Back returns to
  Search.

### Search and Trade

The button at the top left shows the current mode's icon in purple, and opens a menu for switching between
the two modes: an eye for Search, and a hand offering a card for Trade. The app remembers the last one.

- **Search** is for entering cards, as described above.
- **Trade** reads the deck chosen in the **Deck** menu from the sheet and shows its
  cards, with the number of copies on each.
  - As you type in the filter, the list shows only the cards that match every word: name,
    type line (`human`, `legendary`, `enchantment`, `token`), set code or number, or the row's
    finish, condition or language (`foil`, `lp`, `ja`), such as `goblin m10`. Esc clears it.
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
    The panel can't change anything. No card is picked when the list opens. The card stays picked when
    you clear the filter, and the list scrolls to it.
  - **Search for printings**, under the card's details, goes to Search with the card's set and number
    typed in, such as `SLD 2587`, as if you'd then pressed Enter: the card's printings are open with
    that one active in the side panel, ready to add. A card the card data lacks is searched by name,
    which Search lists but doesn't open. **Search for set** opens the card's whole set instead. Back
    returns to the deck. They're also plain links, so ⌘/Ctrl-click or a middle click opens the same
    view in a new tab. Search's side panel has the set link, and a recent entry's details have both.
  - Sorted under headings (by set, series or species, or Pokémon’s energy and card type), every copy has a tile and a checkbox of its
    own. The other orders show a row once, with its number of copies, such as **4×**. If only some
    of those copies are checked, its box shows a dash.
  - Hover over a card, or move to it with the keyboard, to show its checkbox. Checked cards keep
    their checkbox showing.
  - With the keyboard, Tab past the list's buttons, then Tab and Shift+Tab go through the cards one
    by one. Space or Enter checks the card with focus. The arrow keys also move between cards, and
    Esc goes back to the filter. From the filter, the arrow keys pick a card and move
    to the next one, and Enter checks the picked card.
  - **Transfer…** opens a dialog for choosing the deck to move the checked cards to, and how many of
    each. It starts with as many as are checked, so every copy of a **4×** tile. See [Moving cards between decks](#moving-cards-between-decks).
  - The list doesn't update by itself after you add cards. Choose **Refresh**. While entries for the
    deck are still saving, the list header says so.

### Back and Forward

The address holds the mode, the deck and the search: in Search, the search box's words, the
printings chosen from it, and the filter; in Trade, the filter, such as
`/mtg?mode=trade&deck=Burn&filter=foil`. The browser's Back and Forward buttons step through
them, and a reload or a bookmark opens the same view.

- Switching modes, choosing a deck, choosing a suggestion and emptying a box each make a step.
- Typing makes one step per word or term: keys pressed less than a second apart change the same step.
- The card showing in Trade's side panel is in the address too (`card=`), so Back from Search brings it
  back. Picking a card isn't a step of its own; it changes the entry you're on.
- So is the active card in Search's printings. Back to a grid, such as after adding a card from it,
  has the same card active, scrolled to where you were. After a reload it just shows the card.
- An address's deck is shown at once, even in a browser that has never listed it. Once the sheet's
  tabs arrive, a deck the sheet doesn't have goes back to the usual one, with a message, and is never
  saved, so a mistyped name makes no deck. A step made for another sheet keeps the deck you have.
- An address's printings open once the card data has loaded.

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
- **What changes:** the cards get a new row, a copy of the source row (set, links, price, First
  Added) with its own quantity, even if the destination has other copies. They join a row there only
  if it has the same First Added, such as when Undo puts some copies back. A source row
  that reaches 0 is deleted. Everything, including the Log rows, is one write that happens
  completely or not at all.
- **The Log:** each moved card gets its own row, with Operation `transfer` and ID
  `<transfer id>#<n>`. Before and After are the source deck's copies of the card, over all of its rows. Entry says where the card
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
| `innistrad`, `innistrad 2011` | List the sets with that name, each with its year, before single cards. A card's full name still comes first |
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

Enter adds the highlighted printing right away; it doesn't wait for the image.

Card images, in Search and Trade, share one queue that starts at most one request a second, to be
gentle with the image servers. An open dialog's image goes first, then the side panel's, then what's
on screen, then set icons. A spinner shows while an image waits. If it fails, or takes more than 30
seconds once asked for, a placeholder appears (in the panel, with the printing's details); picking
the card again retries it. When the comics helper says GCD's lookup limit is reached, covers pause
until the time shown.

## Looking at the interface with fake data (dev only)

`npm run dev:fake` starts a second dev server at `http://localhost:5174` with a pretend Google:
no sign-in, no real sheets, nothing written anywhere. It uses its own address, so its settings and
queue stay separate from the real app's. Add `?fake=` to the landing page or a game's address, such
as `/pokemon?fake=signedin`, with any of these, separated by commas:

| Value | Effect |
|---|---|
| `signedin` | Starts signed in, with a sheet chosen |
| `longname` | Long sheet and deck names |
| `decks` | Twelve decks |
| `expired` | The sign-in ends a few seconds after the page loads |

Tim's Collection, Hit List and Night Shift decks hold sample cards from the loaded card data, for
Trade. One Collection row's printing isn't in the card data, to show how such a row
looks. Pokémon's are its Collection, Charizard ex and Trade Binder. Dragon Dice's are its Collection,
Coral Elves 24 and Undead Horde.

Without `signedin`, you start at the sign-in screen, and **Choose from Google Drive…** picks a
pretend "Henry MTG Collection". Fake mode is left out of production builds.

## Games

Each game is a module in its own folder: `src/games/mtg/`, `src/games/pokemon/`,
`src/games/comics/` (comic books count as a game here) and `src/games/dragondice/`. The rest of the app works for any of them.

`src/main.tsx` reads the game from the address, loads only that game's code and sets it in
`src/games/current.ts`, where shared code reads it. A page runs one game, so switching games loads a
new page. A module holds settings, wording and small functions, but no React components: the shared
app draws everything.

A module's main files:

| File | What it gives | Used by |
|---|---|---|
| `meta.ts` | `meta`: name, card source and kinds (Magic: card and token) | App, front page and build script |
| `index.ts` | `game`: the whole interface the app sees | App |
| `source.ts` | `source`: how to get the card data and turn each record into a printing (not Comics) | Build script |
| `fake.ts` | `fake`: sample sheets | `npm run dev:fake` |

`src/games/types.ts` and `src/games/game.ts` say what each must provide. Node loads the `types.ts`
side, so nothing there may need the browser.

### What `game` provides

Required:

- `meta.ts`'s fields: `id`, `name`, `source` and `kinds`
- `logo`, `watermarkUrl`, `disclaimer` and `defaultSheetName`
- `finishes` (the plain one first) and `languages`
- `text`: labels, placeholders and examples for the keyboard help. Its `words` are what the game
  calls its things, such as "card" or "comic", and every shared message uses them (`src/lib/words.ts`)
- `numberKey`: a collector number as it's compared, so Pokémon's "006" matches "6"
- `parseSetNumber`: reads a search such as `m10 146`. Comics and Dragon Dice always return `null`
- `companionSet`: a second set to search by number, such as Magic's token sets
- `deckInfo`: a deck's counts, groups and bars, as data for the deck info dialog

Optional:

| Member | What it does | Used by |
|---|---|---|
| `typeSortLabel`, `typeGroup`, `compareTypeGroups` | Group and sort by set, series or species | All four |
| `kindSort` | A second grouping, offered as another sort ("Energy / Card type") | Pokémon |
| `compareInTypeGroup`, `typeSubgroup` | The order within a group, if not by name, and smaller headings | Dragon Dice |
| `filterText` | More words the filters find a printing by | All four |
| `matchesDate` | Filter by date | Pokémon, Comics |
| `splitDate`, `tidySearch`, `findBarcode` | Search by date or barcode, and skip filler words | Comics |
| `remote` | Ask a local helper for more cards | Comics |
| `details` | Extra facts, saved as more sheet columns | Comics |
| `noPrices`, `noSetCodes` | Hide prices and set codes | Comics, Dragon Dice |
| `noReleaseDates` | Hide release dates and the orders that go by them | Dragon Dice |
| `conditionOnly` | Hide finish and language, as copies differ only in condition | Dragon Dice |
| `oneSetEach` | Name a suggestion's set, and don't prefer the last set added from | Dragon Dice |
| `squarePictures` | Show pictures in a white square, as black icons need | Dragon Dice |
| `bands` | Colors to show as a band, named by a printing's `colors` | Dragon Dice |
| `pictureColors`, `inks` | Color a one-color drawing, and the colors the page needs filters for | Dragon Dice |
| `rating` | Dots under a picture, such as a die’s health | Dragon Dice |

A printing has the same fields for every game. A few are only filled for one: `barcode` for comics,
and `sides`, a die's faces, for Dragon Dice. Anything special about a card is worked out when the index is built, not in the app.

### How Comics differs

- It has no `source.ts`. You download GCD's file by hand (see [Card data](#card-data)), and
  `scripts/build-data.ts` runs `scripts/comics-index.ts` for it.
- Its full index is too big for the page, so a helper (`server.ts`) answers at `/comics-api`.
  `vite.config.ts` adds it directly; it isn't part of the `Game` interface.

### Adding a game

Add its folder, then name it in `src/games/ids.ts` and `src/games/registry.ts`, give it a link on
`src/Landing.tsx` and add its sample sheets to `src/dev/fakeSession.ts`.

The shared tests run as Magic (`src/test/setup.ts`). The other games' own tests are beside their
code.

### Pokémon

It's at <http://localhost:5173/pokemon>, and signs in with the same Google setup as Magic. Choose
**Create a new sheet** the first time. Keep Pokémon in its own spreadsheet: the app won't write into
a tab made for Magic, or the other way round.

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

### Dragon Dice

It's at <http://localhost:5173/dragondice>, and signs in with the same Google setup as Magic. Choose
**Create a new sheet** the first time, and keep dice in their own spreadsheet: the app won't write
into a tab made for another game.

**Where it differs from Magic:**

- A species is what a set is elsewhere: `amazons` lists all 20 of its dice. So are the Dragonkin, the
  Eldarim, each kind of dragon, each land and the items. `terrains` lists every land's.
- A die comes in one version, so there are no numbers, finishes, languages, dates or prices. Only
  condition is asked for. A die made in several elements has a line for each, such as
  `Dragonfoal (Air)`. So do equipment and artifacts, which come in each of the five.
- Pictures are colored as the dice are: a white drawing on the element color, or on a 2×2 checkerboard
  of the two. Ivory dice, which are the Amazons and the Ivory dragons, are drawn in purple, the Swamp
  Stalkers in a greenish yellow, and the Undead in light green on black and gray. The Water Winged
  Sandals are drawn in light gray, and the Death Trebuchet in light tan. Medallions are on bronze,
  silver or gold. Relics and White dice are black on white.
- Under each die are four dots, filled up to its health. Equipment has no health, so its dots show
  its size, from one to three. Dragons, terrains, artifacts, medallions and relics have none.
- A die's elements are named under it, and show as a colored band, split when it has two, where
  there's no picture: in suggestions, recent entries and species headings. Air is
  blue, water green, earth yellow, fire red, death black, and Amazons ivory. Terrains and dragons use
  the same colors, so a species is easy to match to its terrains. Medallions and relics have no element.
- The side panel shows every face of the die.
- **Sort by → Species/Class or Land** puts each species or land under a heading, and under that a
  smaller one for each class, such as `Magic`, with its dice from small to large. Select a heading to
  close or open it.
- Filters find a class, size, element or health, as in `large missile` or `4 health`.
- A deck is called a force. Its **info** adds up points by species and class, and says how many
  dragons that size needs: one for each 24 points or part of that. Medium equipment is three points a
  pair. Dragons, Dragonkin and terrains have no points.

**The catalogue** is `src/games/dragondice/dice.json`: 608 dice, with their icons in
`public/dice-art/`. It was made from the separate `dragon-dice` project, which the app doesn't need.
To make it again, with that project beside this one:

```sh
python3 scripts/dice/export.py
```

What that project lacks or gets wrong is in `scripts/dice/hand_checked.py`, checked against
[Dice Commander](https://commander.dragondice.com) (rules 4.01e) in December 2026:

| What | What was done |
|---|---|
| Minor terrains | `dragon-dice` has 16 of the 28, one for each of 7 lands and 4 types. The site lists all 28, so the other 12 were added |
| The smaller Eldarim (12 dice in each of 5 elements) | Names and faces are from the site; `dragon-dice` has only their rules and icons. They were made in up to four art styles, but have one entry for all of them |
| Wrong in `dragon-dice` | Seven Undead icons, four terrains' elements, and faces of the Dragonlord, Dragonstaff and Dragonne Knight |
| Icons | Those with missing parts were completed, and small ones enlarged |

**Known gaps:**

- **The Dracolem**, a species of 21 dice on Dice Commander, aren't in the catalogue. `dragon-dice` has no data on
  them and only a few of their icons.
- **The Smolderer's Magic 3 and Magic 4 faces** show words only, as neither source has their icons.

**To add a missing die:**

1. Add it to its table in `scripts/dice/hand_checked.py`: `SMALLER_ELDARIM`, `CHAMPIONS`, `DRAGONKIN`
   or `MINOR_TERRAINS`. Each has a comment saying what it holds. Other units and items come from
   `dragon-dice`, so add them there. A new species also goes in the list of species in
   `src/games/dragondice/catalogue.test.ts`.
2. Run the export. It stops if it can't find an icon, or if a die already in the catalogue would go
   missing: sheets hold each die's ID, so an ID must never change.
3. Update the counts in `catalogue.test.ts`, then run `npm test` and `npm run data -- dragondice`.

Dragon Dice® is a registered trademark of SFR, Inc., which owns the icons. They're in this repo, but
not on the public site, which shows words and colors instead.

## The public site

A read-only copy of Trade for each game, on GitHub Pages at `/card-collector/`. It's static files: no
server, sign-in, Google code or way to change anything. It shows a **snapshot** of your sheets, so it
only changes when you publish again.

**To update it:**

1. Stop `npm run dev`, as the command needs its address for the Google sign-in.
2. Run `npm run pages:publish`. A page opens in Chrome with the sheets you've used in the app. Tick
   any number of them for each game and sign in. Then tick the decks to publish. Your choices are
   remembered, and a deck added since is marked **(new)**. All start ticked except `Trash`. A game
   with no decks ticked is left off the site.
3. The rest happens in the terminal: it refreshes the card data, reads the decks, builds the site,
   checks it and sends it to GitHub, which takes a minute or two to show it.

To look first, run `npm run pages:publish -- --no-push`, then `npm run pages:preview`. Running
`npm run pages:publish` again puts it online.

If a sheet can't be read, nothing changes. If Google asks it to slow down, it waits and tries again.
The sign-in is used once and never saved.

**What it reads:** the ticked decks, which all go in the game's **Deck** menu. If two sheets have a
deck with the same name, the sheet's name is added, as in `Collection (My Wishlist)`. It takes each
deck with its description, quantities, conditions and prices, and the card data for just those
cards. It leaves out sheet IDs, your email, the `Log`, the Notes column and the dates added.
`src/lib/snapshot.ts` names each field, so a new column stays private until it's added there. The
last read is kept in `data-cache/pages/`, which git ignores.

**Pictures:** Magic's and Pokémon's load from Scryfall and TCGplayer. Comic covers and Dragon Dice
icons belong to others (`localPictures` in the game's module), so the site has neither. Comics link
to comics.org, and dice show words and element colors.

**Publishing** builds the site and stops if it finds a sheet ID, a key, an email address, a private
field, an icon or a cover (`scripts/pages/check.ts`). Then it replaces the `gh-pages` branch with one
commit, so that branch holds no older snapshots. Someone could still have copied an earlier one.

`npm run pages:build` builds again from the last read. With `-- --fake`, it uses pretend cards, which
are kept apart and never published.

## Known issues

- **Changing a sheet's time zone** (**File → Settings** in Google Sheets) doesn't convert the times
  already in it. Their own labels stay right, but the app's **First added** date, and a First Added
  date copied by a transfer, then name the new zone.
- **Some Magic promo numbers need the zero.** `prwk a05` finds the card, but `prwk a5` doesn't.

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
