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
with the same fire loc and projectiles under `leagues_5_` names but a different cone; it is not
used.

## What live does

**Entry.** "Fight the Echo of Grotesque Guardians?" (Yes./No.). On Yes the passageway's message box
and the fade out; the player is on the roof 4 ticks later at (1697, 4567), the fade lifts, and the
overlay closes 2 ticks after that. No bell: the bell is `slayer_roof_bell_noop` for the visit.

**Dusk (Echo)** is `gargboss_dusk_phase4` (7888, size 6) with model 60406, named "Dusk (Echo)",
level 656, 1080 hitpoints (Wiki). He is there on the arrival tick at (1694, 4575) facing south and
never walks. His first attack is 6 ticks after the arrival, then one every 6 (194 of 196 phase-1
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

**Dawn** appears on the hit that takes Dusk below 90% (19 of 19): `gargboss_dawn_spawn` at
(1705, 4573) with `gg_dawn_spawn`, her statue varbit set; 4 ticks on `gg_dawn_spawn_fly` and a
tile west a tick to (1701, 4573); 8 ticks after she appeared she becomes `gargboss_dawn_phase1`
(level 228, model 60403, no name change) and can be attacked; 8 ticks after that her first
`gg_dawn_attack_stun`: three `leagues_6_gargboss_stun_ranged_projectile` blasts, one on the player's
tile, each with a shadow (the shortest of 90/120/150 cycles that lasts until it lands),
`windwave_impact` and sound 9959 as it lands (flight 35 + 10 cycles a tile). Wiki: up to 12 (1 with
Protect from Missiles) and frozen 4 ticks ("You have been trapped in stone!"), every 12 ticks, every
6 from phase 2; a kick beside her; plain melee can't reach her.

**Definitely Not Dusk** appears on the hit that takes Dusk below about 65%: `gargboss_dusk_spawn`
at (1685, 4573) named "Definitely Not Dusk", `gg_dusk_spawn`; 4 ticks on `gg_dusk_spawn_jump` and a
tile east a tick to (1689, 4573); 8 ticks after he appeared `gargboss_dusk_phase2_attacking` (level
248, model 60405). 4 ticks later his first `gg_dusk_attack_forcefield`: 8-11 rocks (9-11 in 155 of
160 volleys) as the normal rockfall falls (`gg_falling_projectile`, 6-9 ticks), a few near the
player. Wiki: each rock on one tile, 10-17 and a 12-tick knockout, every 12 ticks, every 6 from
phase 2.

**Phase 2** begins 3 ticks after the hit that takes Dusk to about 35% (16 of 19; his bar at 20-23
of 60 in every kill, never below a third; the Wiki says 30%). Dusk `gg_dusk_enrage_attack_special`
and an exact move 3 tiles south to (1694, 4572) over 90 cycles; the player is flung to (1696, 4582)
over 81 cycles (`human_troll_flyback`, "Arghhh!", sounds 3201 and 3879) and the bell swings 2 ticks
later. Every attack from then on also sends `leagues_6_gg_dusk_lightning_enraged_start` from his
middle 8 tiles toward the player, 10 cycles a tile; `echo_gargboss_fire` rises on each tile
1 + delay/30 ticks on and goes 15 ticks after it rose (its `gg_projectile_lightning_enraged_end` the
tick before). The fire blocks the way and, standing on it, hurts nothing (20 recorded). A player in
the cone and on the line takes the cone hit and two flame hits of 15-20 (24 of 26; Wiki max 20).

**The kill.** Dusk's death (`gg_dusk_death`, 7 ticks) takes the others with him: Dawn
`gg_dawn_death` then her smash and death form, gone 5 ticks on; Definitely Not Dusk his smash and
death form, gone 4 on; Dusk's smash 3 ticks in. "Fight duration: … (new personal best)" (the
Guardians' own line and record) comes the tick he dies; 7 ticks later the statues return, "Your
Grotesque Guardians (Echo) kill count is: N" with the time (the same as the duration), and the
Guardians' loot on his middle tile (1697, 4575). Killing Dawn or Definitely Not Dusk first gives
nothing.

## Ours

- The phase thresholds' rounding: 90%, 65% and 35% are read off the recorded health bars.
- The echoing flames' thickness on diagonals (a step between two tiles takes both).
- The orbs' flight (10 + 5 cycles a tile), the trample's minimum (20) and cadence (every 4 ticks),
  the flame hits' minimum (15, the recorded one), Dusk's first attack after the leap (6 ticks).
- Definitely Not Dusk has no generated Echo profile; he takes Dawn's (the same hitpoints, Defence
  and Ranged; the Wiki gives him 200 Attack, 140 Magic and +0 magic defence) with live's name and level.

## Not covered

- Slayer: live counts the Echo kill on a Guardians/gargoyle task and gives Slayer experience; here
  the Echo gives none, as before.
- The Wiki's phase-2 cone of three hits when the player does not move: recorded, a player who
  stayed in the cone took one cone hit (and the two flame hits only on the line).
