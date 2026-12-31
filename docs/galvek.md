# Galvek

Code: `server/plugins/quests/quests/DragonSlayerII.Quest.js` (`processGalvek` and the helpers after
it) for the specials, and `server/plugins/quests/dragonslayerii/GalvekCombat.DragonSlayerII.js` for his
ordinary attacks. The quest's final fight and the Pool of Dreams rematch share both. Tests:
`server/tests/galvek-specials.test.cjs`, `server/tests/galvek-combat.test.cjs`.

## Ordinary attacks

He had no combat method of his own, so the fallback gave him the definition's first attack type (slash)
in every phase: he only ever swung in melee, however far away the player stood. He now attacks as the
Wiki's infobox and phase texts describe, in all four forms (Slash, Ranged, Magic and Dragonfire, max hit
28 apart from dragonfire; the cache NPC definitions carry attack 632, magic 160 and ranged 246 for each
form): melee (`galvek_grounded_slash` / `galvek_flight_crunch`) beside the player, his dragonfire breath
(`galvek_grounded_breath` / `galvek_flight_breath`: the orange variant, and a pink one that disables the
player's prayers on impact, even when the breath deals no damage; half his breaths are pink, **ours**),
and a spit (grounded `galvek_spit`; the flying forms have no spit animation in the cache's lists, so they
use `galvek_flight_breath`) firing `galvek_fire_proj`. His breath is typeless — the Wiki (Dragonfire)
lists Galvek among the sources unaffected by Protect from Magic — so it has its own resolver on the
Wiki's Galvek table (Dragonfire/Galvek), one maximum table for both colours, split by the player's
accuracy roll: unprotected 66 (roll lost) / 42 (won), anti-dragon shield 18, antifire 51 / 27, super
antifire 46 / 22, shield and antifire 3, shield and super antifire 0. The breath event still fires, so a
worn dragonfire shield absorbs its charge. Phase I is melee and magic beside him, magic at range; phase
II is ranged and magic at random, no melee at range; phase III uses ranged much more commonly; phase IV
leans on dragonfire, and a player his earth special has just bound gets dragonfire next attack ("he
almost always uses [dragonfire] if he is successful in binding the player"). **Ours:** the style
weights, the projectiles and flight, and the pink share, as no recording gives them. The prayer
extinguishing that used to fire on every fourth special launch, whatever happened, is gone: the pink
breath does it on impact.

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
  damage"). **Our choice:** the full hit is the player's current hitpoints (the Wiki says it "will
  instantly kill"), so the half beside it is half of the player's current hitpoints, rounded down,
  and scales with them. No source gives the bomb a rolled hit (Vorkath's rolls 80-120 from her own
  recordings; Dragon Slayer II's "up to 115 ... 57 if the player is within one tile" is about the
  fleet waves before him). The arc (angle 46, heights 85 to 9, progress 128) is Vorkath's recorded bomb, timed to
  land on the third tick.
- **Hurricane** (phase II): `galvek_wind_proj` (1496). It drains every stat except Hitpoints by 2
  and run energy by 40%, and deals no damage (Wiki: "drain the player's stats by 2 and run energy by
  40%"). **Ours:** it catches a player on the tile or next to it, an area kept from the fight's
  earlier code (the Wiki gives none), and "stats" is read as every skill but Hitpoints.
- **Tsunami** (phase III): a wall of Tsunami NPCs (8099) across the deck's walkable columns, 1626 to
  1636, with one column missing. It starts at one end of the Wiki's map of the Tsunami
  (y 5741 or 5703), crosses to the other a tile a tick, from north to south or south to north, and
  plays `ds2_tidal_spawn` (7878) on arrival and `ds2_tidal_despawn` (7879) at the far
  side, the tick before it goes. **Ours:** the gap column and which end it starts from are picked
  at random (the Wiki names both directions and no fixed gap). There is no hit on the tick it
  appears, as the recorded waves only appear then; from its first move, a player off the gap whom
  it reaches or passes through (walking or running) takes
  70 to 120 once ([Tsunami](https://oldschool.runescape.wiki/w/Tsunami), citing Mod Ash). The speed and the
  two animations are those of A Kingdom Divided's waves, which reuse them and which the Wiki compares
  the tsunami to (recording `rsprox_transcripts/243/923997.txt`, ticks 2824 to 2850: spawned with
  7878, a tile a tick, 7879 at the end). While a wall is crossing, his next water special is a
  fireball instead.

- **Fire bombs** (phase I): eight `Fire trap` locs (32378), thrown with `galvek_fire_proj` (1495) and going up with
  `galvek_boom` (1467). The Wiki: they are "always placed in the same position", "cover a 3x3 radius", and go up after
  a set time, when a player comes within one tile, or when he is forced into the next phase, for "up to your max health
  in damage". **The tiles** (columns 1627 and 1633, rows 5730, 5726, 5722 and 5718) are measured from the Wiki's picture
  *Dragon Slayer II - Galvek's fire traps* against the deck's floor locs: it shows the two northern rows (one of its four
  bombs less certainly), and the two southern rows repeat their spacing. **Ours:** the 20-tick fuse, and the hit being
  always the player's maximum Hitpoints.
- **Earth** (phase IV): `galvek_earth_proj` (1493), then 1494 where it lands. It binds a player still on that tile and
  does no damage (Wiki: "no actual damage", avoided by moving one square). **Ours:** the bind lasts 8 ticks; the Wiki
  says "several seconds".

## The deck and his places on it

The cache's terrain blocks rows 5710 and 5733 of the deck, so the player fights in a pen of 11 by 22 tiles, x 1626 to
1636 and y 5711 to 5732. The Lift, the Rope and the rematch all land at 1631,5730, inside it. They used to land north
of row 5733, from where the rest of the deck could not be walked to.

The Wiki has him at the bow, then the west side, the east side and the middle of the ship, in melee range each time.
**Ours:** the exact tiles, set so that his 7x7 touches the pen: 1628,5733 (bow), 1619,5718 (west), 1637,5718 (east) and
1628,5718 (middle). He leaves with `galvek_grounded_disappear` (7909, 3 ticks) or `galvek_flight_disappear`
(7906, 2 ticks) and arrives with `galvek_flight_reappear` (7907) or `galvek_grounded_land` (7908), launching nothing
until he has landed.
