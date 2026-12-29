---
quest: A Kingdom Divided
key: a_kingdom_divided
status: in-progress
tested: 2026-11-03
tester: agent
model: DeepSeek V4.1 Flash
commit: e21c6b5f1
cache: osrs-241_2026-10-20
start: fresh
travel: not run
---

# A Kingdom Divided

Source/cache and Quest Helper audit, and since 22 December 2026 two recordings of the quest on
rsprox.com (rev 243): `832babad1e2b4c2d95c87d16d32050e7`, from the start (tick 1804) to a death to
the Judge of Yama (3162), and `9405d6837b8244138374f753124a1f84`, from the Judge's portal (3936) to
completion (16080). They are two sessions, most likely of one account. rsprox.net has none (search
note below). A full native route was not replayed.

## The Judge of Yama

`plugins/quests/akd/Judge.AKingdomDivided.js`, from both recordings (fight A ticks 2818-3162, fight B
3936-4181); each fact below is in both unless it says otherwise.

| What | Recorded |
| --- | --- |
| Where | a copy of the pier at 1616,5888; he stands on 1658,5918, the player starts on 1676,5920 |
| In by his last line | A: continued at 2821, on the pier and able to act at 2822, first wave 2824 |
| In by the docks' portal | B: "Are you sure you want to enter the portal?" Yes at 3944, on the pier 3947, able to act 3949, first wave and boss bar 3951 |
| His turn | beside him a swing (9043), then 4 ticks; otherwise a wave (69), then 6 ticks |
| A wave | three fires (10939) on four rows, one row free; x 1663 to 1688, a tile a tick; gone 27 ticks after they appear |
| A fire's hit | the tick after it meets the player: 16-20 in 20 of 21 hits (the other took the 5 hitpoints left), through Protect from Melee; then 1 or 2 a tick for 5 ticks |
| A fire's sounds | 5020 with the hit; 4827 (delay 30) with the hit and each burn but the last, so a tick ahead of every burn. A: they go on while the player dies (3156-3161) |
| In view | he and every fire, from the arrival tick to the pier's far end (the large NPC update); a fire moves by an in-view teleport each tick |
| The kill | B: 0 hitpoints 4174, death 9042 at 4175, the quest moves on at 4179 |

**He throws the player back up the pier**, three times in each fight. On his turn he casts (69, sound 201); a tick later
the player is on x 1676 with 1911 and sound 198, on row 5918, 5921 and 5918 in A and 5919, 5920 and 5919 in B, and whatever
they were doing is over; his next turn, a wave, is 3 ticks after the cast (A 2888, 2987, 3138; B 3997, 4062, 4107).

He does it on his first turn at 75%, 50% or 25% of his 260 hitpoints or less. **The quarters are fitted, not read**: the
throws bound the three to 189-211, 129-134 and 64-67, and the quarters are 195, 130 and 65. A hit that lands on the tick
of his turn does not count for that turn: he still swings at A 3134 (80 to 64), B 3993 (212 to 189) and B 4058 (143 to 124),
and throws on the next. A fight with a weak weapon would settle the exact hitpoints.

Ours, for the throws: a hit that passes two quarters is one throw; the row is any of the four, evenly; a player who isn't
beside him on that turn is thrown too; fires already on the pier go on (none was on it at a recorded throw); and there is no throw if
the player or he is dead by the tick it would land.

Ours, for the fires: a fire and its burn count as combat for a logout, as his melee does. A player who has left the pier earlier
in the tick (a teleport, a respawn) is hurt by nothing more.

Ours, not recorded: that no prayer but the recorded Protect from Melee softens a fire, that a run
through the wall is judged on the row of its first step (three passes recorded), what a logout
does (saved beside the portal), and that he counts as killed when the player dies with him, or dies or teleports away
during his death animation: the player's own death then runs its course, with the grave beside the portal.

## Xamphur

`plugins/quests/akd/Xamphur.AKingdomDivided.js`, from `9405d6837b8244138374f753124a1f84` ticks 7666-8285, the one
recording of him. 7930 is the tick the player can act on.

| What | Recorded |
| --- | --- |
| Where | a copy of the laboratory at 3008,5888; the player on 3032,5934, he on 3031,5931 (3x3) |
| The door | 7673: the key's box, sounds 2419 and 54, varbit 94; "Go through the door?" 7677; "Yes." 7680, dark; 7682 a copy of the laboratory at its entrance, 3043,5895, varbit 96, with the gate 41877 on 3043,5912 (the gate 41903 on 3032,5925 and the table 28366 on 3037,5926 come into view at 7715); the minimap stays on; free to act 7683 |
| The gate | 7733, varbit 98, dark; 7735 a new copy, the player on 3040,5921 behind it; 7736-7741 a step a tick to 3034,5922, the light back at 7737; the voices 7744 |
| First visit | 7862-7866 Veos brings the player in, to 3032,5934 of the same copy; "Veos?" 7869; he walks up 7881-7883; changes 7921 (10953) and 7925 (10954); fight 7930 |
| Faces | every line's chathead and its animation as recorded |
| His turn | first 7932, then every 5 ticks: a grasp (9064, spot 1915, sounds 5002 and 5014), its damage on the same tick; 0-3 through Protect from Magic |
| Specials | after 7 grasps, then after every 9: 7967 pursuing, 8017 summoned, 8069, 8119, 8171, 8221 by turns, each with one of five lines |
| Pursuing hands | 14, a tick apart from the third tick on, where the player ended the tick before (spots 1919 and 1918, sound 5004) |
| Summoned hands | 2 ticks after the cast, at his sides as he faces; he is 10956 while they live; a swing every 4 ticks; removed 3 ticks after the killing hit; his next turn 3 ticks after he has them back |
| Beaten | 8225: healed to 450 at +1 with his line, 9069 at +5 (his hands swing on), the player down at +7 (varbit 102), bar gone at +9, a new copy with two lizardmen at +11 |
| Awake | varbit 104, then the real laboratory on 3032,5938 |

From the Wiki, not recorded: a grasp's bind (one in ten), a hand's corruption (one in two), the Mark of Darkness, his
immunity to rings of recoil and the five lines' set.

Fitted or ours: the 0.2 share through Protect from Magic; the ticks of coming back in (the Judge's portal's); the bind's
graphic (1914, by its cache name); no special while an earlier one's hands are up; where the gate's options lead; that he
is walked through (the hands' recorded paths need it); a relog when knocked out plays the lizardmen again; once
unlocked the door leads straight in, without the box and the question; the doorway at the entrance leads back to the
temple; a player saved in the real laboratory before the table is moved to the temple door at login.

## Rose's diary

`plugins/quests/akd/Archive.AKingdomDivided.js`, from `9405d6837b8244138374f753124a1f84` (rev 243, a normal world), ticks 4865-4901.
It is the only recording of the pocket and the case.

| What | Recorded |
| --- | --- |
| In and out | Archeio's and Istoria's Teleport cast as they do outside the quest (4869, 4898): see [Tale of the Righteous](../tale-of-the-righteous/README.md) |
| Istoria's pocket | "You attempt to pick Istoria's pocket." as the player gets there (4878), and a tick later "You pick Istoria's pocket.", animation 881, sound 2581, the key and stage 32; both lines are spam |
| The display case | two ticks after the last step (4886, 4888, the arrive delay): the key becomes the diary, stage 34, sound 2419 and an item box, "You unlock the display case and find a diary." |

The cache (varbit 12296) shows Istoria's Pickpocket at 30-32 and the case's Search at 30-34. The Wiki has a lost key stolen
again (Bluish key) and a lost diary taken from the case again until Martin has it (Display Case).

Ours, not recorded: what is said for a second key, a full inventory, a case without the key or with no diary left; that a
diary in the bank counts as the player's and a key there does not; that a diary taken again comes with the same words and sound; that the key can be used on the
case; and that the diary's Inspect, whose words are the Wiki's, is an item box as the receipt's is. Martin still takes the
quest on at 34 from a player who no longer has the diary.

## Findings

- **fixed, helper not checked again** The durable stage ladder uses eight values that the native quest never
  holds: `1` (started), `11` (Fullore in Kingstown), `25` (Fullore outside), `35` (note found),
  `57` (assassin), `65` (settlement panel done), `67` (Faun talk) and `119` (lookout).
  `::quest a_kingdom_divided <stage>` at each of those values leaves the pinned Quest Helper
  with **no step** (`helperStatus: unavailable`), because its `loadSteps` keys are the even
  values 0-150 and the cache's 12296 transform thresholds are even too. Every even durable
  stage does resolve a helper step. Those eight, and five others, are now sent as the value the
  two recordings above have at that point (`NATIVE_STAGES`; see Wire below).
- **checked** In the 2026-11-03 audit the durable stage was sent straight to varbit 12296.
  Every even durable stage matches its helper key; the completion stage 150 equals the
  cache DB row 81 completion threshold 150.
- **checked** Login re-sends the stage-driven transform varbits: `tomas_lawry_location`
  (12144), `piscquest_queen_vis` (12145), `orson_lookout` (12311), the five `*_helped` bits
  (12318-12322), the receipt/confirmation/map/order/lie clue bits (12298-12302) and the
  funeral flag (12310). The Quest Helper's conditional steps read these, and the stage sweep
  found no disagreement at an even stage.
- **differs** Varbit 12296 live, by twos: 2 at the start (fight A's recording, tick 1804), 4 (1857), 6 (2030),
  8 (2043), 10 (2176), 12 (2442), 14 (2460), 16 (2633), 18 (2818); then in B's 20 (4179), 22 (4181), 24 (4298),
  26 (4488), 28 (4620), 30 (4743), 32 (4879), 34 (4888), 36 (5012), 38 (5045), 40 (5060), 42 (5078), 44 (5268),
  46 (5346), 48 (5392), 50 (5395), 52 (5399), 54 (5446), 56 (6150), 58 (6205), 60 (6249), 62 (6266), 64 (6294),
  66 (6301), 68 (6333), 70 (6477), 72 (6516), 74 (6597), 76 (6742), 78 (6759), 80 (6845), 82 (7012), 84 (7185),
  86 and 88 (7401), 90 (7511), 92 (7640), 94 (7673), 96 (7682), 98 (7733), 100 (7920), 102 (8232), 104 (8272),
  106 (8302), 108 (8523), 110 (8656), 112 to 120 as each House joins (8816, 8984, 9124, 9330, 9544). 122 to 146 were
  not read; 148 (15981), 150 (16080). Ours holds only some of these.
- **differs** At completion (16080) live gives the Book of the Dead and the lamps itself; ours has the player ask
  Fullore. The scroll reads "2 Quest Points", "The Book of the Dead", "2 Antique Lamps", "Kourend Castle Respawn
  Point", "Additional Arceuus Spells", with item model 25821 at zoom 400 and 78,128. Jingle 153.
- **unchecked** The dialogue has not been compared with the two recordings line by line.

## Capture-search note (rsprox.net)

Searched `type 14` text `A Kingdom Divided` (34 submissions, all revision 230, May 2025) and
`new quest` (the same 34). Every match is the Yama warning sign: submission 2954 decoded to
`IfSetText interfaceId=378 componentId=6` ("Yama awaits those who have completed A Kingdom
Divided..."). None is the quest's own start/completion message. The archive also returned
**0** for varbit 12296, varbit 12297-12302/12311/12318/12319, varp 3063, NPC 10928 (Tomas
Lawry), 10890 (Martin Holt), 10922 (Fullore), 10943 (Orson) and 11112 (Istoria). Submission
2954 `rsprox-2954.bin` SHA-256 is not committed; it was decoded only to identify the sign.

## Runs

### 2026-11-03 — source/cache/helper audit

- **Start:** none played. A fixture account was moved through every durable stage with
  `::quest` to compare the wire value and the helper step; it is not a playthrough.
- **Wire:** varbit 12296 `akd` in varp 3063 bits 0-8; cache DB row 81 completes at **150**.
  The stages were sent unchanged then: `0, 1, 10, 11, 12, 18, 22, 24, 25, 30, 34, 35, 36, 42, 50, 52,
  56, 57, 58, 60, 62, 64, 65, 66, 67, 70, 74, 78, 82, 84, 88, 90, 92, 94, 104, 106, 110, 119,
  122, 138, 146, 148, 150`. 22 is the Judge of Yama's kill, and 24 the end of the meeting with
  Councillor Andrews that follows it (recording B, ticks 4181 and 4298). Since then
  `NATIVE_STAGES` (`AKingdomDivided.Quest.js`) sends these as the value live has there, and
  every other stage as it is:

  | Stage | 1 | 11 | 12 | 25 | 35 | 36 | 56 | 57 | 65 | 66 | 67 | 82 | 119 |
  | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
  | Sent | 4 | 10 | 14 | 26 | 38 | 40 | 54 | 56 | 66 | 68 | 68 | 80 | 120 |

- **Rewards (source):** 2 Quest Points, the Book of the Dead and two antique lamps (10,000 XP
  each, level 40+); the plugin matches the Wiki. Not observed live.
- **Not checked:** the whole route (Martin Holt, Tomas Lawry's house, Fuggy, Judge of Yama,
  Rose's diary, Forthos/Settlement/Faun puzzles, Orson, Kaht B'alam, Xamphur, the five House
  tasks), rewards, repeat/relog, recovery, post-quest dialogue, visuals and jingle.
