# Echo Kalphite Queen

The Leagues VI Echo of the Kalphite Queen ([Wiki: Kalphite Queen (Echo)](https://oldschool.runescape.wiki/w/Kalphite_Queen_(Echo))),
built from the two public recordings of it, rsprox 227/95 and 227/96 (Leagues V, 20 Echo kills each,
40 in all: kill counts 1-20 and 21-40 of one character). The Wiki describes the same fight for Leagues VI;
its 23 April 2026 change (lower Defence in each form) is in the generated Echo profiles. Where the
two leagues could differ, the Wiki is followed.

Code: `server/plugins/bosses/kalphitequeen/` (`Echo.KalphiteQueen.js` the encounter,
`EchoFight.KalphiteQueen.js` the fight, `Encounter.KalphiteQueen.js` the molt shared with the normal
Queen, `Commands.KalphiteQueen.js` the dev commands); data in `server/plugins/bosses/data/kalphite-queen.json`.

## Starting and ending

- A Leagues VI character carrying a Desert echo orb who climbs down the Queen's roped tunnel is asked
  "Fight the Echo of the Kalphite Queen?" (the Echo service; Leagues V asked "Fight the Raging Echo
  of the Kelphite Queen?"). Yes builds a private copy of the chamber: the player lands on (3508, 9493),
  the Queen at (3474, 9496) facing south (35 of 40; a tile off in the rest), with the chamber's six larvae
  and two guardians at their usual spots (40 of 40), copied from the world's spawns, so a dead public
  guardian or larva is still in the Echo's chamber.
- The Echo's time runs from her first attack to her airborne form's death: the Duration line matches
  that span to the tick in 32 of the 40 kills, by one tick in 6 and by 3-4 in 2.
- Her airborne form's death animation is followed 6 ticks later (40 of 40) by the Echo kill count and
  the loot on her middle tile (south-west + 2, + 2), the drygore blowpipe with it (227/96 kill 40), the normal Queen's table: a consumable and a main
  table roll, plus a tertiary in 4 kills (two ensouled kalphite heads, the dragon pickaxe, the dragon 2h sword). The normal Queen's loot lands on the same tile (227/95 kills 1-4).
- The drygore blowpipe came on kill 40, the first time (Wiki: 1/20, guaranteed on the 40th).
- Leaving by the rope, logging out or dying ends the instance (the Echo service, unchanged).

## The fight

Ticks are game ticks; cycles are client cycles (30 a tick).

| | Recorded |
| --- | --- |
| Attack cycle | 4 ticks; 5 after a magic attack (both forms, 40 of 40 kills) |
| Crawling, in melee range | `kalphite_update_queen_jaws_attack` (184) or `kalphite_attack_claws` (103), sounds 563 / 574, the hit on the same tick (283 of 287) |
| Crawling magic | `kalphite_lightning` + `echo_kalphite_glow` on her, area sound 557 (range 20) at her middle, projectile `echo_kalphite_glow_travel` 60-90 cycles, heights 65-43, angle 10, progress 144; `echo_kalphite_glow_impact` and sound 559 on the player 3 ticks later (140 of 152; the other 12 after her last hit) |
| Airborne spines | `kalphite_update_flying_queen_ranged_attack`, sound 555, projectile `echo_kalphite_queen_spine` from 30 cycles to 20 + 8 a tile (40 at least), heights 62-31; the hit on the whole tick 16 cycles before it lands (302 of 302 a tick later; the piercing attack's 52-108-cycle flights 20 of 20) |
| Airborne magic | `kalphite_queen_lightning` + `kalphite_queen_glow`, otherwise as the crawling magic (start height 87) |
| Magic spacing | never two in a row; crawling after 1-3 other attacks, airborne after 2-4, piercing attacks counted and the count restarting with each special (152 of 152) |
| Piercing attack | crawling, a player 2 or more tiles from her footprint: `kalphite_update_queen_ranged_attack`, sound 555, projectile `kalphite_queen_echo_ranged` with the spine's timing, heights 50-31, and the message "The Queen punishes your distance with a piercing attack!" (18 of 20); up to 33, through prayer |
| Prayer | 150 of 150 magic hits on a player praying Protect from Magic did nothing; both unprayed ones (227/95 tick 11206, 227/96 tick 4204) also drained 10 Prayer, shown as hitsplat 59 on the impact's tick; spines on a player praying against magic hit 0-33 (6 of 302 zeros: always accurate) |
| Charge bar | headbar 34, 0 to 60 over 720 cycles, from her first attack in a form or after a special (158 of 158); full after 24 ticks (85 of 85) she says "Bzzzz!" and the bar goes |
| Crawling special | 5 casts 2 ticks apart from the screech (`kalphite_lightning_dupe` + `echo_kalphite_glow`, area sounds 557 and 559 delayed 60), each striking 2 ticks later with `echo_akkha_lightning` on rings 3-6 from her middle, then 0-2, alternately (82 inner, 122 outer strikes), 3 cycles a ring; she attacks again 13 ticks after the screech |
| Airborne special | 6 casts 3 ticks apart from 2 ticks after the screech (`kalphite_queen_ranged_attack_dupe` + `echo_kalphite_queen_glow`), each facing a point 5 tiles past the player in the nearest of eight directions from her middle (241 of 243) and sending `gargboss_debris_shadow_60_small` on a 3-wide line to it, struck by the lightning on the same tiles 2 ticks later (242 of 243); she attacks again 23 ticks after the screech |
| Lightning damage | a player on a struck tile at the end of the tick before: 12-33 with `echo_kalphite_glow_impact`, through prayer (83 of 83 crawling, 43 of 43 airborne). It kills the chamber's kalphites outright: a worker with a tile struck on the strike's tick (41 matched to a strike), a guardian the tick after (9 of 12); all 71 worker and 10 guardian deaths came during her specials |
| Molt | as the normal Queen: death animation 4 ticks after her last hit (38 of 40), the molt 4 ticks later (40 of 40), with `kalphite_update_flying_queen_emerge_echo_spotanim` and the loc `kalphite_update_queen_emerging_legs_echo` on her tile, turned to the side of her the player is on (south 0, west 1, north 2, east 3: 36 of 40) for 9 ticks, area sound 552; the bar goes 13 ticks into the molt and the airborne form attacks at 14 (40 of 40) |
| Movement | she comes to the player for her first attack (0-17 steps), then holds her ground: at most 2 steps in 38 of 40 fights, piercing from as far as 27 tiles |
| Minions | the chamber's guardians bite the player (all 40 fights); workers hatch from the eggs (35 of 40) |
| Levels | crawling 499, airborne 748 (the Echo profiles), each form in its own Echo model |

The recordings are Leagues V's, with its blue Echo graphics. Leagues VI recoloured them, and the
server sends those (same sequences, new models): `echo_kalphite_glow` -> `leagues_6_kalphite_glow`,
`echo_kalphite_queen_glow` -> `leagues_6_kalphite_queen_glow`, `echo_kalphite_glow_travel` ->
`leagues_6_kalphite_glow_travel`, `echo_kalphite_glow_impact` -> `leagues_6_kalphite_glow_impact`,
`echo_kalphite_queen_spine` -> `leagues_6_kalphite_queen_spine`, `kalphite_queen_echo_ranged` ->
`leagues_6_kalphite_queen_ranged`, `echo_akkha_lightning` -> `leagues_6_kalphite_queen_lightning_strike`,
`kalphite_update_flying_queen_emerge_echo_spotanim` -> `leagues_6_update_flying_queen_emerge_echo_spotanim`.
The legs loc `kalphite_update_queen_emerging_legs_echo` already wears a Leagues VI model (60362, beside
the Leagues VI Queen's 60359-60365). The airborne magic's `kalphite_queen_glow` and the line's
`gargboss_debris_shadow_60_small` are the normal graphics in both leagues.

Ours:

- The airborne form's piercing attack (Wiki: beyond 7 tiles) is not in the recordings: the spine's
  animation with the piercing projectile.
- The airborne line's tiles: each step from her middle to its end and the two beside it across the
  line. That matches live's tiles exactly in 39 of 243 casts and leaves out at most 3 of them in 138;
  live's exact rule is not known. South for a player on her middle.
- The piercing message on every piercing attack (live left it out twice of 20, each 4 ticks after another).
- The melee animation's choice: jaws twice as often as claws, as recorded.
- Protect from Melee and Protect from Missiles stop the Queen's melee and spines as they do other
  NPCs' (the Wiki: "All attack damage can be avoided" praying correctly); the recordings have no
  spine on a player praying against missiles.
- A player with less than 10 Prayer loses what is left, and no drain hitsplat shows at 0 Prayer.

## Drops

Through the real reward path (`tests/echo-kalphite-queen-drops.test.cjs`, `ECHO_KQ_DROP_SIM=<kills>`
for a long run), against the Wiki's Kalphite Queen table and the 40 recorded piles:

- Every kill: one consumable (1/9 each) and one main-table roll, a tertiary now and then, as in all
  40 recorded piles.
- The Wiki's tertiaries (Ensouled kalphite head 1/20, elite clue 1/100, Kq head and dragon chainbody
  1/128, dragon 2h sword 1/256, dragon pickaxe 1/400, Jar of sand 1/2,000) with Leagues VI's boosted
  drops (2x from relic tier 1, 5x from tier 4) on the boosted four.
- The pet goes through the pets plugin, as for the normal Queen.
