# Leviathan evidence ledger

### Owned-boss idle regeneration correction (24 October 2026)

A real `NPC.process()` regression reproduced boss HP 300→390 when an elapsed
idle clock reaches the NPC turn before the scripted fight task. The boss now
receives the existing `combat:no-regen` flag at creation. This replaces the
per-process attack timestamp reset that previously masked regeneration during
continuous processing. The regression preserves HP 300 while the unchanged
stopwatch remains elapsed beyond 24 seconds, proving the policy does not
fabricate an attack. Each new boss gets the flag; generic NPC regeneration
and the encounter's real attack schedule remain unchanged.

This ledger tracks unresolved mechanics explicitly. A passing test against a chosen value does not establish OSRS fidelity. Neither normal nor awakened mode is complete while a required item below remains unresolved. Awakened evidence is in "Awakened recordings" at the end.

## Sources and measurement rules

- Wiki: [boss](https://oldschool.runescape.wiki/w/The_Leviathan), [strategy](https://oldschool.runescape.wiki/w/The_Leviathan/Strategies), [Unconventional](https://oldschool.runescape.wiki/w/Unconventional).
- Original normal video: `mhzvu8217oA`, 13 August 2023. At 6:11–7:07 it describes volley counts 6/8/8/12/12 and intervals 3/2/2/1/1. Its later-stun advice conflicts with current Wiki progression, so do not adopt that advice.
- Original normal video: `9n3C5Z4e3kI`, 27 October 2024, full fight and narration. This is after the 7 February 2024 lightning-delay correction. Captions and original video retrieved; frame analysis in progress.
- Original short normal guide: `1gchIAY7EU4`, 14 August 2023. Earlier than the enrage-transition protection fix; do not use it to reinstate the old bug.
- Available public recordings are Leagues V or Grid Master. Separate NPC packets/layout from modified player stats, loot, masteries and any event-specific respawn changes. Require normal-video corroboration and event-rule checks before using packet timings for ordinary mode. Never copy another private server.
- Revision 241 cache supplies IDs, definitions and collision. `npc-captured-animations.json` confirms observed animation IDs but its aggregate counts do not establish phase timing.

## Exhaustive gap checklist

| Area | Current behavior / unresolved fact | Evidence or next verification |
|---|---|---|
| Normal stats and bonuses | Normal levels and consumed attack/defence bonuses match | Wiki strength22/magic58/ranged26 are unrepresented, unconsumed fields: the NPC definition explicitly leaves slots6/8/15–17 unused and uses maxHit directly. This is not a missing gameplay bonus or a dumper-fix requirement |
| Volley counts | Normal6/8/8/12/10/10/10 | Original2026 complete detached tracks correct the prior fifth12 and extrapolated final two12; see late-volley correction below |
| Volley speed/styles | Seven tiers, Wiki 3/2/2/1/1/1/1 | Retain source-backed tiers; verify transitions at packet boundaries |
| Early projectile flight | Implemented5/5/4/3/3ticks | Original mode-classified packets; normal footage corroborates opening cadence, not every flight offset |
| Late projectile flight | 2 ticks, then 1 (Wiki) | One 2-tick volley is recorded and fits; the 1-tick volley is not among the counted ones |
| Enrage projectile flight | Implemented5ticks | Captures3285/1751 normal900HP actors; special-world mode limitation retained |
| First attack | Implemented4ticks | Captures3285/1751 normal900HP actors |
| Volley roar gap | Retain queued roar one attack interval after final shot; next shot5ticks after roar in firstthree,6in normal one-tick tiers | Capture1751 opening offsets22/27,43/48,64/69; the 2026 ordinary video's same-phase last-to-next 7 ticks corrects later recovery, not exact roar packet time |
| Roar damage | 4 to 7 on every roar (7/13/8/14 hits at 4/5/6/7 in one ordinary-world recording; no 0 to 3) | main-game recordings below; the old zero-inclusive `random(0, 7)` is refuted |
| Roar debris flight | Seven ticks; falling-stay gfx2477–2480 with50client-cycle delay, then permanent rubble47590 with matching rotation | 1,151matched normal900HP landings across306completed fights; eight ordinary quest landings independently agree;84unmatched announcements excluded |
| First-special tell | First roar leaves permanent rocks in the recorded opposite3x3regions; later roars do not repeat the side tell | All306normal first roars leave three rocks; Wiki corroborates E/Wlightning and N/Ssmoke; exact RNG weights, independence and blocked/duplicate selection remain unverified |
| Bite region | Revision241 central water component is77tiles with40adjacent floor tiles, including diagonals; current bite predicate matches all40and rejects every outer wall | Independent blocked-water flood/adjacency regression, original normal arena appearance and Wiki pool-adjacency rule |
| Bite timing and reflection | A 1-in-10 roll at each pool-adjacent attack opportunity in every mode: 34 bites in 354 opportunities across eleven captures (nine public plus two ordinary-world), including 20 before the third roar; no deterministic early limit. Physical pipeline supports recoil/Vengeance. Bite damage lands the tick after its animation and the next attack is four ticks later, enrage included (normal 17/17 splats at +1, 13/13 next attacks at +4; quest 3/3 and 3/3; awakened 4/5 with a +1 player hit and 3/3 with a following attack at +4; two terminal bites have no following attack) | Public recordings 100, 550, 555, 1703, 1750, 1751, 1754, 788 and 3285 plus the first two ordinary-world captures: 34/354 opportunities (9.6%). Awakened attribution excludes simultaneous orb/tornado hits. Exact accuracy/damage distribution and animation-facing sub-ticks remain open |
| Shadow stun | 13 ticks from the reaction (not the Wiki's 15): 692→706 and 1240→1254 on the post-quest boss; the quest's 8472→8488, 8533→8549 too | main-game recordings below (11 stuns); the Wiki duration is refuted, and the quest and normal bosses agree |
| Stun reset damage | A wound hit (rear, or 25% of max HP during the stun) starts a special and the next volley's tier is the number of stuns capped at tier 2 (2x8 with melee) on the ordinary boss; the quest keeps its own tier list | main-game recordings below: 409/992/1645/1870 after one stun (tier 1); 515/1967/2081 after two or three (tier 2) |
| Rear weak spot | Fired 3 or 4 of the eight sectors round from the cast tile; ranged rolls from 65% of the maximum | 40 of 40 main-game shots; see "The wound" below |
| Special reduction | Current integer 2/3 damage | Source describes 33%; verify rounding rather than assume 0.67 |
| Lightning duration | 10285 at +3, 35 loop pulses (10286) at +7 to +41, 10287 at +42, next attack +48 | main-game recordings below: 14 main-game barrages |
| Lightning damage | Beam 18 to 22; an orb on the player's tile a fixed 10 | 27 uncapped beam hits across the three main-game recordings: 18 x5, 19 x5, 20 x9, 21 x3, 22 x5. Four orb hits, all 10, with no beam on the tile (third recording, ticks 564, 577, 669 and 683) |
| Lightning warning/impact | A 35-pulse beam on the 20-direction grid 9+18k: the first beam sits behind the spin bearing (10285 at +3 with delay 30, spin facing the player's tile), each pulse turns one 18-degree step (or holds) from the ground toward the grid direction nearest the player's start-of-tick tile (ties anticlockwise) and sends that facing while the current ground cone is the previous pulse's facing, lit with `vfx_leviathan_360_ground` (2503) at 2xChebyshev distance delays; beam 2493 + 10286 + synth 7050 delay 4; damage lands on the pulse tick for a player standing in it; facing returns to the player as an entity at +43 | 14 main-game barrages: 463/463 pulses and all their tile delays exact, first beam 14/14, ground[t+1]=facing[t] 449/449; 20 recorded cones. Face coordinates are sent in the area's instance coordinate space. The 7 February 2024 low-HP rule keeps the beam a tick earlier below 26 HP |
| Lightning orbs | `dt2_leviathan_bomb01` (2506) from the pool centre (2081,6372) to one of 28 rim tiles, starttime 20/40/60, endtime 120/150/180, angle 3, progress 200, heights 800/0; landing sends `vfx_leviathan_360_lightning` (2504) + area sound 7039 range 3 and deals 10 | Bursts fire on the five spoke ground directions (9/81/153/225/297): 120 of 121 spoke pulses. Sizes are weighted on the first 66 bursts (1 to 13); 14 is extrapolated |
| Smoke boulders | Ten, one a tick at +4 to +13 from `mouthFor` to the player's start tile, `projanim_brain_01` (2472) starttime 0, endtime 60, angle 40, progress 80, heights 600/100; landing sends `leviathan_rubble` 47590 and a packet-only transient sequence containing `invisible_type8_blocking` 26209, `projanim_brain_01_impact_01` (2473), area sounds 3308 and 7035 range 5, and hurts the player there for 0-25 while shoving them off with exactmove angle along the slide. Loc 26209 is not registered alongside the rubble. | main-game recordings below: a tile that already holds rubble gets nothing at all. The angle uses `Direction.angleFromDeltas` (SW 256, N 1024) against live SW 255 and N 1023/1024, a 1/2048 turn difference accepted |
| Smoke blast delay | 10288 at +3; ten throws +4 to +13; `explosion_start` (10290) + boss graphic 2494 + synth 7044 delay 17 at +13; blast at +16: 10287, boss graphic 2505, synth 7045, damage and the eight-octant explosion map graphics 2495-2502; next attack +24 | 18 main-game blasts, 9 of them with a next attack. The blast visuals cover a radius-9 square minus a 45-tile central blob, clipped to the platform, each octant delayed 3x(|dx|+|dy|-2), none on the tiles rubble shelters |
| Smoke damage | Normal 51 to 60; awakened 0 to 75 and quest 0 to 41, whose minimum is unmeasured | 11 of 11 hits that left the player alive: 57 in the first main-game recording and 51, 52, 54, 55, 56, 57, 59, 60, 60, 60 in the third. The one other hit, 17, killed a player with 17 hitpoints left. A roll from 0 would put all 11 at 51 or more about twice in a billion |
| Smoke cover | Any rubble on the line of sight from the pool's centre out to the tile, whenever it fell | 5,562 of 5,562 tiles in 18 main-game blasts, and all 18 players (6 covered, 12 hit). See "Smoke cover" below |
| Enrage entry | 20%=180HP; the crossing hit roars (10282 + 7043 + shake + rocks); pathfinder telegraphed with 2298 at the spawn corner and spawned 3 ticks later with the "focuses on you" line (sent once per enrage, @mes_hl_mag@); first orb 5 ticks after the roar, 2-tick cadence; debris 8 ticks after the roar then every 10, without interrupting orbs | main-game recordings below (4 enrages). In enrage the right prayer outside the aura lets a share through (chips 1-5, ~1/4 of the roll) |
| Pathfinder layout | Size3 origins NW2074,6377; NE2086,6377; SE2086,6365; symmetric SW2074,6365. Only a blocked centre selects another corner |19normal900HP packet cases overlap adjacent rubble; original Wiki Talk2025normal test confirms centre-only selection; aura follows actual NPC origin+1 |
| Pathfinder movement | Ordinary cardinal walk step each tick after3tick initial delay, through debris | Quest capture1703 ordinary world independently confirms east/south/first-west and rubble overlap; full normal lap still needed |
| Pathfinder activation/glow | Registration gates effects; actual-position aura refreshes native player tint for30client cycles; spawn animation10296 | 1,039normal and23ordinary quest tint packets agree on HSL9/7/70,weight70; native encoder and movement/expiry regressions pass |
| Arena and tails | Five native7x7tail actors now persist for the island session, with recorded facing and bite animations; all footprints fit copied8x8chunks | Ordinary quest1703 and normal captures1751/3285 agree; native visibility regression covers arrival/four corners and radius restoration; stun/tail presentation still needs evidence |
| Attack animation cycle | Startup/single/loop sequence and matching startup/loop orb launch graphics implemented | 4,154normal startup spotanims; ordinary quest46startup/14loop spotanims independently corroborate both variants; special loops still require review |
| Normal respawn | Thirty ticks after real death/reward event, replacing fifty | Ordinary2024footage loot6:28.6→spawn6:46.8; lethal is earlier6:25.8. Real NPC death/reward regression checks29/30tick boundary |
| Timer/PB start/end | Constructor-to-lethal timer | Original boss timer messages/varps relative to attack/spawn/loot packets |
| Entry/exit presentation | Instant boat/handhold/stone travel | Actual movement/animation/fade/varp sequence, valid action/escape routes |
| Guardian and scoreboard | Guardian route and native normal scoreboard implemented; personal KC/PB retained, new death/world totals marked recorded | Revision241 interface831/loc49475 transforms; original Wiki screenshot; shared DT2 access unlock is integrated separately |
| Cannon/poison/thralls | Cannon setup already refused in the private arena; normal thralls are allowed with owner credit, but generic task uses fixed max damage instead of its published roll. Generic venom-to-poison mismatch assigned to root | Root owns canonical status parser/regen/runtime correction; generic thrall damage/cooldown/duration findings handed off separately, not masked by a boss override |
| Unconventional CA | Implemented | Real HP transitions and launch-time ammunition; see below; shadow/thralls permitted and wooden blowpipe exceptions enforced |
| Other normal CAs | Counts/perfect/stun hooks present; speed tasks latch Slayer eligibility before death | Real final-task completion in either death-listener order cannot award speed tasks; mid-fight cancellation stays ineligible. Remaining timer/order boundaries need ordinary evidence |
| Normal loot exclusivity | Canonical current rows roll independently | ROOT OWNS shared DT2 loot correction; no duplicate engine/generated patches here |
| Vestige progression | Missing shared three-roll state | ROOT OWNS: invisible 1/256 progression, first gold ring, second two rings, third vestige/reset |
| Tablet/quartz progression | Missing shared once-only/pity state | ROOT OWNS: scarred tablet once with unpublished pity; quartz 1/200 to1/50 at300KC before first, then1/200 |

## Findings by subject

### Unconventional

Implemented using launch-time resolved ammunition and a generic current-level-change event. The original Wiki task page (checked 24 October 2026) establishes the HP ceiling, mithril ammunition, allowed shadow stuns/thralls, loaded toxic blowpipe darts and the three wooden blowpipe exceptions. The core event captures transient healing above25 even when damage restores25 in the same tick; lethal completion freezes grading before post-fight regeneration. Focused checks exercise real Player, PendingHit and HitQueue paths, loaded dart resolution, wrong/zero-damage shots, shadow spells, next-fight reset and the documented exception.

### Original packet corpus

Decoder pinned to original RSProx source `d997d071bc2783664d1658a80f4d1f881b355119`, runtime1.0.5, helperSHA256 `e55de54f1ac6564e626f799de0cdffdd5492c3b4cafd924b8b290ad6adc6b2db`. Eight Leviathan recordings (3285,788,550,555,1751,1754,1750,100) contain306 completed fights whose observed damage sums to900, separately from2700HP and incomplete fights. These classify normal boss mode independently of player combat multipliers; they do not alone establish ordinary-world applicability. All quantities/timings below are pending normal-video corroboration where noted.

Capture3285 first normal actor, spawn17356/death17416/despawn17422: SW2078,6369; six shots17360/63/66/69/72/75; projectile start30/end150clientcycles (5ticks impact), height550/100, angle30, progress124, sourceIndex0. Sequence10278 on launch,10281one tick later. Roar17378; next volley17383. Initial roar's permanent player/south/north rocks arrive17385. Enrage roar17404, pathfinder17407 atbase2086,6377 because NW is obstructed; movement begins17410 then everytick. This boss has exactly900 observed damage, while the last actor in the same recording has2700 and an explicit1157combatlevel. Do not conflate them.

### Orb geometry

An orb leaves the mouth, two tiles from the centre toward whichever side of the 7x7 body the player stands beyond. Projectile fields: start 30, end 30 cycles per tick of flight, height 550 to 100, angle 30, progress 124, no source actor (3285 and 1751).

### Published pathfinder reconciliation and independent verification

Merged published pathfinder commit `6ce88e831`, preserving its ordinary walk packets, actual-position aura and then-provisional tornado behavior alongside the opening/enrage/projectile changes. Ordinary-world **quest** recording[1703](https://rsprox.net/download/1703) independently shows pathfinder spawn8572 at2074,6377, first east step8575,12east steps through8586,12south steps through8598 and a west step8599. Rubble47590 at2082,6379, added8394, remains present during footprint overlap8580–8582. This is geometry/cadence evidence, not an ordinary post-quest balance sample.

Fresh immutable decoder outputs for1703 and3285 use helperSHA256 `7ca21602b38f3a2a8210cd7746c6e9671f5f10a166a618e08e7562e0481d2af7`; earlier measurements above retain their original helper provenance. Public archive[search](https://rsprox.net/database) was rechecked24October2026.

### Recorded roar rubble, native tails, aura tint and launch graphics

The same eight public recordings contain306completed900HP fights,658roars and1,235falling-stay announcements. Matching each announcement to a same-coordinate rubble47590 addition within nine ticks yields1,151matches, **all at+7ticks**. The other84announcements have no matched addition in that window and do not contribute to the timing conclusion. Ordinary-world quest1703 independently gives eight matches at+7. Examples: normal3285 roar17378→rubble17385; normal1751 roar13981→rubble13988; ordinary quest1703 roar8387→rubble8394. These observations replace the incorrect reuse of smoke's two-tick flight.

Measurement provenance: immutable helper7ca21602b38f outputs were used for1703/3285/1751; the other six recordings retain the earlier e55de54f1ac6 export provenance recorded above. No shared decoder or old output was modified. The quest observations corroborate native presentation/timing and do not establish post-quest stats or balance.

Roar packets use cache-named `spotanim_brain_01_falling_stay_01` through `_04` (2477–2480), delay50client cycles, with rubble rotations0–3 matching the graphic variant. The animation contains its landing effect; the old extra smoke impact2505 is removed from this path. Every one of the306normal first roars produces three permanent rocks: the player target and two opposite side tells. The current [Wiki strategy](https://oldschool.runescape.wiki/w/The_Leviathan/Strategies), re-fetched24October2026, independently identifies east/west as lightning and north/south as smoke. All nine tiles in each observed side region occur in the corpus: W2072–2074/6371–6373; E2088–2090/6371–6373; S2081–2083/6364–6366; N2080–2082/6378–6380. The implementation samples those observed rectangles and four orientations uniformly as an explicit bounded choice. **The samples do not prove uniform weighting, independent draws, collision rerolls, duplicate handling or the exact first-tell rule when a special precedes the first completed volley.** Random ambient falling-break density remains unimplemented. No special-world damage sample was used to establish damage bounds.

The five tail actors appear before the boss, persist between kills and use the same origins/facing in ordinary quest1703 tick8357 and normal-mode island visits in1751 tick12491 and3285 tick17321. They are12216 at2053,6355 facingNE,12217 at2079,6346 facingN,12216 at2075,6393 facingS,12216 at2095,6357 facingNW and12218 at2096,6389 facingSW. Native angles are1280/1024/0/768/256 respectively. Quest1703 boss bites8524/8550/8582 coincide with tail sequences10301/10302/10303, selected by tail type;1751 supplies the same pairing. The revision241 cache confirms all three types are non-attackable, non-aggressive and size7. Session ownership preserves them across fight replacement and removes them on exit. The copied map now starts at source chunk256 with width8, so even the western tail's origin and all five full footprints fit. A temporary NPC view radius40 covers the furthest tail origins across the arena, uses an existing wider radius when applicable and restores the prior value on exit. An actual `World.updateLocalNpcs` regression failed with zero visible tails before this change and passes with all five from the arrival and four arena corners.

The player glow is a native **tint**, not the unused `leviathan_buff_spawn` graphic. There are1,039matching tint packets within the306normal fights and23in ordinary quest1703: start0/end30client cycles, hue9, saturation7, lightness70, weight70. Five unrelated480cycle tints in the special-world fights are excluded. For example, quest1703 refreshes the glow8576–8586 and8588–8599, and normal3285 refreshes17492–17496. The plugin uses the existing generic `Mobile.tint` API while the registered pathfinder's actual position contains the player; queued movement cannot advance the glow early. Leaving or stopping ends refreshes, allowing the thirty-cycle override to expire. Tests exercise the real native player-update encoder, including the exact eight tint bytes; there are no client edits.

Normal startup sequences10278 have4,154paired launch spotanims2484–2486 in this corpus. Ordinary quest1703 supplies46startup pairs and14consecutive one-tick loop pairs10279/2481–2483. The plugin now selects the matching `_02` startup graphic and `_01` looping graphic instead of always sending the loop variant. These are observed packet IDs resolved through cache gameval names, not default-animation guesses.

### Respawn

From the full fight in the [2024 guide](https://www.youtube.com/watch?v=9n3C5Z4e3kI), a normal 900-hitpoint kill.

- Respawn: in the continuous ending of the2024fight, lethal damage occurs around6:25.8, the body disappears and loot appears around6:28.6, and the next spawn begins around6:46.8. The observed18.2second loot-to-spawn gap supports30game ticks with frame uncertainty, replacing50ticks after the death/reward event. The real death pipeline regression waits for that event, confirms no replacement at29ticks and confirms the new900HP boss at30. Lethal damage remains the timer/PB freeze point; this footage does not independently establish the timer's start boundary.

### Smoke cover

The blast draws a graphic (2495 to 2502) on every tile it reaches and none on a sheltered one, so each blast shows its whole pattern: 309 tiles, 676 of them sheltered over the 18 main-game blasts. Rules against all 5,562 tiles:

| Rule, from the pool's centre | Tiles wrong |
|---|---|
| Line of sight, walked out to the tile | 0 |
| The same line, walked in from the tile | 213 |
| Every tile the straight line touches | 118 |
| A one-tile-wide (Bresenham) line | 190 |
| Line of sight, only this attack's boulders (the Wiki's rule) | 147, in 7 blasts |

Line of sight from the nearest tile of the boss's body is wrong too (83 for its middle 3x3, more for larger ones). The walk goes a tile at a time along the longer side, keeps the other side in 65536ths of a tile, and counts both tiles where it changes row. Rubble on the tile itself doesn't shelter it.

The [Wiki quest guide](https://oldschool.runescape.wiki/w/Desert_Treasure_II_-_The_Fallen_Empire#Laying-off_the_Leviathan) and the [strategies page](https://oldschool.runescape.wiki/w/The_Leviathan/Strategies) say only the attack's own boulders shelter. The recordings disagree.

| Recording | Blast ticks | Player |
|---|---|---|
| First | 401, 984 | covered, no hit |
| First | 1295, 1959 | open, hit (17 with 17 hitpoints left; 57) |
| Second | 415, 1159 | covered, no hit; at 415 by older rubble alone |
| Third | 205, 1158 | covered, no hit |
| Third | 81, 276, 331, 612, 725, 782, 900, 969, 1027, 1254 | open, hit (54, 60, 51, 56, 60, 52, 59, 57, 55, 60) |

The player's tile is the one they start the tick on. All 18 blasts are in `server/tests/fixtures/leviathan-smoke-blasts.json`.

### The wound

40 shots were fired at the stunned boss in the 35 main-game stuns: 33 hit the wound (14 or more, with its message) and 7 the front (0 to 4).

| Sectors from the cast to the shot | Wound | Front |
|---|---|---|
| 1 | 0 | 1 |
| 2 | 0 | 6 |
| 3 | 15 | 0 |
| 4 | 18 | 0 |

- No angle separates them: 107 degrees round hit the wound and 135 did not.
- The shot counts from where it is fired. Four shots fired from 2 sectors away landed with the player 3 away, and all four were capped.
- The stun counts from the cast, 2 ticks before its message in 35 of 35. One stun tells it from the message tick: third recording, 526.
- A shot fired 12 ticks after the message landed on the 15th, a tick after the boss should have woken. It hadn't attacked, and the wound counted (second recording, 469).
- Of the 27 wound hits whose maximum is known (42, 32 and 21, from their maximum-hit splats), one is at 65% of it. Raising lower rolls to 65% would put about 17 there. The better of two rolls from 65% fits somewhat better than one (log-likelihood -69.4 against -71.3).

The public recordings have no post-quest stun in an ordinary world. The quest's three (1703, fired at 8476, 8480 and 8484) are front hits, from 0, 1 and 2 sectors away.

### Native smoke rocks, speed-task eligibility and bite-only reflection

Revision241graphics were checked beyond their names using their actual model/animation data. A read-only inspection imported the existing client model/animation decoder, read the revision-241 cache and rendered triangle projections; no client source or build changed. Graphic2506(`dt2_leviathan_bomb01`) uses cyan energy-orb model40672/sequence8757. Graphic2505uses model48344, whose black/orange columns are a smoke/explosion effect. Neither matches the gray/brown boulders in the [original normal Wiki smoke clip](https://oldschool.runescape.wiki/w/File:The_Leviathan_-_Smoke_Blast.mp4), especially0:01–0:07, or the [ordinary2024fight](https://www.youtube.com/watch?v=9n3C5Z4e3kI) around4:15.8–4:21.2.

Graphic2472(`projanim_brain_01`) instead uses rock model49264 and rotating-rock sequence10310. The same model's impact sequences distinguish2473/10311, which settles and retains the boulder, from2474/10312, which breaks/fades it. Actual frame transforms/visibility were inspected, rather than judging the shared unanimated model alone. The retained impact matches the smoke rain's permanent boulders. These are cache/model identity findings corroborated by ordinary appearance, not newly observed special-packet IDs.

The [current Leviathan Speed-Runner task page](https://oldschool.runescape.wiki/w/Leviathan_Speed-Runner), re-fetched24October2026, excludes Slayer assignments and specifically describes bite-only recoil with Vengeance as a speed-running method. The three speed-task descriptions independently specify less than1:50/1:25/1:10without a Slayer task. The encounter formerly queried assignment state only in its death-reward listener. Real `Tasks.Slayer.npcKilled` can already have consumed the final assignment by then; the result depended on listener ordering. It also forgot earlier on-task combat if the assignment was cancelled before death. Eligibility is now observed after boss creation, during processing and at the lethal boundary, then retained for the fight. The lethal check occurs before the later Slayer death/reward listeners. Two regressions failed with three incorrect speed awards before correction: real last-assignment completion with Slayer's listener first, and a real mid-fight task cancellation. Both listener orders and a positive off-task fast kill now pass using actual Slayer task state and native varp storage.

The same source establishes a separate missing physical-bite effect: generic hazard damage bypassed the ordinary combat resolver, preventing Ring of Recoil and Vengeance even on the bite. Only normal bites now enter the existing `PendingHit`/`CombatFactory.executeHit` path, with the original pre-rolled damage and protection rule. Orbs, roar, debris and other hazards retain direct hazard damage, so they cannot consume reflection effects. Existing source ownership, pending-hit cancellation and applied-damage perfect grading are shared with the hazard helper. No generic engine or generated definition changes were needed; the awakened bite keeps its own +1 settle path and does not claim ordinary reflection. This does not establish an exact bite roll distribution or accuracy rule.

Real Ring of Recoil and Vengeance tests failed before correction: a50damage bite left the boss at900instead of894or863respectively. They pass afterward. Protected zero damage consumes neither effect; an orb still damages without consuming either. Queued bite damage retains the boss source and cancels on death/departure without spoiling the frozen grade. A lethal reflected bite also traverses the actual NPC lethal transition, freezing the already-imperfect fight at that cycle and cancelling later damage.

Independent review caught a real engine-order hazard in the initial bite implementation. `World` processes NPCs before players; `Player.process` drains HP before its area processes the encounter. Executing the typed hit directly from the area could therefore queue lethal reflection before the player's bite HP applied, causing the next NPC death to cancel that damage and falsely preserve perfection. A regression primed the already-processed player queue and reproduced99HP instead of49HP. The final implementation queues the `PendingHit` through the existing player's hit queue at the current world cycle. Its next actual queue pass executes combat effects and applies bite HP/grade in one pass; reflection can only reach the following NPC turn afterward. The regression now proves player49HP/imperfect while the boss is still6HP, followed by boss0HP and the frozen imperfect grade next turn. No late grade updates, blanket cancellation exception, premature imperfect flag or core change was introduced. Terminal queued-bite tests also verify that neither Ring of Recoil nor Vengeance is consumed when the boss is killed or removed before execution.

### Native normal scoreboard and recorded statistics

The [original Leviathan scoreboard page](https://oldschool.runescape.wiki/w/Scoreboard_(The_Leviathan)), re-fetched24October2026, identifies the normal Read object47588and awakened-capable47589at2062,6437by the rowboat. It describes personal/global killcounts, deaths and fastest kills. Its [normal scoreboard screenshot](https://oldschool.runescape.wiki/images/Leviathan_scoreboard.png?2ba42), uploaded20July2024at17:38:54UTC, shows the six fields in the cached panel; the inspected PNG's SHA256is `1091abd8ddfb09587d10e013217c9229a468aed736be5548dabf2c3c2f92b390`. This evidence establishes the interface and statistics, rather than an inference from another server. The official game's published global numbers are not this implementation's records and are never imported.

Revision241resolves `leviathan_scoreboard` to interface831and separately to parent loc49475. The parent's `dt2_scoreboards` varbit15175selects broken47587, normal47588or awakened-capable47589. Native panel children9/11/13and15/17/19hold the three personal and three global values; child6already contains the title and the close action runs cached script29. The new normal Read handler accepts the parent and the two readable transforms, requires the completed quest and fills these existing children. It does not set the shared DT2 varbit or enable Read(Awakened); shared access restoration is owned by the separate world plugin change.

Personal kills and best ticks use the existing encounter/canonical kill-count records. New personal deaths are persisted as `leviathan:deaths`. Recorded server kills/deaths/best ticks follow the existing Nex/Doom world-record persistence pattern in `data/saves/leviathan-scoreboard.json`, updated only from the real once-only reward hook and active normal-fight player-death hook. A module reload reads saved records; slower kills do not overwrite the best. No online-player scan or invented historical total is used. Consequently new death/world counts visibly include `(recorded)`, and an absent best reads `No recorded best`. The existing personal PB start boundary is retained, not newly established by the screenshot.

The recorded death boundary is deliberately scoped to an unfinished active normal fight: staging/departure, duplicate death events, completed/stopped fights and awakened sessions do not add a normal death. The Wiki does not establish the exact simultaneous postkill/death boundary, so this implementation does not claim that edge matches original server accounting. Historical deaths and historical global records cannot be recovered from the available saves. Cache/native packet verification establishes the panel and fields; an installed-client visual pass belongs to the parent integration task.

Four initial regressions failed before implementation: no scoped Read handler in the native-panel, quest/object guard and death-lifecycle cases, and no world record write from a real kill. They then passed. An additional normal-only death regression failed when a simulated awakened session increased the normal count, then passed with the mode guard. Memory-only persistence checks verify restart reload, zero-best text, time formatting, slower/faster records, awakened exclusion and persisted personal deaths without reading or writing live scoreboard saves. The real reward test verifies one save despite duplicate death hooks. Existing bite queue ordering and native projectile/cover tests remain part of the focused run.

### Pathfinder corner and raw scoreboard click

The current [original Wiki strategy discussion](https://oldschool.runescape.wiki/w/Talk:The_Leviathan/Strategies), checked24October2026, contains a1October2025first-hand normal-mode test: adjacent rubble does not move the pathfinder's spawn; a rock on the centre does. A separate read-only audit of the existing normal900HP packet corpus found19matching examples, including straight and diagonal neighboring rocks. In recording1751a47590rock is added at2076,6378on tick12555; without an intervening removal, actor12220spawns at2074,6377on12566, placing its centre at2075,6378beside the rock. The other examples are in550(3),555(2),1754(1),1750(11)and100(1). These are event-world900HP records used only for geometry, independently corroborated by the original normal-mode test. The old3x3-clear requirement incorrectly selected north-east in this exact case. Normal corner eligibility now checks only the centre; clockwise priority, all-centres-blocked fallback, ordinary walking through rubble and the three-tick first step remain. The awakened boss uses the same rule.

The raw map scoreboard parent can also reach plugin dispatch with its null name when an event producer retains the raw definition. The normal client action listener resolves per-player transforms, but generic event producers need not do so. A named before-interaction fallback now accepts only49475with click1and delegates the same authoritative quest/record guard. Wrong clicks, other bosses and incomplete quests remain unhandled. The reproduced raw-parent case failed with handled=falsebefore this change and passes afterward; no shared unlock bit is set here.

### Immunities and thralls

The remaining immunity audit found a real generic status bug: the current boss page specifies ordinary poison susceptibility and venom conversion to poison, but `CombatFactory.poisonEntity` did not consult NPC status resistance. The parent task owns its canonical parser/deterministic regeneration and generic runtime fix; no generated JSON or per-boss method override was added here. The cannon restriction already rejects this private arena, and the existing thrall task queues damage with player owner credit, so the Leviathan ownership guard does not block normal thralls. The awake-only stat-drain/Slayer-mask exclusions were checked in their actual Wiki section and were not incorrectly applied to normal mode.

Allowance is separate from generic thrall fidelity. The current [original Thrall page](https://oldschool.runescape.wiki/w/Thrall), checked24October2026, explicitly specifies a0–tier-maximum damage roll, four-tick attack speed, ten-second re-summon cooldown and doubled duration after Master Combat Achievements. The existing generic task instead queues its fixed `maxHit` and credits that amount every four ticks, doubling a greater thrall's stated0.625DPS. Its spell cooldown is30seconds and its task has no Master-duration extension. These are concrete shared-runtime discrepancies handed to the parent, not evidence that the Leviathan rejects thralls and not reasons to add a boss-specific override. Pet following already synchronises private areas through its existing owner-teleport path.

### Ordinary late-volley count and recovery correction (24 October 2026)

The original [normal stunless kill](https://www.youtube.com/watch?v=CwJ-Zj6GS_w),
uploaded5May2026, was reacquired with an isolated yt-dlp2026.10.21 reader after the
old2026.07.04 reader returned403. Format 398 is 1280x720/60fps, duration 152.483333s,
SHA256 aeae22b118195c2243c1c991d302a624c8a2010cf74997977d5a93de163c4fd7.
The900HP fight has the ordinary arena, no awakened tornado and uninterrupted natural
progression through the documented style sequence. The independent reviewer inspected
complete source boundaries and actual detached trajectories, not narration or a
white-pose threshold. Cyan upward thrall darts are excluded.

| Natural volley | First–last detached projectile (seconds) | Count | Next first |
| --- | --- | ---: | ---: |
| Fourth (blue/green) |53.0–59.6|12|63.8|
| Fifth (all styles) |63.8–69.2|10|73.4|
| Sixth (all styles) |73.4–78.8|10|83.0|
| Seventh (all styles) |83.0–88.4|10|92.6|

Each row's last-to-next-first interval is4.2seconds, or seven nominal game ticks.
The later first-to-first interval is9.6seconds, or16ticks; the fourth interval is
10.8seconds, or18ticks. Mouth startup leads detached travel by approximately0.6s;
comparing the same phase cancels that lead. Mouths are visibly closed immediately
before fifth/sixth/seventh startups63.2/72.8/82.4 and after the final tracks, strongly
excluding two entirely hidden extra launches. This is filmed timing with roughly
0.1s sampling uncertainty, not original server packet timestamps.

An exploratory color-corridor detector initially counted only ten crossings even
in a twelve-shot window and missed the visible84.4 cyan crossing. Rocks, alpha and
sampling censor those peaks. Its outputs were rejected as a standalone event oracle;
manual detached tracks and source/tail boundaries establish the listed counts.

The normal scheduler now uses6/8/8/12/10/10/10 shots and adds six recovery ticks after
the regular one-tick attack interval (seven ticks total). Earlier three-tick and
two-tick opening patterns and their existing five extra recovery ticks are retained.
The awakened branch retains these same counts and recovery and opens on the second entry (30 December 2026 pass below). No
projectile IDs, raw flight values, queued roar delay, damage rolls or selection RNG
are replaced from this footage. A true Fight.process regression failed against the
old fifth12-shot sequence starting tick86 instead of the filmed pattern's87; the
new full progression exercises fourth69–80, fifth87–96, sixth103–112 and repeated
seventh119–128/135–144/151–160. Late-recovery stun and awakened controls are included.

The independent [2023 original](https://www.youtube.com/watch?v=MxsQ8aTpQBk) was also
reacquired (format136,1280x662/30fps, duration113.6s, SHA256
5c117600c6b83756d038f5a2cc61857c0a884af07bd63b794afb35edfe0fa56c).
Its late-start rocks/camera/cyan thrall make the sampled corridors incomplete;
this pass does not assert a second independent full count or historical parity.
The older narration and modified-world capture interpretation remain historical
evidence, superseded for these ordinary late counts by the complete2026 tracks.

Exact roar packet timestamps, client interpolation, every raw flight offset,
special-damage distribution and remaining normal evidence gaps are still open.
Only the count and equal-phase schedule demonstrated above are corrected.

### Capture-parity pass: six RSProx recordings (24 November 2026)

Where a row differs from "Public recordings against the implementation" or "Main-game recordings" below, those are newer.

Recordings 555, 550, 100, 1750 and 1751 (Leagues V, revision 227) and 1703 (the quest
boss, revision 226) were decoded end to end: 292 boss spawns and 287 kills
(285 normal, one of the quest, one awakened). Their damage and HP drain come from Leagues
relics and are not balance evidence. None of the 292 spawns ever used a special attack
(sequences 10285–10290 never appear); the specials come from the main-game recordings below.
Packet timings, IDs and presentation are what this pass takes from them.

| Area | Capture fact | Change |
|---|---|---|
| Fight duration | `Fight duration` equals the spawn tick to the kill-message tick in the sampled kills; the kill message is animation+6 in 310/310 public kills. HP zero and the animation share a tick in 294/310, with 16 exceptions one tick earlier | `finishedTicks` is taken when the kill is counted (Rewards), anchored to the verified kill-message timing rather than a universal lethal-tick animation |
| Loot tile | Loot (with spotanim 85) landed on 18 different tiles, mostly 2076,6378, never on 2075,6371 | Drops on the player's tile; the authored tile is only a fallback off the arena floor. The exact rule (player tile) is inferred from the spread |
| Arena floor | 17,976 falling rocks (2475–2480; 00100, 00550, 00555, 01750, 01751 and 01754 Leagues V, 00788 and 03285 Grid Master, 01703 the quest on an ordinary world) landed on 303 tiles: every tile a player can walk to from 2071 to 2091 and from 6362 to 6382, ten each way from the centre, but 2077–2079,6362 and 2091,6369, 6370, 6374 and 6375. 181 landed in the rows 6362 and 6382, all shattering: ordinary, awakened (8) and the quest's (01703 8460 and 8569). The rocks that stay landed in the rows 6364 to 6381 | The floor is every tile a player can walk to from the handholds (320). Rocks that aren't aimed fall on the 303, aimed ones on the player wherever they stand (the Wiki's strategy page: the roar's and the smoke attack's fall on the player's location). Ours: no recorded player fought from the edge rows or the 17 tiles outside the 303, so that aimed rocks fall there too is assumed; so is that the lightning attack's side orbs and debris keep to the 303 |
| Arena lock | Handholds 47592 at 2070,6368 become wall 49224 once climbed (1751 ticks 12518/12521). The island rowboat is 49215 (Escape, Quick-escape) on arrival and 49214 (Travel) from the first kill on, through respawns | Climbing seals the arena; no climbing back out. Escape asks "Are you sure you want to leave?" Yes./No. (100 tick 4749); Quick-escape and Travel leave at once. Travel works from every floor tile, 2070,6370–6372 included. Wiki Handholds page: "disintegrate as you use them to enter the arena" |
| Stun | 12 samples (1703; 100 #51 is Leagues V awakened, corroboration only): impact (383), boss keeps attacking, "Your spell stuns the Leviathan!" two ticks later, then animation reset 65535 + spotanim 2379. Without a wound hit, never 10282 | Stun is queued from the impact, lands with the message and resets a tick later; `stunTicks` counts from the reset (the awakened boss's 8, as recorded, but its first orb comes later here: see below). Normal and quest stuns last 13 ticks from the reset (1703 ticks 8475→8488, 8536→8549), see the Shadow stun row. 2379 is the barrage's large impact; only barrage was sampled |
| Enrage | Telegraph spotanim 2298 (height 124) on the spawn corner's centre and four neighbours at 0/30/60/90 cycles with the enrage roar; pathfinder and "focuses on you intensely" three ticks later (287/287) | Corner chosen and telegraphed at the roar; message moved to the spawn tick |
| Roar debris | Every roar: 7–38 shattering rocks, 20 on average, 2475/2476 at 20/50/80 cycles across the floor, CamShake on slots 0–2 (random 5–8), synths 7043 (delay 5) and 1678 (five loops). Enrage-phase debris every 8 ticks shatters, without shake or synths in 67 of 76 falls | Added: 11 to 30 a fall, by the awakened boss one of its 38 recorded counts, 9 to 32 |
| Later roars | Every volley's roar drops rocks, in both versions. The ordinary boss's one recorded third volley roar (01751 tick 14023): one staying, 28 shattering, three shakes. The awakened boss's third and later ones (00100 four, 01751 three, 00788 four, 03285 two): three to five staying, 11–31 shattering, on the loop end's tick, one before the roar. The five roars without rocks counted here before as third volley roars (00100 6074, 6347, 7240; 00555 7546; 01750 956) follow no finished volley. In 7 of 311 recorded enrages (those five, 03285 17403 and 01751 12818, awakened) the health bar was already down to 20% the tick before; the boss roared on that tick too, without rocks, and then with them as it enraged. In 301 of the 311 two 7043 come on the enrage's tick, with one animation for the ordinary boss (01703 8569, the quest's, as well). The awakened boss's enrages have their own order ("Enrage's roar" below): the second 7043 comes a tick later with 10282. The [Wiki](https://oldschool.runescape.wiki/w/The_Leviathan/Strategies) has the debris "at the end of each volley" | Debris on every volley roar, the enrage roar and enrage-phase falls. The ordinary boss's and the quest's enrage tick plays 7043 twice, or once with a volley's end. The awakened boss's is in "Enrage's roar" below. That the ordinary boss's two sometimes come a tick apart isn't added: what decides it isn't known |
| Where rocks fall | Never at a tile that holds one or has one coming down: none of 16,909 rocks in 00100, 00550, 00555, 01750, 01751 and 01754. So the awakened boss's cross misses sides after its first roar, and an enrage roar soon after a volley's can have no staying rock at all (00788 23663, 03285 17983) | The same for rocks of a roar or an enrage fall. In the quest's fight, which leaves a player standing on a rock's tile (next row), a rock lying under them doesn't spare them the next |
| Under a staying rock | A player it lands on is moved off the tile on that tick, 20 of 20: 18 one tile south-west, two one tile west, both with a rock lying south-west (01750 3232, 01751 14036). They slide over client cycles 0–30 with seq 1114 (delay 0), turned away from the boss (north for the five within 22.5° of due north of 2081,6372, west for the other 15), and lose their target. All 20 are the ordinary boss's. The Wiki has the smoke attack's boulders shove a player "into a random valid tile surrounding it" | Added for every rock that stays, the awakened boss's included: south-west, then west. No recording has both taken; the order after them (north-west, south, north, south-east, east, north-east) is ours, as are the south and east facings. A smoke boulder shoves to a random free tile round it, as the Wiki says. Neither kind shoves to a tile that rocks close off while one with more room is free, also ours: all 20 recorded shoves went where nothing was closed off. With no free tile the player stays. The quest's recording never shows a staying rock land on the player, so its fight doesn't move them |
| Rock damage | 17 to 22 from both kinds, 29 of 31 hits (00100, 00550, 00555, 01750, 01754); the other two struck a player on 1 hitpoint (01750 4748, none shown; 01751 14036, 1). 7049 (one loop, delay 30) comes with every one. It lands on who stood on the tile when the tick began, not on who steps there as it lands (0 of 2, both under shattering rocks). A shattering rock's first hit fails Perfect Leviathan with "You took damage from the falling rubble." (00555 6432, the line on 6433) | 17 to 22 after the quest, not 0 to 25. The awakened boss's is assumed equal: no recorded one hits. The quest keeps 0 to 25; its one recorded hit is 18 |
| Looped volley end | A one-tick volley ends with 10280 the tick after its last orb and roars the tick after that (17 samples); roar to next orb stays 5 | Added `orbEnd`; the roar moves one tick later, the orb schedule is unchanged |
| Death cleanup | Kill+1 rubble-crumble packets occur in 309/310 public kills; the exception is the simultaneous awakened kill/player-death instance teardown at 227/01751 t13118. Rubble becomes invisible loc 29733 with spotanim 2474 | Rubble kept until a tick after the kill message, then crumbled with 2474 on each tile |
| Sounds | 7037 spawn; 7030/7041/7040 magic/ranged/melee launch; all 8,165 public area 7031 boss-hit packets are range 15; area 7034 is on the death-animation tick in 310/310 kills | 7031 is sent with range 10, as revision 243 does (483 of 483); 7034 with 15 |
| Perfect Leviathan | "You have failed Perfect Leviathan: You took damage from the falling rubble." (555 tick 6433, one tick after a shattering rock landed on the player: 2475, thrown on 6424 with delay 80) | Sent through `combat-achievements:failed` for rubble damage. Other sources' reason lines are unrecorded and fail silently |

Already matching and unchanged: first orb +4, 6@3 / 8@2 / 8@2 with 5/5/4-tick flights, melee
from the third volley, roar 3 or 2 ticks after the last shot and next orb 5 after it, roar
rocks landing 7 ticks later, first-roar tells inside the authored regions, enrage at 180 HP
or below cutting the volley short, enrage orbs at +5 then every 2, enrage debris 8 ticks after the roar,
pathfinder corner/route/cadence and tint, tail bites on the boss bite tick (3:1:1), kill message
animation+6, 30-tick respawn after the kill message, music 750/745, message texts and
projectile geometry. Death-animation timing is qualified separately: HP zero coincides with it in 294/310 kills, with 16 exceptions.

The awakened boss is covered in "Awakened recordings" at the end.

### The awakened boss's shattering rocks (25 December 2026)

Every recorded fall of the awakened boss's rocks: seven fights in four recordings, 38 falls. 00100 and 01751 are Leagues V
worlds (revision 227), 00788 and 03285 Grid Master worlds (revision 234). No recording of it on an ordinary world was found
on rsprox.net or rsprox.com. The quest's boss on an ordinary world (01703, revision 226) drops them the same way: 10 to 28
in each of 11 falls, its enrage's after 8, 10 and 10 ticks.

| Fight (tick of its first fall) | Shattering rocks in each volley's fall | Enrage: its own fall, then each later one |
|---|---|---|
| 00100 (4797) | 14, 15, 20, 13 | The player died before it |
| 00100 (8232) | 19, 24, 15, 11 | The player died before it |
| 01751 (12758) | 18, 26, 26, 17 | 21, 21 after 8 ticks, 16 after 10 more |
| 01751 (13039) | 18, 14, 15 | 32, 19 after 8 ticks |
| 00788 (23331) | 12, 15, 16, 25 | 13, 22 after 8 ticks |
| 00788 (23608) | 19, 26, 31, 15 | 28 |
| 03285 (17925) | 24, 21, 15, 28 | 9, 15 after 8 ticks, 29 after 10 more |

| Area | Recordings | Here |
|---|---|---|
| Count | 737, in all 38 falls: 9 to 32, 19.4 on average. The ordinary boss's 763 falls: 7 to 38, 20.3 on average; the difference is within chance (a random split of all 801 falls differs as much in 36 of 100 tries) | As many as in one of the 38 falls above, each as likely. The ordinary boss and the quest's keep 11 to 30 |
| Near and wide falls | A fall is one of two kinds, by its rocks' mean distance from the centre (2081,6372; the longer of the two axes). Near: 22 falls, 5.2 to 6.3 tiles, 9 to 24 rocks, 15.7 on average. Wide: 16 falls, 6.9 to 7.9 tiles, 15 to 32 rocks, 24.5 on average. The ordinary boss's are the same two: 385 near, 5.2 to 6.5 and 15.8 rocks, 378 wide, 7.0 to 8.2 and 24.8 rocks. In all 812 falls, the quest's 11 included, near ones used 171 of the 303 tiles, 1 to 195 rocks a tile, and wide ones 299, 7 to 91 a tile. What picks the kind or the tiles was not found | Not changed: every fall's rocks land anywhere on the 303 tiles, each tile as likely, by either boss |
| Look and delay | 381 of 2475 and 356 of 2476; delays 20, 50 and 80 client cycles 249, 248 and 240 times | The same two and three, each as likely |
| When | On the tick of the fall's staying rocks: the roar's own after a slow volley, the loop end's after a one-tick volley | The same |
| Enrage | One set of rocks and one rumble, also when a volley ends on that tick (01751 13093); a volley's a tick before it falls as well (00788 23662). The first later fall comes 8 ticks after the enrage's (4 of 4), the second 10 after that (2 of 2: 01751 12837, 03285 18001) | The same: 8, then every 10, as the quest's (01703); every 8 before. From the third on it is the quest's rule: no awakened fight lasted that long. The ordinary boss's one recorded second fall came after 10 too (01750 1226); it still falls every 8 here |
| Enrage's roar | The rocks and the rumble start with animation 10280; the roar, 10282, follows a tick later and the first orb six ticks after the rocks (5/5 observed enraged fights out of 7 awakened fights: 01751 12819 and 13093, 00788 23399 and 23663, 03285 17983). The roar's sound comes twice: with the rocks (01751 12819: the tick before them) and with 10282. The ordinary boss's comes twice on the enrage's tick (300 of 306) | Added for the awakened boss: 7043 with the rocks, 10282 and 7043 again a tick later, the first orb six ticks after the rocks. The ordinary boss's and the quest's keep the roar on the rocks' tick and the first orb five ticks after it |
| Last blow | No rock that lands on the tick its health bar reaches 0 is heard, nor one after it: 55 of 55 silent, 30 of 30 heard in the two ticks before | Not changed: a rock that lands on that very tick is still heard, by either boss; none after it |
| Where | On 252 of the 303 tiles of the row "Arena floor", never where a rock lies or is coming down (0 of 917, staying ones included) | The same tiles and rule |
| Damage | None of the awakened boss's rocks landed on a player | 17 to 22, as the ordinary boss's, assumed |

### The quest's fight (rsprox 1703, 23 December 2026)

`leviathan_quest` (12215) in Desert Treasure II, one kill on an ordinary world (rev 226), ticks 8357-8607, read packet
by packet from the archived recording. Until now the quest ran a stand-in with no projectiles, orbs, rocks or stun of
its own; it now runs this plugin's fight with the numbers below. `server/tests/dt2-leviathan-fight.test.cjs` replays the
recorded player's stuns, bites and damage and compares every attack animation from 8367 to 8598, tick by tick.

| Area | Recording | Difference from the boss after the quest |
|---|---|---|
| Boss | Lies on 2078,6369 from 8358; health bar 720/720 for 12215 on 8361; the hits it takes add up to 720 | No rise. 720 hitpoints and the Wiki's quest stats and maximum hits (magic 22, ranged 16, melee and bite 34, smoke blast "41+") |
| First orb | 8367, the tick after the landing in the arena | 1 tick, not 4 after the spawn |
| Volleys | 5x4, 5x4, 4x5, 3x6, 2x8, 2x8 with melee, 1x12, then one a tick in all three styles; flights 5, 5, 5, 5, 5, 4, 3, 3 | Three slower volleys first, then the same list |
| End of the sixth | Loop end (10280) two ticks after the last orb, roar a tick later, next orb five after that | One sample; the boss after the quest roars on the second tick |
| Looped volleys' roar | Rocks, camera shake and synth 1678 start with the loop end (8515, 8555), a tick before the roar's animation and synth 7043; the damage lands with the roar (8516, 8556). A roar with no loop before it has them all on its own tick and the damage on the next (6 of 6) | None. The awakened boss has the same order (00100, a Leagues world, 4835 and 4851). No recording of the ordinary boss's loop end was found; it follows these two |
| Prayers | Read in the player's turn, after their clicks: a prayer switched on in the tick an orb lands blocks it, 12 of 12. A blocked orb shows a 0 and nothing else (52 of 52); one that hurts has its graphic at height 100 and synth 7023 (magic), 7025 (melee) or 7026 (ranged), 8 of 8 | None: shared by both bosses. The awakened fight in 00100 has the synths too, four times |
| Roars | All seven volley roars and the enrage drop a staying rock on the player's tile (the first also one on each side of the boss, at 2082,6364 and 2082,6379) among many that shatter | None ("Later roars" above) |
| Rocks landing | Area synths 3308 and 7035, radius 5, at each rock as it lands (222 of 222 before the kill) | None: 12,065 of 12,065 landings while the boss after the quest lives, ordinary and awakened, 6, 7 or 8 ticks after a delay of 20, 50 or 80 (00100, 00550, 00555, 01750, 01751, 01754). After its death animation starts, silence (4,745) |
| Shattering rocks | Thrown at 2078,6378 on 8569 with delay 50; the player standing there takes 18 on 8576 with synth 7049 (delay 30) | After the quest they hurt as well: 11 of 11 that landed on the player took 17 to 22, with 7049 (00100 3873, 6627, 7244; 00550 2312, 7577; 00555 6432, 7005, 9849, 10488, 12576; 01754 3340), all the ordinary boss on Leagues worlds. The awakened boss's are assumed to hurt as much: none of its 737 recorded ones landed on a player |
| Stun | Message two ticks after the impact, reset on the third, next attack 13 ticks after the reset (twice); the volley's count and the tier carry on | 13 ticks, not 15 and an interval |
| Bite | 8524, 8550, 8582; damage the tick after (3 of 3), the prayer read on its own tick (8524: melee changed for magic in that tick, 17 damage); next attack four ticks later, at any speed; not counted as an orb | Damage on its own tick; the interval of the volley |
| Enrage | 8569 at 26 of 137 on the bar; first orb after five ticks, then one every four; rocks after 8 ticks, then every 10 | Every two; every 8 |
| Death | Animation 10293 on 8600, gone with the kill count on 8606; the health bar empties on 8600, fades on 8610 and is cleared on 8614 | Kill message is animation+6. Across the public corpus HP zero coincides with the animation in 294/310 kills, with 16 exceptions one tick earlier; do not generalise this quest sample to a universal lethal-tick rule |
| Message colours | Stun `06600c`, "focuses on you" `ef0083`: the green and the pink of an opaque chatbox (the Leagues captures have the transparent one's `229628` and `ff289d`) | None: both bosses follow the player's chatbox |

Not in the recording, so taken from the boss after the quest: which volley a hit on its back sets it back to (the
Wiki's quest guide says it does; the same rule, on the quest's list), both special attacks, and the most a rock,
lightning or the roar can do. Five of the 61 orbs (8367, 8532-8534, 8590) leave the mouth from another side than ours do;
what decides the side is not known. The western tail (2053,6355) lies outside the quest's copy of the map and is not shown.

### Public recordings against the implementation

Nine recordings, 316 fights and 310 kills. None has a Lightning Barrage or a Smoke Blast.

| Area | Recorded |
|---|---|
| Volleys | 399 of 400 volleys without a bite or a stun have the tier's count, interval and flight and roar on time, counted over these nine and the three main-game recordings; the other (555 tick 7546) was cut short after two orbs. Tier 7 is not among them. Next volley 8 ticks after the last orb in the first tier (303 of 303), 7 in the others (61 of 61) |
| Enrage | First orb 5 ticks after the roar (297 of 297), then every 2 (412 of 412), same twelve recordings |
| Enrage tick | The ordinary boss's enrage comes on the tick of the hit that brings it to 180 hitpoints or below in 302 of 311, wound hits aside. On that tick 7043 plays twice and 1678 once (302 of 302), with no orb (0 of 302), also when a volley's roar came the tick before (8 of 8). In the other nine the hit's tick has 10282 and one 7043, and the rest follows a tick later; nothing recorded tells them apart. Awakened: on the hit's tick in 4 of 5, a tick later in the fifth |
| Bites | 34 in 354 attacks beside the pool, over these nine and the first two main-game recordings: normal 22/226, normal enraged 4/83, quest 3/16, awakened 5/29. None away from it. Damage at +1: 17/17 normal, 3/3 quest, 4/5 awakened. Next attack at +4: 13/13, 3/3, 3/3 |
| Camera | Each shake has a `cam_reset` 5 ticks later, 692 of 692 |
| Hit animation | None; a hit plays only 7031. The captured data had taken 10278, an orb's start, for a block animation |
| Orb heights | 550 to 100 on the wire since revision 234 (137 to 25 before), which is 137.5 and 25 in code |
| Spawn facing | Entries face west; respawns face the player's tile from 2082,6372 (310 of 311; 3285 tick 17619 is the exception). Entity facing a tick later, 316 of 316 |
| Pathfinder | 312 adds: 305 at 2074,6377 and 7 at 2086,6377, all facing east |
| Death | Sound 7034 (delay 9, range 15) with the animation and the kill message 6 ticks later, 310 of 310. Hitpoints reach zero with the animation in 294 and a tick earlier in 16 |
| Rubble | Swapped for 29733 with graphic 2474 a tick after the kill, 309 of 310; at 1751 tick 13118 the player died too and the instance closed |
| Sector varbit | All 1,037 updates, public and main-game, fit `Model.sector` on the player's start-of-tick tile: diagonal when 3 times the shorter offset is more than twice the longer one less 2 |
| Hit sound 7031 | Range 15 in all 8,165 public hits (revisions 226 to 234), 10 in all 483 of revision 243. We send 10 |

### Main-game recordings: specials, stuns and enrage

Three recordings of revision 243. Ticks count from the wound hit.

**Wound hit.** Both messages (`@mes_hl_gre@`, then `@mes_hl_pur@`), 10282 with 7043 (delay 5), and the tails play 10304 to 10306. The volleys restart at the second tier after one stun and at the third (2x8 with melee) after more. On the tick that also starts the enrage (second recording, tick 1257), 7043 plays twice, the enrage's roar follows a tick later and no special starts.

**Lightning Barrage** (14). 10285 at +3 with delay 30, pulses from +7 to +41, 10287 at +42, entity facing at +43, next attack at +48.
- The spin faces the player's +3 tile (12 of 12; in the other two that tile is not recorded). The facing is sent at +3 in 10 barrages and at +4 in the other 4; we always send it at +3.
- Facings lie on the grid 9 + 18k degrees. The first beam is the direction just behind the spin facing, 14 of 14. Each facing is one step, or none, from the burning beam toward the player's start-of-tick tile, ties anticlockwise, 463 of 463. The ground burns where the boss faced a pulse earlier, 449 of 449.
- Each direction always lights the same tiles (20 sets), each with a delay of 2 x its Chebyshev distance from the centre, 10,500 of 10,500.
- Orbs (2506) leave the centre on the directions 9, 81, 153, 225 and 297 only, in 120 of 121 pulses; the second recording's tick 814 has none. Burst sizes 1 to 13: 6, 12, 10, 19, 16, 19, 10, 12, 7, 3, 2, 3, 1. They land on 28 rim tiles with 2504 and 7039 (range 3).
- Face coordinates are sent in the instance's own coordinates, like the NPC's.

**Smoke Blast** (18). 10288 at +3, boulders at +4 to +13, 10290 at +13, the blast (10287, 2505, 7045, damage) at +16, next attack at +24 in the 9 that have one.
- A boulder (2472) flies 60 client cycles from the mouth to the player's start-of-tick tile, 600 to 100 high on the wire. Landing sends 47590, 26209, 2473, 3308, 7035 and 47590 again, in that order; 26209 is only a packet, never a second loc. A tile with rubble gets nothing (17 of 40 throws).
- The push is an exact move of 30 cycles with 1114, its angle along the slide.
- The blast's graphics are eight octants (2495 to 2502), 304 of 304 tiles, delayed 3 x (|dx| + |dy| - 2) cycles, over a 19x19 square without its middle.

**Stuns.** Facing reset on the message tick (and 10280 during a volley), 10294 and 2379 a tick later, first attack 13 ticks after that (692 to 706 and 1240 to 1254 in the first recording). Hits during the stun don't turn the boss. No animation reset is sent when it ends.

**Roars.** 4 to 7 damage a tick later: 7, 13, 8 and 14 hits in the first recording.

**Enrage.** 2298 marks the pathfinder's corner with the roar; the pathfinder and one "focuses on you intensely" message (`@mes_hl_mag@`) come 3 ticks later. Rocks at +8, then every 10. Outside the aura the right prayer let through 5, 5, 4, 4, 4, 1 and 3, about a quarter of the roll.

**Leaving.** From 2082,6378 a click on the rowboat ran to 2076,6377 and left the next tick; from 2071,6372 it left at once.

### Awakened recordings

100 (fights at 4777 and 8212), 1751 (12734 and 13019), 788 (23311 and 23588) and 3285 (17905): seven fights, three kills. All on event worlds, so no damage below is balance evidence. No fight has a special or a wound hit.

| Area | Recorded |
|---|---|
| Volleys | They open on the normal list's second tier: 2x8, flight 5, at spawn +4 in 6 of 7 fights; in 1751's first a bite at +6 interrupts it. All 22 volleys without a bite or a stun fit |
| Stun | 8 ticks from the reset, next action 9 after the message, 4 of 4 (100 ticks 8242, 8268, 8294 and 8320) |
| Enrage | Five fights. Loop end, rocks and shake first, the roar a tick later, first orb at +6. 46 orbs, one a tick, magic and ranged, flight 3 |
| Prayer in the enrage | Hits through the right prayer reach 16, above a quarter of either maximum; half is fitted. Which hits fell inside the 7x7 area could not be separated, so that size is the Wiki's |
| Glow | Only within 2 tiles of the pathfinder's middle |
| Pathfinder's corner | Only the corner's middle tile counts, 5 of 5: north-west with rubble beside it (1751 tick 13093, 788 tick 23399), north-east when it was blocked (1751 tick 12819, 788 tick 23663, 3285 tick 17983) |
| Tornado | Appears on the hit that crosses half, 7 of 7, on seven different tiles. One tile a tick toward the player's start-of-tick tile, 79 of 79: diagonal when the shorter axis is over half the longer; at exactly half, diagonal to the north-west or south-east if x is longer, north-east or south-west if y is. On contact 2507 on the player a tick later, model hidden, 7 ticks' pause |
| Tornado's damage | Mostly 34 to 43 on these worlds; the Wiki says 40+. Ours is 45 |

### Not covered by any recording

- Awakened and quest specials, and an awakened wound hit.
- A normal Smoke Blast crossed by the enrage: the Wiki's rule is used.
- The lightning that starts a tick early at 25 hitpoints or fewer (Wiki, 7 February 2024).
- Outside this plugin: the kill's music and jingle, how loot is sent, the player's hurt sounds, and the stun idle sent every tick.
