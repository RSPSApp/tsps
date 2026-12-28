# Echo Grotesque Guardians (Leagues VI)

The Demonic Pacts League's Echo of the Grotesque Guardians: a League character carrying the
Morytania echo orb answers Yes at the Slayer Tower's Roof Entrance and fights on a private roof.
Code: `server/plugins/bosses/grotesqueguardians/Echo.GrotesqueGuardians.js` (the entry) and
`EchoFight.GrotesqueGuardians.js` (the encounter); numbers in
`server/plugins/bosses/data/grotesque-guardians.json` `echo`. The shared Echo service is
[echo-bosses.md](echo-bosses.md).

Sources: the Wiki ([Grotesque Guardians (Echo)](https://oldschool.runescape.wiki/w/Grotesque_Guardians_(Echo)),
[Dusk (Echo)](https://oldschool.runescape.wiki/w/Dusk_(Echo)), [Dawn (Echo)](https://oldschool.runescape.wiki/w/Dawn_(Echo)),
[Definitely Not Dusk](https://oldschool.runescape.wiki/w/Definitely_Not_Dusk)) for damage and
behaviour; private captures 2001338, 2001339 and 2001341 (rev 237, Leagues VI; 19 Echo kills
between them) for ids, tiles and ticks. Public rsprox.net 1754 (rev 227) records Leagues V's Echo,
with the same fire loc and projectiles under `leagues_5_` names but a different cone; it is used
only for the Combat Achievements an Echo kill completes ([echo-bosses.md](echo-bosses.md)). The Leagues VI cache has a `leagues_6_` copy of each Guardians spotanim (the
`leagues_5_` ones are Leagues V's); the Echo sends the Leagues VI ones, as recorded, and the shared
assets that have no Leagues VI copy (the rocks and their shadows, `windwave_impact`,
`gargoyle_stoning_impact`, `echo_gargboss_fire`) as they are.

## What live does

**Entry.** "Fight the Echo of Grotesque Guardians?" (Yes./No.; 21 of 21). The passageway's message box
and the fade out; the player is on the roof 4 ticks after the box (19 of 19; 4 or 5 ticks after the
Yes) at (1697, 4567), the fade lifts, and the overlay closes 2 ticks after that. No bell: the bell is `slayer_roof_bell_noop` for the visit.

**Dusk (Echo)** is `gargboss_dusk_phase4` (7888, size 6) with model 60406, named "Dusk (Echo)",
level 656, 1080 hitpoints (Wiki). He is there on the arrival tick at (1694, 4575) facing south, turns
to face the player the next tick and keeps facing them, and never walks. Nothing locks his hitpoints:
he takes damage throughout, with Dawn and Definitely Not Dusk alive or not, and no recorded player
killed either of them first. His first attack is 6 ticks after the arrival, then one every 6 (194 of 196 phase-1
gaps).

- With the player's tile on the tick before the attack: beside one of his sides, the cone
  (`gg_dusk_enrage_attack_slash`, 15-cycle delay); diagonal or 2+ tiles away, the orbs
  (`gg_dusk_enrage_attack_ranged`). 284 of 284 recorded slashes had the player beside a side.
- The cone: a row of 3 then a row of 5 centred on the player, `leagues_6_gg_dawn_lightning_fast`
  10 and 20 cycles on; from a corner tile's side, a fan of 2, 3 and 4 tiles out of that corner,
  10/20/30 cycles. A player still on a lit tile the tick after is hit the tick after that; one who
  stepped off is not. The Wiki gives 25-32, not stopped by prayer (recorded hits ran 29-37 on an
  account that took about 15% more damage).
- The orbs: two `leagues_6_gargboss_standard_ranged_projectile`, launched 30 and 60 cycles on.
  Wiki: up to 21 each, 12 with Protect from Missiles, the first at its maximum when it hits.
- Standing under him: "You get trampled under Dusk's massive body." (Wiki: up to 32).

**Dawn** appears on the hit that takes Dusk below 90% (14 of 19; on the next hit in the other 5): `gargboss_dawn_spawn` at
(1705, 4573) with `gg_dawn_spawn`, her statue varbit set; 4 ticks on `gg_dawn_spawn_fly` and a
tile west a tick to (1701, 4573), added facing west (spawn angle) and held at angle 469; 8 ticks after she appeared she becomes `gargboss_dawn_phase1`
(level 228, model 60403, no name change) and can be attacked; 8 ticks after that her first
`gg_dawn_attack_stun`: three `leagues_6_gargboss_stun_ranged_projectile` blasts, one on the player's
tile from the end of the tick before (194 of 194), each with a shadow (the shortest of 90/120/150 cycles that lasts until it lands),
`windwave_impact` and sound 9959 as it lands (flight about 35 + 10 cycles a tile). A blast traps
the player who was on its tile at the end of the tick before it lands and is still there as it
lands (17 of 19; none of 6 who stepped off, none of 4 who stepped on): the hit, "You have been
trapped in stone!" and `gargoyle_stoning_impact` on the player, on its landing tick. Wiki: up to 12 (1 with
Protect from Missiles) and frozen 4 ticks, every 12 ticks, every
6 from phase 2; a kick beside her; plain melee can't reach her.

**Definitely Not Dusk** appears on the hit that takes Dusk below two thirds (the Wiki
says 60%, from Leagues V): `gargboss_dusk_spawn`
at (1685, 4573) named "Definitely Not Dusk", `gg_dusk_spawn`; 4 ticks on `gg_dusk_spawn_jump` and a
tile east a tick to (1689, 4573), added facing east and held at angle 1593; 8 ticks after he appeared `gargboss_dusk_phase2_attacking` (level
248, model 60405). 4 ticks later his first `gg_dusk_attack_forcefield`: 8-11 rocks (9-11 in 155 of
160 volleys) as the normal rockfall falls (`gg_falling_projectile`, 6-9 ticks), a few near the
player. A rock hits the player who stood on its tile at the end of the tick before it lands (no
recorded hit for a step onto it on the landing tick). Wiki: each rock on one tile, 10-17 and a
12-tick knockout, every 12 ticks, every 6 from phase 2.

The bell is the no-op form for the whole visit: each recorded Echo kill starts from a new Yes at
the entrance.

**Phase 2** begins on the hit that takes Dusk below a third (360 hitpoints): 19 of 19 on the
tick's first hitsplat, his bar at 20-23 of 60 before it and 18-20 after (the Wiki says 30%, from Leagues V). Dusk `gg_dusk_enrage_attack_special`
and an exact move 3 tiles south to (1694, 4572) over 90 cycles; the player is flung to (1696, 4582)
over 81 cycles (`human_troll_flyback`, "Arghhh!", sounds 3201 and 3879) and the bell swings 2 ticks
later. His next attack comes 9-14 ticks after the leap (11 in 8 of 19), then every 6 (70 of 78).
Every attack from then on also sends `leagues_6_gg_dusk_lightning_enraged_start` from his middle
toward the player, 8 steps, 10 cycles a step: every tile within about 0.7 of the ray, so two or
three wide off the axes (the rule gives 65 of 101 recorded lines tile for tile); `echo_gargboss_fire` rises on each tile
1 + delay/30 ticks on and goes 15 ticks after it rose (its `gg_projectile_lightning_enraged_end` the
tick before). The fire blocks the way and, standing on it, hurts nothing (20 recorded). A player still
on the line the tick after takes two flame hits of 15-20 the tick after that, in the cone (24 of 26,
with the cone's hit) or not (4 of 5); Dusk (Echo)'s infobox gives the flame wall 20.

**The kill.** Dusk's death (`gg_dusk_death`, 7 ticks) takes the others with him a tick later (17
of 19): Definitely Not Dusk his smash and death form at 1, gone at 5; Dawn `gg_dawn_death` at 1,
her smash and death form at 2, gone at 6; Dusk's smash at 3 (19 of 19). Each leaves the world in
its death form. Each death form wears its
Echo death model: Dusk's and Definitely Not Dusk's 60407 (`league_6_gg_dusk_death`), Dawn's 60404
(`league_6_gg_dawn_death`). "Fight duration: … (new personal best)" (the
Guardians' own line and record) comes the tick he dies; 7 ticks later the statues return, "Your
Grotesque Guardians (Echo) kill count is: N" with the time (the same as the duration), and the
Guardians' loot on his middle tile (1697, 4575). A player who leaves in those 7 ticks has the kill then, and
all its loot by the way up to the roof, or at the next login after a logout (ours, no recording shows it). A login on the roof itself, after a server
stop, puts the player outside the roof entrance, where its exit leads. Killing Dawn or Definitely Not Dusk first gives
nothing.

## Loot against the recordings

`server/tests/echo-grotesque-guardians-drops.test.cjs` completes Echo kills through
`Roof.completeEcho` (the Guardians' table through NpcDrops' roller with the league's rules, then
the Echo service's equipment roll) for a Leagues VI character with no relic, a tier-1 relic and a
tier-4 relic; `ECHO_GG_DROP_SIM=<kills>` prints a long run. Recorded: every Guardians pile (normal
and Echo; the same table) in the Leagues VI recordings above (54 kills) and in Leagues V's
rsprox.net 1754 and private captures 2000274, 2000276, 2000284, 2000285, 2000481, 2000520,
2000522 and 2000661 (rev 227; 197 kills, 158 Echo), against 20,000 simulated kills a tier.

| | Recorded | Simulated | Match |
| --- | --- | --- | --- |
| Main table, 29 items with 5+ expected | 251 kills | per-kill rates | chi-square 38.6 on 28 dof (p ≈ 0.09); no item below p = 0.01 |
| Pile of dust and two rolled stacks | 201 of 251 (80%) | 78% | yes |
| Granite gloves, ring, hammer (Leagues VI) | 3, 2, 2 in 54 | 1.13, 1.12, 0.72 at tier 4 (5x) | p 0.10-0.31 at tier 4; 0.001-0.02 with no relic |
| The same (Leagues V) | 5, 5, 4 in 197 | 4.1, 4.1, 2.6 at tier 4 | p 0.34-0.61 at tier 4; at most 0.002 with no relic |
| Guardian boots (the core, as combo drops give it) | 0 in 54; 5 in 197 | 0.5; 1.9 | p 1.0; 0.046 |
| Echo unique | 1 in 19 Echo kills (Leagues VI) | 4.2% (Wiki 1/25) | yes |
| Granite dust | 240 of 251 | every kill (Wiki: Always) | **no**: live left it out of 11 piles |

The recorded characters' boosted rates fit the 5x of relic tier 4, not 1x or 2x. Live's Echo
unique is `lithic_sceptre_uncharged` (33257), which the generated Echo table
(`npc-encounter-variants.json`) gives since osrsreboxed-db#220. One item still differs in kind: a
Leagues VI elite clue comes as `league_clue_box_elite`, not the plain scroll.

## Ours

- The thresholds are 90% (the Wiki's), two thirds and a third (recorded), each crossed by the hit
  that takes Dusk below it; the cone stays one hit in phase 2 and the flame wall is two (below).
- Dawn and Definitely Not Dusk are added on their plinths (the Stone Plinth stands on the tile
  Definitely Not Dusk is added at), and their flight and jump sequences hold back a walk until they
  end, so live's tile-a-tick moves would land them inside the plinth in clients that keep to that
  rule. Ours sends the 4 tiles as one exact move over the same 4 ticks, at the recorded angle.
- Each gargoyle's death is the fight's (the core's would turn it back into its normal form as it
  leaves), and its removal is queued a tick early: the world drains removals at the start of the
  next tick, so it leaves on the recorded tick.
- The bell does nothing on an Echo roof: a new Echo starts from the entrance.
- Dawn's blast is judged on its landing tick, where its message and graphic go out; its hit,
  queued then, shows on the next tick (live shows all three together).
- The echoing flames' width rule (0.71 of a tile from the ray), fitted to the recorded lines.
- The orbs' flight (10 + 5 cycles a tile; recorded 15-50), the trample's minimum (20) and cadence
  (every 4 ticks), the flame hits' minimum (15, the recorded one).
- Definitely Not Dusk fights with his own Echo profile, generated from his Wiki infobox
  (osrsreboxed-db's encounter variants, RSPSApp/osrsreboxed-db#169): level 248, 450 hitpoints,
  Attack 200, Magic 140, +0 magic defence, 40% earth weakness. His death form shows the normal
  death form's own cache level, 328, as live sends it (19 of 19; the Wiki gives none).

## Recorded difference

Where the Wiki states a value and the Leagues VI recordings (237/01156, 237/01150) differ, the
recordings are used; the Wiki's Echo Guardians pages date from Leagues V (Raging Echoes) and still
carry some of its text (Definitely Not Dusk's page gives Leagues V's Echo unique):

- **Definitely Not Dusk's threshold:** two thirds, not the Wiki's 60%: he appears on the hit that
  takes Dusk below it. In the 19 recorded fights (237/01144, 01150, 01156) Dusk's bar, 60 wide and
  rounded down, fits 1,098 hitpoints and no other value (439 of 439 hitsplats; ours keeps the Wiki's
  1,080, and the line is a fraction either way). At exactly 732 left (two thirds) he did not come
  (01144 t6158, the tick's first hitsplat); one hit leaving 727 (01144 t6703), 722 (01156 t8199) or 720 (01144 t5736) brought
  him, so 65% would bring him a hit late there. In 4 fights a tick's second, smaller hitsplat took
  Dusk from two thirds or more to 722-728 and he came on the next attack instead (01144 t5451, t6158,
  t6504; 01156 t8624); ours checks once a tick after all of the tick's damage, so in such a tick he
  comes an attack early.
- **Phase 2's threshold:** a third (360 hitpoints), not the Wiki's 30% (324): on the hit that takes
  Dusk below it (19 of 19; his bar at 18-20 afterwards, 20-23 before).
- **Phase 2's cone:** one hit of 25-34 (the Wiki's phase-2 maximum), not the Wiki's "hits three times
  per attack": a player in the cone and on the flames took three hits in all (237/01156 t8074: 18, 29,
  19; t8086: 20, 32, 16). The cone hits in the 11 flame-cone-flame ticks of 01156 and 01150 were 29, 29,
  29, 30, 31, 32, 33, 34, 37, 37, 37; the 33 and 37 may be pact-boosted.
- **The flame wall:** two hits of 15-20, not the infobox's "20 x 4" (four hits of up to 20): the
  same two hits beside the cone's one.

## Not covered

- Slayer: live counts the Echo kill on a Guardians/gargoyle task and gives Slayer experience; here
  the Echo gives none, as before.
