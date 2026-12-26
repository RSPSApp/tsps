# Superior Slayer monsters

Superiors whose attacks aren't those of their ordinary version. How they appear, leave and drop is in
[slayer.md](slayer.md).

| Superior | Code (`server/plugins/npcs/`) | Values |
| --- | --- | --- |
| Marble gargoyle (7407) | `superiors/MarbleGargoyle.Superiors.js` | `data/superior-slayer-monsters.json` |
| Greater abyssal demon (7410) | `superiors/GreaterAbyssalDemon.Superiors.js` | the same |
| Night beast (7409) | `superiors/NightBeast.Superiors.js` | the same |
| Nechryarch (7411) | `Nechryael.plugin.js` | `data/nechryarch.json` |
| Basilisk Sentinel (9258, 12566) | `BasiliskKnights.plugin.js`, `basilisks/Stone.Basilisks.js` | `data/basilisk-knights.json`, `sentinel` |
| Colossal hydra (10402) | `Hydras.plugin.js`, `hydras/Lightning.Hydras.js` | `data/hydras.json`, `colossal` |
| Dire gryphon (14859) | `Gryphons.plugin.js` | `data/gryphons.json`, `dire` |

Tests: `server/tests/superior-slayer-monsters.test.cjs`, and `server/tests/gryphons.test.cjs` for the dire gryphon.

Until this page's change they all fought as plain melee monsters (the colossal hydra as a plain ranged one).

## What each does

T is the tick of the attack named; every number not marked is recorded.

### Marble gargoyle

- Attacks every 4 ticks, always with `gargoyle_marble_attack` 7811 and sound 428. Beside its target it uses its
  claws (up to 26) or a shot rock (up to 30); from further away the rock, without walking up (Wiki: Protect from
  Missiles and distance negate all but the special).
- The rock: `gargoyle_rock_travel` 1313, cycles 0 to 46 + 10 a tile, heights 220 to 124, angle 20.
- **The ball,** after one to five ordinary attacks: 7815, and `marble_gargoyle_rangedstun_projectile` 1453 at the tile
  the player stands on, cycles 30 to 120. At T+4, a player still on that tile gets "You have been trapped in stone!",
  `gargoyle_stoning_impact` 1312, sound 168, up to 38 magic damage (Wiki) and can't walk for 8 ticks. The gargoyle's
  next attack is at T+7.
- The Wiki gives 10 ticks for the same freeze by the Grotesque Guardians, "similar to the marble gargoyle's". Here the
  recordings win: two players who kept trying to walk were held 8.

### Nechryarch

- Attacks every 4 ticks. In place of an attack, first after two and then after two to six, it calls three
  [chaotic death spawns](https://oldschool.runescape.wiki/w/Chaotic_death_spawn): `bring_dead_nechryarch` 7549, sound
  2418, and the death spawns' portal on three different tiles within two of both the player and itself.
- One spawn uses melee, one ranged and one magic, each up to 7. They attack as they appear and every 3 ticks after.
  Protection prayers stop them, unlike [a nechryael's](nechryael.md) (Wiki). A new three come while the last are still there.
- In single-way combat the spawns don't tie the player up, so the nechryarch keeps attacking beside them; that goes for
  their shots in the air too (`CombatFactory`, for every always-multi NPC).
- They leave when the nechryarch does. Otherwise they are ordinary death spawns: a minute's life, a 7-tile leash, and
  in single-way combat the player can't turn on them while fighting the nechryarch.

### Greater abyssal demon

- An abyssal demon's melee every 4 ticks. Now and then, on each of the four ticks after an attack, it teleports to
  another side of its target (`abyssal_demon_teleport` 409, sound 2398) and hits.
- Those four hits always land; only Protect from Melee stops them (Wiki). It doesn't teleport otherwise (Wiki).

### Night beast

- Its first attack is always magic. After it, it walks up and uses melee, and casts only where it can't get to its
  target (Wiki). The cast (`fireblast_travel` 130, cycles 20 to 46 + 10 a tile) hits up to 8 (Wiki).
- **The special:** it pauses for a tick more than usual, then casts at the 3x3 round the player three times, 3 ticks
  apart. Each lands 3 ticks later and takes a third of the hitpoints the player has left, rounded down, so it can't
  kill (Wiki). Its next attack is 4 ticks after the third.

### Basilisk Sentinel

- Fights as [basilisk knights](basilisk-knights.md) do, every 4 ticks.
- **The stone orb,** no sooner than 48 ticks after its first attack or its last orb: 8500, and
  `basilisk_knight_entomb_travel` 1744 at the tile the player stands on, cycles 15 to 90. A player still there at T+3
  is encased: "You have been entombed in stone!" (Wiki).
- In the stone they can't walk or attack, nor does auto retaliate (Wiki); eating, praying and gear still work. Each
  tick they click to walk or attack: "You feel the stone break slightly as you try to move." The fifth such tick frees
  them, and that click is acted on.
- After 12 ticks the stone explodes on them: "The stone around you violently explodes!"

No recording shows the Sentinel's stone. The Wiki says it works like the Jormungand's, so its ticks, poses
(`human_jormungand_*` 8503 to 8507), sounds and colours are the Jormungand's.

### Colossal hydra

- [The hydra's](hydras.md) magic and ranged, three attacks each in turn, up to 34 (Wiki).
- After every five attacks, which don't line up with the three (Wiki): a ball of lightning that splits into two
  currents. They follow the player a tile a tick, and one that catches them hits up to 18 and paralyses them for 4
  ticks (Wiki). What it looks like, its pace and its 12 ticks of life are the Alchemical Hydra's.

### Dire gryphon

- [The gryphon's](gryphons.md) knockback, from 40 kg equipped instead of 30, and it throws whoever doesn't click it in
  time after all: "The gryphon manages to recover and throws you backwards despite your weight!" (Wiki). The throw is
  3 ticks after the stun and counts as its next attack, as the Shellbane gryphon's does.
- Without a tortugan shield worn its melee hits up to 25 through Protect from Melee, with "The gryphon's attacks are
  devastating! You need some sort of protection!" once.

## Ours

1. **Marble gargoyle:** claws or rock beside its target at even odds; a reach of 10 tiles; the ball lands whatever the
   player's magic defence, Protect from Magic stops its damage but not the freeze, and a second ball soon after the
   first traps again (the Grotesque Guardians' stone does: rsprox.net 1754 tick 6637, 1150 tick 6826).
2. **Nechryarch:** two to six attacks between summons, evenly (recorded: 2, 6, 2, 4). The player's own tile isn't used.
   With fewer than three open tiles the spawns share. All of its spawns leave with it, where the Wiki says only
   the last three do. rsprox.com [f38486d9](https://rsprox.com/recordings/f38486d9efdc421fb5dd1429e3c3a5f1/?from=1840&to=1990#t1911), revision 243, a normal world: of those called at tick 1911 two
   (6716 and 6723) are still there when more come at tick 1931, and they leave at tick 1950 with the newest and the
   nechryarch. A minute's life for a spawn is a death spawn's.
3. **Greater abyssal demon:** three to six attacks between teleports (three before the only recorded ones). A target it
   can't reach for a tick ends them; in between, its reach is 10 tiles. Each hit is an even roll up to its maximum,
   where the Wiki has them "very likely to deal over 20 damage": the only four recorded took 21, 22, 4 and 9.
4. **Night beast:** five to eight attacks between specials (at least five before the only recorded one). No prayer
   stops the special, and it only hits the beast's target. Its magic reaches 10 tiles.
5. **Basilisk Sentinel:** once the 48 ticks are over, an even chance at each attack. The explosion does 29, the
   one recorded (the Jormungand's), to 74, the Wiki's, and no prayer stops it. The stone falls away if the
   Sentinel is gone.
6. **Colossal hydra:** the ball comes down on the player's tile and the currents start three tiles from it. They
   stop when the hydra is dead or the player over 24 tiles from it.
7. **Dire gryphon:** four to six attacks between knockbacks (the gryphon's), 15 to 30 damage for one (the Shellbane
   gryphon's), and its melee going through Protect from Melee without the shield (the Shellbane gryphon's, whose
   message it shares).

## Not covered

- **Sources:** the marble gargoyle's, the greater abyssal demon's, the night beast's and the Sentinel's recordings are
  of Leagues worlds, though rsprox.com has the gargoyle's ball and the nechryarch's spawns on normal ones. No recording
  of the colossal hydra or the dire gryphon was found on rsprox.net or rsprox.com.
- **The other superiors** use their ordinary version's attacks (the banshees', pyrelords', bloodvelds' and jellies'
  magical melee is `MagicalMelee.plugin.js`), which for the choke devil is not yet the Wiki's: ranged that rolls as
  melee. The ordinary dust devil doesn't have that either.
- **Trailblazer Reloaded's bloodthirsty superiors** (12561 to 12588), but for the Sentinel's ([slayer.md](slayer.md#cave-horrors)) and the magical melee of the banshees, pyrelords, bloodvelds, jellies and the abomination (MagicalMelee.plugin.js).
- The guardian drake, the cave abomination and the shadow wyrm are on their own pages.
