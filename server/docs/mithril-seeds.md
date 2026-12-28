# Mithril seeds

The `MithrilSeeds` item plugin handles the `Plant` action. It consumes one seed, places the
cache's `Flowers` object at the player's tile, then opens the one-time `Pick the flowers` /
`Leave the flowers` choice for that player. The flowers remain for 499 ticks when left. Their
reward is selected when picked from the OSRS Wiki's 1,001-part table. Planting has no animation;
picking plays sequence 827.

Planting moves one tile west, east, south, then north, choosing the first clipped step that is
available. The movement queue permits that single step through a spell freeze, while retaining
collision checks and other movement locks, matching the [Mithril seeds Wiki page](https://oldschool.runescape.wiki/w/Mithril_seeds).
The flower object remains visible in the world, but its `Pick` interaction is consumed; only the
planter can claim it through the dialogue shown on planting.

Flowers in a private area can only be picked by a player who is in it.

Planting rejects scenery visible on the destination tile, including loaded cache map locs in
normal-map private encounters, template locs in templated instances, and the player's own
private-area scenery. Runtime objects in a different private area at the same coordinates do
not block the attempt. Plain floor decoration (type 22) doesn't either, as it doesn't stop a fire;
clipped floor decoration does. Where flowers already grow the player is told "You can't plant seeds
here.", elsewhere "You can't plant your flowers here.".

An NPC on the player's tile is in the way too, unless content sets `allow` in the event
`mithril-seeds:npc-on-tile` { player, npc, allow }, as Pete Kayer's fights do.

RSProx captures 446 and 1604 confirm the Plant message, flower object id 2986, the Pick/Leave
dialogue, sequence 827 on Pick, the orange-flower reward id 2470 in one observed pick, and flower
removal about 499 ticks after planting. Capture 468 also shows the Plant/Pick flow. The captures
do not show a planting animation. Account details and raw capture logs are intentionally omitted.

## Places without flowers

In these places no seed takes, whatever is on the tile. The seed stays in the pack.
`plugins/items/data/mithril-seed-places.json` has their outlines and sources; a private copy on the same
tiles counts too.

| Place | What the player is told | Source |
| --- | --- | --- |
| Wintertodt, behind its doors | "It's far too cold for you to plant your flowers here." | [Mithril seeds](https://oldschool.runescape.wiki/w/Mithril_seeds?oldid=15365765) |
| Ancient Guthixian Temple | "A strange magical force won't let you plant your flowers here." | the same |
| Yama's Domain | "Yama's presence won't let you plant your flowers here." | the same |
| Underwater, off Fossil Island | "It's just a little too damp for you to plant your flowers here." | the same |
| Outside the Chaos Temple in Asgarnia | "The dwarves won't be happy if you plant your flowers here." | the same |
| Around Gilbert | "A colourful magical force won't let you plant your flowers here." | [2022 Pride event](https://oldschool.runescape.wiki/w/2022_Pride_event?oldid=15375458) |
| Realm of Memories | "The archaic atmosphere won't let you plant your flowers here." | [Realm of Memories](https://oldschool.runescape.wiki/w/Realm_of_Memories?oldid=15379492) |
| Death's Office | "You can't plant your flowers here." | [Death's Office](https://oldschool.runescape.wiki/w/Death%27s_Office?oldid=15394837) |
| Clan Wars, its battles and the free-for-all | the same line, ours: the Wiki has none | [Update of 20 October 2016](https://oldschool.runescape.wiki/w/Update:Halloween_2016?oldid=11842712) |
| Kalphite Queen's chamber | the same, ours | [Kalphite Queen](https://oldschool.runescape.wiki/w/Kalphite_Queen?oldid=15438778), change of 27 February 2020 |
| Elemental Workshop, upper level | the same, ours | [Mithril seeds](https://oldschool.runescape.wiki/w/Mithril_seeds?oldid=15365765), change of 7 April 2016 |
| The ship to Tempoross Cove | the same, ours | [Tempoross](https://oldschool.runescape.wiki/w/Tempoross?oldid=15432987), change of 14 April 2021 |
| Pest Control, the game itself | the same, ours | [Fire](https://oldschool.runescape.wiki/w/Fire?oldid=15428588) |
| The PvP Arena's room with the bank chests | the same, as recorded | rsprox.net 1604 (revision 225, world 479, PvP Arena (Legacy Duels)): refused on tick 40, on 3382,3268 |

The Wiki draws two of the outlines, both on its Fire page and for the same words about fires. The one around Gilbert is
used whole; the Pride event's page draws a larger one, which the Fire page had too until 7 October 2023, when its editor
found it too big ([revision 14475590](https://oldschool.runescape.wiki/w/Fire?oldid=14475590)). Of the one round the
Dwarven Mine only the square with the Chaos Temple is used, as the Wiki names no other part of it for seeds. That is a
whole map square, so the ground floor of the Heroes' Guild, the druids' stone circle north of Taverley and the witch's
house refuse seeds too, all with the dwarves' line: the Fire page added the square on 1 March 2022 because "the fire
prevention area actually includes this chunk north of taverley"
([revision 14250429](https://oldschool.runescape.wiki/w/Fire?oldid=14250429)).

The room at the PvP Arena ends at its walls, which is ours: in the same recording a seed grows outside, on tick 45, on
3383,3265. The two tiles in front of its northern gate belong to it, whether that is open or shut. The Elemental
Workshop's outline is its map square. The other places have the outline that the server already had for them, so that
Pest Control's landers and the Void Knights' Outpost are not part of it.

The Fire page says that several minigames allow neither fires nor mithril seeds and names the Duel Arena (today's PvP
Arena) and Pest Control. For the Duel Arena recording 1604 says otherwise: a seed grows in a duel on tick 191, and by the
arena on tick 45. Only in the room with the bank chests is one refused on bare floor; the two of ticks 339 and 341 were on
clipped floor decoration. Pest Control has nothing but that sentence.

Not done: Ignisia, at Wintertodt's camp, objects to seeds planted near her: "I get hayfever. Please take those flowers
away." ([transcript](https://oldschool.runescape.wiki/w/Transcript:Ignisia?oldid=14747653)). Here they grow without a
word from her. The Wiki doesn't say how near, or whether the flowers still grow.
