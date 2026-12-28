# Haunted Mine: Treus Dayth's fight

The fight is `server/plugins/quests/hauntedmine/Encounter.HauntedMine.js`; the key scene that summons him and the kill are in
`HauntedMine.Quest.js`. It affects NPC 3616 of the quest only; the Nightmare Zone forms are unchanged.

It follows sixteen fights in three public normal-world recordings of revision 243 on rsprox.com, listed in
[the quest's page](quests/haunted-mine/README.md#recordings): one in 73c0ea1a (t1444-1886), one in ade3a5a1 (t1303-1585) and
fourteen in 8904ca58 (t2923-21717). `server/tests/haunted-mine-treus.test.cjs` plays five of them back tick by tick from
`server/tests/data/haunted-mine-treus-fights.json`.

## The summon

Ticks from Treus's spawn (T).

| Tick | What happens |
| --- | --- |
| T | Treus at 2788,4458 with `bossghost_summon` (1437) and sound 1595; the camera turns to him |
| T+2 | the wide camera |
| T+4 | the crane behind the player swings, its animation held back 50 cycles; Treus plays 5545, sound 1594 |
| T+7 | the crane hits, the camera is given back, the hint arrow is set on him, and he fades out for his first glide |
| T+8 to T+11 | 2786,4458, 2784,4458, 2782,4458, 2781,4459 |
| T+12 | he takes a tile of the west side and fades in |
| T+13 | his body is back and he can be attacked |

## His attacks

- Every five ticks while he is visible, and at fixed steps of a glide. An attack goes for the tile the player stood on a tick
  before it.
- **A crane** directly beside that tile, not at its corner, turns and swings (1452, sound 1608) and hits up to 10 a tick
  later, wherever the player has gone.
- **A cart's run:** on one, the cart is set off (sound 1602). From the next tick it rolls to the other end, a tile a tick, and
  rests there. While it rolls no other attack comes for a player on that run. Crossing a run between his attacks sets nothing
  off. On the two short runs of y 4456 the whole open stretch of track counts.
- **Anywhere else** a pickaxe: spotanim 308 on a floor tile one to five tiles away, projectile 309 from cycle 20 to
  28 + 8 for each tile, sound 1611, up to 15. Protect from Missiles leaves two thirds.
- A rolling cart that reaches the player shoves them a tile a tick, one past its last tile and onto a blocked tile too: exact
  move over cycles 10 to 30, 1441, sound 1603 and a hit of 0 to 10 each tick. (The Wiki gives up to 9; 10 is recorded.)

## His glides

- An attack that lands on him, hit or miss, can send him off on that tick. Nothing else does. That hit counts; from the
  next tick he is the faded form (3617) and can't be attacked.
- He has six places round the room: west, north, north-east, east, south, south-west. In 77 recorded glides he never went to
  one next to his own.
- Every glide goes back to 2788,4456, rests there a tick and goes out again, by the same tiles each time. He attacks at the
  same steps, and fades in (1438, sound 1601) with an attack five ticks after the last of them. His body is back a tick later.

## His fall

- On the killing hit's own tick: death animation 5542, sound 1597, stage 9 and "As you make the killing strike, the
  machinery within the room falls silent." in a box. He is gone four ticks later (73c0ea1a t1882-1886).
- A pickaxe thrown on that tick still lands (t1885). Nothing new comes.
- Others in the room can see him (8904ca58 t18386). Only the player he came for can attack him.

## Leaving

- A teleport ends the fight: he is gone and the key has to be reached for again (8904ca58 t3217, ade3a5a1 t1585).
- By the door he waits with the hitpoints he has left (Wiki, Haunted Mine: "the boss will have the same amount of health when
  you re-enter"). No public recording leaves by it.
- A cart stops short of a teleporting player. In 8904ca58 it stayed at (2787, 4462) from t17157 through
  removal at t17161. A patrol cart did the same at (2727, 4501) in 1768 (Leagues V, t5417-5419).
- Clearing the arrow leaves hint varbit 14192 at 7.
- Death and logout remove him.

## Ours

- The chance that an attack sends him off, 0.56: 77 of 137 recorded attacks did, as often early in a fight as late. The
  Wiki says he shifts, and sets carts off, more often the closer he is to dying; the recordings don't show that.
- The chance of a melee attack on a player beside him, 1 in 100, up to 8. The Wiki says he "may rarely" use one. All 119
  recorded attacks on a player beside him were pickaxes.
- Which of the recorded tiles he takes at a place, and which floor tile a pickaxe comes from.
- He leaves for good ten minutes (1,000 ticks) after his player went out by the door. The Wiki gives no time.
- A cart under way finishes its run at once when nobody is left to fight.

## Not built

- The Wiki says Protect from Melee "helps to mitigate some of the damage" of the cranes, without a figure. Their damage has no
  style here, so it doesn't.
