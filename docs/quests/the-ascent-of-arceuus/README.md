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

## Public recordings

All on rsprox.com, normal worlds, each playing the whole quest:

| Recording | Date | Revision | World | Quest |
| --- | --- | --- | --- | --- |
| [f9557f42](https://rsprox.com/recordings/f9557f420da644d390b337c3608a4ee9/?from=14370&to=14430#t14416) | 2026-11-17 | 242 | 309 | ticks 14370-16186 |
| [3191da84](https://rsprox.com/recordings/3191da8428044e688cba2c652e1a1eee/?from=3910&to=4020#t4005) | 2026-11-20 | 242 | 439 | ticks 3910-6545 |
| [58d96786](https://rsprox.com/recordings/58d96786c5ea4535bc5b0f6f51a45e55/?from=575&to=640#t628) | 2026-12-08 | 243 | 343 | ticks 575-2415 |
| [c8df92f4](https://rsprox.com/recordings/c8df92f4cf4b4463ae64a527ce666da5/?from=382&to=445#t438) | 2026-12-19 | 243 | 620 | ticks 382-1937 |
| [ec0ac4a8](https://rsprox.com/recordings/ec0ac4a8dcc448f7881f9295ec3c5f49/?from=3080&to=3150#t3139) | 2026-12-21 | 243 | 464 | ticks 3080-5030 |
| [521d9861](https://rsprox.com/recordings/521d9861c8cf4d6b88f819b244ae9ee6/?from=275&to=340#t333) | 2026-12-21 | 243 | 438 | ticks 275-1885 |

The first three are the captures the sections below name local 1002701, 1002734 and 1002943: the same ticks.

## Findings

- **fixed** Sins of the Father's condition handler overrode Mori's requirements check; now scoped to Sins' nine condition IDs.
- **fixed** Grave loc 34602 (4x2 parent of a 1x1 child) was unreachable until the shared MovementQueue footprint fix.
- **open** A later post-quest walk did not find Mori; a later note says that route was on plane 0 while Mori is on plane 2.

## The grave and the trail

The six recordings agree on all of this; the tile where the soul jumps out varies. T is the tick after the player's last
step (or, for a player already beside it, the tick the click acts). On these ticks live also re-sends its recent-quests varp
6230 with each stage and `busy` around the grave's box, which the server does not send.

- **The grave** (34602) at stage 8: on T from beside it (58d96786 tick 1568, 521d9861 tick 1275), on T+1 after a walk (c8df92f4 tick 1334,
  ec0ac4a8 tick 4294): varbit 7856 8 → 9, trail varbit 7859 and the message box "The grave is empty but it looks to have
  been disturbed recently. There are some tracks leading away from it."
- **Each stop** (34622 at 1335,3743; 34623 at 1317,3750 and 1305,3750; 34621 at 1287,3750; 34624 at 1285,3737; 34625 at
  1281,3725): `hunting_searching_bushes` (5216) on T (ec0ac4a8 tick 4339, 521d9861 tick 1313) or T+1 after a walk (c8df92f4 tick 1356), the
  find two ticks after it: the next trail varbit and "The plant has been disturbed recently. Something came this way."
  ("The tree stump…" at 34621). Varbit `busy` is on from T+1 to the find.
- **The last stop**: varbit 7856 9 → 10, "A trapped soul that was lurking in the plants jumps out and attacks you!", the
  Trapped soul (8514) facing south under a hint arrow (varbit 14192 to 7); it strikes a tick later (c8df92f4 tick 1435,
  521d9861 tick 1384). Inspecting the plants
  again meanwhile: "You can't do that while you're under attack!" (ec0ac4a8 tick 4423 and three more).
- **Where it jumps out**, by the tile searched from: 1283,3725 → 1283,3727 (c8df92f4) and 1284,3727 (ec0ac4a8);
  1282,3727 → 1281,3727 (58d96786) and 1283,3729 (3191da84); 1281,3727 → 1282,3729 (f9557f42); 1280,3726 → 1281,3727
  (521d9861). So it is not one tile. As recorded: within two tiles of the player, and beside them, striking, one step later.
  How live picks among such tiles is not shown; ours takes any of them with the same chance, on whichever side of the plant
  the player is. A player who logs in with the soul out finds it at 1281,3724, where it always stood (ours).
- **Who sees it**: everyone. 69c9c9da099a4a46807693a128acd551 (19 December 2026, normal world) shows another player's at
  1281,3727 from tick 2923. Ours: only its owner can fight it.
- **Its death** frees it whatever kills it: stage 11 on the tick it leaves the world (c8df92f4 tick 1458, 521d9861 tick
  1408), also for a ring of recoil or Vengeance, which give nobody the kill. It is immune to poison and venom. Live plays
  `zombie_death` (922) and takes six ticks from the killing hit to its removal (521d9861 ticks 1402-1408); ours has no
  sound and takes three.
- **No public recording** inspects a stop out of order or a second time, or the grave again, or leaves during a search or
  the fight. Ours: the first three do nothing, and a player gone, moved or dead by the end of a search finds nothing.
- **Open, from the Wiki** (page The Ascent of Arceuus): "The Trapped Soul will crawl back into the bush if you run out of
  sight of it. The Trapped Soul will disappear if you take too long to kill it". No public recording shows either, and
  the Wiki gives no distance or time. Ours: the soul stays.

## Runs

### date not recorded · agent · model not recorded

- **Source:** issue [#728](https://github.com/RSPSApp/tsps/issues/728) active (q003); moved here from its ledger on 2026-10-29. Proven against plugin hashes, not a commit, so a later plugin change is not flagged automatically.
- **Start:** checkpoint: fresh stage-0 prefix to stage 8, resumed after a later server restart.
- **Result:** varbit 7856 = 14; QP +1, Hunter +1,500 XP, Runecrafting +500 XP, coins +2,000.
- **Checked:** repeat (no duplicate reward), page use/replay persisted, save history, logout/offline.
- **Not checked:** Full-bag, ambient Mori recovery and overlay unchecked; Post-quest dialogue and lost-page recovery unverified; Later plugin edits and uncovered recovery need rechecks.
- **PRs:** [#1093](https://github.com/RSPSApp/tsps/pull/1093).


## The rocks and the device

- **Which rock**: varbit 7865 says where the device is, set with stage 12. 1 is the rock at 1722,3881 (smashed there in
  c8df92f4 tick 1782, ec0ac4a8 tick 4781, 58d96786 tick 2202, f9557f42 tick 16001 and 521d9861 tick 1725), 2 the one at 1713,3892 (3191da84
  tick 6262). The first 66 recordings a search for the varbit lists, all of accounts past the quest, have 1 (24) or 2
  (42), none 0 or 3; the rocks at 1706,3888 and 1713,3875 were empty each time. Ours: either is as likely.
- **An empty rock**: the message box "You inspect the rocks but find nothing of interest." the tick after the last step
  (c8df92f4 ticks 1760 and 1771, 521d9861 ticks 1701 and 1712, and eleven more).
- **The device**: on that same tick varbit 7856 12 → 13, varbit 12147 (`trobin_arceuus_tower_vis`) 0 → 1, `glass_break`
  (2127) and an item box with the Dark relic (21027) at zoom 400, "You inspect the rocks and find a strange device hidden
  amongst them. You smash it."; then the player's line.
- **Lord Trobin** awake is the map's second one (8625 at 1577,3820, shown as 8505 by varbit 12147; c8df92f4 tick 1856),
  in place of the entranced one (8624).
- `busy` goes on a tick after each box and off as it closes (c8df92f4 ticks 1761-1764), as around every conversation;
  the server sends it for none.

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

## The lines that move the quest on

Varbit 7856 changes on the tick the line shows, in all six recordings (ticks of c8df92f4):

| Line | Stage | Tick |
| --- | --- | --- |
| Mori: "Thank you... Could you head to Kourend Castle…", with "You've started a new quest: The Ascent of Arceuus" | 0 → 1 | 438 |
| Councillor Andrews: "If I could do something, I would…" | 1 → 2 | 514 |
| Mori: "He'll be in the Tower of Magic, north west of here." | 2 → 3 | 639 |
| Asteros: "Alas, whatever happened seemed to cause them great pain…" | 5 → 6 | 896 |
| Player to Asteros: "I'd better not waste any time then." | 6 → 7 | 979 |
| Kaal-Mej-San: "Free this soul. In return, we will provide our help." | 7 → 8 | 1268 |
| Player to the Tasakaal: "So I just have to go to the Dark Altar…"; the six trail varbits back to 0, and 7865 set | 11 → 12 | 1630 |

On these ticks live also re-sends its recent-quests varps (6230, and with the start 6231 to 6236), and `busy` is on from
the tick after each talk opens until it closes; the server sends neither.

No public recording leaves Asteros half-way. Ours: at stage 6 he has his whole talk again; the Tasakaal have theirs at 6
as at 7.

## Tower of Magic, Lord Trobin and Mount Karuulm — issue #5158 items 1-3, 5-7

Facts from rsprox captures local 1002701, 1002734 (rev 242) and 1002943 (rev 243), three
full runs of the tower, and the rsprox.net index for Mount Karuulm (`mount_karuulm_shortcut_rocks_low` 34397 in 25 recordings, `mount_karuulm_shortcut_rocks` 34396 in 10, rev 227-243).

**Tower Mage (7052) at stage 3.** The talk is the player's "I need to speak to Lord Arceuus.",
the mage's "We're currently facing an issue…", the player's "But it's important…" and the mage's
"A death? … You'd better go in." The quest varbit `arcquest` (7856) goes 3 → 4 as that last line
shows, and its continue closes the chatbox: the talk has no question (58d96786 tick 1006, ec0ac4a8 tick 3542,
f9557f42 tick 14783 and 3191da84 tick 4493). A click on the door at stage 3 starts the same talk, and there its
continue brings the door's "Are you sure you want to enter the Tower of Magic?", whose "Yes." goes in (c8df92f4 ticks
717-740, 521d9861 ticks 656-679). With stage 4 live also re-sends its recent-quests varp 6230, which the server does not.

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
health bar staying full) and the mage shouting "Clear off!", "Get out of it!" or "Somebody deal with this!" on the
same tick. Those three are the only shouts in the five public fights
([f9557f42](https://rsprox.com/recordings/f9557f420da644d390b337c3608a4ee9/?from=14792&to=14892) ticks 14792-14892,
[3191da84](https://rsprox.com/recordings/3191da8428044e688cba2c652e1a1eee/?from=4502&to=4623) 4502-4623,
[58d96786](https://rsprox.com/recordings/58d96786c5ea4535bc5b0f6f51a45e55/?from=1014&to=1139) 1014-1139,
[ec0ac4a8](https://rsprox.com/recordings/ec0ac4a8dcc448f7881f9295ec3c5f49/?from=3552&to=3637) 3552-3637 and
[c8df92f4](https://rsprox.com/recordings/c8df92f4cf4b4463ae64a527ce666da5/?from=739&to=829) 739-829; 364 shouts
in all). The transcript's Overhead dialogue lists two more, "Someone sort out these souls!" and "We need to deal
with these souls!", which none of those fights shows, so they are not played. Ours: the line is picked at random.
Their beats are offset: the soul at 1582,3827 strikes on build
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
8505's head. Clicked at stage 5, he says nothing: the player's "Lord Arceuus?" (chatquiz1) is answered by Asteros, "I'm
afraid my father is deep in concentration and is unable to talk." (chatneu2), whose own talk follows. The
player goes up to him as it starts and the two face each other: from 1579,3820 to 1580,3820 (c8df92f4 ticks 865-874) or
1580,3819 (521d9861 ticks 809-818). `busy`, on during these talks, is not sent. Ours: the same at stages 6 to 12, and
before stage 5 he keeps his usual page.

**The end.** On the tick Lord Trobin's "For now though…" is continued, in all six recordings (c8df92f4 tick 1925,
521d9861 tick 1875):
varbit 7856 13 → 14 and 7857 (`arcquest_reward`) 0 → 1, the page and 2,000 coins, both experience drops, jingle 153 and
the scroll: "1 Quest Point", "2,000 Coins", "1,500 Hunter XP", "500 Runecraft XP", "A Memoir Page", with object 22778
(`arcquest_altar_dummy`) at zoom 400, placed at 78,128. Closing the scroll brings "Now, can I help you further?"
(c8df92f4 tick 1927, 521d9861 tick 1877, ec0ac4a8 tick 5024, 58d96786 tick 2409, f9557f42 tick 16186, 3191da84 tick 7593) and that his usual menu (c8df92f4 tick 1930, 521d9861 tick 1880). Ours: only within ten tiles of
him. All six close it with its button or the rating prompt's; no public recording closes it another way. Our choice there:
it closes, and he asks nothing until he is talked to.

On the scroll's tick live also re-sends its recent-quests and recently-completed varps (6230 to 6234, 6237, 6238). That is
shared quest code and not sent. Nor is `busy`, on around his talk.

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

## Chat heads

The six recordings show 157 lines of the quest's page, all with the same head wherever they are shown;
`server/plugins/quests/data/ascent-of-arceuus-chatheads.json` has them by speaker and words, and one more: Kaal-Mej-San's
"The human returns." (8286), which 9405d6837b8244138374f753124a1f84 (revision 243, world 322, normal) has at ticks 11860
and 12110, in A Kingdom Divided. Those seven are the only recordings on rsprox.com in which any of the quest's eight
speakers has a line. On rsprox.net the quest's name is in recordings 727 and 1512, and neither shows the quest:
727 stays at the Wintertodt camp, where Ignisia names it, and 1512 picks the Trapped Soul's dream in the Nightmare Zone and
leaves it before any soul appears. All of the three Tasakaal's
use `tasa_kaal_chathead_ready` (8286) and Lord Trobin's `arceuus_lord_ready` (8202). Inferred: a recorded line has its
head in a talk none of them shows too ("Hello again." to Mori before Councillor Andrews). Lines none of them shows keep
the head they had. `busy`, on from the tick after a talk opens until it closes, is not sent.
