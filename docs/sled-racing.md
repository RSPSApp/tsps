# Sled Racing

`server/plugins/minigames/SledRacing.plugin.js` (free). Sled Racing came with the 2020 Christmas
event and stayed when it was made permanent on 6 January 2021 ([Wiki: Sled Racing](https://oldschool.runescape.wiki/w/Sled_Racing)).
It is in Scrubfoot's cave, map square 7777: the lobby on level 3, the course on level 2 and the
finish area on level 0. The way in and out is the loc-teleport pair in
[loc-teleports.md](loc-teleports.md#scrubfoot-s-cave-goblin-village). Tests:
`server/tests/sled-racing-native.test.cjs` (a real player, the client's own clicks).

## Sources

Only one recording takes the sled: rsprox 911355 (revision 240, world 435, flags 0, a normal
world; the same recording is 930024). No recording shows a race (812 recordings, revisions
223-238, show only what login sends for it), so the race itself follows the
Wiki's [Transcript:2020 Christmas event](https://oldschool.runescape.wiki/w/Transcript:2020_Christmas_event),
the versions "after a game update on 6 January 2021 (post-event)" where it has several.

| What | Source | Behaviour |
| --- | --- | --- |
| Take on the sled (40892) | 911355 ticks 245-248 | A tick after arriving: animation 827, sound 2581, the spam line "You pick up a sled. There seems to be more available, should you ever lose it." and the sled (25282). The loc stays. |
| Take with a sled held or worn, or a full pack | Wiki transcript, Sled (scenery) | "You already have a sled. There's really no need to get another." (checked first) or "You don't have enough inventory space to do that.", as message boxes. |
| Ride in the cave | 911355 tick 261 | Worn in the weapon slot, the shield taken off: a two-handed unarmed weapon (`item-gameplay.json`). |
| Ride outside the cave | 911355 ticks 296-297 | "You cannot use that here!" a tick after the click; not worn. |
| Banking it | 911355 | "A magical force prevents you from banking this item!" |
| Destroy | 911355 | The note "You can get another on top of the slope in the caves below the Goblin Village." (`destroy-notes.json`). |
| The cave exit with the sled worn | 911355 tick 282 | "You remove the sled." on the move's tick, the sled back in the pack. With a full pack (Wiki): "You remove the sled. It's destroyed in the process." Leaving the cave any other way (a teleport) takes it off the same way (the Wiki's "possibly via teleportation"). |
| Enter on the slope (40893) without a sled worn | Wiki transcript | The player says "It looks too steep to go down by foot. Maybe I could find something to slide down with." Troll Romance's waxed sled counts as a sled (Wiki: Sled Racing). |
| Enter with a sled worn | Wiki transcript | Yes./No.; Yes starts the race: the player is taken just down the slope, and varbit 11731 (`xmas20_time`) counts every tick from 0 until the Jump. |
| A follower | [Wiki: Pet](https://oldschool.runescape.wiki/w/Pet), "Unable to enter with follower" | "It wouldn't be safe to bring a follower with you.", for every pet that is out; one in the pack may come along. |
| Jump on the slope end (40894) | Wiki transcript | "New personal best: X:XX" or "You completed the race in: X:XX. Personal best: X:XX" (the time in red), the overhead "Woohoo!", then "You land softly in a pile of snow at the bottom of the slope." The best is varbit 11732 (`xmas20_time_pb`), saved as `sled-racing:personal-best`. The sled stays worn (the post-event version takes nothing off). |
| Leaving early | Wiki transcript | "You make it back to the top of the slope.", at 1964,6226,3. |
| Login | rsprox 223/01411 tick 0 (world 367, flags 1) and 810 more; 911270 (rev 231) | Varbit 11731 holds the last run's time, sent again at login: 123 on an account whose best (11732) is 0, as the event ran before bests existed, so it is not the best; 132 beside a best of 132 on another. It is saved as `sled-racing:last-time`, and the best is sent after it. |
| Logging out on the course | Wiki: Sled Racing | The player logs back in in the lobby (1964,6226,3). A save on the course level (a crash) is moved there at login too. |
| Squeeze-through on the crevice (40889) | Wiki: Crevice (Scrubfoot's cave) | Back up to the lobby; the transcript says the crevice gives no message. |
| Scrubfoot (10559) | `npc-dialogues.json` | Talk-to plays the imported "inside the sled racing cave" variant (his three questions) instead of the first one, which only holds an "unavailable" marker. |

## Chosen here (no source)

- **The start tile, 1959,6227,2:** the foot of the course, the nearest walkable course tile to
  the slope's south-west corner (the slope is 1962,6227,3, 2x2). Read from the cache map.
- **The landing, 1943,6226,0:** the first walkable finish-area tile at the foot of the narrow
  level-1 strip (x 1943-1944, y 6227-6240) that runs south from the slope end. Read from the cache map.
- **The crevice's arrival, 1963,6221,3:** the lobby tile in front of `xmas20_crevice_upstairs`
  (1962,6221,3, a wall on its east side). Read from the cache map.
- **The HUD:** `sledding_hud` (438) is opened on the overlay HUD layer for the race, from its
  name; both of its button's options, Exit and Quick-exit, leave early. Whether live asks first
  on Exit is unknown.
- **Where a follower is refused:** the Wiki gives the line, not the action. Enter with a sled worn
  says it (in a message box) instead of asking Yes./No., and so does dropping a pet during the race.
- **Walking speed on the course:** the Wiki's ice "increases to a running speed" and, when it
  ends, "decreases to a walking speed", so the race runs at walking speed: run is switched off
  each tick of the race.
- **The time:** minutes and seconds of 0.6-second ticks (`m:ss`, seconds rounded down). The
  Wiki gives only "X:XX".
- **An unfinished run's time:** leaving early, logging out or dying keeps the time the timer had
  reached, as the varbit would hold it; no recording shows which value live keeps then.
- **Dying on the course:** no source shows it (the course has no monsters, but poison or a
  league effect can kill). The run ends as the death animation starts, as a logout ends it: the
  timer stops, `sledding_hud` closes and run is no longer switched off. The respawn is the usual
  one, and the sled follows the usual death rules (kept and back in the pack in the test).
- Animations and sounds on the course: none are played; the cache has sled sounds
  (`sled_start`, `sled_loop`, `sled_jump`, `sled_move`, `sled_rocks` …) but nothing says when.

## Not done

- **Ice and rocks.** `xmas20_boost`/`_side` (40907/40908) and `xmas20_trap`/`_side`
  (40905/40906) are not placed on the course by the map, and no source gives the choice points
  or when their sides change. The Wiki's lines and timings for them (20 run energy and 10 ticks
  of running speed on ice; 10 slowed ticks on rocks, whose speed is not given) wait for a source
  that places them.
- **Idling** off the course: the Wiki does not say how long.
