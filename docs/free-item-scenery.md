# Free items from scenery

Three kinds of scenery hand out an item:

- The small fishing net (loc `net`, Take), in `server/plugins/objects/SceneryTake.plugin.js`.
- The spade in Rimmington mine (loc `rimmington_mining_spade`, Take), in the same plugin. The loc also stands at Battlefront and in Civitas illa Fortis.
- The chicken coops (locs `chicken_coop_empty`, `chicken_coop_bare` and `chicken_coop_bare2`, all named "Coop", Search) at the Lumbridge and Falador farms, in `server/plugins/objects/ScenerySearch.plugin.js`.

## The arrive delay

All three act after live's arrive delay (osrs-docs, Mechanics: Delays): a player who stepped on the previous tick is delayed one more tick. The server runs an op on the tick after the arrival, so the op acts two ticks after the arrival. A player who clicks from beside the object is not delayed. Any world click on the tick a delayed op is due does nothing, a walk click included, as osrs-docs has input during a delay ignored. The full-inventory line comes before the delay, a tick after the arrival (233/00468 tick 496, the spade); ours for the other refusals. Ours: a player who is moved or dies during the delay gets nothing. `server/plugins/objects/ArriveDelay.js` holds the delay for all three.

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

## Not covered

- The ground spawns of eggs by the coops (`server/data/definitions/ground-items.json`) are left as they are; the Wiki lists them as item spawns (Egg, revision 15408299).
