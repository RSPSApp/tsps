# Loc teleports from captures

Ladders, stairs, caves, holes and tunnels that did nothing in tsps (or went the wrong way) now move the player as live OSRS does: the same destination, animation, sound, fade and timing. They come from the [rsprox capture database](https://rsprox.net/database), not from a hand-written list.

- **Data:** `server/plugins/world/data/loc-teleports.json`, one entry per loc placement and option.
- **Trapdoors and drawers:** `server/plugins/world/data/loc-swaps.json`, trapdoors and household drawers whose Open and Close swap the loc for its other state. A row without `becomes` only sends its message (an open drawer's Search). The swapped loc lasts 299 ticks from when it appears, or the row's `revertTicks` (499 for the mausoleum trapdoor 3432/3433 and Eadgar's kitchen drawers 3816/3817, rsprox 365 and 739); then the map's loc is back (`server/plugins/objects/LocRevert.js`, #8071). A later Open or Close restarts the count.
- **Plugin:** `server/plugins/world/LocTeleports.plugin.js` plays the entries.
- **Sync:** `server/scripts/sync-loc-teleports.cjs` writes the data from the captures. Its rules are in `server/scripts/loc-teleport-matching.cjs`, and its lasting decisions in `server/plugins/world/data/loc-teleport-sync.json`.

After the move completes, the plugin emits `loc-teleports:arrived` with `{ player, objectId, location: { x, y, z } }`; `location` is the clicked loc's placement. Blocked or cancelled travel does not emit it. Achievement diaries uses this completed-entry event for entering the H.A.M. Hideout, rather than awarding the task when the entrance is clicked.

A plugin that decides a crossing itself (a loc that leads elsewhere once its quest is done) has it played the same way with `loc-teleports:travel`, `{ player, entry, handled: false }`: `entry` is written as a row of `loc-teleports.json`. Desert Treasure II uses it for the opened Ancient Vault's door, steps and horn room door.

### H.A.M. entrance (#1852)

`HamTrapdoor.Thieving.js` owns the entrance's lock. Closed `Open` refuses entry with "You try to open the trap door." and "This trapdoor seems totally locked." ([a 2021 video](https://www.youtube.com/watch?v=HTsAXRUkAhU) at 5:18), both as spam (Bandit-HaxUnit's local rsprox recordings 1000108 (revision 225), 1000150 and 1000363 (revision 227), 1002377 (revision 241) and 1002284 (revision 242)); `Pick-Lock` retries until success or interruption. Success opens the per-player multiloc; its `Climb-down` then uses the existing captured transport and completes the [Lumbridge & Draynor easy task](https://oldschool.runescape.wiki/w/Lumbridge_%26_Draynor_Diary#Easy). Arrival relocks it, and `Close` also resets the open state. Walking, another world action, logout, death or displacement cancels picking; once the lock is picked, sound 52 and the XP still follow unless the player logs out. Each roll starts with the attempt line and plays animation 536; success sends sound 2402 with "You pick the lock on the trapdoor.", and sound 52 and the 3.8 XP follow a tick later (captures 1723 and 3199 below, and [capture 3275](https://rsprox.net/download/3275), revision 234).

The current cache places multiloc `ham_multi_trapdoor` (5492) at (3166, 3252, 0). Varbit 235 selects closed 5490 (`Open`, `Pick-Lock`) or open 5491 (`Climb-down`, `Close`). Normal-world [capture 3199](https://rsprox.net/download/3199), revision 232, shows animation 537 while picking, 536 on success, varbit 235 opening, and a separate option 1 climb to (3149, 9652, 0) that resets the trapdoor. Leagues V [capture 1723](https://rsprox.net/download/1723), revision 227, also shows automatic retries, 0.5 base XP on failure, 3.8 on success, occasional numb-finger level drain, and the diary message after entry.

The entrance's own [Wiki chart (revision 15334244)](https://oldschool.runescape.wiki/w/Trapdoor_%28H.A.M._Hideout%29?oldid=15334244) gives low/high 10/250 without a lockpick and 60/254 with one. The [published interpolation (revision 15325744)](https://oldschool.runescape.wiki/w/Module:Skilling_success_chart?oldid=15325744) rounds the level-scaled value and adds one, then divides by 256. There is no repeated-failure scaling. These are entrance data, separate from jail door 5501. A normal lockpick or its [hair-clip substitute](https://oldschool.runescape.wiki/w/Hair_clip) supplies the tool bonus without being required or consumed.

Each attempt rolls after seven ticks, as recorded with no click in between: on normal worlds in Bandit-HaxUnit's local rsprox recordings 1000108 (revision 225, ticks 618, 625 and 632), 1002284 (revision 242, ticks 1134, 1141 and 1148) and 1002634 (revision 243, ticks 1265 and 1272), and on Leagues V in [capture 1723](https://rsprox.net/download/1723) (ticks 8598, 8605, 8612, 8619 and 8626). This conflicts with the [Wiki](https://oldschool.runescape.wiki/w/Tick_manipulation?oldid=15374930#H.A.M._Trapdoor), where the unlock "usually takes 9 ticks". Tick manipulation is not implemented. Every failed attempt drains a Thieving level (Wiki: Trapdoor (H.A.M. Hideout)), though capture 1723 includes failed attempts above level one that do not.

### Household drawers

Plain drawers in houses had no handler, so Open did nothing. They now play as rsprox captures show, on normal worlds:

| Drawers | Open | Search (open) | Close / Shut | Recordings |
|---|---|---|---|---|
| `drawers2` (350/351), `drawers4` (5618/5619) | `human_openchest` (536), sound 64 two ticks after arriving, the open loc a tick later | "The drawers are empty." at once | `human_closechest` (535), sound 63 at once, the closed loc a tick later | 3170 (Al Kharid, 3282,3173,0); 4283 (2818,3351,0 and 2822,3355,0); 3178 (3213,3216,1) |
| `fai_varrock_drawers` (7194/7195), `fai_varrock_posh_drawers` (7442/7443), `fai_falador_drawers` (23966/23967) | 536, sound 62, same ticks | "The drawers are empty." | 535, sound 60, same ticks | 3219 (3206,3419,1); 3213 (3159,3432,1); 3237 (3045,3361,1) |
| `brain_boat_locker` (22298/22299, the ship in The Great Brain Robbery) | 536, sound 58, same ticks | the quest's | Close answers "Nothing interesting happens." and it stays open | 3032 (3791,2873,0) |

Close/Shut is answered on the click tick on live, so those rows are timed from the click: `animTick` 0 and `tick` 2 put the closed loc a tick after the animation (`tick` 1 would swap it on the click tick). Search accepts the open drawers on a clue step that lists the closed id (`loc-swaps:states`); Close isn't taken by the clue.

Limit: like the trapdoor rows, Open always uses the walked timing. Live plays it a tick sooner when the player is already next to the drawers and doesn't walk (rec 4283 tick 1967, rec 3237 tick 3707: the anim on the response tick, the loc a tick later). In tsps it is a tick late then.

Treasure Trails clue steps in drawers come first (its `onBeforeObjectInteraction`), and live opens those to the `*open_inactive` loc with sound 58 instead.

#### Drawers and cupboards with no recording (#8022)

These had no rows either, so Open did nothing at about a hundred placements. No capture shows any of them opened outside a clue step, so each copies the nearest recorded family:

| Loc | Open | Search (open) | Close / Shut | From |
|---|---|---|---|---|
| `drawers1` (348/349), `drawers3` (352/353), `arena_hospital_drawers2` (3190/3191), `kr_seers_village_drawers1` (25766/25767) | as `drawers2`: 536, sound 64 | "The drawers are empty." | as `drawers2`: 535, sound 63 | `drawers2` rows; Wiki: [Drawers (scenery)](https://oldschool.runescape.wiki/w/Drawers_(scenery)?oldid=15397700) for the Search line |
| `cupboard` (367/370), `cupboard_big` (369/372, whose open loc has Close) | 536, sound 58 | "You search the cupboard but find nothing." | 535, sound 57 | the 1x2 cupboard 2400/2401 (rec 3219, 1710: 536 and 58 on Open, 57 as it shuts); the Search line from cupboards 10383/10385 (rec 333, 3018) |
| `cupboardhigh` (368/371) | `human_openhighcupboard` (542), sound 58 | as above | `human_closehighcupboard` (541), sound 57 | the other high cupboards (Fremennik Trials, Creature of Fenkenstrain) |

The open Seers' drawers (25767) have Search as op 1 and Shut as op 2.

A row with `at` is that placement's alone and comes before the loc's row for the option. `drawers1` at 2611,3324,1 has one: rec 1048 answers its Open with "The drawers are locked." a tick after arriving, and the drawers stay shut.

Not done:
- The white drawers' uncut red topaz (Wiki: [Drawers (white)](https://oldschool.runescape.wiki/w/Drawers_(white)?oldid=15397536), 1/1,000) is not added, so their Search only says the drawers are empty. It is the Wiki's "Something nice" mechanic, shared by 16 objects ([Template:Something nice](https://oldschool.runescape.wiki/w/Template:Something_nice)); [Uncut red topaz, "Something nice"](https://oldschool.runescape.wiki/w/Uncut_red_topaz#Something_nice) gives the find lines ("You find something nice.", then the player's "Wow, this is really nice.") and the other Search lines, so a follow-up that adds the mechanic for all 16 should start there.
- The Wiki says the Seers' Village drawers in "the building south-west of the bank" are locked, but not which of the three placements (2709,3478,0; 2715,3473,0; 2716,3471,1) that is, so all three open.
- `kr_sin_drawers*` and other drawers with no row.

The gold chest (`chestclosedgold` 376 / `chestopengold` 379) is a household chest in `Chests.plugin.js`, which now pairs it too.

### Mount Karuulm elevator (#5158, item 6)

`Elevator` 34359 at (1311,3807,0), option `Activate`, has an authored sequence in
`LocTeleports.plugin.js`; its capture-sync catalog row remains unchanged. Public
[recording 3014](https://rsprox.net/download/3014) ticks 164–171 and
[recording 3013](https://rsprox.net/download/3013) ticks 648–655, both revision 231.1,
show the same crossing. From the adjacent southern tile (1311,3806), the player
faces north, walks onto the platform, faces west two ticks after that step, then
plays `human_boxlever` 798 with sound 2400 on the next tick. Sound 1541 follows one
tick later with client delay 20. Five ticks after stepping onto the platform, the
player arrives at (1311,10188,0), facing north. The current revision 242 cache
still identifies 798 as `human_boxlever` and the surface object as `Activate`.

The platform step uses ordinary collision-checked walking. The remaining sequence
holds movement and cancels on death, logout, displacement or a replacement walk;
cleanup preserves a newer movement hold. The recordings both approach on foot:
they do not establish a separate faster timing for an already adjacent click.
This repairs only the missing elevator playback in [#5158](https://github.com/RSPSApp/tsps/issues/5158),
not the other six reports or the descending shortcuts' facing direction. No
complete Ascent of Arceuus playthrough or external RuneLite rendering is claimed.

## The captures

The capture index lists every loc option that moved the player, per loc and clicked tile:

```sh
python3 rsprox_index.py loc-teleports --out loc-teleports.json
```

Per loc: the destinations (and the tile the player clicked from, for locs used from either side), the tick of the move, the lines live sent with the crossing (`lines`, in an export that records them: each with its type and its tick from the move, when more than half the crossings got it; without it the sync leaves the entries' `messages` as they are), the player's animation, sounds (the first one that is not a fight's: `ignoreSounds` in `loc-teleport-sync.json` lists the attack, hit, block and weapon sounds the sync skips, as a monster fighting nearby is the first thing a capture hears), whether the screen faded, the messages of attempts that didn't move anyone, a dialogue choice on the way, and labels for instances, boats, agility shortcuts and Leagues or event worlds. Ticks count from the player arriving at the loc.

## The sync

```sh
cd server
yarn build
yarn sync:loc-teleports --captures loc-teleports.json            # dry run: what it would add, and why the rest is left out
yarn sync:loc-teleports --captures loc-teleports.json --write    # add them
yarn sync:loc-teleports --captures loc-teleports.json --report report.json   # every loc's outcome
```

**What tsps does now:** each captured loc is clicked in a headless world with every plugin loaded. The player stands on the tile the capture shows they clicked from, has 99 in every skill, and for a multiloc the varbit shows the variant with the option (set before the loc is looked for, so one hidden at 0 is found). The sync then compares where they end up with the capture.

**Taken** when all of these hold:
- **The kind:** a ladder, staircase, steps, trapdoor, manhole, rope, cave, hole, tunnel or crevice, or a door, gate, doorway, passageway or entrance that moves the player, by the loc's name in the rev 241 cache. A door that only opens in place never moves anyone, so it isn't captured.
- **What tsps does:** nothing, or Ladders takes it and goes nowhere or elsewhere.
- **One destination:** or one per side, for a staircase used from either end.
- **No requirement:** no attempt was turned away, or the gate is decided (see [Gates](#gates)). Messages of attempts that didn't move anyone count as a refusal unless they are something else going on:
  - status lines the game colours (prayer drained, potion effects, diary and Slayer task completions);
  - level-ups, food and potions, poison, chat channels, music unlocks, the desert's thirst;
  - "I can't reach that!" (the click never got there);
  - other features' own lines (a seed pod, an ectophial, a boat docking).

**Left out**, with the reason in the dry run:
- **Labelled locs:** instances, boats and agility shortcuts. Leagues and event worlds count as the normal game, apart from `league*` content.
- **Already right:** tsps already goes there.
- **Another plugin's loc:** Agility, quests, the Stronghold of Security, the Werewolf course. Content that claims a ladder through `ladders:climb` counts as its owner.
- **Travel networks:** one loc with far-apart destinations and no dialogue, where an interface picks the destination: spirit trees and the Magic Mushtrees have their own plugins ([spirit-trees.md](spirit-trees.md)); the shipyard portal is Sailing's.
- **Dialogue choices:** "Climb up or down?" where the captures saw only one answer. Ladders keeps asking there ([climbing.md](climbing.md#a-plain-climb)).
- **Several destinations from one tile:** something other than where the player stands decides.
- **Decisions:**
  - Sailing and the shipyard;
  - minigame, raid and boss areas (Theatre of Blood, Guardians of the Rift, Tempoross, Giants' Foundry and more);
  - holiday events, apart from Scrubfoot's cave (below);
  - the Dagannoth Kings' ladder, which picks a boss instance;
  - Fossil Island's underwater caves, which need diving gear;
  - one ladder only seen on a Leagues world.

Nothing is removed, and the plugin's own entries are ignored while probing, so a second run adds nothing.

### Scrubfoot's cave (Goblin Village)

The cave entrance (`xmas20_goblin_cave_entrance`, 40887) west of Goblin Village and the cave's exit (`xmas20_goblin_cave_exit`, 40888) came with the 2020 Christmas event, but the cave stayed when Sled Racing was made permanent on 6 January 2021 ([Wiki: Cave entrance (Scrubfoot's cave)](https://oldschool.runescape.wiki/w/Cave_entrance_(Scrubfoot%27s_cave)), [Sled Racing](https://oldschool.runescape.wiki/w/Sled_Racing)). The holiday rule in `loc-teleport-sync.json` leaves those two names out of it, so the sync takes them. rsprox captures 3243 (rev 233) and local 1001339 (rev 240): Enter crawls (2796) with sound 2454 and the fade two ticks after arriving and moves to (1975, 6220, 3) on tick 4; Exit moves to (2949, 3508, 0) on tick 3, the median of the two recordings: in 3243 (no walk, no sled) the crawl, sound and fade come on the click and the move two ticks later; in local 1001339 (walked, sled worn) the fade comes on tick 2 with no crawl and the move on tick 4. tsps plays the crawl, sound and fade a tick after arriving and the move on tick 3, so it is a tick later than 3243 (recorded difference).

Sled Racing itself (the sled, the timed course, the crevice back up) is [sled-racing.md](sled-racing.md). Live's Exit also takes off a worn event sled ("You remove the sled.", local 1001339): the Sled Racing plugin plays it on the move's tick, from `loc-teleports:arrived`.

## The first run (2026-10-09)

From 4,282 recordings: **346 locs** added.
- **By name:** 91 ladders, 67 stairs, 28 caves, 27 cave entrances, 24 staircases, 14 ropes, 12 trapdoors, 11 steps, 11 tunnels and more.
- **Fades:** 63 fade the screen.
- **Two-way:** 4 are used from either side.

Examples:
- **Caves:** the Tlati dragon nest cave, the Haunted Mine, Lithkren, the Wilderness boss caves, Waterbirth and the Dagannoth Kings' dungeon levels, the Hunter Guild's cave and ropes, the Smoke Devil and Stronghold Slayer caves.
- **Ladders and stairs:** Varrock Museum's basement stairs, the Lunar galleon's pier, cellar ladders that led to the wrong floor (the one at 3084,9672 went up a floor underground instead of to the surface), the Arceuus library stairs (Ladders asked "which way?" where the game goes one way).

Every entry was clicked again with the plugin loaded, and all 346 land where live OSRS does (the open trapdoors in their opened state).

## One-way stairs without a capture (2026-12-23)

A plain "Climb" goes the one way the map pairs it up ([climbing.md](climbing.md#a-plain-climb)). Three need an entry, because the map gives no landing or the wrong one:
- **The ladder out of the Ourania Cave** (29636, at 3015, 5630): up to (2453, 3231), beside the ladder in. The landing is Shortest Path's (its [transports.tsv](https://github.com/Skretzo/shortest-path/blob/cc41b0674ef11d9ac29709014ba6d6faca72e06a/src/main/resources/transports/transports.tsv)); no recording on rsprox.net or rsprox.com has it.
- **Mount Karuulm's lower steps down** (34531, at 1330, 10205): the recorded way up beside them (rsprox 3013) walked back, each side to its own tile, with the timing and line of the recorded steps one floor higher.
- **The Ferox Enclave stairs at 3142, 3635 on the first floor** (39643): up to (3142, 3637, 2), as in Shortest Path and like the recorded stairs beside them (3141, 3635).

## Gates

Locs live OSRS turned some players away from need their requirement before they can be added. It's decided by hand in `loc-teleport-sync.json` under `requirements` (from the Wiki), with the captured refusal. The sync copies it into the entries, including ones already in the data, and the plugin checks the gates in order before the move.

**Requirement kinds:**
- a total level;
- worn items (any one set);
- an item used on the loc once before, which stays (a rope tied to a crevice);
- a skill level (`skill`, `atLeast`) or a Slayer task (`slayerTask`, any of the names; the Slayer plugin's `slayer:current-task` answers it);
- a completed quest (`quest`) or a started quest (`questStarted`);
- no pet: none `following`, no `cat or dog` following, or none in the `pack` (`noPet`; the Pets plugin's `pets:current` and `pets:definitions` answer it).

**Refusal kinds:**
- a game message;
- a message box;
- an NPC's line.

| Loc | Requirement | Refusal (captured) |
| --- | --- | --- |
| Chaos Temple ladder (2939, 3518) | Total level 500 | "You need a skill total of 500 and a set of Zamorak robes equipped to go upstairs." |
| | Zamorak monk robes or Zamorak robe top and legs, worn | The Monk of Zamorak: "You better dress appropriately, if you want to go up there!" |
| Mos Le'Harmless: Harmony Island's underwater stairs (3788, 9254) | A fishbowl helmet and diving apparatus worn, or the Medallion of the Deep | "You cannot go diving without your diving helmet and diving apparatus!" |
| | No pet following | Not captured, the Wiki's [Pet](https://oldschool.runescape.wiki/w/Pet?oldid=15436726) page: "You cannot go diving with that follower." |
| | No pet in the pack | The same page: "You cannot go diving with that follower in your bag." |
| The stairs at the tunnel's other end (3827, 9254) | The same three. Ours for this end: the ladder from the library leads here without the gear | The same lines |
| The Great Conch's steps down to the Coral Nurseries (3272, 2463) | Troubled Tortugans started ([Wiki](https://oldschool.runescape.wiki/w/Coral_Nurseries)) | Not captured, ours: "You need to have started Troubled Tortugans to climb down these steps." |
| | A fishbowl helmet and diving apparatus worn, or the Medallion of the Deep | Not captured here: the Mos Le'Harmless stairs' line |
| The Elid crevice | A rope in the bag, taken along and given back at the top (Spirits of the Elid's plugin plays it, ahead of these rows) | A message box: "That looks too steep to safely climb down with just your bare hands." |
| Araxxor's lair web tunnel (3655, 9814) | 92 Slayer, Priest in Peril, an araxyte or spider task, or an Araxxor boss task | Not captured: the lair's own lines ("You need a Slayer level of at least 92 to enter Araxxor's lair.") |
| Shilo Village's gem mine ladder (2825, 2998) | The Medium Karamja Diary's reward claimed (varbit 3598; [Wiki](https://oldschool.runescape.wiki/w/Shilo_Village_mine)) | None: the client shows no ladder. The climb is rsprox 3030, ticks 833-837 |
| Kalphite Lair tunnel (3515, 9520, 2) | Death to the Dorgeshuun ([Wiki](https://oldschool.runescape.wiki/w/Tunnel_(Kalphite_Lair))) | "It looks like the tunnel is blocked at the other end." (rsprox local 1001685, tick 8528) |
| Ancient Pyramid south tunnel (3233, 2888) | Desert Treasure I ([Wiki](https://oldschool.runescape.wiki/w/Ancient_Pyramid): the outside entrance to Level 4 can only be used after the quest) | "This passage doesn't seem to lead anywhere..." (Transcript:Desert_Treasure_I, "Trying to use the passage") |

**Kalphite Lair and the Dorgesh-Kaan South Dungeon:** the Lair's Tunnel (23596) and the dungeon's two Blocked tunnel tiles (22656, 22657 at 2710, 5206-5207) lead to each other ([Wiki](https://oldschool.runescape.wiki/w/Blocked_tunnel)). Only the refusal is captured: live sent the message two ticks after the player arrived (local 1001685, ticks 8526 and 8528); the plugin refuses on the handler's tick, one after arriving. The crossing itself isn't captured, so the landings are the walkable tiles in front of the other end (west of the Lair tunnel, where the recording's player stood to use it; east of the blocked tunnel, each Lair tile to the tile opposite; the agent's Shortest Path transports land both Lair tiles at 2711, 5206, equally uncaptured) and the move comes two ticks after arriving, with no animation or sound (ours). The dungeon's darkness is not part of these entries.

The skill total's number is scrubbed in the captures (`#`), so 500 comes from the Wiki. The crevice's Climb-down and a rope used on it do the same: "You climb down the rope." in a box, and the player lands as they continue it.

**The second run (2026-10-09):** the sharper refusal rule let 47 of the 175 refused locs through.
- **8 added:** Araxxor's outer web tunnel, Venenatis's cave exit, the Myreque lab stairs, the Stronghold Slayer cave's exit tunnel, the Lost Tribe cellar hole, a Fossil Island cave staircase, the Contact! boss ladder, and Enakhra's temple ladder (tsps went to the wrong floor).
- **12** tsps already handles (Barrows' crypt stairs).
- **The rest** fall to other rules.

The three gates above were added too: 357 entries. Most of the 128 still refused belong to minigames, raids, quests or other plugins (ToA's raid entry, the Royal Titans, the Werewolf course), or aren't ladders, stairs or caves.

## Doors, gates and passageways (2026-10-09)

The third run took the doors, gates, doorways, passageways and entrances that move the player: **61 locs**, 418 entries in all.
- **Tarn's Lair:** its 26 passageways.
- **Prifddinas:** the city gates in and out (Song of the Elves, which this server doesn't have, so they open).
- **Quest areas:** Enakhra's four secret entrances, the Lithkren vault's broken doors, the Lunar Diplomacy base's solid doors, the Dorgesh-Kaan bone door, the Monkey Madness II cavern, the Crypt of Tonali.
- **The Dorgesh-Kaan train:** the dwarf and goblin station doorways.
- **Osman's gates:** the four seasonal ones.
- **Smaller:** the Imcando crypt doors, the Quetzacalli gates, the ruins entrance near Falador.

**Left out by decision:**
- **Minigames and bosses:** the Mage Training Arena's teleports, Zalcano, Nex, ToA, the Royal Titans.
- **The Brimhaven Dungeon's entrance:** a fare paid through a dialogue.
- **The Kalphite Lair's entrances:** a rope used on them is used up and sets the `kalphite_chamber_entrance_rope` varbit, which shows the roped version, so that state has to be kept.
- **The Myreque hideout's doors:** In Search of the Myreque gates them.

## Locs that ask first (2026-10-09)

Some options ask a question before moving the player. The captures record only the answer picked, so each question and its full option list come from the recordings (the `chatbox_multi_init` script's arguments) and are decided by hand in `loc-teleport-sync.json` under `dialogues`.
- **`go`:** the options that lead to the captured destination.
- **`ladder`:** hands a direction the captures never saw to Ladders, which finds it on the map.
- **`answer`:** the ticks counted from the answer. The captured ticks count from arriving, so they include reading the question.

| Loc | Question and options | From the answer |
| --- | --- | --- |
| Varlamore thieving houses' windows (3) | "Climb out of the window?" Yes. / No. | climb and sound on tick 1, out on tick 2 |
| The cliff door (2445, 3165) | "Climb down the cliff?" Yes. / No. | fade on tick 1, down on tick 5 |
| The Gnome Stronghold's fence opening (Monkey Madness II) | "Leave the Gnome Stronghold?" Yes. / Yes, and don't ask again. / No. | fade on tick 1, out on tick 3 |
| The row boat off the island (2786, 3536) | "Do you want to leave the island?" Yes / No | fade on tick 0, across on tick 2 |
| The Cook's guild's middle ladder | "Climb up or down the ladder?" Climb Up. (captured) / Climb Down. (Ladders) | climb on tick 0, up on tick 1 |
| The Waterbirth dungeon's iron ladder | "Climb up or down the ladder?" Climb Down. (captured) / Climb Up. (Ladders) | as the other ladder (its answer isn't recorded) |

"Yes, and don't ask again." goes on like Yes. It doesn't stop the question being asked next time.

**Left for their own work:**
- **The damaging Fossil Island mushroom jump:** it hurts the player.
- **Callisto's cave:** a 50,000-coin fee.
- **Cavey Davey's cave:** done since, see [Mos Le'Harmless cave](#mos-leharmless-cave-4091).
- **The boat networks:** Fossil Island's rowboats, the Myreque boats between Burgh de Rott, Meiyerditch, the Icyene Graveyard and Slepe. Their rides run longer than the capture window, so the arrival isn't recorded for every stop.
- **Owned by other plugins:** the Wilderness agility pipe, Wintertodt's door, the Revenant caves' fee, the Edgeville lever.

## Exits, lifts and wells (2026-10-09)

Locs of other kinds that are a plain move are taken by name, under `include` in `loc-teleport-sync.json`: **14 locs**, 440 entries in all.
- **Exits:** the Fossil Island Slayer cave, the Brimhaven Dungeon, a Wilderness boss escape cave, the Lighthouse dungeon.
- **The Haunted Mine's lifts** (4).
- **The Regicide temple's wells** (2).
- **Tapoyauik's lift platforms** (2).
- **Desert Treasure II:** the war-room rubble.
- **Zanaris's crop circle** to Puro-Puro was added here and has since moved to Impetuous Impulses (on the skip list), which also walks the player onto the circle and shows the portal (docs/impetuous-impulses.md). The wandering crop circles are hidden by a varbit on this server.

**Runecrafting altars' exit portals** (11): "Use" inside an altar now leads back outside its ruins, with sound 200 and "You step through the portal...", in the Runecrafting plugin, which owns the altars. The landing tiles are its ruins tiles. They match the captured exits for the earth, fire, water, nature and cosmic altars exactly; the other six are walkable. The captures' other exits, to the Temple of the Eye, are Guardians of the Rift's.

**Rune Essence mine portals** (loc 34825, Use): back to where the player stood when a wizard teleported them in (Wiki), which the Runecrafting plugin records on the way in (`runecrafting:essence-mine-return`, saved). As captured (rev 226-228): on arrival "You step through the portal..." with the portal casting Curse at the player (projectile 109, graphic 110), and the teleport and sound 200 a tick later. With nothing recorded, the landing is beside Aubury (3252, 3400), a captured exit. OSRS puts each player in their own copy of the mine and uses portal NPCs there (3087, 9411, shown through 3086 by varbit 2313); tsps keeps the shared mine and its portal locs.

**Not taken, and why:**
- **Owned by other systems:**
  - the cosmic altar's ruins need a talisman or tiara (Runecrafting's);
  - the Dig Site winch needs a rope tied (Dig Site is a quest here);
  - the Great Brain Robbery statue leads underwater.
- **Boats:**
  - Fossil Island's rowboats: the barge and Digsite trips were never recorded;
  - the Myreque boat network: Burgh de Rott, Meiyerditch, Icyene Graveyard and Slepe. Three of its four boats only show at Myreque quest stages this server doesn't have. Their rides are a fade, the move 10 ticks later, and the fade back in on tick 12, for when those quests exist.
- **What's left that does nothing** (about 160):
  - **Agility-style obstacles (about 110):** Meiyerditch's floorboards, shelves and walls; Isafdar's tripwires, leaves and hand-holds; Tarn's Lair's pillars and ledges; the Lunar area's bridges and walls; Ghosts Ahoy's rocks; Enakhra's sand piles; God Wars' ice bridges and rock ropes; Mort Myre's tree bridges; the Agility Arena; the Fremennik rope bridges; stepping stones. They need levels, xp, failure chances and damage, which belong in the agility shortcuts.
  - **The rest:**
    - Hunter pitfalls (the Hunter skill);
    - the Runecrafting ruins' Enter (a talisman or tiara);
    - travel carts and boats (fares);
    - Zanaris's fairy ring;
    - Recipe for Disaster's Sq'irk trees and portal;
    - quest one-offs (Surok's portal, the penguin base, Sins of the Father's walls, Zogre's barricade, the Holy barrier);
    - the Wise Old Man's telescope;
    - Sarachnis's web (needs slashing).

## More exits, and wrong landings (2026-10-27)

**Seven more locs taken by name** (`include`), 447 entries in all. They were captured but left out as "not a ladder, stair, cave or hole", so clicking them did nothing:
- the Pandemonium cave's Opening (Exit), back beside its entrance;
- the Asgarnian Ice Dungeon's icy cavern to the skeletal wyverns, both ways;
- the Lizardman Caves' entrance (Lizard dwelling);
- the Catacombs of Kourend's vine up to the Giants' Den;
- the Tar Swamp bellshroom's Exit;
- the Ourania Cave's crack into the altar room (no Agility requirement, per the Wiki).

**Left out after a Wiki check:**
- Vet'ion's Memorial needs the medium Wilderness Diary or a boss task, which the gate kinds can't express;
- the Dig Site winches belong to their quests;
- the Jungle Potion cave's hand holds are already the Quests plugin's.

**Gates moved into the decisions:** the DS2 mithril door's ancient key had been added to the data by hand. A sync would have dropped it, so it is now a `requirement` in `loc-teleport-sync.json`. (The Ancient Cavern whirlpool's Otto steps were added by hand the same way, but Barbarian Training now owns that loc outright — the entries are gone from both data files, and a sync probe sees its click handled.)

**Wrong landings.** The sync also flagged 77 sides of other kinds where tsps lands somewhere other than the capture. A capture's destination is the *first* teleport after the click, and the sync's probe plays 15 ticks, so multi-step obstacles often look wrong when they aren't. Each was checked against where the player settled in the recordings:

| Outcome | Locs |
| --- | --- |
| **Right already:** the capture stops mid-obstacle (51) | stepping stones, pipes, rooftop gaps, GWD's ice bridge, the Wilderness cave pillars (two hops per click) |
| **Right already:** the probe was cut short or started mid-move | the Colossal Wyrm tightropes (20+ ticks), Pollnivneach's tree (the capture's start tile is mid-jump on plane 3) |
| **Failures captured, not crossings** | the Agility Arena's planks, the third Prifddinas tightrope's fall |
| **Intended** | the Runecrafting altars' exit portals lead to the Temple of the Eye only during Guardians of the Rift |
| **Fixed** | below |

- **Chasm of Fire gaps** (`agility-shortcuts.json`): two gaps, not one shortcut. The west gap jumps 1440,10098 to 1446; the east one hops 1448 to 1453 to 1456, a tick apart.
- **Prifddinas Agility Course:** from the first dark hole on, the course is played in the copy of its rooftops south-west of the city (2269,3389 onward), and the last dark hole climbs back up. tsps ran it in the other copy. Every captured tile there (the dark holes, the tree ladder, portal 6, the last tightrope) is tsps's old tile moved 1024 west and 2752 south. The only recording is from an event world.
- **Brimhaven Agility Arena rope swing:** one 5-tile swing to three tiles past the rope (751, rope animation 497, sound 2494), not a single step. A click also walks the player to two tiles before the rope on its own axis (cache rotation 0/2 north-south, 1/3 east-west), as captured, even from a diagonal corner; before, it routed onto the gap under the rope and never arrived, so the swing did nothing.
- **Gauntlet Portal:** down from Prifddinas lands on 3032,6125. Runs still end on 3032,6127 (136 captured exits).
- **Sorceress's Garden:**
  - a picked fruit lands on 2911,5470;
  - the fountain lands on 3321,3141, beside the Apprentice;
  - an elemental's catch puts the player outside that garden's gate, two ticks after "You've been spotted by an elemental and teleported out of its garden." The gates are winter 2905,5470, spring 2918,5473, autumn 2913,5465 and summer 2910,5478.
  - Still to do: the fountain's drink animation and teleport cast.

## Quest plugins that took every copy of a loc

Two quest plugins handled a loc by id alone, so every placement of it went to the quest's spot:
- **Monk's Friend:** its thieves' cave ladder is the ordinary cellar ladder (17385, `ladder_from_cellar`). Every such ladder without a better handler sent the player to the cave exit in Ardougne, among them the cellar under the trapdoor north of Paterdomus (3405, 9907) and two cellars at (2837, 9927) and (2845, 9925). It now only takes the cave's own ladder (2561, 9622).
- **In Search of the Myreque:** all five Mort Myre cave tunnels (5046) led to one tile. The quest no longer handles them, and each goes where the captures show.

The sync had left these ladders and tunnels alone as another plugin's. With the quests fixed, the captures cover them.

**Dragon Slayer II** did the same with a loc that has one placement: it answered every click on the Shayzien Crypts' entrance
(32403) and refused outside Camorra's step, so nobody could enter the crypts, which are open to everyone
([Wiki](https://oldschool.runescape.wiki/w/Shayzien_Crypts?oldid=15419251)). It now takes the click only on
Camorra's step, while the player doesn't hold his key piece. The entrance and the ladder out (32401) have rows added by
hand, with a `source` on each: rsprox's LOC search finds neither in any recording (2026-12-23), so the landings are the
agent `transports.json`'s and the timing is ours.

## The Karamja volcano

The Karamja and TzHaar plugins skipped the volcano dungeon: the rocks went straight to the TzHaar city, and the city's exit straight to the surface. Now it goes as in the game:
- **The rocks** (2856, 3168): into the dungeon, straight below the player's tile (captured: from 2855 to (2855, 9568), from 2858 to (2858, 9568), [from (2856, 3167) to (2856, 9567)](https://rsprox.com/recordings/82ff82a5edc74a4eadcdd4629179d92a/?from=499&to=503#t501)), with the spam line "You climb down through the pot hole."
- **The dungeon's cave entrance** (2863, 9571): to the TzHaar city at (2480, 5175), the tile the city's exit is used from in the captures. The entrance itself has none.
- **The city's exit** (2479, 5176): back into the dungeon at (2862, 9572), as captured.
- **The climbing rope** (2856, 9569): up beside the rocks, on the side it's climbed from. It has no capture and mirrors the way down; it only goes up, so Ladders no longer asks which way.

Gemstone Crab's cave and the Stronghold of Security's ladders differ from the captures because their plugins handle them, and they work as intended. The Wyvern cave shortcut is left as it is.

## The November run (2026-11-15)

Rerun on 6,527 recordings, among them the user's own revision 240-242 captures, which the index
had not yet held. **18 locs** added; each lands where the capture shows from
the tile it was clicked from (`loc-teleports.test.cjs`).
- **Did nothing in tsps:** the Gnome Stronghold Slayer cave's left exit tunnel (its right one was
  in the data; 5 recordings), the Ivandis tomb exit,
  the Temple of Ikov's dark stairs both ways, the Rantz cave entrance and exit, Monkey Madness II's
  maze exit hole and rope, the Troll Romance tunnel and a Waterbirth dungeon ladder up to the iron
  ladder.
- **Ladders sent them to the wrong tile:** the Waterbirth dungeon's iron ladder Climb-up, the
  Stronghold of Security's Catacomb of Famine rope up (it went up a plane in place), the Dwarf Cannon
  tower ladder, Enakhra's temple ladder, the Clock Tower cellar ladder, the Last Light and Lovakengj
  quest spiral staircases.

**Decisions:** the Brimhaven Dungeon's metal dragon crevice (30198) is skipped by the sync: the one
recording (local 1001569) only crosses in, leaving by teleport. It leads into the Slayer-only area
(Wiki), so its rows were added by hand, both ways, together with that area's guard
([task-only-slayer-rooms.md](task-only-slayer-rooms.md)). The Fremennik warrior ladder (4187) is skipped
because only the way down is captured, and its exit ladder (4188) has no handler. The Ardougne prison staircase (35791) is Song of the Elves'
(`enterPrison`); its one capture is the quest's prison-entry scene. The Taverley Dungeon cave into Cerberus's lair is skipped (`skip.names`): the lair is
a boss area tsps has no plugin for, and the one capture is a Leagues world's.

**Isle of Souls Dungeon exit:** the dungeon's Opening (40737 at 2168,9307, Exit) is taken by name
(`include`): it was captured but left out as "not a ladder, stair, cave or hole", so the way in worked
and the way out did nothing. Its one capture (local 1000195, Leagues V, rev 227) clicks it from
2167,9308, where the way in lands: the crawl (2796) and sound 2454 with the fade two ticks after
arriving, the move to 2310,2919 on tick 4, the tile the entrance cave (40736) is used from.

**Isle of Souls tower basement (#5838):** the Crumbling Tower's ladder down (40745 at 2131,2994) is
taken from its one capture (local 1000195, Leagues V, rev 227): clicked from 2132,2994, the climb
(827) two ticks after arriving and the move to 1940,9451 on tick 3. No capture climbs the exit
ladder (40746 at 1941,9451), and the [Wiki](https://oldschool.runescape.wiki/w/Crumbling_Tower)
doesn't say where it lands. Ours: it lands on 2132,2994, where the climb down was clicked from,
with the commonest captured ladder Climb-up timing (828 on tick 2, the move on tick 3).

**Sync fix:** a dialogue decision now takes an `op`. The Waterbirth iron ladder's "Climb up or down
the ladder?" was decided for its Climb option, and the sync attached it to the ladder's direct
Climb-up too, which the capture shows going straight up with no question (revision 227: up on tick 1, with a fade).

**Export fix:** revision 242 transcripts name a sound (`id=tightrope (2495)`) where older ones give
the id alone (`id=2495`), and the export only read the bare id, so a loc captured only on
revision 242 lost its sound. The Slayer cave's left tunnel (all 5 recordings rev 242) now has its
tightrope 2495 on the crawl tick, as its right tunnel does.

**Rantz's cave:** Big Chompy Bird Hunting used to move players from stage 15 on, to tiles it
guessed (2635,9397 in, 2630,2997 out). The captured entrance (3379) and left exit (3381) are now
loc teleports at every stage, to 2647,9378 and 2629,2997. The quest keeps only the uncaptured right
exit beside it (3380), which lands where 3381 does.

## Trapdoors

Many trapdoors have to be opened before they can be climbed down: Open swaps the loc for an open trapdoor with Climb-down, and Close swaps it back. The captures show it for 7 trapdoors, written by hand into `loc-swaps.json` with the captured message, animation, sound and ticks:
- Draynor's (`vampire_trap1`);
- the common trapdoor used in many places (`trapdoor`);
- Port Phasmatys (`ahoy_trapdoor`) and its brewery;
- the Champions' Guild;
- the Myreque hideout;
- the Paterdomus mausoleum.

For Draynor's: "You open the trapdoor." a tick after arriving, the open-chest animation and sound a tick later, the open trapdoor on tick 3. The swap is seen by everyone, as the game sends it to the whole area. Draynor's open trapdoor has no Close in the rev 241 cache, so it stays open.

Melzar's Maze's trapdoor (`dragon_slayer_qip_trapdoor_closed`, 25214 at 2928,3258,0) does not open from above: Open answers "That trapdoor can only be opened from below." a tick after arriving (rsprox 468, revision 233, ticks 6467-6468 and 6481). Its row has no `becomes`.

Plugins that own a trapdoor (Edgeville's, the Werewolf course's) load first and keep it; Varrock's manholes stay with Misthalin. An open trapdoor is only on the map once opened, so the sync opens it while probing its Climb-down.

**Per-player trapdoors** (`toggles` in `loc-swaps.json`) are a multiloc that a varbit shows closed or open for each player, so Open and Close set that varbit instead of swapping the loc. The open state's option 1 is the loc's `loc-teleports.json` entry; with the varbit at its closed value, option 1 is Open. The varbit is kept per player (`loc-teleports:toggled`, saved) and sent again at login, as live sends it on login.

- **Evil Dave's cellar trapdoor** (multiloc 12266 at 3077,3493; 12267 closed "Open", 12268 open "Go-down"/"Close"), varbit 1888 `hundred_dave_trapdoor`. From rsprox captures: rec 3212 (rev 232) opens it (0 -> 1, synth sound 89) and closes it twice (1 -> 0, sound 88) on the tick the Go-down plays its animation (tick 2 after arriving, 0 when already beside it); recs 270, 271, 3216 and 3219 log in with it at 1 and go straight down (animation 827, move to 3077,9893 on tick 4); the user's Edgeville capture opens, closes, reopens and goes down. Going down and climbing the cellar stairs leave it open. The Wiki's Shadow of the Storm requirement isn't checked (no capture of a refusal).

## Playing an entry

An entry can supply an `approach` tile when surrounding walls block ordinary loc reach.
The object-route hook walks to that threshold before playing the transition.

The click is handled the tick after the player arrives, so each captured tick comes one tick earlier from the click:
1. **The animation's tick:** the animation and sound, and the fade out when there is one.
2. **A tick later:** the minimap goes off.
3. **The captured tick:** the move, after the entry's `message` when it has one: the game message live OSRS sends on a successful crossing (`messageType: "spam"` for one the chat filter hides). The Cam Torum squeeze doors say "You manage to squeeze through the tiny door." as spam on the teleport's tick (226/1693; 237/1098, 1102, 1105, 1135). `message` is set by hand; the sync writes `messages` (below).
4. **After the move:** the fade back in a tick later, and the overlay closed two ticks after that.

An entry that plays nothing before the move (no animation, sound, fade or message box) has no animation tick to wait for, so the move is on the captured tick itself. Before, it still came a tick after the (empty) animation's tick, one tick later than captured: tick 1 moved two ticks after arriving, tick 2 three. 205 entries are like this, among them the Waterbirth cave with its warning off (in on tick 2, now two ticks after arriving) and the Kalphite Lair tunnels (two ticks after arriving, as described above). A captured tick 0 moves on the click, the earliest the handler can.

`message` may be a list, sent in order on the move's tick: the Sorcerer's Tower Portal sends two lines.

**A crossing's lines (`messages`):** the sync writes the lines the captures show with a crossing, `{ text, type, afterMove }`: `type` "spam" for the filterable channel, `afterMove` the ticks from the move (negative before it, left out on it). Each plays on its tick; one before the move is sent no earlier than the click is handled, and one after the move only once the player has landed, without holding their movement. The H.A.M. Hideout's trapdoor says "You climb down through the trapdoor..." with the move and "... and enter a dimly lit cavern area." a tick later; its ladder "You climb up the ladder." and then "You leave the HAM Fanatics' Camp." (227/1723 ticks 8630-8631 and 8983-8984, 232/3199, 234/3275; the ladder's 227/1723 tick 9203 and 232/3202 ticks 474-475).

The sync takes a line when more than half the loc's crossings got it, and leaves out what is something else going on: lines the game colours (diary and Slayer task completions), level-ups, music unlocks, chat channels, food, potions, poison, desert thirst, League points, and lines with a number (the export blanks them out). A loc with a destination per side gets none, since its sides may say different things, and an entry with a hand-set `message` keeps it. Lines are captured data, so the sync writes them on entries already in the data too: 42 entries have them (2026-11-26).

A third, `walkOut` (`{ to, tick, message }`), is for a landing inside the rock: the player is walked to `to` without a click, a tile a tick from `tick` ticks after the move, and told `message` the tick after the last step. The ladder from the Waterbirth dungeon's fifth sublevel to the Lighthouse (`dagexp_exit_ladder`) lands on (2506, 10018), closed on every side, and walks them to (2510, 10018) (rsprox 227/01851, ticks 20145-20151).

Two optional fields, set by hand (the capture export has neither): `soundDelay`, the sound's client delay as captured (`synth_sound delay`), and `fadeInTicks`, the ticks from the move to the fade back in when it is not one. The Crypt of Tonali lifts (`vmq4_crypt_lift`, `vmq4_crypt_lift_surface`) play their sound with delay 48 and fade back in two ticks after the move (233/03234.txt ticks 248-254 and 299-305, 232/03128.txt ticks 4024-4028). With `fadeInTicks`, movement is free again a tick after the fade back in, before the overlay closes: the up ride's first run step is on tick 304, between the fade in (303) and the close (305).

A third, also set by hand: `mesboxAgain`, for an entry with a `mesbox` and a fade. The box opens on the fade-out tick without "Click here to continue", so a Continue does nothing during the ride, and opens again with it as the screen fades back in, its line logged in the chat a second time. The Chasm of Fire's eight gibbet lifts do this (rsprox 3285, rev 234, ticks 3879-3881 down and 3913-3915 up; 773, rev 233, ticks 77-79), and play synth 1541 with delay 11 on the fade-out tick. An entry without it opens its box once, with Continue, on the fade-out tick.

Movement is blocked meanwhile. The sequence stops if the player is moved, dies or logs out.

**Stairs without an animation:** live OSRS turns the player towards the stairs a tick after they arrive and moves them later, with no animation. The Arceuus library stairs move them on tick 3 in both recordings, Varrock Museum's on tick 2.

**Taking the click:**
- **Locs nobody else handles:** the plugin's generic object hook takes the click when the clicked tile and option have an entry, or the loc and option have a trapdoor swap.
- **Ladders and stairs Ladders handles:** Ladders asks other plugins first (`ladders:climb`), and an entry answers before Ladders guesses from the map. See [climbing.md](climbing.md).

**Free-to-play worlds:** the plugin isn't members-only, because free-to-play ladders are in the data. FreeToPlay already moves anyone who ends up in a members area back to free land.

## Prifddinas gates and clan towers (#954)

The rev 241 cache places two City Gate leaves at each north, south, east and west entrance,
in both the overworld and city map. Six leaves had captured entries; the other ten now use
their paired cache placements, the captured gate fade/sound/two-tick transition, and clear
landing tiles on the opposite map. The map offset is (1024, 2752). Each gate's `approach`
is its walkable threshold: surrounding walls otherwise prevent the interaction from firing.

The eight `prif_clan_tower_teleporter` platforms (36490) exist at the same x/y on planes 0
and 2. Their cache action is **Channel**, not the Step-on label suggested in #954. All sixteen
placements now travel between those floors and allow walking off the landing platform.
The [Wiki](https://oldschool.runescape.wiki/w/Prifddinas) describes the city and its districts;
cache placements confirm the paired tower floors. Platform coordinates and the two-tick delay
come from the issue reporter's tested route.

shortcut: the ten uncaptured gate landings and platform timing are inferred from cache
geometry, existing gate captures and #954; replace them when live OSRS captures are available.
No new animation or sound is claimed for the uncaptured platforms.

## Not done yet

- **Boats, portals, doors, gates and barriers:** fares, quests and requirements; among them the Holy barrier under Paterdomus, which needs Priest in Peril (no capture of the refusal yet).
- **The Kalphite Lair's rope** (a consumed rope and a varbit kept per player), and **the Brimhaven Dungeon's fare.**
- **Gates still to decide:** the Agility Arena ladder (a minute's wait after leaving), and the refused locs that aren't ladders, stairs or caves.
- **Climb dialogues:** ladders whose "Climb" asks up or down, with both answers.

## Trahaearn mine (#3823)

The cave entrance (36556, 4x4 at 3269,6047) and the Steps out (36215, 3x2 at 3301,12455) had no
handler, so clicking Enter did nothing. `prif_mine_entrance` and `prif_mine_exit` now fade between
them. Capture 237/01105 shows arrival at 3271,6051 on tick 12697, the fade (client script 948)
on tick 12700 and the inbound landing at 3302,12454 on tick 12702, five ticks after arrival.
It has no capture of the Steps: the return landing at 3271,6051, from the agent
`transports.json`, and its two-tick timing remain inferred.

## Elven rabbit cave

The [Elven rabbit cave](https://oldschool.runescape.wiki/w/Elven_rabbit_cave), home of the
Prifddinas rabbit (`plugins/bosses/PrifddinasRabbit.plugin.js`), had no handler at either end.
Its Cave (`prif_rabbit_cave_entrance`, 36598, 3x2) is in the Gwenith Hunter area, north of the
city gates. That is the overworld copy at 2264,3418, the tile the Wiki pins. The cache also places it
in the city map at 3288,6170, but that copy is on the far side of the north gate and can't be walked to.
Its Steps (`prif_rabbit_cave_exit`, 36597, 3x2 at 3294,12572) lead back. A Demonic Pacts character's cave
is their own instance (`server/docs/leagues.md`, Tier passives).

Both are captured: one recording (2026-11-15, live world 369, rev 242) holds 9 crossings each way, and
all of them agree. Ticks count from the player reaching the loc:
- **Enter:** the player walks to 2265,3417. On tick 2 come the long crawl (2796, `human_longcrawl`),
  sound 2454 (client delay 4) and the fade out. On tick 4 they land on 3295,12574, and the screen fades
  back in a tick later.
- **Exit:** from 3295,12574, the fade out comes on tick 2, with no animation or sound of its own. On tick
  4 the player lands on 2265,3417, and the screen fades back in a tick later.

Both landing tiles match what the first, inferred entries had guessed. The Steps' timing did not: it had
been copied from `prif_mine_exit` (fade and move on tick 2).

## Mos Le'Harmless cave (#4091)

The cave entrance (`harmless_cave_entrance_left`, 3650, at 3748,2973) and both halves of the way
out (`harmless_dungeon_exit_left` 6702 and `harmless_dungeon_exit_right` 5553, at 3749,9374 and
3749,9373) had no handler, so Enter did nothing.

- **Enter** lands on 3748,9373 two ticks after arriving, with no animation or fade (captures 1638,
  1846, 4066).
- **The warning:** until it is turned off, Enter plays Cavey Davey's conversation (NPC 1052, fifteen
  lines with their head animations, capture 4066) and ends on "Do you still want to proceed?" with
  "Yes, I am not afraid to be killed in nasty ways." and "No, I think I need to go get one of
  these Icon things." It is an entry's `warn`: the varbit, the lines and the question.
- **Toggle-warning** asks "Disable warnings?" Yes. / No. and sets varbit `cave_horror_warning`
  (4331, varp 622 bit 29) on Yes., as captured in 1846 and 4066. It is an entry's `toggle`. The
  choice is saved (`loc-teleports:warnings-off`) and the varbit is sent again at login.
- **Exit** lands on 3749,2973 two ticks after arriving (capture 1638, the north half).

Inferred, not captured: the south half of the exit mirrors the north; "Yes, I am not afraid..."
goes in a tick after the answer; and turning the warning back on asks "Enable warnings?". The
conversation is the one branch the captures show (the player has "killed a few of them").

Not part of this: the cave's darkness and insects without a light source, and the Witchwood
icon's protection.

## Dead exits and entrances (2026-12-23)

Locs whose click did nothing, although `transports.json`, the cache or the Wiki has them lead somewhere.
Captured are Ver Sinhaza's doors and Molch's Strange hole and two of its dwellings. Of the others neither rsprox.net nor
rsprox.com has a crossing (searched by object, and on rsprox.com by words and by the tiles players were moved from and
to too); each row says where its landing, animation and ticks come from.

- **Ways out that stranded the player**: Entrana Dungeon's Magic door (2407, to the Wilderness at
  3250,3772), the Ancient Cavern's Aged logs (25216), the Iorwerth Dungeon's Steps (36691), the Chasm of
  Fire's Rope (30234), two of the Ice Troll Caves' three Cave openings (21597, 21599), Trollweiss
  Mountain's Tunnels (5011, 5013), the Lizardman Temple's Strange hole (34422), and ladders and stairs under
  Yanille (15657), Sophanem (20356, 20357), the Ice Queen's Lair (17385) and the Abandoned Mine (4968).
- **The Ardougne Sewers' ladder** (17385 at 2632,9694), added on 2026-12-29, led nowhere while the manhole above it was
  closed: Ladders looks for something to climb down above it, and a closed manhole only has Open. Each side lands on the
  player's own tile 6400 to the south, as Shortest Path has it from the north and as the recorded way down does (rsprox
  1625, revision 226, tick 1668). The planner's corrections took Shortest Path's row out because the ladder did nothing;
  it is back.
- **Areas nobody could walk into**: the Kurask Lair (60202, 60203), Minotaurs' Rest Cave (60173, 60174),
  Sunbleak Cave (60129, 60144), and the cave between the Wrath Altar's island and the Myths' Guild (31606,
  31807). The Wiki pins both ends; the landings are the walkable tiles in front of them.
- **Molch**: all four Lizard dwellings lead into the Lizardman Temple (Wiki), and the Strange hole in it (34422) out
  onto the step pyramid at 1292,3676. 34402 (rsprox 3276), 34404 and 34422 (rsprox.com, rev 243,
  9405d6837b8244138374f753124a1f84@7296-7441) are captured; 34403 and 34405 land under themselves as the captured two
  do. Each opens a message box with its sound as the screen fades out. Live closes that box as it moves the player and
  shows a second one with the fade back in ("You land in a puddle. There is no way back.", "After many twists and
  turns, you find your way out of the temple."); a row has one box, so that second one is missing.
- **The Grand Tree**: the Trapdoor (2446) down to the mine and the Roots (2451) in it ask for The Grand
  Tree's completion (Wiki). The refusals are TSPS's wording, and the two ticks the roots take are TSPS's.
- **The Death Altar's back way**: the Cave (9974) in the dwarves' camp and the Tunnel (9977) at the altar.
  9974 is a multiloc on `mourning_light_door_1_c_first_time` (varbit 1330), which nothing set; Mourning's End
  Part II sets it once the player has been through the altar's light door, and keeps that in the save. The map
  has the Cave twice: in the camp (2311, 9792) and in Song of the Elves' copy of it (2439, 6080).
- **Other**: Ver Sinhaza's castle doors (32659, 32660; rsprox 395 and 396), Dorgesh-Kaan's Agility ladder
  up (22600, which stopped on an empty floor), the Observatory's Stairs down (25434), the Stalker Den's
  Caves (57273, 57274) and the Tower of Voices' and Grand Library's Teleport Platforms (36614, 36615).

Three more have their own handlers: Ungael's boat back (31989, `ferries.json`), the way out of Dragon Slayer
II's laboratory (32047, `DragonSlayerII.Quest.js`) and the Wrath Altar's portal (34759,
`Runecrafting.plugin.js`). The Stranglewood's rowboats (48720, 49491) run after Desert Treasure II too; the way in
after the quest is captured (rsprox 3285 t18197-18205, 3344 t103-118).

## Wizards' Guild portals

The Wizards' Guild's top floor has three one-way portals, Enter only, with no return portal at the other end ([Wiki: Wizards' Guild](https://oldschool.runescape.wiki/w/Wizards%27_Guild)). Getting in needs 66 Magic, so the portals check nothing more.

- **Sorcerer's Tower Portal** (`thormacportal`, 2158, west wall, 2585,3087,2): user's rsprox recording local 1001616 (rev 241), ticks 362-364. On the tick after arriving: "You enter the magic portal..." and "You teleport to the Sorcerer's Tower." (spam), then the teleport to 2703,3406,0, with no animation, sound or fade.
- **Wizards' Tower Portal** (`wiztowerportal`, 2156) to 3109,3159 and **Dark Wizards' Tower Portal** (`darkwizportal`, 2157) to 2907,3333: not captured. The landings are the agent's `transports.json`; the tick and the two lines are the recorded portal's, with their own tower's name.

## Waterbirth Island cave warning

The rock cave entrance on Waterbirth Island (`dagannoth_caveentrance_rock`, 8929, at 2519,3738)
shows warning screen 1 (`cws_warning_1`, interface 574) before going in, as rsprox captures 86, 91
and 1768 and the user's recordings 1000243, 1000267, 1000283, 1000319, 1000332, 1000368 and 1000475
(rev 227) show in all 17 attempts:

- **Enter** opens 574 on the tick after arriving (the handler's tick), counting varbit
  `cws_warning_1` (3851) up one (0->1, 1->2, 2->3 in the captures). Nothing moves while it is open.
- **Yes** (574:17) closes it and lands the player on 2442,10146 on the click's own tick (91 and
  1000243; 86 lands a tick later).
- Once turned off (7, by the screen's checkbox or the Doomsayer), Enter goes straight in on the
  entry's own tick, as before.

It is an entry's `warningScreen`: the warning's number, shown through WarningScreens
(`warning-screen:show`), which keeps the count, the checkbox and the Doomsayer's toggle. With that
plugin off the player goes straight in. The ice cave entrance (8930) shows no warning (1057, 2950).

Wiki (Doomsayer) calls warning 1 "Dagannoth Kings' Ladder", triggered by "Entering the Kings'
lair"; every capture of screen 574 follows this entrance, and none follows the Kings' ladder
(`dagannoth_ladder_base_ext2`), so the recordings decide where it shows. All the captures are from
Leagues V worlds.

## Jormungand's Prison

The Fremennik Exiles answered every click on the Island of Stone's cave (37433) and did nothing from the Jormungand's
death on, though the prison stays open ([Wiki](https://oldschool.runescape.wiki/w/Jormungand%27s_Prison?oldid=15271568)).
The quest now takes the click only until then. The cave, the exit steps (37411) and the inner steps (37417) have rows
added by hand, with a `source` on each. The way in is recording 1862's (revision 227, a Leagues world), of a player who
has finished the quest: the fade out two ticks after arriving, the landing on the fourth and the fade back in on the
fifth. No recording clicks either pair of steps, so their landings are the agent `transports.json`'s and their timing is
ours: one tick for the exit, and two for the inner steps, as nearly every two-way row takes (in one, a double click can
lead straight back). An old save left at Brundt's talk finds him inside.

## Araxxor's web tunnels

The tunnel into Araxxor's lair (54161) and the one out (54274) are loc teleports, not crawls:
captured (rev 237), the player crawls (844) with sound 2454 as the screen fades out, the minimap
goes off a tick later, the teleport comes two ticks after the crawl, and the screen fades back
in a tick after it. The way in also shows "You crawl through the webbed tunnel." The lair is the
player's own instance, so the move out leaves it; the fade back in still plays after that.

The outer tunnels' reverse directions (54272, 54273) crawl with 844 and sound 2454 as captured
(rev 224 and 237), the east link's reverse (54272 at 3693, 9836) among them (224/1452); 54271
long-crawls (2796) on all three of its links.

Not done: the tunnel's toggle-able "Are you sure you wish to enter?" question (Yes. / Yes, and
don't ask again. / No.), whose setting isn't known; the sound's two loops and delay.

## Troll Stronghold roof ladder

The sync leaves out a loc tsps already moves to the right tile, so it never carries the messages of
one. The Troll ladder pair between the Stronghold (2831,10077,2) and its roof (2831,3677,0) is
added by hand from RSProx 233/739, with a `source` on each entry:

- **Climb-up** (18834, tick 2381): `human_reachforladder` (828) two ticks after arriving, then on
  tick 3 the spam line "You clamber onto the windswept roof of the Troll Stronghold." and the move
  to 2831,3676,0. Ladders landed there already, with no message.
- **Climb-down** (18833, tick 2397): the game message "You clamber back inside the Troll
  Stronghold." with the move, a tick after arriving.

Neither attempt was refused; the captures don't show whether the roof needs My Arm's Big Adventure,
so neither entry has a gate.

## Fremennik Slayer Dungeon exit

The dungeon's [Tunnel](https://oldschool.runescape.wiki/w/Tunnel_(Fremennik_Slayer_Dungeon))
(`slayer_dungeon_exit`, 2141, 2x3 tiles at 2809,10001) had no handler, so Enter did nothing and there
was no way out on foot. The Wiki says it leaves the dungeon at its entrance. The way in, the Cave
Entrance (`slayer_dungeon_entrance`, 2123, 2x3 tiles at 2797,3614), is captured: the player stands on
2796,3615 west of it and lands on 2808,10002, west of the Tunnel, one tick after arriving, with no
animation, sound or fade.

The way out isn't captured: none of the recordings in the dungeon leaves through the Tunnel. The Tunnel lands on
2796,3615, the tile the agent `transports.json` gives and the one captured players stood on to enter,
and it takes the entrance's one-tick move with nothing played (ours).

## Crossings with no recording of their own

Added by hand on 2026-12-23, with a `source` on each row. Ladders asked "Which way would you like to climb?" for the
stairs and ropes and then found nothing on the map either way; the tower's ladder did nothing. Every landing is the agent
`transports.json`'s:

- **Tarn's Lair:** the stairs 17098 at 3144,4548, 3158,4556 and 3184,4556 and 18973 at 3141,4554. The same stairs are
  recorded elsewhere in the lair and land four tiles on, a floor down, as these do; the sound (775) and ticks are theirs.
- **Stalker Den:** the ropes 57275 and 57276, each from either side. The two ticks are ours, as nearly
  every two-way row takes (in one, a double click can lead straight back).
- **Ranging Guild:** the tower ladder 11661, past the middle floor to plane 2, and its ladder down (11662), back to the
  ground. Ladders left the player going down on the middle floor, whose ladder only climbs up. They play the ordinary
  ladder's climbs (828 and 827) and ticks.

The steps between the Great Conch and the Coral Nurseries (#10094), added on 2026-12-24, asked the same question and went
nowhere:

- **Down** (57904 at 3272,2463) lands on 3288,8868,1 and **up** (57903 at 3284,8868,1) on 3271,2463, after two ticks. The
  landings and ticks are the [shortest-path plugin](https://github.com/Skretzo/shortest-path)'s (`transports.tsv`, "Coral
  Nurseries"): no recording on rsprox.net or rsprox.com has the steps, and the agent's `transports.json` doesn't either.
- **No animation, sound or fade:** no source has one.
- Only the way down has a gate (Gates above). What is down there is in
  [farming.md](farming.md#the-coral-nurseries).

Three more, added on 2026-12-25, stand where every player who has done the quest comes through:

- **Lithkren's dungeon, the southern copy:** Dragon Slayer II leaves the player in the copy 59 tiles south of the one the
  recordings climb in (717, revision 231, and 1521, revision 224, both normal world 367; 572 and 1849, revision 227, Leagues
  V). Its middle stairs (32113 at 3549,10410) and the stairs out to the island (32112 at 3549,10385) take the northern copy's
  landings and ticks.
- **Duke Sucellus' asylum:** the stairs 49101 lead out to the heavy door in Ghorrock Dungeon, to 2927,10353. No recording climbs
  them. After Desert Treasure II that door leads straight to these stairs (rsprox 91, 1751 and 1827, revision 227, Leagues V;
  3285, revision 234, a Grid Master world) and the prison in between stays shut
  ([Wiki](https://oldschool.runescape.wiki/w/Ghorrock_Prison)). The tick and fade are the way in's (49100).

## Jatizso's wall towers

Jatizso's five wall towers each have a ladder (`frisd_izso_ladder_bottom`, 21395, Climb-up) on
planes 0 and 1 and its top (`frisd_izso_ladder_top`, 21396, Climb-down) on plane 2. Only the tower at
2373,3800 is captured: its ladder goes from plane 0 to plane 2 and back, past the middle floor, with
`human_reachforladder` (828) both ways. The other four (2388,3793; 2388,3804; 2410,3823; 2421,3823)
were left to Ladders. Going up, it found no top on plane 1 and its fallback took the player to plane 1;
going down, it landed them on plane 1 beside a ladder that only climbs up, so they had to teleport out.

They now have entries of their own, added by hand with a `source` on each. Each copies the captured
tower's animation and ticks, and lands on the tile in front of the ladder (west of the first two,
north of the other two), as the captured tower does and as the agent `transports.json` gives both
ways. rsprox's LOC search finds 21395 and 21396 only in recordings 3027 and 1858, and the sync took
no entry for these four from either, so none of them is captured.

## Miscellania and Etceteria dungeon

Royal Trouble answered the dungeon's crevices during the quest only, and the hole in Etceteria (15203) had no code, so
from the quest's completion on neither end led in, though the dungeon stays open
([Wiki](https://oldschool.runescape.wiki/w/Miscellania_and_Etceteria_dungeon?oldid=15395716)). The crevices
(15186, 15187, 15194, 15195) and the tunnel (15188, 15189) are the quest's in every state, so their rows are not used:
the quest plays the animations and the squeeze_out sound (2490) a row has no field for, and asks for the Agility level on
the ways in. The Giant Sea Snake's crevice (15196) is the quest's too, and shut once the quest is done. The rope up from the snake's lair (15193) is the quest's in every state, so its row is not used: from
the snake's death on, completion included, it climbs with "You climb up the rope." and seq 828 to 2620,3864, as
recording 91 does at t21900.

The hole opens with the quest's end (`royal_misc`, varbit 2141, at 130). The cache shows it from the snake's death on
(120); until the quest is done, clicking it brings the guard's "You can't go down there."
([Wiki](https://oldschool.runescape.wiki/w/Hole_(Etceteria)?oldid=14728822)).

Recording 91 (revision 227, a Leagues world) shows the way in from Miscellania as far as the exit by the rope (15193). It
shows none of the ways out nor the climb down the hole, so those landings are the agent `transports.json`'s, played as
the captured other side of each. Each row says so in its `source`.

## Castle Drakan's gates and front door

Once The Blood Moon Rises is done, Castle Drakan stays open ([Wiki](https://oldschool.runescape.wiki/w/Castle_Drakan)),
but nothing answered its gates in Darkmeyer (39312) or its front door (61211), so the castle and Vampyrium could only be
reached and left by teleport. Both now play recording 4269 (revision 239, ticks 60 and 91), of a player who had finished
the quest. During the quest the gates lead elsewhere (4288, tick 30453: 2849, 7391); that is not part of these entries.

The portal back from Vampyrium's courtyard (61223) is the quest's, next to the way in. No recording has a click on it:
the landing is Shortest Path's and the effects are the way in's.
