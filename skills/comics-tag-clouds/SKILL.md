---
name: comics-tag-clouds
description: Make a PDF of tag clouds of the top writers, artists and cover artists in the My Comic Collection Google Sheet. Use when asked to make, re-create or update the comic tag clouds.
---

# Comic tag cloud PDF

Three landscape pages: writers, artists (pencils or inks) and cover artists. Read the sheet
only. Never write to any tab.

## 1. Confirm the spreadsheet and tabs

**Always ask before reading any issues, every time**, even if the request or an earlier run
suggests an answer.

1. Read the usual spreadsheet's ID, under `My Comic Collection`, from `skills/sheet-ids.local`, which
   git ignores. If that file is missing, ask Tim for the sheet's link or ID. Never write the ID in a file
   git tracks. Call `get_spreadsheet` on it, with
   `fields: ["properties.title", "sheets.properties.title"]`, for its title and current tabs.
2. Ask both questions in one `AskUserQuestion`:
   - **Spreadsheet:** the title just read (recommended), or `Another spreadsheet`, with its link
     or ID typed under "Other".
   - **Tabs** (`multiSelect: true`): name the spreadsheet in the question. One option per tab
     that holds comics (never `Log` or `Trash`). If there are more than four, name them all in
     the question and let the user type the rest under "Other". Mark only `Collection` as
     recommended.
3. If they choose another spreadsheet, drop the tabs answer. Ask for its link or ID if they
   didn't give one, run `get_spreadsheet` on it, then ask the tabs question again with its title
   and tabs.

Wait for the answers. Use only the spreadsheet and tabs chosen.

## 2. Read the tabs

`get_values` with range `<tab>!A:AC` for each chosen tab. Each header row needs `Set Name`,
`Collector #`, `Details`, `Writers`, `Pencillers`, `Inkers`, `Cover artists` and
`Grand Comics Database ID`; if one is missing, say so and ask what to do. A large result is
saved to a file: pass that path to the script as it is. If a result comes back inline, save all
its columns to the scratchpad as `{"values": [...]}`, header row first.

Read fresh each time; don't reuse files from an earlier run.

## 3. Make the PDF

The script needs `reportlab` (and `pymupdf` for previews). Install them in a venv in the
scratchpad, not in the repo:

```sh
python3 -m venv <scratchpad>/v && <scratchpad>/v/bin/pip install reportlab pymupdf
<scratchpad>/v/bin/python skills/comics-tag-clouds/make_tag_clouds.py \
  ~/Downloads/comic-tag-clouds-YYYY-MM-DD.pdf --tabs <one file per chosen tab>
```

Don't overwrite an existing PDF without asking; add `-2` to the name instead. The layout can
take a few minutes, so give the command a long timeout.

## Variants

**A variant is credited to the artist who drew that variant's cover**, not to the regular
cover's artist. The sheet's `Cover artists` cell is used when it has a name. When a variant's
cell is blank (the Grand Comics Database often has no cover credit for one):

- `Newsstand`, `Direct` and `Second Printing` share the regular art. The script takes it from
  the database file in `~/comics-data/gcd`, or `GCD_DATABASE`.
- A variant named for its artist, such as `Russell Dauterman 'Hellfire Gala' Variant`: the
  script prints `NO COVER ARTIST for variant ...`. Run it again with
  `--variant-artist "Russell Dauterman 'Hellfire Gala' Variant=Russell Dauterman"` (the whole
  `Details` cell, then the name), once per variant, to the same output file. Where two people
  are named, such as `Dale Keown & Jesus Aburtov`, credit the one who drew it, not the
  colorist.
- If the name doesn't say who drew it, leave it blank and tell the user. Never guess.

`--alias "白浜鴎=Kamome Shirahama"` changes how a name is shown, and merges it with that name.

## 4. Check and report

Render every page to an image and look at it: nothing overlapping or cut off.

```sh
<scratchpad>/v/bin/python -c "import pymupdf,sys; [p.get_pixmap(dpi=110).save(f'{sys.argv[2]}/c{i+1}.png') for i,p in enumerate(pymupdf.open(sys.argv[1]))]" <pdf> <scratchpad>
```

Then `open` the PDF and tell the user its path, the spreadsheet and tabs used, the top names
on each page, how many issues list credits, and which variant artists you took from the
variant's name.
