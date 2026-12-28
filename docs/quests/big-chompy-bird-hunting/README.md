---
quest: Big Chompy Bird Hunting
key: big_chompy_bird_hunting
status: passed
tested: 2026-10-23
tester: agent
model:
commit:
cache: osrs-241_2026-10-20
start: checkpoint
travel:
---

# Big Chompy Bird Hunting

Toad inflation, a real Chompy kill, Rantz hunt/cooking and the hand-in completed naturally on one account from a fresh start. Rewards matched the source exactly and survived relog.

## Findings

- **fixed** Item-on-NPC on swamp toads returned "I can't reach that!" until a shared MovementQueue/UseItemPacketListener reach fix.
- **open** Long westward walks beyond the local planner window stayed unresolved during an earlier checkpoint.

## Capture facts (rev 242)

From the user's rsprox capture `BigChompyBirdHunting.bin` (revision 242.1, one account from stage 0 to 65,
then Rantz's hat menus and a second chest visit). Tick numbers are the capture's; the raw transcript stays
outside the repo. `server/tests/big-chompy-capture.test.cjs` checks these against the server.

| Ticks | Live |
| --- | --- |
| 169-182 | Start menu; "No." gives Rantz's practice line; "Yes." sets varp 293 to 5 on his "Good you creature..." line. |
| 541-543 | Arrows: 293 = 10 with the item box "Rantz takes six ogre arrows off you." (ogre arrow), the same line in chat after it. |
| 580 | 293 = 15 on Rantz's second answer to "How do we make the chompys come?" ("Dey's fussie eaters..."). |
| 628-657 | Fycie and Bugs at 15 and 20: "Rantz said that you play with the 'fatsy toadies'..." and their answers. |
| 645-651 | Chest Unlock: human_pickuptable (832) and "Humph!" as the click is handled (1747, from beside the chest); the next tick "You manage to lift the huge rock off the chest.", "I guess this is what an ogre would call a locked chest.", loc 3377 -> 3378, 293 = 20. Search: human_openchest (536), skillmulti mode 23 "How many would you like to take?" (max = free slots), then the item box "You take a pair of bellows." |
| 1739-1753 | A failed lift: "You strain to lift the huge rock off the chest...", two ticks later "... but it's just too heavy for you.<br>The experience has left you feeling temporarily weakened.", "Arrgghhhhh!", Strength 59 -> 58. Then "You take 8 pairs of bellows." |
| 712-725 | Suck: "You collect some gas from the swamp." (SwampBubbles). Inflate on arrival: "Come here toady!", human_chompybird_ogrebellows (1026) + spotanim 241 + sound 1455 (30 cycles late), the toad's chompy_toad_inflate (1019), "You manage to catch the toad and inflate it with the swamp gas."; four ticks later "You add the bloated toad to your inventory.", bellows (3) -> (2), the toad gone. |
| 1238-1248 | With three bloated toads: "One of your bloated toads manages to escape.", one toad leaves the pack and a swamp toad appears saying "Ribbitt!". |
| 779-836 | 293 = 25 on the player's "Yes, I have a 'fatsy toady'..."; the toad item box; on "Over 'dere creature..." varbit current_hint_arrow 7, camera look-at (2636,2966 height 25, rate 7) and move-to (2639,2956 height 900, rate 2), hint arrow on 2636,2966 height 32. Camera reset when the line is continued (809); arrow cleared 50 ticks after it was drawn (836). |
| 817-833 | Ogre arrow on Rantz at 25: "You show Rantz the ogre arrow." + "Creature already given Rantz stabbers..."; bloated toad: "You show the bloated toad to Rantz." + "Hey creature got da fatsy toady..."; bellows: "Nothing interesting happens." |
| 842-944 | Drop: "You carefully place the bloated toad bait." (spam), human_pickupfloor, the bait on the player's tile; 293 = 30. Rantz at 30 and 35: "There you go, I've placed the bait." page. The bait bursts 100 ticks later with chompy_toad_exploding and toad_burst (1457); the quest stays at 30. |
| 992-1018 | The demonstration from the landing: fly_down + "Sqwirk!"; +11 293 = 35; +17 Rantz says (and chat shows) "Hey, dere's da chompy, I's gonna shoot it."; +19 he shoots (ogre_longbow 1025, spotanim 243 height 96, sound 1452 range 10, projectile 242 41->116); the bird at the bait "Sqwark!" + sound 1453; +22 "Rantz keeps missing the chompy bird..." and "Rantz: Grrr...de'ese arrows are rubbish."; chompy_update_attack, "!!Croak!!" / "Gobble!", the bait gone and 293 = 40. No camera, no "A chompy swoops down!". |
| 1063 | 293 = 45 on the item box "Rantz hands over an ogre bow...". 1072: Claim-arrows without a diary tier, "You need to complete the easy, medium, hard or elite tier of the Western Diary to use this feature." 1081: the bow on Rantz, "Yeah, it's a goodly stabbie chucker...". 1089, 1358: Check kills, "You've scratched up no kills yet! You've got to complete the quest first!" |
| 1150-1154 | Bugs and Fycie at 45: "You's better talk to Dad, he might have something for you to do." / "...him chasey sneaky chompy." |
| 1323-1352 | At 45 the landing bird gets current_hint_arrow 7 and an NPC hint arrow. Its death: chompy_update_death and transformation to 1476 on one tick (same NPC), sound 1450, 293 = 50, arrow cleared, no drop. Pluck on arrival: "You start plucking the chompy bird.", human_pickupfloor, sound 2581; two ticks later the carcass goes, raw chompy and bones on its tile, 15 feathers in the pack, 30 Hunter XP. |
| 1367-1393 | 293 = 55 on "Okay's now you's needs to cook da chompy!". Rantz says "Onion" every time (1377, 1390, 1456); Bugs equa leaves (1415, 1431), Fycie tomato (1422, 1426). |
| 1472-1476 | The spit-roast: "You carefully place the chompy bird on the spit-roast.", varbit ogre_spit_roaster 1, human_cooking, two spit_roast sounds, the raw chompy gone; +2 "You add the other ingredients and cook the food.", varbit 2; +4 "Eventually the chompy is cooked.", varbit 0, human_pickuptable, the three seasonings swapped for the seasoned chompy, 293 = 60, item box "You use the onion, tomato and the equa leaves with the chompy bird to make a seasoned chompy." |
| 1504-1513 | The hand-in page; 293 = 65 after "It's my pleasure!", the seasoned chompy taken, scroll: 2 Quest Points, 1,470 Cooking XP, 735 Ranged XP, 262 Fletching XP, An Ogre Bow, Ability to make Ogre Arrows. |
| 1528-1668 | Post-quest menus: "What are the hats like?/Can you show me the hats please?/How many chompies do I have to stick?/Can I have a hat please?/Ok, thanks."; after "What are the hats like?": "How many chompies do I have to stick?/How do I get a hat?/Can I have a hat please?/Can you show me the hats please?/Ok, thanks."; after "How many..." the first again. Each hat shows in an item box. The bow on Rantz (1643) goes straight to "You show Rantz the marks on your bow.". |
| 103-130, 1759-1765 | The cave entrance and both exits: "You walk through the cave entrance into a dimly lit cave." / "You walk back out of the darkness of the cave into daylight."; the right exit 3380 lands where 3381 does. |

## Public recordings

rsprox.com recordings of normal worlds that play the quest from its start to its reward, compared with this server on
2026-12-23. `server/tests/big-chompy-recordings.test.cjs` checks what they add to the capture above.

| Recording | Revision, date | Start to completion |
| --- | --- | --- |
| `02541b7d88214cfc913245b3e8d13750` | 243, 2026-12-19 | 397-1629 |
| `f918e1293cbf419f9d0074755fabbae4` | 243, 2026-12-13 | 392-1139 |
| `b165e47ccfc4476ba94c1e1085ac7747` | 242, 2026-11-18 | 610-2154 |
| `60044141b7174d7f9a7f733c17f1a593` | 242, 2026-11-18 | 816-2428 |
| `4fe63981396c4167881a54e74f08bf79` | 243, 2026-12-12 | 4754-6134 |
| `2a829bf8edd8456d8be2fd037d3ea0a7` | 242, 2026-11-12 | 9267-11229 |

### The reward scroll

The bow is drawn at zoom 400 and placed at (78, 128), and the jingle is 154 ("quest complete 3"): on the completion tick of
every recording above.

### The demonstration

Rantz's show runs to its end whatever happens to the bait: 293 = 35 eleven ticks after the landing (or later, below), his line at +17, the shot
at +19, the miss at +22 and 293 = 40 with it, whether the bait has been eaten, has burst or is still down. This server first
waited for the bait to go, from a reading of the capture's ticks 1014-1018.

| Recording | Landing | Bait gone | 35 | Line | Shot | Miss and 40 |
| --- | --- | --- | --- | --- | --- | --- |
| `02541b7d88214cfc913245b3e8d13750` | 1213 (the bird's spawn cycle; out of view until 1220) | 1230, eaten | 1224 | 1230 | 1232 | 1235 |
| `f918e1293cbf419f9d0074755fabbae4` | 762 | 782, eaten | 773 | 779 | 781 | 784 |
| `b165e47ccfc4476ba94c1e1085ac7747` | 1263 | 1264, burst | 1274 | 1280 | 1282 | 1285 |
| `60044141b7174d7f9a7f733c17f1a593` | 1794 | 1819, eaten | 1805 | 1811 | 1813 | 1816 |
| `4fe63981396c4167881a54e74f08bf79` | 5744 | 5758, eaten | 5759 | 5765 | 5767 | 5770 |
| `2a829bf8edd8456d8be2fd037d3ea0a7` | 10313 | 10327, eaten | 10328 | 10334 | 10336 | 10339 |

In the last two the bird is still eating eleven ticks after it landed ("Sqwark!" at +9), and 293 = 35 comes the tick after the
bait goes (+15); the rest keeps its distance from there.

His arrow (projectile 242) starts at client cycle 41 and lands at 46 plus 5 a tile between him and the bird: 121 at 15 tiles
(02541b7d, f918e129), 116 at 14 (60044141), 106 at 12 (b165e47c).

The toad's "!!Croak!!" comes with toad_croak (1458, range 5) on its tile (02541b7d 1229, f918e129 781, 2a829bf8 10326).

### The bait

The tick after a toad is put down the player walks one tile west off it and 293 goes from 25 to 30 (`02541b7d` 782-783,
`f918e129` 713-714, `b165e47c` 988-989, `60044141` 1322-1323, `4fe63981` 5063-5064); the same step follows every later toad.
Counted from the tick the toad appears:

| What | Ticks later | Seen at |
| --- | --- | --- |
| First try | 24 | `60044141` 1770 to 1794 |
| Second try | 49 | `02541b7d` 1352 to 1401, `f918e129` 713 to 762, `b165e47c` 1884 to 1933, `4fe63981` 5695 to 5744 |
| Third try | 74 | `2a829bf8` 10239 to 10313 |
| Fourth try, and the burst on the same tick | 99 | `b165e47c` 1164 to 1263, `60044141` 1999 to 2098 |
| Burst unanswered | 99 | `02541b7d` 782 to 881 and 977 to 1076, `b165e47c` 988 to 1087, `60044141` 1322 to 1421 |
| The toad itself goes | 100 | the tick after each burst |

"You're hit by bits of exploding toad!" is a spam message, with a hit of 1 or 2, for the player on the next tile
(`60044141` 2098, `4fe63981` 5162, 5308, 5460 and 5631). Ours: a player who can't step west takes the east, south or north side.

### Where a toad goes

Drop keeps the toad and says why (the words are the Wiki's; no recording shows a refusal):

| When | Where | Message | Source |
| --- | --- | --- | --- |
| Any time from 293 = 25 | Outside the ogre area | "You won't attract a chompy bird this far away from the ogre area." | Transcript:Bloated toad |
| Until Rantz lends the bow (293 under 45) | The ogre area, away from Rantz's ground | "This is too far away for Rantz to shoot the chompy bird." | Transcript:Big Chompy Bird Hunting |
| After the quest | Rantz's ground | "Rantz doesn't like it when you chompy hunt on his turf. But you can hunt for chompys in the rest of the ogre area." | Chompy bird, Trivia |

Every recorded toad fits: during the quest on 2635-2636,2966-2967 (`f918e129` and the others above), after it in the marsh by Castle
Wars (rsprox 243/923348, 923350 and 923857). Ours: the edges. Rantz's ground is ten tiles round him and the marked tile, 2620-2646,2956-2991.
The ogre area is the marsh as the Wiki's Chompy bird map draws it, 2322-2434,3029-3077, and the Feldip Hills, 2435-2680,2875-3050.
Also ours: with the bow lent and the quest not done, any spot in the ogre area will do.

### A bird backs away

A bird that comes within two tiles of its hunter mostly backs off before it goes on to its bait. The tick after, also
while it is still landing, it says "Screech!" with sound 1448 for that player, faces them and stands; from the next tick it walks
away, one to six tiles in what is recorded, then returns (`60044141` 1795-1799, `b165e47c` 1357-1365 and 1936-1939, `4fe63981`
5747-5750, `2a829bf8` 10996-11006, `d8882e6aa9424079a7a6d8545c9a9a13` 234-236; rsprox.net 1694 ticks 3719-3722 and
3739-3742). It mostly faces them for the whole retreat; in `60044141` only on the tick it speaks. A bird that has been hit does
the same (rsprox.net 948 ticks 20865-20868), and none is seen to hit back. Twice a bird backs off without a word (`02541b7d`
1411-1419, `f918e129` 767-770) and once it walks straight past the player (`2a829bf8` 10597-10598). That is the word on 9 of
12 first approaches.

Ours: three first approaches in four bring the word, once in a bird's visit, and each of one to six tiles is as likely.
Not made: the silent retreats, and the way live often goes. Ours walks straight away from the hunter; live does so in `2a829bf8`
10998-10999, but goes sideways in `60044141` 1797-1798 (hunter north-east, bird south-east), `4fe63981` 5749 (hunter south-west,
bird east) and twice in 1694, and turns between south-west and west in `b165e47c` 1359-1364. No rule for it is known.

### A bird leaves

A bird left alone says "Rawk!" 106 ticks after it lands and is gone three later: `60044141` 1794 to 1900, `2a829bf8` 10313 to
10419 and 10592 to 10698, and the capture's 992 to 1098. In `b165e47c` it was 102 (1263 to 1365), the tick after it was shot at.

### The clearing's arrow

It goes 50 ticks after it is drawn (`f918e129` 694 to 744, `60044141` 1290 to 1340, `4fe63981` 5049 to 5099). A talk open at
that moment keeps it until the chat closes, on the same tick (`02541b7d` 760 to 817, `b165e47c` 971 to 1022).

### Bellows on the bubbles

Ogre bellows used on swamp bubbles (684) fill the tick after the click just as Suck fills them: "You collect some gas from the
swamp." (spam), human_chompybird_ogrebellows (1026), ogre_bellows_use (241, height 64) and sound 1454, each 30 client cycles
late. `f918e1293cbf419f9d0074755fabbae4` ticks 632-633, `4fe63981396c4167881a54e74f08bf79` ticks 4970-4971 and 5488-5489, all
with one empty pair in the pack. Ours: with several pairs only the one used is filled.

Suck fills one pair at a time, the first in the pack that isn't full. With three empty pairs (slots 11-13), local recording
1003234 (the user's RFD-SkrachUglogwee, revision 243, a normal world) fills slot 11 at tick 488, slot 12 at 495 and slot 13 at
500, each with its own line, animation, graphic and sound. The player clicked again for each (491-494 and 498); clicks every
tick start the fill over, so the one at 495 came the tick after the last. The Wiki (Ogre bellows) has the player "attempt to
fill all the bellows in your inventory automatically", so one Suck goes on to the other pairs. Ours: the 5 ticks between them,
the length of the animation (30 client cycles of delay and 112 of frames). No recording leaves a second empty pair alone for
more than 3 ticks. A walk, another click, an inventory action, an attack or dying ends it.

### Chat heads

`server/plugins/quests/data/big-chompy-bird-hunting-chatheads.json` holds the chat animation of each line the recordings above
show, by speaker and our transcript's words; they agree on every line they share. Rantz's first line after the quest (567) is from
`6b502198734e43458c1b37e78a9d117d` (revision 243, 2026-12-17, normal world) tick 755. A line no recording shows keeps the
default, 589: the talk without arrows, the children's shops and their "talk to Dad" lines, the lost bow, the talk without a
toad, "Not yet!", and the hats. Rantz's "...did bad things to food...and belly." is live's "food... and belly." with one space
fewer in the transcript.

### Recorded differences (Wiki kept)

- Dialogue wording is the Wiki transcript's where the capture differs: the hat item boxes ("1 Feather white" for
  "1 Feather Plain", "blue" for "Rune", "yellow" for "Gold") and the "How many chompies..." answer
  ("...for a hat. ~ Rantz flashes fingers at you, you think he means 30. ~" for "...for a hat: ~ Rantz flashes
  his fingers. You think he means 30. ~"). Of the transcript's two "What are the hats like?" answers, the one
  live plays (colons) is used.

### Not done

- Rantz takes any six ogre arrows. On the Wiki he refuses ones the player did not make ("Hey, 'dee'se stabbers no good! Did you make dem
  you's self? ..."; the quest page: "Rantz will not accept the arrows unless you make them yourself"). How live tells is not known: no recording shows the
  refusal, and no varp or varbit moves as a player makes theirs (`2a829bf8` ticks 9364-9366).

### Ours (no source)

- The chest lift, inflate, pluck and roast run one at a time (a second click does nothing); the player is not
  otherwise held, though the capture shows them busy.
- Taking bellows from a chest someone else opened still moves stage 15 to 20.
- A roast whose seasonings left the pack gives the raw chompy back: into the pack, else on the player's tile, or
  into the bank if it ends at logout. An Ultimate Ironman, who has no bank, gets it at the next login.
- A player in combat can't inflate a toad: "You can't inflate a toad while in combat.". The rule is the Wiki's (Ogre bellows and
  Bloated toad, Changes, 25 February 2016: "It is no longer possible to make bloated toads with ogre bellows while in combat.");
  no public recording shows the refusal, so its words are ours.
- The chest locks again 100 ticks after it is opened (Wiki: "it may lock again"); Unlock before stage 15 says
  "Nothing interesting happens."; full bellows used on the bubbles say "Your ogre bellows are already full of swamp gas.".
- The hunting hint arrow is cleared if the bird flies off unkilled.
- A bird lands only on a tile a walk out from the bait reaches inside the 3-10 tile landing square, never on
  water (#6281). The sea east of Rantz is water overlay with no collision, so a blocked-tile check alone put
  birds on it. Both captured landings (ticks 992, 1323) are on land; no source states the rule.
- Rantz's spit-roast is the map's one multiloc (multi_chompybird_spitroast_entity 6895 at 2630,2990, varbit
  ogre_spit_roaster; the capture's use at 1472 names 6895). Freeing Skrach's raw jubbly and skewered chompy cook
  on it too; Recipe for Disaster no longer spawns a second roast at 2632,2985 (#6281).
- An escaped bloated toad's swamp toad leaves again after 100 ticks; inflating with a full pack (and fewer than
  three toads) keeps the old "You need an empty inventory slot for the bloated toad.".
- Rantz's first seasoning line is rewritten to the player's own pick (the transcript's stage-50 page always says
  Onion; its repeat page picks at random).
- Rantz's price for a lost bow is rolled evenly from 500 to 549 each time he names it (Wiki: "[500-549]" in the transcript,
  "500-550" on the Ogre bow page, "changes each time"); no public recording shows the talk. After buying, the player's "No thanks..." is the transcript's.
- Post-quest Check kills rank lines: only 0 kills ("You've not even started.", rsprox 243/923344 t423) and the
  Ogre Expert band ("~ You're an Ogre Expert! ~", 243/950003 t386) are recorded. The other 17 hat bands' lines are
  ours, on the Ogre Expert pattern with the Wiki's rank names and "a"/"an" by first letter (for example "~ You're a
  Marksman! ~"); 1-29 kills (no hat band) sends no rank line (ours).
- Claim-hats with no chompy bow, under 30 kills or a full pack, and a pick of a hat already claimed, play Rantz's
  hat dialogue: no recording shows those refusals.

## Runs

### 2026-10-23 · agent · model not recorded

- **Source:** issue [#728](https://github.com/RSPSApp/tsps/issues/728) active (q006); moved here from its ledger on 2026-10-29. Proven against plugin hashes, not a commit, so a later plugin change is not flagged automatically.
- **Start:** checkpoint: fresh stage-0 prefix to stage 20; saved checkpoint resumed after later restarts.
- **Result:** varp 293 = 65; QP 0->2, Cooking +1,470, Ranged +735, Fletching +262.
- **Checked:** repeat dialogue (Rantz), relog (twice), save history, logout/offline.
- **Not checked:** No overlay, all-branch or recovery claim; No separate QP reading at stage 60; Later plugin edits and uncovered recovery need rechecks.
- **PRs:** [#1097](https://github.com/RSPSApp/tsps/pull/1097).


### 2026-11-24 · issue #6551

- Rantz's cache post-quest form 14794 exposes Claim-hats as op 4. It now uses the existing bow, kill-count,
  inventory-space and previously-claimed checks, sharing the same transcript/reward path as showing a bow.
- Recipe for Disaster's existing "Hey, I wanted to ask about hats..." choice now opens Rantz's ordinary
  hat conversation, as does the later "Ask about hats..." topic during the boat steps. Its Skrach topic and
  agreement remain available and keep their original progression.
- Both bows' post-quest Check actions show the same saved kill counter. The [Ogre bow Wiki page](https://oldschool.runescape.wiki/w/Ogre_bow)
  supports this mechanic; the completed-count message reuses the existing "scratched up" wording and is ours,
  with no exact post-quest message capture. The captured pre-quest refusal is unchanged.
- Bird snares accept walkable scenery through the existing box-trap placement check. The [Hunter Wiki](https://oldschool.runescape.wiki/w/Hunter)
  permits snares in bird hunting areas. Native Lay succeeds on cached Piscatoris Daisies 1189 at (2324, 3598, 0),
  while an occupied trap or blocked map tile still refuses and retains the item.
- Verification: `big-chompy-capture.test.cjs` and `hunter-box-traps.test.cjs`, 45/45 passed. The new tests reproduce
  the three missing entry points and both silent bow checks before the fix. They exercise raw native NPC packets,
  ordinary item/menu inputs, full-pack retry, kill/bow requirements, a claimed hat moved to the bank, and Skrach
  progression after using the hats topic. The existing quest and box-trap regressions also pass.
- Supplied setup: quest/skill checkpoints, inventory and position; the blocked-tile control deliberately supplies
  a player standing on a real blocking object. No game client, preview server, new retail capture or rendered
  audio/visual check was used. No generated game data was edited.

### 2026-12-19 · branch fix/chompy-post-quest-check-wording-unrecorded

- Post-quest Check kills (both bows) follows rsprox 243/923344 t423 and 243/923855 t520 (normal worlds): the game
  messages "You've scratched up a total of N chompy bird kills so far!" and a rank line, then an objectbox with
  chompy_bird_obj 2884, the same total and `<br><col=0000ff>` plus the rank line. This replaces the #6551 wording.
  Recorded rank lines: 0 kills "<col=0000ff>You've not even started." and, at 1000-1299 kills, "~ You're an Ogre
  Expert! ~" (243/950003 t386: comp ogre bow op4 at 1016 kills, normal world, flags 1). Every other hat band's line
  is ours on that pattern; 1-29 kills sends none (ours).
- Claim-hats follows rsprox 243/923350 t2079-2086 and 243/923857: skillmulti 270 mode 33 "Which hat would you
  like?" with every hat the kills have earned and the free slots as its count; a pick gives the hat, shows the
  objectbox "~ Rantz gives you the hat ~ ... ~ This is the hat for <rank> ~" and opens the menu again. A bow used on
  Rantz still plays the hat dialogue (capture tick 1643).
- Verification: `big-chompy-capture.test.cjs` 41/41 and `western-provinces-diary.test.cjs` 23/23; six of its tests
  fail with main's quest file, and the Ogre Expert case plus both bows' Marksman case (3) fail with the quest file
  before the rank lines were added.
