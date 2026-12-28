# Medallion of the Deep

`server/plugins/items/MedallionOfTheDeep.plugin.js` with its units in `server/plugins/items/medallionofthedeep/`, and the journal's
text in `server/plugins/items/data/waterlogged-journal.json`. Members only.

Eight fragments from the islands of the Sailing skill make a neck slot item that does in place of a fishbowl helmet and a diving
apparatus. The rules and texts are the Wiki's:
[Medallion of the Deep](https://oldschool.runescape.wiki/w/Medallion_of_the_Deep?oldid=15385643),
[Medallion fragment](https://oldschool.runescape.wiki/w/Medallion_fragment?oldid=15385634) and its
[transcript](https://oldschool.runescape.wiki/w/Transcript:Medallion_fragment?oldid=15433752). One recording shows a fragment being found,
the crab monument's (rsprox 944, revision 235, world 367, tick 1436). I found none of the rest: rsprox.net has no recording with either
of the two varbits below, and rsprox.com none with the items' names or lines. Its searches by number (varbits, items, objects, NPCs) failed,
so those weren't searched.

## The fragments

A fragment is there for a player who doesn't have that one and hasn't made the medallion. Each has its collection log entry.

| # | Where | How | Code |
| --- | --- | --- | --- |
| 1 | Dognose Island | The rusty chest, 1 in 4 ([thieving.md](thieving.md)) | `PicklockChests.Thieving.js` |
| 2 | Coral Nurseries (3285,8859) | Investigate the coral reef | `Fragments.MedallionOfTheDeep.js` |
| 3 | The Onyx Crest | Its pirates: 1 in 6 from a kill, 1 in 10 from a pickpocket, before their loot is rolled and in place of it | `Fragments.MedallionOfTheDeep.js` |
| 4 | Vatrachos Island | A fruit used on the raccoon, any of the 16 on [its page](https://oldschool.runescape.wiki/w/Raccoon_(Vatrachos_Island)?oldid=15291756) | `Fragments.MedallionOfTheDeep.js` |
| 5 | Port Roberts | Any theft from the silver stall, besides its loot | `Fragments.MedallionOfTheDeep.js` |
| 6 | Shimmering Atoll | Any log from its teak trees | `Fragments.MedallionOfTheDeep.js` |
| 7 | Isle of Bones (2532,2540) | Investigate the cauldron | `Fragments.MedallionOfTheDeep.js` |
| 8 | Wintumber Island | Chart the crab monument while on the island, again if it was charted before ([sea-charting.md](sea-charting.md)) | `Generic.Charting.js` |

The drop table of every Pirate has the third fragment ("only if the Pirate is located on The Onyx Crest"), so it is taken out of a kill
anywhere else through `npc-drops:context`. The pickpocket's goes through `thieving:loot`; its loot is marked `single`, which
the rogue outfit and the leagues' double loot leave at one.

Other plugins can ask whether a fragment is to be had: `medallion-of-the-deep:fragment-due` `{ player, itemId, due }`.

## The journal and the crate

The crate near Henderson on the Pandemonium (3048,2979) has the waterlogged journal
([transcript](https://oldschool.runescape.wiki/w/Transcript:Crate_(The_Pandemonium)?oldid=15313764)). Reading it opens the indexed book
(680): twenty pages with five links on the first two. The text is its
[transcript](https://oldschool.runescape.wiki/w/Transcript:Waterlogged_journal?oldid=15047223)'s, and the pages and lines are broken where the Wiki's pictures of it are.

Once the medallion is made the crate gives a lost one back instead, also while the first lies in a STASH unit (23 September 2026).

## Putting it together

Any fragment used on any other. Before the journal is read, a box says the player doesn't know what to do with them; with fewer than eight carried, a box says
how many are left. All eight make the medallion, for 750 Sailing and 500 Crafting experience (no Magic since 24 November 2025).

The game's own two varbits are kept: `motd_journal_read` (19538) and `motd_crafted` (19539), saved as
`medallion-of-the-deep:journal-read` and `medallion-of-the-deep:crafted`.

The recipe's 63 Sailing is no requirement here: the page explains it as the level that reaches the last island, and the transcript has no refusal for it.

## Worn

| Place | What it does |
| --- | --- |
| Fossil Island's sea floor | The oxygen bar stays full; past the wreck it only loses 80% less ([fossil-island-underwater.md](fossil-island-underwater.md#oxygen-wiki)) |
| Mermaids' dives | Count as dressed ([sea-charting.md](sea-charting.md)) |
| Mogre Camp | Murphy takes the wearer down during Freeing Pirate Pete ([Wiki](https://oldschool.runescape.wiki/w/Mogre_Camp?oldid=15434803)), and has no spare helmet or apparatus for them (ours) |
| Harmony Island, Mos Le'Harmless' underwater stairs, The Red Reef | As before ([loc-teleports.md](loc-teleports.md)) |

## Ours

- The line for taking the journal: the transcript leaves it out. A player who still has the journal gets "nothing of note".
- Opening the journal counts as having read it.
- The teaks' box. Its words are the ones the reef's, the stall's and the cauldron's lines start with.
- With a full pack the reef, the cauldron and the crate answer "You don't have enough inventory space.", as the crab monument does. The stall and the teaks say nothing and give the fragment on a later go.
- The Wiki counts a fragment in the pack or the bank as had. Here one in a grave or on the ground counts too.
- The box's number of missing pieces is a figure, and counts the pieces not carried.
- The pieces are kept while the experience can't be had (`::lockxp`, a world mode).
- Preset copies (PvP presets) of the pieces and of the raccoon's fruit are refused, as in Crafting.

## Not done

- The medallion can't be taken off underwater (Wiki). Its message isn't known, and here it can be.
- Murphy's dives after Freeing Pirate Pete: his "Go Diving." has no trip behind it for anybody yet.
