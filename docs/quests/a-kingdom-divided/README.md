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
| The kill | B: 0 hitpoints 4174, death 9042 at 4175, the quest moves on at 4179 |

**Not modelled: he throws the player back up the pier.** On his next turn once his hitpoints are low
enough he casts (69, sound 201) and the player is on x 1676 a tick later, three times in each fight.
The hitpoints he does it at are only bounded: the first between 189 and 211 of 260, the second between
129 and 134, the third between 47 and 67. A fight in which his hitpoints fall in small steps would settle it.

Ours, not recorded: that no prayer but the recorded Protect from Melee softens a fire, that a run
through the wall is judged on the row of its first step (three passes recorded), and what a logout
does (saved beside the portal).

## Findings

- **open / unverified** The durable stage ladder uses eight values that the native quest never
  holds: `1` (started), `11` (Fullore in Kingstown), `25` (Fullore outside), `35` (note found),
  `57` (assassin), `65` (settlement panel done), `67` (Faun talk) and `119` (lookout).
  `::quest a_kingdom_divided <stage>` at each of those values leaves the pinned Quest Helper
  with **no step** (`helperStatus: unavailable`), because its `loadSteps` keys are the even
  values 0-150 and the cache's 12296 transform thresholds are even too. Every even durable
  stage does resolve a helper step. Changing the wire mapping to round those eight states to
  the next native value would fix the blank panel. The two recordings above now show the native
  values; the change is a follow-up of its own.
- **checked** `varbitValue` is not defined, so the durable stage is sent straight to varbit
  12296. Every even durable stage matches its helper key; the completion stage 150 equals the
  cache DB row 81 completion threshold 150.
- **checked** Login re-sends the stage-driven transform varbits: `tomas_lawry_location`
  (12144), `piscquest_queen_vis` (12145), `orson_lookout` (12311), the five `*_helped` bits
  (12318-12322), the receipt/confirmation/map/order/lie clue bits (12298-12302) and the
  funeral flag (12310). The Quest Helper's conditional steps read these, and the stage sweep
  found no disagreement at an even stage.
- **unchecked** The exact wire value at each stage transition, the quest's start/completion chat
  text, its reward scroll wording, and the shared-NPC transforms over time have not been compared
  with the two recordings yet.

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
  Stages are sent unchanged: `0, 1, 10, 11, 12, 18, 24, 25, 30, 34, 35, 36, 42, 50, 52, 56,
  57, 58, 60, 62, 64, 65, 66, 67, 70, 74, 78, 82, 84, 88, 90, 92, 94, 104, 106, 110, 119,
  122, 138, 146, 148, 150`.
- **Rewards (source):** 2 Quest Points, the Book of the Dead and two antique lamps (10,000 XP
  each, level 40+); the plugin matches the Wiki. Not observed live.
- **Not checked:** the whole route (Martin Holt, Tomas Lawry's house, Fuggy, Judge of Yama,
  Rose's diary, Forthos/Settlement/Faun puzzles, Orson, Kaht B'alam, Xamphur, the five House
  tasks), rewards, repeat/relog, recovery, post-quest dialogue, visuals and jingle.
