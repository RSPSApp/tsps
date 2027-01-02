# NPC spawns

`server/data/definitions/npc-spawns.json` holds every NPC spawned with the world, one per line: `id` (or `key`, an `NpcIdentifiers` constant), `name`, `x`, `y`, `level` (the plane), and optionally `wanderRadius` (default 5) and `direction`. `NpcSpawns.plugin.js` registers it; plugins can veto a spawn (`canSpawnNpc`).

The client cache has no spawns: OSRS keeps them on the server. The file came from a one-time import, then captures and plugins added to it by hand. Areas released since then had none, until this script.

**Veos at Port Piscarilius** uses parent `2147` at `(1825,3691,0)`, rather than the fixed Port Sarim form `10724`.
The pinned revision 241 dump and active revision 242 cache resolve `veos_pisc_vis` (12146): `2` is Veos without
his amulet (10726), `1` wears it (10727), and `0` hides him. Both visible forms offer Port Sarim and Land's End.
X Marks the Spot publishes the value per player on login and relevant quest-stage changes: the
[Wiki's Veos page](https://oldschool.runescape.wiki/w/Veos) places the amulet after X Marks completion and
departure at A Kingdom Divided's earthquake. The [AKD walkthrough](https://oldschool.runescape.wiki/w/A_Kingdom_Divided)
places that earthquake during Fuggy's ship conversation, stage 12 here; existing Herbert parent 11125 takes
over from 12. This boundary combines Wiki sequence and Herbert's cache table, without a midquest Piscarilius
transition recording. Initial values 2 and 1 appear in captures 225/01556 (Wintertodt beta) and 236/03915
(Deadman), respectively; those establish recorded values, not normal-world departure timing. The existing
dock and ship Herbert rows stay in place and resolve through their own quest transforms. A retained Veos
departure line rechecks his current form before sailing, so a quest change that hides him cancels that trip.

Native verification on revision 242 used two anonymous rendering clients: Fuggy's actual conversation
advanced one viewer from AKD 11 to 12, hiding Veos and showing Herbert, while the other viewer at 11
still rendered Veos with the correct onward menu. Plain Veos and Herbert's native direct options reached
the shared Port Sarim and Land's End ship decks. A cancelled Veos dialogue followed by a different
destination sailed to the newly selected port. Native logout, a flushed SQLite save and a fresh browser
login retained completed-stage visibility. Quest/location setup was controlled; this was not a full quest
playthrough or a recorded OSRS departure-timing comparison. Independent review also found and verified
the fix for Dragon Slayer II retaining a cancelled destination and replacing the guarded travel callback.

## Adding an area from the Wiki

`yarn sync:npc-spawns` (`server/scripts/sync-npc-spawns.ts`) adds the spawns an area is missing, from the OSRS Wiki:

```sh
cd server
yarn sync:npc-spawns --box 2520,2170,2660,2310 --box 2560,8560,2640,8660 --tag Wyrmscraig            # dry run
yarn sync:npc-spawns --box 2520,2170,2660,2310 --box 2560,8560,2640,8660 --tag Wyrmscraig --write    # add them
```

| Option | Meaning |
| --- | --- |
| `--box minX,minY,maxX,maxY[,plane]` | The area, inclusive; repeatable. Every plane unless one is given. |
| `--tag <word>` | Prefer Wiki versions whose label has it ("Wyrmling#Idle (Wyrmscraig)"). |
| `--id <Name>=<id>` | Use this NPC id for a page's spawns. |
| `--skip <Name>` | Leave a page's spawns out (Leagues, events, quest states). |
| `--radius <tiles>` | How far an existing spawn may be from the Wiki's and still match (default 4). |
| `--report <file>` | Write every map square's gaps as JSON instead: area name, spawn counts, missing NPCs with their labels. Nothing is written to the spawn file; without `--box`, the whole map. |
| `--wiki <file> [--save]` | Read a saved copy of the Wiki data, or (with `--save`) fetch and write one. A full fetch is about 90 requests. |
| `--repair-identities` | Also reconcile literal IDs whose current-cache name contradicts the authored name, using unique nearby Wiki/cache evidence. Opt-in; dry run unless `--write` is supplied. Not combined with `--report`. |
| `--spawns <file>` | Alternate spawn input/output, useful for isolated regeneration checks. Defaults to `server/data/definitions/npc-spawns.json`. |

**Where the Wiki keeps spawns:**
- **Monsters:** `{{LocLine}}` coordinates, one per spawn (bucket `locline`), with ids per page version from bucket `infobox_monster`.
- **Single NPCs:** the infobox's `{{Map}}` in the page's wikitext, with ids from bucket `infobox_npc`. A polygon, rectangle or line outlines an area: it becomes one spawn at its centre. Every `{{Map}}` on a `|map =` line counts, labelled or not (`|map = Port Sarim Docks {{Map|…}} Port Piscarilius {{Map|…}}`).
- **Not counted:** pages without an NPC infobox (LocLine also places scenery and items), and historical or event pages without real ids.

**NPCs with several versions:** an infobox's `map1`, `map2`… belong to its `id1`, `id2`… (Guild Hunter Fox: `map1` the Hunter Guild with `id1` 13426, `map3` the Avium Savannah with `id3`, injured). The script pairs them by that number. It used to take the versions in the data bucket's order, which differs, so 60 spawns on 32 pages got the wrong id or a quest stage; they're fixed below.

**Choosing the id:** a LocLine row has no version, so the script picks: a version whose label has a `--tag`, else the id existing spawns of that NPC already use most, else the first. The dry run prints each choice.

**Add-only.** Per NPC name and plane, a Wiki spawn with an existing one of that name within `--radius` is already there (closest pairs first), and leftover existing spawns **in the same 64×64 map square** still count, so only the difference in number is added there (the Wiki spawns furthest from any existing one). A spawn elsewhere on the map doesn't stand in for one missing here, so a whole-map run counts correctly. Nothing is moved or removed, so a second run adds nothing. In an area that already has its spawns, only real gaps show up: Lumbridge has 85 Wiki spawns and 84 existing, and the script would add 7. Added spawns carry `"source": "wiki"`, so they can be found and replaced by captured positions later.

**Wander radius:**
1. For a non-attackable NPC, an established explicit radius wins over the implicit default when at least two explicit spawns agree and they are the majority: 0 for fishing spots, bankers, tool leprechauns and other stationary NPCs.
2. Otherwise what existing spawns of that NPC mostly use, counting a missing radius as the loader's default 5 (by id, else by name).
3. Otherwise 0 for an NPC without a walk animation in the cache.
4. Otherwise the loader's default (5).

The Wiki map's `r` only sizes its marker, so it isn't used: Mortimer's map has `r=4`, and he wanders one tile (rsprox captures).

**Wander rate:** each server tick a wanderer that is home, out of combat and not interacting has a 1 in 8 chance to pick a new destination within its radius of the spawn, also while it is still walking to the last one (`NPCMovementCoordinator.WANDER_CHANCE`). In the rev 242 rsprox captures (604 recordings, about 13 million NPC ticks away from combat and other NPC updates) an idle wanderer starts walking on 10-13% of ticks: Man (`man`, `man2`, `man3`) on 10.2-10.4%, walking 26-27% of the time, and wanderers on open ground (jungle and polar birds, squirrels, rats) walking 40-54% of the time. A simulated 1 in 8 on open ground with radius 5 gives 12.4% and 42.5%, and the highest recorded start rates are 12-13%, so the captures bound the roll at about 1 in 8, which is what we use. The lower recorded rates are consistent with rolls for a blocked tile or the NPC's own. This departs from the osrs-docs random-walk page, which derives 300 or 260 per 1,000 per server tick from client-side code (10/1,000 per client tick): the earlier 26%, which gives 25.7% and 67%.

**Wander route:** the walk is queued as its destination alone, and each step is aimed at it afresh: diagonally, else east/west, else north/south (`MovementQueue.validatedStep`). So a wanderer that meets a wall slides along it, and one with no step free stands still and keeps the destination until the next roll replaces it (an NPC or player in its way may move off first). Ours: a blocked wanderer in a region nobody is in drops the destination, so it stops being processed. Queued as the tiles of a straight line, as before, a walk ended at the first tile the line couldn't enter: on the real map the seven Edgeville Men then walked 19.5% of ticks, 42% of their walks one step long, against 27.0% and 26% for the live Edgeville Men (rsprox captures: 80 of the 295 rev 240-242 recordings with Men there, about 340,000 NPC ticks, leaving out ticks within 10 of any other update on the NPC; unfiltered over all 295 it is 26.5% and a mean walk of 3.1 steps). Aimed at the destination they walk 25.4% of ticks with 25% one-step walks, and walks of 2 to 8+ steps in the live proportions. The aim carries most of that (24.0% with a blocked walk still dropped); keeping the destination adds the last point and a half. The rest of the difference is ground the live Men reach and ours don't (3% of their time, west, north and south of the building at 3092-3096), not looked into.

### Repairing mismatched identities

Add-only matching uses the authored NPC name, so it cannot notice an imported row
whose numeric id now refers to a different NPC. `--repair-identities` reconciles
that mismatch before planning additions. It requires one unique ID among nearby
Wiki candidates on the same plane, with both the Wiki name and the cache name
agreeing with the authored name. The area boxes, skip decisions and `--only`
labels still apply. Ambiguity or missing evidence is reported without changing
the row. Correct variants, explicit cache `key` entries and unnamed rows remain
unchanged, as does a nameless multinpc parent one of whose variants has the name: live
spawns the Leagues Tutor at 3226, 3215 as 317 (cache name `null`), which `league_account`
(varbit 10031) shows as the main game's 316 and hides from a league character, so it is not
"repaired" to the Wiki's 316. Coordinates, facing, wandering and other metadata are retained.
Repair evidence retains every plausible Wiki ID before the normal add-only
`--tag`/`--id`/most-used choice and name/tile deduplication; those choices cannot
make an ambiguous source pin appear unique.

The writer accepts valid one-record-per-line JSON with LF or CRLF. It retains the
original bytes of untouched records, including their spacing, and the existing
line ending. This avoids reformatting older imported/captured rows while making
a focused identity correction. Malformed or multi-record lines are rejected.

On 24 October 2026, the [Key Master](https://oldschool.runescape.wiki/w/Key_Master)
row at1310,1251,0 still used5870, which cache241 names Patchy; the current Wiki
and cache identify the Key Master as12599. The real Patchy at3677,2978 keeps5870.
`server/tests/fixtures/npc-spawn-identity-wiki.json` preserves original infobox
id/map lines extracted from the canonical Wiki authoring cache
`osrsreboxed-db/data/dialogues/npc-pages.json`, rather than a repaired output or
per-NPC override. This spawn file is owned by the TSPS sync pipeline;
osrsreboxed-db has no spawn exporter.

Reproduce the correction, then repeat the command to verify zero repairs and
identical file bytes:

```sh
cd server
TS_NODE_COMPILER_OPTIONS='{"target":"es2020"}' node node_modules/ts-node/dist/bin.js scripts/sync-npc-spawns.ts --wiki tests/fixtures/npc-spawn-identity-wiki.json --box 1310,1251,1310,1251,0 --repair-identities --write
```

Validation uses `tests/npc-spawns-sync.test.cjs` and
`tests/npc-spawn-refine.test.cjs`, including the actual CLI on isolated LF/CRLF
fixtures, unchanged unrelated bytes, repeated regeneration and cache identity.

**Wiki map layers.** The Wiki draws many dungeons on their own map layers (`mapID`), whose coordinates or plane can differ from the game's: the God Wars Dungeon is on plane 0 there and 2 in the game, and the Stronghold of Security's floors are each shifted (the Sepulchre of Death by +352, +288). Before comparing, each Wiki map square on a layer votes, through its spawns, for the shift that puts them on existing spawns of the same NPC:
- **A square is aligned** when at least 2 spawns, and half of those with a same-name spawn anywhere, agree on one shift.
- **A layer whose aligned squares all agree** takes that shift everywhere, its empty squares too.
- **A layer holding places shifted differently** uses each aligned square's own shift. Its other squares stay unaligned, are labelled "Wiki map layer not aligned", and are left out.

The surface (`mapID` 0, or none) is in game coordinates already.

**Decisions** live in `server/data/definitions/npc-spawn-sync.json`, so every run respects them. Each has a `label`, `skip` (leave the spawns out) and `why`:
- `categories`: cache NPC categories (opcode 18). Category 2353 holds the Sailing sea creatures (sharks, rays, krakens, seabirds): labelled, not skipped.
- `names`: cache NPC names. The Stronghold of Security doors are skipped, since tsps opens them as scenery.
- `pagePatterns`: Wiki page titles. Leagues, Deadman and holiday-event pages are skipped.
- `boxes`: areas a plugin spawns itself (Pest Control's island, the Theatre of Blood, Scurrius' lair).
- `unalignedLayers`: how unaligned Wiki map layers are treated (skipped).

**Checks it prints:**
- NPCs on the Wiki with ids newer than this cache.
- Spawned NPCs with a combat level but no drop table or stats. Drops come from the Wiki drop dumper in osrsreboxed-db (`plugins/npcs/NpcDrops.plugin.js`); rerun it for an area newer than the last dump.

## Wyrmscraig

Added with the command above: 84 spawns on the island and in the Wyrmscraig Cavern.
- **The villagers:** Cormac, Ffion, Muriel, the Auchrie residents (Rian, Catriona, Baldwin, Angus), Oisin, Declan, Mr Supplies Jnr, Geoff, and Mortimer (the post-quest version with Assignment and Trade, 16175). Keenan has no NPC infobox on the Wiki, so he isn't placed.
- **Monsters:** wyrmlings (16297, the Wyrmscraig idle version), wyrms, lava strykewyrms, mountain trolls, bats.
- **Animals:** goats, chickens, bunnies, a yak, seagulls, and great white sharks in the sea around it (a Sailing encounter; they can't be reached without a boat).
- **Other:** golems and fishing spots.

The existing Mad Angel matched and wasn't doubled. All of them that fight have drop tables and stats.

- **Not wandering:** the broken golem (no walk animation) and the fishing spots, which jump between tiles instead ([fishing.md](fishing.md), "Spot movement"); the cavern's lava eel spot stays where it is.
- **Sandy looking out of the window (6537):** a revision 242 run of The Hand in the Sand (rsprox local 1002235, tick 8266) adds him on the desk Sandy's own tile, 2788,3176, when `handsand_sandy_multi` turns them; the row stood a tile west.
- **Mortimer:** live spawns the parent `slayer_master_mortimer` (4462), which transforms on `ffg` into the post-quest version with Assignment and Trade (16175), and wanders one tile around 2590, 8614 (rsprox captures). The client animates an NPC from its parent: 4462 has `mortimer_idle` and a walk animation, while 16175 has none, so spawned as 16175 he stood in the default pose and couldn't walk.
- **Mountain trolls:** the Wiki lists 936–942 and 16330–16332 under one version, identical in the cache; the script used 936, which existing spawns use.
- **The goats** (16298): the script had placed 16302, the retired goat of the mainland, which has no options. The Wiki's version for the island is 16298, and in the cache that one has Prod. A rev 243 recording described in #10149 saw the 21 return to or keep within 3 tiles of home (`wanderRadius` 3): 12 homes are where goats came back, and match the Wiki's; 5 are the middle of a full 7 by 7 range, which moved 2564,2187 and 2580,2196 (the Wiki has 2564,2186 and 2576,2194); of 4 it saw part of the range, which moved 2582,2192 (2581,2191). Those three rows have `#10149` as their `source`. Geoff never moved from 2577,2202, facing south.
- **Not covered by spawns:** dialogue, the two shops, Mortimer's Slayer assignments and golem crafting.

## Varlamore (surface)

```sh
yarn sync:npc-spawns --box 1024,2752,1919,3455 --write
```

2,391 spawns across 47 areas, which had 186 before. The largest are Civitas illa Fortis (374), the Tlati Rainforest (254), the Avium Savannah (221), Aldarin (198), Auburnvale (93) and Laguna Aurorae (89).
- **Kept:** 270 Sailing sea creatures along the coast, and 94 spawns of NPCs without drops yet (Strangled, giant mosquitoes, carnivorous chinchompas, Sunlight antelopes, a few guards); their tables come with the next monster and drop dump.
- **Left out:** the Leagues Navigator; the Gemstone Crab and Sol Heredit, which plugins spawn themselves.
- **Not covered:** Varlamore's underground (Cam Torum, the Ruins of Tapoyauik, the Stalker Den), for a dungeon batch.

## Sailing islands and seas

1. **Every empty surface map square outside Varlamore** (190 squares, from the gap report, `--box` per square): 1,932 spawns. That's The Great Conch, Isle of Serpents, Cape Conch, Dognose Island, The Summer Shore, The Onyx Crest, Anglers' Retreat, The Crown Jewel, Charred Island, Sunbleak Island and the rest, with the sea around them.
2. **Sea creatures off coasts tsps already covers:** `--box 0,0,16383,16383,0 --only "Sailing sea creature"`, 280 spawns. Narwhals, bull sharks, albatrosses, terns, vampyre krakens and orcas off Morytania, the Fremennik isles, Kourend and Karamja. Nothing else is added there.

- **Crabs that trappers catch:** nine red crabs on the Pandemonium (15089, the Wiki's pins; nine at once in
  rsprox.com 06d830d66c0b475c88eeb720c1191620, rev 243). The Crown Jewel's fifteen rainbow crabs are five of each kind (15091, 15092, 15093), as in
  rsprox.net 944 and 960 (rev 235); the Wiki doesn't say which pin is which, so the kinds are placed roughly by where each was seen.
- **Left out by the decisions:** Tempoross and its props (ammunition crates, spirit pools), the Soul Wars Avatar of Creation, the Wiki's Void Knight and squire on Pest Control's island (the plugin spawns its own), and The Node, the Group Ironman starting island.
- **Left for later:** Lucien's camp (its skeletons and undead mages look quest-related) and the "Meaty Aura Logist" rows.
- **Lantern fishing spots (#7936):** the Wiki's Fishing spot (lantern) page places all 18 with a LocLine, which carries no version, so the sync gave every island 15074. The cache names each id by its map square (`0_46_35_lanternfish` and so on), so each island now has its own: 15074 the Onyx Crest, 15078 Wintumber Island, 15081 Laguna Aurorae, 15085 Buccaneers' Haven. Recordings since cut three of them to the live number, below.
- **Boat fishing spots (#7936):** 16338 (Bay of Sarim), 16339 (Rimmington Strait), 16340 (Catherby Bay) and 16341 (Mudskipper Sound) lie in map squares that already had spawns, where the second run added only sea creatures. They were added by hand at their Wiki pages' map pins, as the sync placed 16342 and 16343. A pin can lie inside the 5x5 spot: rsprox.com recordings have 16340 at (2826, 3412) and 16341 at (2890, 3132), one and two tiles south-west of theirs, so both were moved. 16338, 16339 and 16342 stand on their pins there too; no recording has 16343.

## Fishing spots

The Wiki pins every tile a spot was ever seen on, not one pin a spot, and its LocLines carry no id. So the sync had filled whole shores with spots, all of a mainland type (1510, 1530, 3418, 4476). 572 rsprox.net and rsprox.com recordings settle both for most places. `npc-spawn-sync.json` now skips the Wiki's fishing spot pages: a rerun would have put 81 spots back.

- **Type:** the cache names each fishing spot after its map square (`0_38_42_memberfish`), and every recording has that type there. Options, tools and fish stay the same; a spot now moves on its own place's tiles ([fishing.md](fishing.md), "Spot movement").
- **Number:** the most spots seen at once with every recorded tile and every pin in view. A spawn keeps its tile if it is a recorded one, else it takes one that was. `source` names the recording for a moved or new row.

| Place | Before | Now |
|---|---|---|
| Aldarin, west | 1530 x2 | 14041 x2 |
| Aldarin, north-east | 1530 x2 | 14040 x2 |
| Anglers' Retreat | 1510 x5, 4476 x5 | 15076 x2, 15077 x2 |
| Buccaneers' Haven | 15085 x2 | 15085 |
| Chinchompa Island | 4476 x4 | 15083 |
| Custodia Pass | 3418 x2 | 14526 x2 |
| Dognose Island | 4476 x3 | 15067 |
| Drumstick Isle | 1510 x5, 4476 x5 | 15086 x2, 15087 x3 |
| Farming Guild, west of it | 8525 x2 | 8525 x4 |
| Great Conch, rivers | 3418 x8 | 15073 x2, 15072 |
| Great Conch, east and north shores | 4476 x8, 1510 x16 | 15069 x3, 15071 x3, 15070 x3 |
| Iorwerth Camp's rivers | 3417 x4, 3418 x5 | 3417 x8, 3418 x11 |
| Isle of Souls | 10513 x2, 10514 x2, 10515 x2 | 4 of each |
| Karamja, karambwan | 4712, 4713 | 4712 x2, 4713 |
| Kastori | 1530 x3 | 14524 x3 |
| Laguna Aurorae, Big Net | 4476 x4 | 15082 |
| Lledrith Island | 1510 x7 | 15084 x3 |
| Mistrock | 1510 x2 | 14039 x2 |
| Nemus Retreat | 3418 x3 | 14527 x3 |
| Onyx Crest | 15074 x5 | 15074 x2 |
| Ortus, west and east | 3418 x2, 3418 x2 | 12774 x2, 14036 x2 |
| Pandemonium | none | 15066 |
| Prifddinas's coast (2165, 3267) | 3419 x3 | 3419 x6 |
| River at (1447, 3331) | none | 14528 x2 |
| Shimmering Atoll | 1510 x7, 4476 x7 | 15079 x3, 15080 x3 |
| Shipwreck Cove | 4476 x2, 1530 x2 | 14037, 14038 x2 |
| Stonecutter Outpost | 4476 x2, 1530 x2 | 12776 x2, 12778 x2 |
| Summer Shore | 4476 x7 | 15068 x3 |
| Sunset Coast | 4476 x3, 1510 x3 | 12775 x3, 12777 x3 |
| Tlati Rainforest | 3418 x2 | 14521 |
| Vatrachos Island | 1510 x4 | 15075 |
| Wintumber Island | 15078 x5 | 15078 x2 |
| Wyrmscraig | 1510 x2, 4476 x2 | 16336 x2, 16335 x2 |

- **Tiles only:** spots at Land's End, Hosidius, Corsair Cove, Piscatoris, the Fishing Guild, the Fishing Platform, Burgh de Rott and Camdozaal (one each), Rellekka (two), Shilo Village (three) and Port Piscarilius (five) stood where no recording has one, and took recorded tiles.
- **Not settled:** Shipwreck Cove's Big Net spot, Vatrachos Island and Wintumber Island were in view whole for under a minute, the river at (1447, 3331) for 6 ticks, Mistrock never (its pin at (1370, 2843) stayed out of view; the two spots seen stood side by side) and the Summer Shore only in parts (three logins each saw three spots). One of the Great Conch's river tiles, (3213, 2422), was never in view. Wyrmscraig's come from one contributor's recording, described in [#10202](https://github.com/RSPSApp/tsps/issues/10202).
- **Left as they are:** places on no recording (named in [fishing.md](fishing.md)), among them Tal Teklan and the Stalker Den, whose cache names give them types of their own (14523 and 14522); Laguna Aurorae's six lantern spots; and Aldarin's special spot 13912 (option Net), whose catch nothing we have shows.

## Varlamore's underground

```sh
yarn sync:npc-spawns --box 1216,9344,1727,9855 --tag Neypotzli --write
```

454 spawns: Cam Torum's city (guards, citizens, children, bankers, the bar and smithy, on plane 1), the Stalker Den's custodian stalkers, the Ruins of Tapoyauik (icefiends, ice giants, blue dragons, Frost Nagua, chilled jellies), the Tonali Cavern (Earthen Nagua, grimy lizards, giant rock crabs), and Neypotzli's gaps. `--tag Neypotzli` picks Neypotzli's own wyrmlings (13031) over Wyrmscraig's.

- **Left out:** the Perilous Moons bosses (Blood, Blue and Eclipse Moon) and Amoxliatl, since no plugin gives them their fights yet. Araxxor is in the same decision ahead of the dungeon batch.
- **Not yet:** the Frost Nagua have no stats until the monster database update.

- **Colosseum lobby Mezan (13396):** the stationary spawn uses the post-fight tile (1804, 9520), facing southeast as in RSProx recording `rsprox_transcripts/226/01695.txt` (tick 1698). Recording `242/900261.txt` uses the same tile with south facing, and `241/911577.txt` places Mezan at (1803, 9522). All three return the player to (1803, 9521).

## Open monster dungeons

1,163 spawns in 80 map squares of open monster dungeons, from an allowlist of areas in the gap report rather than everything below ground: the Black Knight Catacombs, Underground Pass, Morytania Spider Cave (araxytes), Charred Dungeon, the Sophanem and Scabaras dungeons, Tarn's Lair, Zemouregal's Base and Fort, the God Wars Dungeon's spirituals and blood reavers, the Gryphons' cave, Ynysdail Cavern, Deepfin Mine, the Buccaneers' Laboratory, Grimstone Dungeon (frost dragons), Waterbirth, Pandemonium Cave, Brimhaven Dungeon, the Ancient Guthixian Temple (tormented demons), the Stronghold of Security's minotaurs, the Vampyrium and its realm, and smaller slayer caves.

- **New decisions, left out:**
  - `namePatterns` `^<col=`: coloured names are always props of a minigame, raid or quest (Theatre of Blood pillars, Nightmare totems, Inferno glyphs);
  - the *Defender of Varrock* zombies invading Varrock Palace (quest only).
- **Removed by the new rule:** `<col=00ffff>Forebearer Janus</col>`, which the Varlamore batch had added in Civitas before the rule existed.
- **Left out of the allowlist, for a later look:** raid and boss areas their plugins spawn (Tombs of Amascut, Theatre of Blood, the Nightmare, the Inferno, the Abyssal Nexus); bosses without a plugin yet (Skotizo, Yama, Phantom Muspah, the Headless Beast, the Jormungand); minigames (Barbarian Assault, Nightmare Zone, the Motherlode Mine); and single quest NPCs.

## Multi-version NPCs

The fix to the version pairing above, on the 60 spawns it affected (32 Wiki pages). Every page was checked: which version belongs in the world after its quests, where, with which id.
- **The id corrected** (the place was right, the version wasn't): Maisa in Sophanem (11474), a gnome traveller, Zanaris's grey and light-grey sheep (swapped), Queen Zyanyi Arkan on her throne (14296), four of the Knights of Varlamore, Furia Tullus (the royal servant), Primio in Civitas (12889), the Darkfrost workers and seers (swapped), Ikniu, the chameleons, two Aranei scouts (swapped), Forebearer Janus at his home (the civilian, 14241).
- **Azzanadra's surface pin removed:** the Wiki's map for ghostly Azzanadra (730) pins him at 3233,2889, by the pyramid's southern tunnel, where he never stands. He exists inside the altar room as the cache multinpc 1973 at 3233,9317, shown per player at Desert Treasure I stages 13-14 (`npc-spawns.json`). The exterior row was removed and 730 is skipped in `npc-spawn-sync.json`, so a rerun does not add it back.
- **The Hunter Guild:** the *Injured hunter* (12931) is the quest's version; Guild Hunter Fox stands there after *At First Light*. He is spawned as the multinpc live uses, `afl_hunter_fox_normal` (13422), which each player's client shows as 13426 from stage 11 and hides before it (the user's rev 243 capture, tick 1476). In live OSRS he walks within about 2 tiles (13 recordings), so `wanderRadius` 2.
- **Blackjack seller (Pollnivneach):** `wanderRadius` 1. Four recordings have him at his stall (3351,2971), once stepping to (3352,2972) (rsprox 3170).
- **Monk of Zamorak (invaded Varrock Palace):** `wanderRadius` 1. In rsprox 1636 (ticks 3554-3703) he walks between (3916,4948) and (3917,4948); his cage's walls keep him to those two tiles.
- **Boulders (Viyeldi caves, Legends' Quest):** the three *Boulder* (3967) rows have `wanderRadius` 0. In the user's rev 243 recording they stay at (2373,4692), (2386,4689) and (2392,4678) and never walk.
- **Ogre boats (Recipe for Disaster, Skrach):** the two *Ogre boat* rows (6260 and 6261) have `wanderRadius` 0. In rsprox 243/970140 they stay at (2655,2964) and (2753,3081) and never walk; a step off its spot, the Karamja boat can't be reached from the beach.
- **Elemental rocks (Elemental Workshop):** the 47 *Elemental rock* (1368) rows have `wanderRadius` 0. A mined one becomes the earth elemental in place (ElementalWorkshopI.Quest.js), and in the user's rev 242 Elemental Workshop I recording the rocks are added 75 times and never walk.
- **Quest stages removed:** Attala and the builder at the Ralos' Rise camp (in Cam Torum after *Perilous Moons*, where they already are); Antos, Shas and Etz injured; Forebearer Janus as a cultist, captured and bound; Furia Tullus as a cultist.
- **The injured Guild Hunter Fox** in the Avium Savannah is spawned as live does, as the multinpc `afl_hunter_fox_multi` (13400) at (1623, 2982), facing south and standing still; clients show him (12932) at *At First Light* stages 4-10 only (rev 243 capture ticks 542-1120). A spawn of 12932 itself would show him to everyone at any stage.
- **The two Aranei scouts who guide players** on Vampyrium are spawned as live does, as the multinpcs 15751 (2577,7818) and 15753 (2655,7817), facing west (a recording of revision 243). Varbit 15446 shows them as 15752 and 15754 once the player has saved a scout; both are skipped in `npc-spawn-sync.json`. See [aranei-scouts.md](aranei-scouts.md).
- **Longramble** by the Poison Waste is spawned as live does, as the multinpc `pog_gnome_longramble` (12505), which clients show as 12466 once *The Path of Glouphrie* has sent the player to him (varbit 15288 at 26; rsprox 243/970523 tick 5233).
- **The two Aranei bucket dealers** on Vampyrium are spawned as the multinpc 15736, which varbit 15451 (`bucket_aranei_met`) shows as 15737 before the player has talked to one and as 15738, with Take and Take-many, after it (cache rev 243; the Wiki lists both ids). Both are skipped in `npc-spawn-sync.json`. See [fletching.md](fletching.md#bloodwood-sap-and-seeking-arrows).
- **Chet** in the Coral Nurseries is spawned as the multinpc 15061 at (3297,8863,1), the middle of the Wiki's map, wandering 2 tiles as that map's square does. Varbit 18334 shows him as 15062 or, once he lets the player use the nurseries, as 15063 with Pay and Trade; both are skipped in `npc-spawn-sync.json`. See [farming.md](farming.md#the-coral-nurseries).
- **Achilka:** one per boat stop, each with that stop's id (14727 Kastori, 14728 Tal Teklan, 14729 the Gloomthorn Trail); there had been two or three per stop with the wrong ids.
- **Added:** Primio's Varrock end (12888), lost when the Civitas one took its id.
- **Auburnvale's Renu:** normal-game RSProx recording 3127 (revision 232, 13 August 2025) adds parent 14690 twice at 1410,3362,0. Cache 241 transforms her on `quetzal_auburnvalley` (17756): 0 hides her, 1–5 show Renu's colours. The transport table's player landing at 1411,3361 and the Wiki map marker are not NPC spawn coordinates. The stationary row uses the cache's default south facing, matching the capture; login restores missing automatic-site visibility for existing Renu owners without changing their colour, built sites or Fortis feeding state.
- **The other sites' Renus (#2449):** each landing site's quetzal is its own parent NPC on the site's varbit (`quetzal_sunsetcoast` 13357 … `quetzal_kastori` 14691), and nine had no spawn, so a built or automatic site showed no Renu. Each stands still on its landing-site loc's tile (`quetzal_landing_site_built`, or the site's `quetzal_landing_site_<site>` multiloc). RSProx recordings (revisions 226 and 237) add Sunset Coast, Aldarin, Quetzacalli Gorge, Cam Torum and Tal Teklan there, facing the way the loc does: rotation 0 south, 1 west, 2 north. Colossal Wyrm Remains, Outer Fortis, the Colosseum, Salvager Overlook and Kastori have no recording; they take their loc's tile and rotation by the same rule (3 is east). Tal Teklan's existing row gained its captured north facing. `quetzals.test.cjs` checks every site.
- **Varlamore's dogs and caiques (#2449):** their Wiki pages place every spawn with a LocLine, which carries no version, so the sync gave each page one id: Xolo got the cabbage dog (13000, no options) everywhere, Molossus the light-brown 12993 everywhere, and every Caique the unreachable Tal Teklan one (14574). RSProx recordings (revisions 224-238) add an id on each tile, and the rows now use it: Xolo 12996 (12997 indoors at Aldarin, 13000 only by the cabbage patch at 1749,3049); Molossus dark brown 12992 in Civitas, Aldarin and Kastori (12994 indoors), light brown 12993 at Sunset Coast, Outer Fortis and Auburnvale, the cabbage 12999 at 1748,3050; Caique 14568 flying, the sitting `varlamore_parrot_caique_rock_west` (14572) by the statue of Ates and `_rock_south` (14570) in the north of the Tlati Rainforest, standing still, and 14574 stays at 1224,3134. Three Tlati caiques (1258,3008; 1260,2999; 1275,2985) have no recording and take the Wiki's regular 14568. The sync's per-page choice can't express per-tile variants, so these were set from the captures; a rerun adds nothing (it matches by name). `caique.test.cjs` checks them.
- **Chiribaya and Techichi:** the same LocLine problem gave every Techichi the Aldarin villa's examine-only 14536 and every Chiribaya 13961. RSProx recordings (revisions 226-238) show each tile's id, and the rows use it: Techichi 13958 at Aldarin (1353,2962 and 1388,2936), Tal Teklan (1235,3092) and Kastori (1381,3068, recording 1104, added); the villa's 14536 at 1388,2955 and Kastori's 14537 at 1353,3039 stand still facing east (revisions 230 and earlier showed a pettable 13960 on the villa tile). Chiribaya 13962 at Sunset Coast (1496,3231), Aldarin (1376,2938), Auburnvale (1368,3309), 1356,3023 and 1401,3353 (both recording 1098, added); 13961 at Civitas (1597,3111), Aldarin (1421,2973) and 1206,3109 (recording 1098, added); 13964 indoors at 1587,3127; the corn dog 14538 at 1371,3062, still, facing east. `stray-dogs.test.cjs` checks them.
- **Decisions:** the quest-stage ids are in `npc-spawn-sync.json` under `ids` (`Quest stage`, skipped), so a rerun doesn't add them back.

## Shipwrights

Each Sailing port's shipwright is its own cache NPC, named by its dock (`sailing_shipwright_<dock>`, 15363-15377). RSProx recordings (revisions 231-243) add them on one tile each, facing one way, and never walk them, so the rows stand still there: Sam (Port Sarim, north), Sally (Musa Point, south), Sophie (Catherby, west), Steve (Brimhaven, south), Sarah (Port Khazard, north), Spencer (Port Piscarilius, west), Sennia (Civitas illa Fortis, north-west), Sigrun (Rellekka, south), Silas (Aldarin, south), Soraya (Corsair Cove, north), Sylvia (Red Rock, south), Silrien (Prifddinas, west) and Sasha (Land's End, north). Sennia and Silas moved from their Wiki tiles to the captured ones (1779, 3125 to 1780, 3125; 1446, 2965 to 1444, 2969). Sasha, Scott and Sornik already stood on their captured tiles; Sasha gained her captured facing. Shipwright Sarah (Port Khazard, 15367) has no coordinates on the Wiki. Every recording that shows her has her at 2662, 3155 facing north, such as 243/922360 and 243/923112, whose players recover a boat with her (ticks 401 and 3736).

## Tool Leprechauns (#8163)

Twenty-four Tool Leprechaun rows from the original import stood one to thirteen tiles from where live adds them. Normal-world RSProx recordings (revisions 223-243, 2,045 recordings checked) add each one on a single tile and never walk it, and the rows now use that tile. The Draynor Manor belladonna leprechaun (`farming_tools_leprechaun_draynor`, 12109), the Easy clue's target, moved from 3087,3352 to 3088,3357 (44 recordings, for example 243/921377). The others (`farming_tools_leprechaun`, 0) moved as follows, each with one recent recording that adds it:

| Was | Now | Recordings | Example |
| --- | --- | --- | --- |
| 2941,3432 | 2934,3442 | 98 | 243/930088 tick 669 |
| 2485,3178 | 2487,3183 | 15 | 243/923990 tick 912 |
| 3008,3370 | 3005,3370 | 316 | 243/930093 tick 3005 |
| 3182,3354 | 3181,3353 | 97 | 243/930077 tick 8644 |
| 3064,3255 | 3060,3263 | 923 | 243/930100 tick 1528 |
| 2815,3467 | 2815,3466 | 844 | 243/930067 tick 2120 |
| 2596,3860 | 2595,3859 | 6 | 243/930081 tick 7924 |
| 3232,3455 | 3229,3455 | 249 | 243/930097 tick 1427 |
| 3222,3316 | 3233,3317 | 57 | 243/930080 tick 1890 |
| 3454,3468 | 3451,3477 | 274 | 243/930054 tick 170 |
| 2439,3414 | 2438,3419 | 349 | 243/930100 tick 1180 |
| 2478,3444 | 2475,3449 | 191 | 243/930100 tick 1690 |
| 2663,3521 | 2672,3521 | 162 | 243/930100 tick 695 |
| 2573,3108 | 2571,3106 | 37 | 243/930047 tick 1260 |
| 3196,3228 | 3189,3234 | 74 | 243/930090 tick 659 |
| 2939,3219 | 2940,3225 | 238 | 243/920588 tick 6965 |
| 3792,2840 | 3797,2838 | 3 | 231/03032 tick 97 |
| 3596,3524 | 3597,3522 | 638 | 243/930067 tick 1076 |
| 2863,3432 | 2856,3435 | 138 | 243/930080 tick 3239 |
| 2619,3221 | 2613,3226 | 56 | 243/930091 tick 166 |
| 2773,3211 | 2769,3214 | 42 | 243/920725 tick 372 |
| 2797,3104 | 2800,3103 | 47 | 243/923864 tick 608 |
| 2671,3368 | 2672,3381 | 815 | 243/930098 tick 518 |

A handful of rev 230 recordings (local development servers and a few world-367 sessions) add four of them on the old tiles; every other recording, including all of revisions 241-243, agrees with the new ones. The other Tool Leprechaun rows already stood on their recorded tiles, as do 757 (2826,3685) and 8406 (2848,3930). The five Varlamore rows stood on their recorded tiles but had id 0; live adds them as `farming_tools_leprechaun_varlamore` (12765), so they now use that id (normal-world recordings, revisions 224-243; every one of revisions 241-243 agrees):

| Tile | Recordings | Example |
| --- | --- | --- |
| 1593,3099 | 347 | 243/920585 tick 5114 |
| 1448,3355 | 13 | 243/922950 tick 1463 |
| 1364,2943 | 6 | 242/930056 tick 3374 |
| 1683,2971 | 6 | 243/923749 tick 189 |
| 1369,3318 | 3 | 242/900262 tick 1461 |

`tool-leprechaun-spawns.test.cjs` checks every moved row and the five Varlamore ids.

The Coral Nurseries' leprechaun wears diving gear, so he is Fossil Island's 7757. No recording on rsprox.net or rsprox.com goes there and the Wiki has no map pin for him; its picture of the nurseries has him on 3294,8863,1, worked out from the two patches and the rocks around him (#10094).

## The Great Conch's wildlife

The Wiki's Great Conch lists for these creatures are missing or incomplete, and its scorpion, snake and flies pins carry no
version, so the sync had given the island's scorpions the level 14 `3024` and its snakes and flies the ordinary `2845` and `758`.
The rows now follow 35 public RSProx recordings (all of them show crabs; 939, 3456 and 3724 most of the rest) and one unindexed
recording of the whole island by a contributor:

| Creature | Id | Rows | `wanderRadius` | Before |
| --- | --- | --- | --- | --- |
| Scorpion, level 1 | `tinyscorpion` 14940 | 12 | 6 | 10 × 3024, level 14 |
| Snake, dry ground | `varlamore_snake_savannah` 13002 | 16 | 5 | 4 × 2845 |
| Snake, southern jungle | `varlamore_snake_rainforest` 14916 | 8 | 5 | 8 × 2845 |
| Flies | `varlamore_flies` 13007 | 16 | 7 | 16 × 758 |
| Crab | `crab_1` 1553 | 25 | 6 | none |
| Crab | `crab_3` 14939 | 11 | 4 | none |
| Green skink, large and small | 12972, 12973 | 8, 6 | 8, 7 | none |
| Eagle | `conch_eagle_winged_land` 286 | 5 | 5 | none |
| Tool Leprechaun, by Guppa's patch | `farming_tools_leprechaun` 0 | 1, at 3128,2409 facing south | 0 | none |

- **One creature, several recordings:** live numbers a map square's NPCs in one fixed order each time it loads (three southern
  beach crabs are 11118, 11122 and 11126 in one session, 23814, 23818 and 23822 in another), so sightings with the same place in
  that order are one creature. Two snakes sighted around 3171,2493 are one place apart but count as one here.
- **Home:** the Wiki's pin where every recorded tile lies within the radius of it, else the middle of the recorded tiles. Ours:
  a wanderer's spawn tile is never sent.
- **Radius:** half the widest range any of that id was seen over. The best-recorded crabs fill it exactly: 12 tiles across for
  `crab_1`, 8 for `crab_3`.
- **`source`:** `rsprox:<recording>` where a public one has the creature; plain `rsprox` rows (31) have only the unindexed one.

`great-conch-wildlife.test.cjs` has every creature's recorded range and each public recording's tick.

## Labelled and several maps on one line

The sync read a map line only when it began with `{{Map}}`, and only its first map. Pages that label their places, or give several on one line, lost some or all of their spawns: 35 pages in the Wiki authoring cache gain maps (Cabin Boy Herbert, Veos, Zanik, Captain Barnaby, Jenny Blade, the Gamer and others). They show up on their next sync; none was synced with the fix.

**Cabin Boy Herbert** at Port Sarim, placed from rsprox captures instead (26 recordings): `cabin_boy_herbert_sarim` (11126) at 3053, 3245, facing north, standing still. The Wiki lists only his visible ids (10932-10934), so a sync would pick the wrong one. 11126 shows as 10933 (Talk-to, Port Piscarilius, Land's End) once varbit 12296 `akd` reaches 12, when Fuggy names Veos' ship in *A Kingdom Divided*. Veos (1063) keeps his spawn beside him, but from the same stage *X Marks the Spot* sends his visibility (`veos_sarim_vis`, 12148) as 0, so he's gone: captures at `akd` 150 have it at 0 and never add him.

**Frost Crabs' Ice blocks** on the middle floor of the Ruins of Tapoyauik (plane 1) are placed from rsprox 226/01695 (normal world, rev 226) instead of the Wiki's sixteen: eight Ice blocks, 13790 at 1707,9604, 1709,9604, 1708,9610, 1718,9607 and 1722,9611, and 13792 at 1708,9606, 1719,9609 and 1718,9611, added in one scene load as consecutive npc indices 58503-58510 while the player walked the floor from 1704,9607 to 1714,9632 (tick 4396 on). No other Frost Crab or Ice block appeared, so the Wiki's other eight rows are not placed, and `npc-spawn-sync.json` skips the box so a sync does not add them back. One recording; the bottom floor's seven stay the Wiki's.

**The Observatory dungeon's poison spiders** are no longer placed: the sync had put the Wiki's eleven there as level 64 spiders (3023). They come out of chests, at level 31 (5373), and seven recordings show none about ([Observatory Quest](quests/observatory-quest/README.md#the-other-chests)). `npc-spawn-sync.json` skips the dungeon's box.

**The Poison Waste Dungeon's warped creatures** (36 terrorbirds, 15 tortoises) stand on the Wiki's tiles, with the terrorbird ids rsprox 226/01694 shows ([Warped creatures](slayer.md#warped-creatures)). The tortoise by the entrance (1476, 4237) is on the lower floor there, not the Wiki's upper one, and the two tortoises the Wiki puts in the entrance's copy from before The Path of Glouphrie (1360, 4235 and 1352, 4235) are left out. `npc-spawn-sync.json` skips both places.

## Doubled spawns

132 Wiki spawns stood on the tile of another spawn of the same name, two NPCs where the game has one. Two faults in the sync, both fixed:
- **Pairing in Wiki order:** a Wiki spawn a tile off an existing one could take it, leaving the Wiki spawn exactly on it unmatched, and added. Pairs now go closest first. This hit the open monster dungeons batch: spiders, blessed spiders and waterfiends in the Underground Pass, skeletons, minotaurs in the Stronghold of Security, bloodvelds in the God Wars Dungeon, enraged barbarian spirits, and Zanaris's sheep.
- **The Wiki listing one spawn twice:** another map layer drawing the place again (Kalrag's Lair "during *Song of the Elves*"), two pages of one NPC (*Sheep* and *Sheep (Zanaris)*), two LocLines on one page (the Stronghold's minotaurs, once per level), or a map giving its centre and a pin on the same tile (the shipwrights, a jackal, the red salamanders). A tile now counts once per NPC name.

The fix was applied to the data: those NPCs' Wiki spawns in the 7 affected map squares (126) were removed and synced again with the fixed script, which added back only 5 bloodvelds, where the God Wars Dungeon really lacks them; the 9 same-tile copies elsewhere were removed. The three bards at each camp stay: three different NPCs on one Wiki pin.

**The desert crevice's snakes** (3544) stood two to a tile a second way: the rows by hand were named "Desert snake", so the sync's name match missed them and added its own fourteen "Snake" rows on the same tiles. The fourteen copies are gone and all 33 hand rows carry the cache's name, so another sync pairs them. 37 are left, the Wiki's count: 14 in the crevice, 19 in the desert and 4 by Uzer. A hand row's `name` should be the cache name.


## Fight Arena

Live spawns the arena's quest NPCs as multinpc parents on `arenaquest` (varp 17), which the client and `NPC.getContentId` resolve per player, and RSProx recordings local 1001680 (ticks 7427-7433, 7627) and local 1002138 (tick 11113) add each on one tile with one angle. The rows were set from those captures (the sync's per-page choice can't express per-stage parents; a dry run over 2590,3140,2620,3175,0 with `--repair-identities` adds and repairs none of them):
- **The pens:** `arena_ogre_cage` (12039) at 2608,3165, `arena_bouncer_cage` (12036) at 2608,3162 and `arena_scorpion_cage` (12042) at 2608,3159, facing west, standing still; shown until each beast has been fought (stages 0-7, 0-10, 0-9). They replace the attackable 1225, 1224 and 1226.
- **Sammy in his cell:** `sammy_servil` (1204) at 2615,3168, facing south (stages 0-5, Talk-to).
- **Justin in the arena:** `justin_servil` (1206) at 2603,3168, facing north (stages 0-8).
- **The stand**, facing the arena (north), standing still: `general_khazard_arena` (1200) at 2600,3153 (stages 9-12), `justin_servil_khazard` (1212) at 2602,3153 (9-11) and `sammy_servil_arena` (12033) at 2603,3153 (6-11); their guard `arena_guard_family` (1198) at 2606,3154 faces north-west (9-11). The fights' copies take these rows too (`Scenes.FightArena.js`).
`fight-arena-live-npcs.test.cjs` checks them.

## Audits

- [NPC wander and aggression audit (2026-11-01)](audits/npc-wander-and-aggression.md) - every
  spawned NPC id, the stationary/prop cases still on a positive radius, the service-NPC default
  outliers, and the aggression-range code against the Wiki.

## Draynor jail (Prince Ali Rescue)

Lady Keli, Prince Ali and Joe were spawned as their visible ids (11578, 11579, 11577), which never change, so Keli stayed in the jail after the player tied her up. Live spawns their nameless parents, keyed on the quest's varp 273, as rsprox recording 1723 shows for Keli. They're spawned as those now:
- **Lady Keli** `lady_keli` (11643): shows as 11578 at varp 273 values 0-40, then nothing, so she's gone from stage 50, when she's tied up and put in a cupboard.
- **Prince Ali** `prince_ali_prison` (11644): 11579 at 0-90, then gone once he's freed (100).
- **Joe** (11642): 11577 at 0-101.

## Aggie (Draynor Village)

Aggie was spawned as `aggie_1op` (120), so she never gained her Dyes option. Live spawns the multinpc `aggie` (4284) on `gobdip_met_aggie`: 0 shows 120 (Talk-to), 1 shows `aggie_2ops` (121, Talk-to and Dyes); every rsprox recording adds 4284 there (3198, local 1001337, 1002277, 1002634), wandering a few tiles around 3086,3259. See [aggie-dyes.md](aggie-dyes.md).

## Fairy Resistance Hideout (Fairytale II)

Fairy Very Wise and the awake Fairy Queen are nameless multinpc parents on Fairytale II's stage
(varbit 2326), which the client and `NPC.getContentId` resolve per player. The user's whole-quest
rsprox capture `FairyTale2` (revision 242.1) adds each on one tile and neither ever walks, so both
rows were set from it with `wanderRadius` 0 (the rows keep no facing):
- **Fairy Very Wise** `fairyliquid_multi` (2970) at 2353,4458: shows as 1847 from stage
  45 (her arrival in Fairy Nuff's welcome) through 90. Added at tick 976 facing east, and on the
  same tile at 1102, 1865 (facing west) and 2352. It was at 2353,4446.
- **Fairy Queen** `fairy_queen_multi2` (2971) at 2354,4455: shows as 1842 at stages 80
  and 90 (awake after the magic essence). Added at tick 2419 facing south, four ticks after the
  pour. It was at 2352,4457.

The hideout's other fairies keep their rows. `fairytale-ii-capture.test.cjs` covers the stages they
appear at; the in-game check on RSPSApp/tsps#5958 saw both on these tiles.

## Tree Gnome Village chanters

The four Local Gnomes (4979, `chantergnome`) round King Bolren chant at the end of Tree Gnome Village. In
the user's three whole-quest rsprox captures (local 1001800, 1001802, 1002235; revision 242) they are
added on their rows' tiles, (2541, 3168), (2541, 3171), (2542, 3167) and (2542, 3172), and stay within one
tile of them: chanter 14480 walks 33 times between x 2540-2542, y 3170-3172 around (2541, 3171) over ticks
10209-11600 of rsprox transcript 242/912220, and chanter 14399 between x 2540-2541, y 3167-3168 around
(2541, 3168) over ticks 6958-6966 of 237/03998. So the rows have `wanderRadius` 1. The northern pair says "Su tana." and the southern pair "En tania."
(TreeGnomeVillage.Quest.js binds them by their spawn tile).

## Emir's Arena guides (PvP Arena)

The Wiki put the 1v1 Tournament Guide (11672) and the Duel Guide (11673) on one tile, (3367, 3268), and they wandered. Live has them stand still on their own tiles. In every rsprox recording of the arena (20261106T111454, 20261107T115923, 20261107T121755) they only appear (`add`) and never walk:
- 1v1 Tournament Guide at (3365, 3267);
- Duel Guide at (3368, 3269).

Both now spawn there with `wanderRadius` 0.

## Wilderness Slayer Cave

The cave's monsters have their own NPC ids, and the drop tables are keyed on them. The Wiki import chose the ordinary
id for three of them (a `{{LocLine}}` row names no version, so it took the id used most), and left out the Wiki pins
its sparse map square couldn't align.

| Monster | Was | Now |
| --- | --- | --- |
| Abyssal demon | 8 × 415 | 8 × 11239 |
| Dust devil | 9 × 423 | 9 × 11238 |
| Greater Nechryael | 1 × 7278 | 8 × 11240 |
| Jelly | none | 14 × 11241 |

The tiles are the Wiki's pins. rsprox captures show 11239 and 11240 in those rooms (11240 on the eight pins); none
visits the dust devils or jellies. The Wiki lists five jelly colours there (11241-11245) without saying which stands
where, so all use 11241. No capture fights 11239 or 11241: they take the ordinary monster's block animation
(`npc-combat-defs.json`, abyssal demon) and sounds (`SOUNDS_AS` in `scripts/mine-npc-combat-sounds.mjs`).
Check: `node --test tests/wilderness-slayer-cave-npcs.test.cjs`.

Those four are task-only (Wiki): `plugins/areas/WildernessSlayerCave.plugin.js` refuses a player without a matching
Slayer task, as the other Slayer guardians do: a game message, then Peeve's line over his chat head, at a click or a swing back, and quiet
for 100 ticks after. Peeve (11237)
himself isn't spawned.

Three more were short of the Wiki's pins, added on 23 December 2026 with their cave ids:

| Monster | Was | Now | Checked against |
| --- | --- | --- | --- |
| Ankou | 10 | 16 × 7864 | rsprox 2948: 15 of 16 consecutive NPC indices seen |
| Hellhound | 5 | 9 × 7877 | the Wiki's page and cave table only; no recording found on rsprox.net shows 7877 |
| Ice giant | 6 | 10: 3 × 7878, 3 × 7879, 4 × 7880 | rsprox 2948: ten NPC indices with the same three, three and four ids |

The Ice giant page has three further pins round 3356, 10055. They are left out, with a skip in `npc-spawn-sync.json`: the
cave's own page says ten, and the recorder of 2948 stood by those tiles and saw none. The Wiki's pin at 3339, 10059 has a
wall in the ice giant's north-east corner, so that one spawns a tile west, where rsprox 821 (a Grid Master event world, 679)
shows a 7878 walking.
They return 49 ticks (ankou, hellhound) and 29 ticks (ice giant) after they're gone: the Wiki's 50 and 30, less the one
that recorded waits run short of it ([npc-respawns.md](npc-respawns.md)).

## Wilderness Agility Course and Grimstone

**The course's skeletons.** The course has sixteen level 18 skeletons of its own (13495-13501) and one ordinary level 25
one (81 at 2982, 3947). The server had two more level 25 ones (77, 79) and none of its own. The sixteen stand on the
Wiki's pins, and rsprox 448-461 (rev 233, main game) show each id on its pin; in 451 none goes more than five tiles from it.

- They hunt 3 tiles (13495-13499) or 5 (13500, 13501): [npc-hunt-range.md](npc-hunt-range.md).
- They are back 14 ticks after they're gone, all seven ids in the recordings.

**Grimstone's Wallasalki.** Ten 5938 on the Wiki's pins; there were none. rsprox 948 (rev 235, main game, from a ship)
shows nine of ten consecutive NPC indices on them, all 5938; the Wiki's page lists 5938 and 5939 without saying which
stands where.

Check: `node --test tests/duplicate-and-missing-spawns.test.cjs`.

## Defender of Varrock

197 rows from a revision 243 RSProx recording of a full Defender of Varrock run, each on the recording's tile and facing,
standing still:
- **Elias White:** the cache's multi-NPCs on varbit 9658 at the Jolly Boar Inn (6958, 3283,3501), the base
  (12750, 3560,4551), the palace road (12751, 3209,3476) and Rovin's room (12752, 3203,3496,2). The trail follower
  (12754) is the player's own spawn, not a row.
- **The invaded palace:** live keeps a second copy of central Varrock at (+704,+1472). Its people are new rows there:
  Rovin, Reldo, King Roald, Aeonisig, Sir Prysin, Ambassador Ferrnook, Queen Ellamaria, Treznor, Arrav, the monk of
  Zamorak and a grizzly bear. There are also 95 guards (12713-12719) and the armoured zombies (12730-12763).
  `Invasion.DefenderOfVarrock.js` moves the player in and out of the copy.

This replaces the "left out" note under Open monster dungeons: the zombies are only in the copy, never in the real
palace. The quest run in [docs/quests/defender-of-varrock](quests/defender-of-varrock/README.md) went through the copy.


## Outer Fortis buffalo (#7294)

The non-attackable Buffalo (13005) uses the repeated packet position **1660,3060,0**, replacing
its Wiki marker at1661,3061. Public RSProx recordings [1098](https://rsprox.net/download/1098),
[1104](https://rsprox.net/download/1104) (revision237) and
[3275](https://rsprox.net/download/3275) (revision234) show eight separate visibility windows,
168 ticks in total, all at1660,3060 with no movement updates. Its authored radius is0 from this
stationary evidence. These are historical Leagues VI/Grid Master worlds; this is a specific
content decision, not an automatic special-world refinement or a claim about every retail tick.

The current [Wiki page](https://oldschool.runescape.wiki/w/Buffalo_(Outer_Fortis)?oldid=15197540)
still pins1661,3061. No universal Wiki-marker-to-NPC-anchor conversion is inferred. The size-2
NPC's former footprint overlaps a solid crate on the current map; the new row leaves map collision
unchanged. The focused real-loader/map regression is in `server/tests/npc-spawn-lifecycle.test.cjs`.


## Ikniu (#7457, item 1)

Ikniu (now 14379, the varbit form of 14380) keeps his tile at 1675,3175,0 with an explicit wander radius of 0.
The current revision242 cache uses `vmq4_ikniu_idle` (12304) for both idle and walking, with no
separate back/left/right/run/crawl sequence. Allowing the loader's default radius5 therefore
moves him while playing his idle pose, matching the reported sliding. This is a specific
stationary spawn correction, not a replacement walk animation or a global movement rule.

`server/tests/npc-spawn-lifecycle.test.cjs` loads the actual row on its current map and forces
200 ordinary wander rolls, checking that he queues no steps and remains on his home tile.
This addresses only item1 of #7457; the other four animation/movement reports remain open.


## Torum camp (#7278)

Three rows from the Perilous Moons recording 226/01693 (a normal world), each on the recording's tile and facing,
standing still: two Torum guards (13054) at (1434,3123,0) and (1437,3123,0), facing south, and a digsite worker
(12871, shown as 12876) at (1435,3121,0), facing north. The quest's own scenes use them.


## Rows set by hand from recordings (#7191 to #8264)

Rows these PRs placed or moved by hand, because the sync can't express them. Each names the recording that backs it and the
tick of its first `add` there. Recordings are normal worlds unless marked.
- **Stealing artefacts:** The two bridge guards (6980) share a cache direction. At (1777,3746) the east guard faces north
  (rsprox.com 217b60fcdf4c450c8b336b8448cf4714 t415 and 68af9cfd89fc42c7ba5ec91a8eedd215 t5074). At (1780,3731)
  the south-east guard faces west (the latter recording at t4095 and t5073). These are initial directions only.
- **The Red Reef (#7191):** two `rsprox` rows, both standing still, as the multinpc parents the quest shows and hides by `trr`.
  The grove Floopa `trr_floopa_grove` (15011) at 3194,2490 (238/04152 tick 169, 241/900144 tick 541, facing south). The Last Light parrot
  `sailing_islands_last_light_parrot` (15045) at 2860,2326,2, in place of the shown 15046 (238/04152 tick 1374,
  241/900144 tick 4319). See [The Red Reef](quests/the-red-reef/README.md).
- **Outer Fortis chickens (#7242):** 16 rows (`rsprox:1695`) by the cabbage patch, chickens 1173 and 1174 as recorded:
  15 in the pen (1730-1741, 3051-3058, `wanderRadius` 3) and one to the east at 1763,3058 (5). 226/01695 adds 16 indices
  there from tick 1264. Each tile is that chicken's median seen position and each radius its seen spread. 237/01098
  (Leagues VI) has the same 16.
- **Friendly Forester (#7320):** three `wiki` rows, id 12119 (the Forester multinpc on varbit 1777) with `wanderRadius` 0
  as Draynor's: Seers' Village 2728,3478, Prifddinas 3303,6125, Nemus Retreat 1352,3298. The Wiki puts these pins in the
  page's Locations section, not the infobox's `|map =` the sync reads, so they were added by hand. No recording was checked.
- **Temple of Ikov (#7440):** Lucien's two world NPCs on `ikov_lucien_vis` (10753), `wanderRadius` 2: the inn Lucien
  `ikov_lucien1` (13645) at 2574,3322 and the house Lucien `ikov_lucien2` (13644) at 3122,3484. They come from the quest's
  revision 243 recording; 243/921155 adds 13645 at 2574,3323 (tick 4098) and 243/920610 adds 13644 at 3122,3484 (tick 319,
  at 3118,3484 by 397). See [Temple of Ikov](quests/temple-of-ikov/README.md).
- **Desert Treasure II (#7681):** the Mysterious Bandit `dt2_vault_bandit` (12412, shown as 12347) at 3289,6415,
  `wanderRadius` 2 (`rsprox:3168`). 232/03168 adds him at 3290,6414 (tick 11097) and at 3287,6414 (11184).
- **A Soul's Bane (#7860):** the training caves' 39 monster rows (hopeless creatures, angry animals, fear reapers,
  confusion beasts; 4688-4695) moved from 3269-3323, 9796-9850 to the caves the recordings show, 3077-3131, 5253-5305.
  The whole-quest recording (revision 243; indexed as 243/930041) adds them there from tick 3514, and 232/03226 from tick
  10006. Launa (2009) at the rift has `wanderRadius` 0. See [A Soul's Bane](quests/a-souls-bane/README.md).
- **Myreque's Rest and its brewery (#7900, #8090):** Vasile (15771) at 3493,9629,2 wandering two tiles, Veliaf Hurtz
  (15876) at the Wiki's pin 3494,3227 facing north, and Dr Harlow (16276) at 3495,3231 wandering one tile. No recording
  has a player past The Blood Moon Rises there; the tiles beyond the Wiki's pin are ours ([Brewing](brewing.md)).
- **Primula (#8090):** the Myths' Guild herbalist (7953) at 2454,2853,1 now has `wanderRadius` 2. 242/900162 adds her at
  2456,2852 (tick 253). 234/03279 (Grid Master) shows her on x 2452-2456 from tick 5606.
- **Hunter Guild capybaras (#8133):** four rows (`rsprox:1098,1102,1104,1105,4046,4051`, Leagues VI). The submerged
  `varlamore_capybara_submerged_west` (12967) at 1555,3054 facing west and `_south` (12965) at 1553,3055 facing south
  stand still. The pup (12963) at 1548,3053 wanders 4 and the adult (12961) at 1548,3052 wanders 5. 242/912075 adds 12967
  (tick 35456), 12965 (35457) and the pup at 1546,3050 (35461), seen on x 1546-1549, y 3050-3055. Only the Leagues VI
  recordings back the adult's tile and radius.
- **Auburn Valley Mountain Guide (#8257):** one guide (14529) at each end, `wanderRadius` 1: 1360,3309 (`rsprox:1108`)
  and 1487,3231 (`rsprox:1105`, moved from 1488,3232). The Wiki's two drop-off pins (1361,3309 and 1486,3232) are
  removed. 242/900263 adds the Nemus Retreat guide at 1360,3310 (tick 46), seen on x 1359-1361, y 3308-3310.
  243/920737 adds the gorge guide at 1488,3231 (tick 21092). Leagues VI 237/01105 adds one guide at the gorge end
  (tick 6221) and one at Nemus (tick 2319), and 237/01108 adds one at the Nemus end (tick 7259).
- **Aub (#8263):** the Nemus Retreat tree gardener (14514) moved from the Wiki's pin 1366,3321, the centre of her solid
  patch, to 1364,3318, keeping `wanderRadius` 3. 242/900263 adds her at 1363,3320 (tick 31), seen on x 1362-1366,
  y 3316-3320. 241/911547 adds her at 1362,3316 (tick 2516), seen on x 1361-1364, y 3315-3321. Seven Leagues VI
  recordings (237/01098, 1100, 1102, 1104, 1105, 1108, 1161) keep her within radius 3 of the tile. Her `source` lists
  the recordings.
- **Aris (#8264):** `hundred_aris2` (4848, shown as Aris 11890 at `hundred` 1850 = 4) at 3211,3225, `wanderRadius` 2
  (`rsprox:RFD-Finish`), in the Lumbridge dining room. The user's RFD-Finish recording (revision 243.1, indexed as
  243/930084) adds her at 3212,3226 (tick 66), 3209,3226 (326) and 3209,3225 (616). See
  [Recipe for Disaster](quests/recipe-for-disaster/README.md).
- **Pollnivneach, The Feud (#9007):** nine rows now hold the multinpc parent live adds, on the tiles they had, in place of the
  bare visible NPC, and one row is new; all with `wanderRadius` 0. Recording 243/930113 adds each parent (tick of its first
  `add`): Ali the Operator 11888 (630), Ali the Camel 11884 (442) and 11885 (443), Ali the Hag 11880 (376), Ali the Camel Man
  11877 (430), Ali the Kebab seller 11875 (426), Ali the Snake Charmer 11882 (438), Drunken Ali 11871 (436) and Ali The barman
  11873 (437). The Operator, camels, hag, camel man, kebab seller and barman wander a few tiles there; ours stand still, as
  before. New: the second Menaphite Leader `feud_menap_boss2` (6137) at 3334,2956 (4658), beside the first, 6136 (4508), whose
  row was already there. See [The Feud](quests/the-feud/README.md).
- **Wandering dogs (#7698):** nine rows, one multinpc per lost dog: Border Collie (16399), Corgi (16401), Greyhound
  (16403), Samoyed (16405), Bernese Mountain Dog (16407), Shiba (16409) and Yorkie (16413) from normal-world recordings of
  revisions 241-243 and their Wiki rectangles, Chihuahua (16397) and Husky (16411) from their Wiki rectangles alone. Each
  spawn is the centre of the dog's whole roaming area and its `wanderRadius` (25-45) half the longer side, so neither
  matches a Wiki pin or the default. The bare visible dogs (the even ids) must not be added: they can't hide once rescued.
  Tiles, ranges and recordings: [wandering-dogs.md](wandering-dogs.md).
- **Twilight's Promise:** five multinpc parents, set from rsprox.com 7c529e18b1744143a8164121b6fd38dc and
  c01f812a6820446b8548e7fba08ddf07 (revision 243). Added: Servius at the Teomat (13382) at 1453,3172, facing north
  (`direction` 6; ticks 2269 and 2660). Walking about, each radius reaching every tile seen: Metzli at the temple (13376)
  1698,3086 and at the Teomat (13377) 1450,3194, Nel (13388) 1747,3120 (on x 1745 in f767aa458f0b47af80738e5efb4eedd6, tick
  8343), all `wanderRadius` 2, and Mezan (13396) 1804,9521, `wanderRadius` 1. See
  [Twilight's Promise](quests/twilights-promise/README.md).

## Queen Zyanyi and Servius in the Sunrise Palace

The rows hold the multinpc parents of *The Final Dawn* (varbit 16663), so each player sees them where their quest has them.
Tiles and directions are the recordings' and nobody walks but Itzla.

| Where | Stages | Rows | From |
|---|---|---|---|
| The top floor | 3-24 | Queen (14293) 1673,3156 north; Servius (14376) 1671,3157 east; Ikniu (14378) 1671,3156 north-east; Kualti 14381 at 1675,3160 west, 14382 at 1672,3155 north, 14383 at 1674,3155 north, 14384 at 1671,3160 east | rsprox 232/3128, 237/1162 |
| The throne | 68, the quest complete | Queen (14295) 1680,3174 south; Ikniu (14379) 1675,3175 south-east; Kualti 14385 at 1683,3169 west, 14386 at 1683,3174 south, 14387 at 1678,3169 east, 14388 at 1678,3174 south; Itzla (14285) 1680,3170 west, `wanderRadius` 1 (he walks 1681 to 1679 at ticks 379-381; the centre and radius are ours) | rsprox 237/4101 |
| The Teomat | 68 | Servius (14312) 1451,3172 | the Wiki's tile; not recorded |

- Servius on the ground floor (14054) has his own varbit (16668): 1 from the end of *The Heart of Darkness* until stage 3, then 0 for good.
- The bare 14296, 14380 and 12652 stood on the throne, beside it and in the Teomat, and showed to everyone at every stage.
  They are skipped in `npc-spawn-sync.json`.

## Ice Path trolls (#8561)

Three hand-set rows from the user's Desert Treasure I recording (243/930043): the Troll child (1968) at
2836,3740 gets `wanderRadius` 0 (in view from tick 1429 and again 7905-8851, he never takes a step); the frozen
Troll father (1969, 2825,3807) `direction` 6 and Troll mother (1970, 2825,3811) `direction` 1, the angles 1024 and 0
their NpcInfo carries when they come into view (tick 8745). `direction` is the client's numbering (0 south-west,
clockwise), so 6 is north and 1 south.

## Hunter area north of Falador (#6898, #6991)

Twelve rows on the Wiki's tiles with a hand-set `wanderRadius`: the six Copper longtails (5552, x 2981-2991,
y 3401-3409) at 10 and the six Ruby harvests (5556, x 2985-2994, y 3400-3409) at 10. The longtails' 10 comes from
103 normal-world recordings of revisions 242 and 243, which put them 10 tiles beyond their outermost spawns on the
west, east and north sides; the ruby harvests' 10 is half the widest single creature's 20-tile span in four revision
242 recordings. The engine has only a square radius, and the ground south of the area is mostly wall (y 3390-3391), so
on that side 10 adds only a few open tiles on y 3391 (x 2973-2977, 2981-2982 and 2985); 9 already reached row 3392,
and no recording goes south of z 3393. Details and recordings: [npc-spawn-captures.md](npc-spawn-captures.md).

## Scorpion Catcher's third scorpion

The Edgeville Monastery's quest scorpion (`questscorpionc`, 5230) stays at 3058,3488,1, the Wiki's tile, in the bedroom north of
the ladder, with `wanderRadius` 4. Every recording that shows it (`rsprox:469,1517,3131,920598,923357`, all normal worlds) keeps it
on x 3055-3059, y 3484-3492, four tiles north and south of that tile. 232/03131 watches it for over 850 ticks (from 14144), up to the
bedroom's far wall (3059,3492) and never through the shut door at 3058,3485. In 243/920598 (3059,3485, tick 1228) and 243/923357
(3055,3484, tick 977) it is in the ladder's own room as the player climbs up: it walks through the door while somebody has left it
open, as the Wiki says of the two rooms. The old radius of 3 reached neither end.

## Brundt on the Island of Stone

One row's id is set by hand: Brundt the Chieftain at 2466,4010 is `vikingexile_brundt_island_multi` (9269), as recorded
(rsprox 227/01768 t3705, shown there as 9267), not its visible form 9267. Varbit 9459 shows 9267 (Talk-to) at 85-99 and 9268 (Talk-to,
Collect) at 100-115, and hides him otherwise. See [Quest item retrieval services](gravestones.md#quest-item-retrieval-services).

## The King's Ransom jury

The *Jury* (`kr_jury_dummy`, 4334) at 1815,4272 has `wanderRadius` 0. It is the unseen dummy that speaks for the seated jury
(locs 25944-25947 around it): "Why, that's a very good argument." appears over the jury box in the trial of
[this playthrough](https://youtu.be/CjuSY543Scc?t=304). With the default radius it walked the courtroom and took the remark with it.
No recording of the trial was found (rsprox.net, 2026-12-21), so that it stands still is read from that video and from where it is placed.

## The monks of Paterdomus

Three *Monk of Zamorak* rows have their id set by hand; tiles are unchanged: 3410,3484 is 3485 (was 3484), 3415,3485 is 3484 and
3416,3491,1 is 3484 (both were 3486, the hooded monk). Eight rsprox.com recordings show two 3484, two 3485 and one 3486 on the ground
floor, and nine show three 3484 and two 3485 on the floor above, for example
[cd06b7e1](https://rsprox.com/recordings/cd06b7e1b28f4a0b89f455018a1cbbd6/) (ticks 850-889 below, 889-901 above). Which tile has which
monk is read from the order of their NPC indexes. See [Priest in Peril](quests/priest-in-peril/README.md).

## Limbo

Junior Jim, the duck and three crabs. The recordings are rsprox 229/00699 (the Sailing alpha, ticks 0-294, the only one of a player on the
island), 231/911270 (the beta, ticks 5388-5410), 235/00944 (live, ticks 1889-1890) and 235/03863 (live, ticks 177-181), the last three from
boats sailing by. No recording shows a spawn tile or a radius as such: each row is the smallest box that covers where the NPC was seen.

| NPC | Row | Recorded | Ours |
| --- | --- | --- | --- |
| Junior Jim, `sailing_assistant_limbo` (15238) | 2018,2667, `wanderRadius` 3 | live at 2015,2666; beta at 2018-2019,2668 (id 14442 there); alpha 2017-2019,2666-2668 over 44 steps (id 14240 there) | tile and radius |
| Duck, `kw_duck_guy` (7473) | 2023,2667 facing south, `wanderRadius` 0 | there, facing south, in the alpha and the beta, without a step | nothing |
| Crab, `crab_1` (1553) | 2017,2666, `wanderRadius` 5 | alpha and beta 2015-2020,2662-2671; live at 2015,2667-2668 | tile and radius |
| Crab, `crab_1` (1553) | 2026,2669, `wanderRadius` 5 | alpha and beta 2021-2031,2664-2673; live at 2026,2670 | tile and radius |
| Crab, `crab_1` (1553) | 2029,2666, `wanderRadius` 5 | alpha and beta 2024-2033,2662-2670 | tile and radius |

The two live recordings each show one crab, for a tick or a few, so which of the three it was is read from its tile. The Wiki pins Jim's
Limbo version at 2018,2665, inside his box. The sync had skipped him as a quest stage, which he isn't: he is there for everyone. The duck
was the common one (1839), placed from the Wiki.

## The flower meadow (Gilbert and Sir Kit Breaker)

Two rows south-east of Barbarian Village, where the client's map has had the meadow since the 2022 Pride event:
Gilbert (`pride22_gilbert`, 11658) at 3127,3399 and Sir Kit Breaker (`pride24_kit_glade`, 13442) at 3128,3400, both
standing still. On rsprox.net, 227/01718 (tick 3319), 227/01858 (tick 32453), 232/03219 (which also talks to Gilbert,
ticks 13957-13967) and 234/03275 (tick 6902) have them on these tiles, and the Wiki's pin for Gilbert is the same tile. They come
into view facing north or south, whichever way a player last turned them, so `direction` 1 is the usual south.

## Scruffy (Hazeel Cult)

Scruffy (11979) is a row placed by hand at 2562,3278, facing south, `wanderRadius` 0. The recording is
rsprox.com d4cf049a51874054b417a1a712bddfcc (tick 1745). The client shows and hides him by `hazeelcult` (varbit 14779). See
[Hazeel Cult](quests/hazeel-cult/README.md).

## The Eyes of Glouphrie's creatures (Gnome Stronghold)

Eight "Cute Creature" rows placed by hand, one for each place the recordings show one. Each is a multinpc on a varbit of its own, so
everybody has it there and sees their own form of it. The recordings are public rsprox.com ones on normal worlds, revision 243, with
the tick each first shows it; the `source` in the row names one recording.

| Id | Place | Row | `wanderRadius` | Recordings |
| --- | --- | --- | --- | --- |
| 1239 | Brimstail's cave | 2407,9820,0 (inferred) | 5 | dcbee996 tick 321, 458c9b60 601, 7b489d53 11520, 7f956b11 9830, 0854cee5 384 |
| 1239 | south of the Grand Tree | 2466,3479,0 (inferred) | 5 | dcbee996 272, 458c9b60 1867, 7b489d53 14479, 7f956b11 12836 |
| 1239 | the Grand Tree, plane 2 | 2466,3480,2 (inferred) | 5 | dcbee996 2614, 458c9b60 503 |
| 1242 | by King Narnode | 2466,3496,0 | 5 | dcbee996 261, 458c9b60 1852, 7b489d53 14479, 7f956b11 12849 |
| 1245 | the Grand Tree, plane 3 | 2466,3497,3 (inferred) | 5 | dcbee996 250, 458c9b60 493, 7b489d53 14516, 7f956b11 12879 |
| 1248 | tortoise pen | 2421,3526,0 | 5 | dcbee996 2549, 458c9b60 2899, 7b489d53 14562, 7f956b11 12926; rsprox.net 4155 and 4263 |
| 1251 | Stronghold entrance | 2461,3385,0 (inferred) | 4 | dcbee996 2457, 458c9b60 2806, 7b489d53 12923, 7f956b11 9759, 0854cee5 1777 |
| 1254 | Stronghold spirit tree | 2462,3444,0 (inferred) | 5 | dcbee996 2498, 458c9b60 2843, 7b489d53 11470, 7f956b11 12803, 0854cee5 345 |

An inferred tile is the middle of where the creature was seen. The ranges and the links are in
[the quest's page on them](quests/eyes-of-glouphrie-creatures.md).

## Roving Elves

Islwyn, Eluned and Ilfeen are rows set by hand, each the multinpc parent live adds. Every player has them there, whatever their stage in
[Roving Elves](quests/roving-elves/README.md).

| NPC | Row | `wanderRadius` | Seen on | Recordings |
| --- | --- | --- | --- | --- |
| Islwyn, `roving_bowyer` (890, shown as 7780, and on a normal world as 8675 with Trade once the quest is done: varbit 9051) | 2206,3158 | 4 | 2203-2210, 3154-3162 | rsprox 237/01103, 237/01105, 237/01149, 243/923738, 243/970670, 243/970874 |
| Eluned, `roving_female_woodelf` (1116, shown as 8766) | 2205,3159 | 3 | 2203-2208, 3156-3162 | the same |
| Ilfeen, `roving_update_female_woodelf` (4003, shown as 8676), west | 2224,3211 | 3 | 2221-2227, 3209-3213 | 237/01149, 243/923091, 243/923738 |
| Ilfeen (4003), east | 2260,3213 | 3 | 2257-2263, 3210-3216 | 237/01107, 243/923738, 243/970866, 243/970874 |

Each tile is about the middle of where the NPC was seen, and each radius reaches the edges. 243/923738 shows Ilfeen in both clearings, as two
NPCs. The pair is at the camp with the quest not started, at stages 1 to 3 and complete. The four revision 237 recordings are Leagues VI and are cited for the
tiles only; the others are normal worlds.

Live has the pair in one of two camps, as the Wiki says. Only the western one is here. At the other, rsprox.com 16239b636be34ded8f45b7264502c931 (revision
243, normal world 503) has Islwyn at 2290-2296, 3144-3150 and Eluned at 2286-2292, 3142-3148, on all three visits (from t5128 to t6635). What decides
the camp is not known. Their old rows at 2291,3147 and 2289,3145 stood there.
