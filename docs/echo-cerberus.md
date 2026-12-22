# Echo Cerberus

The Leagues VI Echo of Cerberus ([Wiki: Cerberus (Echo)](https://oldschool.runescape.wiki/w/Cerberus_(Echo))).
The Wiki's page decides every value it states. Two Leagues V recordings decide what it doesn't:
ids, animations, graphics, sounds, ticks, tiles and messages. They are private captures 2000490
(rev 227, Leagues V: 4 Echo kills and 2 deaths) and 2000319 (rev 227, Leagues V: 1 Echo kill).
Three of the kills reach her melee style. No Leagues VI recording of her has been found. Leagues VI
recoloured the Echo graphics, and the server sends those (see "Leagues VI graphics" below).

Code: `server/plugins/bosses/cerberus/` (`Echo.Cerberus.js` the encounter, `EchoFight.Cerberus.js`
the fight, `Commands.Cerberus.js` the dev commands); data in
`server/plugins/bosses/data/cerberus.json` (`echo`).

## Starting and ending

- A Leagues VI character carrying an Asgarnia echo orb who turns one of the Iron Winches in the Key
  Master's hall is asked "Fight the Echo of Cerberus?" (the Echo service; Leagues V asked "Fight the
  Raging Echo of Cerberus?"). No Slayer task is needed (Wiki); 91 Slayer is (the cache's
  `leagues_echo_cerberus` row). The orb is never consumed.
- Yes plays the winch animation (`human_turn_iron_winch`), shows "You enter the Firey Dungeon." (sic, as
  recorded) and fades the screen. Two ticks later the player is at the arena's entrance in a private
  copy of the arena whose winch they turned. The tick after, the box shows again as the screen fades
  back in (7 of 7).
- The box and the fade stay up until the player's first input: a click elsewhere (a walk, a prayer,
  an inventory item) closes both that tick (6 of 6), Continue the tick after (1 of 1). Cerberus and
  her fire wall appear the tick after they close (7 of 7). So she came 4 ticks after the move in four
  entries and 5 in three, as the player first clicked 3 or 4 ticks after it.
- Cerberus sits at the entrance + (-2, +22) (in the north arena, south-west tile 1302, 1312), facing
  the player, behind the arena's fire wall, which works as the normal one does (5 damage to cross).
  She checks for the player past the wall 12 ticks after she appears and every 4 ticks after that,
  by where they stood the tick before (7 of 7 fights).
  She then stands (`cerberus_idle_to_stand`), takes her attacking form 3 ticks later, and attacks the
  tick after that. The Echo's time runs from that first attack to her death.
- At 0 hitpoints her pools stop and her death animation plays. Her loot lands on her middle tile
  (south-west + 2, + 2) as she despawns: the normal Cerberus table's roll, the Fang of the hound with
  it when it drops, the Echo kill count and the personal best or duration. Her fire wall goes with her.
- To a player still in the arena she comes back 20 ticks after she despawned, sitting behind her fire
  wall again, dressed as the Echo (3 of 3 kills). Hers is a new encounter, with its own claim, so the
  orb must still be carried, and its own kill, time and loot (the Echo service).
- Leaving through the portcullis, logging out or dying ends the instance (the Echo service, unchanged).

The Echo owns a stationary movement queue from her appearance through sitting, waking and combat,
and each respawn takes the same hold. A zero wander radius alone does not prevent the combat
engine's step away from a player standing underneath her. This enforces the existing fixed-anchor
fight contract and issue #7457's movement report; it does not change normal Cerberus, her souls,
wake/attack animations or their timing. No new Leagues VI movement capture is claimed. The focused
real-world combat regression includes a landed hit and retaliation before the player stands under
her, with ordinary large-NPC movement and the Echo's own attacks as controls.

Her wake sends `cerberus_idle_to_stand` at the check (4486, its 60-cycle, two-tick animation
finishing before the three-tick form change), verified from the client's ECS sequence state and
against the cache; ranged and melee play `cerberus_attack_range` and `cerberus_bite`. Her magic
attack stays without an animation, because both Leagues V recordings (2000490 and 2000319) sent
none there; issue #7457 asked for a basic attack animation, but the normal Cerberus's
`cerberus_fire_breath` is not the Echo's, and no recording of her shows it. This answers issue
#7457's Echo Cerberus report: the wake was already present, magic has none as recorded, and
movement is fixed by #7553; its Grotesque Guardians intro report remains separate.

## The fight

| | |
| --- | --- |
| Style cycle | One style for eight attacks: magic, then ranged, then melee, round again. The fourth and eighth are a lava spray instead. After the eighth she howls and changes style (Wiki) |
| Speed | 6 ticks (Wiki); 8 after a spray and 12 after a howl (recorded: after all 27 sprays and all 10 howls an attack followed) |
| Heads | Each shot leaves from a head, which turns with her. She faces the player's tile in one of the eight directions from her middle; the tile on that side of her 5x5 (a corner or an edge's middle) is her front. Her magic head is one place counter-clockwise round her edge from it, her ranged head one place clockwise, and the spray's flames leave from both. Recorded fits: magic 41 of 42, flames 56 of 58, ranged 26 of 35 |
| Magic | No animation. `leagues_6_hh_hellfire_burst` from her magic head (south-west + (4, 0) with the player south of her), delay 60, ending 60 + 30 a tile, angle 16, progress 32, heights 64 to 31. `leagues_6_hh_hellfire_hit` on the player, delayed to land with it. The hit comes when the projectile lands |
| Ranged | `cerberus_attack_range` with `leagues_6_hh_bone_ball_spin` from her ranged head (her south-west tile with the player south of her), delay 30, ending 30 + 30 a tile, and `leagues_6_hh_bone_ball_burst` on landing |
| Melee | `cerberus_bite`, landing on the same tick (8 of 8), from any distance: she bit from 5 tiles away in 2000319 |
| Hits | Rolled normally, up to 79 (Wiki), and stopped by the matching protection prayer |
| Spray | `cerberus_special_attack_spray`, "Grrrrrrrrr", area sound 3714. Two `leagues_6_cerberus_special_attack_flame` projectiles, one from each side head (delay 20, end 60, angle 100, progress 0, heights 32 to 0) go to the tiles 5 out from the player's tile in two of the eight directions. Each target is open: walkable, outside her and past the fire wall (29 of 29). The first is north if open (10 of 10), else east (18 of 18), else west (1 of 1); the second is any other open direction, at random (12 different pairs). 2 ticks later each line of 6 tiles, from there back to the player's tile, shows the flame (delays 0-50, target first). `leagues_6_fire_liquid` pools appear over the next ticks: the target at +2 (delay 30), tiles 1 and 2 at +3, tiles 3-5 at +4 |
| Spray damage | A player on either line at +4 takes 50 (Wiki: "around 50"). A player standing in a pool takes 13 each tick (recorded) |
| Pools | Sent again every tick. They last 2 minutes (Wiki) and go out when her hitpoints run out |
| Howl | `cerberus_howl`, "Aaarrrooooooo", area sound 1736, three times 2 ticks apart. Each howl adds a row of three Summoned Souls at her south-west + (1-3, 17), one of each style in a random order (Wiki) |
| Souls | Each row glides south a tile a tick (live's teleports without the jump flag, which clients walk over the tick and keep in view), the rows stopping 6, 7 and 8 tiles north of her south-west tile. They attack 14, 16, 18 / 22, 24, 26 / 30, 32, 34 ticks after the first howl: west to east, then the next row (Wiki and recorded). Ranged: `spectre_ghost_range_attack` and `black_dart_travel`. Magic: `spectre_ghost_mage_attack`, `firestrike_travel` and `firestrike_impact`. Melee: no animation, `leagues_6_spectre_melee_proj` |
| Soul damage | 30, unless the matching protection prayer is up as the soul attacks: then nothing, and no prayer drain (Wiki). A prayer switched on the soul's own tick counts (recorded: a magic soul launched on the tick the player turned on Protect from Magic did nothing; a ranged soul hit 26 though Protect from Missiles was on by the time it landed) |
| Souls after | 3 ticks after attacking they walk back north, say "I obey.", "Join us." or "Steal your soul." every 5-7 ticks, and go 41 ticks after their attack. After her death, a soul that has not attacked yet vanishes on its attack tick with a `smokepuff` and sound 274 |
| Half health | When damaged below half health she also summons the three rows of souls (Wiki: "After each eighth attack … or when damaged below half health, she will summon three rows of ghosts"). It doesn't change her style or count as an attack |
| Stats | 1,620 hitpoints, level 477 and the rest of the Wiki's Echo profile, from the generated Echo profile |

Lava and soul damage is plain damage with no attacker, as the normal Cerberus' is: no recoil,
Vengeance or retaliation.

### Recorded differences

The Wiki's value is used where the recordings differ:

- **Speed.** Her ranged and melee attacks came every 5 ticks (magic every 6). The first ranged attack
  after the first howl took 6 ticks in 3 of 7 fights. The Wiki gives 6 ticks for her attacks.
- **Style cycle.** Live counts the howl as an attack in one running count, so after the first howl
  the sprays fell on the 3rd and 7th attack of each style, not the 4th and 8th: M M M L M M M L H
  R R L R R R L R H S L S S S L S S H. The Wiki says "every fourth and eighth attack".
- **Spray damage.** Recorded 40-43 for a player on a line as it arrives (9 hits). The Wiki says
  "around 50".
- **Pools.** Each pool tile stayed 150 ticks. The Wiki says "approximately 2 minutes".
- **Souls.** An unprayed soul hit 26 every time (21 hits). The Wiki says 30.
- **Half health.** No extra howl came in the 5 kills, though her health passed half in each. The Wiki
  says she summons "when damaged below half health".

### Ours

Where neither the Wiki nor the recordings settle it:

- **Spray order after east.** With north and east both closed, west came first once (2000490 tick
  2142, with south open). That west goes before south rests on that single spray.
- **Magic animation.** Her magic attack plays no animation, as both Leagues V recordings show.
  The normal Cerberus's `cerberus_fire_breath` exists, but playing it for her would contradict the
  only recordings of the Echo; issue #7457 asked for one, and no later recording shows it.
- **Ranged head.** 9 of the 35 recorded ranged shots left from another tile than the rule gives, all
  after the player had moved round her. Her own facing as sent (`face_coord`, `face_pathingentity`)
  fits worse (ranged 14 of 35), so live's rule for those 9 isn't known; the rule above is kept.
- **Half-health summon.** It comes once, on her turn after she first drops below half. The Wiki doesn't
  say when or how often, and none of the 5 recorded kills shows it.
- **No input.** A player who never clicks after the move keeps the box, and she doesn't appear. No
  recording has a player who waited.
- **A second fight.** None of the 3 respawned Cerberuses was fought (the player left, or stayed behind
  the fire wall). The new claim, timer and kill follow the Echo service and the Echo Dagannoth
  Kings' respawn.
- **`leagues_6_hh_hellfire_mage_absorb`.** Not used: neither recording sends it.

### Combat Achievements

An Echo kill finishes Ghost Buster (six soul attacks prayed against): rsprox 227/910490 tick 2151, nine
souls of which three hit. Her other three fight tasks were already done in every recording of an Echo
kill, so whether live gives them isn't known, and none is given.

### Leagues VI graphics

The recordings carry Leagues V's `league_5_` graphics. The server sends their Leagues VI versions,
which have the same sequences and new models: `league_5_hh_hellfire_burst` → `leagues_6_hh_hellfire_burst`,
`_hit` → `leagues_6_hh_hellfire_hit`, `league_5_hh_bone_ball_spin` → `leagues_6_hh_bone_ball_spin`,
`_burst` → `leagues_6_hh_bone_ball_burst`, `league_5_cerberus_special_attack_flame` →
`leagues_6_cerberus_special_attack_flame`, `league_5_fire_liquid` → `leagues_6_fire_liquid`. Her body
is the normal Cerberus wearing `league_6_cerberus`'s models (the Echo service, as for every Echo boss).

The melee soul's projectile is `leagues_6_spectre_melee_proj`, as the cache has one. The recordings sent
the normal `spectre_melee_proj`, though Leagues V's cache had `league_5_spectre_melee_proj`.

No Leagues VI version exists in the cache for: her animations and the souls' (`cerberus_*`,
`spectre_ghost_*`, `human_turn_iron_winch`), the Summoned Souls themselves, the ranged and magic souls'
`black_dart_travel`, `firestrike_travel` and `firestrike_impact`, and `smokepuff`. These are the normal
ones, as recorded.

## Drops

Through the real reward path (`server/tests/echo-cerberus-drops.test.cjs`,
`ECHO_CERBERUS_DROP_SIM=<kills>` for a long run), against the Wiki and the 5 recorded piles:

- Every kill: Infernal ashes and one roll of the normal Cerberus table, plus its tertiaries. The
  recorded piles were ashes with a rune pickaxe, a rune axe, 60 blood runes, 6 noted battlestaves, and
  20 noted dragon bones with an ensouled hellhound head. All of them are on that table.
- The Fang of the hound: 1/25 a kill, and by the 50th kill at the latest (the Echo service). The
  recorded Leagues V unique, the dogsword, landed on her middle tile with the rest.
- Leagues VI's Boosted drops (2x from relic tier 1, 5x from tier 4) apply to her crystals and the
  smouldering stone, as for the normal Cerberus.

## Dev commands

- `::echocerberus` (developer): moves a League character beside the north arena's Iron Winch with an
  Asgarnia echo orb and at least 91 Slayer. Turn the winch and answer Yes.
- `::echocerberushp <hitpoints>` (developer): sets the player's Echo Cerberus' hitpoints (1,620 at
  most), to reach the half-health howl or the kill.
