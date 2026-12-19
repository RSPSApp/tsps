# NPC spawns from captures

`yarn refine:npc-spawns` (`server/scripts/refine-npc-spawns.ts`) corrects how existing spawns in `server/data/definitions/npc-spawns.json` stand, from what live OSRS shows in rsprox captures. It never adds or removes spawns.

## The captures

The capture index builds a sites file from every recording ([rsprox.net capture database](https://rsprox.net/database)):

```sh
python3 rsprox_index.py npc-sites --out npc-sites.json
```

Each **site** is one NPC at one place, gathered across recordings from the game's NPC updates: where it appears, the direction it faces when it comes into view, and every step it takes. Per site:
- **`watched`:** how often it was in view for 20+ ticks without engaging a player.
- **`still_share`:** how often it never left its tile.
- **`facing`, `facing_share`:** the direction it stood facing, and how many sightings agree.
- **`range_p90`:** how far from the site 90% of its sightings were, in tiles (the larger axis).
- **`range_max`:** the farthest from the site any of them was. The wander step needs it, so the sites file must carry it.
- **`labels`:** followers, roaming NPCs, props, instances and special-world-only NPCs. These are never used to change a spawn, except `unnamed`, which only says the NPC is a nameless multinpc parent (Aubury's `aubury_3op`).

The file holds NPC data only, no player names.

## The refinement

```sh
cd server
yarn refine:npc-spawns --sites npc-sites.json           # dry run: what would change
yarn refine:npc-spawns --sites npc-sites.json --write   # change it
```

1. **Pairing:** each spawn is paired with the site of the same NPC (same id, or same name for interchangeable copies) nearest to it on its plane, within 2 tiles (`--reach`), one to one.
2. **Stand still:** when the NPC stood still in at least 90% of 3+ watched sightings, the spawn gets `wanderRadius: 0`.
3. **Facing:** when, standing still, more than half of the sightings agree on a facing that differs from what the spawn gets now (its own `direction`, else south, the default), the spawn gets that `direction`. A majority is enough because NPCs that serve players turn towards them, so sightings catch them turned: the Grand Exchange's north clerks face north in only 61–65% of them, and its west banker faces west in 79%.

4. **Wander range:** an NPC that walks and can't be attacked (no form offers Attack) gets, as `wanderRadius`, the largest `range_max` of any site of that NPC (at least 1), when that's less than what it has now (the loader's default is 5). A radius can't be narrower than ground the NPC covered, so `range_p90` isn't used, and a sites file without `range_max` changes no radius. A monster's sightings include chasing players, so they don't measure its wander; and no radius is widened.

Options: `--min-watched`, `--min-facing` (default 0.5), `--reach`, `--only still|facing|wander`, and `--spawns <file>` to refine another copy of the spawn file.

**Directions** are in the spawn numbering, counted from south-west: 0 south-west, 1 south, 2 south-east, 3 west, 4 east, 5 north-west, 6 north, 7 north-east.

## The first run

On the spawns from before the Wiki batches, from 4,282 recordings (2026-10-08):
- 10,826 of 24,385 spawns paired with a site;
- **302 now stand still:** Iffie in Varrock, the Grand Exchange clerks, tool leprechauns, soldiers, guards, bakers, bartenders, the Sawmill operator and more. Without a `wanderRadius` they had wandered up to 5 tiles;
- **238 got a facing** other than south: soldiers and Shantay guards at their posts, ghost guards, thrower trolls, bankers (the Grand Exchange's face out of their booths), shopkeepers, fishing spots and disguised crabs.

## The second run

On the spawns the Wiki batches added (Varlamore, the Sailing islands, Varlamore's underground, the dungeons), once those were merged: **134 changed**, all Wiki spawns.
- **108 now stand still:** Varlamore's guards, capybaras, frogs, bartenders, the Hunter Guild, the shipwrights and others.
- **96 got a facing:** guards, bankers and bartenders at their posts, the disguised sand crabs, Pellem and Guildmaster Apatura facing north at the Hunter Guild, Shipwright Scott facing west at Port Roberts.

The port masters from the courier tasks were already placed from captures, so nothing changed for them.

## The Shayzien drill formation

The soldiers drilling in Shayzien (the cache's `shayzien_exercise_*` NPCs) now stand still, set by hand. They had wandered and faced south, so the formation fell apart.
- **The rows:** 31 soldiers in four rows at x 1503–1517, y 3639–3645 (the second row has a gap at 1505, as in live OSRS). They face north (`direction` 6).
- **The Drill Sergeant:** (1510, 3647), in front of the rows, faces south towards them (the default).
- **Evidence:** one recording, 32 sightings, one per NPC. All stood still the whole time; the soldiers faced north while punching and kicking (`human_unarmedpunch`, `human_unarmedkick`), and the sergeant faced south.
- **Why by hand:** the capture index counts an NPC facing another NPC as engaged, and drilling soldiers face whoever leads the drill. So it has no usable sightings of them, and `refine:npc-spawns` leaves them alone; a rerun doesn't undo this.
- **The drilling itself** (the punches and kicks) is ambient behaviour, for a later feature.

## Wander ranges

Issue #1706: the Blue Moon Inn's bartender and Aubury walked out from behind the counter and out of the shop, on the default `wanderRadius` 5. Live they stay within 2 and 3 tiles (44 and 32 recordings). The wander step (4 above) ran with `--only wander` on 4,282 recordings: **1,598 spawns** got a tighter radius, all NPCs that can't be attacked: shopkeepers and bartenders, citizens, workers, squires, Trader Crewmembers, butterflies, sheep and so on. A second run changes nothing.

**The Prifddinas rabbit** (9118, the Elven rabbit cave) was set by hand to `wanderRadius` 7, wider than the default of 5. One recording (2026-11-15, live world 369, rev 242) watched it out of combat for 33 ticks after the player arrived. In that time it roamed the whole closed cave floor, x 3291–3300 and y 12574–12583, as far south as (3293, 12574). From its Wiki spawn at (3295, 12581), radius 5 stops at y 12576; radius 7 covers the floor, and the cave's walls bound the rest.

**The hunter area north of Falador** (issue #6898, added to OSRS on 11 November 2026): six copper longtails and six ruby harvests at `wanderRadius` 10, set by hand. The tiles are the Wiki's [Copper longtail](https://oldschool.runescape.wiki/w/Copper_longtail) and [Ruby harvest](https://oldschool.runescape.wiki/w/Ruby_harvest) spawns. Four recordings (12 November 2026, revision 242) show the same twelve creatures roaming x 2974–3004, z 3394–3417, which is farther than the default of 5 reaches from those tiles; the widest single ruby harvest spans 20 tiles, and its radius is half that. The longtails were first set to 9 from those four; the 103 normal-world recordings of revisions 242 and 243 that show them put them across x 2971–3001, z 3393–3419 (2971 in 920015 and others, 3001 in 921901, 3419 in 921403, 923343 and 930023), 10 tiles beyond their outermost spawns on three sides, so their radius is 10. One later recording (local 1002659, revision 243) catches four longtails and four ruby harvests: all come back on one of these tiles, except one ruby harvest first seen a tile from its own (2986, 3408).

**The hunter areas east of the Al Kharid mine and west of Musa Point** (issue #6898): seven golden warblers at `wanderRadius` 10, five crimson swifts at 9 and seven tropical wagtails at 9, set by hand. The tiles are the Wiki's [Golden warbler](https://oldschool.runescape.wiki/w/Golden_warbler), [Crimson swift](https://oldschool.runescape.wiki/w/Crimson_swift) and [Tropical wagtail](https://oldschool.runescape.wiki/w/Tropical_wagtail) spawns. Recording local 1002659 shows the same number of each, and every caught bird that comes back does so on one of these tiles. The widest single creature spans 20, 18 and 17 tiles, and each radius is half that, rounded up; the warblers rest on two recordings only (swifts 13, wagtails 9, revisions 240-243).

### Measured radii, monsters included (2026-11-28)

The client cache has no wander range (OSRS keeps it server-side), so it was measured again for every spawned NPC from 3,141 rsprox recordings, this time from the widest ground an NPC covers rather than where it spends 90% of its time.

**Method:**
- A sighting is one NPC while it stays in view and moves at most two tiles a tick, so relocations (fishing spots) don't count as walking.
- Ticks where it faces someone are left out. Once it takes a hit, shows a health bar, chases or jumps, only what it did before counts.
- Spawns are grouped by NPC id and current radius. The span is the widest x or y distance that at least three sightings from two recordings reached, and the radius is half of it, rounded up.
- A span above 0 is high confidence with at least 5,000 idle ticks over 5 recordings, 5 sightings of 200+ ticks, and 30% of the long sightings within a tile of the span.

**Applied (5,460 spawns: 4,519 wider, 941 narrower, of which 93 now stand still):**
- **High confidence** (2,363 spawns, 239 groups): the measured radius. This includes the 93 now at 0 (61 NPC ids), which have their own bar: at least 2,000 idle ticks over 3 recordings, and here not one sighting of them moved a tile (the least watched have as few as 5 sightings, 3 recordings or 2,195 ticks).
- **At least this far** (3,097 spawns, 141 groups): NPCs seen walking further than their radius where the value isn't pinned down (rats, goblins, imps and others). They get the smaller of the measured radius and half the median long sighting, so the value errs low. A spawn already at 0 was left alone.

**Left alone:** medium-confidence differences, spawns with too few sightings, groups where one or two sightings went much further than the rest, fishing spots at 0, and Junior Jim (a shipwright who stands at 0).

**Cautions:**
- The `refine:npc-spawns` wander step no longer narrows to the 90th percentile (step 4 above). Its stand-still step still sets 0 where a site is still in 90% of sightings.
- The measurement counts recordings from every world, special ones included. It skips instances, and measures a multinpc parent under its own id.
- Radii of about 7 and more have a soft edge: read them as approximate.
- Walls can hide a larger radius, which makes little difference in game.

**Not done yet:**
- **medium-confidence and unwatched spawns**, which need more recordings;
- **ambient lines and animations**, which need a small feature to play them.
