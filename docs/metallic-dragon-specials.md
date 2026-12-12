# Adamant and rune dragon specials

Adamant and rune dragons (Lithkren Vault, and their Dragon Slayer II forms) fight with melee,
ranged, magic, dragonfire and two specials each. Bronze to mithril dragons, and the player-owned
house's rune dragon guardian, keep the plain metallic bite and breath.

- Code: `server/plugins/npcs/Specials.Dragons.js`, a unit of `Dragons.plugin.js`, which keeps the
  bite and the breath.
- Data: `server/plugins/npcs/data/metallic-dragon-specials.json`.
- Tests: `server/tests/metallic-dragon-specials.test.cjs`, run with real ticks on the Lithkren Vault
  map.

## Sources

- Wiki: [Adamant dragon](https://oldschool.runescape.wiki/w/Adamant_dragon) and
  [Rune dragon](https://oldschool.runescape.wiki/w/Rune_dragon), with their Strategies pages. These
  give the attacks, damage, protections and immunities.
- Max hits come from `npc-max-hits.json`, the Wiki infobox: adamant melee 29, ranged 20, magic 20;
  rune melee 29, ranged 31, magic 26, ranged special 40.
- rsprox recordings, both rev 227 (Leagues V), Lithkren Vault, with the player standing still and
  several dragons at once:
  - [579](https://rsprox.net/download/579): adamant dragons, 1,422 poison landings and 516 Blood
    Forfeits.
  - [1851](https://rsprox.net/download/1851): rune dragons, 373 sparks and 206 Life Leeches
    (51 of them hitting).
- Ids, graphics and the spark NPC were checked against the rev 242 cache (`yarn dump:spotanim`,
  gamevals): 8032 is `rune_dragon_electovortex`; 8027 is `poh_rune_dragon`.

The recordings were read with `scripts/rsprox-npc-timeline.mjs` (one line per tick: attack
animations, projectiles, ground graphics, hits, spawns) and `scripts/rsprox-attack-outcomes.mjs`.

## Every attack

Every attack except the bite plays animation 81. A shot leaves one tile from the dragon's centre
toward the player. Its hit lands `floor(end cycle / 30)` ticks after launch, the whole ticks in its end cycle: in
isolated attacks, dragonfire ending at 56 hit a tick later, at 86 two, at 116 three. The engine's
`Projectile.ticksToLand` rounds up, which would be a tick late for these.

| Attack | Projectile, recorded | Lands |
| --- | --- | --- |
| Dragonfire | 54, start 51, end 36 + 10 a tile, with area sound 3749 | 1-3 ticks |
| Ranged | 27, start 51, end 90 | 3 ticks |
| Magic | 165 (adamant) or 162 (rune), start 51, end 46 + 5 a tile. The impact (166 or 163) or the splash (85) is sent at launch, delayed to the landing, height 92 | 1-2 ticks |
| Blood Forfeit / Life Leech | 27, start 51, end 60, angle 5. Graphic 754 or 753 on the player, delayed 60 | 2 ticks |

How often each attack is picked comes from the recordings. The Wiki gives no rate.

- Beside the dragon's body, it bites about a quarter of the time: 266 of 1,103 adamant attacks,
  125 of 496 rune.
- Otherwise:

| Attack | Adamant | Rune |
| --- | --- | --- |
| Dragonfire | 33% | 29% |
| Magic | 30% | 29% |
| Ranged | 24% | 29% |
| Tile special (poison or sparks) | 13% | 13% |

- Some ranged shots are the bolt special instead, told apart by its shape (projectile 27 ending at
  60, not 90): 527 of 1,176 for adamant (Blood Forfeit), 206 of 476 for rune (Life Leech). Only a
  Life Leech that hits shows its graphic, so counting 753 alone finds 51.
- Against an NPC, a special becomes a plain ranged shot.

Each attack sends a sound to the player on its launch tick, the same in every recorded launch
(`synth_sound`, delay in client cycles):

| Attack | Sound |
| --- | --- |
| Bite | 408 |
| Magic | 134 (adamant) or 213 (rune), delay 51 |
| Ranged | 2695, delay 20 |
| Blood Forfeit | 2911, delay 20 |
| Poison bolt | 1784, delay 40 |
| Life Leech | 205, delay 20, on a hit only |

Dragonfire has only its area sound, and the sparks only theirs.

## Adamant dragon

**Poison bolt.**
- Projectile 1486 lands on the player's tile 5 ticks after launch, with ground graphic 1487 and
  sound 214.
- On landing it splits onto two different random tiles next to it, landing 1 and 2 ticks later.
- Each landing hits the player if they are within a tile of it. The recording settles the Wiki's
  3x3 against 5x5: 497 of 507 landings on the player's tile hit, 878 of 897 one tile away, 1 of 8
  two tiles away.
- Each hit is 14-25, or 4-8 under poison protection (Wiki), shown as a poison splat. It never
  poisons: unprotected at rec 579 tick 1244, the poison varp stays 0.
- Moving three tiles from where it was aimed dodges all of it (Wiki).
- A dragon that dies before the landing throws nothing (rec 579 tick 9477). One that dies on the
  landing tick lands neither split (15 of 15), and one that dies a tick later lands only the first
  (26 of 26).

**Blood Forfeit.**
- The dragon loses 10% of its current hitpoints at that time, rounded down, a tick after
  launch: 29 at full 295, recorded as a hit from another source. It can never kill the dragon.
- The player takes 20% of their current hitpoints at the landing (Wiki), through Protect from
  Missiles.

## Rune dragon

**Sparks.**
- Two projectiles 1488 go out:
  - The first lands on a random tile within 1 of the player, 3 ticks after launch (179 of 210
    recorded within 1 tile, 31 on the player).
  - The second lands on a random tile exactly 2 away a tick later (210 of 212).
- Each becomes a spark NPC (8032, sound 581).
- For 4 ticks it steps toward a tile next to the player, never diagonal to them (they end on the
  player's edges, and one that lands on the player steps off). It is removed on the 5th tick:
  all 373 recorded sparks lived 4 ticks.
- It hits the player once a tick while within a tile of them: 4-7, or 1-2 with insulated boots
  (Wiki). The recording player wore insulated boots: 917 spark hits, all 1 or 2.
- Sparks only appear while their dragon is alive. Once there, they outlive it. In 37 of the 39
  recorded launches followed by the dragon's death, sparks appeared only up to the tick of its
  death animation.

**Life Leech.**
- Rolls ranged accuracy, up to 40, through Protect from Missiles (Wiki).
- Graphic 753 and sound 205 go out at launch only when it hits. Of the 155 end-60 shots without
  them in rec 1851, 141 landed a 0.
- The dragon heals by the damage, with heal splat 6, on the tick it shoots (rec 1851 tick 111).
  The damage is capped at the player's hitpoints and the heal at the dragon's maximum.

## Where the sources differ

- **Poison damage by distance.** The Wiki gives one range per protection. In rec 579 the tile
  the bolt lands on hit harder than the tiles next to it: 6-7 against 4-5 under protection (497
  and 878 hits). The one unprotected landing hit 22 on the tile and 12 twice beside it, below
  the Wiki's 14. The Wiki's range is used for every tile.
- **Spark damage.** The Wiki main page says 4-7 a tick and the Strategies page 2-5. The main
  page's figure is used. The recording has no hits without boots.
- **Bolt specials.** Blood Forfeit recorded 16-18% of the player's hitpoints, and Life Leech hit
  about an eighth less than it healed (30 healed, 26 hit). The recording player appears to have
  taken less damage from every hit. The Wiki's 20%, and a heal equal to the damage, are used.

## Limits

- The mix is the recordings' share while the player stood still. Changes with distance beyond
  "beside or not" are not modelled.
- The poison and the sparks hit only the player the dragon is attacking. The Lithkren Vault is
  multi-combat; whether they hit a bystander on the tile is not recorded (one player in both
  recordings).
- Shots already in flight from a dragon that dies are dropped by the engine (HitQueue needs a living
  attacker). Live lands them (rec 579: a shot launched at t241 hit at t244, after the dragon died
  at t242). This is engine behaviour shared by every NPC and is not changed here.
- The sparks' path is a one-step chase. The recordings' few odd sideways steps are not
  reproduced.
- Recorded on rev 227. The cache ids used here are unchanged in rev 242.
