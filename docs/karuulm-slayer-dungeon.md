# Karuulm Slayer Dungeon: extreme heat

`server/plugins/areas/KaruulmSlayerDungeon.plugin.js`, tested by
`server/tests/karuulm-extreme-heat.test.cjs` and, in play, `server/tests/karuulm-heat-in-play.test.cjs`.

## Behaviour

OSRS Wiki, [Extreme heat](https://oldschool.runescape.wiki/w/Extreme_heat),
[Karuulm Slayer Dungeon](https://oldschool.runescape.wiki/w/Karuulm_Slayer_Dungeon) and
[Mount Karuulm](https://oldschool.runescape.wiki/w/Mount_Karuulm):

- Beyond the entrance chamber, where the three Tasakaal stand, the floor burns the player for
  **4 damage every tick**, which can kill.
- [Boots of stone](https://oldschool.runescape.wiki/w/Boots_of_stone),
  [Boots of Brimstone](https://oldschool.runescape.wiki/w/Boots_of_Brimstone) or
  [granite boots](https://oldschool.runescape.wiki/w/Granite_boots) keep it off.
- Players who have obtained the elite [Kourend & Kebos Diary](https://oldschool.runescape.wiki/w/Kourend_%26_Kebos_Diary)
  rewards take no heat damage with any footwear, or none. The plugin asks
  `diary:is-reward-claimed` for `kourend` / `elite`, so completing the tasks without claiming the
  reward from Elise does not protect.
- The burn line, "The heat of the dungeon floor rapidly burns you." (spam), comes a tick before the first damage and
  again 16 ticks on [rsprox 227/910513 t13007, t13023: a player without boots or diary, Leagues V].
- Out of the entrance chamber the floor burns from the tick after the crossing: the climb over the rocks starts at
  t13004 and ends at t13006, the burn line comes at t13007 and the first damage at t13008 [227/910513]. The Mysterious
  pipe does the same (ours: nobody without protection is recorded there).
- A player without protection who clicks one of the three "Rocks" out of the entrance chamber first gets the warning
  box "Warning: The heat of the ground beyond this point can burn you as you walk upon it. It is recommended you wear
  appropriate boots for this.", then "Proceed regardless?" with "Yes." and "No"; Yes. crosses [227/910513 t12979-13004,
  t13271-13275, all at the north rocks]. The Mysterious pipe out of the chamber asks the same: players without
  protection "will be warned if they attempt to explore beyond the entrance chamber" (Wiki, Extreme heat). The way back
  in never asks. The plugin answers Agility's `agility:confirm` for it.

## Where it burns

The area is every level (0-2) of x 1230-1355, y 10130-10290, on level 1 up to x 1361 and on
level 2 up to x 1356, where the cave floor (the drakes at 1356,10239; beside the hellhounds at
y 10194-10203) runs on past the Hydra chamber's west edge (collision map flood fill). The heat is skipped only in the
entrance chamber: level 0, x 1303-1320, y 10185-10214. That is the cache map's walkable room
around the elevator landing (1311,10188, `karuulm_elevator_down` in
`server/plugins/world/data/loc-teleports.json`), found by flood fill over the collision map. Its
exits are the three `karuulm_safe_stepover` "Rocks" (loc 34544) at 1321,10205 (east),
1302,10205 (west) and 1311,10215 (north), crossed as Agility shortcuts
(`server/plugins/skills/data/agility-shortcuts.json`), and the Mysterious pipe at 1316,10214,
which comes out at 1346,10232 (`server/plugins/skills/agility/shortcuts/KaruulmPipe.Agility.js`).
rsprox captures 3013 and 3014 show the east rock crossed to 1322,10205; the west and north rocks
were not recorded.

The Alchemical Hydra's chamber (east of x 1355) is a private area of its own
(`plugins/bosses/alchemicalhydra/Lair.AlchemicalHydra.js`). It burns as the rest does: "as it is found within the
volcano", the boots or the diary are needed there too (Wiki,
[Alchemical Hydra](https://oldschool.runescape.wiki/w/Alchemical_Hydra)). The lair asks for the heat with
`karuulm-dungeon:heat` { player } each tick. No recording shows an unprotected player in the chamber: the 30,951 ticks
in it (rsprox 227/910176, 910504, 910506, 910513, 910530) are with boots of stone or the elite reward claimed.

## Not covered

- No recording shows an unprotected player at the Mysterious pipe: its warning follows the Wiki, and its wording and the
  tick the heat starts follow the rocks.
