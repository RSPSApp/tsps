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

## Recordings

Two public recordings play the whole quest, both revision 243 on normal worlds, and agree wherever both show a thing:

- rsprox.com [00053d5d](https://rsprox.com/recordings/00053d5da5cb4fbdbfb6a77609269945/?from=336&to=535) (13 December 2026, world 503), ticks 336-3381;
- rsprox.com [ef167fcf](https://rsprox.com/recordings/ef167fcf0e574c6e8a2779b2f3f738b0/?from=1652&to=1851) (20 December 2026, world 524), ticks 1652-4243.

A third, rsprox.net [3226](https://rsprox.net/download/3226) (revision 232, 4 September 2025, normal world 367), shows the rift after
the quest and nothing of the quest itself: Tolna's talk (ticks 9404-9411), two of the edges without a rope (8891, 9663), three climbs
down and three up (9999-10006 and 10126-10128, the first), seven of the eight training beasts fought (10751-12956) and the sign (13639).

Where they differ from the recording of the rebuild (`ASoulsBane.bin`) or the Wiki, the two public ones are followed. Not sent,
though they show it: `busy` (varbit 12393) in every talk, menu and scene; scripts 5931, 917 and 4871; varp 456 at the completion.

## Stages

Varbit 2011 (`soulbane_prog`, varp 709): 1 accepted, 2 room of anger, 3 anger done, 4 room of fear, 5 fear done, 6 room of
confusion, 7 confusion done, 8 room of hopelessness, 9 bridge of hope, 10 Tolna, 11 Tolna is human, 12 back at the surface, 13
complete. The quest starts with the player's "Don't worry. I'll investigate.", three lines after the answer, and the message
"You've started a new quest: A Soul's Bane" comes with it (00053d5d tick 395, ef167fcf tick 1714). A room left unfinished starts
again; a finished one leads on. A room's closing scene that was not watched to the end plays when its way out is used (varbit
2560).

## Findings

- **fixed** The rift was played in the shared cave. Each room is now the player's own copy of its real map.
- **fixed** The room of anger paid combat XP and counted 500 per kill. It pays none but the 40 Attack XP at the end, and
  the bar counts the damage dealt, to 1,500.
- **fixed** The cut scenes, memories and their voices, cameras, sounds and jingles were missing or approximate.
- **fixed** The 39 training beasts stood outside the rift's map. They now stand in the caves the rope leads to.
- **fixed** A click during a cut scene could leave the player held for good. As the Wiki warns, one that closes the scene's box now
  puts them out at the rift, and the scene plays again. Another box that takes its place ends the scene too, and stays. Ours (no
  public recording): that a death, a teleport or a move from elsewhere ends any scene on that tick, and that a line or question
  still on screen after one answers nobody. In a forced move that is from its start; a cut scene's player is put out once it has
  landed. A talk or question is over as well when another box, a main interface or an input prompt comes over it: that stays, and
  the next continue is its own.
- **checked** In a room, a player who clicks away from the last line gets the memory it leads to all the same (00053d5d ticks 869
  and 1947, ef167fcf tick 2608). The player is held from the last kill on.
- **fixed** The cut scenes' ticks, cameras, looks and heads, the player's walk to the heads (ef167fcf ticks 3991-3998) and up the path
  as the last one fades (ticks 4121-4123), and the scroll: the anger sword, zoom 400 at 78,128, jingle 152 (tick 4241).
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

  A kill counts, and is replaced, on the tick after its last hit, in every room. A slain bear leaves a unicorn at 3014,5228 and a slain
  unicorn a bear at 3023,5244 (six bears, seven unicorns). Ours (no public recording): that rats and goblins trade places the same way.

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
- **checked** A round of confusion beasts stands in new places each time: three are drawn at random, and the other two take the
  corners between the real one and the first illusion (all eleven rounds). None stands on a tile of another, as in all eleven.
  The box they are drawn from, x 3049-3066 and y 5189-5204, is that of the outermost recorded places.
- **checked** A hopeless creature shoots first in its first form, whatever the player's level (00053d5d tick 2781, ef167fcf tick 3664).
  Risen again it lets go of the player, whose own click is spent too, and does nothing until it is hit (00053d5d ticks 2735-2742).
- **checked** Tolna's heads: the east one shoots every 6 ticks (34 of 34; the Wiki says 5), the south one every 8 (4 of 4,
  00053d5d ticks 3215-3231 and ef167fcf ticks 4072-4088; the Wiki says 7) and the north one every 20. The south and north ones
  reach ten tiles and leave a player twelve tiles off alone (ef167fcf ticks 4015-4023); the south one shoots nobody until its
  first hit has landed, and then after 4 ticks. Their bites, which no public recording shows, keep the Wiki's speeds.
- **checked** After the quest (rsprox.net 3226): Tolna's five lines and their heads, his two tiles' wander, the refusal at the other
  edges, the climb down and up with its message, the sign's words, and the training beasts' animations, sounds and four-tick pace,
  none of them shooting. Ours also sends a camera reset as the climb down ends; that recording has none.
- **open** The burst of rage: the recordings end three of its six loose shots on one tile, with flight
  times that fit other tiles. The tiles are followed; the times are the engine's.
- **open** The landing tile of the second hole's reaper (13892) is inferred: no recorded player found one there.
- **open** The Wiki gives the heads 37 hitpoints in one table and 80 in another; they have the recordings' 37
  (varbit 6100, ef167fcf tick 4023).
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
