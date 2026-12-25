---
quest: Horror from the Deep
key: horror_from_the_deep
status: passed-with-issues
tested: 2026-12-08
tester: agent
model: claude-opus-5-5
commit: dcf372c10c
cache: osrs-242_2026-11-03
start: fresh
travel: travel_to
---

# Horror from the Deep

A fresh account played the whole quest headless, from Larrissa to the mother's death, with the stage,
rewards, repeat talks and a relog checked. The behaviour follows a local RSProx recording of a full run and
the [Wiki](https://oldschool.runescape.wiki/w/Horror_from_the_Deep). Where they differ, the Wiki is kept.
Two parts are not from the recording: the Rellekka bridge's fail chance, and the fall from the north
basalt pair.

## Findings

- **open** The broken bridge's fail chance before the repair (50% at level 1, none at 100) is ours.
  Neither the recordings nor the Wiki give it: four jumps are recorded, good at levels 59 and 60, bad at 65 and 73.
- **open** The pair 4556/4557 slips and washes the player back as 4552/4553 does. Every recorded slip is on 4552,
  going north.
- **open** The stage 5 journal lines are written by us; the recording never opens the journal at stage 5.
- **fixed** The lighthouse and cave are played in their cache copies, as the recording does. The doorway
  crosses between the real lighthouse (2509,3636) and its copy (2445,4596). Larrissa inside sets stages 2
  and 3. The torch repair puts the player back on the real top floor (stage 4). The mother's death leaves
  the player in the real basement (2515,10001).
- **fixed** The strange wall's far doors open one way, south to north for 4545 and north to south for
  4546, with the open and close sounds 1626/1625. "This door cannot be opened from this side." otherwise.
- **fixed** The wall's item prompt places the item only on "Yes". Study opens the metal-door close-up
  (interface 142).
- **fixed** The dagannoth (976, 977, 978, then 979) and the mother arrive with the recorded camera moves,
  sounds and hint arrows. The dagannoth lands on a free tile 2-4 tiles from the player. The mother is
  marked and chitters (1618) a tick after the camera moves, and sound 1617 plays on every colour change. Her
  colours change 28 ticks after she appears, then every 30. The quest dagannoths keep their target
  across the cave: before, the mother stood at her spawn and never attacked.
- **fixed** Both arrival scenes hold the player (varbit busy, no walking, teleports or ladders) until the
  boss arrives. A death, a teleport or a logout during a scene ends it with its boss, and talking to
  Jossik again replaces it without a stale camera reset.
- **fixed** Up the cave ladder (4413) the mother keeps her health and colours, as the Wiki's "up the
  ladder" safespot needs. The first dagannoth still goes with the climb (tick 976).
- **fixed** The reward is the Wiki's 4,662.5 XP in each skill.
- **fixed** The basalt rocks are five pairs with their own XP (2 on the rock jumps, none to the beach or
  shore), the jump sound 2461, and the slip, tide and hit on failure.
- **fixed** The Rellekka broken bridge is jumped (anim 769) before the repair, or, on a failure, dived (1115)
  for 1-5 damage. After the repair it is a walk with the balance sound 2451.
- **fixed** The journal rows, the reward scroll title, and the XP order (Strength, Ranged, Magic) follow
  the recording. The Lighthouse key is used up on the front door; a player let in by Larrissa keeps it. Both are recorded.
- **fixed** Lighthouse entry fix merged after a bounded native checkpoint. [#1242](https://github.com/RSPSApp/tsps/pull/1242)

## Runs

### 2026-12-08 · agent · claude-opus-5-5

- **Start:** fresh account with all skills 99 and Alfred Grimhand's Barcrawl set complete. It was placed
  beside Larrissa with `::tele` (the only teleport).
- **Route:**
  - Larrissa started the quest (stage 1).
  - `travel_to` went over the basalt rocks (all five pairs) to Gunnjorn, who gave the key.
  - The player used planks with nails and a hammer on both bridge ends. It crossed the half-built bridge
    with the dive and walked back once the bridge was repaired.
  - Back at Larrissa, the key line set stage 2. The doorway led into the copy, where Larrissa set stage 3.
  - The player used swamp tar, molten glass and a tinderbox on the lighting mechanism (stage 4, now on the
    real top floor).
  - The player took the stairs down into the copy and the iron ladder into the cave. It placed the four
    elemental runes, an arrow and a sword in the wall, went through 4545, took ladder 4485 and talked to
    Jossik.
  - The dagannoth was killed (stage 5). The player relogged, Jossik's talk summoned the mother, and she was
    killed with each matching style. Spells of the wrong element and melee did no damage.
- **Result:**
  - Stage 10 (varbit 34).
  - Rewards: 4,662 XP each in Strength, Ranged and Magic (the code passed 4662 then; it now grants the
    Wiki's 4,662.5); the Rusty casket; the reward scroll (interface 153).
  - Repeat talks: Jossik's post-quest casket menu, and Larrissa's thanks outside.
  - After a relog the quest stays finished.
  - The far wall doors open one way, and the doorway is a plain pass-through after the quest.
- **Also checked:**
  - At Agility 35, the north basalt pair slipped: the player was hit for 5 and washed back to the beach.
  - The unrepaired bridge failed 3 times in 8, for 3-5 damage each time.
  - Larrissa's stage 4 talk inside the copy plays.
- **Not checked:** death or logout during the mother fight with the scene running; ranged on the green form
  (no bow was carried); the 30-tick timing against the client. The review fixes after this run (the
  scene hold and cancels, the dagannoth's forms and landing, the mother's sounds, the ladder) are covered
  by tests only, not played in game.

### date not recorded · agent · model not recorded

- **Source:** issue [#728](https://github.com/RSPSApp/tsps/issues/728) active (q059); moved here from its ledger on 2026-10-29. Proven against plugin hashes, not a commit, so a later plugin change is not flagged automatically.
- **Result:** stage 1.
- **Checked:** key/bridge gates, lighthouse entry/exit and repeat access after relog (bounded).
- **Not checked:** Full natural completion pending.
- **PRs:** [#1132](https://github.com/RSPSApp/tsps/pull/1132), [#1242](https://github.com/RSPSApp/tsps/pull/1242).

## Jossik prayerbooks — issue #7140, item 3

The post-quest prayerbook dialogue and Rewards option open the cache's `horror_prayerbooks` interface (302). Its own scripts draw the six books using generic `if1`–`if6` values: not owned, missing, incomplete and complete. Public RSProx recording 4255 (revision 239), tick 66, sends those values and opens 302 after Jossik's Rewards option. Active revision 242 widget/script dumps confirm the same interface and book order.

[Jossik's Wiki page](https://oldschool.runescape.wiki/w/Jossik#Salvaged_prayer_books) documents a one-off 5,000-coin unlock for other gods, one copy of an incomplete book, and free multiple copies of a completed book. The service checks inventory, equipment and all bank tabs and remembers unlocks and completed books. The quest's initial free book records its identity for later recovery. Refusal messages are server-authored; paid unlock/reclaim timing was not established from a live capture.

The focused native-input regression covers the actual transcript choice and continuation, widget purchases, full inventory, the last coin stack freeing its slot, bank-held duplicates, missing books, first-reward persistence, and stale/logout hand-offs. It does not play the full quest.

The duplicate empty Guthix entry in the initial casket menu is removed by the canonical whole-export import from [osrsreboxed-db #197](https://github.com/RSPSApp/osrsreboxed-db/pull/197), merged as `1bb8de43790db1513a5e92b02d36bc79ca2f5336`. The source parser removes only an original final bare empty repeated choice whose earlier matching choice has content; it preserves nontrailing, conditional, shared and effect-only alternatives. Two complete canonical offline generations match byte for byte; only Jossik changes, with the NPC index and all three book-grant IDs unchanged. The native-input regression opens the initial three-choice menu and follows each god through confirmation to its actual quest book grant.

Injured dungeon Jossik (4424) now has idle wander disabled on his existing authored world spawn. The active cache gives his idle and all four walk directions sequence 1147 (`wounded_sitting`), and [the original quest transcript](https://oldschool.runescape.wiki/w/Transcript:Horror_from_the_Deep) says he thinks his leg is broken. This is a stationary injured-state inference from cache and dialogue, not a captured retail numeric wander radius; recordings 4254/4255 show only upstairs Jossik (4423). The production-spawn loader/coordinator regression checks that the injured form never queues idle wandering, a scripted queue can still move him on the real map, and upstairs Jossik retains normal wandering. No shared NPC AI, cache definition or quest movement script changes.

The three reported behaviors in issue #7140 are addressed: prayerbook UI, duplicate Guthix option and injured idle sliding. Broader quest parity remains outside this bounded repair. An old save whose first book was already lost records only that a reward was claimed, not which god; this service infers ownership only from books actually present and does not invent the missing identity. God-book page assembly is outside this repair.

## Active encounter exit cleanup (Refs #7645, case 5)

The boss's arrival task ends once the fight starts. An ordinary teleport out of the cave now
clears that player's tracked boss and mother phase task through the existing location-change
notification, including after arrival. A later Jossik conversation starts a fresh encounter.
The mother's inner-ladder refuge stays inside the cave copy, so her current health and phase
are preserved; the existing outer-ladder exit still clears the encounter. Cleanup does not
poll the boss's hitpoints or remove it before its normal death and quest-stage callbacks.

The focused engine regression uses the real quest spawn action, World NPC registry, teleport
task, movement notification and NPC-death callbacks. It checks global removal, another
owner's encounter, a fresh return, the actual inner ladder, and both normal boss defeats.
The initial spawn action is supplied in this fixture. Separately, the original prepared-stage-4
native check reached the junior through Jossik's ordinary Talk-to/Continues, then cast Varrock
Teleport and found the same actor on return. Stage, skills and placement were supplied; this
is not a whole-quest playthrough or a repair of the issue's other five visual reports.

## Issue #7645, cases 1-4 and 6

- **Basalt slip (1):** the tide now carries the player swimming (`human_swim`, 772) from the splash to
  the shore tile, where the walk render returns. Before, they walked over the water. The capture
  (HorrorFromTheDeep tick 88, 4552/4553) sends appearance updates on the splash tick and the shore tile
  but no ids, so the swim render is ours, as the Fremennik log balance's. The reporter slipped on 4556/4557,
  which no recording shows slipping (rsprox.net index: local 1001536, 1002632 jump it cleanly).
- **Strange wall Study (2):** live sets all six slot models of `horror_metaldoor` before each open (capture
  ticks 763, 796, 827): empty until that offering is in. The cache's own models are the filled ones, so
  every slot showed lit. Fire 142:2 4513/4514, air 142:3 4509/4510, earth 142:4 4511/4512, water 142:5
  4520/4521, ranging (arrow) 142:6 4518/4519, melee (sword) 142:7 4516/4517.
- **Jossik (3):** the capture adds the injured Jossik (4424) with spawnangle north, facing the water
  (ticks 732, 919, 1500). The cache's spawn direction is south, toward the wall; his spawn now says north.
- **The dagannoth's arrival (4):** it walks ashore. Three more recordings (rsprox captures, rev 243) show
  that the first one, where it stays on 2509,4637, is only one of its arrivals:

  | Recording | Rises on | Steps east at ticks | Lands (tick 8) |
  | --- | --- | --- | --- |
  | local 1002632, ticks 922 and 1403 | 2509,4637 | none (a stray wander step in the second) | 2518,4636 and 2513,4634 |
  | local 1003149, tick 1514 | 2509,4637 | none | 2514,4638 |
  | local 1002955, tick 14631 | 2506,4643 | 3, 4, 6 | 2519,4636 |
  | local 1003193, tick 4063 | 2507,4646 | 3, 4, 6 | 2520,4636 |

  The player stood on 2517,4633 every time. The camera looks at the tile it rises on, then one tile further
  east every 2 ticks, so a fixed start tile also fixed the camera's angle. The last move, to the player, is a
  teleport on live too. Its steps ignore collision, as the map blocks the cave's water. Ours: the tile is an
  even pick of the three; five scenes don't show what decides it.
- **The mother's arrival (6):** she rises on 2506,4642 as `horror_dagganoth_aira` (980) in front of the
  camera and walks one tile east with each new form: `airb` (981) at 2 ticks, `airc` (982) at 4, white (983)
  at 6 (local 1002955 ticks 14759-14767, 1003149 ticks 1639-1647). Local 1003193 (ticks 4200-4208) shows the
  same forms on a less regular path. She leaves the water 8 ticks in; ours lands her on 2517,4653, as local
  1002632 tick 1592. Still different:
  - Her landing varies. In local 1002632 it was 2517,4653, with the player on 2528,4649. In 1002955, 1003149 and
    1003193, with the player on 2517,4633, she comes back into view on 2519,4648 and 2518,4648 at tick 11 and
    2517,4648 at tick 12; those landings were out of the player's view, so their tiles aren't recorded. In
    rsprox.com bddf4815 she lands on 2516,4643. Ours takes 2517,4653 or 2516,4643, an even pick.

## Compared with seven recordings (24 December 2026)

Normal worlds. The first four are whole runs, revision 243; the fifth has only the casket, revision 241; the last two only
Jossik upstairs, revision 239.

| Recording | World, date | Quest |
| --- | --- | --- |
| [5d4fad13f5f447e281cab63cdba12507](https://rsprox.com/recordings/5d4fad13f5f447e281cab63cdba12507) (local 1002955) | 357, 2026-12-08 | ticks 13605-15127 |
| [1a591ab3cbb643cba9f693cd25873639](https://rsprox.com/recordings/1a591ab3cbb643cba9f693cd25873639) (local 1003149) | 348, 2026-12-14 | ticks 321-1777 |
| [062f9a696a544b7aaf2d622c1e1929ff](https://rsprox.com/recordings/062f9a696a544b7aaf2d622c1e1929ff) (local 1003193) | 394, 2026-12-16 | ticks 3076-4382 |
| [bddf481588aa420ea6249abd7f2f843b](https://rsprox.com/recordings/bddf481588aa420ea6249abd7f2f843b) | 407, 2026-12-20 | ticks 881-2614 |
| [c3e724855b63454b9477ec92b5ecc275](https://rsprox.com/recordings/c3e724855b63454b9477ec92b5ecc275) | 405, 2026-10-23 | ticks 6290-6328 |
| rsprox.net 4254 | 367, 2026-06-24 | ticks 1-15 |
| rsprox.net 4255 | 367, 2026-06-24 | ticks 54-95 |

- **The mother's attacks.** Without Protect from Missiles she fires from up to ten tiles off, two hits a shot. With it on
  she walks in and bites; one that can't reach the player does nothing until the prayer goes off. Beside a player who prays
  against neither she bites on (bddf4815 ticks 2308-2550). The spines are sent to the player she fights alone, like their
  sound. From the Wiki: up to 9 in melee and 12 twice at range, and spines against Protect from Melee.
- **Jossik as a safespot.** The dagannoth comes to 2517,4635 and can't reach a player on 2517,4633, as recorded twice. The
  mother stops there too in 062f9a69 but gets one tile nearer in bddf4815; here she stops.
- **Both bosses** get a hitpoint back every 20 ticks. The dagannoth leaves after ten minutes (Wiki).
- **The key** used on the front door is used up and sets stage 2 with the bridge fixed (1a591ab3 tick 907). A click with
  the key in the pack does the same; that is ours, as no public recording shows it.
- **Leaving.** Any talk of the quest's answered after its player was moved away, died or logged out, or while a forced move
  has them, ends with nothing done, and so does one that another line, box, menu, prompt or window has covered; it closes
  its own chat only. A forced move also ends a boss's arrival, keeps the doorway shut and is finished first when a boss
  dies. A click on the world or in the pack while a boss arrives is dropped, where live keeps it until the end (1a591ab3 ticks 1644 and 1646,
  answered on 1647; local 1002632: a Take clicked on tick 1573 waited until 1592). Prayers, taking worn items
  off, the tabs' windows and the run orb answer at once; teleports of any kind are refused. All of this is ours.
- **The bookcase and the casket.** A book the player still has anywhere is not given again. A casket in the bank, a grave, at
  Death's Office or with a retrieval service has to be fetched, also when it was put there during the talk. Both are ours but
  for the bank, which is the Wiki's.
- **Jossik upstairs** walks between (2506,3638) and (2512,3642), and stands turned to a player who has the prayerbooks open
  (4254, 4255). He asks twice what the casket says, whether or not the player still has it; the exported dialogue asks once
  of a player without it. That branch, with three heads that differ from ours (575, 569 and 569), was seen only in rsprox.net
  90, a Leagues V world, so it is not counted as compared.
- **Not sent** (shared code): `busy` with each talk, box, jump and ladder; client scripts 4871 at the start and the end and
  5931 at the end; varp 456's pulse at the end.
- **Not recorded:** Larrissa inside the lighthouse, her answers about her cousin and the bridge, every refusal, the
  bookcase, the journal at stage 5, a slip on 4556 or going south, a kill by recoil, a full pack at the end, any talk after the
  quest but the casket's.
