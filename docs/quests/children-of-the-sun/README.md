---
quest: Children of the Sun
key: children_of_the_sun
status: passed
tested: 2026-12-09
tester: agent
model: claude-opus-5-5
commit: 4a014cef42
cache: osrs-242_2026-11-03
start: fresh
travel: travel_to
---

# Children of the Sun

A fresh account finished the Wiki route from Alina through the tail, the eavesdrop, the
four marked bandits, the arrest and the palace-roof interrogation. Scenes now fade out and
in as live does (RSProx 1637), stage 14 is set at the arrest, the guard varbits follow
live, the scene tracks unlock where they play, and Alina and Noah leave once the tail is
done. Rewards, a repeat talk and a relog held, as did a logout in the fade after the cell.

## Findings

- **fixed** Completion left varbit 9652 (`vmq2_first_travel`) at 0. Live completion sets it
  to 1 (Quest Helper capture, 2025-08-05). Login and bootstrap now send 1 when a finished
  save is still at 0, and leave 2 or above alone.
- **fixed** After completion, Alina (12644) and Noah (12646) still played the quest-start
  dialogue. They now leave the square at stage 8, once the tail is done.
- **fixed** The tail failed only by distance. The guard now looks back at his five stops and sees
  a player who has not hidden, as [the tail](#the-tail) says.
- **fixed** The delegation, the bag guard and the eavesdrop were camera moves plus chat,
  with scene directions as game messages. They are now fades with the captured actors and
  shots, the eavesdrop starts without a door click, and speakers the Wiki names by
  description get live's "Bandit"/"Guard" name and chathead.
- **fixed** Stage 14 was set on the fourth mark and the guard varbits only used 0 and 2.
  Live keeps 12 through the marks and sets 14 at the arrest; the varbits are 3 at 10,
  1 at 12, 2 when marked, and 0/3 after the arrest.
- **open** The escort to the palace roof is a fade and a move to (3203, 3474, 2), as live
  shows it; the stairs are not walked.
- **fixed** Leaving the cell flashed through (10172, 3399, 2). It now moves straight to
  (3203, 3474, 2), and a logout in that fade wakes there.
- **fixed** "Children of the Sun", "Plots and Plans" and "The Burning Sun" unlocked together
  at completion. They now unlock and play at the delegation, the tail and the cell.
- **fixed** The interrogation, which opens by itself on the roof, closed as the player came into the cell, and they were
  back on the landing; so did every later talk with Prince Itzla. Only Sergeant Tobyn's went on. Twilight's Promise ends
  its own talks when the player is moved, and took these for its own.
- **open** Itzla's word is spelled "Kuaini" as the Wiki has it; recording 1637 shows "Kuani".

## Recordings

Public recordings of the whole quest, all revision 243, normal worlds. The tick is the quest's start message.

| Recording | Date | Quest starts | Completed |
| --- | --- | --- | --- |
| [fd0123f7](https://rsprox.com/recordings/fd0123f727c44940abd7bf4c72d526f0/?from=60&to=259#t110) | 2026-12-07 | 110 | 845 |
| [236d4c27](https://rsprox.com/recordings/236d4c27653e4032adaf7adf2f71e6a5/?from=2010&to=2209#t2060) | 2026-12-08 | 2060 | 2734 |
| [077a870d](https://rsprox.com/recordings/077a870d54774c10ab03f6426de8bc2b/?from=130&to=329#t179) | 2026-12-08 | 179 | 1055 |
| [f5e4a7bb](https://rsprox.com/recordings/f5e4a7bbba4246a29e3d2f4bf6ca040d/?from=8290&to=8489#t8342) | 2026-12-01 | 8342 | 9238 |
| [7c77a94f](https://rsprox.com/recordings/7c77a94f713d4a9aad27d4bf83d9b55a/?from=7950&to=8149#t8004) | 2026-12-14 | 8004 | 8984 |

### Who stands where

| NPC | Tile | Quest stages |
| --- | --- | --- |
| Alina, Noah | (3225, 3426), (3224, 3427) | 0-6 |
| Sergeant Tobyn | (3211, 3437) | 6-14 |
| Sergeant Tobyn | (3202, 3473, 2) | from 16, also after the quest |
| Prince Itzla | (3204, 3473, 2) | 16-20 |
| A bandit in the roof cell | (3201, 3470, 2), walking about | from 16, also after the quest |

The stages are the cache's: NPCs 6770, 6772, 6780, 6781, 6782 and 6791 change with varbit 9632. King Roald, Aeonisig
Raispher and two guards stand at x 3217 for the delegation's scene, and Tobyn stands at his post for the bag guard's.
After the quest he is on the roof in rsprox.net 3220 (t11691-11695), where one who has been to Varlamore gets three lines, ending
at "Glad to hear it."; that varbit 9650 decides this is inferred.

The ten guards of the marking, stages 10 to 14. Two stand still; each of the others walks the five by five tiles round its post, as in
all five recordings.

| Guard | Post | |
| --- | --- | --- |
| Bandits 1 to 4 | (3208, 3422), (3222, 3430), (3244, 3429), (3237, 3427) | 1 stands facing east, 4 facing north |
| Guards 5 to 10 | (3227, 3426), (3218, 3425), (3232, 3430), (3207, 3432), (3239, 3433), (3217, 3433) | all walk |

### The tail

Ticks count from the guard's first step (t206 in `fd0123f7`); the five complete tails have the same.

| Stop | Tile | Arrives | Turns back | Walks on |
| --- | --- | --- | --- | --- |
| 1 | (3239, 3429) | 10 | 17, west | 25 |
| 2 | (3243, 3412) | 43 | 50, north | 58 |
| 3 | (3239, 3401) | 70 | 77, east | 85 |
| 4 | (3243, 3389) | 105 | 112, west | 120 |
| 5 | (3253, 3397) | 136 | 143, west | 151 |
| Door | (3259, 3400) | 156 | stage 8 at 159 | |

The player starts at (3226, 3428). `7c77a94f` fails twice: a tile from the walking guard (t8133), and in his view
two tiles off as he looks back (t8225-8231). He turns to the player, says "Hey! What are you doing?" a tick later with "You
failed to stay hidden from the guard." and a fade, and two ticks after that the player is at (3225, 3427) without him. The stage
stays 6, and Alina's or Noah's talk starts the tail again.

Ours, not recorded: how far he sees (10 tiles, as Carl in Sins of the Father) and that his view is the quarter he looks to (every
recorded hiding place, 17 here and two more in rsprox.net 1637, is outside it or behind a wall); falling more than 14 tiles behind,
which plays the same scene with the Wiki's message; and that a login, a death or a teleport during the tail, from its first tick, leaves
it to Alina and Noah.

Also ours: he walks through every NPC. Live's tail is a private copy of the map with some forty townspeople walking about in it, and
in five recorded tails only a stray dog (2922) is ever in his way: he steps onto it both times without losing a tick (`f5e4a7bb`
t8535, `077a870d` t378). What he does at a person is in no public recording found. Held up here, by a townsperson or December's
Christmas crowd, he could end the tail for a player who did nothing wrong.

### The marking

A guard is marked from up to three tiles off, and the player does not walk up to him: from (3211, 3421) for the one at (3208, 3422) in
`f5e4a7bb` (t8794), and at two tiles in `077a870d` (t649, t691), `7c77a94f` (t8598, t8638) and `f5e4a7bb` (t8823). The marked guard stays where he
is and walks on from there (`fd0123f7` t532-537, `7c77a94f` t8611). Ours: that Unmark works from as far; no recording unmarks one.

### The house and the cell

- **The eavesdrop** (`fd0123f7` t367-419): the player walks to the window a tile a tick, whatever their run setting, from the scene's
  first tick (t367-372). The shot from outside the window starts a tick into the scene, the one inside the room
  comes with "You're late.", the first again with the player's last line, and the camera goes back as the player does. The house's
  south wall is cut away with the shot inside (t377) until the scene ends, on this player's screen only. In all five recordings the song stops 23 ticks into the scene and starts again two ticks later.
- **The delegation** (t135-204): two ticks into its fade the player is put at (3225, 3427), beside Alina and Noah, wherever they talked
  (t137; from another tile in `f5e4a7bb` t8367 and `7c77a94f` t8028).
- **The cell** (t657-778): three ticks in, the gate opens with sound 71 and Itzla is put at (3205, 3471), a tick later at
  (3204, 3470). The player follows him in, a tile a tick: (3205, 3472), (3205, 3471), (3204, 3471) (t661-663, the same ticks of the scene in
  all five recordings). The gate closes behind them at seven with sound 70. The one shot holds until the player is back on the roof, and the area's
  song comes with the fade in (t781).
- **The screen:** the delegation, the eavesdrop and the cell are cutscenes. The side tabs and the NPC and floor item menus go on the
  scene's first dark tick (t137, t367, t657) and come back two ticks into the fade that ends it (t204, t419, t778). The arrest, the escort
  and Itzla's leave only take the minimap.
- **Clicks in a scene:** a walk click does nothing. Two players click the minimap as the eavesdrop begins (`fd0123f7` t366, `236d4c27`
  t2307) and are walked to the window on the same ticks as the others. Ours, from no public recording: Escape, the run orb and the other
  clicks that close a box do nothing either while a scene holds the player, from its fade to the tick it lets go, as in the server's
  other quest scenes (`holdSceneClicks`). Also ours: a death, a teleport, a logout, or anything else on the server that closes the box ends the scene there: the player
  has everything back and stays where that took them, no later step runs, and the talk does not come back.
  A scene goes on only with its own talk or box up: another talk, a menu or a box that takes the chatbox ends it too, and stays up. One who
  is in the cell when its scene ends early, or logs in on one of its four tiles at stage 18 or 20, is put at the landing (3203, 3474, 2); one
  whom something else has moved, however near, is not.
- **Taken away in a talk** (no public recording): a player whom a death or a teleport has, or whom anything else has put on another
  tile, has left the talk and its scene. The next line, option or box of it closes the chat and does nothing else: no stage, no move, no
  completion. The death or teleport keeps its own hold on them until it is done, and a tail that was only beginning is started again by
  Alina or Noah.

### Varbits by line

| Varbit | Changes with | `fd0123f7` |
| --- | --- | --- |
| 9646 to 1 | "Bah! Boring! What about you, stranger?" | t104 |
| 9632 to 12 | "Alright, I'll get to it." | t507 |
| 9632 to 18 | "Excellent! Let's get started then." | t652 |
| 9632 to 22 | three ticks into the fade of "Itzla departs.", as he goes | t829 |

### Chat heads

114 lines carry the animation the recordings send with them, all five alike (Noah's line after a failed tail is in `7c77a94f` only, twice).
The number goes up with the rows a line fills, so Prince Itzla's "[player name]? Kuaini!" has 568 on two rows and 569 on three.
Twelve of the lines differ from live's by commas or by "Kuaini", which live spells "Kuani"; they are the same lines of the same talks.
The 23 other lines a player can be shown are in no public recording and keep the default head, but for "Alright, I'll be back soon.", which
has the one another quest's recordings gave it. They are the answers about Varlamore, the refusals, the talk after the start, and Tobyn's
reminder and his answer to a wrong guard.

## Runs

### 2026-12-09 · agent · claude-opus-5-5

- **Start:** fresh account. Quest points (varp 101) 0, varbit 9632 = 0, varp 4075 = 0,
  guard varbits 9633–9644 = 0, 9645 = 0, 9646 = 0, 9652 = 0. Empty inventory and
  equipment, all skills 1. Placed at (3222, 3428) with `::tele` (the only teleport).
- **Route:** Talk-to Alina: 9646 → 1, Yes → stage 2, "When will this delegation arrive?".
  The delegation scene faded out and in with the transcript held, then the bag guard
  walked out to Tobyn and past Alina, and the tail began behind a fade at stage 6. Two
  tails failed by standing still ("You failed to stay close enough to the guard."), and
  Alina restarted the tail each time. The third stayed 2–6 tiles behind for 86 steps to
  the door, and stage 8 began the eavesdrop at once. No door click was needed, and the
  speakers showed as "Bandit". Stage 10 set all ten guard varbits to 3, and seven plain
  guards stood in the square. Alina and Noah were gone. `travel_to` Tobyn walked 46 tiles
  with no blocked leg. His briefing reached stage 12 with every post at 1 (Mark). Marking
  real guard 12680 at (3224, 3427) set its varbit to 2 and Unmark put it back to 1. Marking the
  four bandit posts gave `2222111111` at stage 12. Tobyn's hand-in faded to the arrest:
  stage 14 with `0000333333`. The escort faded to the roof at stage 16 and went straight
  on to "Ah, nilsal, sergeant.". The interrogation reached 18 in the cell and 20 leaving it.
  A logout in the leaving fade and a login woke at (3203, 3474, 2). Talking to Tobyn
  resumed at "I think we got what we needed there.". The exit faded at 22, and the
  closing talk finished at 24.
- **Result:** "Congratulations, you've completed a quest: Children of the Sun". The reward
  scroll listed "1 Quest Point" and "Access to Varlamore". Quest points 0 → 1, 9645 = 2,
  9646 = 1, 9652 = 1. No XP or items. A repeat talk on the roof gave Tobyn's closing
  line and no second reward. After a relog, stage 24 and 1 quest point held, and the
  roof actors were gone. `travel_to` from the roof to the square walked 70 tiles through
  the door with no blocked leg. Tobyn gave his post-quest talk and Alina and Noah were
  absent. A second fresh account replayed the delegation without pressing continue on
  held boxes, and every Wiki line from "There they are" to "Now where might you be
  going with that...?" showed.
- **Not checked:** being spotted by standing on the guard, starting with Noah, the other
  Alina options, the members gate, the first Quetzal trip, and logging out mid-tail,
  mid-marking or mid-cell (the parity tests cover those).

### 2026-10-30 · agent · grok-4.7

- **Start:** fresh account Tester. Quest points (varp 101) 0, stage varbit 9632 = 0, varp
  4075 = 0, guard varbits 9633–9644 = 0, 9645 = 0, 9646 = 0, 9650 = 0, 9652 = 0. Empty
  inventory and equipment. Every skill already 99 (13,034,431 XP). Placed at 3223, 3424
  with `::tele` (the only teleport). No items. The user watched in their own client. The
  route was played on upstream/main `f708f22315dd`; the 9652 login check is on `aae31c4bcf84`.
- **Route:** Talk-to Alina (12644). Varbit 9646 → 1. Yes, then "When will this delegation
  arrive?". Stage 6 and the bag guard (12661) spawned. Two follows lost the guard after a
  pause and returned to stage 2 with "You failed to stay close enough to the guard.";
  talking to Alina restarted the tail. The third follow stayed a few tiles behind and
  reached stage 8 at the door. Open on door 50048 at (3259, 3400) played the eavesdrop and
  reached stage 10. `travel_to` Sergeant Tobyn (12648) at (3211, 3437) walked 46 tiles with
  no blocked leg and no note. His briefing reached stage 12. Mark on the four bandit posts
  (3208, 3422), (3221, 3430), (3246, 3429) and (3237, 3427) set varbits 9633–9636 to 2 and
  left the real-guard varbits at 0. Stage 14. `travel_to` back to Tobyn walked 32 tiles,
  again clear. The report teleported to the roof (3203, 3473, 2) at stage 16. Talking to
  Tobyn ran the interrogation: 16 → 18 on the roof, 18 → 20 through (10172, 3399, 2),
  20 → 22 as Itzla left, 22 → 24 complete.
- **Result:** "Congratulations, you've completed a quest: Children of the Sun". Quest points
  0 → 1. No XP change and no items. Varbit 9632 = 24, 9645 = 2, 9646 = 1, 9650 = 0.
  Varbit 9652 was still 0 on that completion. `travel_to` from the roof back to Alina
  walked 75 tiles (two doors, a ladder and a staircase) with no blocked leg and no note.
  A repeat talk replayed the start and offered Yes/No; No left stage 24. The user logged
  out and back in: stage 24, the four marks, 9645 = 2, 9646 = 1 and 1 quest point all
  held, and 9652 was still 0. After the fix, logging in again left stage 24, 9645 = 2,
  quest points 1, and set 9652 to 1 (varp 4076 = 512). Skills, inventory and equipment
  were unchanged.
- **Not checked:** marking or unmarking a real guard in-game (the parity test covers a
  wrong guard), being spotted by standing on the guard, choosing Yes on the post-quest
  start prompt, starting with Noah, the "What can you tell me about Varlamore?" and
  "How come you know so much?" options, the members gate, the first Quetzal trip
  (9652 from 1 through 2, 3 and 4, and varbit 9650), climbing the palace stairs instead
  of the escort teleport, and logging out mid-tail, mid-marking or mid-cell. The three
  music tracks were already unlocked by completion, so their earlier cue points were not
  replayed.
