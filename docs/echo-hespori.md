# Echo Hespori

The Leagues VI Echo of the Hespori ([Wiki: Hespori (Echo)](https://oldschool.runescape.wiki/w/Hespori_(Echo)),
[Strategies](https://oldschool.runescape.wiki/w/Hespori_(Echo)/Strategies)). The Wiki gives its
stats, attacks, flowers and drops. Packet facts come from three Leagues V recordings of it:
private captures 2000522 (8 Echo kills), 2000496 (1 Echo kill, 2 Echo deaths and one normal kill)
and 2000501 (1 Echo kill), all rev 227. The Wiki describes the same fight for Leagues VI. Where a
recording and the Wiki differ, the Wiki is followed and the recording is listed under "Recorded
difference". Leagues VI recoloured the Echo graphics, and the server sends those (below).

Code: `server/plugins/skills/farming/` (`Hespori.Farming.js` the entrance, the kill and the harvest,
shared with the normal and quest Hespori; `EchoHespori.Farming.js` the Echo's own fight;
`Commands.Farming.js` the dev commands); data in `server/plugins/skills/farming/data/echo-hespori.json`.

## Starting and ending

- A Leagues VI character carrying a Kourend echo orb who enters the Hespori cave in the Farming
  Guild is asked "Fight the Echo of Hespori?" (the Echo service; Leagues V asked "Fight the Raging
  Echo of Hespori?"). Yes resets the player's Hespori patch: any seed planted there is lost (Wiki).
  The reset comes as the Echo appears, so a player who teleports away during the fade keeps the
  seed and has no fight. The orb is kept.
- The screen fades out on the Yes. A tick later the player is in their own copy of the cave on
  (1243, 10085), with the Echo Hespori on the patch (south-west tile 1246, 10086). It plays
  `hespori_spawn` with sound 4059, and its fourteen dormant flowers stand around it. The screen
  fades back in the tick after (12 of 12 recorded entries). Its first attack comes 8 ticks after it
  appears (12 of 12).
- The Echo is timed from the Hespori's appearance. The time stops the tick before the kill count:
  the recorded personal bests were the kill count's tick minus the appearance's, minus 1.
- Its killing hit plays `hespori_death`. Four ticks later (10 of 10) the Echo kill count and the
  time arrive (the Echo service), and the dead Hespori (`hespori_dead_noop`) is left where it stood.
  A tick later (8 of 10; 2 ticks in 2) the player is back in the ordinary cave on the same tile.
  The patch now shows the defeated Hespori.
- **The harvest is in the patch:** one anima seed (1-2) and one roll of the normal Hespori table,
  plus any nature's recurve. Clearing it with a spade hands them out with the normal patch's lines
  and timing ("You start digging the farming patch...", then 5 ticks later "You have successfully
  cleared this patch for new crops.", 9 recorded harvests). No Farming experience comes with it
  (Wiki). The normal table's roll counts only when the Echo service has accepted the completion.
- Leaving by the cave's exit, logging out or dying ends the Echo. A death in the cave leaves the
  items it loses with Arno, as a normal Hespori death does (recorded after both Echo deaths in
  2000496).

## The fight

Ticks are game ticks; cycles are client cycles (30 a tick).

| | Source | |
| --- | --- | --- |
| Hitpoints, stats, magic max 52 | Wiki | 900 HP, the Echo profile in `npc-encounter-variants.json` |
| Attack speed | Wiki | 6 ticks |
| Spores (ranged) | recorded | `hespori_attack_ranged`, two `leagues_6_hespori_range_proj` from 30 and 55 cycles, each flying 25 cycles + 5 a tile from its footprint, heights 24 to 14, angle 8, progress 64 (431 of 431). Each hits on the tick it lands |
| Spore damage | Wiki | Up to 8 each, Protect from Missiles caps each at 2 (the normal Hespori's: "similar to that of the regular Hespori") |
| Magic wave | recorded | `hespori_attack_special`, `leagues_6_hespori_magic_proj` from 90 to 150 cycles at any distance, heights 85 to 39 (68 of 68); `leagues_6_hespori_magic_impact` on the player (delay 150, height 124) and sound 4063 delayed 150; the hit 5 ticks after the cast (68 of 68) |
| Magic wave damage | Wiki | Up to 52, stopped by Protect from Magic ("must be prayed against"); recorded through Protect from Missiles 23-45 |
| Magic share | recorded | 68 of 236 attacks outside the flower phases (29%) |
| No magic during flowers | Wiki, recorded | "While flowers are active, the Hespori will not use its magic attack" (0 of 68 casts) |
| Poison | Wiki, recorded | Spores as the normal Hespori's (1 in 8 damaging hits; Wiki); every damaging wave poisons (recorded 58 of 58: 43 raised the poison to the wave's value, the other 15 found it at that value already, none on antipoison). A new poison takes the stronger of the old and new. Starting damage 4 (Wiki: poisonous (4)) |
| Its own immunities | Wiki | Poison and venom (the Echo's infobox: 100% resistance), the ring of recoil (as the normal Hespori) |
| Vine wave | Wiki, recorded | "A slow-moving projectile that targets the quadrant of the arena where the player is standing"; see below |
| Flowers | Wiki, recorded | See below |

### The vine wave

- **Throw:** it follows a spore attack that fires one spore, 2 ticks after it (80 of 80 single
  spores; every one-spore turn had a vine), at least 20 ticks after the last throw (80 throws; the
  shortest gap 20). Once 20 ticks have passed, each spore turn throws one at random: 80 of the 157
  recorded eligible spore turns did (51%; 31 of 69 with no flower awake, 49 of 88 with flowers). The
  throws followed no rule the recordings show: not the player's quarter, distance or movement, nor
  the number of spore turns since the last (the first eligible turn threw 44 of 76 times, the second
  12 of 30, the third 7 of 21). The server uses the recorded rate. The Hespori plays no animation. `leagues_6_hespori_vine_proj` flies from its
  footprint to the quarter's target tile (0 to 145 cycles, heights 24 to 0). `gargboss_debris_shadow_90`
  marks the target (delay 55) and sound 4062 plays (80 of 80).
- **Quarter:** east or west when the player is further across than up or down from its middle
  (1247, 10087), otherwise north or south. All 75 recorded throws with the player off a diagonal
  followed this; of the 5 on an exact diagonal, 4 went north or south as this sends them, and 1 west.
- **Burst:** 4 ticks after the throw, `leagues_6_hespori_vine_impact` on every tile of the
  quarter's pattern, row by row from it (client delays 6, 9 ... 24), with sounds 9884 (delay 6) and
  9883 (delay 86) (80 of 80). The four patterns (44, 44, 46 and 46 tiles) are the only ones
  recorded (4 tile sets in 80 throws) and leave the flowers' tiles out.
- **Damage:** a player on one of the tiles at the end of the burst's tick takes one hit the tick
  after (29 of 29 on a tile, 0 of 51 off). The Wiki says 30+; the recorded hits were 29-38. It is
  environmental damage, not an attack (no source, no prayer).

### The flowers

- **Fourteen** (Wiki: "2 W-shaped patterns of 5 on the north and south sides of the arena, and a
  cluster of 4 on the eastern wall"), dormant (`hespori_healer_inactive`) from the Hespori's
  appearance on the recorded tiles (12 of 12). Their tiles can't be walked on, except
  (1251, 10091), which live leaves walkable (12 of 12 entries).
- **They wake** on the tick of the hit that takes the Hespori to 75%, 50% or 25% of its hitpoints
  (Wiki; recorded at 675, 450 and 225, 37 of 37). The crossing hit is not cut short (691 to 645
  recorded). An awake flower becomes `hespori_healer_active` and plays `hespori_healer_dead_to_alive`.
- **Which, and their prayers (Wiki, recorded 12 of 12):** at 75% and 25% all fourteen, the north
  and south ones praying against missiles and magic (head icon 6), the east four against melee
  (head icon 0). At 50% the east four and four to six of the other ten, all praying against melee.
- **While any is awake** the Hespori is invulnerable (Wiki). An attack the player starts on it does
  nothing: it lands as 0 (24 of 24 recorded), and the player is told "The Hespori is currently immune
  to your attacks." on the tick the attack starts (33 of 33). An attack already on its way when they
  woke lands in full (15 of 15). A thrall's hit does nothing either (see Ours); Vengeance gets through
  (see Ours).
- **An awake flower dies** to one attack of a style it doesn't pray against (Wiki: "always die to
  any attack with the appropriate style"; 10 hitpoints). Recorded: all 186 flowers praying against
  melee died to one magic hit of 10, and 175 praying against missiles and magic to one melee hit of
  10. An attack of the style it prays against takes 6, and the next hit the 4 left: all 25 flowers
  praying against magic that were hit with magic took 6, then 4. None showed a 0. Its death animation comes a tick after the
  hit (395 of 398), and a dormant flower takes its tile 2 ticks after that animation (418 of 418): 3
  ticks after the hit.

### Leagues VI graphics

The recordings are Leagues V's. The server sends the Leagues VI versions (same timing):
`hespori_range_proj_echo` -> `leagues_6_hespori_range_proj`, `hespori_magic_proj_echo` ->
`leagues_6_hespori_magic_proj`, `hespori_magic_impact_echo` -> `leagues_6_hespori_magic_impact`,
`hespori_vine_proj_echo` -> `leagues_6_hespori_vine_proj`, `hespori_vine_impact_echo` ->
`leagues_6_hespori_vine_impact`. The vine's shadow is the shared `gargboss_debris_shadow_90`. The cache
has no Leagues VI flower NPC, and models have no gameval names. The recordings dress the normal
flower NPCs with Leagues V's flower models (55676 dormant, 55675 awake). The server dresses them
with the Leagues VI pair, 60236 dormant and 60235 awake. Each has the same mesh as its Leagues V
counterpart (354 and 355 vertices, 657 faces; no other models in the cache match), and both sit in
the block of models that the cache's `league_6_` Echo NPCs use (`league_6_cerberus` 60221,
`league_6_hespori` 60366).

### Recorded difference

- **Attack speed:** the Wiki gives 6 ticks. The Leagues V recordings attack every 4 ticks after spores
  (344 of 344) and every 6 after a wave (64 of 64). The server follows the Wiki.
- **Poison:** a damaging wave set the recorded poison to 6 (43 cases). The server uses the Wiki's
  poisonous (4).
- **Vine damage:** recorded 29-38; the Wiki says 30+. The server rolls 30-38.
- **Protect from Magic:** 2 of 10 recorded waves on a player praying against magic hit (23, 34). The
  Wiki says it must be prayed against; the server blocks it.

### Ours

- An attack of the style a flower prays against takes 6 of its 10 hitpoints for every style. The
  recordings show only magic on flowers praying against magic (25 of 25); no recording has melee on a
  flower praying against melee, or ranged at all.
- A thrall's hit on the Hespori does nothing while flowers are awake. It is an attack and the Wiki
  calls the Hespori invulnerable, but no recording has a thrall.
- Vengeance hurts the Hespori while flowers are awake. Nothing covers the Echo, but the normal
  Hespori's Wiki page says Retribution, another rebound, damages it while its flowers are alive.

## Drops

Through the real reward path (`tests/echo-hespori-drops.test.cjs`, `ECHO_HESPORI_DROP_SIM=<kills>` for a
long run), against the Wiki's Hespori table and the 9 recorded harvests:

| Item | Wiki | Simulated, 5,000 kills each (base / relic tier 1 / tier 4) |
| --- | --- | --- |
| One anima seed (Attas, Iasor, Kronos) 1-2 | 1/3 each, every kill | 0.325-0.339 each, every kill |
| Bottomless compost bucket | 1/35 (2.86%); boosted 2x from relic tier 1, 5x from tier 4 | 2.80% / 6.04% / 15.06% |
| Nature's recurve | 1/15 (6.67%), always by the 30th kill | 6.08% / 6.44% / 6.28%; the 30th with no luck |
| The main seed table | as the normal Hespori's | e.g. white lily seed 5.72%, magic seed 1.10% |

The 9 recorded harvests each held one anima seed and one main-table item (one the bucket); 2 also
held the Leagues V unique.
