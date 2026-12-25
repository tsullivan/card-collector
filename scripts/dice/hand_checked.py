"""What the `dragon-dice` project lacks or gets wrong, checked by hand.

Sources: the rules text in `dragon-dice/assets`, and Dice Commander
(https://commander.dragondice.com), whose rules version is 4.01e. For the smaller Eldarim, the two
agree on every face.
"""

ELEMENTS = ["air", "water", "earth", "fire", "death"]

# Seven Undead units point to another unit's icon.
UNDEAD_ICONS = {
    "Apparition": "heavymagic-small",
    "Heucuva": "heavymagic-medium",
    "Lich": "heavymagic-large",
    "Ghoul": "lightmagic-small",
    "Ghast": "lightmagic-medium",
    "Vampire": "lightmagic-large",
    "Death Knight": "light-large",
}

# Names spelled another way in print.
NAMES = {
    "Will o Wisps": "Will o’ Wisps",
    "ShadowChaser": "Shadowchaser",
    "Dragonkin Champion (SFR)": "Dragonkin Champion",
    "Earthfang Relic": "Earthfang",
}

# --- Unit faces -----------------------------------------------------------------------------------

# Faces that go by another name in the icons' file names.
ICON_WORDS = {
    "flaming shield": "save",
    "scorching shield": "save",
    "scorching wings": "sais-fly",
    "frost magic": "magic",
    "frost cantrip": "sais-cantrip",
    "counter (scorching)": "sais-counter",
    "rise from ashes": "sais-rise-from-the-ashes",
}

# A maneuver face shows a boot, paw, hoof or wing. Each species numbers its own drawings, and "Move"
# is 1 unless it's here. Treefolk's hoof isn't a maneuver face but a special one.
MANEUVERS = {
    "amazons": {"hoof": 2},
    "coral-elves": {"hoof": 2},
    "dwarves": {"hoof": 2, "paw": 3},
    "feral": {"hoof": 2, "paw": 3},
    "frostwings": {"paw": 2},
    "goblins": {"paw": 2},
    "scalders": {"paw": 2},
    "treefolk": {"move": 2, "paw": 1},
    "undead": {"paw": 2, "hoof": 3},
}

# Faces the source gives no number for: (die, face): words.
FACE_WORDS = {("Dragonne Knight", "Paw"): "Paw 6"}

# Special faces drawn two ways within a species: the number of the die's drawing, or 0 for the one
# without a number.
DRAWINGS = {
    ("Chimera", "fly"): 0,
    ("Sprite Swarm", "fly"): 1,
    ("Nightmare", "fly"): 2,
    ("Eagle Knight", "fly"): 1,
    ("Gryphon", "fly"): 1,
    ("Leviathan", "fly"): 2,
    ("Androsphinx", "roar"): 2,
    ("Behemoth", "roar"): 1,
    ("Gargoyle", "fly"): 2,
    ("Roc", "fly"): 1,
    ("Ashbringer", "cantrip"): 1,
    ("Fireshadow", "cantrip"): 2,
    ("Invader", "poison"): 1,
    ("Swamp Beast", "poison"): 2,
    ("Redwood", "trample"): 2,
    ("Unicorn", "trample"): 1,
}

# Faces with no icon anywhere, shown as words: (die, face).
NO_ICON = {("Smolderer", "Magic 3"), ("Smolderer", "Magic 4")}

# --- Dragonkin and Eldarim ------------------------------------------------------------------------

# The icon for each Dragonkin, which also gives its class and size.
DRAGONKIN = {
    "Dragonfoal": "cavalry-small",
    "Dragontroop": "heavy-small",
    "Dragonscout": "light-small",
    "Dragonhero": "heavy-medium",
    "Dragonmount": "cavalry-medium",
    "Dragonsentry": "light-medium",
    "Dragonchamp": "heavy-large",
    "Dragonspy": "light-large",
    "Dragonsteed": "cavalry-large",
    "Dragonkin Champion": "old-champion-champion",
    "Dragonstallion": "cavalry-champion",
    "Dragonvedette": "light-champion",
    "Dragonvictor": "heavy-champion",
}

# Name: icon, whether it's the white one, and its faces as (words, icon). The source repeats the
# Dragonslayer's faces for the Dragonlord, and has the last three in Air only.
_SMITE, _SNEAK = ("Smite", "sais-smite-4"), ("Sneak Attack", "sais-sneak-attack-4")
_FLY, _SAVE = ("Fly", "sais-fly-4"), ("Save 4", "save-4")
_CANTRIP, _COUNTER, _BASH = ("Cantrip", "sais-cantrip-4"), ("Counter", "sais-counter-4"), ("Bash", "sais-bash-4")
CHAMPIONS = {
    "Dragonlord": ("dragonlord", True, [_CANTRIP, _FLY, _SMITE, _SNEAK, ("Tame a Dragon", "sais-logo-eldarim-dragonlord-1")]),
    "Dragonslayer": ("dragon-slayer", True, [_COUNTER, _SAVE, _SMITE, _SNEAK, ("Slay a Dragon", "sais-logo-eldarim-dragonslayer-1")]),
    "Dragoncrusader": ("dragon-crusader", True, [_FLY, _SAVE, _BASH, _SNEAK, ("Control a Dragon", "sais-logo-eldarim-dragoncrusader-1")]),
    "Dragonmaster": ("dragonlord", False, [_CANTRIP, _FLY, _SMITE, _SNEAK, ("Tame a Dragon", "sais-logo-eldarim-dragonmaster-2")]),
    "Dragonhunter": ("dragon-slayer", False, [_COUNTER, _SAVE, _SMITE, _SNEAK, ("Slay a Dragon", "sais-logo-eldarim-dragonhunter-2")]),
    "Dragonzealot": ("dragon-crusader", False, [_FLY, _SAVE, _BASH, _SNEAK, ("Control a Dragon", "sais-logo-eldarim-dragonzealot-2")]),
}

# The smaller Eldarim, which the source's data leaves out: class, size, and the five faces after the
# ID. Each comes in every element. They were drawn in up to four styles, one per people of Esfah
# (Selumari, Vagha, Trog, Morehl); the catalogue has one die for all of them, with a style the
# source has the icon for.
SMALLER_ELDARIM = {
    "Follower": ("heavy", "small", ["melee-1-selumari", "melee-1-selumari", "save-1-selumari", "melee-1-selumari", "melee-2-selumari"]),
    "Devotee": ("heavy", "medium", ["melee-1-2-selumari", "melee-1-1-selumari", "save-1-2-selumari", "melee-1-3-selumari", "melee-1-4-selumari"]),
    "Disciple": ("heavy", "large", ["melee-2-4-selumari", "save-2-3-selumari", "sais-smite-4-selumari", "melee-2-3-selumari", "melee-2-2-selumari"]),
    "Toxophilite": ("missile", "small", ["missile-1-selumari", "missile-1-selumari", "melee-1-selumari", "missile-1-selumari", "missile-2-selumari"]),
    "Sprinter": ("cavalry", "small", ["maneuver-1-selumari", "melee-1-selumari", "save-1-selumari", "maneuver-1-selumari", "maneuver-2-selumari"]),
    "Racer": ("cavalry", "medium", ["maneuver-2-vagha", "maneuver-1-vagha", "save-1-2-vagha", "maneuver-3-vagha", "maneuver-4-vagha"]),
    "Spellbinder": ("magic", "small", ["melee-1-vagha", "save-1-vagha", "magic-1-vagha", "magic-1-vagha", "magic-2-vagha"]),
    "Enthraller": ("magic", "medium", ["melee-3-2-vagha", "save-3-2-vagha", "magic-1-vagha", "magic-3-vagha", "magic-4-vagha"]),
    "Sorcerer": ("magic", "large", ["magic-3-trog", "magic-3-trog", "sais-cantrip-4-trog", "melee-3-3-trog", "sais-fly-3-trog"]),
    "Warder": ("shield-bearer", "small", ["save-1-trog", "save-1-trog", "maneuver-1-trog", "save-1-trog", "save-2-trog"]),
    "Escort": ("shield-bearer", "medium", ["save-1-2-selumari", "save-1-1-selumari", "maneuver-1-2-selumari", "save-1-3-selumari", "save-1-4-selumari"]),
    "Bodyguard": ("shield-bearer", "large", ["save-2-3-vagha", "save-2-4-vagha", "sais-counter-1-4-vagha", "maneuver-3-vagha", "save-2-2-vagha"]),
}

# --- Dragons --------------------------------------------------------------------------------------

DRAGON_FACES = {
    "Drake": [
        ("Jaws", "jaws-1-d"), ("Dragon Breath", "breath-d-d"),
        ("Claw", "claw-d-1-d"), ("Claw", "claw-d-2-d"), ("Belly", "belly-d-1-d"), ("Belly", "belly-d-2-d"),
        ("Wing", "wing-d-1-d"), ("Wing", "wing-d-2-d"), ("Claw", "claw-d-3-d"), ("Claw", "claw-d-4-d"),
        ("Tail", "tail-d-1-d"), ("Tail", "tail-d-2-d"),
    ],
    "Wyrm": [
        ("Jaws", "jaws-2-d"), ("Dragon Breath", "breath-w-d"),
        ("Claw", "claw-w-1-d"), ("Claw", "claw-w-2-d"), ("Belly", "belly-w-1-d"), ("Belly", "belly-w-2-d"),
        ("Claw", "claw-w-3-d"), ("Claw", "claw-w-4-d"),
        ("Tail", "tail-w-1-d"), ("Tail", "tail-w-2-d"), ("Tail", "tail-w-3-d"), ("Treasure", "treasure-w-d"),
    ],
}

# --- Terrains -------------------------------------------------------------------------------------

LANDS = {
    "Coastland": ["air", "water"],
    "Deadland": ["death"],
    "Feyland": ["water", "fire"],
    "Flatland": ["air", "earth"],
    "Highland": ["fire", "earth"],
    "Swampland": ["water", "earth"],
    "Wasteland": ["air", "fire"],
}

MAJOR_ICONS = {
    "Castle": "castle", "City": "city", "Dragon Lair": "dragons-lair", "Grove": "grove",
    "Standing Stones": "standing-stones", "Temple": "temple", "Tower": "tower", "Vortex": "vortex",
}
MAJOR_NAMES = {"Dragon Lair": "Dragon’s Lair"}

# Every land has all four, faces 1 to 8. The source has 16 of the 28, calls Woods "Forest" and a
# Dust Storm "Landslide", and gives four of its Forests another land's elements.
MINOR_TERRAINS = {
    "Bridge": ["flood", "double-maneuvers", "missile-minor", "double-maneuvers", "double-saves", "magic-minor", "melee-minor", "bridge"],
    "Knoll": ["dust-storm", "double-saves", "melee-minor", "double-maneuvers", "missile-minor", "magic-minor", "missile-minor", "knoll"],
    "Village": ["revolt", "double-saves", "magic-minor", "double-maneuvers", "melee-minor", "missile-minor", "melee-minor", "village"],
    "Woods": ["flanked", "double-saves", "magic-minor", "double-maneuvers", "double-saves", "melee-minor", "missile-minor", "woods"],
}

# --- Items ----------------------------------------------------------------------------------------

# Artifacts have their special face twice, but the source has the Dragonstaff's once: (item, face
# number): words.
ITEM_FACE_FIXES = {("Dragonstaff", 10): "Summon Dragon"}

# The faces of medallions and relics, where the source has no usable names for them.
METAL_FACES = {
    "Bronze Medallion": [("Bronze Medallion", "logo-bronze-medallion-4"), ("Flurry", "flurry-4"), ("Sortie", "sortie-4"), ("Wayfare", "wayfare-4")],
    "Silver Medallion": [("Silver Medallion", "logo-silver-medallion-4"), ("Flurry", "flurry-4"), ("Sortie", "sortie-4"), ("Wayfare", "wayfare-4")],
    "Gold Medallion": [("Gold Medallion", "logo-gold-medallion-4"), ("Flurry", "flurry-4"), ("Sortie", "sortie-4"), ("Wayfare", "wayfare-4")],
    "Earthfang": [("Bash", "bash-4"), ("Smite", "smite-4"), ("Fly", "fly-4"), ("Sneak Attack", "sneak-attack-4"), ("Counter", "counter-4"), ("Earthfang", "logo-earthfang-4")],
    "Elemental Relic": [
        ("Death", "element-death-4"), ("Earth", "element-earth-4"), ("Air", "element-air-4"),
        ("Fire", "element-fire-4"), ("Water", "element-water-4"), ("All Elements", "logo-elemental-relic-4"),
    ],
}

# --- Icons ----------------------------------------------------------------------------------------

# Some drawings leave most of their frame empty, so they'd look tiny. The first line that matches an
# icon's name and frame (its viewBox) gives the part of the frame to show.
CROPS = [
    (r"items-sais-logo-\w+-medallion-4", "0 0 90 140", "20 76 56 56"),
    (r"items-.*", "0 0 90 140", "0 20 90 122"),
    (r"items-.*", "0 0 56 80", "-3 11 61 61"),
    (r"terrain-.*", "0 0 100 100", "13 16 74 74"),
    (r"dragons-.*", "0 0 4[45] 4[45]", "3 4 39 36"),
]
