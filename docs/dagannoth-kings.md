# Dagannoth Kings

Dagannoth Prime (2266), Rex (2267) and Supreme (2265) with their Spinolyps, in the
Waterbirth Island Dungeon's deepest level, built from the OSRS Wiki
([Dagannoth Kings](https://oldschool.runescape.wiki/w/Dagannoth_Kings),
[Strategies](https://oldschool.runescape.wiki/w/Dagannoth_Kings/Strategies),
[Prime](https://oldschool.runescape.wiki/w/Dagannoth_Prime),
[Rex](https://oldschool.runescape.wiki/w/Dagannoth_Rex),
[Supreme](https://oldschool.runescape.wiki/w/Dagannoth_Supreme),
[Spinolyp](https://oldschool.runescape.wiki/w/Spinolyp)) and checked tick by tick
against live rsprox captures (<https://rsprox.net/database>; submissions 89 and 86
on rev 227, 1856/1863 on rev 227, 3433 on rev 235). The plugin is
`server/plugins/bosses/DagannothKings.plugin.js`, with its units in
`server/plugins/bosses/dagannothkings/`. Ticks count from the attack unless stated. The
Leagues VI Echo encounter is described in [Echo Dagannoth Kings](#echo-dagannoth-kings).

Reference implementations in other private servers (behaviour oracles only, never
justification on their own): ReasonPS' `DagannothPrime/DagannothRex/DagannothSupreme/
Spinolyp` combat classes (`server reasonps/kronos-server/.../dagannothkings/`) and
combat JSONs, and Near-Reality's spawn data. Where they disagree with the captures
or the Wiki, those win: ReasonPS attacks from range 6, but Prime was captured
hitting at 11 edge tiles; ReasonPS respawns in 25 ticks, but the Wiki says 150 for
all three kings.

| File | What it owns |
| --- | --- |
| `Common.DagannothKings.js` | Ids, tiles, animations, projectiles, sounds, small helpers. |
| `Fight.Prime.DagannothKings.js` | Prime's AoE magic (water wave, max 50, prayable). |
| `Fight.Supreme.DagannothKings.js` | Supreme's multi-target ranged (spine, max 30). |
| `Fight.Rex.DagannothKings.js` | Rex's melee (max 26, walks up to the player). |
| `Fight.Spinolyp.DagannothKings.js` | Spinolyp ranged (poison) and magic (prayer drain). |
| `Dive.Spinolyp.DagannothKings.js` | The submerge/emerge cycle and the non-attackable water. |
| `Area.DagannothKings.js` | The multicombat lairs, aggression ranges, no tolerance. |
| `Entrance.DagannothKings.js` | The Kings' ladder (Standard/Slayer/Private/Peek) and the exits. |
| `Hud.DagannothKings.js` | The boss HUD per king. |
| `Echo.DagannothKings.js` | The Leagues VI Echo encounter: its private room, the kings and water creatures, completion and respawn. |
| `EchoFight.DagannothKings.js` | The Echo fight: shared pool, attack cycle, prayer rotation, volleys, poison, enrage and the end. |

## Evidence

- **rsprox:** `NPC 2265 dagcave_ranged_boss` matches submissions 89 (151 matches),
3433 (109), 1856/86/1863; 2266 and 2267 match the same five. 89 fights at
(2900, 4449) with spawns at Supreme (2906, 4448), Prime (2911, 4451), Rex
(2913, 4445) - the same tiles as `npc-spawns.json`. 3433 fights the same kings at
(2906, 4384), (2911, 4387), (2913, 4381): a second, Slayer-task lair (see below).
- **Prime (89, ticks 4824-4830):** `dagannoth_meganoth_attack_mage (2854)` with
`map_projanim_v2` water-shaped shot (starttime 10, endtime 101 at 11 tiles, angle 20,
heights 55 to 25) and area sound 213 at his tile; the player answers with
`human_shield_defence (1156)` and damage lands ~3 ticks later. Protect from Magic
blocks it (failedspell splash captured) - no prayer bypass anywhere here.
- **Supreme (89, ticks 4827-4829):** `dagannoth_meganoth_attack_range (2855)` with
`echo_dagannoth_spine_spotanim_travel (3167)` (the Leagues echo of
`dagannoth_spine_spotanim_travel (475)`), endtime 76 at ~7 tiles, area sound 227
with the projectile's delay at the player; damage ~2 ticks later.
- **Rex:** walks up to the player and attacks with
`dagannoth_meganoth_attack_melee (2853)`; defend 2852 everywhere.
- **Deaths:** `dagannoth_meganoth_death (2856)`; loot (bones, hide, drops) lands at
the body; killcount "Your Dagannoth Kings kill count is:" (Leagues echo wording in
the logs) with the Combat Achievements firing (Rapid Succession, Toppling the
Diarchy - both already implemented, matching the captures' messages).
- **Entrance (89, tick 4822; 3433, tick ~6125):** `oploc Kings' ladder (3831)` at
(1911, 4367) - a plain teleport to (2900, 4449) after the 89 click, and to
(2900, 4385) after 3433's Slayer-option click, both with no animation. The 89
click opens Leagues V's "Fight the Raging Echo" modal; the Leagues VI Echo prompt
is in [Echo Dagannoth Kings](#echo-dagannoth-kings). The task lair needs no modal.
- **Cache (rev 241):** NPCs 2265/2266/2267; SEQs 2852-2856
(`dagannoth_meganoth_defend/melee/mage/range/death`); spotanims 162
`waterwave_travel`, 475/476 `dagannoth_spine_spotanim_travel[/travel2]`, 474
`dagannoth_arrow_spotanim_hit`, 477 `dagannoth_whirlpool`; loc 3831 (multiloc
whose resolved children 40417/40418 are named "Kings' ladder" with
Standard/Slayer[/Private]/Peek - but only 3831 ever arrives as an interaction,
so only it is hooked; a name hook cannot work as the server-side definition is
unnamed) and 10229 (Climb-up ladders in both lairs); `monsters-complete.json`:
255 HP, max 30/50/26, speed 4, Aggressive, size 3, spinolyps max 10 speed 4
aggressive.
- **Wiki corrections applied:** respawn 150 ticks (90s) over ReasonPS' 25 (the
captures' kill gaps and the strategies' rotation downtime agree); attack range 12
for Prime (captured at 11; ReasonPS says 6) and 10 for Supreme (captured 7+);
aggression Rex 5, Prime/Supreme 7 (Wiki, from the SW tile) over ReasonPS' 6/6/3;
spinolyp magic uses the ranged-defence roll (Wiki + Mod Ash).

## The way in

- **Kings' ladder** (3831 at (1911, 4367)): Standard walks into the public lair at
(2900, 4449); Slayer needs a dagannoth task and walks into the task lair at
(2900, 4385) ("You need to be assigned dagannoths as a Slayer task..." is our
wording, uncaptured); Private is answered as not yet available (follow-up);
Peek counts the public lair ("...no adventurers inside." when empty, uncaptured
wording following the other bosses).
- **Out:** Climb-up on the public or Slayer lair ladder (10229 at (2899, 4449) and (2899, 4385))
lands at (1912, 4367, 0), east of the Kings' ladder, on the click tick with no
climbing animation or game message. The two exits were recorded with the normal
kings in Leagues V, at ticks 3814 and 3821. The Kings' ladder can be used again
from that landing tile. [RSProx 227/1856](https://rsprox.net/download/1856)
- **::teleports** lands by the ladder room at (1908, 4367), so every entry starts
outside like the other boss teleports.

### Estimates

- The Echo encounter's ladder, return, logout and grave tile remains (1910, 4367, 0).
The ladder recording covers the normal lairs.

## The fight

| King | Style | Animation | Projectile | Speed | Range | Max |
| --- | --- | --- | --- | --- | --- | --- |
| Prime | Magic, AoE 3x3 | 2854 | 162, impact 477 | 4 | 12 | 50 |
| Supreme | Ranged, multi 6x6 | 2855 | 475 | 4 | 10 | 30 |
| Rex | Melee | 2853 | - | 4 | edge | 26 |
| Spinolyp | Ranged (5947), Magic (5961), either (5963) | 2868 | 294 / 94 | 4 | 15 | 10 |

- **Prayers work:** Protect from Magic/Missiles/Melee each cut their king (captured
prayer flicking and the failedspell splash on blocked Prime hits). Nothing here
bypasses protection prayers.
- **Prime's AoE:** players standing next to his target (Chebyshev 1, the Wiki's 3x3)
take the same hit; impact gfx 477 on accurate hits (ReasonPS).
- **Supreme's multi:** players within 3 tiles of his target (the Wiki's 6x6 area;
the facing-direction nuance is a follow-up) take the hit, with the captured 227
impact sound at the target.
- **Rex** walks up and melees edge-adjacent on the 3x3 body.
- **Aggression:** Rex 5 tiles, Prime/Supreme 7 (Wiki, from the SW tile), enforced by
the Area; none of the kings become tolerant (Wiki). Spinolyps use the engine's
default aggression.
- **Death:** 2856, loot and removal 2 ticks later (`deathTicks: 2`; rsprox captures, 633 deaths, e.g. rec 89 ticks 5348-5350), respawn 150 ticks later
(`respawn: 150`, Wiki's 90s), at the world spawns.
- **Boss HUD:** none for the normal kings: rsprox 1856 (rev 227) and 3433 (rev 235), 252 normal king
spawns (attacked in 3433), never set varp 1683 or boss mode. Rec 89 is a Leagues V Echo fight, where the bar shows
(interface 303 per king, varp 1683, varbits 6099/6100, script 2887), opened on Supreme at the
orb's Yes and following the king fought; only the Echo kings show it ([echo-bosses.md](echo-bosses.md)).
The cache names the normal kings' HUD "Dagannoth Kings (Echo)" (npc param 510), so the standard health
overlay ("Show normal health overlay") titles a normal king that way too: the client's script 2103 reads
param 510, then the npc's name. Left as the cache has it (no capture shows live's overlay on a normal
king). The kings are the only boss here whose param 510 says "(Echo)": Dawn, Dusk, Cerberus and the
others have none (their name shows), Hunllef and Amoxliatl their own name.
- **Loot:** the standard `dagannoth_prime/rex/supreme` tables in
`data/definitions/npc-drops.json` (bones + hide always, rings/daxe 1/128,
pets 1/5000).

## Spinolyps

- **Styles go by form.** `dagannoth_water_creature_1x1` (5947) shoots spines (2,118 of its 2,126 recorded shots; the
other 8 are one run of eight casts in a row), `_1x12` (5961) casts Water Strike (3,189 of 3,189), and `_1x13` (5963)
does either, evenly and independently of its last shot (2,050 magic, 2,008 ranged). Both max 10, speed 4 (Wiki; 6,890 recorded
intervals of 4 ticks, the next commonest 8 of 5). It used to be 60/40 for every form.
- **The shots, as recorded** (client cycles, 30 a tick; distance is tile to tile, the larger axis):

| Style | Projectile | Start | End | Angle, progress | Heights | Launch sound | Impact, sent with the cast and delayed to the end |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Ranged | `horror_spines_travel` (294) | 10 | 46 + 5 a tile | 25, 50 | 27.5 to 27.5 | 1623 | none |
| Magic, hit | `waterstrike_travel` (94) | 51 | 46 + 5 a tile | 16, 64 | 43 to 31 | none | `waterstrike_impact` (95), height 124, sound 212 |
| Magic, splash | the same | 51 | 46 + 5 a tile | 16, 64 | 43 to 31 | none | `failedspell_impact` (85), height 124, sound 227, no hitsplat |

The end cycle held in 9,373 of 9,373 shots. The hitsplat shows after the flight's whole ticks (1 tick at 1-2 tiles, 2 at
3-8, 3 at 9-14, 4 at 15). The player's block animation goes out on the cast tick with the same delay. Sounds are area
sounds of range 10. A ranged miss shows its 0; a magic splash shows nothing (1,355 of 1,528 recorded splashes with no other
spinolyp or king shot landing had no splat on their tick; we read the rest as other damage, such as Rex's melee). The Wiki agrees that the magic "takes the appearance of Water Strike".
- **Poison:** only the ranged attack poisons (Wiki: "Their ranged attack is poisonous"), starting at 6 - the engine's
poison severity 30 lands exactly there. The magic drains 1 prayer point on a damaging hit.
- **Recordings:** rsprox captures 1000243, 1000273, 1000371, 1000416, 1000433, 1000513, 1000564 (private, rev 227), 1856 and 1863
(rev 227), all Leagues V worlds, and 3433 (rev 235, a Grid Master world). None is a normal world, so they rank below the Wiki
(sources.md); the Wiki gives no timing or ids, and nothing it says disagrees. The two revisions agree on every figure above
except how heights are logged: rev 227 in quarters, rounded down (27 and 43 to 31), rev 235 as sent (110 and 172 to 124).
The table has the sent values divided by 4, which is what `sendProjectile` takes.
- **Range and time under:** they are recorded attacking from up to 15 tiles (15 here), and staying under for
35, 45 or 50 ticks by surfaced form (35 here for 5947, 45 for 5961, 50 for 5963: the exact peaks of 146/123/197
paired dive-to-emerge spans counted in recordings 1856, 1863 and 3433, with the odd span a tick or two either
side; the rest is time out of the recorder's view).
A player who fires a bow on the tick a Water Strike is cast shows both graphics, the arrow's launch in slot 1 (recording 1856,
tick 1595).
- **Magic defence:** the magic rolls ranged accuracy against Ranged defence (Mod
Ash; `accuracyDefenceType`), with magic damage and the Magic splash graphic - the
Kree'arra pattern. Prayer-wise it is Magic: Protect from Magic blocks it.
- **Prayer drain:** 1 point per damaging magic hit; a spectral spirit shield halves
it (coin flip, averaging Mod Ash's 50%).
- **Diving:** on unblocked damage taken (1/3) and after its own attacks (1/7) - both
ReasonPS estimates, still unmeasured - the spinolyp becomes its paired water form
(5947/5961/5963 to 5946/5948/5962) with no sequence on the dive or emerge tick in any
recording (2866 is its death animation, played only on death; 2864 never appears), stays
under for its form's 35/45/50 ticks wandering as water, and surfaces in place with a bare
transformation. Submerged water cannot be attacked
(Wiki: "You can't attack this npc."), cannot attack, and dying there is not
special-cased beyond the standard drops.
- **Spawns** for both forms already exist in `npc-spawns.json` in both lairs; the
cycle drives them whichever form is up, including spinolyps spawned as water, which
surface on the same cycle (the lair Area's process starts them; recordings 1856/1863/3433
show the same water-to-surfaced changes from spawn).

## Echo Dagannoth Kings

The Leagues VI Echo (Wiki: [Dagannoth Kings (Echo)](https://oldschool.runescape.wiki/w/Dagannoth_Kings_(Echo))),
in `Echo.DagannothKings.js` (the encounter) and `EchoFight.DagannothKings.js` (the fight), data in
`plugins/bosses/data/dagannoth-kings.json` `echo`. No Leagues VI recording of it is known; the
Leagues V Echo recordings [rsprox.net 89](https://rsprox.net/download/89) (37 Echo kills) and
[rsprox.net 86](https://rsprox.net/download/86) (rev 227) give the packet facts, and the Wiki's
Leagues VI page the rules. With twelve private captures (2000295, 2000306, 2000520 and others; rev
227, Leagues V) they hold 209 encounters and 155 kills; the counts below are over all of them unless
a recording is named. Where the two leagues differ (the Wiki's Leagues VI defence changes), the Wiki's
Echo profile applies (EchoBosses).

- **Entry:** a Leagues VI character holding the Fremennik echo orb picks Standard on the Kings'
  ladder and answers "Yes." to "Fight the Echo of the Dagannoth Kings?" (the prompt is ours); the
  orb is not consumed. The encounter is a private copy of the public lair.
- **Spawn:** the three normal kings at their public-lair tiles, dressed by EchoBosses. Thirteen water
  creatures (`dagannoth_water_creature_echo`, 14140, named "Spinolyp" in the cache) round the edge
  of the room, some submerged (`_echo_invis`, 14141); they only spit poison and can't be attacked
  (Wiki: "not attackable"). The room's own spinolyps (`dagannoth_water_creature_1x*`) are not there:
  13 creatures in 112 of 112 spawns as the player enters, and no spinolyp on any Echo tick of the
  fourteen recordings.
- **Stats** (the Wiki's Echo profiles, after its 23 April 2026 defence changes): 1,800 hitpoints
  shared, defence level 255 for all three. Defence bonuses: Prime +100 melee and magic, +10 ranged;
  Rex +100 melee and ranged, +10 magic; Supreme +10 melee, +100 magic, +150 ranged. Rex has 400
  attack and strength, Prime 400 magic, Supreme 550 ranged; attack speed 5.
- **Shared hitpoints:** damage to any king comes off all three; the boss bar (varbits 6099/6100)
  shows the pool and follows the king struck (varp 1683), and every king's headbar updates on the
  same tick, without a hitsplat on the two not struck. The Wiki: the kings share one pool of 1,800.
- **Attack cycle:** 5 ticks. Prime casts 4 ticks after the spawn and Supreme the tick after him (205
  of 205 encounters with attacks), Rex the tick after that (Supreme at Prime +1 in 7,863 of 7,892
  cycles, Rex at +2 in 6,519: the rest are Rex walking up). Rex stands for 5 ticks, then walks
  straight at the player, through Supreme, and swings on his first cycle tick once there (moving on
  tick 5 in 110 of 111 spawns with the player at the entry tile). A king who misses his tick waits
  for the next cycle (Wiki: Rex "delays himself to re-sync").
- **Leagues VI graphics:** the recordings are Leagues V's and show its `echo_` graphics. The cache
  has a Leagues VI version of each, with a new model and the same animation, and those are sent:
  `leagues_6_waterwave_travel` (3691) for 3168, `leagues_6_dagannoth_spine_spotanim_travel` (3690)
  for 3167, `leagues_6_dagannoth_whirlpool` (3693) for 3170, `leagues_6_failedspell_impact` (3692)
  for 3169. The prayer change's sphere is `leagues_6_gargboss_healing_sphere_large` (3651), the
  Leagues VI version of the normal sphere Leagues V sent (1441); that one is ours, as no Leagues VI
  recording shows which this fight sends. The poison, splash, shadow and splash-up graphics and the
  poison loc have no Leagues VI version and are as recorded. The ids below are the recordings'.
- **Shots:** Prime `echo_waterwave_travel` (3168), Supreme `echo_dagannoth_spine_spotanim_travel`
  (3167), both from the king's centre, start 10, end 46 + 5 a tile from his south-west tile (every
  shot recorded: 7,892 and 7,863). The look is decided as he attacks and sent then with the flight's
  delay: Prime's hit `echo_dagannoth_whirlpool` (3170) with sound 1072, his miss
  `echo_failedspell_impact` (3169, height 124) with 227; Supreme's hit sound 214 and no spotanim,
  his miss `failedspell_impact` (85, height 124) with 227. Launch sounds 213 (Prime) and 1624
  (Supreme) at the king. The hitsplat comes the flight's whole ticks after the cast (end / 30,
  rounded down: 303 of 303 clean Prime shots and 1,182 of 1,182 Supreme's whose landing ticks
  are unambiguous), and Rex's on the tick he swings (319 of 319 in 89). So from the entry tile
  Rex's splat shows first and Prime's and Supreme's land together the tick after.
- **Prayer flicking:** each king's hit is blocked by the protection prayer up on his own attack tick,
  not on the tick it lands: of the shots in 89 cast with the prayer up and landing with it down,
  Prime's were all blocked (20 of 20), Supreme's too (335 of 335), and Rex's melee lands on his
  attack tick (319 of 319 blocked). Magic, missiles and melee on three consecutive ticks block all
  three; the engine reads an NPC's hit the same way, and a scripted perfect flick (magic on the tick
  before and of Prime's attack, missiles on Supreme's, melee on Rex's) takes no damage from any
  king. The prayer has to be up on the tick a king's animation is sent, so the click goes in the
  tick before; the splats come later and can land together, so flicking to them, or reacting to the
  animation, is too late, in live as here.
- **Prayers:** Prime and Rex pray against all three styles (headicon 9 of `headicons_prayer`),
  Supreme none (209 of 209). Once 250 damage has been dealt since the last change, the prayers move
  on at the next Prime tick (980 of 980 rotations on Prime's tick): the open king prays again and a
  `gargboss_healing_sphere_large` (1441) goes from him to the king who loses his prayer; synths 619 and 10044, a camera shake of 2-5 on each axis, and a
  camera reset the tick after. The open king goes Supreme, Rex, Prime, round again (980 of 980); an
  encounter has 4-6 changes before the enrage (5 in 152 of 183). The count starts again at each
  change, and damage past the 250 doesn't carry over. Counting from the bar at the last change, every
  one of 968 rotations in eleven recordings comes within a cycle of the 250. Counted as fixed
  thresholds from 1,800 (250, 500, ...), 133 would come more than a cycle late. The damage counted is
  what the player's hits deal as they are rolled, so a rotation can come before the bar shows the
  full 250: the bar fell 200-400 between changes.
- **Volleys:** the tick after a rotation (980 of 980) the water creatures spit `echo_dagboss_poison_proj`
  (3034; start 0, end 110, angle 40): one glob at the player's tile (angle 50), the rest at random
  floor tiles, each from a random creature. A `gargboss_debris_shadow_90_small` (2380) marks each
  tile, a submerged creature surfaces (`watersplash` 68 and sound 1070), each one firing plays 2868
  with sound 898. Globs a volley in 89: 12-28 the first time (mean 20), 4-26 after (mean 13); a few
  volleys elsewhere go outside those (3-31).
- **Poison:** lands 4 ticks after the spit (2,143 of 2,143) as `echo_boss_dagboss_poison` (55813) with
  `echo_dagboss_poison_splash` (3035), and stays until the kings die. Standing on it: 6-7 a tick
  (Wiki), a poison splat, and poisoned from 2 (Wiki). Recorded in Leagues V: a splat on 464 of 662
  ticks stood on it, 4-7 in most. The floor is no one's attack: a ring of recoil and Vengeance don't
  answer it (Wiki: Vengeance is "not activated on poison" hits), and the player doesn't retaliate.
- **Enrage** at 350 hitpoints (Wiki; recorded at 236-350, at once, whatever the tick): all three drop
  their prayers, two spheres go from the open king to the two who prayed, and the shake. The poison
  follows the Wiki's mechanics section: at 350 it "will start to fall every 4th tick right after the
  melee hit", so the creatures spit the tick after Rex's next blow, then every 4th tick. The Wiki wins
  over the captures on gameplay, and it describes Leagues VI while the recordings are Leagues V's.
  Its strategy section ("Acid is only ever thrown during Prime's attack") contradicts that line; the
  mechanics line is the one followed. See [Recorded difference](#recorded-difference).
- **Death:** the king struck dies of the hit; the poison clears on that tick (155 of 155; live puts an
  invisible loc over each tile, here the poison loc is removed), and the other two are out of
  hitpoints on the same tick (155 of 155). The struck king and Prime fall the tick after and are gone
  3 ticks after the blow; Supreme falls at once and is gone after 2 unless he was the one struck. So
  with Rex struck last, Prime goes with him and Supreme a tick before (63 of 102; Rex goes later when he
  was walking, 24 of 102). With Prime struck, Rex and Supreme go together a tick before him (13 of 15).
  With Supreme struck, all three go together when Rex stands still. Each king a player damaged drops its own table
  (no undamaged king dropped, 155 of 155; Wiki: the player must deal at least 1 damage to each king
  for its loot). The credit lasts the whole encounter: as the pool runs out, each king the player
  damaged credits them afresh, so a king struck only in an early window still drops. The encounter
  completes once, with the kill count, 3 ticks after the pool runs out (105 of 155; 2-5 in all).
- **Respawn:** while the player stays in the room, the kings come back 50 ticks after the kill
  (99 of 99 kills where the player stayed; 50-52 ticks in 97). They return to none of the 100 kills
  after which the player left first. A new encounter
  begins as the first did, Prime casting 4 ticks after the kings appear (98 of 99), except that Rex
  walks up at once (97 of 99); the water creatures stay as they were. Here each comes back as a
  new orb encounter (its own kill count and loot), only while the player still holds the orb.
- **Leaving:** walking out, teleporting, logging out, dying or a shutdown ends the encounter: the
  fight stops, the poison goes and the orb's claim is released; a player who logs out inside comes
  back outside the Kings' ladder.

### Recorded difference

The enraged poison's timing in the Leagues V recordings, which this implementation does not follow
(see Enrage above): the first volley comes the tick after the bar reaches 350 or less (183 of 183
enrages), then one every 5-tick cycle on Supreme's tick, the tick after Prime's cast and before Rex's
blow (1,303 of 1,382 enraged volleys; the rest are Rex walking up). In rsprox 89 the first enrage
reaches 350 on tick 4957: volleys on 4958, 4962, 4967, 4972, 4977, 4982, 4987, 4992, 4997, with Prime
casting on 4961, 4966, 4971 ... and Rex swinging on 4963, 4968, 4973 .... The second (5305) has the
same shape: volleys on 5307, 5312, 5317 ..., Prime on 5306, 5311 ..., Rex on 5308, 5313 .... No Leagues VI
recording of the Echo is known.

### Loot, simulated against the recordings

`server/tests/echo-dagannoth-kings-drops.test.cjs` kills seeded Echo encounters through the real
path (all plugins, a Demonic Pacts character, EchoBosses' dressing, the engine's death event, the
encounter's completion). A longer run of the same harness, 2,000 kills each at relic tiers 0, 1 and 4,
against the 155 recorded kills (440 king piles; 421 placed at a king):

| | Recorded (Leagues V) | Tier 0 | Tier 1 (2x) | Tier 4 (5x) |
| --- | --- | --- | --- | --- |
| Piles per kill | 3 in 138 of 155 (fewer: kings not damaged) | 3 | 3 | 3 |
| Bones and hide | every pile | every pile | every pile | every pile |
| Rares a pile (the ten boosted items and the armour) | 1 in 4-5 (95% CI 1/3-1/8 per king) | 1 in 17-29 | 1 in 13-14 | 1 in 6.5-6.7 |
| Main roll, chi-square per king (Prime, Supreme, Rex) | | p 0.29, 0.005, 0.01 | p 0.25, 0.12, 0.07 | p 0.77, 0.66, 0.47 |
| Hard clue a pile | 6 in 440 (as scroll boxes) | clue scroll 1 in 37 | scroll box 1 in 43 | scroll box 1 in 39 |
| Ensouled dagannoth head a pile | 17 in 440 | 1 in 19 | 1 in 22 | 1 in 21 |
| Echo unique a kill | Leagues V's (Amulet of the monarchs, Emperor ring): 10 in 155 | V's helm 1 in 22 | 1 in 30 | 1 in 19 |

The recorded player's loot fits the 5x boost (relic tier 4 or more); no relic or 2x fits worse. Two
items stand out at 5x: Dragon axe (28 in 421 king piles, about 1 in 15) and Archer helm (12 in 139 of
Supreme's, about 1 in 12) drop about twice as often as the tables give (1 in 29-31). Four talismans
(body, fire, air, mind; one each) appear that the tables never drop. The tables are the generated
`npc-drops.json`; neither difference is changed here. V's helm follows the Wiki's 1/25, doubled until
the first one, and is guaranteed by the 50th.

Ours:
- Prime and Supreme reach across the whole room (Wiki: aggressive wherever the player stands; casts
  recorded from 13 tiles); none of the kings is ever tolerant.
- The volley sizes are drawn evenly from 89's ranges, and the creature for each glob at random; the
  creatures wander 2 tiles from their homes and never attack or take damage.
- A respawned encounter needs the orb still in the inventory, and counts and rolls as its own kill.

Known client issue: the web client draws the landing shadow (`gargboss_debris_shadow_90_small`,
2380) as a solid black square for its 3 ticks, where live shows a ground shadow; the server sends it
as live does. It is a client rendering fix of its own.

## Combat Achievements (cache names, rev 241)

- "Dagannoth Prime/Rex/Supreme Champion" (Medium): 10 kills. "... Adept" (Hard):
25 kills. (Already in the Combat Achievements plugin with kill counting.)
- "Rapid Succession" (Elite): all three within 9 seconds (already implemented;
captured firing in 89).
- "Toppling the Diarchy" (Elite): Rex + one other same tick (already implemented).
- Echo kills finish both. Only kings the player damaged count, however early in the encounter
  (Leagues V, rsprox 227): both came on the first kill with all three hurt in 89 (tick 5351), 910295
  (17779) and 910414 (3771), and neither in the eleven kills of 910469, where Prime was never hurt.
  In 910477, kill 12 gave Rapid Succession alone (each king went on a tick of its own), kill 13 no
  Toppling (Prime went with Rex, unhurt) and kill 14 gave it (both hurt).
- An Echo kill finishes "A Frozen King" when Rex is struck last while held in place (910520 tick 17425).
- "Death to the Seer/Archer/Warrior King" (Elite): kill while under attack by the
other two; "A Frozen King" (Medium) and "From One King to Another" (Elite). All of the
fight tasks are in `combatachievements/tasks/DagannothKings.CombatAchievements.js`.

## Not built

- Rented private instances (ladder Private option).
- Slayer-task-only *attacks* inside the lairs (the task lair gate is the enforced
part; task checks per swing are not modelled - as with the Kraken's task rule).
- Supreme's facing-based cone (radius used instead) and the exact per-cast
projectile ends (they vary with distance as captured; the fitted delays reproduce
the typical landings).
- Wind... elemental weaknesses (Wiki: 35% earth on each king) - no engine support,
as everywhere else.
- The Slayer-lair crack Peek and noted-bones handling for the elite Fremennik diary.
