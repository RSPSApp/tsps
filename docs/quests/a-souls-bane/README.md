---
quest: A Soul's Bane
key: a_souls_bane
status: passed-with-issues
tested: 2026-12-13
tester: agent
model: claude-opus-5-5
commit: 9ace066641
cache: osrs-242_2026-11-03
start: fresh
travel: travel_to
---

# A Soul's Bane

Rebuilt on a recording of the whole quest (revision 243, 13 December 2026, `ASoulsBane.bin`) and checked against the
Wiki's [quest page](https://oldschool.runescape.wiki/w/A_Soul%27s_Bane) and
[transcript](https://oldschool.runescape.wiki/w/Transcript:A_Soul%27s_Bane). The code is in
`server/plugins/quests/soulsbane/`, wired by `quests/SoulsBane.Quest.js`.

## Stages

Varbit 2011 (`soulbane_prog`, varp 709): 1 accepted, 2 room of anger, 3 anger done, 4 room of fear, 5 fear done,
6 room of confusion, 7 confusion done, 8 room of hopelessness, 9 bridge of hope, 10 Tolna, 11 Tolna is human,
12 back at the surface, 13 complete. A room left unfinished starts again; a finished one leads on. A room's closing
scene that was not watched to the end plays when its way out is used (varbit 2560).

## Findings

- **fixed** The rift was played in the shared cave. Each room is now the player's own copy of its real map.
- **fixed** The room of anger paid combat XP and counted 500 per kill. It pays none but the 40 Attack XP at the end, and
  the bar counts the damage dealt, to 1,500.
- **fixed** The cut scenes, memories and their voices, cameras, sounds and jingles were missing or approximate.
- **fixed** The 39 training beasts stood outside the rift's map. They now stand in the caves the rope leads to.
- **fixed** A click during a cut scene could leave the player held for good. As the Wiki warns, it now puts them out at the rift,
  and the scene plays again.
- **checked** The rage bar (varbit 2036) counts a killing hit in full, beyond what the monster had left of its 200 hitpoints.
  From the recording:

  | Tick | Monster | Bar, killing hit | Added by it before | Added in all |
  | --- | --- | --- | --- | --- |
  | 355 | bear | 178 to 206 | 178 | 206 |
  | 399 | unicorn | 396 to 416 | 190 | 210 |
  | 554 | rat | 199 to 235 | 199 | 235 |
  | 635 | bear | 433 to 448 | 198 | 213 |
  | 716 | goblin | 635 to 670 | 187 | 222 |
  | 781 | goblin | 860 to 891 | 190 | 221 |
  | 845 | unicorn | 1082 to 1126 | 191 | 235 |
  | 894 | unicorn | 1306 to 1340 | 180 | 214 |

  The player left after the first two, which reset the bar. It filled at 1,517 on the seventh monster of the second visit,
  within the Wiki's 7-8 kills.
- **fixed** Tolna's heads waited to be attacked when the player was over twice their level (46) or had built up
  tolerance (issue 8179). In the recording the east head shoots (projectile 640, tick 3206) as the chamber fades in, and
  on re-entry two heads fire at tick 3300 before the player's first click on one (3301), so the heads now attack on
  sight. The recorded players were combat 80 and 92, inside the level gate: the bypass above twice the heads' level
  rests on the Wiki (`aggressive = Yes` for all three heads, a boss).
- **checked** The heads' lines in the chamber's cut scene ("Why should I speak to you?" and the rest) have no chathead:
  the recording shows each in a message box (interface 229, ticks 3139-3198), and the Wiki's transcript gives them no
  speaker.
- **open** Two of the six holes' reaper landing tiles are inferred: the recording's player never found one there.
- **open** Wiki and recording differ on Tolna's ranged head: the recording's shots are 6 ticks apart, the Wiki says 5.
  The Wiki's speeds are used for all three heads.
- **open** The Wiki gives the heads 37 hitpoints in one table and 80 in another; they have the cache's 37.
- **open** The Wiki's transcript has a stray "What's that?" after the room of fear's memory. The recording does not show it,
  and it is left out.
- **open** The journal's lines for the room of confusion's task, between two rooms and on completion were not in the
  recording and are ours.

## Runs

### 2026-12-13 — whole quest, fresh account

- **Start:** fresh account, `::tele 3312 3452 0` to the rift, the only teleport. Combat levels 70, a rope, a rune
  scimitar, armour and food were supplied by command. Invulnerability was on for the fights up to the bridge, and again
  for Tolna.
- **Route played:** Launa, the rope, all four rooms, the bridge, Tolna's three heads, the way up and back down at stage
  11, Brana, Tolna, the surface hand-in. Stages 0 to 13 in order.
- **Rewards:** 1 Quest point, 500 Defence XP, 500 Hitpoints XP, 500 coins.
- **After:** Tolna's repeat talk, a relog, the warning sign, the rope down to the training caves and a fight there.
- **Other paths:** relogging at stages 3 and 11, logging out in a scene, leaving the room of anger with a rack weapon,
  and dying there. The weapon stayed below each time.
- **Not checked:** the scenes in the real client.

### 2026-11-03 — fresh start check

- **Start:** fresh account, `::tele 3310 3452 0` to the rift east of Varrock (the only
  teleport). A rope (954) and an iron scimitar (1323) were supplied as declared setup items;
  the rope is a quest item but was not gathered on the route.
- **Route played:** talked to Launa through the story and answered `Yes` to
  "Would you like me to go down to look for your husband and son?"; used the rope on the rift
  at 3310,3452. The stage went **0→1** on the accepted offer, then **1→2** and
  `soulbane_rifttrope_pres` (2032) **0→1** when the rope was used; the player was in the rage
  room (`soulbane_prog` 2). HP went 10→9 after entering.
- **Result:** start dialogue, the stage-1 wire value and the rope bit match the plugin's
  designed transitions. The run stopped at the rage room; no combat, room clear, reward or
  completion was played.
- **Not checked:** the rest of the route (rage/fear/confusion/hopelessness, Tolna, surface
  hand-in), rewards, repeat/relog, recovery, post-quest dialogue, visuals and jingle.

### 2026-11-03 — source/cache/helper audit

- **Start:** no full playthrough. A fixture account was moved through stages 0-13 with
  `::quest` to compare the wire value and the helper step; it is not a playthrough.
- **Wire:** varbit 2011 in varp 709 bits 0-4; captured/contract completion **13**. Values sent:
  `0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13`, unchanged.
- **Rewards (source):** 1 Quest Point, 500 Defence XP, 500 Hitpoints XP, 500 coins and
  Tolna's rift access; the plugin matches the Wiki. Not observed live.
- **Not checked:** the whole route (Launa, rope, rage/fear/confusion/hopelessness rooms, the
  three Tolna heads, the surface hand-in), the two room-restart cases, full-bag coins,
  repeat/relog, post-quest dialogue, visuals and jingle.
