# Karamja's pineapple plants

The wild pineapple plants of Karamja (locs `pineapple_plant` 1408, `_four` 1409, `_three` 1410, `_two`
1411, `_one` 1412; each has Pick) are `server/plugins/objects/PineapplePlant.plugin.js`.

Recordings 552, 1102 and local 1000195, 1000359 and 1000412 (revs 227 and 237) show Pick, the tick after
the arrival, giving synth 2581, "You pick a pineapple." (spam), +1 pineapple, and the plant one stage
down (`pineapple_plant` to `_four`).

The last pineapple leaves `pineapple_plant_no_pineapples` (1413), the bare plant placed on these tiles in
recordings 75, 549, 1104, 1710 and 1851 (1851 tick 17595: all five Karamja plants bare).

Picking a bare plant says "There are no pineapples left on this plant." (Wiki, Pineapple Plant (wild), revision 15201800).

**Growing back:** the plant is full again 500 ticks after its last pick, however many were picked. The same Wiki page: "Once
picked, the plant takes 5 minutes to regrow." No recording has both a last pick and the regrowth, but those that see a
plant twice fit five minutes and the full plant in one step, not a stage every 100 ticks as it was here before 2026-12-24:

| Recording | Plant | Seen |
| --- | --- | --- |
| 75 (revision 227, Leagues V) | 2752,3154 | picked at tick 15507, the same stage at 15976 |
| 1102 (revision 237, Leagues VI) | 2752,3170 | part-picked from 16181 to 16475, full at 16761 |
| 1102 | 2753,3163 | the same stage at 16849 and 17223 |
| 1710 (revision 227, Leagues V) | 2760,3157 | bare at 6301, full at 6334 |

Ours:
- each pick starts the five minutes again;
- a click whose pick would land on the tick the plant grows back takes nothing: the part-picked plant is gone by then;
- a full inventory gets Pickable's "Your inventory is too full to hold any more.".

A pick sends "world:picked" { player, itemId, plant } as Pickable's crops do (the league's "Pick a
Pineapple on Karamja"), but not from Ape Atoll. The Wiki's Pineapple plant page is the Farming fruit tree, not these.

## Ape Atoll

The six plants on Ape Atoll (loc `mm_pineapple_plant_one` 4827) are the same plugin's. The same Wiki page: they hold one
pineapple. It grows back in the same five minutes. Ours, as I found none being picked on rsprox.net or rsprox.com:
the pick is Karamja's, and the plant is `pineapple_plant_no_pineapples` until then.
