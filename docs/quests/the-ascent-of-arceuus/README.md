---
quest: The Ascent of Arceuus
key: the_ascent_of_arceuus
status: passed
tested:
tester: agent
model:
commit:
cache: osrs-241_2026-10-20
start: checkpoint
travel:
---

# The Ascent of Arceuus

Natural main route from stage 0 to completion across one saved checkpoint, with the grave/trail/altar steps and rewards paid once. Accepted for the exact reviewed plugin revision.

## Capture search

RSProx database and issue #600 capture list checked on 2026-11-03: no Ascent of Arceuus
recording was found. The database has no quest start/completion message or quest dialogue;
the `arcquest_main` (2071) hits are completed accounts (stage 14) and unrelated text, not a
quest run. No capture audit was possible, so the quest was skipped.

## Findings

- **fixed** Sins of the Father's condition handler overrode Mori's requirements check; now scoped to Sins' nine condition IDs.
- **fixed** Grave loc 34602 (4x2 parent of a 1x1 child) was unreachable until the shared MovementQueue footprint fix.
- **open** A later post-quest walk did not find Mori; a later note says that route was on plane 0 while Mori is on plane 2.

## Runs

### date not recorded · agent · model not recorded

- **Source:** issue [#728](https://github.com/RSPSApp/tsps/issues/728) active (q003); moved here from its ledger on 2026-10-29. Proven against plugin hashes, not a commit, so a later plugin change is not flagged automatically.
- **Start:** checkpoint: fresh stage-0 prefix to stage 8, resumed after a later server restart.
- **Result:** varbit 7856 = 14; QP +1, Hunter +1,500 XP, Runecrafting +500 XP, coins +2,000.
- **Checked:** repeat (no duplicate reward), page use/replay persisted, save history, logout/offline.
- **Not checked:** Full-bag, ambient Mori recovery and overlay unchecked; Post-quest dialogue and lost-page recovery unverified; Later plugin edits and uncovered recovery need rechecks.
- **PRs:** [#1093](https://github.com/RSPSApp/tsps/pull/1093).


## Tower of Magic stairs — issue #5158 item 4

The four revision-242 `arcquest_stairs_lower/upper_right/left` objects have a single
`Climb` option. Lower stairs 33574/33575 on plane 0 now choose the existing upward
route; upper stairs 33576/33577 on plane 1 choose the downward route, without asking
which direction. Both use the normal ladder handler and `ClimbLinks` map-derived,
reachable landing, preserving its movement hold, cancellation and staircase timing.
No destination coordinates, animations or generated data were added.

`server/tests/climb-links.test.cjs` checks all four actual cache objects through
queued `ClientConnection` inputs and `World.process`, including duplicate clicks,
an existing movement hold and an unrelated ambiguous ladder's unchanged prompt.
The original native prompt's Up and Down choices were also checked to reach the
existing landings. This is **Refs [#5158](https://github.com/RSPSApp/tsps/issues/5158),
item 4 only**; it does not certify the other reported doors, souls, chathead,
shortcut-facing or full quest parity, nor a rendered retail comparison.

## Tower of Magic, Lord Trobin and Mount Karuulm — issue #5158 items 1-3, 5-7

Facts from rsprox captures local 1002701, 1002734 (rev 242) and 1002943 (rev 243), three
full runs of the tower, and the rsprox.net index for Mount Karuulm (`mount_karuulm_shortcut_rocks_low` 34397 in 25 recordings, `mount_karuulm_shortcut_rocks` 34396 in 10, rev 227-243).

**Tower Mage (7052) at stage 3.** The talk is the player's "I need to speak to Lord Arceuus.",
the mage's "We're currently facing an issue…", the player's "But it's important…" and the mage's
"A death? … You'd better go in." The quest varbit `arcquest` (7856) goes 3 → 4 as that last line
shows, and its continue closes the chatbox: the talk has no question. (The transcript's "Are you sure
you want to enter the Tower of Magic?" menu belongs to the door; the plugin drops it from the talk.)

**The door at stage 4 (from outside).** The player walks onto the doorway tile (1596,3819 or
1596,3820) and a chatmenu opens a tick later: "Are you sure you want to enter the Tower of Magic?"
Yes./No. On "Yes." live sends rebuild_region: a 9 x 9 chunk copy from source chunk 193,473
(1544-1615, 3784-3855), all four planes, unrotated. The player is on the same door tile in the copy,
facing west. One tick later:

- both leaves swing: inviswall 38848 on 1596,3819 and 1596,3820 (shape 0, rotation 0), the open
  leaves `arcquest_tower_door_left_open` (33573) at 1595,3819 rotation 3 and `…_right_open` (33571)
  at 1595,3820 rotation 1, private synth `nicedoor_open` (81); the player walks one tile west and the
  closed leaves are back two ticks later;
- a Tower Mage says "Somebody deal with these souls!" in the chatbox (head 8510, chatang1 614);
  its continue appears two ticks later.

At stage 5 and after, the real door is the same pass-through gate both ways (player on the doorway
tile, swing and synth 81 on the next tick, doors back two ticks later).

**The fight in the copy**, spawned with the copy (1002943 tick 1014):

| NPC | Tile | Fights |
| --- | --- | --- |
| Tormented soul 8512 | 1588,3822 | the player (turns to them 2 ticks after the build) |
| Tormented soul 8513 | 1588,3817 | Tower Mage 8509 at 1588,3815 |
| Tormented soul 8513 | 1582,3827 | Tower Mage 8511 at 1583,3827 |
| Tormented soul 8513 | 1576,3825 | Tower Mage 8510 at 1574,3825 |
| Tormented soul 8512 | 1574,3812 | Tower Mage 8507 at 1573,3815 |
| Tower Mage 8508 | 1578,3808 and 1579,3834 | nobody |
| Tower Mage 7052 | 1597,3818 and 1597,3821 | guards outside, facing east |

A soul on a mage strikes every 4 ticks: seq 5532 (`ghost_update_normal_attack`), area sound 436
(`ghost_attack`, range 12) on the soul's tile, a blocked 0 hitsplat on the mage (type 12/13, its
health bar staying full) and the mage shouting one of "Clear off!", "Get out of it!" or "Somebody
deal with this!" on the same tick. Their beats are offset: the soul at 1582,3827 strikes on build
tick 0, those at 1588,3817 and 1576,3825 on tick 1, the one at 1574,3812 on tick 2. The mages walk
about and the souls keep beside them. A soul the player attacks fights back as any monster does.
The stage goes 4 → 5 a tick after the fifth death.
No recording leaves the copy by the door. Ours: stepping back out through the doorway ends the copy and
puts the player on the real tile it stands for, so they are never left in an empty copy of the city.

**Stairs.** At stage 4, "Climb" on the lower stairs sends the game message "You should deal with the
tormented souls before going upstairs." and the player's chat line "I should probably deal with these
souls first." (chatneu1). At stage 5 the climb leaves the copy (rebuild_normal): from either staircase and
any tile, every recording lands on 1580,3820,1 facing west (1579,3820) on the rebuild tick (local 1002701 tick
14929, 1002734 tick 4653, 1002943 tick 1168). Only the real-map stairs keep the player's row (1580,3818-3820,1).

**Lord Trobin.** The cache gives the entranced Lord Trobin (8504, reached through multinpc 8624) no
chathead models; his other forms 8505, 10961 and 10962 share model 36355. The only captured Trobin
talk is on multinpc 8625 → 8505, with `if_setnpchead 8625`. Ours: the entranced Trobin's lines use
8505's head; nobody recorded talking to him entranced.

**Mount Karuulm rocks (34396/34397).** Every recorded climb is upward, and every exactmove faces north
(angle 1024) with `human_climbing_loop` and the BUSY varbit (12393) on for the climb:

| Rocks | Moves | Sound |
| --- | --- | --- |
| lower, up | 1324,3777 → 3785 over 120 cycles; animation resets 5 ticks after it starts | `climbing_loop` (2454) x5, delay 5 |
| upper, up | 3787 → 3790 over 60 cycles, walk to 3791, 3791 → 3795 over 90 cycles | 2454 x3, then x4, delay 5 |

No recording climbs down. Ours: the climbs down face the mountain (north) too, as players report
and as the Wyrmscraig cliff is captured both ways, and keep their old animation and speeds.

**Item 1 (Library doors)** is the Arceuus colour double doors 28456-28463 (the Library's ground floor
has pairs at 1623,3807-3808, 1632-1633,3817, 1634-1635,3798 and 1642,3805-3806), which #6543 made
turn on their own tiles as captured. **Item 6** (Karuulm elevator) is #7563.
