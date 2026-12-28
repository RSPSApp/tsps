# Free items from scenery

Scenery that hands out an item:

- The small fishing net (loc `net`, Take), in `server/plugins/objects/SceneryTake.plugin.js`.
- Molch Island's king worm (loc `aerial_fishing_king_worm` 34648, Take), in the same plugin.
- The spade in Rimmington mine (loc `rimmington_mining_spade`, Take), in the same plugin. The loc also stands at Battlefront and in Civitas illa Fortis.
- The chicken coops (locs `chicken_coop_empty`, `chicken_coop_bare` and `chicken_coop_bare2`, all named "Coop", Search) at the Lumbridge and Falador farms, in `server/plugins/objects/ScenerySearch.plugin.js`.
- Barrels, nets, a sack and logs with a bronze axe on them, one row each in `server/plugins/objects/data/take-from.json`, also in the SceneryTake plugin.

## The arrive delay

The net, the king worm, the spade and the coops act after live's arrive delay (osrs-docs, Mechanics: Delays): a player who stepped on the previous tick is delayed one more tick. The server runs an op on the tick after the arrival, so the op acts two ticks after the arrival. A player who clicks from beside the object is not delayed. Any world click on the tick a delayed op is due does nothing, a walk click included, as osrs-docs has input during a delay ignored. The full-inventory line comes before the delay, a tick after the arrival (233/00468 tick 496, the spade); ours for the other refusals. Ours: a player who is moved or dies during the delay gets nothing. `server/plugins/objects/ArriveDelay.js` holds the delay for all of them.

The captures show this on every walk-up: the player faces the loc a tick after arriving, and the op acts a tick later (rsprox 227/01858 ticks 13824-13827, 234/03275 ticks 9351-9354, 232/03179 ticks 15055-15057, 233/00468 ticks 247-249).

## Small fishing net

From rsprox 227/01858 (ticks 13824-13835) and 234/03275 (ticks 9351-9354):

| Tick | What the server sends |
| --- | --- |
| The take | animation 827 (`human_pickupfloor`) |
| One tick later | the small fishing net (303) and sound 2582, with no message |

- **The net stays:** it can be taken again, also with a net already carried (01858: five nets in a row). The Wiki (Small fishing net (scenery), revision 15392185) says it "does not disappear after being picked up".
- **Clicked every tick:** a click on the tick the net arrives does nothing, so the player gets a net every other tick (01858 ticks 13826-13830).
- **Full inventory:** no source has it. Ours: "You haven't got room to hold that.", the spade's captured line.
- **No ground nets beside them:** the Wiki (Small fishing net, revision 15397475) lists every net as scenery except the one at Shipwreck Cove: "Most spawns are actually locations of a scenery version". `server/data/definitions/ground-items.json` had eight ground nets on or beside net locs, which are removed: Lumbridge Swamp (3244,3157), the Fishing Guild, the Corsair Cove dungeon, Camdozaal, the Wilderness, Burgh de Rott, the Isle of Souls and the Ruins of Unkah. Where a capture shows the area, no ground net spawns there (227/01858, 232/03174, 234/03275, 236/03929 and 227/00070). The Shipwreck Cove ground net stays; it is an item spawn on the Wiki and in rsprox 237/01106.

## Molch Island's king worm

The Wiki (King worm (scenery), revision 15330140): a take always gives one king worm (2162), and the scenery "unlike normal item spawns does not disappear after being picked up".

- **Ours:** no recording of it was found on rsprox.net or rsprox.com (searched by object name and number), and the Wiki has no timing, animation, sound or message. The take is the small fishing net's, the same kind of scenery: a worm every other tick when clicked every tick, and the no-room line with a full inventory.
- **No ground worm on its tile:** the Wiki counts four true item spawns on the island "in addition to this spawn". `server/data/definitions/ground-items.json` also had a ground worm on the scenery's own tile (1365,3632), which is removed. The other four stay.

## Rimmington mine spade

From rsprox 233/00468:

| Tick | What the server sends |
| --- | --- |
| The take (tick 249) | animation 832 (`human_pickuptable`), the spade (952), sound 2733 and the loc's empty version (`rimmington_mining_no_spade`), with no message |
| Full inventory (tick 496) | "You haven't got room to hold that." only, even with a spade already carried |

- **A spade already in the inventory:** the Wiki (Spade (scenery), revision 15319265) gives a spade only "if the player does not currently have one in their inventory". No source has a message for it. Ours: "You already have a spade.", a tick after the arrival like the full-inventory line, after "You already have an axe.", the refusal of the logs with a bronze axe in them (Wiki, Transcript:Logs (bronze axe), revision 15371890). Similar scenery that refuses answers with a line of its own (the Camdozaal pickaxe barrel, the sled).
- **Other placements:** the Wiki (revision 15319265) also has the loc at Battlefront (three) and in Civitas illa Fortis, where rsprox 237/01105 shows its empty version. They are handled the same way. Other spades with a Take option belong to their quests: Corsair Curse handles the one on the Corsair Cove beach (`sand_withspade`), and Beneath Cursed Sands the one in the Ruins of Ullek.
- **Respawn:** 77 ticks after the take: in 00468 the empty loc replaced the spade on tick 249 and the spade came back on tick 326, a single sample. The Wiki says "roughly 30 seconds" (50 ticks, revision 15319265) and its Item spawn page (revision 15320105) scales item respawns by world population, which might explain the difference; a normal-world recording outranks the Wiki, so 77 is used, and nothing in TSPS scales respawns by population.

## Chicken coops

From rsprox 232/03179 (ticks 15055-15186):

| Tick | What the server sends |
| --- | --- |
| The search | "You search the coop and find an egg.", animation 832 (`human_pickuptable`), the egg (1944) and sound 2581 |
| Full inventory | "You search the coop and find an egg but you don't have room to take it." only |

- **Every search finds an egg:** the Wiki (Coop, revision 15131891) agrees. Searched from beside the coop every tick, it gave an egg on five ticks in a row (ticks 15181-15185).
- **Placements:** `chicken_coop_bare` is at Falador farm (3016,3296) as well as Lumbridge; the Wiki lists all of them. The recording covers the Lumbridge coops at 3227,3301 and 3232,3301.

## Barrels, nets and a sack

| Scenery | What a click gives | What it does then |
| --- | --- | --- |
| Barrel of cooking apples (`lunar_pirate_apple_barrel_apples` 16885), Pirates' Cove, Lunar Isle and the Lady Zay | a cooking apple | one take in three empties it for everybody for 39 ticks |
| Barrel of rotten apples (`lunar_pirate_apple_barrel_brownstuff` 16884), the same places | a rotten apple (1984) | the same |
| Tar barrel (`lunar_pirate_small_tar_barrel` 16860), the same places | swamp tar | the same |
| Net (`swan_seaweed_net_full` 13609), Piscatoris Fishing Colony | seaweed | empty for everybody, and full again in time for one every 4 ticks |
| Barrel (`varlamore_mining_pickaxe_barrel` 51495), Cam Torum | a bronze pickaxe, for a player with no pickaxe worn or in the inventory | stays |
| Sack (`wild_sack` 14743), outside the Mage Arena bank (3093,3956) | a knife, for a player with none in the inventory | stays |

- **The Lady Zay's barrels:** rsprox.net 3024 (rev 231, world 367). The item comes on the tick after the last step, without an arrive delay, animation, sound or line. A take that empties the barrel says "The barrel became empty." (spam) in the same tick: tar on tick 4136 and back on 4175, apples 4438 and 4477, rotten apples 4663 and 4702, 39 ticks each. The Wiki has 24 seconds (40 ticks; Barrel (cooking apples), revision 15435266, and Tar barrel, revision 15435272); the recording is used. The chance is Mod Ash's, on the same pages. The empty barrels the map itself has stay empty.
- **The nets:** the Wiki (Net, revision 15323389) says seaweed can be collected every 4 ticks. The net is full again 3 ticks after a take, so a click on the tick a player sees it gives the next one on the fourth. Its own change of 10 December 2015 and the Piscatoris Fishing Colony page (revision 15376333) say 3 seconds, which is 5 ticks.
- **The pickaxe barrel:** the Wiki (Barrel (Cam Torum), revision 15319238). The boxes are those of its sister, the Ruins of Camdozaal's barrel (Transcript:Barrel (Ruins of Camdozaal), revision 14365397), and so is the animation, 832.
- **The sack:** the Wiki (Sack (Wilderness), revision 15209290): the knife is only in this one, "if they do not have one in their inventory", and the other sacks yield nothing.
- **Ours:** I found the nets, the pickaxe barrel and the outcome of a search of these sacks in no recording on rsprox.net or rsprox.com (searched by object number, item and words). Two players click this sack (rsprox.net 4155 tick 1810 and 3344 tick 4138), but a click on the web beside it replaces theirs in the same tick. So the sack's lines follow the coops' and the crates' ("You search the sack and find a knife.", "You search the sack but find nothing.", "You search the sack and find a knife but you don't have room to take it."), and a full inventory gets the spade's line at the Lady Zay's barrels and the nets.

## Logs with a bronze axe

The loc `log_withaxe` (5581, Take-axe) stands at ten places in the cache: Fred's farm and Groats' farm by Lumbridge, Draynor Village, Seers' Village, the Feldip Hills, Prifddinas, the Avium Savannah, Auburnvale (1366, 3362), another spot in Varlamore (1350, 3298) and the Great Conch (3127, 2414). The Wiki (Logs (bronze axe), revision 15371887) also lists Neitiznot, where the cache has the empty logs (`log_withoutaxe`, no option). From rsprox 226/1695:

| Tick | What the server sends |
| --- | --- |
| The take (tick 8997) | the axe (1351), sound 2733, the empty logs (`log_withoutaxe`) for everybody and the box "You take a bronze axe from the logs.", with no animation |
| 49 ticks later (tick 9046) | the axe is back on the logs |

- **An axe worn or in the inventory:** the box "You already have an axe." (rsprox 241/911405 tick 697). The Wiki counts anything with the "Axe" attack type, the zombie axe included, which is the cache's item category 35.
- **Ours:** a full inventory gets the spade's line, in a box.
- **No ground axes beside them:** `server/data/definitions/ground-items.json` had one at each Lumbridge farm, which are removed. The Wiki (Bronze axe, revision 15400133) lists those as logs, not item spawns.
- The logs in Bryophyta's lair (32536) are the lair's own (docs/edgeville-dungeon.md).

## Not covered

- The candles on Entrana (loc 19127, Steal): the Wiki (Candles, revision 15366271) has the level, the experience and the punishment, but not the chance.

- The ground spawns of eggs by the coops (`server/data/definitions/ground-items.json`) are left as they are; the Wiki lists them as item spawns (Egg, revision 15408299).
