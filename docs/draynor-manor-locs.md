# Draynor Manor's haunted scenery

Everything on this page is re-derived from a live capture of the manor: **`captures/draynor_manor.bin`**
(rev 243.1, world 335), transcribed tick by tick in **`captures/draynor_manor.txt`**. The tick
numbers below are the transcript's. Where a row has no capture coverage it says so.

The 5 December 2026 bug reports (`draynor manor` folder) all described the same defect class: the
locs were modelled as an instant `moveTo` on the click tick, or did nothing. The capture shows the
server **never moves the player**: it swaps locs, plays sounds and sends messages, and the player's
own click walk carries them through. The helper `server/plugins/objects/PassThroughLoc.js` swaps
the locs exactly and makes the same few walk steps on the captured ticks (our route finder stops
short where the live client's does not); it does not teleport.

## Locs and plugins

| Behaviour | Owner |
| --- | --- |
| Front doors 134/135, backdoor 136, closet door 131, bookcases 155/156, secret-room lever 160 | `plugins/quests/quests/ErnestTheChicken.Quest.js` |
| Whistle-room door 22 (plane 2) | `plugins/quests/quests/HolyGrail.Quest.js` |
| Wardrobes 388/5622 and their `_open`/`_open_skeleton` leaves | `plugins/objects/Wardrobes.plugin.js` |
| Panelled doors 11470/11471 | `plugins/objects/Doors.plugin.js` (the cache names the pair; the generic transform lands the captured leaf) |
| Basement prison gates 137-145 → 1553 | `ErnestTheChicken.Quest.js` |
| Puzzle ladders 132/133 | `ErnestTheChicken.Quest.js` claims the climb, `Ladders.plugin.js` plays it |
| Crypt stairs 2616/2617 | `plugins/bosses/CountDraynor.plugin.js` (`animate: false`) |
| Possessed chairs 3567 | `data/definitions/npc-spawns.json` + `plugins/npcs/PossessedChairs.plugin.js` |

## Captured behaviour

### Front doors (134 at 3108,3353 and 135 at 3109,3353; t13-15)

- Click: the player walks 3352 → 3353 → 3354, and both leaves open **together**:
  `inviswall` 38848 on 3108,3353 and 3109,3353 (shape 0, rotation 1),
  `haunteddoorl_inactive` 11446 at 3108,3354 (shape 0, **rotation 0**),
  `haunteddoorr_inactive` 11447 at 3109,3354 (shape 0, **rotation 2**), then `bigdoor_open` **46**.
- Next tick: `"The doors slam shut behind you."` and `bigdoor_close` **45**.
- Two ticks after the click: 134 and 135 are back on their own tiles (rotation 1) and both leaves
  are gone.
- Used from inside (y 3354): `"The doors won't open."` and nothing changes (the Wiki: they lock
  behind you; the backdoor is the way out).

### Panelled doors (11470 → 11471; t32, t154, t3658)

- `door_open` **62**, the closed loc is removed and `draynor_panelled_door_open` 11471 appears one
  tile past the blocked edge, turned a quarter: the door at 3103,3364 (rotation 3) opens to
  3103,3363 rotation 0; the one at 3120,3356 (rotation 0) opens to 3119,3356 rotation 1.
- No message, no inviswall. The door stays open (no close is seen in the capture) and has a Close
  option in the cache; `Doors` handles it as a normal door, including its auto-close and reapply.

### Bookcases (155 at 3097,3358 and 156 at 3097,3359; t39-41, t117-119)

- `"You've found a secret door!"`, `coffin_open` **54**; the two closed panels are **removed from
  the middle tiles** and `hauntedbookcaseopen` 157 appears on the **outer** tiles 3097,3357 and
  3097,3360 (shape 10, rotation 0). The middle is the passage; the player walks in.
- Two ticks later the two 157s go and 155/156 are back in the middle.
- The lever's exit uses the same pair with `bookcase_open_and_close` **42** instead of 54.
- Entering from the east walks to **3096,3358 or 3096,3359**, whichever middle row is nearest to
  the tile the player stands on when the search runs, stepping diagonally into the middle first;
  the walk never crosses the outer panel tiles (3097,3357/3360). Leaving to the east mirrors it.

### Basement prison gates (137-145 → 1553; t76-101)

A gate is a shape-10 scenery door with the wall on one edge (face 0 west for doors 1-5, face 3
south for doors 6-9); the levers open the state and the gate is then used normally.

- Click: `iron_door_open` **71** with client **delay 15**. The player walks onto the gate tile (one
  tile of the two-tile crossing).
- On the step onto the gate: `inactiveprisondoor_l` **1553** replaces the gate (shape 0,
  rotation `(face + 1) & 3`: 0 for 4to7 at 3108,9758 face 3; 1 for 4to5 at 3105,9760 face 0) and
  the client BUSY varbit 12393 = 1.
- Next tick: the player walks off the gate, BUSY = 0.
- Two ticks after the gate opened: the original gate id is back (4to7 shape 10 rotation 3,
  4to5 shape 10 rotation 0).
- The player is never moved across the gate; they walk through it (t82/t92 open, t83/t93 off,
  t84/t94 back).
- The open is keyed to the step, not the click: `PassThroughLoc.walk` runs a `TaskType.WALK_TO`
  callback after movement, and the gate swaps on the tick the player actually stands on its tile.
  An adjacent click therefore opens on the next tick, and a one-tile approach opens when the
  player arrives (the click only sends the sound). A click handled inside the player's turn puts
  the swap in that same cycle as the step, so it cannot arrive a tick after the player is already
  standing on a closed gate; the tests pin both cases on 4to7 (rotation 0) and 4to5 (rotation 1).
  The two captured passes do not agree on the packet tick: 4to7's step and 1553 change are both in
  t82, while 4to5's step is in t91 and the 1553 change in t92. The capture therefore does not fix
  one ordering; the plugin swaps on the step tick (the 4to7 pass), and this one-tick lag in the
  4to5 pass is recorded as a difference.
- The levers and gates are client **multi-locs**: lever 146-151 transform from varp 33 bits 1-6
  and gates 137-145 from varp 668 bits 0-8. The capture sends the changed varps and no loc change
  at all (t66: 1789; t75: 1788, 1796, 1801). Sending a resolved 11449/11450 leaf per player on
  top of the map's multi-loc left a second loc on the gate tile, so the first crossing showed the
  map gate and the opened 1553 together; the plugin now sends only the varps and lets the client
  resolve the doors, and `server/tests/draynor-manor-locs.test.cjs` walks 4to7 and 4to5 twice each
  and asserts exactly one gate loc on the tile on every tick (both 1553 rotations).

### Secret-room lever (160 at 3096,3357; t113-119)

| Tick | What happens |
| --- | --- |
| +0 | `"The lever opens the secret door!"`; `human_leverdown` **834**; `hauntedleverdown` 161 on the same tile (shape 4, rotation 2); `lever` **2400**; the client BUSY varbit 12393 = 1. |
| +2 | The player steps south to 3096,3358. |
| +3 | 160 is back on the lever tile. |
| +4 | The bookcases move outward with **42**; the player's walk through the cleared middle starts (3097,3358); BUSY varbit 0. |
| +5 | The walk reaches 3098,3358 (the capture's live player runs this two-tile step in one tick; ours is a walk, per the "every forced move is a walk" rule). |
| +6 | 155/156 are back in the middle (t119). |

### Backdoor (136 at 3123,3361; t161-163)

- There is no forced route step: the player is used from whichever side they stand on, so a
  player north of the door walks straight in rather than being stepped north first.
- The player walks onto the door tile (from 3123,3358 they stop at 3123,3361); `inviswall` 38848 at
  3123,3361 (shape 0, rotation 3) and `hauntedbackdoor_inactive` 11448 at 3123,3360 (shape 0,
  rotation 0), with `creakydoor_open` **56**. No message.
- Two ticks later 136 is back (rotation 3) and the leaf is gone. Clicked from the doorway tile it
  crosses to 3123,3360.

### Closet door (131 at 3107,3367) and the key

The capture does not visit the closet; this row is the earlier rsprox 106205 `[12159]-[12160]`
recording kept in `docs/quests/ernest-the-chicken/README.md`. With the small key:
`"You unlock the door."`, `2419`, then `inviswall` on 3107,3367 and `draynorpanelleddoor_inactive`
11445 at 3108,3367 (rotation 3) with `58`; the player is walked through; the door is back two ticks
later. Without the key: `"The door is locked."` and `2402`; using the key on the door is the same
crossing.

### Wardrobes (388 at 3091,3361 etc.; t44-59)

- Open: `human_openbigcupboard` **545**, `wardrobe_open` **96** and the client BUSY varbit on the
  click tick; the closed loc becomes `spookywardrobe_open` **389** on the **next** tick, and stays
  open until Close (not a two-tick blip).
- Search on the open wardrobe: `"The wardrobe is empty."` (t55). One wardrobe in 21 has the
  skeleton (`_open_skeleton`; Mod Ash's 1/21 on the Wiki) and answers `"Eek! There's a skeleton in
  there!"`.
- Close: `human_closechest` **535** and `wardrobe_close` **95** on the click tick; the closed loc is
  back on the next tick. The capture's wardrobe is 388 → 389; the tidy family 5622 → 5623/5624
  resolves by the same cache names. Only the two families the cache names with both `_open` and
  `_open_skeleton` are handled here; quest wardrobes (Dragon Slayer's and Grim Tales'
  `*_spookywardrobe`, Dark Squall's) keep their own handlers.

### Puzzle ladders (132 at 3117,9754 up; 133 at 3092,3362 down; t61-62, t106-107)

| Op | Animation | Message | Teleport | Sound |
| --- | --- | --- | --- | --- |
| 133 Climb-down | `human_pickupfloor` **827** | none | 3117,9753 | `ernest_clunk` **1565**, delay 5 (t62) |
| 132 Climb-up | `human_reachforladder` **828** | `"You climb up the ladder."` | 3092,3361 | none in the capture (t107) |

Both climb out of the basement onto the walkable tile **south** of the destination ladder, never the
ladder's own tile (bug report 2026-12-05-013446). Only the descent sends the clunk: the ascent at
t106-107 plays 828, the message and the teleport with no synthesized sound.

### Crypt stairs (2616 at 3115,3357 down; 2617 at 3077,9768 up; t145, t148)

No player animation at all. Down teleports 3115,3357 → 3078,9771; up teleports 3077,9768 →
3116,3356. `CountDraynor.plugin.js` keeps the captured column and says `animate: false`.

### Whistle-room door (22 at 3106,3361, plane 2)

rsprox 1002633 t1250-1253 records it (plus opens at t1358, t1364 and t1373): the click from
3106,3362 sends `door_open` 62; at t1251 the player steps onto the door tile with `inviswall`
rotation 1 on it and `draynorpanelleddoor_inactive` 11445 at 3106,3362 rotation 2; at t1253 the
door is back and the leaf is gone. That is the same two-tick crossing as the panelled doors:
`inviswall` + the 11445 leaf, two ticks, and the player walks through.

### Possessed chairs (NPC 3567; login scene, t144, t151)

The capture spawns `draynor_possesed_chair` (gameval; the cache name is `null`) at **3117,3356**,
**3118,3356** and **3119,3356**; rsprox recordings 1001725, 1002202, 1001965, 1002633, 1001680,
1000155, 1001333 and 3209 also add one on the first floor (**3106,3364,1** in the commonest adds).
`npc-spawns.json` holds all four and the test drives the real spawn loader to prove they activate
on their floors. Live chairs stay wherever they followed someone to, so the first-floor tile is
where the recordings first see one, not a fixed spawn.

Wiki (Possessed chair): "Chairs with no name or examine text are NPCs rather than scenery like the
others, and if the player walks into their line of sight, they will begin to follow."
`plugins/npcs/PossessedChairs.plugin.js` registers a manor area; when a player enters a chair's
line of sight (a projectile ray, within 8 tiles, same plane) the chair calls the core's
`setFollowing(player)` — the same follow movement pets use — and stops when the player dies, logs
out, changes plane or gets more than 12 tiles away. The capture's westward steps at t144/t151 are
the same movement.

## Not verified

- The first-floor chair's exact tile: live moves chairs after they follow someone; 3106,3364 is
  where the recordings first add one, not a fixed spawn.
- The closet door 131: not in this capture; it uses the earlier rsprox 106205 recording.
- The exact follow trigger range and cadence: the Wiki gives "line of sight" but no numbers; 8
  tiles sight and 12 tiles lose range are ours. The capture shows a chair step toward a player
  and stop adjacent, which the core follow reproduces.
- A rendered client check: the loc ids, rotations and ticks here come from the transcript, not a
  screenshot.
