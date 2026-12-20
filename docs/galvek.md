# Galvek

Code: `server/plugins/quests/quests/DragonSlayerII.Quest.js` (`processGalvek` and the helpers after
it). The quest's final fight and the Pool of Dreams rematch share it. Tests:
`server/tests/galvek-specials.test.cjs`.

No recording of the fight exists in the captures (no Galvek NPC, seq or spotanim appears in any of
them), so this follows the OSRS Wiki, with ids from the cache's gamevals.

## Special attacks

Every special lands where the player stood when he launched it, 3 ticks later (the fight's earlier
timing; the Wiki only says "a few ticks later"). He launches the fireball and the hurricane with
`galvek_grounded_launch_special` (7910) in his fire and earth forms and `galvek_flight_launch_special`
(7911) in his air and water forms; `npc-animations.json` lists each for those forms.

- **Fireball** (every phase): `galvek_area_travel` (1491) is lobbed at the tile, as Vorkath's
  `vorkath_area_travel` is. It kills on that tile, and deals half that one tile away
  ([Galvek](https://oldschool.runescape.wiki/w/Galvek): "Standing next to it will deal 50% as much
  damage"). The arc (angle 46, heights 85 to 9, progress 128) is Vorkath's recorded bomb, timed to
  land on the third tick.
- **Hurricane** (phase II): `galvek_wind_proj` (1496). On the tile or next to it, it drains every
  stat except Hitpoints by 2 and run energy by 40%, and deals no damage (Wiki: "drain the player's
  stats by 2 and run energy by 40%").
- **Tsunami** (phase III): a wall of Tsunami NPCs (8099) across the deck's walkable columns, 1626 to
  1636, with one random column missing. It starts at one end of the Wiki's map of the Tsunami
  (y 5741 or 5703), crosses to the other a tile a tick, from north to south or south to north at
  random, and plays `ds2_tidal_spawn` (7878) on arrival and `ds2_tidal_despawn` (7879) at the far
  side, the tick before it goes. A player it reaches (or swaps rows with) off the gap takes 70 to
  120 once ([Tsunami](https://oldschool.runescape.wiki/w/Tsunami), citing Mod Ash). The speed and the
  two animations are those of A Kingdom Divided's waves, which reuse them and which the Wiki compares
  the tsunami to (recording `rsprox_transcripts/243/923997.txt`, ticks 2824 to 2850: spawned with
  7878, a tile a tick, 7879 at the end). While a wall is crossing, his next water special is a
  fireball instead.

## Not done yet

These have no source for the values they need (#8062):

- the phase I fire bombs (the Wiki gives no tiles or fuse);
- the phase IV earth attack's bind (the Wiki says "several seconds"); it still deals 30 damage;
- his moves to the west, east and middle of the ship;
- Robert the Strong's special attack, earlier in the quest (the Wiki gives "50+" damage and
  "approximately every twenty-five seconds").
