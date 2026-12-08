# Fossil Island wyverns

`plugins/bosses/FossilWyverns.plugin.js` gives the Wyvern Cave's Spitting (7794), Taloned (7793), Long-tailed
(7792) and Ancient (7795) wyverns their three attacks. Each species has one NPC id in this cache (gamevals
`wyvern_spitting`, `wyvern_taloned`, `wyvern_long_tailed`, `ancient_wyvern`). The icy breath is shared
with the skeletal wyverns in `plugins/bosses/wyvern/IcyBreath.Wyvern.js`.

| Wyvern | Melee (slash) | Ranged | Icy breath, unprotected |
| --- | --- | --- | --- |
| Spitting | 9 | 8, prayable; only out of melee range | 50 (infobox "50+") |
| Taloned | 12 | 10 typeless, any distance | 55 |
| Long-tailed | 13 | 10 typeless; only out of melee range | 50 (infobox lists none) |
| Ancient | 16 | 10 typeless, any distance | 44 |

Every breath: Protect from Magic without a shield caps it at 20. An elemental shield, mind shield,
dragonfire shield, dragonfire ward or ancient wyvern shield caps it at 10. The anti-dragon shield
and antifire do nothing. The breath freezes for 6.6 s, except with an ancient wyvern shield. The
typeless ranged attack rolls accuracy (it can miss) and goes through protection prayers.

Sources: the OSRS Wiki pages Spitting_Wyvern, Taloned_Wyvern, Long-tailed_Wyvern, Ancient_Wyvern,
Fossil_Island_Wyverns/Strategies, Dragonfire and Ancient_wyvern_shield.

## Guesses

No rsprox capture of a Fossil Island wyvern fight exists. These parts are not documented:

- **Attack choice odds.**
  - In melee range, Spitting and Long-tailed melee 75% of the time and breathe 25%.
  - In melee range, Taloned and Ancient melee 50%, use the typeless attack 25% and breathe 25%.
    The Wiki says the typeless attack is "less likely" there.
  - Out of melee range, every wyvern splits its turns 50/50 between the ranged attack and the breath.
- **Freeze chance.** The breath always freezes without protection. With a shield or Protect from
  Magic it freezes 1 time in 7, the same rule as the skeletal wyverns. The Strategies page says only
  that protected players are "occasionally" frozen.
- **The two unlisted breath maxima.** Spitting and Long-tailed use 50.
- **Spitting ranged hitting more than once.** The Wiki says a successful spit "may hit the player
  multiple times", with no count, so it is one hit here.
- **Reach.** 6 tiles, the ordinary ranged reach. The Wiki says only that the Spitting wyvern
  breathes "from any distance".
- **Sequences and graphics.**
  - Melee: `fossil_npc_wyvern_flight_bite` (7658) for Spitting, `_claw` (7651) for Taloned,
    `_tail` (7654) for Long-tailed. The Ancient picks one of the three each time.
  - Breath and typeless ranged: `_fire` (7657).
  - Spitting's ranged: `_breath` (7653).
  - Projectile: `wyvern_skeleton_travel_breath_ancient` (1392), the cache's only Fossil Island wyvern
    projectile, for every ranged attack and the breath. The breath lands with the skeletal impact
    graphic (502).

  These pairings follow RuneLite's per-NPC animation lists in `data/definitions/npc-animations.json`.
  Those lists give 7657 to all four wyverns and 7653 only to the Spitting wyvern. The cache's
  `wyvern_cyclone_spawn`/`_loop` (1393/1394, seq 7656/7655) are unused, because nothing ties them to
  an attack.
