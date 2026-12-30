---
quest: Another Slice of H.A.M.
key: another_slice_of_ham
status: passed
tested: 2026-12-13
tester: agent
model: claude-opus-5-5
commit: b6f3aed193
cache: osrs-241_2026-10-20
start: fresh
travel: travel_to
---

# Another Slice of H.A.M.

The quest follows `AnotherSliceOfHAM.bin`, an rsprox recording of a whole live run (rev 243.1), with the Wiki for what that run
did not do. It was played from a fresh account to completion over the agent MCP, part by part; no rendered
client was used, so the cameras, fades and overlays are checked as packets and positions, not by eye.

## The recordings

Two public recordings on rsprox.com play the whole quest and a third all but its end, revision 243, normal worlds. Code and tests
cite them with "t" and a tick. They agree with each other and, except where noted below, with the private one.

| Recording | Date | World | The quest |
| --- | --- | --- | --- |
| [70d75f90624e4db28046ffbd5c264556](https://rsprox.com/recordings/70d75f90624e4db28046ffbd5c264556/?from=483&to=683#t502) | 2026-12-15 | 625 | t483-2113 |
| [f46dc50168b44648b4c41aea7090c7d0](https://rsprox.com/recordings/f46dc50168b44648b4c41aea7090c7d0/?from=400&to=600#t427) | 2026-12-15 | 531 | t400-2181 |
| [feb24aa0a0934000981703d1363a167c](https://rsprox.com/recordings/feb24aa0a0934000981703d1363a167c/?from=4065&to=4265#t4119) | 2026-12-22 | 352 | t4065-6879: the start to the tunnel, left four times by its ladder |

After every new map live waits for the client's `map_build_complete` before the scene goes on, one tick after it: two to seven
ticks after the map in these recordings, by the client. Five ticks (`MAP_TICKS`) approximates that wait. The tower line follows its map by four, seven and three ticks respectively (70d t1456, f46 t1451, feb24 t5809).

`AnotherSliceOfHAM.bin`, revision 243.1: a private capture, not on rsprox.net, so it has no
database id. 600,928 bytes, SHA-256 `7b3ceefd4e0f3bff6c028f606c9eb8d2d84b2beccbad98e7263af428b98f3c25`.
Bracketed ticks in `server/plugins/quests/anothersliceofham/` are its ticks. Some of its windows:

| Ticks | What it shows |
| --- | --- |
| 1205 | Out of Oldak's lab (2704,5363) to 2960,3502 |
| 1313-1746 | The generals' scene and Zanik's speech; stage 6 at 1746 |
| 1752, 1828 | The crossbow (837) and 50 bolts (877) at 2443,5418,2; at 1828 the player lands at 2443,5417,2 |
| 1888-1985 | The kidnapping; back in the real village at 2957,3507 |
| 2271 | Down the hole to 2397,5556 in the tunnel's copy |
| 2340, 2402, 2604, 2888, 3127, 3407, 3552 | Thrown out of the tunnel to 3170,3173 |
| 3739-3904 | The railway, Sigmund's speech and fight; stage 10 at 3904 |
| 3915-3986 | Untying Zanik, the opening, the scroll, the station at 2483,5538 |

The Wiki's quick guide puts the crossbow and bolts "just to the west" of the landing. The recording shows them
one tile north of it, and the code follows the recording.

## How it plays (`AnotherSliceOfHAM.bin`)

- **Stages** (varbit 3550): 1 started, 2 digging, 3 artefacts handed in, 4 scribe, 5 to the Goblin Village,
  6 under attack, 7 snipers dead, 8 Zanik kidnapped and the mace in hand, 9 sergeants coming along,
  10 Sigmund defeated, 11 complete.
- **The dig:** the city doorway lands at 2520,5607 during the quest. Tegdak takes every cleaned find in one
  conversation.
- **Zanik** follows from stage 3 to 5 and waits at the dig otherwise. Teleporting away loses her. Oldak
  takes both to the village.
- **Village, tunnel, railway and station** are copies of their maps owned by the player. A stage-6 player who
  walks into the village is in the fight.
- **Snipers:** an arrow drives the player back out of the open ground; on the tower both shoot every 10
  ticks from the tick after the player comes up, the shots land three ticks later, and the crates block them.
- **Tunnel:** the first guard runs back to his post (19 ticks), calls, and comes with a second one, whatever the
  player does; they walk the corridor, look up the passage and go back. A third comes once the player is
  along the corridor. The side room and the crates hide the player. A sergeant left behind is attacked, one who
  comes along keeps the last guard busy. A guard who sees the player throws them out to 3170,3173.
- **Sigmund** prays against whatever style is used, on the swing itself, and takes no damage until the ancient
  mace's special lands. Neither strikes while his line about that is up. Untying Zanik before he is beaten costs
  10 Hitpoints (Wiki). His defeat is stage 10; untying her then plays the escape and the station's opening.
- **Talks and scenes** end for a player who is moved away, teleports, dies or logs out, or who gets another box,
  menu or window; nothing more comes of them, and the view, the controls and the tabs come back.

## Ours, not recorded

- How long returning guards rest between rounds, and the sergeants' steps between the recorded ones.
- Climbing back up from the tracks takes no fade, as from the tunnel (t6464 of feb24aa0), and leads to the swamp caves, and Sigmund's speech is heard once.
- With a full bag the mace lies on the ground at the village exit, and Oldak's Dorgesh-kaan sphere at the player's feet.
- The two post-quest visibility flags are cleared while Land of the Goblins is under way.
- What ends a talk or a scene, and what is then given back; a mace in the bank, a grave or on the ground is not lost.
- A player who leaves the specimen table while brushing has the find uncleaned.
- Joining guards roll once on another guard's swing (five shouts in eight approaches, an inferred rate), and Zanik loses up to 6 a blow to
  Sigmund in the village (0 to 6 recorded).
- A sergeant's and a guard's shuffle to the tile beside each other as they start to fight is left out.

## Findings

Newest first.

- **fixed** (2026-12-26, against the two public recordings) The start's stage and message, the ten ticks of brushing, Zanik's
  joining, Oldak's sphere and trip, the talks' heads, the ordering of scene transitions, the snipers' shots and sounds, the patrol that
  hung on the player's steps, the show fights, the sergeants' order, Sigmund's sounds, prayers and pause, the opening's music.
- **fixed** (2026-12-26) Talks went on for a player who had been moved away, a scene cut short in the dark left the view dark,
  and the tunnel's ladder up, which takes no fade on live, never brought it back.
- **fixed** (2026-12-26) Sampled interruptions at selected lines, map waits and timed actions (`another-slice-of-ham-exits-*.test.cjs`). A click
  between a move out of a scene and the next tick let the scene take the player back; an opening whose chat something else had
  taken completed the quest; and some talks' ends closed every window, not their own box.
- **fixed** (2026-12-26) `dorgesh_zanik_in_city` (3980) and `lotg_grubfoot_at_entrance` (13600) were never set, so the Zanik of
  2744,5353 was seen by nobody. The spawn list has no Grubfoot 2303 by the mine, so 13600 shows no NPC there.
- Fighting Zanik and Sigmund face one another from the first swing and clear both targets on the throw.
  Two ticks later Zanik (5140) blocks with animation 6008 as overlay 173 and sound 3578 play
  (70d t1554/1568/1570, f46 t1583/1599/1601, feb24 t5901/5917/5919).
- The village sets camera varbits 4606/18141 and sound varps 5588/5589, then runs draw-distance script 6021 on entry
  and restoration (70d t1270/1472/1553/1638, f46 t1256/1474/1582/1672, feb24 t5606/5816/5900/5998). Other scenes omit these overrides.
  After the kidnapping the camera and controls return together. Map transfer to release took four, five and two ticks respectively
  (t1634, t1667, t5996 to the releases above). We approximate this with five ticks. An uninterrupted return repeats the script two
  ticks later (t1640/1674/6000). We omit the extra camera resets on that repeat.
- A forced step starting in a quest copy is cancelled on relocation, including its last tick. Losing the conversation behind
  the building resumes the ambush under cover, so the arrow reaction cannot take over another dialogue or bank. These are
  local recovery choices (no public recording). Ordinary combat can still close a window.
- **open** No `hidelocops` (70d t1270), busy 12393 (feb24 t4245/4275) or follower varp 448. Varp 447 clears before live's t1440.
  Script 4871 is absent at start and completion. Both jingles lack silence 147 (70d t2080/2104, f46 t2142/2170).
  Completion also omits scripts 917 and 5931 and varp 456 going from 0 to -50 and back.
- The female scribe variant retains Zanik 5147 with default animation 589. Only the male wording has recorded animation 568.

- **fixed** The whole second half was substituted: Zanik did not follow, the village attack, kidnapping,
  tunnel and railway had no scenes of their own, and Oldak stood at 2704,5366 instead of 2704,5364. Rewritten
  from the recording in `b6f3aed193`.
- **fixed** Found in the play-through, before that commit: nobody could attack on the tracks, the station
  scene left before the completion scroll was closed, and both sergeants stood on one tile.
- **fixed** Review follow-ups to `ed4f07f68`, fixed in `9a97c2a51`:
  - Stage 6 had no way back to the tower: the generals only moved a stage-5 player into the
    instance, and Oldak's return dialogue skipped 6. A stage-6 player who died or left is now sent
    back by the generals with the surviving snipers, and Oldak offers the return at 5-7.
  - The delivered bitmask was never registered with `persistAttribute`, so a real logout lost it
    and login fell back to the first N spots. It is now persisted (default 0); a save with a
    hand-in count but no mask still recovers one.
  - Stage 9 covers the tunnel and the showdown, so an exposed player who died to Sigmund was
    sent through the tunnel guards, the distraction and the descent cutscene again, and the train
    ladder ignored them. An exposed stage-9 player now goes straight back to the railway.
  - Saves from the old order (6 with both snipers dead, 10 before the special) load as 7 and 9.
  - The doorway and ladder landings: the flood fill over this cache's collision shows (2488,5536)
    is a 296-tile platform (x 2479-2488) with no walkable link to the dig floor, not a one-tile
    room, and the original ladder landing (2512,5533) shares the dig floor with (2513,5556). The
    doorway capture (`loc-teleports.json:445`) comes from a finished account, so the quest now
    claims the doorway only at stages 1-10 and leaves it to LocTeleports at 11. The ladder keeps
    (2512,5533).
- **fixed** The Goblin Village doorway 23052 used the captured (2488,5536) landing during the
  quest, so the dig floor was unreachable. During the quest it now lands on (2513,5556), the
  floor the dig uses, and plays the kidnap transcript at stages 8-10. Covered by the doorway
  test. Fixed in `ed4f07f68`.
- **fixed** Handing an artefact to Tegdak left its `slice_artifact_N` varbit at 1 (dug), so Quest
  Helper kept the hand-in step. The hand-in now sends 2 and persists a delivered bitmask, so
  login re-sends 2/1/0 for handed-in/dug/undug. Covered by the relog varbit test. Fixed in
  `ed4f07f68`.
- **fixed** The stage order was one behind live OSRS after the ambush: the plugin used 6 for
  "both snipers dead" and advanced to 10 on the railway descent. Varbit 3550 is 6 after the
  ambush cutscene (snipers alive), 7 after both deaths, 9 in the tunnel and railway before the
  special, and 10 once the mace special lands. The plugin, journal and Quest Helper text now
  agree. Covered by the live-stage regression test. Fixed in `ed4f07f68`.

## Runs

Newest first.

### 2026-12-13 · agent · claude-opus-5-5

- **Start:** fresh account with the three prerequisite quests set on its save, `::master` and max ranged gear.
- **Route:** `travel_to` between the quest's places, and every stage 1-11 through its own conversations, digs,
  scenes and fights. The re-tests below set the stage on the save and used `::tele`. Quest Helper was not
  available. Bugs found on the way were fixed and the server restarted before going on.
- **Result:** passed. 1 quest point, 3,000 Mining and 3,000 Prayer XP, the mace kept.
- **Also played:** a dropped find dug again, Zanik sent away and fetched, being caught in the tunnel, both
  sergeant orders, the mace lost and bought back for 1,000 coins (and refused without them), untying Zanik
  early, a missed special, climbing out of the tunnel and the tracks, death to the snipers, and relogs in the
  village fight, the tunnel and after Sigmund's defeat.
- **Not checked:** a rendered client, Protect from Magic against a real spell, and death in the tunnel or to
  Sigmund.

### 2026-11-03 · agent · DeepSeek V4.1 Flash

- **Start:** fresh account at stage 0 with 5 quest points. Before the baseline, the save was
  given the three prerequisite completions (Death to the Dorgeshuun 14, The Giant Dwarf 50,
  The Dig Site 9), and the only commands were `::master`, `::maxgear ranged`, a rope, a lit
  bullseye lantern, a tinderbox, two super attack potions and `::tele` to Ur-tag.
- **Route:** scripted `route.cjs` (removed with the old flow); `travel_to` plus the quest's doorway 23052, ladders
  23531/23532/23376/23504, swamp hole 5947 and cave zone. Quest Helper's text was checked for
  the start, station, hand-in, generals, tower, sergeants, swamp caves and final fight.
- **Result:** passed in 978.1s. Stages 1, 2, 3, 4, 5, 7, 8, 9, 10 and 11 were asserted on
  varbit 3550 and varp 997; Quest Helper reported stage 6 with its tower step after the ambush.
  Rewards: 1 quest point (5 to 6), 3,000 Mining, 3,000 Prayer and the ancient mace. The repeat
  Ur-tag talk gave no second reward; relog kept stage 11, the quest points, both XP totals and
  the mace; Quest Helper reported the quest complete. One ancient mace special missed, which
  drained the bar and cost about five minutes of restore before the retry landed.
- **Not checked:** client UI (the completion scroll was closed over MCP), cutscene camera and
  visuals, the follower NPC presentation, and recovery paths other than the doorway/ladder
  cases in the unit tests.
