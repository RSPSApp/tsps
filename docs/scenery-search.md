# Scenery searches that find nothing

`server/plugins/objects/ScenerySearch.plugin.js` answers Search on plain scenery that holds
nothing. Haystacks, crates and boxes are named handlers. Bookcases, old bookshelves, the Varrock
book shelves and the plain sacks are `{ fallback: true }` handlers, so any quest's, area's or
minigame's own handler for the same name answers first.

## Bookcases and book shelves

From rsprox captures (38 searches in 21 recordings, revisions 227-242) and the Wiki (Transcript:Bookcase):

- Locs named "Bookcase" or "Old Bookshelf", and two of the "Shelf" locs
  (`fai_varrock_shelf_books`, `fai_varrock_shelves_books`). Other "Shelf" locs are kitchen
  and shop shelves.
- "You search the books..." as a spam message, then one of three game messages, picked at
  random on each search. One loc gives different lines on different searches.
  - "None of them look very interesting."
  - "You find nothing to interest you."
  - "You don't find anything you'd ever want to read."
- From revision 239 on (recordings 4282, local 1001726, 1002048, 1002053), both messages arrive
  on the same tick, two ticks after the player reaches the shelf. Up to revision 233 the second
  message came two ticks after the first.
- Recorded difference: every recording has "You don't find anything that you'd ever want to
  read."; the Wiki's wording (Transcript:Bookcase) is used.
- Ours: each line equally likely (nothing gives the weights).
- Shelves with a line of their own give it in a message box on the handler tick, with no "You
  search the books...":
  - the 17 kinds of Old Bookshelf (22 shelves, 12 downstairs and 10 upstairs) in the Wise Old
    Man's house in Draynor (recordings 3202 and 3209, revision 232, search 21 of them; 1768,
    revision 227, a Leagues world). Most say "The bookshelf contains lots of antiquarian
    books."; the three `bookshelf_old_tall2_*` add "and a little toy horsie.", the two
    `bookshelf_old_tall3_*` "and also a few tinderboxes.", and `bookshelf_old_short_withsphinx`
    is "The bookcase contains lots of antiquarian books, and a curious feline statue.";
  - the dwarves' bookcase (`dwarf_keldagrim_bookcase`; recording 3188, revision 232, in a
    Dorgesh-Kaan house at 2735,5357): "You have no business looking through other people's
    bookcases!". Its placements in the Keldagrim Library (x 2857-2865, y 10221-10228, both
    floors) are the city's public library (Wiki, Keldagrim Library), so they keep the generic
    search; no recording searches one. A line can be limited this way by area: `except` in the
    plugin's table lists the areas where a loc's placements search as any bookcase.

## Sacks

The plain sacks (loc `sacks`; recordings local 1000075, 1001339) send "There's nothing
interesting in these sacks." on arrival. Other "Sacks" locs (the Digsite's sample sacks, for
example) are left to their own handlers.

## Apple baskets

"Apple basket" locs (Hosidius, the Tithe Farm, the Old School Museum) send "These aren't your apples!"
([Wiki](https://oldschool.runescape.wiki/w/Apple_basket); no recording searches one). A fallback handler,
as the books and sacks are.

## Crates and boxes

From rsprox captures (rsprox.net index, revisions 227-242). The Wiki's Crate page quotes no
line for an empty crate ("searching crates does not have a purpose"), so the recordings decide.
Each line is a game message on arrival (most recordings: one tick after the last step), except
where a message box is noted. The lines are in `server/plugins/objects/data/crate-search.json`.

- "Crate" and "Crates" locs: "You search the crate but find nothing." The plural "Crates" locs
  say "crate" too (`sarim_crate3`, `fai_barbarian_small_crates`, `fairy_crate_2`,
  `aide_small_crates`). Recordings: 333, 381, 391, 424, 465, 480, 482, 672, 1047, 1858, 3032,
  3174, 3181, 3202, 3211, 3219, 3792, local 1000329, 1000410, 1001331, 1001457.
- "Boxes" locs: "There is nothing interesting in these boxes." Recordings: 86, 331, 333, 370,
  469, 2972, 3169, 3177, 3219, local 1000344, 1001339, 1001800, 1002175.
- Locs with their own line:
  - `fai_falador_boxes`, `fai_falador_small_crates`: "You search the crates but find nothing."
    (3237).
  - `fai_varrock_large_crate`, `fai_varrock_small_crates`: "You search the crate, but find
    nothing of note." (local 1002185, 1001682, revisions 241-242). The small crates said the
    default line in revision 232 (3219); the newer wording is used.
  - `fai_varrock_large_crates`: "You search the crates but find nothing of value." (3218).
  - `elid_crate`: "You search the crate but find nothing of note."; `elid_crates`,
    `elid_crates_2`, `elid_small_crates`: "You search the crates but find nothing of note.";
    `elid_boxes`: "You search the boxes but find nothing of note." (333, 3168).
  - The Wizards' Tower, in a message box: `fai_wiztower_crate2` "Nothing of interest in there -
    just some old books."; `fai_wiztower_crate3` and `fai_wiztower_boxes` "Nothing of interest
    in there - just some moth-eaten, dusty robes." (3202).
  - `pog_crate`: "You search the crate, but find nothing of note." (local 1001457).
  - `shayzien_crate_01_dark_op`: "This crate is locked." (1049).
  - Unhandled quest-area crates, their empty case only, in a message box:
    `castle_drakan_tinderbox_crate`, `castle_drakan_searchable_crate` (4288) and
    `dt2_digsite_pickaxe_crate` (3229) "You search the crate, but find nothing of interest.";
    `godwars_crate` "There is nothing in the crate." (local 1000491). What the first three give when
    not empty is not done here.
- Ours: a single "Box" loc keeps "You search the box, but find nothing of interest." (no
  capture).
- Left to other handlers: quest crates (Goblin Village, Myreque, Waterfall Quest, ...), the
  Motherlode Mine crates and clue-step crates.
- `grim_basement_crate_many` ("Boxes", Grim Tales' Witch's House basement), 3246 ticks
  1702-2209, 43 searches: 27 "You search the boxes but find nothing."; 16 add an item on the
  handler tick, with no animation or sound, and "You find (the item) in the bottom of one of
  the boxes!": "an old cabbage" (`cabbage`) 5, "a sewing needle" (`needle`) 4, "some sewing thread"
  (`thread`) 3, "a pair of leather gloves" 2, "a pair of leather boots" 2. Ours: those counts
  are the weights (`finds` in crate-search.json; the Wiki gives no rates); a find with no room
  gives the empty line (the recording never had a full inventory).
- `dttd_machine_crate_open_with_lid` (Death to the Dorgeshuun's empty crates by the water
  mill): after the quest, "The crate is empty." (3179 tick 13286, dttd_main 13), answered by
  `Mill.DeathToTheDorgeshuun.js`; during the quest's last chapter it plays Zanik's lines. Before
  the quest is unrecorded and keeps the plain crate line.

## Crates that hold something

`gives` and `stock` in `crate-search.json`, and the two functions for Armadyl's Eyrie in the plugin. A crate gives its item to a player
who lacks it. A second search says that there is nothing, or no more; Dishop Dennis's crates give another every time.

| Crate | Gives | To a player | Source |
|---|---|---|---|
| Armadyl's Eyrie (`godwars_crate`, 2875,5265,2) | A bronze crossbow and a mith grapple, whichever is missing | with no crossbow, or no grapple, carried or worn | rsprox 801 (a Grid Master world), ticks 3233-3235 (neither); Wiki, oldid=15022918 and 14836883 |
| Land's End (`lands_end_hunter_crate`) | Box trap (1505,3436), insect net (1500,3425), bird snare (1509,3415) | not carrying one | Wiki, oldid=15399427 and 15399064 |
| Ruins of Unkah (`tempoross_lobby_egg_crate`) | Damp egg | not carrying one | Wiki, oldid=15013452 and 14946573 |
| Crash Site (`mm2_crashsite_monkeycrate`) | Monkey | who has finished Monkey Madness II and owns no untransformed one | rsprox 1149 (Leagues VI), tick 8291: the box, with sound 1679; Wiki, oldid=15202796, 14838479 and 15419191 |
| Elemental Workshop (`elemental_workshop_box_7`) | Needle | not carrying one, from the start of Elemental Workshop II | Wiki, oldid=15349379 |
| The same crate | A stone bowl | who owns none, after Elemental Workshop II | the same page |
| Elemental Workshop (`elemental_workshop_box_8`) | Thread | who owns none, after Elemental Workshop II | Wiki, oldid=15349395 |
| Dishop Dennis's house (`anl_crate_stacked`) | Bowl | always | Wiki, oldid=15435280 |

**Crates that never run out** ask first:

- Wydin's raw chickens (`chicken_crate`) are his potatoes and cabbages over again (rsprox 465, ticks 7498-7505): "There are a lot of raw
  chickens in the crate.", four ticks later "Do you want to take a raw chicken?", then "You take a raw chicken." with sound 2582.
- Ape Atoll's eight (`mm_eye_of_gnome_crate`, `mm_needle_crate`, `mm_thread_crate`, `mm_tinderbox_crate`, `mm_bronze_scimitar_crate`,
  `mm_iron_scimitar_crate`, `mm_chisel_crate`, `mm_hammer_crate`) work as the denture and mould crates beside them do in recordings:
  "You search the crate.", three ticks later the question in the item's box with No and Yes in it, and a Yes gives one with sound 2582
  and no line (rsprox.com, rev 243, 317dacf489ae4a2db13f59e894d3a491@2123-2130 and @2173-2182; rev 243,
  c083e0bca0444119b7e065a14d8b64d3@2286-2294, where the busy varbit 12393 is set for those ticks). What each asks is from its
  transcript (oldid=15320640, 15320642, 15320637, 15320638, 15320632, 15320634, 15320631 and 15320641).

**Ours**, as neither the Wiki nor a recording shows it (rsprox.net and rsprox.com searched by object, item and words):

- With no room for what a crate gives, the crate keeps it and says that there is not enough space. Armadyl's Eyrie keeps both when only
  one fits.
- The Elemental Workshop's lines: "You find a needle.", "You find a stone bowl." and "It's empty." are its other crates' lines, "You find
  some thread." follows them, and the needle comes before the bowl.
- Dishop Dennis's crates say "You find a bowl."
- The two lines at the Ruins of Unkah come together.
- A death that loses nothing (a minigame's) leaves the player the monkey, as it does every other item that a death destroys.

A death deletes the monkey, carried or worn, and the crate then gives another ("always deleted upon player death", Wiki, oldid=15419191;
[never kept on death](items-kept-on-death.md#never-kept-on-death-wiki-items-kept-on-death-items-that-are-never-kept)).

The Pandemonium's crate is the [Medallion of the Deep](medallion-of-the-deep.md)'s.

Not done: the Goblin Cave's crates (the animals that jump out and their 1 in 1,000 topaz).

The monkey's own Transform and Lap-count are `plugins/items/MonkeyBackpacks.plugin.js` (Wiki, oldid=15419191 and 15004494); its Release
asks on the destroy prompt with the Wiki's note.
