---
quest: The Grand Tree
key: grand_tree
status: passed-with-issues
tested: 2026-10-29
tester: agent
model: claude-haiku-5-5
commit: 62d662706242
cache: osrs-241_2026-10-20
start: fresh
travel: travel_to
---

# The Grand Tree

A fresh account ran the quest from King Narnode to the completion scroll, with the
natural twig, trapdoor and Daconia rock steps. Rewards, the repeat talk and a relog all
checked out. Open: the translation quiz doesn't track wrong answers, and `travel_to` has
several route problems (gate, open doors, a Castle Wars transport) that the run worked around.

## Live capture (rsprox local 1002189, revision 242.1)

A whole run, start (tick 10173) to completion (tick 12894), in rsprox capture local 1002189. The quest follows it;
the tests are `server/tests/grand-tree-capture.test.cjs`. Ticks below are the capture's.

**Stages (varp 150)** move with these, not before:

| Stage | With | Tick |
| --- | --- | --- |
| 0 -> 10 | the King's "hands you" double object box (the bark sample and translation book come with it, not on "Yes.") | 10338 |
| 10 -> 20 | Hazelmere's "The mage carefully examines the sample." (the sample is taken then) | 10574 |
| 20 -> 30 | the King's "First I must warn the tree guardians." | 10819 |
| 30 -> 40 | Glough's "Your type can't be trusted!" | 10906 |
| 40 -> 50 | the King's "Certainly. He's on the top level..." | 11000 |
| 50 -> 60 | Charlie's "I don't know what he's up to." | 11056 |
| 60 -> 70 | Search on the open cupboard: the journal | 11119 |
| 70 -> 80 | the King's "I'm afraid Glough has placed guards..." | 11205 |
| 80 -> 90 | the foreman's lumber order box | 11514 |
| 90 -> 100 | Charlie's "Hmm... you could be in luck!" | 11723 |
| 100 -> 110 | a tick after the reach into the chest | 11989 |
| 110 -> 120 | the King's twigs box (the invasion plans are taken then; slots O, Z, T, U) | 12117 |
| 120 -> 130 | a tick after the fourth twig (ours: on the fourth twig's tick, so a logout in between cannot strand all four pillars filled at 120; the box and sound still come a tick later) | 12203 |
| 130 -> 140 | the black demon's death | 12394 |
| 140 -> 150 | the King's "A reward will have to wait though..." | 12553 |
| 150 -> 160 | the last line, "You too, your highness!" (the Daconia rock is taken then) | 12894 |

**Items kept:** Hazelmere's scroll, the translation book, Glough's journal, the lumber order and Glough's key all
stay in the inventory (the capture's player banks the last three after the quest). Only the bark sample, the invasion
plans, the twigs and the Daconia rock are taken.

**Boxes:** every hand-over and narration is a box with its mesbox chat line, never a plain game message:
`plugins/quests/grandtree/Boxes.GrandTree.js` lists them (message box 229, object box 193 with its item, the
double object box 11 for the King's hand-over). The only game messages are the started/completed lines and "You
search the root but don't find anything.".

**The translation:** the third to fifth menus only offer the options for the answers so far: with the right
answers, five options ending "None of the above." (no "More..." page) and four in the last, without the
transcript's "If the player chose the previous options incorrectly:" options (`Quiz.GrandTree.js`).

**Scenes** (`Scenes.GrandTree.js`, `Demon.GrandTree.js`), ticks from the continue before each:

- *Under the tree* and *the arrest*: see "Scripted walks" below. On the King's first line at the
  cell the door opens (loc 1548, sound 1631), the King steps to 2465,3495 and the player walks out to 2465,3496; the
  next line at +3 and the door shuts at +6.
- *The shipyard gate:* on the password's last line (and from inside, rev 241 capture local 1001562 t6137) the
  leaves 2438/2439 at 2945,3041-3042 become inviswalls, with the open leaves 1566 at 2944,3041 and 1565 at
  2943,3041, both rotation 3 (swung west in a row); sound 67, the player steps across and the gate is back two
  ticks later (t11325-11327).
- *The glider:* on "Okay, you're the boss!..." the glider map (138) opens with pilot_journey 7 and the glider's
  fade (colour 1512708, 20 cycles); the player is at 2918,3058 a tick later; fade in at +3; all closed and Errdo's
  "Sorry about that." at +4. There is no "You fly on the glider." chat line.
- *The office* and *Femi's cart*: see "Scripted walks" below. The gate Femi sneaks the player in after the lumber order
  (stage 90).
- *The watchtower:* the tree lands on 2486,3465,2; each twig goes on its pillar with seq 832 and sound 2739, no chat
  line; the fourth adds sound 1586 and a tick later the message box and sound 91.
- *Glough's pet:* the reach (seq 827, delay 15), the fade at +1, a copy of the cave at +4 (player at 2491,9864, side
  tabs closed), camera and fade in at +7; Glough at 2476,9866 and "Hello?" over the player's head at +9, "Anybody?"
  at +14, Glough walks to 2485,9864, "Glough?" at +23; at +26 the camera, a walk to 2486,9864 and the conversation.
  Before "Fool... meet my little friend!" the demon at 2476,9864 (seq 64 and sound 400, delay 90) with a camera
  shake; Glough backs off to 2485,9860. Its continue: an empty message box and the fade at +1; at +4 the real cave
  (2491,9864), at +6 Glough (2487,9858) and the demon (2478,9866) facing south and the fade in; the demon fights.
  A tick after its death Glough cries "Mummy!" over his head and is gone 4 ticks later.
- *The King's guard:* the chat closes 1 tick after "Never! Not Glough!...", 9 after "Guard!" and 5 after "Go and
  check out that passage!". The screen goes dark as that last line closes and lightens 4 ticks later, a tick before the
  guard's report: so in five public rsprox.com recordings on normal worlds (6f2576e1aa094a54a3d02ad6234cccfc ticks
  12517-12522, 9fc75a7e293e46fba628daa8d19911e8 4655-4660, 3c2b27edff574d7d80fbd9f9d85d1f32 7973-7978,
  84756ca9ddc540208c9cf60b7f5ebcb2 4806-4811, e8be92291af84c4582362643002b3f38 3342-3347). "Sire!" comes 7 to 9 ticks
  after "Guard!" in them, from whichever of the cave's guards comes; ours stays at 9.
- *The roots:* the reach (seq 827), the answer a tick later; the rock's object box first, the rock itself once it
  is continued.
- *The scroll:* "5 Quest Points", "18,400 Attack XP", "7,900 Agility XP", "2,150 Magic XP", "Gnome Glider
  Access", with the Daconia rock at zoom 400 and position 78,128, and jingle 153: so in five public rsprox.com
  recordings on normal worlds (6f2576e1aa094a54a3d02ad6234cccfc tick 12894, 9fc75a7e293e46fba628daa8d19911e8 4936,
  3c2b27edff574d7d80fbd9f9d85d1f32 8218, e8be92291af84c4582362643002b3f38 3554, 84756ca9ddc540208c9cf60b7f5ebcb2 4938).
  On that tick live also has the busy varbit (12393) on; ours doesn't. The run energy, script 5931 and varp 6239 are every
  quest's: [quest completion](../../quest-completion.md).

**Recorded differences** (the Wiki's transcript wins on wording): live says "Traveller, Can I speak to you...",
"Do this carefully!", Errdo's "Okay! You're the boss! Hold on tight, it'll be a rough ride!" and the player's "Take me
to Karamja please!"; the menu option "You must act now or we will all die!" has no comma; the foreman's "Hmm...in
that case we'd better go to my office." / "Follow me." and "Right answer. I have to watch for imposters." / "What's
Glough's favourite dish?" are two pages each; "Fool... meet my little friend!" is shown twice. Ours keeps the
transcript's text.

**Ours** (no capture or Wiki): the trapdoor under the King closes 2 ticks after the player is below; the
cupboard's Close and its sound; Femi and her cart stay 100 ticks after the drop; the office foreman's login tile;
the Daconia rock's root is drawn once per player from the cave's roots (Wiki: "It may be in any of the roots").

## Scripted walks (five public rsprox.com recordings)

Five recordings on normal worlds play the whole quest: `6f2576e1aa094a54a3d02ad6234cccfc` (revision 242, the same run as
local 1002189), `9fc75a7e293e46fba628daa8d19911e8` (242), `3c2b27edff574d7d80fbd9f9d85d1f32`,
`e8be92291af84c4582362643002b3f38` and `84756ca9ddc540208c9cf60b7f5ebcb2` (243). In all five a scene waits for a walk by
its distance: the longer of the two sides to its tile, plus two ticks, or nothing for someone already there. The wait is
the same when something in the way stops the walk short: 6f2576e1 tick 10205, and on the way up one of the cave's gnome
guards (6081) at 2463,9898 in 3c2b27ed (tick 5856) and at 2464,9896 in 9fc75a7e (tick 2489). The King's first step is on the
continue's own tick (e8be9229 ticks 1062 and 1165, 3c2b27ed 5750, 84756ca9 2593 and 2690, 6f2576e1 10204 and 10346).

**Down** (ticks from the continue of "Not here, follow me.", the tick the chat closes): the King walks to 2464,3498; after
his wait he says "Down here." and the trapdoor opens (loc 2445, sound 91). The player's first step to 2464,3497 is on that
tick; after their wait they turn to the trapdoor, reach (seq 827) a tick later and are at 2463,9896 the tick after.

| Recording | King's distance | "Down here." | Player's distance | Reach | Below | Ticks |
| --- | --- | --- | --- | --- | --- | --- |
| 9fc75a7e | 0 | 0 | 0 | 1 | 2 | 2378-2380 |
| e8be9229 | 1 | 3 | 2 | 8 | 9 | 1062-1071 |
| 6f2576e1 | 3 | 5 | 3 | 11 | 12 | 10204-10216 |
| 3c2b27ed | 3 | 5 | 3 | 11 | 12 | 5750-5762 |
| 84756ca9 | 3 | 5 | 3 | 11 | 12 | 2593-2605 |

"So what is this place?" comes 6 ticks after the landing in two of them and 7 in three; it stays at 6.

**Up** is the same with the King at 2464,9898, "Up here.", the player to 2464,9897 and seq 828, except that the player sets
off the tick after his words (6f2576e1 ticks 10346-10356, 9fc75a7e 2489-2500, 3c2b27ed 5854-5864, 84756ca9 2690-2700,
e8be9229 1165-1176).
e8be9229 lands on 2464,3498, the others on 2464,3497.

**The arrest:** a guard (1433) comes up at 2477,3462 and walks to 2479,3463, or stops short of a player in his way; "Come
with me!" after the player's distance to 2477,3462. On its continue the guard goes to 2477,3463 or stands (below), and after
the wait for that walk and one tick more, the same whether he goes or not, the player walks there, turns to the ladder, climbs (seq 828) and is in the cell (2464,3496,3). The King appears at
2467,3495 three ticks later, walks to the door (2465,3496) and speaks 7 ticks after the player's arrival, without Charlie
being talked to.

| Recording | Player's distance | "Come with me!" | Guard's distance | The guard, and the player | First step | Climb | Cell | The King speaks | Ticks |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 3c2b27ed | 1 | 3 | 1 | stands on 2477,3462; 1 away | 4 | 8 | 9 | 16 | 6642-6664 |
| 84756ca9 | 2 | 4 | 1 | stands on 2478,3463; 1 away | 4 | 9 | 10 | 17 | 3420-3444 |
| 9fc75a7e | 2 | 4 | 2 | stands on 2475,3462; 1 away | none | 10 | 11 | 18 | 3313-3337 |
| 6f2576e1 | 3 | 5 | 2 | stands on 2479,3463; 1 away | 5 | 11 | 12 | 19 | 11147-11174 |
| e8be9229 | 6 | 8 | 2 | walks to 2477,3463 (ticks 1955-1956); 4 away | 5 | 14 | 15 | 22 | 1944-1977 |

**Inferred:** the guard stands when the player is within a tile of him at that continue and walks otherwise: the only
difference found between the four recordings and e8be9229. He moves once more in two of them, each its own way, and ours does
not: in 6f2576e1 to 2477,3462 once the player is two tiles away at the ladder (ticks 11164-11166), in e8be9229 back to
2479,3463 as the player comes (1963-1965).

In 9fc75a7e the player stands west of the ladder, which is in their way: the guard comes up at 2475,3462 and neither moves.

A player who logs out in the cell before the King speaks comes back to it without him: Charlie's talk brings him, and
from there it is the King's own talk, stage 80 included. From outside the cell at that stage Charlie's talk ends before the
King; Glough arrests the player (again). **Ours:** no recording shows either.

**Femi's cart** (from the continue of "Jump in the back of the cart"): the player sets off for 2461,3379 on that tick, and
after their wait turns to the cart, climbs in (seq 828) and is at 2459,3409, with Femi at 2458,3409, her cart (loc 308) at
2458,3410 and her next line on that tick: from two tiles away at +6 (84756ca9 ticks 3826-3832), from three at +7 (3c2b27ed
7055-7062, e8be9229 2382-2389, 9fc75a7e 3756-3763, 6f2576e1 11607-11614).

**The office** (from the continue of "Follow me."): the fade starts at +2 as the player walks north towards 3001,3047; at
+5 they are at 2955,3033 with the office foreman at 2954,3031. From +6 they walk by 2957,3034, 2955,3032 and 2954,3031 to
2954,3025, the foreman from +8 to 2954,3024, the fade lifts at +7 and "Tell me again why you're here." comes at +20
(6f2576e1 ticks 11401-11421, 84756ca9 3618-3638, e8be9229 2165-2185). 3c2b27ed (6873-6894) lags by one from +6 on. In 9fc75a7e (3564-3582),
which set off from two tiles further north, the player arrives on 2954,3032, walks straight down from +8 and is asked at
+18; one recording, not followed. The dock foreman walks along behind the player in all of them; ours stays.

Walk clicks sent during these walks do nothing (e8be9229 ticks 1167-1175 and 1968-1970). **Ours:** teleports, items and
other clicks are refused with them. If something else moves or kills the player, the scene stops there; talking to the
King or Glough starts it again.

Not sent by us: the busy varbit (12393), which the talk before sets and which stays set through these scenes.

## Femi's boxes and the stronghold gate (rsprox local 105527, 105728, 105974, 105978, 105981, 106205)

Before the quest, the first Open of the main gate from outside does not open it: Femi says "Hello there." and asks
for help with her boxes. After "Okay then." and her "Thanks traveller!", the player walks to 2461,3380; at +4 from
that continue turns to the Boxes (361, at 2460,3380), reaches at +5 (seq 827), the Boxes go at +6, reaches again at
+7, and at +8 her Cart (307, 2458,3378) becomes the loaded one (308); "Thanks again friend!" at +9. Clicks meanwhile
are dropped. Both locs change for everyone.

The gate itself (also rsprox 1694, 2769 and 2916 going out) is passed, not left open: the player lines up on x 2461,
it opens into 191/192 with an inviswall down the passage, the player walks the three tiles from the next tick, and it
shuts 4 ticks after opening, with no sound.

**Ours:** the Boxes and the empty Cart come back 100 ticks after they change (still changed after 54 ticks in 105981,
reset by 1,168 in 105728). "Sorry, I'm a bit busy." and Talk-to afterwards ("The little gnome is too busy to talk.")
follow the Wiki; no capture shows either. The player's line after the choice stays the transcript's "OK then." (live:
"Okay then.").

## Arriving at the locs (five public rsprox.com recordings)

Glough's cupboard, chest and trapdoor and the roots act two ticks after the last step of a player who walks up, and at
once for one already beside them: live's arrive delay (`plugins/objects/ArriveDelay.js`). The recordings are on normal
worlds, revisions 242 and 243: `6f2576e1aa094a54a3d02ad6234cccfc`, `9fc75a7e293e46fba628daa8d19911e8`,
`3c2b27edff574d7d80fbd9f9d85d1f32`, `e8be92291af84c4582362643002b3f38` and `84756ca9ddc540208c9cf60b7f5ebcb2`.

| Loc | Last step, reach, result | Already beside it |
| --- | --- | --- |
| Cupboard (2434), Open | 6f2576e1 11114, 11116, 11117; 3c2b27ed 6613, 6615, 6616; e8be9229 1902, 1904, 1905 | none recorded |
| Chest (2436), the key used on it | 3c2b27ed 7414, 7416, 7417; 9fc75a7e 4123, 4125, 4126 | e8be9229 2687-2689; 84756ca9 4171-4172 |
| Trapdoor (2444), Climb-down | 3c2b27ed 7638, 7640; 9fc75a7e 4364, 4366; 6f2576e1 12207, 12209 | none recorded |
| Roots (1985, 1986), Search | e8be9229 3407, 3409, 3410; 3415, 3417, 3418; 3429, 3431, 3432; 3438, 3440, 3441; 3445, 3447, 3448; 3452, 3454, 3455; 3466, 3468, 3469 (the rock); 9fc75a7e 4726, 4728, 4729; 4733, 4735, 4736; 4761, 4763, 4764; 6f2576e1 12583, 12585, 12586 | e8be9229 3418-3420, 3456-3457; 9fc75a7e 4769-4770 |

The pillars have no such delay: the twig goes on the tick after the last step (3c2b27ed 7605-7606, 7615-7616, 7625-7626,
7633-7634; 9fc75a7e 4348-4349, 4358-4359; 6f2576e1 12176-12177, 12185-12186, 12194-12195, 12201-12202; 84756ca9 4514-4515,
4521-4522, 4528-4529, 4535-4536).

**Inferred:** Open on the chest and going down the trapdoor again after the demon's defeat take the same delay as the
recorded op on the same loc. **Ours:** a player moved, killed or logged out in the delay gets nothing, and world clicks on
its last tick are dropped.

## Chat heads (public rsprox.com recordings)

Live sends a chat animation with every spoken line. `server/plugins/quests/data/grand-tree-chatheads.json` holds it for the
202 of the quest's lines that the recordings show, by speaker and words; they agree on every line that more than one of
them shows: `6f2576e1aa094a54a3d02ad6234cccfc` (ticks 10190-12894), `9fc75a7e293e46fba628daa8d19911e8` (2360-4936),
`3c2b27edff574d7d80fbd9f9d85d1f32` (5740-8218), `e8be92291af84c4582362643002b3f38` (1035-3554) and
`84756ca9ddc540208c9cf60b7f5ebcb2` (2566-4938), all on normal worlds, revisions 242 and 243. Without it most lines had the default, 589.

Femi's talk about her boxes is on her own page, so it has its own section in the file: "Hello there." 567, "Hi!" 567, "Could
you help me lift these boxes?..." 555, "Okay then." 567, "Thanks traveller!" 567 and "Thanks again friend!" 567, the same in all
eight recordings of it (e8be9229 ticks 919-946, 84756ca9 2450-2476, `728aadba6aac4523a418204b50b283c2` 5764-5787,
`2a829bf8edd8456d8be2fd037d3ea0a7` 6527-6547, `d6cfc3ea671d48f8b9c212de8c00dd2c` 7015-7034,
`8e49e9fb32d543ecbdc664779e55929f` 4532-4554, `9fea59ec00954c7b9f854a9521545510` 19336-19358 and
`ed8f50f43012463eaa6831e80b7f2fee` 11660-11681).

- **Inferred:** a recorded line repeated in a talk none of them shows has the same head there.
- Four lines are worded a little differently live (a comma, a capital, an exclamation mark, "Do this carefully!") and take
  the recorded line's head. "Right answer. I have to watch for imposters. What's Glough's favourite
  dish?" is two pages live (567, then 588) and one of ours: it has the first page's.
- 232 of the page's lines keep 589, because no public recording shows them: every line rsprox.com lists for these speakers was
  compared with them, and each was searched on rsprox.net by its exact text and by the speakers' names (2026-12-23). They are
  the offer turned down or "I'll be off now."; the King, Charlie and Captain Errdo when talked to again; a wrong translation;
  the King after Charlie's first talk; Charlie and the King after the arrest; Glough and the King after the lumber order; the guards
  at the gate; Errdo after "Sorry about that."; a wrong password, the other shipyard gate answers and the workers inside; wrong
  answers to the foreman; Femi paid 1,000 coins, and in her cart; Anita refused or again; Charlie and the King with the plans; lost
  items; the King before the demon is beaten or the rock found; Glough and the jogres' overhead words; Glough after the quest;
  Femi's "Oh, okay, I'll do it myself."

## Findings

Newest first. One line each, linked to its issue or PR when there is one.

- **fixed** The trapdoor, the ladder back up, Glough's arrest and Femi's cart took the same ticks from wherever everyone
  stood, the foreman's office ran a tick late, and a teleport on the way was pulled back into the scene. They now wait
  for each walk and hold the player.
- **fixed** The completion scroll drew the Daconia rock at its default size and place, and played jingle 238 instead of 153.
- **fixed** The screen stayed lit while the King's guard checked the passage.
- **fixed** Glough's cupboard, chest and trapdoor and the roots answered a tick early for a player who walked up to them.
- **fixed** Most of the quest's lines had the default chat animation.
- **fixed** ([#6544](https://github.com/RSPSApp/tsps/issues/6544)) A click on Glough while his guard climbed up
  restarted his talk and spawned a second guard; the shipyard gate's open leaves stood east of it, split apart.
- **fixed** The whole quest follows rsprox capture local 1002189 (above): stage timing, kept items, boxes, the
  translation menus, the arrest and release, the crash flight, the office, Femi's cart, the watchtower, Glough's
  pet and the scroll.
- **fixed** Translation quiz: the "previous options correctly/incorrectly" conditions now follow the picks, so a
  wrong translation reaches "Are you sure you translated correctly?" and the right one shows live's menus.
- **fixed** The lumber order is no longer taken by Charlie; the stage moves on with his clue line.

- **open** (travel_to) The planner routes through gate 190 at 2461,3384, which the live world doesn't have: "Object with id 190 does not exist".
- **open** (travel_to) The planner clicks "Open" on tree doors that are already open (1967/1968 at the base); nothing happens and the leg blocks. Walking through by hand works.
- **open** (travel_to) The Castle Wars recruiter transport (8644) to the Castle Wars lobby is blocked on "Join".
- **open** (Monkey Madness I) The shipyard gate guard (`enterShipyard`) refuses anyone opening the gate from inside without the royal seal, so a player who finishes the Karamja shipyard can't leave. Worked around with a Varrock Teleport (runes supplied as setup).
- **fixed** The staircase at 2389,3512 (climb-up) put the player on the tile in front of the stairs, blocking the way to Anita. Its landing is now declared as 2388,3513,1 in `plugins/objects/data/climb-links.json`.
- **fixed** The cave ladder at 2463,9897 didn't climb: its surface end is a trapdoor showing only "Open", so the generic pairing found nothing. Declared in the same file; it lands on 2464,3497,0, as recorded (rsprox.com 888beb96ea6949b4b459fade9565a747, revision 243, a normal world, tick 1250).
- **fixed** The watchtower tree (2447) climb-up landed on 2484,3465,2; it now lands on 2485,3465,2 (`GrandTree.Quest.js`).
- **fixed** Monkey Madness II's tree 28800 Climb-down landed on 2485,3464,1; it now lands on 2484,3463,1 (`MonkeyMadnessII.Quest.js`, the branch split from tree 13).

## Runs

Newest first. A rerun adds an entry; it never rewrites an older one.

### 2026-10-29 · agent · claude-haiku-5-5

- **Start:** fresh account, placed at the quest start (2466,3497,0) with `::tele` (the only teleport). Baseline: quest points 0, quest varp 0, all skills at 99, empty inventory and equipment.
- **Route:** King Narnode (start, stage 10) → Hazelmere on the island east of Yanille (20) → back to Narnode (30, correct translation picks) → Glough's tree house (40) → Narnode (50) → Charlie's cell (60) → Glough's cupboard for the journal (70) → confronting Glough (arrested to the cell, released, 80) → Captain Errdo's glider to Karamja → shipyard gate with the password Ka-Lu-Min → the Foreman's questions (lumber order, 90) → Charlie's clue (100) → Anita's key (ladder at 2389,3512) → Glough's chest for the invasion plans (110) → Narnode (120, four twigs) → pillars 2440–2443 in T-U-Z-O order (130) → trapdoor → black demon (140) → Narnode → Daconia rock from the roots (150) → Narnode completes (160).
- **Result:** stage 160; quest points 0 → 5; XP Attack +18,400, Agility +7,900 (+32 activity), Magic +2,150 (+35 activity); the Daconia rock consumed. The repeat talk with Narnode gave no reward. After a relog, stage, quest points and XP were unchanged, and the saved row held stage 160 and quest points 5.
- **Not checked:** the black demon was killed with `::maxgear melee` by the tester, so it isn't a natural-gear fight. Spirit tree and gnome glider access (the rewards) weren't used. The Quest Helper route wasn't compared step by step. The visual overlay wasn't checked. No recovery cases exist in this quest beyond the twigs and the replacement items, which weren't exercised.
