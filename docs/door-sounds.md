# Door sounds

## Darkmeyer

Opening the lower- and middle-tier map doors in Darkmeyer plays `A_DOOR_OPEN` (36).
Closing them plays `A_DOOR_CLOSE` (35). Both are private synths sent to the player
who uses the door, on the same tick as the loc swap.

| Cache door family | Open | Close |
| --- | --- | --- |
| `darkm_poor_door_closed` / `darkm_poor_door_open` (39372 / 39373) | Recording 3053, click 479, swap and synth 481 at (3599, 3323, 0) | Recording 3053, click, swap and synth 483 |
| `darkm_middle_door_closed` / `darkm_middle_door_open` (39406 / 39408) | Recording 3050, click 380, swap and synth 381 at (3605, 3358, 0) | Recording 3050, click, swap and synth 383 |

Private recording local 1000270 also shows the middle-tier open synth on tick 9436
and close synth on tick 9440. The Wiki documents access to Darkmeyer. The sound
IDs and their placement in the interaction come from the rsprox captures.
[Darkmeyer on the OSRS Wiki](https://oldschool.runescape.wiki/w/Darkmeyer),
[rsprox capture database](https://rsprox.net/database).

The shared door plugin chooses the click sound from the closed loc ID for both
operations. The regression test checks that each map swap and the actor's synth
reach their recipients on the same tick, and that stale clicks are silent.

Left open, both kinds close by themselves without a sound: 39 such closes, 499 to 503 ticks
after the door opened, are recorded with a player near (29 middle-tier, 10 lower-tier; revision
231 recordings 402, 411, 418, 3050 and 3052 among them), and none sends a door sound. At
(3619, 3381, 0) in 3052 the Open click at tick 7073 swaps the loc with its synth at 7075, and the
reverse swap at 7574 is silent. The other doors keep the positioned sound on a timed close. Audio
for the upper-tier `darkm_rich_door` family still needs captures.
[rsprox capture database](https://rsprox.net/database).

## Fremennik Isles doors

`Doors.plugin.js` keys these sounds by closed loc in the same click-sound table
(`DOOR_CLICK_SOUNDS`), used by single and double doors. A side with no recording keeps
the generic door sound. From rsprox captures:

| Door | Where | Live | Recordings |
| --- | --- | --- | --- |
| `fris_palisade_door_l` / `_r` (21507 / 21505) | Neitiznot palisade gate, 2328,3805 / 2328,3804 (face 2) | Open: both closed leaves go, synth 36. The clicked leaf opens as `fris_palisade_door_open_r` and its partner as `fris_palisade_door_open_l`, whichever leaf was clicked; 2329,3805 always gets rotation 1 and 2329,3804 rotation 3 | `door_l`: rec 2722 (rev 229) tick 75, rec 3027 (rev 231) tick 8896; `door_r`: rec 3027 ticks 6880, 7466, 10387 |
| `frisd_town_wall_door` (21399) | Jatizso town wall, 2407,3806 | Open: `frisd_town_wall_door_open` on the tile north, synth 71 | rec 3027 ticks 3760, 4738 |

The `_l` leaves are mirrored in the cache (`isRotated`) and the `_r` ones are not. Before this
change, every leaf opened as its own id + 1, so a click on `door_l` showed the leaves that live
shows for a `door_r` click. Both doors also played the generic 62.

Not covered: neither door has a recorded Close made by the player. The palisade Close windows
(rec 3027 tick 8871, rec 90 tick 9134) were cut off by the next click, and the gate shut with
no synth to the recorder. So both still play the generic close sound (60). Ours.

## Rellekka cloth doors

Rellekka's cloth doors (`viking_fur_door` 4250) don't swing. Open replaces the closed loc with
`viking_fur_door_open` (4251) on the same tile with the same rotation, as the Pollnivneach
curtains do (`IN_PLACE_DOOR_IDS`). 4251 has no clipping, so the player walks through it. Both
Open and Close play `curtain_open` (59) as the opener's private synth.

| Operation | Recordings |
| --- | --- |
| Open | local 1002313 ticks 86 (2664,3652, rotation 2), 92 (2671,3652, rotation 0), 2355 and 3510 (2627,3675, rotation 0): swap and synth 59 one tick after arrival |
| Close | local 1001646 tick 1425: synth 59 and `viking_fur_door` back on the same tile |

## Nicedoor double doors

Some double doors use `nicedoor_open` (81) and `nicedoor_close` (80) instead of the
plain door pair (62/60). The shared door plugin lists them in `DOOR_CLICK_SOUNDS` and picks
them from either closed leaf's ID.

| Cache door family | Open | Close | How it is sent |
| --- | --- | --- | --- |
| Arceuus `archeuus_door_double_left/right_*` (turquoise 28456/28460, green 28457/28461, red 28458/28462, blue 28459/28463) | Private recordings local 1001998 ticks 1222-1223 and 1335-1336 (blue, (1718, 3727-3728, 0)), local 1000453 ticks 9679-9681 (green, (1642, 3805-3806, 0)) | Recording 2297 ticks 448-457 (turquoise, (1632-1633, 3817, 0)) | Area sound, range 1, on the clicked leaf's tile |
| Goblin outpost `goblin_outpost_poordoor_double_inner` / `_doubler_inner` (12446 / 12448) | Private recording local 1001339 click 301, swap and synth 302 at (2957-2958, 3509, 0); recording 3243 | local 1001339 click 308, swap and synth 309 | Private synth to the player using the door |

The Arceuus leaves of one colour are four loc IDs apart, so the consecutive-ID pairing
cannot find them. The plugin lists the four colour pairs, and any left leaf partners any right
leaf: the map mixes colours in two doorways (blue left beside green right at (1678, 3784-3785, 0),
opened as one pair in recording 1702 tick 767; turquoise left beside red right at (1678, 3802-3803, 0)). Both leaves turn on their own tiles
into their `_open` locs: the right leaf turns one step clockwise and the left leaf one step
anticlockwise, as recorded. The red set has no recording. It shares model 30746 and the ID layout of
the other three, so the plugin treats it the same way.

## Posh doors

The posh doors (`poshdoor` 1540 and `poshdoor_reverse` 46863) open with
`nicedoor_open` (81) as the opener's private synth, on the tick the leaf
swaps, instead of the generic `door_open` (62). Closing `poshdooropen`
(1541) back to 1540 plays the paired `nicedoor_close` (80) the same way.

| Cache door family | Where | Recordings |
| --- | --- | --- |
| `poshdoor` (1540) / `poshdooropen` (1541) | 2524,3495 | Submission 20261018 (rev 241): click t198, swap to `poshdooropen` at 2525,3495 rotation 3 and synth 81 on t200 |
| `poshdoor_reverse` (46863) / `poshdooropen_reverse` (46864) | 2570,3271 | Recording 1694 (rev 226): click t6703, swap on the same tile to rotation 1 and synth 81 on t6704 |

Successful Close clicks of `poshdooropen` back to `poshdoor` play synth 80
on the swap tick, to the player only (the stuck-door response — synth 61, no
swap, rsprox 2297 ticks 99-100 — is separate). No recorded Close of the
reverse door exists, so `poshdoor_reverse` keeps the generic door close (60).
The shared door plugin lists both in `DOOR_CLICK_SOUNDS`, and
`server/tests/double-door-sounds.test.cjs` checks the pair through the door
plugin.

## Dorgesh-Kaan inner door

`dorgesh_inner_door_closed` (22914) opens with synth 71 and closes with
synth 70, each as the opener's private synth on the tick the leaf swaps:
open at 2708,5362 rotation 1 (recording 1694, click t412, swap and synth
t415) and at 2741,5362 rotation 0 (recording 3188, click t892, swap and
synth t893); close back to 22914 at 2741,5363 rotation 3 (recording 3188,
click t889, swap and synth t890). Every placement is this one loc id, so
the id-keyed `DOOR_CLICK_SOUNDS` entry covers them all;
`server/tests/double-door-sounds.test.cjs` checks it through the door plugin.

## Varrock's wooden doors

`fai_varrock_castle_door` (11773), the door of Draul Leptoc's house and other Varrock buildings, opens
with `big_wooden_door_open` (44): 129 of 132 rsprox attempts in 42 recordings (named from revision 242,
the bare id 44 before it), and every one of 16 opens in the user's Romeo & Juliet recording (revision 243).
Closing the opened door (`fai_varrock_castle_door_open`, 11772) plays `big_wooden_door_close` (43),
once in that recording (tick 2236) and once elsewhere in rsprox. Both are the opener's private synth.
`server/tests/double-door-sounds.test.cjs` checks the pair through the door plugin.
[rsprox capture database](https://rsprox.net/database).

## Desert curtain doors

Pollnivneach's desert curtains (`desertdoorclosed` 1533 -> `desertdooropen` 1534, in place on the
same tile) open and close with `curtain_open` (59) as the opener's private synth, on the swap
tick. Opens are base game: recording 3168 (rev 232) click t3945 at 3490,3054, swap and synth
t3950, and recording 3792 (rev 235) click t14970 at 3291,3030, swap and synth t14973. Manual
Closes are recorded only on Leagues V: recording 1757 (rev 227) Close click t21527 at 3364,2999,
swap back and synth 59 t21529, and recording 1788 (rev 227) Close clicks t8901 at 3358,2999 and
t9204 at 3350,2957, swaps and synth 59 on t8903 and t9206. They shut by themselves about 500 ticks
later with no sound (recording 3168: swap t2155, back to 1533 at t2654, no synth that tick), so
the entry is `silentTimedClose`.

## Dorgesh-Kaan posh inner door

`dorgesh_inner_door_posh_closed` (22921) opens with synth 71 as the opener's private synth on
the tick the leaf swaps, as the plain inner door does: rsprox 3191 (rev 232) click t3219 at
2701,5354, swap to `dorgesh_inner_door_posh_open` (22920) at 2701,5355 rotation 2 and synth
t3220; rsprox 3197 (rev 232) click t4184 at 2733,5363, swap to 22920 at 2733,5362 rotation 0
and synth t4186. Its timed shuts carry no synth (3197 ticks 2356, 4685, 5205 and 6763), so the
entry is `silentTimedClose`. No player Close of the open leaf is recorded in any capture
searched, so a Close click keeps the generic door close (60).
`server/tests/double-door-sounds.test.cjs` checks it through the door plugin.
