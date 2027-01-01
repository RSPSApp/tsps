# Vardorvis

Vardorvis after Desert Treasure II (https://oldschool.runescape.wiki/w/Vardorvis), solo, normal and awakened, built from rsprox captures (https://rsprox.net/database), the OSRS Wiki and the cache. It is one plugin, `server/plugins/bosses/Vardorvis.plugin.js`, with one unit per part in `server/plugins/bosses/vardorvis/` and its data in `plugins/bosses/data/vardorvis.json`. The quest's own fight (NPC 12224) stays in `DesertTreasureII.Quest.js`.

Captures:

- 3285 (rev 234): 16 normal kills and an awakened attempt.
- 3344 (rev 235): about 73 normal and 33 awakened kills, most too quick for his specials.
- 1156 (rev 237, Leagues VI): 21 normal kills, an awakened death and an awakened kill, with the Combat Achievement failure lines and precise timing.
- 1703 (rev 226, a normal world): the quest's fight (12224, `DesertTreasureII.Quest.js`), 213 ticks of unboosted damage. Its specials follow the same clock and show the dash cadence best.
- Main-game recordings of our own (not public: they carry account details): safe spots, dart trails, pathing and sounds. Cited below as "a live recording" or "a main-game recording".
- 1754: the Executioner's axe head's inspect text. 1827 and 3168: the vault statue's post-quest text.

3285 and 3344 were recorded on Grid Master event worlds and 1156 on Leagues, where the player's damage is boosted, so those kills are short. The boss's own packets look like the main game's, but treat the frequencies below with that in mind.

## Layout

| File | What it owns |
| --- | --- |
| `Common.Vardorvis.js` | The data, the saved attributes, the hit helpers (styled strikes through prayer, typeless damage, lifesteal). |
| `Site.Vardorvis.js` | The ritual site: the instance, the way in (and the awakener's orb), the way out, logging out inside, the grave. |
| `Fight.Vardorvis.js` | A fight: his spawn, the first hit, the attack clock, the axe timer, stat scaling, the HUD, the kill and respawn. |
| `Barrier.Vardorvis.js` | The tendril barrier round the arena. |
| `Axes.Vardorvis.js` | The Large Tendrils, their axes and the bleed their cuts start. |
| `Head.Vardorvis.js` | The head gaze and the prayer lock it leaves. |
| `Dash.Vardorvis.js` | The darting spikes. |
| `Strangle.Vardorvis.js` | The strangle and its spore overlay. |
| `CombatAchievements.Vardorvis.js` | His kill count and the tasks judged at the kill. |
| `Commands.Vardorvis.js` | `::vardorvishp <hp>` and `::vardorvisforce <axes\|head\|dash\|strangle>` for testing. |

## The way in

The rocks at 1118,3428 are loc 49495, a multiloc on varbit 15125 `dt2_stranglewood`. From 37 they show Climb-over (48740). Live sends 56 once the quest is done, and the quest plugin now does too, so the rocks open as soon as Desert Treasure II is complete (Wiki: the post-quest fight is available after the quest).

- Carrying an awakener's orb (28334): "Consume the awakener's orb to awaken Vardorvis?" with Yes./No. Yes uses up the orb and makes this fight the awakened one.
- Then, as captured:
  - Tick 0: "You enter the ritual site." over the fade out (script 948 on overlay 174), without a continue.
  - +1: the minimap off.
  - +2: the move in to 1119,3428. Vardorvis appears on 1128,3417 facing north-west with his rise (10345), and the rocks behind become `vardorvis_exit` (47603, Leave).
  - With him, an axe prop (`vardorvis_axe_static`, 12229) appears on 1119,3414 facing south. It plays 10335 eight ticks after he rises and goes two ticks after the first hit (every capture).
  - +4: the fade back in, with the message again (to continue).
  - +6: the fade overlay closes.
- The instance copies 5x5 chunks from chunk 139,425 (the same area the quest uses).

The way out (Leave on the rocks, or a Tendril's Quick-escape while the rocks are sealed: Wiki) clears the boss HUD at once and runs the same fade without a message, back to 1117,3428, unless the player has left another way before it. A teleport, a death or a logout ends the instance. A player saved inside logs in outside the rocks, and a death's grave goes there too, 75% off its fee until 5 kills (Wiki). Awakened kills don't count towards the 5; the quest's does, and a death in the quest's fight has the discount. In rsprox 1156 (Leagues VI) a death after 7 kills pays 21,500 (t27066), a League account's half of 43,000, so no discount.

## The fight

All ticks below count from the first hit to land on him (a miss counts too).

| Tick | What |
| --- | --- |
| 0 | The barrier rises, the rocks are sealed (`vardorvis_exit_noop`), the fight timer starts, and he runs at the player (2 tiles a tick). |
| 1, 6, 11, ... | His attack slots, every 5 ticks. |
| 30 | The first dash at an attack slot from here (awakened: 25), then every 30 (25) from the last dash's first dart. |
| 14 | The first axe set (awakened: 9), then every 13 ticks (8 once he's at or below a third of his hitpoints, and always when awakened). |

He isn't aggressive. The HUD comes up a tick after he appears.

- **Slash** (10340): 32 to 43 as his hitpoints fall (46 to 61 awakened, Wiki), landing a tick later. Protect from Melee lets a quarter through (Wiki). He heals half of every slash, with heal hitsplat 6 (captured).
- **Stats:** Strength rises from 270 to 360 and Defence falls from 215 to 145 in step with his hitpoints (awakened: 391 to 522 and 268 to 181, Wiki).
- **Specials** start below 570 hitpoints (1,140 awakened).

### The barrier

The 13x13 arena's edge (1123 to 1135, 3412 to 3424, 48 tiles) rises from the south-east corner, both ways round, 2 client cycles a tile: spotanims 2516 short, 2517 medium, 2518 tall.

- Each tile blocks at once (`invisible_type8_blocking`). The Tendril loc (47599 to 47601) stands there one tick later, or two for tiles whose spike is delayed 30 or more cycles.
- Each side is the same 13 tendrils: short, tall, short, medium, short, tall, short, tall, short, medium, short, tall, short.
- Sounds 7088 and 3906.
- A tick after the kill's rocks open, every tile becomes `invisible_type8_nonblocking` with the matching fall spotanim (2513 to 2515) and sound 7155.

### The pillars

Eight solid pillars stand on the floor's outer ring, two a side: 1124,3416 and 1124,3420, 1127,3413 and 1131,3413, 1127,3423 and 1131,3423, 1134,3416 and 1134,3420 (map collision). His darts never land on one and never crack one: none of the captured darts does, and where the usual landing would overlap one he takes another spot (1156 [26729]).

### Music

"Strangled" (764) as the player is moved in, "Blood Rush" (761) from the first hit to land on him, and 764 again with the kill, ahead of any task's jingle (3285, 3344, 1156; the quest's fight starts 761 too, 1703 t3542). Leaving by the rocks plays 764 (ours). On Single or Shuffle the player's own song goes on, as it does in the other fights here; every captured fight is in Area mode.

### The quest's thresholds

Desert Treasure II's Vardorvis (500 hitpoints) meets the dart, axe and special thresholds at the same share of his hitpoints as the normal boss (700): one dart above about 71%, heads and the strangle below about 81% (rsprox 1703: single darts at 89% and 75%, two at 67%; two axes a set from 94%; first head at 73%).

### Sounds

His area sounds of the dash and eruption (7154, 7109) carry 10 tiles, his hurt sound (7139) 9 (1156, 1703, 3285, 3344). The hurt sound plays where he stands when he takes damage, once a tick; live plays it on about four in five such ticks, so the exact trigger is an **estimate**.

### Chasing

He routefinds (`combat:smart-pathing`; Wiki, Vardorvis/Strategies), walking 1 tile a tick or running 2 by distance. The fight re-takes its target each tick: the engine drops an NPC's target on the tick it is placed, as after every dash, and he stood where he landed until hit. Live goes straight towards the player and does not line up his south-west tile with them: on captured chase steps (3285, 1156, 1703 and a live recording) the route finder takes 140 of 145, the naive chase 111.

### Swinging axes

How many Large Tendrils (12225) rise (Wiki):

| Hitpoints | Normal | Awakened |
| --- | --- | --- |
| Above 690 (awakened: 1,380) | 1 | 2 |
| From 231 (awakened: 1,000) | 2, sometimes 3 | 3 |
| Below that | 3 | 4 |

The chance of the extra axe is 0.6, from the captured sets. Awakened, the Wiki's 462 is not what is captured (1156, 3285, 3344): all 8 sets from 738 to 1,268 hitpoints had three tendrils, and 22 of 23 at 966 or less had four, the other being that one at 738. No set above 1,380 is captured. The 1,000 is an **estimate**.

- They rise on the arena's eight edge quadrants (3x3, south-west tiles in the data), facing the centre, with anim 10364 and sound 7078. A tick later they wind up (10365).
- Three ticks after rising they go, and each throws its axe:
  - The axe (12227, 3x3, anim 10366) appears two tiles in from its tendril.
  - An axe stub (12229, 10336) plays on the tendril's spot for a tick.
  - On that tick it stays on its tile and only glides one tile on the client; then it moves 2, 2, 2 and 1 tiles a tick (`exact_move`) and is gone the tick after its last step (1125, 1127, 1129, 1131, 1132 from the west).
- **When an axe hits** (fitted to a main-game recording of safe-spot tests and to 3285 and 1156): the cut's tile runs behind the drawn axe. On the tick it is thrown it is 1 tile out from its tendril's spot, then 2, 4, 6, 8 and 9 (from the west: x 1124, 1125, 1127, 1129, 1131, 1132, each 3x3). It reads the player's tile before they move that tick, once per axe. So the tendril's own spot and the edge in front of it are not safe, and stepping off on the throw tick is too late. Up to 35 (96 awakened, Wiki), half through Protect from Melee. Awakened, each tendril also cuts whoever stands on its axe's first tile (one in from its spot) as it rises, without bleed (Wiki; 1156, one cut there beside a slanting tendril's spot).
- **The bleed** is the shared one (`docs/bleed.md`) at 3 a hit (5 awakened, 2 in Desert Treasure II's fight: Wiki, rsprox 1703), its damage counted against the fight. A cut while it runs starts nothing new (rsprox 1156, 3285). Every cut plays sound 7083, after the bleed's own 7081 when it starts one (rsprox 3285, 1703, 1156). It carries on after leaving the arena (Wiki), and his death and the bleed cures end it.

### The head gaze

With one of his slashes a head (12226) rises on a tile within 3 of him, clear of him and the player, and faces the player.

- It plays scream spotanim 2550 and sound 3539 (a magic head: 277), with the message "<col=ff289d>Vardorvis' head gazes upon you...</col>".
- Projectile 2521: start 15, end 90, angle 8, heights 124 to 96. The impact spotanim 2552 goes on the player at once (slot 2, delay 90, height 124).
- Three ticks later the head goes and the projectile lands with sound 4015, blocked or not. Unless the player has Protect from Missiles on as it lands (or he's dead), their protection prayers switch off with "<col=ff3045>You've been injured and can't use protection prayers!</col>" (coloured from rev 237, 1156; plain in 1703 and 3285) and 10 Prayer drains (Wiki).
- The prayer is read in the player's turn on the landing tick, after their clicks. Live players flick: Protect from Missiles on for the landing tick only, and no lock (1156 and 3285, every such landing). His fight runs on a task, before the players' clicks, so it waits for their turn (`onPlayerProcess`). His slash and the axes are read the same way, by the engine, on their attack tick (Wiki, Prayer flicking).
- For 3 ticks (Wiki) turning a protection prayer back on is refused: "You've been injured and can't use that prayer!".
- Awakened, it can be magic instead (2520, scream 2549, impact 2551; Protect from Magic). Below half his hitpoints two come, one of each, a tick apart in either order. Both are captured (recording 3285's awakened attempt).

### The darting spikes

In place of an attack he darts, one dart a tick: one above 500 hitpoints, two above 130, three below (Wiki). Awakened, the thresholds are 1,000 and 260: 1156's awakened kill darts once at about 1,078 hitpoints and twice at about 742 and 420.

He darts at any hitpoints, not only below 570: 1703 darts at tick 31 with 89% of his hitpoints. It comes at the first attack slot 30 ticks into the fight, then 30 ticks after the last dash started (1703: 31, 62, 93, 125, 157, 189; every 1156 normal kill darts at 31, or 36 when a strangle holds slot 31). Awakened it is 25 (1156: 26, 52, 77).

- Each dart lands him beside the player, on the opposite side where the floor allows, gliding there with his dash (10341). A dart that changes sides plays area sound 7154 on the player's tile; a dart in place and the catch-up dash are silent (1703 t3748, 1156 t27305, t27774). The first lands north or south of the player: across from him when he stands north or south, either from east or west (22 of the 25 first darts in 1156 and 3285).
- Each dart cracks a fixed trail (warning spotanim 2510; Wiki: "The layout of the cracks are always consistent"). The tiles, from the player's tile, depend only on the side he starts on and the side he lands on (`TRAILS` in Dash.Vardorvis.js; a live recording of the safespots and dash patterns, 1156, 3285 and 1703). North and south win over east and west: from the north-east to the east he cracks as from the north. `node scripts/rsprox-vardorvis.mjs <transcript> --check` scores a transcript.
  - Straight across: 5 rows through the player from his start side, sideways +1, -1, 0, +1, -1 (east or north +), at delays 3, 3, 6, 9, 12 cycles.
  - From the east to the north or south, and from the north or south to the west: one crack just outside his start at 3, then a column of 3 at 6, 6 and 9.
  - The other corners slant. S>E, W>N, W>S, O>N and O>E (O: over the player) were seen only in part or once; the rest of each is mirrored from its counterpart. **Estimate.**
  - A later dart does not crack a tile an earlier dart of the dash cracked, which is why the crack under the player mostly comes with the first dart only.
  - Later straight darts add cracks in the three middle rows, up to two tiles off the middle line, at that row's delay: one on about a third of second darts, usually one (up to three) on a third dart. Counts and tiles are an **estimate**.
  - 49 of 51 captured first darts match exactly.
  - A third dart (below 130 hitpoints, 260 awakened) follows the same rules, not random spots as the Wiki has it: all 9 captured ones hold every uncracked tile of their trail.
  - Left out: from far off (the player ran) live sometimes draws a 7-row trail; 5 rows here.
- **The special does not wait for reach**: at its slot he darts wherever the player is.
- **Catching up**: when a slash falls due with the player more than a tile off, he sometimes dashes across to them without cracks and slashes the next tick; other times he runs over. 6 of 22 captured did; what decides is not known, so the chance (0.27) is an **estimate**.
- **Which side**: the wanted one, else one of the two beside it (picked at random, only that one), else the opposite one; the next dart wants the far side from where this one landed. He never lands on a pillar.
- **Not crossing**: when the side he lands on is the one he is already on (the walls and pillars leave nothing else, as at an edge between two pillars), the first dart leaves one crack on the tile beside the player towards him, at delay 0, and the later darts none (captured in the main game at all four edges, 8 dashes). An edge tile with a free side along it still gets a normal trail.
- Three ticks later those tiles erupt (2512, sound 7145, area sound 7109 at delay 30). A player on one takes up to 25 (40 awakened, Wiki) and he heals half.
- He slashes the tick after his last dart.

### The strangle

- He rears up (10342, sound 565). Two ticks later he holds the player (10343, sound 7099) with "<col=ff3045>Vardorvis entangles you in some tendrils!</col>".
- The player is rooted with spore spotanims (2523, then 2524 per click) and plays 10166 each tick. Overlay 833 opens on 161:1 and script 1816 runs with the spore count.
- Varp 3942 (varbits `vardorvis_qte_1..6`) holds the standing spores. Spore N is component 12 − N.
- Clearing them all ends it at once ("<col=229628>You manage to escape from the tendrils.</col>", a filterable message of type 105 in 3285 and 1156).
- Otherwise, 5 ticks after the overlay opens (3 awakened, Wiki) the tendrils tighten: "<col=ff3045>The tendrils tighten around you, damaging you in the process!</col>", with block anim 424 and heavy damage (Wiki: about 25, 40 awakened; rolled from 60% of that to all of it).
- Either way script 1823 runs, he lets go (10344, sound 2414) and the overlay closes a tick later.
- A kill's first strangle has 4 spores, each one after that one more, up to 6 (Wiki). Attack slots that fall during it are skipped.

### Which special when (inferred)

The timings of each attack are captured. The choice between them isn't, and is fitted to recording 3285's 16 kills and 1156's 21:

- **Strangle** (chance 0.25 each time, about 44% an axe cycle; never twice in a row; below 570):
  - When an axe set falls due, the strangle may take its place, at his next attack slot.
  - At an attack slot with the axes due within 3 ticks, it may come there and then.
  - Either way the axes follow 3 ticks after he lets go (1156: all seven escapes; from the strangle's start that is 8 or 9 ticks, as in 3285).
- **Head gaze** (below 570): from 5 ticks after an axe set (2 awakened, or after a set that followed a strangle), each slash has a 0.6 chance to bring it, until the next set rises; a set it misses has none. 1156: after the axes at 14 it came at 21 in 8 kills and at 26 in 5, and kill 1's set at 27 had none.
- **Dash:** see the darting spikes; it isn't held back for a head.

All four 3285 kills that lived 31 ticks had: strangle at tick 16, axes at 24, head at 26, dash at 31. 1156 shows that sequence five times. The model can reproduce it, but only when its rolls land that way; it isn't forced.

Not explained yet: 1703's last dash comes 17 ticks after the one before it (at about 9% of his hitpoints, one dart), and 1156's tenth kill has a one-dart dash 7 ticks after its first. One awakened head came on the same tick as its axes (1156, tick 67).

### The kill

**Floor items.** Whatever lands on the room's floor, tradeable or not, a scroll box and what the player drops by hand included, lasts 18,000 ticks (rsprox 235/03344, 234/03285), through the room's `groundItemDespawnDelay`. The usual 200 or 300 ticks apply everywhere else, and a pile that is moved out of the room takes them there, its age starting again.

- Death anim 10346 (npc-combat-defs).
- Four ticks later:
  - The kill count: "Your Vardorvis kill count is: N." through Combat Achievements (varp 3970), or awakened "Your Vardorvis (Awakened) kill count is: N." (varp 3971).
  - "Fight duration: m:ss" against the personal best, timed from the first hit; m:ss.cc for both when the player has precise timing on (`option_precise_timing`, 1156: "0:35.40").
  - Then the Combat Achievement tasks.
  - The loot on his tile (NpcDrops) and the rocks open.
- A tick later the barrier falls.
- At twelve the HUD clears. At nineteen he rises again on his spot (normal: an awakened fight is one kill).

## The scoreboard

The Ancient Tablet by the rocks (`vardorvis_scoreboard` 49476 at 1116,3426) shows by varbit
`dt2_scoreboards` (DesertTreasureScoreboards.plugin.js sets 1 after the quest):
`vardorvis_scoreboard_vis` (47597) with Read, or at 2 `vardorvis_scoreboard_vis_awakened` (47598)
with Read and Read (Awakened). Both open interface `vardorvis_scoreboard` (832): the reader's kill
count, deaths and best time, then the world's (Wiki, Ancient Tablet (Vardorvis), which gives the
normal and awakened figures separately; the labels and "Vardorvis Statistics" title are the cache's).
Read shows the normal fight, Read (Awakened) the awakened one, titled "Vardorvis (Awakened)
Statistics" (the Wiki's awakened screenshot hasn't been checked for it). The kill counts and best
times are the kill messages' own; a death in the ritual site while his fight is on counts for that
fight (as the Leviathan's), heard through onPlayerDefeated, which every death reaches. The world's numbers are kept in
`data/saves/vardorvis-scoreboard.json`. Like the other DT2 boards it reads only after Desert
Treasure II, and a click that kept the map loc's null name still reads (Site.Leviathan.js). Nothing
sets `dt2_scoreboards` to 2 yet (all four awakened bosses killed), so Read (Awakened) only shows once
that is added. No recording opens the tablet (rsprox 235/03344 clicks it and walks on). It writes as
the other DT2 boards do (docs/leviathan-normal-evidence.md): the server's own counts read
"N (recorded)" and a missing time "No recorded best"; times are m:ss.cc as the Araxxor recording.

## Combat Achievements

Vardorvis is counted by event (`data/monsters.json` countedByEvent), so the kill-count message comes before the tasks, as live sends it.

- `CombatAchievements.Vardorvis.js` judges the three speed tasks (under 1:15, 1:05, 0:55, off a slayer task), Vardorvis Sleeper (an awakened kill), Perfect Vardorvis (five perfect kills in one visit) and Axe Enthusiast (three minutes of the enrage without leaving the middle 5x5).
- Failures go through `combat-achievements:failed`, once a kill, as the player's settings allow (1156):
  - "You have failed Perfect Vardorvis: You took damage from Vardorvis." at the first damage that spoils the kill (awakened too).
  - "You have failed Axe Enthusiast: You left the inner 25 tiles." the first time the player leaves the middle 5x5, at any point of the fight, awakened too (1156 fails it at about 44% of his hitpoints, before the enrage, and again in its awakened kill).
- Adept and Master finish from the count.
- **Budget Cutter** (`Budget.Vardorvis.js`): what the player wears and carries as he falls is worth
  2,000,000 or less, on a normal kill, on a slayer task or off. Food and potions count and a rune pouch's
  runes don't. Tradeable items count at their guide price, untradeable ones at their own value, and a Slayer helmet
  or an imbued item at what its parts are worth. Live says nothing when it's missed. All of that is the
  Wiki's (Budget Cutter, revision 15375744); no recording shows the task. Judging it as he falls is ours.
- "Kill Awakened Vardorvis." no longer reads as a plain kill-count task: "awakened" is now a condition word in `Data.CombatAchievements.js`, which also keeps the other DT2 bosses' Sleeper tasks from completing on a normal kill.

## Data fixes

- `npc-combat-defs.json` gets 12223 (attack 10340, block -1, death 10346, spawn 10345, `deathTicks` 4, `respawn` 0).
- `npc-spawns.json`:
  - The open-world post-quest Vardorvis (12223) becomes the statue the capture shows there, `vardorvis_base` (12427, direction north-west, no wander). Before, a live, fightable boss stood outside any instance.
  - A "Large Tendril" spawn at 1123,3417, a fight NPC taken from the Wiki's location list, is removed.

## Awakened

The awakened kill follows the same fight with the Wiki's awakened values, plus three rules:

- **Unique table:** the tradeable unique stage rolls at 3/136 instead of 1/136 (Wiki: "3/136 for awakened variant"). `Fight.Vardorvis.js` answers `npc-drops:chance` with a `tradeable_uniques` stage rule ×3; the rule matches an ordered stage by its key, not an item name.
- **Stat drains:** the awakened spawn is immune (`boss.setStatDrainImmune(awakened)`), as the Wiki says and as the Leviathan already does.
- **Slayer:** an awakened kill gives no task credit (Wiki, 3 August 2023 update: "Slayer tasks no longer apply to the Awakened version"). `slayer:target-eligible` answers false for the awakened fight, which also keeps its equipment task bonuses off.

The Ancient blood ornament kit (28336) drops when Vardorvis is defeated in the awakened encounter **last of the four** — the Wiki: all four bosses beaten awakened at least once, the kit awarded from the final one, and regained from any awakened kill if lost. Each boss's fight vouches through `npc-drops:quest-item` (`ForgottenFour.OrnamentKit`): the other three awakened counts held, this one awakened, no kit already in inventory or bank.

## Not in yet

- **Loot quantities:** the Wiki writes Vardorvis' standard drops as `quantity=130,195`, the normal amount and the perfect kill's. osrsreboxed-db's drop dumper drops the comma, so `npc-drops.json` holds 130195 coal. The same happens for the other three DT2 bosses. It needs fixing in the dumper (`_parse_quantity`), then a fresh dump.
- **Quick-escape:** has no capture. It takes the same way out as Leave.
- **The quest's fight** (`DesertTreasureII.Quest.js`) is still its own placeholder and doesn't follow this model; 1703 has the live fight to match it to.

## Testing

The agent MCP, with `::infhp`, `::quest desert_treasure_ii complete` and a whip:

1. Climb over the rocks: the fade, the minimap, the HUD (1683 12223, 6099/6100 700, 12401 1), the exit Leave.
2. Attack: the barrier (48 rise spotanims), slashes and lifesteal.
3. `::vardorvishp 400`, then `::vardorvisforce axes|head|dash|strangle`:
   - Axes: three axes cross, and the bleed starts.
   - Strangle: the overlay with varp 3942 = 15, then escape by clicking 833:11..8, or the tighten.
   - Dash: three darts west/east/west below 130, with the spikes.
   - Head: the lockout message.
4. The kill: the kill count, the time and the speed tasks in that order, the barrier's fall, the HUD clear at 12, the respawn at 19.
5. Awakened with an orb: 1400 hitpoints, two heads below half, axes up to 96, the awakened count and Vardorvis Sleeper.
6. Leave, a logout inside and a death inside: the grave appears at 1117,3428.
7. The tablet at 1116,3426 after the quest: Read opens 832; a kill and a death inside reach
   `data/saves/vardorvis-scoreboard.json`. `node --test tests/vardorvis-scoreboard.test.cjs`.

## Bots

`boss_fighter` with `boss: "vardorvis"` fights him by the facts in `Facts.Vardorvis.js` (`sdk.data.server.bossFight("Vardorvis")`):
Protect from Melee throughout, Protect from Missiles as the head's shot lands, off the cracks before they erupt, out of an axe's
lane from the tendril that is about to throw it (`sweeps`), and the spores of the strangle clicked away two a tick (`struggle`). It
gets there by the ring of shadows, which is also its way out while the rocks are sealed. The expert kit (scythe, Torva) kills him in 10 of 10
seeded fights, in 180 to 270 ticks; the average kit in about half, and the learner's is not enough for him.
