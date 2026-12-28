# Mount Karuulm's old notes

Seven stone chests in the Karuulm Slayer Dungeon each hide one of the old notes. Each note can be read, and all seven combine
into the **Mount Karuulm diary**.

Code: `server/plugins/items/KaruulmNotes.plugin.js` (the chests, Combine), on `server/plugins/items/OldNotes.js`, which the
[Lithkren Vault notes](lithkren-vault-notes.md) use too; the note texts are in `server/plugins/items/data/karuulm-notes.json`.
The diary's Read is an entry in `server/plugins/items/data/reading-indexed-books.json`. Tests:
`server/tests/old-notes-and-papers.test.cjs`.

## From the Wiki

| Chest (gameval) | Tile | Note |
|---|---|---|
| `karuulm_crate_notes_1` | 1331,10209,1 | `karuulm_notes_1` |
| `karuulm_crate_notes_2` | 1261,10201,0 | `karuulm_notes_2` |
| `karuulm_crate_notes_3` | 1303,10247,1 | `karuulm_notes_3` |
| `karuulm_crate_notes_4` | 1323,10214,2 | `karuulm_notes_4` |
| `karuulm_crate_notes_5` | 1305,10229,0 | `karuulm_notes_5` |
| `karuulm_crate_notes_6` | 1355,10243,0 | `karuulm_notes_6` |
| `karuulm_crate_notes_7` | 1351,10269,0 | `karuulm_notes_7` |

- **Search** (Stone chest, oldid=15202951): a player without a copy of that chest's note gets it, with "You find some notes in
  the crate which you take."; with a copy, "You search the crate but find nothing of interest."
- **Combine** (Old notes (Mount Karuulm), oldid=15189125): on each note since 9 September 2021; it needs all seven.
- **The diary** (Mount karuulm diary, oldid=15282400; Transcript:Mount karuulm diary, oldid=14330263): the indexed book (680), a
  contents page and the seven notes in order. The pages follow the Wiki's pictures of all seven spreads. A lost diary can be had
  again from a house's bookcase (`server/plugins/skills/construction/Bookcase.Construction.js`).

## Ours

I found none of this on rsprox.net or rsprox.com. rsprox.net was searched for the seven chests, the notes, the diary and their texts,
rsprox.com for the texts and the items' names.

- A note counts as a copy wherever the player still has it: carried, banked, dropped and still on the ground, in their grave or at
  Death's Office. The diary does not count: a player who combined the notes can find all seven again.
- The sound of a find (2582), the notes' interface (291) and how the lines are broken and centred in it are the Lithkren notes'
  (recording 722).
- With a full inventory the chest gives nothing and says that there is not enough space.
- What Combine says: with all seven, the Lithkren notes' line, "You combine the notes into a makeshift book."; without them, "You
  need all seven notes to combine them."
