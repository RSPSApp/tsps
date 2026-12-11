# Keldagrim access

`server/plugins/areas/Keldagrim.plugin.js`: the entrance cave's exits, the city's house stairs
and the Dwarven Ferrymen across the river.

## Ferrymen

- Fare 2 coins; one coin is the transcript's exception and none gets the refusal line.
- Travel (op3) and the Talk-to crossing both send "The dwarf ferries you across the river." and
  move the player the tick they reach the ferryman, with no fade (rsprox captures: local 1002261
  ticks 145, 182, 205, 477).
- Landing tiles (rsprox captures: local 1000187, 1000363, 1002261):

  | Ferryman | Landings seen |
  |---|---|
  | `dwarfrock_ferryman1` (south bank) | 2837,10143 x6; 2836,10143 x2 |
  | `dwarfrock_ferryman2` (north bank) | 2863,10134 x4; 2863,10133 x2 |

  The tile doesn't follow where the player stood. Ours: one of the two is picked at random.

Not done yet: live sets `dwarfrock_ferryman1_beenbefore` (varbit 310) / `dwarfrock_ferryman2_beenbefore`
(311) from 0 to 1 on a ferryman's first crossing (rsprox captures: local 1002261 ticks 145, 182);
nothing in tsps reads or writes them.
