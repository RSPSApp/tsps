# The Leviathan

The Leviathan after Desert Treasure II (https://oldschool.runescape.wiki/w/The_Leviathan), solo, normal and awakened, built from rsprox captures (https://rsprox.net/database), the OSRS Wiki ([boss](https://oldschool.runescape.wiki/w/The_Leviathan), [strategies](https://oldschool.runescape.wiki/w/The_Leviathan/Strategies), [Perfect Leviathan](https://oldschool.runescape.wiki/w/Perfect_Leviathan)) and the cache. The quest's own fight runs on the same plugin with its own numbers. The measurements behind each rule are in the [evidence ledger](leviathan-normal-evidence.md).

Captures:

- 1703 (rev 226, a normal world): the quest's fight (NPC 12215).
- 100, 550, 555, 1750, 1751 and 1754 (rev 227, Leagues V), 788 and 3285 (rev 234, Grid Master): 306 normal kills and 7 awakened fights with 3 kills (NPC 12214). Damage and loot are boosted there, so only their timing, tiles, animations and prayers count as evidence. None has a Lightning Barrage or a Smoke Blast.
- Three main-game recordings of our own (rev 243; not public: they carry account details): 14 Lightning Barrages, 18 Smoke Blasts, the stuns and the enrage. Cited below as "the main-game recordings".

## Layout

| File | What it owns |
| --- | --- |
| `Common.Leviathan.js` | The data (`bosses/data/leviathan.json`), cache ids, saved attributes, damage, sounds, graphics and projectiles. |
| `Model.Leviathan.js` | The volley tiers and the geometry: facing, sector, aura, cover, beam directions. |
| `Encounter.Leviathan.js` | One player's visit: the tiles, the tails, the fight's clock. |
| `Site.Leviathan.js` | The way in and out: the Scar's stones, the rowboats, the handholds, the instance, the grave. |
| `Fight.Leviathan.js` | Orbs, bites, roars, stuns, wound hits, the enrage, facing, the kill. |
| `Hazards.Leviathan.js` | Rubble, Lightning Barrage, Smoke Blast, the pathfinder, the tornado. |
| `Quest.Leviathan.js` | The quest's fight. |
| `Rewards.Leviathan.js`, `Records.Leviathan.js`, `Achievements.Leviathan.js` | Kill counts, times, the loot tile and Combat Achievements. |
| `Facts.Leviathan.js` | What the bots know. |

The quest owns its lair (a 7x8 copy from chunk 257,792, planes 0 and 1), the boss lying in it and what the kill does. It hands the fight over through `leviathan:quest-enter` and `leviathan:quest-fight`; its numbers are `questFight` in the data and `QUEST_TIERS` in the model. Its kill gives no record, time or Combat Achievement.

## The way in and out

- The two stepping stones at 2031/2033,6430 are crossed as during the quest: one click walks to the last tile before the water, then three hops of two tiles, one every two ticks (1703 ticks 5125 and 8248).
- The rowboat goes to the island and the handholds into the arena. With an awakener's orb, the handholds ask whether to use it (3285 tick 17897). No enters the normal fight and keeps the orb; Yes uses one orb for one attempt.
- After the kill the rowboat in the arena offers Travel. A click walks the player to within ten tiles of it, then it leaves.
- The instance belongs to one player. Leaving, teleporting, dying and logging out all clean it up, and a player saved inside logs in at the Scar. Graves are at 2063,6435 by the rowboat. Loot left on the arena floor is lost with the instance (Wiki).

## Volleys

It appears facing the player, turns to them as an entity a tick later and throws its first orb 4 ticks after appearing. Prayer is read as an orb lands. Maxima: magic 32, ranged 24, melee 50.

| Tier | Ticks between orbs | Orbs | Flight | Styles |
| --- | --- | --- | --- | --- |
| 1 | 3 | 6 | 5 | magic, ranged |
| 2 (the awakened boss starts here) | 2 | 8 | 5 | magic, ranged |
| 3 | 2 | 8 | 4 | all |
| 4 | 1 | 12 | 3 | magic, ranged |
| 5 | 1 | 10 | 3 | all |
| 6 | 1 | 10 | 2 | all |
| 7 | 1 | 10 | 1 | all |

399 of the 400 recorded volleys without a bite or a stun match (tiers 1 to 6; the other was cut short after two orbs). The next volley starts 8 ticks after the last orb in tier 1 and 7 after it in the others (364 of 364).

- **Roar**: after every volley, 10282 with 7043, the rumble and a camera shake that stops 5 ticks later (692 of 692). It deals 4 to 7 a tick later, whatever the player does. A one-tick volley ends with 10280, which brings the rocks and the shake a tick before the roar.
- **Rocks**: one falls on the player's tile and lands 7 ticks later, 17 to 22 to whoever stood there, and stays as rubble. Others shatter over the arena. A player under new rubble is pushed off it. The first roar's extra rubble shows the first special: west and east for Lightning Barrage, north and south for Smoke Blast.
- **Bite**: while the player stands beside the pool, each attack has a 1 in 10 chance to be a bite (34 of 354). It lands a tick later and the next attack comes 4 ticks after it, at any speed.

## Stuns and wound hits

- Shadow spells never miss before the enrage. The message comes 2 ticks after the cast and clears the boss's facing. A tick later the boss slumps for 13 ticks (awakened: 8) and attacks as it wakes. It doesn't turn to a player who hits it meanwhile.
- Its back is counted in the eight sectors of `leviathan_sector` (north, north-east and so on): a shot fired 3 or 4 sectors round from where the stun was cast hits the wound, one from nearer hits the front (40 of 40 recorded shots). Where the player stands as it lands doesn't matter.
- The boss doesn't wake while a shot at its wound is in the air.
- Hits fired at the front during the stun are capped at 10. From behind, ranged always hits and rolls from 65% of its maximum, and magic is doubled.
- A hit from behind, or a quarter of its hitpoints lost in one stun, is a wound hit: it roars, the tails rear, both messages are sent and the special starts. The volleys then restart at tier 2 after the fight's first stun and at tier 3 after a later one. A stun alone leaves the tier as it was.
- The specials alternate, starting with either. The boss takes a third less damage during one.

## Lightning Barrage

Ticks count from the wound hit.

| Tick | What |
| --- | --- |
| +3 | 10285, delayed a tick; the boss turns to the player's tile. |
| +7 to +41 | 35 pulses of the beam (from +6 at 25 hitpoints or fewer: Wiki). |
| +42 | 10287, and it faces the player again a tick later. |
| +48 | The next attack. |

The beam has 20 directions, 18 degrees apart. The first is the one just behind the boss's spin facing (14 of 14). On each pulse the boss turns one step toward the player's tile at the start of the tick, or holds, and the next pulse burns where it now faces. All 463 recorded pulses fit. Whoever starts the tick in the beam takes 18 to 22 (all 27 recorded hits not capped by the player's hitpoints).

When the beam points in one of five directions (9, 81, 153, 225 and 297 degrees) it also throws 1 to 14 orbs from the pool to the arena's rim (120 of 121 such pulses). An orb deals 10 to a player on its tile (4 of 4).

## Smoke Blast

| Tick | What |
| --- | --- |
| +3 | 10288. |
| +4 to +13 | Ten boulders, one a tick, at the player's tile. Each lands 2 ticks later as rubble and pushes the player off. A tile that already has rubble gets nothing. |
| +13 | 10290: the boss charges. |
| +16 | The blast. |
| +24 | The next attack. |

- **Damage**: 51 to 60 without cover. All 11 recorded hits that left the player alive are in that range: 51, 52, 54, 55, 56, 57, 57, 59, 60, 60 and 60.
- **Cover**: any rubble on the line of sight from the pool's centre to a tile shelters it, whenever that rubble fell (`Model.sight`). The blast draws a graphic on every tile it reaches: the rule gives all 5,562 tiles of the 18 recorded blasts, and the 6 players who took nothing and the 12 who were hit.
- The line follows the game's own walk: a tile at a time along the longer side, counting both tiles where it changes row. Rubble on the player's own tile doesn't shelter them.

## Enrage

At a fifth of its hitpoints it roars, drops rocks and can't be stunned again. A Smoke Blast under way still finishes (Wiki); a Lightning Barrage stops. A wound hit that crosses the threshold sends its messages, but no special follows.

- It starts on the tick of the hit that crosses the threshold (302 of 311), and no orb leaves on that tick. The roar sounds twice and the rumble once, also right after a volley's own roar. After a wound hit it starts a tick later.
- The first orb comes 5 ticks after the roar (297 of 297) and then one every 2 ticks (412 of 412). Awakened: 6 ticks, then one every tick with a flight of 3. Rocks fall 8 ticks after the roar and then every 10.
- The abyssal pathfinder appears 3 ticks after the roar, at the first corner clockwise from the north-west whose middle tile is free. It waits 3 ticks, then walks clockwise a tile a tick, through rubble.
- Within 2 tiles of its middle (awakened: 3) prayers block fully, ranged always hits for at least 20% of its maximum and magic is doubled. Outside, the right prayer still lets a share through. The player's glow is 5x5 in both modes.

## Awakened

2,700 hitpoints and higher stats; maxima magic 55, ranged 41, melee 86 (Wiki). A roar's rocks fall in a cross round the player, among 9 to 32 that shatter. Respawns are normal.

Below half its hitpoints a tornado appears on the tick of the hit (7 of 7). It moves a tile a tick toward the player, through rubble (79 of 79). When it ends a tick on the player it hits a tick later, vanishes for 7 ticks, then hits again if they are still there or moves on.

## The kill

The death animation starts with the lethal hit, with 7034. The kill message comes 6 ticks after it (310 of 310) and the rubble crumbles a tick later. The next boss appears after 30 ticks. Perfect kills ignore the roar's damage.

## Against the Wiki

- A stun lasts 13 ticks, not 15; awakened 8, not 7.
- Smoke Blast deals up to 60, as its infobox says, not 59 (strategies page).
- Older rubble shelters from Smoke Blast, not only that attack's boulders. Counting only those gets 147 tiles wrong, in 7 of the 18 blasts.
- A tornado that hits doesn't make another: the same one comes back.
- The awakened glow is 5x5, though the area that blocks is 7x7.
- An awakened kill rolls the tradeable unique table at 3/96, not 1/96 (Wiki, The Leviathan: "3/96 for awakened variant"); `Rewards.Leviathan.js` answers `npc-drops:chance` with a `tradeable_uniques` stage rule ×3, as the other three bosses do. The Ancient blood ornament kit follows the same last-of-the-four rule as at Vardorvis (`ForgottenFour.OrnamentKit`).

## Estimates and what is missing

- No awakened special is recorded: both use the normal timeline. The awakened and quest Smoke Blasts roll from 0 to the Wiki's 75 and 41. The normal range suggests a higher minimum, but nothing measures it.
- The share of damage that pierces prayer in the enrage: a quarter (awakened: half), fitted to few hits.
- The number of orbs a beam direction throws is weighted on 66 recorded bursts of 1 to 13; 14 is extrapolated.
- The tornado's damage (a fixed 45; Wiki: 40+) and where it appears (any floor tile).
- Ranged damage on the wound takes the better of two rolls between 65% and the maximum. The range is recorded; two rolls fit the 27 hits with a known maximum only somewhat better than one.
- A shot fired before the stun takes hold lands in full during it. No recording of ours has one.
- In 16 of 310 public kills the hitpoints reach zero a tick before the death animation; ours always fall together.
- In 4 of 14 barrages the boss turned for the spin a tick later than ours does.
- The enrage comes on the crossing hit's tick. In 9 of 311 recorded enrages it came a tick later, with one of its two roars on the hit's tick; what decides that is unknown, and we never do it.

## Kill counts

A normal kill is reported to Combat Achievements through `combat-achievements:kill`, as the other three Desert Treasure II bosses' are, so an awakened kill, the same NPC's death, raises only `leviathan:awakened-kills`. rsprox 227/1751 has them apart: normal 52, awakened 1, normal 53. The quest's kill is a normal one that no task counts.

Until 27 December 2026 the NPC's death counted, so every awakened kill also went into Combat Achievements' count, and from there into `leviathan:kills` at the next normal kill or login. `leviathan:awakened-kills-apart` is how many awakened kills the normal count does not hold. At login, before Combat Achievements checks any task, the rest come off both saved counts (`separateAwakened` in `Rewards.Leviathan.js`):

| The save | The normal count after the login |
| --- | --- |
| No awakened kill, or all of them apart already | unchanged |
| Combat Achievements' count is level with `leviathan:kills` or ahead of it (every ordinary save) | Combat Achievements' count less the awakened kills not yet apart; never below the quest's kill, plus one if there is a normal best time |
| Combat Achievements' count is behind (staff used `::ca reset` or `::ca kc` since the last login) | `leviathan:kills`: how many awakened kills it holds is not known |

Tasks and quartz already received stay. A count staff cleared or set before an earlier login looks like any other, and an awakened kill whose player left during its death animation before 23 December 2026 was never in the awakened count, so neither can be put right.

## Bots

`boss_fighter` with `boss: "leviathan"` fights by the facts in `Facts.Leviathan.js`
(`sdk.data.server.bossFight("The Leviathan")`). It goes by ring of shadows, over the stones
and by boat, and climbs in. It prays against each orb by its colour and avoids the captured
pool-adjacent bite tiles (`biteTiles`). Once the orbs come one a tick it stuns the boss with
a shadow spell and shoots it from behind (`stun`, `Stun.BotScripts.js`), by the encounter's own sectors. The exported normal
stun window is 14 ticks from the message: reset at message+1, then 13 ticks, with the next
attack at message+14.

It outruns the lightning beam by running round the boss along the edge of the pool, ahead of
the beam (`beam`, `Beam.BotScripts.js`). It reads the beam's direction off the burning ground,
expects each 18-degree turn toward itself, and picks the run that is caught least over the
next seven ticks. It shoots when standing still for a tick costs nothing. The boss does not
bite during a special, so the bite tiles are safe until the end animation (+42 from the wound
hit); the bot then steps off them before the next attack.

It keeps moving through the smoke rocks, shooting between two steps, and counts them (`cover.rocks`).
As the tenth is thrown it goes to the nearest tile behind where that one lands, round the tiles the
rocks land on, and stays there without attacking until the blast at +16. If there is no such tile,
the charge animation (`cover.animations`, +13) sends it behind any standing rubble. Both use the
line of sight the encounter uses. Lightning ground graphics are not exported
as delayed damage warnings because the current encounter damages on the pulse tick; their
per-tile client-cycle delays are visual delays.

When the boss is enraged it stays by the pathfinder on its round (`aura`,
`Aura.BotScripts.js`), including the captured three-tick delay from its spawn animation
before predicted movement begins. The post-kill boat uses its actual `Travel` option. With an
Awakener's orb in the bag the bot deliberately answers `No.` and fights the ordinary boss
without consuming the orb; this is a normal-mode choice, not disabled awakened entry.
Answering `Yes` consumes the orb and enters the awakened fight. Awakened bot stun duration
and aura reach are unverified: normal and awakened share the visible NPC id and there is no
existing generic client-visible form selector for those facts. The expert
kit wins all 10 seeded fights of `boss-fighter-bosses`, which needs 8.
