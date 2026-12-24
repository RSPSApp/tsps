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

They are named by their first eight characters below.

## Findings

Newest first.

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

## Runs

No run yet. Tracked in issue [#728](https://github.com/RSPSApp/tsps/issues/728) other; PRs: [#1170](https://github.com/RSPSApp/tsps/pull/1170).
