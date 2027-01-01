# Reading books and scrolls

`server/plugins/items/ReadingBooks.plugin.js` handles `Read` on books and scrolls whose only
effect is showing their text. Reading changes nothing in the inventory.

- **Books** (`data/reading-books.json`) open the two-page book (392) through
  `QuestRuntime.openBook`: busy (varbit 12393) set, `human_readbook` (1350), one spread per
  page turn. The Construction guide, the Glassblowing book, the Archaeologist's diary and the
  Rotten diary (`myq6_rotten_diary`, titled "Mouldy Diary", two spreads).
- **Scrolls** (`data/reading-scrolls.json`) open the long scroll (625) through
  `QuestRuntime.openLongScroll`. The Castle Drakan Poem scroll (`castle_drakan_poem_scroll`) and
  the Elixir of Everlasting. An entry with `handwriting` instead names a handwritten scroll
  interface (the Crombwick deed: `messagescroll_handwriting_2`, 95): every `messagescrollN_hw`
  line is written in order, blanks included, then 2524 and the modal. Neither plays an animation.

## Capture facts (rsprox captures)

Recording 4288 (rev 239):

- Poem scroll, Read (tick 3136): busy 0 -> 1, `toplevel_mainmodal_open` (2524) `[-1, -1]`,
  `if_opensub` longscroll (625) as the main modal, then `longscroll_setup` (418) with an
  empty title and 19 lines joined by `<br>`. No player animation. Closing it (tick 3140):
  busy 1 -> 0 and the modal closes.
- Poem scroll, drop (tick 3124): when the castle loads the dining room, live adds one poem
  scroll at (2337, 7365, 0). The Blood Moon Rises plugin puts it there whenever the player
  enters the ground-floor dining room at stage 40 without carrying it. Live shows only the one
  drop and pickup; putting it back on a later visit is ours.
- Rotten diary, Read (tick 19991): `human_readbook`, book 392 titled "Mouldy Diary", pages 1-2
  then 3-4 (`human_readbook_turnright` on the turn), the next-page button hidden on the last
  spread.

The rotten diary is found in the Darkwood forest, which tsps does not have yet, so it is only
read from an item that is already in the inventory.

## Slepe Sisterhood papers (rsprox captures, rev 231)

| Item | Interface | Recording |
|---|---|---|
| The Turncloak (22416) | book, 3 spreads | 391, tick 4919 |
| Explosive Discovery (22418) | book, 2 spreads | 391, tick 6657 |
| Bloody grimoire (22420) | book "Bloody Grimoire", 4 spreads | 391, ticks 2967 and 2982 |
| Elixir of Everlasting (22422) | longscroll | 392, tick 523 |
| Deed (22426) | messagescroll_handwriting_2, 12 lines | 391, tick 4736 |
| Buried Alive (22424) | messagescroll_handwriting_2, text on lines 2-8, "~A" on 10 | none: the Wiki's transcript and its picture |

Each book was read through to the spread where live hid the next-page button. The text in the
data files is copied from those `if_settext` / `longscroll_setup` packets.

The Elixir uses the shared long scroll, so it sets busy (12393) as the rev 239 poem scroll capture
does; the rev 231 Elixir capture (392 tick 523) sends no busy, which is the only difference.

Buried Alive has no capture of its Read. The Wiki's picture (File:Buried Alive interface.png) shows the
handwritten scroll with its line breaks: lines 20 pixels apart, the first just under 30 below the middle of
the close button, which is interface 95 from its second line (222's lines are 21 to 24 apart).
The deed's scroll arrived one tick after the click in its only capture (391); ours opens it on
the click, like the long scroll (392, same tick).

## Books in crates and on shelves

`server/plugins/items/FoundBooks.plugin.js`. Search gives a copy to a player who has none: not carried, banked, in their grave or
still on the ground. The house bookcase also has each of them once it was found.

| Place | Book | Text |
|---|---|---|
| Farming Guild: crates (1264,3721), (1235,3738), (1228,3722), (1240,3751); shelves (1251,3733), (1246,3733), (1246,3736) (Wiki, oldid=14850392 and 14850391) | Gielinor's Flora: flowers, herbs, trees, fruit; bushes, hops, allotments | Indexed book (680); transcripts oldid=15097402, 15097404, 15097406, 15437751, 15097401, 15097405, 15402945 |
| Zul-Andra: crate (2197,3053), after speaking to High Priestess Zul-Harcinqa (Wiki, oldid=15397115 and 15397116) | Ohn's diary | Book (392); transcript oldid=15118442 |
| Rellekka: boxes (2664,3686) (Wiki, oldid=15313203) | Ballad of the Basilisk | Long scroll (625); transcript oldid=15313192 |

- **Pages.** I found none of them being found or read on rsprox.net or rsprox.com (searched for the places, the items, the titles and the
  lines). Lines are broken at live's 200 pixels, and pages as in the Wiki's pictures: every
  chapter of a Flora volume starts on a new page, and each volume has as many spreads as the Wiki has pictures of it. Ohn's diary follows
  the pictures of all eight of its spreads.
- **Ours.** "You find a book." and "You search the shelves but find nothing.": the Wiki gives the lines for the Ballad's boxes alone. The
  crates' empty line is the plain crates'. That a Flora volume is only given to a player without one is ours too; the Wiki says that a lost
  one can be reclaimed. A full inventory leaves the book there. Ohn's diary is only found once the High Priestess has told of Zulrah
  ("Tell me about Zulrah."): the server keeps nothing of a talk without it.

## Brewin' guide (rsprox recording 1849, rev 227)

An indexed book (680, `data/reading-indexed-books.json`) of 14 spreads, with eleven chapter links on its contents page.
Read is at tick 438, page turns and links at ticks 763-783 and 876-885.

- **Recorded:** pages 1-18 and 21-24, with their item pictures (zoom 200). The links "1: Ingredients" and "5: Plunder" were
  clicked; the other nine lead to the spread their chapter starts on.
- **From the Wiki:** pages 19-20 and 25-28, which the player did not turn to. The text is the Wiki transcript's, and the line
  breaks and pictures follow its screenshots of those pages. The whole book matches the transcript word for word.

## Farming manual (rsprox 243/974863)

An indexed book (680, `plugins/quests/myarmsbigadventure/data/farming-manual.json`) of six spreads with three chapter links; My Arm's Big
Adventure owns its Read, which opens it at any time. Pages 1-2 are as recorded (tick 11828). Pages 3-12 follow the Wiki's pictures of the
book line by line, and the whole matches its transcript word for word.

## From the Wiki's transcripts

I found none of these being read on rsprox.net or rsprox.com (searched for their titles, items and texts). Their lines are broken where live's own books break them: as many words as fit in 200 pixels of
the book's font (497), 15 lines a page.

- **Mount Karuulm diary** (indexed book, 680): [karuulm-notes.md](karuulm-notes.md).
- **Waterlogged journal** (indexed book, 680): [medallion-of-the-deep.md](medallion-of-the-deep.md).
- **My notes** (book, 392; `MyNotes.plugin.js`): Otto's logbook, empty until Ancient pages are copied into it with "Copy to log". The
  text is Transcript:My notes, both messages and copying without carrying the book are the Wiki's My notes page. All 26 pages fill
  15 and a half book pages at the rule above, as the Wiki says. Every table that drops an Ancient page lists only the first, so the
  drop becomes one of the 26 at even chance (Wiki: Skeleton (Ancient Cavern)); duplicates drop too. Ours: a copied page is kept,
  and a logbook with nothing copied opens as an empty book. Not covered: the Ancient Cavern's skeletons that are searched for pages.
- **Tattered request note, Guild history excerpt and Apatura's note** (the Hunter Guild's three papers, `hg_lore_1` to `hg_lore_3`;
  transcripts oldid=14609522, 14615148 and 14616231): each transcript has two pages, which fill the two pages of one spread of the
  book (392). Ours: that book, and the item's name as its title. How they are found is in [key-chests.md](key-chests.md).
