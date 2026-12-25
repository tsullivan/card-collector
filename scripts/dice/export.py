"""Makes the Dragon Dice catalogue from the `dragon-dice` project.

    python3 scripts/dice/export.py [path to dragon-dice]

Reads that project (beside this one unless you say where) without changing it, and writes
`src/games/dragondice/dice.json` and the icons it names, in `public/dice-art/`. What the project
lacks or gets wrong is in `hand_checked.py`. The app needs neither the project nor this script: run
it again only when one of those two changes.

A die's ID is saved in people's sheets, so it must never change. This stops if one is missing from
the new catalogue.
"""

import datetime
import json
import re
import sys
import types
from pathlib import Path

# Leaves no __pycache__ in either project.
sys.dont_write_bytecode = True

import hand_checked as checked  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
CATALOGUE = ROOT / "src/games/dragondice/dice.json"
ART = ROOT / "public/dice-art"

SIZES = {1: "Small", 2: "Medium", 3: "Large"}
CLASSES = {"heavy": "Heavy Melee", "light": "Light Melee", "cavalry": "Cavalry", "missile": "Missile", "magic": "Magic",
           "shield-bearer": "Shield Bearer", "old-champion": "Champion"}
CLASS_ORDER = ["Heavy Melee", "Light Melee", "Melee", "Cavalry", "Heavy Missile", "Light Missile", "Missile",
               "Heavy Magic", "Light Magic", "Magic", "Shield Bearer", "Monster", "Champion"]


def slug(text):
    return re.sub(r"[^a-z0-9]+", "-", re.sub(r"['’]", "", text.lower())).strip("-")


def use_source(folder):
    """Lets the project's data be imported without PySide6, which only its windows need."""
    core = types.ModuleType("PySide6.QtCore")
    core.QObject = type("QObject", (), {"__init__": lambda self, *a, **k: None})
    core.Signal = lambda *a, **k: None
    core.Slot = core.Property = lambda *a, **k: lambda f: f
    sys.modules["PySide6"] = types.ModuleType("PySide6")
    sys.modules["PySide6.QtCore"] = core
    sys.path.insert(0, str(folder))


class Export:
    def __init__(self, source):
        self.svgs = {path.stem: path for path in (source / "assets/svg").glob("*.svg")}
        self.used = set()
        self.groups = []
        self.dice = []

    def icon(self, name):
        if name not in self.svgs:
            raise SystemExit(f"There is no icon called {name}.")
        self.used.add(name)
        return name

    def group(self, code, name, elements=None, parent=None):
        group = {"code": code, "name": name}
        if elements:
            group["elements"] = elements
        if parent:
            group["parent"] = parent
        self.groups.append(group)

    def die(self, id, name, kind, group, art, faces, **rest):
        """`faces` are (words, icon) pairs. The icon is None where there isn't one."""
        self.dice.append({
            "id": id, "name": name, "kind": kind, "group": group,
            **{key: value for key, value in rest.items() if value not in (None, "", [])},
            "art": self.icon(art),
            "faces": [[words, self.icon(art) if art else ""] for words, art in faces],
        })


# --- Units ----------------------------------------------------------------------------------------

def face_icon(out, species, die, words, monster):
    """The icon of a unit's face, from its words, such as "Melee 3" or "Flaming Shield 2"."""
    word, number = re.fullmatch(r"(.*?)(?: (\d))?", words).groups()
    word = word.lower()
    plain = {"melee", "missile", "magic", "save"}
    maneuvers = {"move": 1, **checked.MANEUVERS.get(species, {})}
    base = checked.ICON_WORDS.get(word)
    if not base:
        base = word if word in plain else f"maneuver-{maneuvers[word]}" if word in maneuvers else f"sais-{slug(word)}"
    # Monsters have their own drawings. Other dice's are by number, and a special face without a
    # number in its words has just one.
    ending = "m" if monster else number or r"\d"
    drawing = checked.DRAWINGS.get((die, base.removeprefix("sais-")))
    middle = r"(?:-\d)?" if base.startswith("sais-") else ""
    if drawing is not None:
        middle = f"-{drawing}" if drawing else ""
    found = [name for name in out.svgs if re.fullmatch(f"{species}-{base}{middle}-{ending}", name)]
    if (die, words) in checked.NO_ICON:
        if found:
            raise SystemExit(f"{die} now has an icon for {words}: take it out of NO_ICON.")
        return None
    if len(found) != 1:
        raise SystemExit(f"{die} ({species}): {words} matches {found or 'no icon'}.")
    return found[0]


def face_words(die, face):
    """A unit face's words. The number is sometimes only in the source's own name for the face."""
    words = checked.FACE_WORDS.get((die, face.display_name), face.display_name)
    number = re.search(r"_(\d)$", face.name)
    return f"{words} {number[1]}" if number and not re.search(r"\d$", words) else words


def add_units(out):
    from models.unit_data import UNIT_DATA

    by_species = {}
    for unit in UNIT_DATA:
        by_species.setdefault(unit.species.display_name, []).append(unit)
    for species, units in sorted(by_species.items()):
        code = slug(species)
        elements = [str(getattr(e, "value", e)).lower() for e in units[0].species.elements]
        out.group(code, species, elements)
        for unit in sorted(units, key=lambda u: (CLASS_ORDER.index(u.unit_type), u.health, u.name)):
            name = checked.NAMES.get(unit.name, unit.name)
            monster = unit.unit_type == "Monster"
            art = unit.faces[0][1]
            if species == "Undead" and name in checked.UNDEAD_ICONS:
                art = f"undead-id-{checked.UNDEAD_ICONS[name]}"
            faces = []
            for face, _ in unit.faces:
                words = face_words(name, face)
                icon = art if words.startswith("ID ") else face_icon(out, code, name, words, monster)
                faces.append((words.replace("Rise From", "Rise from the").replace("(scorching)", "(Scorching)"), icon))
            out.die(f"{code}-{slug(name)}", name, "unit", code, art, faces, **{"class": unit.unit_type},
                    size=None if monster else SIZES[unit.health], health=unit.health, points=unit.health, elements=elements)


# --- Dragonkin and Eldarim ------------------------------------------------------------------------

def add_dragonkin(out):
    from models.advanced_units_data import ALL_DRAGONKIN

    out.group("dragonkin", "Dragonkin")
    dice = [(checked.NAMES.get(d.name, d.name), d) for d in ALL_DRAGONKIN.values()]
    order = list(checked.DRAGONKIN)
    special = {"Belly": "belly", "Fly": "fly", "Smite": "smite", "Trample": "trample", "Rend": "rend", "Counter": "counter"}
    for name, die in sorted(dice, key=lambda pair: (pair[1].health, order.index(pair[0]))):
        kind, size = checked.DRAGONKIN[name].rsplit("-", 1)
        art = f"dragonkin-id-{checked.DRAGONKIN[name]}"
        faces = []
        for face in die.faces:
            word, number = re.fullmatch(r"(.*?)(?:_(\d))?", face.name).groups()
            if word == "ID_kin":
                faces.append((f"ID {number}", art))
            elif word in ("Move", "Melee"):
                faces.append((f"{word} {number}", f"dragonkin-{'maneuver' if word == 'Move' else 'melee'}-{number}"))
            elif word in special:
                faces.append((word, f"dragonkin-sais-{special[word]}-{die.health}"))
            elif word.startswith("Dragonkin_Breath"):
                faces.append(("Dragonkin Breath", "dragonkin-sais-breath-2-4" if die.health == 4 else "dragonkin-sais-breath-3"))
            elif word == "SFR_Dragonkin_Champion":
                faces.append(("Dragonkin Champion", "dragonkin-sais-logo-dragonkin-4"))
            else:
                raise SystemExit(f"{name}: no icon known for {face.name}.")
        for element in checked.ELEMENTS:
            out.die(f"dragonkin-{slug(name)}-{element}", f"{name} ({element.title()})", "unit", "dragonkin", art, faces,
                    **{"class": CLASSES[kind]}, size=None if kind == "old-champion" else size.title(), health=die.health, elements=[element])


def add_eldarim(out):
    out.group("eldarim", "Eldarim")
    for name, (kind, size, icons) in checked.SMALLER_ELDARIM.items():
        health = ["small", "medium", "large"].index(size) + 1
        art = f"eldarim-id-{kind}-{size}"
        faces = [(f"ID {health}", art)]
        for icon in icons:
            special = re.match(r"sais-([a-z]+)", icon)
            # Such as `melee-1-2-selumari` or `save-2-trog`: the last number is what the face counts for.
            words = special[1].title() if special else f"{icon.split('-')[0].replace('maneuver', 'move').title()} {re.findall(r'\d', icon)[-1]}"
            faces.append((words, f"eldarim-{icon}"))
        for element in checked.ELEMENTS:
            out.die(f"eldarim-{slug(name)}-{element}", f"{name} ({element.title()})", "unit", "eldarim", art, faces,
                    **{"class": CLASSES[kind]}, size=size.title(), health=health, points=health, elements=[element])
    for name, (icon, white, icons) in checked.CHAMPIONS.items():
        art = f"eldarim-id-{icon}"
        faces = [("ID 4", art)] + [(words, f"eldarim-{face}") for words, face in icons]
        for element in [None] if white else checked.ELEMENTS:
            out.die("-".join(filter(None, ["eldarim", slug(name), element])), f"{name} ({element.title()})" if element else name,
                    "unit", "eldarim", art, faces, **{"class": "Champion"}, health=4, points=4, elements=[element or "white"])


# --- Dragons, terrains and items ------------------------------------------------------------------

def add_dragons(out):
    pairs = [[a, b] for i, a in enumerate(checked.ELEMENTS) for b in checked.ELEMENTS[i + 1:]]
    kinds = [("Elemental", [e]) for e in checked.ELEMENTS] + [("Hybrid", pair) for pair in pairs]
    kinds += [("Ivory", ["ivory"])] + [("Ivory Hybrid", ["ivory", e]) for e in checked.ELEMENTS] + [("White", ["white"])]
    for form, faces in checked.DRAGON_FACES.items():
        code = f"{slug(form)}s"
        out.group(code, f"Dragons: {form}s")
        icons = [(words, f"dragons-sais-dragon-{icon}") for words, icon in faces]
        for kind, elements in kinds:
            out.die("-".join(["dragon", slug(form), *elements]), f"{form} ({'/'.join(e.title() for e in elements)})", "dragon", code,
                    icons[0][1], icons, **{"class": form}, health=10 if kind == "White" else 5, elements=elements,
                    facts=[["Kind of dragon", kind]])


def add_terrains(out):
    from models.terrain_model import TERRAIN_DATA

    major = {}
    for terrain in TERRAIN_DATA.values():
        major.setdefault(terrain.name.split(" ")[0], []).append(terrain)
    out.group("terrains", "Major and Minor Terrains")
    for land, elements in checked.LANDS.items():
        code = land.lower()
        out.group(code, land, elements, "terrains")
        for terrain in sorted(major.get(land, []), key=lambda t: t.eighth_face):
            source_elements = sorted(str(getattr(e, "value", e)).lower() for e in terrain.elements)
            if source_elements != sorted(elements):
                raise SystemExit(f"{terrain.name} has the elements {source_elements}.")
            icon = f"terrain-sais-{checked.MAJOR_ICONS[terrain.eighth_face]}-8"
            name = checked.MAJOR_NAMES.get(terrain.eighth_face, terrain.eighth_face)
            faces = []
            for number, face in enumerate(terrain.faces[:7], 1):
                action = face.name.split(" ")[0]
                faces.append((f"{number} {action}", f"terrain-sais-{action.lower()}-{number}"))
            faces.append((f"8 {name}", icon))
            out.die(f"terrain-{code}-{slug(name)}", f"{land} {name}", "terrain", code, icon, faces, **{"class": "Major Terrain"},
                    elements=elements, facts=[["Rules", "Advanced" if terrain.is_advanced else "Basic"]])
        for name, actions in checked.MINOR_TERRAINS.items():
            faces = [(f"{number} {action.removesuffix('-minor').replace('-', ' ').title()}", f"terrain-sais-{action}-{number}")
                     for number, action in enumerate(actions, 1)]
            out.die(f"terrain-{code}-{slug(name)}", f"{land} {name}", "terrain", code, faces[7][1], faces,
                    **{"class": "Minor Terrain"}, elements=elements)


def add_items(out):
    from models.item_data import ALL_ITEMS

    out.group("items", "Items and Artifacts")
    order = ["equipment", "artifact", "medallion", "relic"]
    for item in sorted(ALL_ITEMS.values(), key=lambda i: order.index(i.item_type.value)):
        name = checked.NAMES.get(item.name, item.name)
        code, size = slug(name), item.size.value if item.size else None
        if name in checked.METAL_FACES:
            faces = [(words, f"items-sais-{icon}") for words, icon in checked.METAL_FACES[name]]
            art = next(icon for _, icon in faces if "logo" in icon)
            action = None
        else:
            plain = [re.fullmatch(r"(\w+)_(\d)", face.name) for face in item.faces]
            counts = [m[1].lower() for m in plain if m and m[1] != "ID"]
            action = max(set(counts), key=counts.count)
            faces = []
            for number, (face, match) in enumerate(zip(item.faces, plain), 1):
                if fixed := checked.ITEM_FACE_FIXES.get((name, number)):
                    faces.append((fixed, f"items-sais-{slug(fixed)}-4"))
                elif match and match[1] == "ID":
                    faces.append((f"ID {match[2]}", f"items-id-item-{action}-artifact"))
                elif match:
                    faces.append((f"{match[1].replace('Maneuver', 'Move')} {match[2]}", f"items-{code}-{match[1].lower()}-{match[2]}"))
                else:
                    faces.append((face.name.replace("_", " "), f"items-sais-{slug(face.name)}-{3 if size else 4}"))
            # Equipment has no ID face, so its picture is its biggest number.
            art = faces[0][1] if not size else max((icon for _, icon in faces if "-sais-" not in icon), key=lambda icon: icon[-1])
        # Equipment and artifacts are each made in every element. Medallions and relics, the metal ones, have none.
        for element in [None] if name in checked.METAL_FACES else checked.ELEMENTS:
            out.die("-".join(filter(None, ["item", code, element])), f"{name} ({element.title()})" if element else name,
                    "item", "items", art, faces, **{"class": item.item_type.value.title()},
                    size=size.title() if size else None, points=item.point_cost, elements=[element] if element else None,
                    facts=[["Action", action.replace("maneuver", "move").title()]] if action else None)


# --- Writing --------------------------------------------------------------------------------------

def put_back_copies(name, svg):
    """
    Many icons draw a shape once and refer to it for its other copies, as in "Melee 3". In the
    source's files the part referred to is missing, so only the first copy shows. This writes the
    others out.
    """
    ids = set(re.findall(r'\bid="([^"]+)"', svg))
    uses = [u for u in re.finditer(r'<use\b[^>]*?/>', svg) if re.search(r'href="#([^"]+)"', u[0])[1] not in ids]
    if not uses:
        return svg
    drawn = re.findall(r'<g transform="[^"]+">((?:<(?:path|polygon)\b[^>]*/>\s*)+)</g>', svg)
    if len(drawn) != 1 or not name.endswith(f"-{len(uses) + 1}") and not re.search(rf"-{len(uses) + 1}-[a-z]+$", name):
        raise SystemExit(f"{name}.svg refers to a part it doesn't have.")
    for use in uses:
        place = re.search(r'\stransform="([^"]+)"', use[0])[1]
        svg = svg.replace(use[0], f'<g transform="{place}">{drawn[0]}</g>', 1)
    return svg


def black_on_clear(svg):
    """The app shows icons on white, so one drawn only in white becomes black. So does stray pink."""
    svg = re.sub(r'(fill|stroke)="#FF1493"', r'\1="#000000"', svg)
    colors = {c.lower() for c in re.findall(r'(?:fill|stroke)\s*[:=]\s*"?\s*(#[0-9a-fA-F]{3,6})', svg)}
    return re.sub("#FFFFFF|#FFF", "#000000", svg, flags=re.I) if colors and colors <= {"#fff", "#ffffff"} else svg


def crop(name, svg):
    """Shows only the part of the frame that's drawn in. Without a size of its own, the icon fits any box."""
    root = re.search(r"<svg\b[^>]*>", svg)[0]
    frame = re.search(r'viewBox="([^"]+)"', root)[1]
    part = next((to for names, was, to in checked.CROPS if re.fullmatch(names, name) and re.fullmatch(was, frame)), frame)
    new = re.sub(r'\s(?:width|height)="[^"]*"', "", root).replace(f'viewBox="{frame}"', f'viewBox="{part}"')
    return svg.replace(root, new, 1)


def write(out):
    ids = [die["id"] for die in out.dice]
    if len(set(ids)) != len(ids):
        raise SystemExit(f"IDs used twice: {sorted({i for i in ids if ids.count(i) > 1})}")
    old = json.loads(CATALOGUE.read_text()) if CATALOGUE.exists() else {"dice": []}
    gone = sorted({die["id"] for die in old["dice"]} - set(ids))
    if gone:
        raise SystemExit(f"Nothing written. Sheets may hold these IDs, which would be gone: {', '.join(gone)}")

    ART.mkdir(parents=True, exist_ok=True)
    for path in ART.glob("*.svg"):
        if path.stem not in out.used:
            path.unlink()
    size = 0
    for name in sorted(out.used):
        svg = out.svgs[name].read_text(encoding="utf-8")
        if re.search(r'<script|<foreignObject|<!ENTITY|\son\w+\s*=|href="(?!#)', svg, re.I):
            raise SystemExit(f"{name}.svg holds a script or an outside link.")
        svg = crop(name, black_on_clear(put_back_copies(name, svg)))
        size += len(svg)
        (ART / f"{name}.svg").write_text(svg, encoding="utf-8")

    # A new date only for new contents, so running this again changes nothing.
    same = old.get("groups") == out.groups and old["dice"] == out.dice
    updated = old["updated"] if same else datetime.date.today().isoformat()
    lines = lambda items: ",\n".join("  " + json.dumps(item, ensure_ascii=False, separators=(",", ":")) for item in items)
    CATALOGUE.parent.mkdir(parents=True, exist_ok=True)
    CATALOGUE.write_text(f'{{"updated":"{updated}",\n"groups":[\n{lines(out.groups)}\n],\n"dice":[\n{lines(out.dice)}\n]}}\n', encoding="utf-8")
    print(f"{len(out.dice)} dice in {len(out.groups)} groups, and {len(out.used)} icons ({size / 1e6:.1f} MB).")


def main():
    source = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT.parent / "dragon-dice").resolve()
    if not (source / "models/unit_data.py").exists():
        raise SystemExit(f"There is no dragon-dice project at {source}.")
    use_source(source)
    out = Export(source)
    for add in (add_units, add_dragonkin, add_eldarim, add_dragons, add_terrains, add_items):
        add(out)
    write(out)


if __name__ == "__main__":
    main()
