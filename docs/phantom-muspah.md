# Phantom Muspah

The Phantom Muspah (https://oldschool.runescape.wiki/w/Phantom_Muspah), solo, after Secrets of the
North. Built from rsprox captures (https://rsprox.net/database; Leagues V and Grid Master worlds,
see Sources), the OSRS Wiki
(`Phantom_Muspah`, `Phantom_Muspah/Strategies`, `Spike_(Phantom_Muspah)`, `Corruption_(status)`,
`Frozen_cache`) and the cache. It is one plugin, `server/plugins/bosses/PhantomMuspah.plugin.js`,
with one unit per part in `server/plugins/bosses/phantommuspah/` and its data in
`server/plugins/bosses/data/phantom-muspah.json`.

## Sources

The captures are recordings 1762, 1767, 1774 and 91 (Leagues V, rev 227) and 3282 and 3329 (Grid
Master, rev 234-235): about 160 kills. Every one of them is on a special world (Leagues V or
Grid Master), so they are corroboration only, not a main-game source. No normal-world recording
of the boss exists: the index (checked on 2026-12-19, including the imports from 920001 and 930001
on) has the Muspah's forms (12077-12082) only in these six recordings. Where the Wiki is silent,
the boss's side here (ids, animations, graphics, projectiles, sounds, varps, the order and timing
of everything it does) follows what these special-world recordings show, and a normal-world
recording should replace them when one appears. Every "capture", "captures" and "captured"
below means these Leagues V and Grid Master recordings, except recording 1694 (rev 226), a normal-world
Secrets of the North playthrough used for the quest's version of the fight. Anything that
depends on how hard the player hits (how long a form lasts, how often a special fires before the
next one) is skewed by the relics and taken from the Wiki instead. Where a value below is
neither in these recordings nor in the Wiki it is marked **estimate**.

## Layout

| File | What it owns |
| --- | --- |
| `Common.PhantomMuspah.js` | The data, tick helpers, graphics, sounds, the overlay script. |
| `Lair.PhantomMuspah.js` | The way in (Ghorrock Dungeon's crevice), the instance, the way out, logging out and dying inside. |
| `Fight.PhantomMuspah.js` | One fight: spawn, forms, form switches, specials' timing, the shield skip, the HUD, the kill. |
| `Attacks.PhantomMuspah.js` | Its ranged, magic and melee attacks, rolled as they land. |
| `Spikes.PhantomMuspah.js` | Spikes: the waves, the knock-back, homing spikes, the spikes spreading after the shield. |
| `Clouds.PhantomMuspah.js` | The teleport special and its lightning clouds. |
| `Shield.PhantomMuspah.js` | The shockwave, the prayer shield and Soul Split. |
| `Corruption.PhantomMuspah.js` | The corruption status its magic attack and shockwave inflict. |
| `Hits.PhantomMuspah.js` | Styled hits through prayer, typeless damage, map animations, projectiles. |
| `CombatAchievements.PhantomMuspah.js` | Its own Combat Achievements. |
| `Loot.PhantomMuspah.js` | Kill count, fight duration, Charged ice, the Venator shard rule, the frozen cache. |
| `StrangeCreature.PhantomMuspah.js` | Secrets of the North's Strange Creature: this fight with the creature's numbers. |
| `Commands.PhantomMuspah.js` | Developer commands for testing. |

## The way in and out

| Step | What happens | Source |
| --- | --- | --- |
| Crevice `ghorrock_dungeon_cave_entry` (46597, Enter) at (2908, 10316) | Needs Secrets of the North complete (before that, the quest's own crevice handling runs). Face west; "You enter the icy cavern." in a box with `fade_overlay` [0, 200, 0, 0, 50]; minimap off a tick later; two ticks in, the move into a copy of the lair at (2859, 4259) facing west, the area's music, then the fade back in ([0, 0, 0, 255, 50]) with the box again. | Leagues V/Grid Master capture (174 attempts) |
| The instance | All 8x8 chunks of the lair's map square (2816-2879, 4224-4287), planes 0 and 1, unturned. | Leagues V/Grid Master capture (`build_area`) |
| Escape crevice `sotn_muspah_escape` (46599) | Placed at (2860, 4258), shape 10, rotation 0, when the boss spawns. Escape takes the player back to (2909, 10317) behind the same fade ("You leave the icy cavern."); Quick-escape at once. | Leagues V/Grid Master capture (the loc); ours (the trip out and its message: one Leagues V/Grid Master capture, no response recorded) |
| Logging out, teleporting, dying | Ends the instance. A player saved inside logs back in by the crevice. A death is a normal death; the grave appears outside the lair (Wiki), and what lay on the lair's floor at the player's last hitpoint, dropped or loot, is carried out to the crevice with it. Loot that had not fallen by then is lost with the lair: [a death with the boss](npc-drops.md#a-death-with-the-boss). For a player who leaves alive before it falls, or within 5 ticks of it, it lies by the crevice: [leaving a private room](npc-drops.md#leaving-a-private-room). | Wiki (the grave); ours (the floor and the loot) |

Sergeant Raymond stands at (2910, 10315, 0) facing north. The cache spawns his base form
(11970) and shows Sergeant Raymond (12071) at Secrets of the North stage 90. The first
Enter plays his eleven-line warning outside the lair, using the
[Wiki transcript](https://oldschool.runescape.wiki/w/Special:PermanentLink/15070290).
The NPC and player chat heads use interfaces 231 and 217, with the captured expressions and
dialogue history (type 114). The last player line sets `muspah_intro` (14748) before it
appears. Raymond can also be spoken to directly.

Later Enters ask "Are you sure you wish to enter?" with "Yes.", "Yes, and don't ask again."
and "No." in that order. The second option sets `muspah_warning` (14751) before "You enter
the icy cavern." (type 115) and the existing travel sequence. Subsequent Enters go straight in.
Both flags persist across logout. The active cache places them at bits 2 and 5 of
`sotn_secondary` (3743).

This is visible, special-world and corroboration only, in [227/91](https://rsprox.net/download/91) (Leagues V, ticks 8074,
8082–8096, 8098–8104) and [234/3282](https://rsprox.net/download/3282) (Grid Master,
ticks 5325, 5358–5372, 5373–5381, and 5517–5522 for direct entry). In
[227/1762](https://rsprox.net/download/1762) (Leagues V), both flags were already set
at login and 57 crevice clicks produced no confirmation prompt.

## The boss

Five forms, all size 5, 850 hitpoints, combat 741. Stats come from the cache and
`monsters-complete.json`; max hits from the Wiki infobox.

| Form | Id | Attacks | Speed | Max hits |
| --- | --- | --- | --- | --- |
| Ranged | 12077 (`muspah`) | Ranged, magic (about 1 in 5) | 6 | 61 ranged, 72 magic |
| Melee | 12078 (`muspah_melee`) | Stab | 5 | 34, more the longer it stands still |
| Teleporting | 12082 (`muspah_teleport`) | Lightning clouds | - | 20 |
| Shielded | 12079 (`muspah_soulsplit`) | Ranged, magic (1 in 5), Soul Split | 5 | 72 ranged, 79 magic, 80 shockwave |
| Post-shield | 12080 (`muspah_final`) | Ranged, magic (1 in 5) | 5 | 72 ranged, 79 magic |

Attack speeds are the Wiki's, and match the captures (ranged form 6 ticks, the rest 5). The magic
share is captured: 26 of 119 attacks in ranged form, 92 of 489 shielded, 32 of 167 after the
shield, with no fixed pattern.

The attackable forms (12077-12080) can be frozen, for 66% of the spell's base duration (Wiki: 33%
freeze resistance); the teleporting form can't be attacked.

| Attack | What happens | Source |
| --- | --- | --- |
| Ranged | Seq 9922; projectile 2329 (start 26, end 60, angle 5, progress 244, heights 32 to 25); sounds 6705 (delay 2), 6787 (21), 6692 (22); the hit lands 2 ticks later, with spot 2293 (delay 60) and sound 6774 when it hits. | Leagues V/Grid Master capture (608 hits) |
| Magic | Seq 9918 with spot 2319 and sounds 6731 (2), 6680 (3), 6813 (11), 6662 (22), 6846 (80), 6843 (81), 6802 (83), 6753 (87), 6685 (88); two ticks later projectile 2327 (start 24, end 54, angle 5, heights 100 to 24) with sound 6730 (24); the hit lands 4 ticks after the attack, spot 2328 (height 124). Protect from Magic blocks it; otherwise it corrupts. | Leagues V/Grid Master capture (132 hits); Wiki |
| Melee | Seq 9920 with spot 2320 and sound 6674 (delay 30); the hit lands a tick later. Stab. It hits harder, even through Protect from Melee, the longer the Muspah has stood still: **estimate**, +1 max hit and 5% through prayer per still tick, up to +20 and 50%. | Leagues V/Grid Master capture; Wiki (qualitative) |

## Form switches

The Muspah swaps between ranged and melee after at least 100 damage in ranged form or 80 in melee
form. After the first switch it also needs at least four separate damaging hits since the last
one (Wiki, since 22 July 2026; the first switch needs only the damage). Captures agree on the
damage: the fewest seen were 100 and 80. The switch is seq 9936; a tick later the new form with seq 9937 and
spot 2334, and a wave of spikes.

## Spikes

| Step | What happens | Source |
| --- | --- | --- |
| Warning | Spot 2335 on each tile. | Leagues V/Grid Master capture |
| Rising (2 ticks later) | Loc `muspah_spike_pre` (46693), spot 2324; a player on the tile is knocked to a free neighbouring tile (seq 1114, an exact move over 29 cycles), hit, and the Muspah heals 75% of it. | Leagues V/Grid Master capture (290 knock-backs); Wiki (heal) |
| Up (3 ticks after the warning) | Loc `muspah_spike` (46695), random rotation; sounds 1678 and 6780 and a camera shake. | Leagues V/Grid Master capture |
| Under the Muspah | The Muspah walks over spikes and they rise under it. A standing spike it covers is `muspah_spike_invisible` (46698) from two ticks after it walks or jumps on (one standing up under it: a tick after it stands), and `muspah_spike` again on the tick it walks off, or a tick after it jumps off. | Leagues V/Grid Master capture (36 of 551 melee steps onto a spike, 63 rising under it, 907 of 999 placements of 46698 under it; in 1762: covered two ticks after it arrives 22 of 23, a tick after standing up under it 47 of 47, shown on the tick it walks off 15 of 15 and a tick after it jumps off 92 of 92: recordings 1762 and 3282, `scripts/rsprox-muspah.mjs`) |
| Stepping on one | Spikes block nothing (none of the spike locs has collision in the cache). A player runs over one untouched (a run's middle tile); a player who ends a move on one is knocked off it the next tick, as by a rising spike, and the Muspah heals. | Leagues V/Grid Master capture (6 runs over a standing spike, 5 landings each knocked off the tick after: recordings 1762 and 3282, `scripts/rsprox-muspah.mjs`) |
| Despawn | `invisible_type8_nonblocking` (29733) and `muspah_spike_post` (46694) with spot 2325, then removed. | Leagues V/Grid Master capture |

Waves:

- **Spawn:** two spikes near the arena's edge as the Muspah appears. Leagues V/Grid Master capture
- **Form switch:** one more tile next to each existing cluster and one under the player. Leagues V/Grid Master capture
- **After the shield:** every fourth attack, one under the player and a growing number next to the
  existing clusters, so the arena slowly fills. Leagues V/Grid Master capture (the timing); **estimate** (how many).

Knock-back damage: 11-17. The recorded hits are 10-15, in Leagues V and Grid Master, where combat masteries take 15% off damage taken: a hit of `d` shows as `d - floor(0.15 x d)`. 179 hits fit 11-17 and no other range; 13 and 14 both show as 12, which is twice as common as the rest.

## Specials

At 75% (637) and 50% (425) hitpoints. A Muspah that spawned in ranged form uses Lightning clouds
first, one that spawned in melee form Homing spikes first; the other comes at 50% (Wiki; the
captures agree in every kill). Both always come before the shockwave, even when its hitpoints
are far below 127 or at 0 (captured: 160 of 160 kills). A special waits 2 ticks after an attack
and 3 after seq 9936, 6 after the other special, and 6 after Lightning clouds lands; the
shockwave waits as long after the landing (captured: 5-9, mostly 6).

### Homing spikes

"The Phantom Muspah floods the room with darkness..." (purple), seq 9923 with spot 2321, the
overlay darkened (`muspah_set_overlay_fade` 130). Two to four existing spikes, never one next to
the player or under the Muspah, sink (despawn) one a tick from the tick after the seq, and each
comes back 2 ticks after its own sink as `muspah_spike_follow` (46697) (captured: sinks at +1 to
+4, the first follower at +3). Each moves one tile every 2 ticks towards the player, never
diagonally and never through a standing spike, with spot 2326 and area sounds 6686 and 6764
(delay 30) each step; the tile it left clears on the same tick. Reaching the player knocks them
back like a rising spike. After 34 ticks, or when the shield goes up, they harden where they stand
into ordinary spikes. Leagues V/Grid Master capture; Wiki (34 ticks, the shield ending them: the 22 July 2026 update.
Every Leagues V and Grid Master capture predates it and shows the old 50 ticks, with the spikes moving through the shield). Damage: **estimate**, 11-17 as the other spikes. The knock-backs recorded during the special are in the same range, but they don't tell which kind of spike hit.

### Lightning clouds

"The Phantom Muspah floods the room with darkness...", seq 9928 with spot 2332 and sounds 6717,
6732, 6759, 6724 (delays 11-14). Three ticks later the teleporting form (12082). From the next
tick it jumps every tick through the same eight tiles, (2854, 4257), (2840, 4263), (2845, 4249),
(2852, 4263), (2838, 4257), (2851, 4251), (2846, 4262), (2839, 4250), twenty jumps in all, each
with seq 9930, spot 2333, sound 6820, and facing the arena's centre (2847, 4258). It lands on
(2852, 4263) with seq 9932 and spot 2334 in the form it left. Leagues V/Grid Master capture (every recorded teleport).

Each jump sends up to four lightning clouds (NPC 12083, `muspah_projectile`) from tiles between
it and the centre, heading away from it; they step a tile a tick until the arena's edge stops
them, then play seq 9948 and go. A cloud on the player's tile hits for up to 20. Leagues V/Grid Master capture (the
clouds); Wiki (20).

The Muspah's Defence cannot be reduced below 125; reductions persist across forms until the shield rises and restores it to 200 (Wiki).

## The shockwave and the shield

Below 127 hitpoints, at its next attack: the purple message and seq 9928 with spot 2332, the
overlay darkened; three ticks later at the centre ((2845, 4256), its centre tile (2847, 4258)),
seq 9932 and spot 2334; two ticks later seq 9925 with spot 2322 and sounds 6744, 6828, 6707,
6796, 6843, 6753, 6685, 6807; five ticks after that spot 2323, sound 6817 and the shockwave:
map animations on every tile, 3 cycles further per tile (`projectile_muspah_attack_explode_03`
2330 and the darker 2331). Tiles behind a spike, as seen from the centre, get none and are safe.
Elsewhere up to 80 typeless damage and corruption, on the release tick itself (captured: 90 of
95 hits). Three ticks later the shielded form. Leagues V/Grid Master capture;
Wiki (80).

Shield skip: damage that would kill it during the shockwave's wind-up is undone, and it stays on
the hitpoints it had (Leagues V/Grid Master capture: 9 to 0 to 9). If its hitpoints reach 0 between the teleport and the
wind-up, the shield is skipped and it is left on 1 hitpoint (Wiki).

| Shielded | What happens | Source |
| --- | --- | --- |
| The shield | 75 points, shown on the HUD (`hpbar_hud_basehp` 75, npc 12079) and the head bar. Regular hits do nothing ("The Phantom Muspah's prayer shield mitigates regular damage."). | Leagues V/Grid Master capture; Wiki |
| Draining it | 2 points after each of its attacks; a player hit with Smite on drains a quarter of the hit (the prayer-drain hitsplat, 60). | Wiki; Leagues V/Grid Master capture (the hitsplat) |
| Clear Mind | A landed enchanted sapphire bolt or enchanted sapphire dragon bolt proc drains one tenth of the shielded form's current Ranged level, rounded down (33 at 336 Ranged). This uses the existing 25% PvM proc chance after accuracy (27.5% with the Kandarin Hard Diary). | [Sapphire bolts (e)](https://oldschool.runescape.wiki/w/Special:PermanentLink/15374764), [Muspah strategies](https://oldschool.runescape.wiki/w/Special:PermanentLink/15403077) |
| Corruption spells | A primed Lesser or Greater Corruption that inflicts on a hit against the shielded form drains the shield over time instead of Prayer: 1/2/3 (lesser) or 2/4/6 (greater) every 10 ticks, every 5 if the Mark of Darkness was up at casting, with graphics 1879/1880 on the Muspah as on a player. | [Corruption (status)](https://oldschool.runescape.wiki/w/Corruption_(status)), [Lesser Corruption](https://oldschool.runescape.wiki/w/Lesser_Corruption), [Greater Corruption](https://oldschool.runescape.wiki/w/Greater_Corruption) |
| Soul Split | It heals half of the damage it deals, rounded down. | Wiki |
| Breaking it | The post-shield form (12080) with sound 6805, the HUD back to hitpoints, and a wave of spikes. Homing spikes still moving harden. | Leagues V/Grid Master capture; Wiki |

## Corruption

| Tick | What happens | Source |
| --- | --- | --- |
| 0 | "You have been corrupted!" (pink); varbits `corruption_target_iterations` (12142) 3, `corruption_current_iterations` (12141) 1, `corruption_base_damage` (12140) 3 from the magic attack, 4 from the shockwave. | Leagues V/Grid Master capture |
| 10, 20 | current iterations 2, 3 | Leagues V/Grid Master capture |
| 11, 21 | Prayer drained by base x 1, then base x 2, with the corruption hitsplat (0). | Leagues V/Grid Master capture |
| 30 | The varbits back to 0, "You are no longer afflicted with corruption.", the last drain (base x 3). | Leagues V/Grid Master capture |

A new corruption while one runs starts it again.

## The kill

**Floor items.** Whatever lands on the room's floor, tradeable or not, what the player drops by hand included, lasts 18,000 ticks, a scroll box 200 (rsprox 234/03282, 235/03329), through the room's `groundItemDespawnDelay`. The usual 200 or 300 ticks apply everywhere else, and a pile that is moved out of the room takes them there, its age starting again.

At 0 hitpoints, seq 9941. Five ticks later "Your Phantom Muspah kill count is: N." (varp
`total_muspah_kills` 3752), the fight's length against the personal best ("Fight duration: m:ss.SS
(new personal best)" or "... Personal best: ..."; m:ss to the nearest second with precise timing
off, as Grid Master's "0:35"), and the loot on its centre tile. Leagues V/Grid Master capture. The HUD fades 4 ticks
after the kill count and clears 4 ticks after that (Leagues V/Grid Master capture). Ours: that late hide names the Muspah's
npc, so a boss HUD the player opened in those 4 ticks stays.
The next Muspah spawns 30 seconds later (Wiki; the Leagues and Grid Master captures show the next
one 20 ticks after the kill count, 25 after seq 9941).

Loot is the Wiki table in `npc-drops.json`. How a kill rolls it is `correctPhantomMuspah` in `NpcDrops.plugin.js`
(Wiki). The recorded kills, all on Leagues worlds, are put together the same way, bar a few with one regular item
and no supplies (rsprox 227/01762, 227/01767, 227/01774, 235/03329):

- One of the uniques, in 100: ancient essence 540 to 599 (60), 885 to 995 in steps of 5 (23) or 1,970 to 2,060 in steps
  of 10 (10), the frozen cache (4), the ancient icon (2) or the Venator shard (1).
- Two rolls on the secondary table of 235. The combat herbs (5) and the shark table (10) are rows of it.
- A 2/9 chance that the supplies take the place of one of the two: a super restore or prayer potion, an ancient brew or
  ranging potion, and sharks or summer pies.

A world's boss rare multiplier makes the cache, icon and shard that many times as heavy in the roll of 100, so a kill
still gives one unique.

Plus:

- Charged ice: guaranteed for a kill under 3:00 when the player doesn't have one or a Muphin that
  has used one (Wiki). "Untradeable drop: Charged ice" (Leagues V/Grid Master capture) comes from the loot drop notification, after the other drop lines.
- A Venator shard comes with no regular loot and no supplies (Wiki). Clues, the pet, Charged ice and a Konar task's
  brimstone key still drop beside it (the key: rsprox 235/03329).
- The frozen cache opens into the Wiki's table (pre-roll 1/50: another cache, Ancient icon,
  Venator shard), with "You open the frozen cache and find... another frozen cache inside! How
  peculiar." for a cache. The reward fills its collection log slot.

## The scoreboard

`muspah_scoreboard_multi` (46901) by the crevice shows as `muspah_scoreboard` (46700, "Scoreboard":
Read) once varbit `sotn` is 90. Read opens interface `muspah_scoreboard` (817): the reader's kill
count, deaths and best time, then the world's (Wiki, Scoreboard (Phantom Muspah); the row labels
and the "Phantom Muspah Statistics" title are the cache's). The personal kill count and best time
are the kill messages' own; a death in the lair counts. The world's numbers are kept in
`data/saves/phantom-muspah-scoreboard.json`. No recording reads this board, so the number and time
formats follow the Araxxor board's recording ("1,234", "0:52.80", "-" with none).

The board is a straight wall decoration (shape 4, rotation 0) on rock, so the shared wall-decoration
reach finds no tile to stand on; the route goes to the open tile west of it.

## The Strange Creature (Secrets of the North)

The quest's creature is this fight in the quest's own copy of the lair. The quest asks for it with
`phantom-muspah:strange-creature` (`{ player, area, onDefeated }`); `strangeCreature` in the data
file replaces the Muspah's values: ids 12073-12076, 550 hitpoints, a melee start, specials at 412
and 275 (clouds first) and the shockwave at 110. It gives no kill count or loot and never dies: the
killing blow hands over to the quest. Source: normal-world recording
226/1694 (ticks 7956-8260) and the Wiki
(`Secrets_of_the_North`); the form-switch thresholds are an **estimate**. Its spikes hit 5-8, an **estimate**: half of the Muspah's 11-17, as most of its other maximum hits are about half the Muspah's (Wiki). The only knock-back in 1694 was a 6.

Where the two differ the Wiki's numbers are used: the Quest infobox gives the shielded and
post-shield forms an attack speed of 6 and the post-shield form a magic max of 33, while recording 1694
shows attacks every 5 ticks (8176-8216 shielded, 8224-8249 post-shield). The shielded form's magic
max is not listed there; 33, as in its other forms, is an **estimate**.

## Checked in game

With the agent MCP (`::muspah`, `::muspahhp`, `::muspahshield`, `::muspahkill`):

- The crevice before Secrets of the North ("The crevice is too narrow...", the quest's) and after
  (the fade, the instance, both music tracks, the Muspah in ranged or melee form with two spikes,
  the HUD on 850).
- A form switch from real damage (ranged to melee after 114, with its spike wave), and a spike
  stopping the player walking onto it.
- Its melee and ranged hits, whip damage on it, Homing spikes at 636 and Lightning clouds after
  (the teleporting form, back to its form after), the Muspah healing from spike knock-backs.
- The shockwave at 126 (hit and corrupted with base 4), the shield on the HUD (75, npc 12079),
  2 drained per attack, Smite breaking it, the post-shield form with its HUD and a spike wave.
- The kill: kill count, fight duration, Charged ice with its message, loot on its centre tile,
  the next Muspah 30 seconds later; the escape crevice; a death ending the lair (its loot was
  still carried out to the crevice then).
- After Secrets of the North, the crevice played all eleven warning lines outside the lair.
  Closing the warning early left its flag unset. The flag appeared with the last line
  and survived a relog. Each confirmation choice was checked. Opting out persisted
  through logout and later Enter went straight in. Direct Talk-to then gave Raymond's
  short line, and a fresh account still got the quest's refusal.
- A rune crossbow and sapphire bolts (e) landed Clear Mind with the developer proc
  command. The shield HUD went from 73 to 40 on the hit. With the shield set to 30,
  a second proc broke it and the HUD returned to hitpoints.
- The scoreboard: Read from the open floor, 817 opened; a death and a kill (0:52.80) reached the
  world records file; the board reads again after a relog.
- `tests/phantom-muspah-scoreboard.test.cjs`: the board's rows from the real kill hook, deaths,
  world records across players and a restart, the route to its front tile.
- `tests/phantom-muspah.test.cjs`: the arena, instance tiles, durations, the frozen cache, Charged
  ice, the Venator shard rule (`tests/phantom-muspah-loot.test.cjs`: how a kill rolls), the shockwave's shelter, corruption's ticks and drains, the freeze
  resistance.

How it all looks (graphics, the overlay, spikes rising and moving) is left to playing it.

## Estimates

- The second essence amount is the Wiki's 885 to 995. The recorded ones, all on Leagues worlds, are 885, 890 and 895.
- "Yes." enters and leaves the prompt enabled. The option text and the recorded opt-out
  establish the distinction, and no cited capture selects the first option.
- "No." closes the prompt and leaves the player outside. No cited capture selects it.
- Closing the warning early repeats it on the next Enter. The recordings set the flag on
  the final page, and neither recording closes it early.
- Talk-to uses the warning until that flag is set, then plays the Wiki's subsequent line
  with the normal chat-head expression. The Wiki gives the line, and the captures show
  neither a direct Talk-to click nor the short line's expression.
- Clear Mind reuses Smite's prayer-drain hitsplat (60), shield HUD update and next-tick
  break at zero. The cited recordings show that presentation for Smite and contain no
  Clear Mind proc on the shield.

## Combat Achievements

`CombatAchievements.PhantomMuspah.js` keeps one record per fight and judges it between the kill-count
line and the fight's length, where live prints these tasks (rsprox 227/910663 tick 799). The kill-count and
speed tasks are told there too (`combat-achievements:tell`). The failure lines, their order (the
Manipulator's first) and their missing full stops are rsprox.net 227/1762's, 39 fights on a Leagues V
world. The rules are the Wiki's, but for Can't Escape's.

- **Can't Escape** fails when the player takes any step with Run on. In 227/1762 turning Run on fails
  nothing by itself and the first run step does, 12 times of 12 (on at tick 12986, stood until 12987,
  ran at 12988). The line comes two ticks after that step (12990), 9 times of 12. The other three
  aren't done here: a step on the tick the Muspah appeared took three (15378, 15381), and a run into its
  teleport for the shockwave was told only as it wound up, two ticks after landing (15506, 15771). A step
  the Muspah falls too soon after still fails it, with the line as it falls (ours; no recording shows
  one). The Wiki
  (revision 15118524) has turning it on during the fight fail it too. The recording is of a Leagues V
  world, whose league doesn't change this rule.
- **Walk Straight Pray True** fails when a cloud, a spike, the shockwave, the melee hit, the magic
  orb or an unprayed ranged hit does damage, or when Protect from Magic wasn't on as the orb was
  launched.
- **Space is Tight** needs a spike on each of the tiles around it, corners included, as it falls.
- **Phantom Muspah Manipulator** needs all three. An attack that reaches the player without its
  protection prayer fails it too, with no line, even if it does nothing (Wiki).
- **Essence Farmer** counts ten kills in one stay in the lair.
- **Versatile Drainer** needs three different sources to drain the prayer shield: Smite, enchanted
  sapphire bolts, the Ancient mace's special attack, which drains it by its damage, and the
  corruption spells, which drain it over time as they drain a player's Prayer.
- **More than just a ranged weapon** needs every point of damage, on the shield too, to come from a
  salamander. A thrall, recoil or Vengeance spoils it.

## Not in yet

- (Nothing recorded here is left out; the listed estimates remain.)
- Estimates, to check against a normal-world recording: the melee form's still-standing bonus, spike and homing
  spike damage, how many tiles each post-shield growth adds, where clouds start and what they hit
  for.
