---
quest: Spirits of the Elid
key: spirits_of_the_elid
status: untested
tested:
tester:
model:
commit:
cache:
start:
travel:
---

# Spirits of the Elid

Not played in a client from start to finish. The parts below follow public recordings on normal worlds, revision 243:

| Recording (rsprox.com) | Date | Quest ticks |
| --- | --- | --- |
| [3bcd4d934dca449cb8999543ee016750](https://rsprox.com/recordings/3bcd4d934dca449cb8999543ee016750/?from=784&to=984#t784) | 2026-12-16 | 784-1822 |
| [090b26996c5d49af911eafc5632da7ea](https://rsprox.com/recordings/090b26996c5d49af911eafc5632da7ea/?from=2805&to=3005#t2805) | 2026-12-12 | 2805-4011 |
| [3b14d17c959d451686c0a768c7e28eab](https://rsprox.com/recordings/3b14d17c959d451686c0a768c7e28eab/?from=7832&to=8032#t7832) | 2026-12-07 | 7832-9014 |
| [79a10e326abf447d9a724c0eda50aba9](https://rsprox.com/recordings/79a10e326abf447d9a724c0eda50aba9/?from=3395&to=3595#t3395) | 2026-12-13 | 3395-4495 |
| [6c40d2b021e84aa0952d3b9f4719dbae](https://rsprox.com/recordings/6c40d2b021e84aa0952d3b9f4719dbae/?from=1215&to=1415#t1215) | 2026-12-13 | 1215-1590, the start and the robes |

They are named by their first eight characters below.

From rsprox.net, after the quest, on normal worlds: [3023](https://rsprox.net/download/3023) (the dungeon's doors and the
spirits), [3199](https://rsprox.net/download/3199) (the crevice, with and without a light, and the genie),
[3018](https://rsprox.net/download/3018) and [333](https://rsprox.net/download/333) (the cupboards, the key and mending) and
[332](https://rsprox.net/download/332) (Habibah), revisions 230 to 232.

## Findings

Newest first.

- **fixed (live capture, 2026-12-24)** The player's own way to the rope down the root. The use is answered where the player stands, and from the
  next tick on the scene walks them to 3371,3129, a tile a tick and then at a run, whether their run is on or off; it takes no run energy (none of the four recordings drains any) and works without any. The lasso comes four ticks
  after a use from 3374,3128 (3bcd4d93 ticks 980-984, 79a10e32 3487-3491) or 3374,3126 (090b2699 3067-3071), and five after one
  from 3374,3125, which ends short: the rope is thrown, and the climb starts, at 3371,3126 (3b14d17c 8064-8073). A use from any of
  these tiles used to walk to 3372,3130 and end with "I can't reach that!", and one with run off from 3372,3130 never got to the lasso.
  - **Inferred:** a tick more for each tile beyond the first, for the tiles between the recorded ones.
  - **Ours (no public recording):** from further off the player first walks to 3374,3126. A click made with the use still acts and may end the
    descent; later ones do nothing.

  Covered by `tests/spirits-elid-root-lasso-step.test.cjs` and `tests/spirits-elid-rope-descent.test.cjs`.
- **fixed (2026-12-24)** Another chat opened while a channel is worked, its arrow flies or its player is held, or on the rope down the
  root, ends that step and is left alone; the step used to go on behind it. None of these steps has a box of its own, so none begins
  behind a chat opened on the way to it either. A channel whose water already runs stays clear, and rocks given up stop the pick's
  swing. Only the pop-up of a level the work itself brings, and the box of what it unlocks, stop nothing while they are the ones
  shown. **Ours (no public recording).**
  - One taken off the rope during its climb, by another chat or a logout, is put back at 3371,3129: nobody can walk off the
    climb's tile (3371,3132). Only that one tile counts.
  - A golem that has fallen still opens its door behind another chat: that is the golem's end, not a scene of the player's.

  Covered by `tests/spirits-elid-capture.test.cjs`.
- **fixed (2026-12-24)** A talk, a menu or a box left open as its player is moved away, or dies, does nothing when it is
  continued: it closes, opens no other line, menu or box, and gives, takes and moves on nothing. That goes for every line, menu
  and option of the quest's page and of its people's own pages (Ali the Carter's water sale aside); they used to go on from
  anywhere, and the start, the ballad, Shiratti's varbit (1445), the spirits, Awusah's crevice, the genie's deal and trades, the plinth
  and the cupboard's second box changed the quest with them. **Ours (no public recording).** Beside someone, the player may stand
  as far off as a ferry's last question allows (`plugins/world/LastClick.js`).

  Covered by `tests/spirits-elid-capture.test.cjs`.
- **fixed (2026-12-24)** The rope down the root and what interrupts it. **Ours (no public recording):** all of this.
  - A player who dies on it is let go: the hold, the climb, the fade and the camera end with the killing blow. The scene is as
    short as a death, so the player used to be moved into the cave, or on to stage 25, while dying.
  - From two ticks after the use on the run orb, emotes, worn items, prayers, spells, drops and Escape do nothing.
  - A click made as the rope is used acts on the tick between, as before: a step away ends the descent, and now so does the rope
    dropped or a teleport cast, with no camera, no cave and no stage. Both used to go on.

  Covered by `tests/spirits-elid-capture.test.cjs`.
- **fixed (live capture, 2026-12-23)** Chat heads: the 125 lines the recordings show play live's animation
  (`plugins/quests/data/spirits-of-the-elid-chatheads.json`): 65 from the five above (the start, Ghaslor's ballad, the spirits,
  Awusah's crevice, the genie's deal and trade), and 60 said after the quest, at the ancestral doors and at the genie's lamp
  (rsprox.net 3023, 3199 and 332, normal worlds, revisions 230 to 232). They also play on the speakers' own pages. Every line two
  recordings share has the same head in both. The other lines keep the default head (589).
  - No rsprox.com recording outside these five has a line of these people. On rsprox.net a text search finds them on normal
    worlds only in 3023, 3199 and 332; 324, 334, 337, 1023, 3159, 3160 and 3917 were not decoded. 1788 is the whole quest, on a
    Leagues world.

  Covered by `tests/spirits-elid-chat-heads.test.cjs`.
- **fixed (live capture and Wiki, 2026-12-23)** The talks.
  - Starting sends "You've started a new quest: Spirits of the Elid" (3bcd4d93 tick 784, 090b2699 2805, 3b14d17c 7832), and any
    level may start: the Wiki lists the four skills as not required to start. Awusah's "Yes." did nothing below them.
  - The spirits move the quest to 35 with the player's "Well that's all very interesting ..." (3bcd4d93 1370, 090b2699 3650,
    3b14d17c 8679, 79a10e32 3870) and Awusah to 40 with "Ohh there's a strange deep crevice ..." (1588, 3744, 8770, 4243). Both
    came as the talk's lines were prepared, so breaking the talk off early still moved the quest on.
  - Without the statuette Awusah and Shiratti have their lines for having lost it (Wiki transcript), and the genie trades for another.
    One in the bank is not lost; one on the ground is (Wiki, Statuette: the drop trick).
  - Live sets `busy` (12393) during every talk (3bcd4d93 739-791, 1304-1374, 1541-1599), which is not sent here.
  - The journal's words are still our own: no recording read opens it and the Wiki has no transcript of it.
- **fixed (live capture, 2026-12-23)** The completion. The scroll shows the statuette (zoom 400, at 78,128) and live's lines
  ("2 Quest Points", the three experience lines, "Access to Nardah's Shrine") with jingle 152; it showed the robe and three
  lines of our own, with the default jingle. The statuette, the soles and the ballad leave the bag (3bcd4d93 tick 1816, 090b2699
  3997, 3b14d17c 9014, 79a10e32 4491), and a banked statuette goes too (Wiki, Statuette).
  - What every quest's ending shares (the silence track, the run energy, the recent quests, the rating box) is in
    [Quest completion](../../quest-completion.md). Those ticks also have script 4871 `[0]` and `busy` while the scroll is open
    (3bcd4d93 1817-1821), and varp 456 to -50 and back and script 5931 `[4499, 0]` for a player with neither disease nor bleeding:
    not sent here.
- **fixed (live capture, 2026-12-23)** The crevice is climbed on a carried rope, by its Climb-down or by using the rope on it:
  "You climb down the rope." in a box, and the player lands at 3374,9305 without the rope as they continue it, on that tick or
  the next (3bcd4d93 ticks 1654-1659, 090b2699 3826-3830, 3b14d17c 8855-8861, 79a10e32 4321-4326; five more in rsprox.net
  3199). The box closes on that tick (3bcd4d93 1659). Walking off, a teleport, a death or a
  dropped rope before that leaves the player up and closes the box too, and the same is asked after the warning screen. The climb up plays animation 828
  and gives it back a tick later at 3375,2904 (3bcd4d93 1770-1771). Leaving any other way leaves the rope behind (Wiki). The rope
  used to be tied for good, and both climbs moved the player at once.
  - With no room for the rope the climb up gives it back at the player's feet, with this server's default lifetime: 300 ticks, shown
    to others after 100 (no public recording).
  - Without a light warning screen 570 comes first (rsprox.net 3199 ticks 10383-10386), and the genie's cavern is dark like the other dark areas: a warning, then the insects
    (Wiki, Light source). It used to refuse the climb in words of our own.
  - The screen darkens there by the light carried, as in this server's other dark areas (`darkness_level`, 278): 1 or 2 with a light
    (3bcd4d93 1659-1771, 090b2699 3830-3954, 3b14d17c 8861-8971, 79a10e32 4326-4447), and 3 with overlay 96 and no minimap without one
    (rsprox.net 3199 tick 10389). The insects sound as recorded (1582 with each line, 1581 each tick after, 3199 ticks
    10404-10422). Not sent here: `busy` during both climbs, and the multi-combat sign (4605) the cavern has.
- **fixed (live capture, 2026-12-23)** The shrine, the robes and the shoes.
  - The cupboard opens with animation 536 and sound 58, and a search leaves it as it is; it used to turn into an empty one for
    everybody. The robes come one box at a time (3bcd4d93 ticks 878-889, 090b2699 2938-2948, 3b14d17c 7953-7963), and only the
    pieces the player lacks: with the torn top in the bag, the bottoms alone
    (79a10e32 tick 3402). Pieces worn or banked count, dropped ones don't (Wiki: the drop trick). A search no longer starts or advances the
    quest.
  - Mending: "You mend the robes." in an item box, animation 2913 (top) or 2914 (bottoms), sound 2591 and 4 Crafting experience
    (3bcd4d93 900 and 914, and the same in the other three). No recording of the four uses up a reel, so thread wears as it does
    in Crafting, one reel for five uses; every mend took one before.
  - There is one ancestral key on the table, back three ticks after it is taken (3bcd4d93 934-937, 090b2699 3014-3017, 3b14d17c
    8011-8014, 79a10e32 3438-3441), and one pair of shoes, at 3439,2913 (3bcd4d93 1602). A second key and a second pair at
    3442,2917 were placed for each player on the quest.
  - The soles, the ballad and the statuette are shown in item boxes (3bcd4d93 1611, 858, 1737).
  - **Ours (no public recording):** with no room the ballad falls at the player's feet, theirs alone for 200 ticks. That is carried over from the cupboard's
    robes (6c40d2b0 1379-1590); it used to be lost, with the quest moved on. One who has it, in the bag, the bank or on the
    ground, gets neither another nor the box, and the genie's trade ends without a sole to give.
  - With no room the second sole falls at the player's feet with this server's default lifetime: 300 ticks, shown to others after 100
    (no public recording).
  - A search that finds nothing says "You search the cupboard but find nothing." (rsprox.net 333 and 3018, as
    `docs/loc-teleports.md` has it).
  - With no room a piece falls at the player's feet, to lie there for 200 ticks and never show to others, and the next search finds another
    (6c40d2b0 ticks 1374-1392); a search with fewer than two free spaces used to be refused.
  - Both cupboards shut with animation 535 and sound 57, and the other one opens and is searched like its twin (rsprox.net 333
    ticks 1396-1404 and 1598-1599, 3018 ticks 88-90, revisions 230 and 231).
- **fixed (live capture, 2026-12-23)** The three water channels are worked, not cleared at the click. Each ends with "The water
  flows into the hole.", its varbit, sound 1260 and 17.5 experience on one tick, and "You hear the whirr of machinery." three
  ticks on; none gave experience before.
  - South: the spiked block's line, animation 832 and sound 2581 two ticks after arriving, the water one tick later (3bcd4d93
    ticks 1090-1096, 090b2699 3407-3413, 3b14d17c 8370-8376).
  - East: the pick swings a tick after arriving, "You swing your pick at the rock." a tick later, and the rocks give way six
    (3bcd4d93 1165-1171), five (090b2699 3497-3502) or seven (3b14d17c 8232-8239) ticks after the first swing.
  - North: a hit on the target pays 4 Ranged and 4/3 Hitpoints experience at once and the arrow falls under it; it is down
    six ticks on (3bcd4d93 1251-1257, 090b2699 3278-3284, 3b14d17c 8535-8541). The recordings show whole numbers (4 and 1).
  - The player is held (`busy`, 12393) until the machinery's line, and clicks in between are dropped: from the block's line in
    the south (3bcd4d93 1092-1096), a tick after the water in the east (1172-1174), and from the water in the north (1257-1260);
    the same ticks in 090b2699 and 3b14d17c. The run orb, emotes, worn items, prayers, spells and Escape are held with them:
    ours, as in this server's other scenes (`holdSceneClicks`); no public recording tries them.
  - Boosts count towards the three levels of 37 (Wiki). The level is asked again as the block comes out, as the rocks give way and as the
    arrow lands: a boost that has run out by then stops the work with the usual refusal, no water and no experience, and the
    channel can be worked again. **Ours (no public recording).**
  - **Ours (no public recording):** five, six and seven ticks for the rocks are taken as equally likely. The Hitpoints experience
    is the usual 4/3 a damage, of which the recordings show the whole number, 1. Until the rocks give way a click, a step, a
    teleport or a death stops the work; a teleport, a death or a logout ends the hold.
    An arrow in the air still clears the channel after a teleport, without holding the player where they land; from the
    blow that kills its player, or after a logout, it counts for nothing and the target can be shot again. A player who dies as the
    water runs keeps the channel but gets no line of the machinery. A shot that is allowed always hits; the hitsplat on the target is not shown.
  - Any combat spell that can do damage brings the target down too (Wiki: "Attack it with Ranged or Magic"), and the channel
    still takes 37 Ranged. It uses its runes and pays its base experience, 2 Magic and 4/3 Hitpoints. Crumble Undead is refused:
    the target is not undead (Wiki). **Ours (no recording we found casts a spell at it):** it always hits, and the target is
    down after the arrow's six ticks.
- **fixed (live capture, 2026-12-23)** The golems' fights.
  - A golem steps in beside the player, not in the doorway: one of three tiles two north of the player at the white door,
    3371,9547 or 3371,9549 at the grey one, 3369,9555, 3370,9555 or 3370,9556 at the black one. On that tick it says "You may
    not pass!", a puff (spotanim 86) shows and the hint arrow points at it, and it goes for the player (3bcd4d93 ticks 1027, 1111,
    1191; 090b2699 3135, 3313, 3437; 3b14d17c 8128, 8273, 8407). It used to wait to be attacked.
  - Two ticks after it falls it is gone, with "You hear a click from one of the doors.", "The Golem disappears, but will be
    back to defend his door.", its varbit and sound 2400 (3bcd4d93 1080-1082, 1154-1156, 1242-1244).
  - **Ours (no public recording):** the door is won by whose golem it was, so a recoil or poison death counts too; the golem
    goes when its player teleports away, dies or logs out, but one already falling as its player teleports or dies still opens
    its door. A door tried while it falls brings another (Wiki), and the arrow stays on whichever still stands.
  - Live also shows the health bar overlay for the golem (varps 1682 and 1683, script 2376), not sent here. The line a wrong
    attack style gets here ("You can only damage this golem with ...") is in no public recording read: nobody used one.
- **fixed (live capture, 2026-12-23)** Every door of the Water Ravine Dungeon, and the genie's, is walked through and shuts
  behind the player. They used to move the player across the cave: the ancestral doors to the golems' corridor, the lake
  doors to the lake's far end, a golem's door into its room and a cleared channel back out of it.
  - The door gives way to a blocker, its open leaf stands beside it, the player walks one tile across and it is back two
    ticks later: the ancestral doors (3bcd4d93 ticks 1012-1014, 090b2699 3098-3100, 3b14d17c 8099-8101), the lake doors
    (1280-1282, 3542-3544, 8579-8581), the golems' (1086-1088, 1161-1163, 1249-1251 and the same going out) with sound 62,
    and the genie's (1669-1671, 1762-1764) with sound 56.
  - The key used on the ancestral doors works as a click (3bcd4d93 tick 1010). The message is a game message, on the tick of
    stage 27 and the step.
  - Without the key: "The door appears to be locked." (rsprox.net 3023 tick 308, revision 231). Without the robes or the ballad,
    the lock's words in a box and the player's line (3023 ticks 13-17). The lake doors' "The door is locked." is ours: no public
    recording read shows theirs.

  Covered by `tests/spirits-elid-capture.test.cjs` and `tests/spirits-elid-lake-door.test.cjs`.

- **open** The Wiki's rule that no cannon is set up past the ancestral doors.

## Runs

No run yet. Tracked in issue [#728](https://github.com/RSPSApp/tsps/issues/728) other; PRs: [#1170](https://github.com/RSPSApp/tsps/pull/1170).
