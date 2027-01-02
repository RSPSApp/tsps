# Dormant NPCs and aggression tolerance

`server/plugins/npcs/DormantNpcs.plugin.js`, with data in `server/data/definitions/dormant-npcs.json`: NPCs that lie dormant until woken, rise as their awake form, fight, and sink back after resting. Each family in the data has its dormant and awake ids, its rise and sink animations (with their lengths in ticks), and what wakes it:
- `approach`: the disguised crabs below, woken by a player stepping next to them, and the rock lobsters, which creep up to one;
- `attacked`: wyrms and wyrmlings, superior Shadow Wyrms included, woken when a player attacks them; they never attack while dormant ([wyrms.md](wyrms.md));
- `picked`: Zanaris' zygomites and the Ancient Zygomites, woken when a player picks their Fungi (below).

Anything still rising can't attack (a `canAttack` check). Before this, the plugin only handled crabs (`DisguisedCrabs`); the persisted rock-crab kill count keeps its old name, `disguised-crabs:rock-crab-kills`.

## Crabs

It replaces the old rock-crab-only plugin.

| Disguise (spawns as) | Crab | Ids (cache) |
| --- | --- | --- |
| Rocks | Rock Crab | 101→100, 103→102 |
| Boulder | Giant Rock Crab | 2262→2261, 5941→5940 |
| Sandy rocks | Sand Crab | 5936→5935, 7207→7206 |
| Fossil Rock | Ammonite Crab | 7800→7799 |
| Swampy log | Swamp Crab | 8299→8297 |
| Sandy Boulder | King Sand Crab | 7267→7266 |
| Ice block | Frost Crab | 13790→13789, 13792→13791 |

The Ruins of Tapoyauik's Frost Crabs: cache ids 13790/13792 are the hidden Ice blocks and 13789/13791 the awake small and large Frost Crabs. Their model is the horror crab skeleton (`walkanim=horror_crab_walk`, `readyanim=horror_crab_*`). Unlike the other crabs they rise with no sequence and take their first step the tick after the transform (rsprox 226/01695 tick 4400, first step on 4401), so `revealAnim` is null and `revealTicks` is 2, which lets it attack the tick after the transform (the count includes the transform tick).

**Waking.** A player who steps next to a disguise wakes it, unless the crab has become tolerant of them: per the Wiki, crabs can only be fought while they're aggressive.
Diagonal counts as next to. Ammonite, Giant Rock and King Sand Crabs are 2x2: any of their tiles counts, so a player
north or east of one wakes it too (rsprox.com `df15d3caf24548d79667eb169be46905`, revision 243: Giant Rock Crabs woken from the east at t2345 and t2352).
1. Every crab beside the player rises (seq 1316; none for frost crabs) as its crab form.
2. It takes that form's hitpoints, so a giant rock crab has 180, not its Boulder's 10.
3. It stands still while it rises: 1316 lasts 74 client cycles, so 3 ticks (frost crabs: attack the tick after).
4. Then it attacks. Whether each crab may attack (single-way or multi) is the normal combat rules' call.

**Coastal multicombat.** The shipped `world.json` covers Rellekka's rock-crab
coast and the Hosidius/Crabclaw Isle sand-crab coast with surface-only
`multi-combat` tags. Their edges use the live-game measurements in
[Multi-Lines at 694b258744a4dcb2c9d19b18a7aae38875eb9113](https://github.com/tsbreuer/Multi-Lines/blob/694b258744a4dcb2c9d19b18a7aae38875eb9113/src/main/java/com/tsbreuer/multilines/MultiLinesData.json),
whose [author describes mapping non-Wilderness zones](https://github.com/tsbreuer/Multi-Lines/blob/694b258744a4dcb2c9d19b18a7aae38875eb9113/README.md).
Java rectangles exclude their maximum edges; world-zone maxima are inclusive.
The converted rectangles preserve exactly the source's 22,253 tiles and cover
all 34 Rellekka and 125 Hosidius/island crab spawns in this checkout.

These are community measurements, not a replayed native boundary capture.
Other crab locations and explicit custom world-zone lists retain their existing
configuration. In particular, the Wiki identifies Outer Fortis sand crabs as
[single-combat and non-aggressive](https://oldschool.runescape.wiki/w/Sand_Crab).

**Going back** (every crab; not the rock lobsters, `rests: false`). 320 ticks after it woke (`crabAwakeTicks`), a crab jumps to
where it lay and is scenery again, healed, with no sink animation, even in the middle of a fight, which is over. On the next tick
it wakes for anyone beside it, whatever their level, unless it has become tolerant of them. Until then, one that has lost its
player and isn't flagged aggressive (sand crabs) ignores them, even beside it.

From sand crabs on Crabclaw Isle, in multi-combat, on normal worlds at revision 243. All 54 jumps whose wake was also recorded came
at 320 ticks, 19 of them in a fight; 13 of 13 crabs with the player beside them rose on the next tick; and 104 of 105 awake crabs
facing nobody walked past the player (the other was due to go back).

| Recording | Ticks | Shows |
| --- | --- | --- |
| [c5553d7c](https://rsprox.com/recordings/c5553d7c531a44b29d4c052079b6852b/?from=833&to=836#t833) | 833-836 | passes the player, jumps home, wakes, attacks |
| [0bc3f0c4](https://rsprox.com/recordings/0bc3f0c4e7c74019b82bf0ee87fa653b/?from=791&to=798#t791) | 791-798 | ignores a level 88 |
| [89f8250c](https://rsprox.com/recordings/89f8250ccdc54a70b111ed53041c1216/?from=1365&to=1369#t1365) | 1365-1369 | ignores a level 91 |
| [304969d7](https://rsprox.com/recordings/304969d798b64181a81cbe29648407f2/?from=441&to=453#t441) | 441-453 | ignores a level 92 |

Ours: the other crabs follow the sand crabs, which are the only ones measured; an awake crab that has lost its player stands
or walks home rather than strolling about; and in single-way combat, where no recording was found, a crab that was refused the
fight waits for its time to be up.

**Resting** (wyrms and zygomites):
1. Out of combat for 20 ticks, it walks back to where it lay.
2. Back home, or after 10 more ticks, it sinks (a wyrm's 8269; a zygomite has no animation).
3. When the sink is over (1 tick, 2 for wyrms), it's dormant again, healed.

The 20 ticks aren't documented anywhere: they're an estimate, kept in the data file.

**Animations, from the cache:** every crab is built on one skeleton (frame groups 8286–8291).
- 1312/1313 attack and defend.
- 1314 is the death animation.
- 1316 is 1314's frames reversed.

**Where it runs.** Crabs lie on coasts all over the map, so the plugin doesn't hook every player's tick:
- At startup it collects the 64×64 map squares from which a player can wake a disguise: its spawn's own, and the next one
  where it lies on the edge.
- It follows players into and out of those squares (`onPlayerMapSquareChange`, plus login).
- One task, each tick, visits only those players and the crabs awake right now.

**Also:**
- **Slayer** matches a task by the npc's current form, so a woken Sand Crab counts for a crabs task, and gives the crab's hitpoints in XP.
- **Diary tasks:** Kourend & Kebos easy "Kill a Sandcrab", and Fremennik easy "Kill 5 Rock crabs" (the kills are counted).

**Not modelled:**
- Crab sounds (no capture).

## Rock lobsters (Waterbirth Island)

The 24 Rocks (5945) near the bottom of the Waterbirth Island Dungeon are 2x2 rock lobsters (5944, level 127). They don't wait for a player to
step next to them. From rsprox.com `df15d3caf24548d79667eb169be46905` (revision 243, a normal world, t1944-t2260, 22 wake-ups):

1. A rock notices a player within 3 tiles of its own place (`noticeRange`), turns to them and steps towards them, a tile a tick, still a
   rock. The range counts from where it lay, however far it has come (all 44 decisions; at t2252 the player was 3 tiles from the rock and 4
   from its place, and it let go), as the Wiki says of every aggression range (Aggressiveness, revision 15373608).
2. On the step that brings it beside where they stood it turns into the lobster, with animation 2861
   (`dagannoth_rock_lobster_spring_up`). One that is beside them already springs up where it is.
3. A player right on top of it doesn't wake it: it takes a step aside first (t1948, t2023, t2048).
4. Its first blow is a tick later.
5. When the player is more than 3 tiles from there it looks away, stands for a tick, and goes back.
6. Once awake it stays awake (`rests: false`): 18 lobsters seen again after up to 300 ticks were all still lobsters, up to 20 tiles from their
   places. One strolled 16 tiles (t2113-t2155, `wanderRadius`).
7. It follows a player up to 23 tiles from its place and lets go at 24, at 25 at the latest (t1969, t1980, t2050, t2213): the Wiki's max range plus its reach of 1,
   so `maxRange` 22.

The test replays all 30 recorded steps.

Ours: a rock that has lost its player walks straight home. An awake lobster that lets go turns back at once, and strolls again once it is
within 16 tiles of its place. On live two of the three recorded rocks first went on for a few tiles, and awake ones that let go strolled on,
away from home too (t1970-t1989). It stays awake until it is killed, and comes back as a rock.

## Zygomites (Zanaris)

Zanaris spawns only the caps, as live does: placeholders that show a "Fungi" with Pick (cache transforms, varp 1306) and stand still (`wanderRadius` 0). The combat forms aren't spawned; a cap turns into one in place.

| Cap (spawns as) | Shows as | Zygomite | Where |
| --- | --- | --- | --- |
| 536 | 533 (no-op form 535) | 537, level 74 | south patch, (2412-2419, 4467-4475) |
| 1023 | 538 (no-op form 637) | 1024, level 86 | north patch, (2412-2421, 4370-4377) |

**Picking** (rsprox captures: a rev 243 recording of the north patch; tick 0 is the player's arrival next to the cap):
1. Tick 1: the player plays `human_fungicide_pick_zygomite` (3335), with sound `pick` (2581).
2. Tick 2: the cap transforms into the zygomite and plays `zygomite_leap_out_npc` (12340), with sound `zygo_grow` (1963). It has the zygomite's hitpoints. Live disables all its options for that tick; here it can't be attacked until it has risen.
3. Tick 4 (12340 lasts 56 client cycles): it has risen. Its options come back, and it turns on the picker and steps towards them (the 2x2 zygomite stands on the 1x1 cap's tile, over the picker).
4. Tick 6: its first attack.

Picking needs no Slayer level: the capture's player had under 57 Slayer and still picked it, then was refused attacking it with "You need a Slayer level of 57 to know how to wound this monster." Other Slayer monsters get the generic line (`plugins/skills/data/slayer-level-messages.json`).

**While fighting**, Pick on another cap gives "You should probably concentrate on the monster you're fighting!" and nothing else. The capture shows it twice, after the arrival step, while the zygomite was attacking the player. Here, "fighting" means `CombatFactory.inCombat`.

**Ours** (not captured, not on the Wiki):
- a second player's Pick on a cap that is already rising does nothing, and a picker who has walked off before the pick's tick doesn't pick. One who leaves between the pick and the rise still gets the zygomite after them;
- a second cap picked before the first zygomite's opening hit isn't refused ("in combat" starts with the fight), so both rise;
- out of combat, a zygomite rests like the other families (20 ticks), walks home, and turns back into its cap with no animation, its fight's damage forgotten. The recording only shows the start: after the player ran off, the zygomite chased them for 3 ticks, stood still for 6, then took two steps (one of them away from its tile) before leaving view. It never shows one turning back. One left on 0 hitpoints without fungicide (Finishers keeps it alive) does the same, healed, and its last-legs line is said again in its next fight (`dormant-npcs:slept`).

### Their attacks

`server/plugins/npcs/Zygomites.plugin.js`, data in `server/plugins/npcs/data/zygomites.json`; the Ancient Zygomites' too. From 431 attacks on
a player beside them in three rsprox.com recordings, all revision 243 on normal worlds:

| Recording | Zygomites | Ticks | Blows | Spores |
| --- | --- | --- | --- | --- |
| [0f640796](https://rsprox.com/recordings/0f6407961d144893b71c463a2e93497a/?from=6430&to=6440#t6434) | level 86 | 6434-7228 | 82 | 83 |
| [e03768d8](https://rsprox.com/recordings/e03768d8c98049e08c10b6a57633a017/?from=5925&to=5935#t5931) | level 86 | 5931-6721 | 87 | 63 |
| [72d0bbd4](https://rsprox.com/recordings/72d0bbd4ec4a45cb8606077c22ea3690/?from=6950&to=6960#t6954) | level 74 | 6954-7540 | 66 | 50 |

That is 235 blows and 196 spores. The Wiki's Zygomite page says "mostly" headbutts and "occasionally" spores; live recordings come first
here, so it is half and half.

| | Blow | Spores |
| --- | --- | --- |
| When | beside the player, about half the attacks | beside the player, and from further away |
| Animation | `zygomite_attack` 3326 | the same |
| Sounds | `unarmed_punch` 2566 | `zygo_spore_cast_and_fire` 1965; `zygo_spore_impact` 1966 as they land, only if they get through |
| Projectile | none | `slayer_zygomite_spores_spotanim` 576: start 35, end 35 + 5 a tile, heights 92 to 124, progress 64 |
| Hit | the same tick | the next tick, or the one after from five tiles away, counted from its south-west tile |
| Prayer (Wiki) | Protect from Melee | Protect from Missiles |
| Max hit (Wiki): level 74 / 86 / Ancient | 7 / 8 / 9 | 6 / 10 / 10 |

Both roll against Magic defence (Wiki: Magical melee, Magical ranged), and there are four ticks from one attack to the next. An Ancient
Zygomite shooting from four tiles away shows the flight's length and that its hit too is on the next tick
([f3b3009c](https://rsprox.com/recordings/f3b3009c4cee42759b7ed514844d7f58/?from=20640&to=20645#t20642), a normal world); its shot reaches five tiles (Wiki).

**Ours:** the Zanaris zygomites' spores reach as far as the Ancient ones'. In rsprox 86 (a Leagues V world) the Ancient Zygomites don't
animate as they shoot; in the revision 242 recording above one does, and here they all do.

## Ancient Zygomites (Fossil Island and the Stalker Den)

Both places spawn only the caps, 471, which show "Ancient Fungi" (8690) with Pick and stand still: 27 in Fossil Island's Mushroom Forest and nine in the Stalker Den. The Wiki's Ancient Zygomite page says they first appear as fungi in both. A cap turns into the zygomite (7797, level 109) in place.

**Picking** is from Leagues V recordings (rsprox 86, 572 and 1844, rev 227; eight picks on Fossil Island): no normal-world recording shows one. A normal-world recording (3040, rev 231) does show the pair, 471 transformed to 7797 and fighting. Tick 0 is the player's arrival next to the cap:
1. Tick 1: the player plays 3335 with sound 2581, as at Zanaris.
2. Tick 2: the cap, still a cap, plays `zygomite_fade_out` (3329) with spotanim `slayer_ancient_zygomite_jump_out_spotanim_large` (1391) and sound `zygo_grow` (1963): `capRise` in the data.
3. Tick 4: it transforms into the zygomite, facing the picker, with no animation of its own and its options on. It attacks on that same tick in four of the eight picks (`revealTicks` 0).

**Ours:** the refusal while fighting and the rest rules are Zanaris'. No recording shows a cap picked during a fight, or an unkilled Ancient Zygomite turning back.

## Aggression tolerance (core)

`server/src/main/typescript/elvarg/game/entity/impl/npc/AggressionTolerance.ts` follows the Wiki's Tolerance page.

**The regions.** Each player has two 21×21 tolerance regions (10 tiles each way).
- **Ten minutes** (1000 ticks) inside the combined regions makes monsters tolerant: they stop being aggressive towards that player.
- **Leaving both regions,** or changing plane, drops the older region, keeps the newer one, and centres a new region on the tile the player left from. This restarts the ten minutes. The region bookkeeping matches RuneLite's NPC aggression timer.

**Logging out isn't leaving.** The state is the persisted attribute `npc-aggression:tolerance`.

**Exceptions.** Monsters whose definition doesn't build tolerance stay aggressive, as before.

**`::aggro`** (`plugins/npcs/AggressionToggle.plugin.js`) is a cheat with no live equivalent: it toggles the saved attribute `npc-aggression:ignore-tolerance`, and while it's on, monsters stay aggressive after the ten minutes, crabs included (they ask the same `onNpcAggressionTolerance` hook). Administrators can run it; a world opens it to everyone with `"commands:permissions": { "aggro": "NONE" }`.

**Wake range.** The Wiki only says crabs "attack when walked by", which is what stepping next to one does; the range stays at one tile.

Before this, the timer started at login and never reset, so ten minutes after logging in every tolerance-building monster everywhere stopped being aggressive. The old rock crab plugin worked around that by keeping rock crabs aggressive forever. Crabs now follow tolerance like everything else, and walking well away and back resets it.
