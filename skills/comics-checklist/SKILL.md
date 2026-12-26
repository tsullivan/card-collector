---
name: comics-checklist
description: Make a printable 8.5 x 11 PDF checklist of the comic issues in the My Comic Collection Google Sheet, with a "have it" and a "read it" checkbox per issue. Use when asked to make, re-create or update the comic checklist.
---

# Comic checklist PDF

Read the sheet only. Never write to any tab.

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
     that holds comics (never `Log` or `Trash`). Say in each option how its issues will be
     marked:
     - `Collection`: owned, first box checked
     - `Wishlist`: not owned, first box empty
     - `For sale`: still owned, first box checked

     If there are more than four such tabs, name them all in the question and let the user type
     the rest under "Other". For a tab not listed above, also ask whether its issues count as
     owned.
3. If they choose another spreadsheet, drop the tabs answer. Ask for its link or ID if they
   didn't give one, run `get_spreadsheet` on it, then ask the tabs question again with its title
   and tabs.

Wait for the answers. Use only the spreadsheet and tabs chosen.

## 2. Read the tabs

`get_values` with range `<tab>!A:AC` for each chosen tab. Each header row needs `Set Name` and
`Collector #`; if one is missing, say so and ask what to do. A large result is saved to a file:
pass that path to the script. If a result comes back inline, save it to the scratchpad as
`{"values": [...]}`, header row first; only `Set Name` and `Collector #` are needed.

Read fresh each time; don't reuse files from an earlier run.

## 3. Make the PDF

The script needs `reportlab` (and `pymupdf` for previews). Install them in a venv in the
scratchpad, not in the repo:

```sh
python3 -m venv <scratchpad>/v && <scratchpad>/v/bin/pip install reportlab pymupdf
<scratchpad>/v/bin/python skills/comics-checklist/make_checklist.py \
  ~/Downloads/comic-checklist-YYYY-MM-DD.pdf \
  --have <Collection file> --want <Wishlist file>
```

Leave out `--have` or `--want` if no chosen tab belongs there. Don't overwrite an existing PDF
without asking; add `-2` to the name instead.

- `--missing "Moon Knight: City of the Dead (2023)=1,3"` adds unchecked issues that are on no
  tab. Use it only when the user wants to complete a series, only for issue numbers you are sure
  exist, and tell them which you added. It can be repeated.
- `--pages 3` (or more) gives larger text. The default is at most 2 pages.

The script lists each issue once (variant covers merged), sorts series alphabetically ignoring
"The", and drops legacy numbers such as the `(730)` in `4 (730)`.

## 4. Check and report

Render every page to an image and look at it: nothing overlapping or cut off.

```sh
<scratchpad>/v/bin/python -c "import pymupdf,sys; [p.get_pixmap(dpi=130).save(f'{sys.argv[2]}/p{i+1}.png') for i,p in enumerate(pymupdf.open(sys.argv[1]))]" <pdf> <scratchpad>
```

Then `open` the PDF and tell the user its path, the spreadsheet and tabs used, the owned and
total counts, the page count and the text size. If the text is under 9 pt, offer a larger-print
version with more pages. If something the user expects isn't on the chosen tabs, say so.
