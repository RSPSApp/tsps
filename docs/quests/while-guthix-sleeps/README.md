---
quest: While Guthix Sleeps
key: while_guthix_sleeps
status: untested
tested:
tester:
model:
commit:
cache:
start:
travel:
---

# While Guthix Sleeps

Deferred on 2026-10-23 as long/complex; no native playthrough recorded.

## Findings

- **open** (2026-11-05, source audit of capture 1698) The plugin sends its internal checkpoint
  values (10, 30, 40, 100, ...) directly as the `wgs` varbit (9653, varp 4092 bits 0-9). Capture
  1698 records the native ladder `2, 3, 4, ..., 44, 410, 420, ..., 780`, so the client and Quest
  Helper read non-native values between checkpoints. A stage-to-native map (as in The Blood Moon
  Rises and Desert Treasure II) is still needed; it was not changed here because the quest has no
  native playthrough to validate the mapping.
- **fixed** (2026-12-01) Movario and Darve were invisible in Dorgesh-Kaan: nothing sent `wgs_movario_vis`
  (varbit 10809, varp 4227 bits 10-12), on which the cache's multis show them (3187/3188 in Dorgesh-Kaan at 1;
  13641/13642 and the cave goblins at the Chasm of Tears rim, and the rim rope 54074/54075, at 2). The plugin now sends
  it at login, on bootstrap and on each Temple of Ikov or While Guthix Sleeps stage change: 1 once Temple of Ikov is
  complete (logins in 1441, 1694, 1698, 1843); 0 on Thaerisk's Fight Arena line (1698 tick 998; stage 40); 2 on "I
  can work with that. I'll head over there right away." (1698 tick 6602; stage 700, a line later); 0 after "Is the
  Stone." (1696: the line at tick 1801, the varbit at 1804; stage 850, after the vision). The first two lines send it
  as they show, the third once the player continues past it. Ours: at login the value comes from those stages, as TSPS's
  stages are its own; 700 and 850 come a line and a scene after live's changes.
  Wiki (Movario): he appears after Temple of Ikov and is gone after While Guthix Sleeps.
- **fixed** (2026-12-01) Movario's and Darve's Talk-to offered "Hey, I'm one of you guys! See this pendant?" and its
  "(Charm)" option to everyone. The plugin answers their conditions (Transcript:Movario, Transcript:Darve): the pendant
  of Lucien worn, and the Ring of Charos(a) worn.

- **fixed** (2026-12-22) The light creatures of the Chasm of Tears carry the player down as recorded, with the menu; see
  [Into the chasm](#into-the-chasm).
- **open** Not recorded, so ours or left alone: closing the menu (nothing happens), a logout, death or teleport on the way,
  the menu before `wgs` 780 (ours: from the first landing on), the creatures between Tears of Guthix and Movario's plan
  (they do nothing), and the trip back up from a creature at the bottom (at once, to 3229,9527). Every recorded player goes
  on to the temple or teleports. Entering the chasm in the quest removes boosted stats (Wiki); that is not done yet.

## Into the chasm

rsprox: 226/1696 (ticks 401-452 and 1220-1265), 226/1698 (6858-6905), 227/552 (14207-14253), 227/1754 (19404-19450),
227/910259 (5002-5051), 227/910330 (18642-18691), 227/910655 (2807-2911) and 234/3308 (435-485). Code:
`TearsOfGuthix.Quest.js` up to the drop, `wgs/Descent.WhileGuthixSleeps.js` from there.

- **The menu.** "Select an option": "Travel across the chasm." and "Travel into the chasm.", both every time, from the north
  ledge and from the shelf to the south (910655 tick 2850). The lit sapphire lantern used on a creature opens it on the
  same tick (1696, 552, 1754), Attract a tick later (3308, 910655, 910259, 910330). The creatures drift on while it is up.
  Seen at `wgs` 780 and 900, and in Leagues V without the quest. Attract without the lantern says "You don't have anything
  to attract the light creature with." (3308 tick 171).
- **The first time** (1698, `wgs` 710) there is no menu: the lantern goes straight to the way down.
- **The approach.** "The light creature is attracted to your beam and comes towards you..." comes with the choice, and the
  creature takes its first step on that tick. The tick after it arrives both turn the way they will go, and the float
  starts a tick later. Across is Tears of Guthix's crossing.
- **Over the drop.** To 3224,9524: one tile straight on, then diagonally until in line, then straight on (3226,9529 by
  3226,9528, 3225,9527, 3224,9526 and 3224,9525).
- **The fall**, in ticks after the last step:

| Tick | What happens |
| --- | --- |
| 1 | The screen fades to black (interface 174, script 948, 50 cycles). |
| 2 | The minimap goes (varbit 6719 = 2). |
| 3 | The player is on 4095,4607,3, angle 1601; the music goes silent (song 147). |
| 4 | `luc2_chasm_cutscene_player` (11292) with its light (2872, slot 5), `fov_clamp` (4606) 3, camera at 4095,4599 height 490 on 4095,4607 height 465. |
| 5 | The screen comes back. |
| 21 | It fades to black. |
| 24 | The player is on 4075,4601,0 facing west, with synth 1792; the camera is back. |
| 26 | The screen, the minimap and the music come back. |
| 28 | The player can move. |

- **The first time**, Movario turns to the player a tick after the last step and casts his light spell at them on tick 2
  (animation 711, graphic 2874, projectile 2875, synth 128). The fade starts on tick 4, so the rest is three ticks later.
  `wgs` moves on as they land, and the player's "Interesting..." line comes with the screen.
- **Ours.** The player cannot teleport during the fall. A logout or a death on the way down puts the player, or their
  grave, on the ledge tile they left. The creature goes back to drifting once the player is off the ledge.

- **At the bottom** six light creatures (401) wander, made as the player lands: six npc indices in a row, with that tick as
  their creation cycle, on other tiles each time (1696 ticks 448 and 1261, 1698 tick 6900, 552, 1754, 910259, 910330,
  910655 and 3308; sometimes only five are in view). So they are not in `npc-spawns.json`. They walk a tile a tick over the
  pit and the floor, inside x 4068-4090, y 4595-4611. A still one sets off on 32 of 279 ticks; a moving one keeps its heading
  on 65% of steps and turns 45 degrees on 23%. Ours (`wgs/Creatures.WhileGuthixSleeps.js`) pick an even tile of that box on
  1 tick in 8 and go there: 63% of ticks moving (55% recorded), 77% straight on. 4090 is as far as the recorded players could
  see, so live's box may reach further east.
- **`wgs_temple_instance`** (10827) goes to 1 with the screen, two ticks after landing. In the quest it goes to 2 the tick
  after entering the temple (1698 tick 7301), in Leagues V to 0 (552 tick 14302), and to 0 the tick after leaving (1698 tick
  8460). A player who has finished the quest never gets it (3308). No loc or NPC in the cache reads it. Ours: it follows the
  same rule after a scroll, a login or the way back from the temple.

## Runs

No run yet. Tracked in issue [#728](https://github.com/RSPSApp/tsps/issues/728) deferred (q126); PRs: [#1189](https://github.com/RSPSApp/tsps/pull/1189).
