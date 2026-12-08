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
| Puzzle ladders 132/133 | `ErnestTheChicken.Quest.js` claims the climb, `Ladders.plugin.js` plays it |
| Crypt stairs 2616/2617 | `plugins/bosses/CountDraynor.plugin.js` (`animate: false`) |
| Possessed chairs 3567 | `data/definitions/npc-spawns.json` |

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

### Secret-room lever (160 at 3096,3357; t113-119)

| Tick | What happens |
| --- | --- |
| +0 | `"The lever opens the secret door!"`; `human_leverdown` **834**; `hauntedleverdown` 161 on the same tile (shape 4, rotation 2); `lever` **2400**; the client BUSY varbit 12393 = 1. |
| +2 | The player steps south to 3096,3358. |
| +3 | 160 is back on the lever tile. |
| +4 | The bookcases move outward with **42**; the player steps through the cleared middle to 3098,3358; BUSY varbit 0. |
| +6 | 155/156 are back in the middle. |

### Backdoor (136 at 3123,3361; t161-163)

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
| 133 Climb-down | `human_pickupfloor` **827** | none | 3117,9753 | `ernest_clunk` **1565**, delay 5 |
| 132 Climb-up | `human_reachforladder` **828** | `"You climb up the ladder."` | 3092,3361 | `ernest_clunk` **1565**, delay 5 |

Both climb out of the basement onto the walkable tile **south** of the destination ladder, never the
ladder's own tile (bug report 2026-12-05-013446).

### Crypt stairs (2616 at 3115,3357 down; 2617 at 3077,9768 up; t145, t148)

No player animation at all. Down teleports 3115,3357 → 3078,9771; up teleports 3077,9768 →
3116,3356. `CountDraynor.plugin.js` keeps the captured column and says `animate: false`.

### Whistle-room door (22 at 3106,3361, plane 2)

No capture of this door exists. It uses the panelled doors' captured pattern: `door_open` 62,
`inviswall` + the 11445 panelled leaf, two ticks, and the player walks through. Marked unverified.

### Possessed chairs (NPC 3567; login scene, t144)

The capture spawns `draynor_possesed_chair` (gameval; the cache name is `null`) at **3117,3356**,
**3118,3356** and **3119,3356**; `npc-spawns.json` now holds all three, and the test drives the
real spawn loader to prove they activate there. They are normal world NPCs, not event-only, and the
loader's default wander radius of 5 lets them move around the room as the capture shows (t144, t151).
No Wiki page or longer recording establishes a follow rule (range, cadence, whether they path
around furniture), so no scripted follow is implemented; the report stays `needs-evidence` for
that part.

## Not verified

- The whistle-room door 22: no capture; its leaf/sound follow the panelled-door pattern.
- The closet door 131: not in this capture; it uses the earlier rsprox 106205 recording.
- The chairs' follow mechanics (above).
- A rendered client check: the loc ids, rotations and ticks here come from the transcript, not a
  screenshot.
