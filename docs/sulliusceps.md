# Sulliusceps

The Tar Swamp's mushrooms on Fossil Island, chopped with 65 Woodcutting.
`server/plugins/skills/woodcutting/Sulliuscep.Woodcutting.js`, a row of the Woodcutting plugin's own
chop loop. Test: `server/tests/sulliusceps.test.cjs`.

## The six spots

`fossil_cep_multi1` to `multi6` (locs 31420-31425) are multilocs on the varbit `fossil_cep` (5808,
bits 7-10 of varp 1632). The value 0-5 is the one grown ("Sulliuscep", Cut and Inject); the others
show "Sulliuscep sprout", with no options. Felling or injecting adds one, and 5 goes back to 0:

3683,3758 -> 3678,3733 -> 3683,3775 -> 3663,3781 -> 3663,3802 -> 3678,3806 -> 3683,3758

It is kept per player (`sulliuscep:grown`) and sent again at login. No world object changes.

## As live OSRS plays it

From the rsprox capture database, recording 711 (rev 231, main game) and 1843 (rev 227, Leagues V):

- "You swing your axe at the sulliuscep.", then the first roll 4 ticks later (5 in the swings
  clicked from beside it), then a roll and an animation every 5 ticks.
- "You get some mushrooms." (spam) and the logs-chopped tracker (varp 4525) for a mushroom table
  yield, the cap included (1843). Numulite and fossils come without a line (711 ticks 3682-3759).
- 127 XP a yield, find or mushroom. `fossil_activity_sulliuscepchop` (249) goes to 1 on the first.
- Felling: the varbit, sound 2734 and the animation reset, on the last yield's tick.
- No axe: "You need an axe to chop down this sulliuscep.<br>You do not have an axe which you have
  the woodcutting level to use." Full: "Your inventory is too full to hold any more mushrooms."
- Inject without both items: the box "You need fungicide and a mosquito proboscis to inject the
  poison further into the flesh of the sulliuscep." With them (711 tick 4445): one proboscis and one
  spray charge go, sound 1967, `fossil_activity_sulliusceppoison` (250) to 1, the next one grows.

From the OSRS Wiki (Sulliuscep): level 65, the cut chance chart, 1/16 to deplete, the fossil table
rolled first (numulite 5-16 at 45/175, small 5/350, medium 5/700, large 5/875, rare 5/3500), then
90% mushroom, 9% mort myre fungus, 1% cap; the beaver at 343,000 (Beaver). Felling axes apply
(Felling axe), infernal axes burn nothing (Infernal axe).

Peter's toggles are asked through `fossil-island:fossil-drop`; a fossil held back leaves the roll to
the mushroom table (Mod Ash, quoted on the Wiki).

## Ours

- Leagues V gave the find as well as the mushroom; every world here follows the main game.
- The level line ("You need a Woodcutting level of 65 to chop down this sulliuscep.") follows the
  tree's and the recorded no-axe line; none is recorded.
- The first roll is always 4 ticks after the swing.
- A player carrying several sprays uses the one with the fewest charges.
- No Forestry group bonus or events: the grown mushroom is each player's own.
- The "Chop a Sulliuscep Cap" league task has no trigger yet.
