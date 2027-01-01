# Moons of Peril

The Moons of Peril (https://oldschool.runescape.wiki/w/Moons_of_Peril): the Blood, Blue and
Eclipse Moon in Neypotzli under Cam Torum, their camps and supplies, and the Lunar Chest. This
page is the research behind the implementation. It is built from rsprox captures
(https://rsprox.net/database), the OSRS Wiki (`Moons_of_Peril`, `Moons_of_Peril/Strategies`,
`Blood_Moon`, `Blue_Moon`, `Eclipse_Moon`, `Lunar_Chest`, `Neypotzli`) and the rev 241 cache.

It is one plugin, `server/plugins/bosses/MoonsOfPeril.plugin.js`, with one unit per part in
`server/plugins/bosses/moonsofperil/` and its data in `server/plugins/bosses/data/moons-of-peril.json`.
The Perilous Moons quest lets the player through the statues during its fight stages
(`moons-of-peril:can-enter`), counts each kill (`moons-of-peril:killed`, re-sent at login for a
kill whose landing a logout cut short), opens the camps from the camp stage (10) on
(`moons-of-peril:camps-open`): crates, stoves, saplings and river spots are this plugin's from
there, not the quest's own copies (#6552); and keeps the Moons' HUD in Neypotzli from the quest's
glyph line (28) on (`moons-of-peril:hud-open`; `Hud.MoonsOfPeril.js`).

## Layout

| File | What it owns |
| --- | --- |
| `Common.MoonsOfPeril.js` | The data, tick helpers, tiles relative to a Moon, the per-player sends (varbits, sounds, map animations, locs and projectiles only that player sees), the HUD and portal, the dead Moons. |
| `Cycle.MoonsOfPeril.js` | Each arena's shared Moon (never moves, its hitpoints locked), the threat circle, the loop of glyphs and specials on the world's tick, the Moons' stats. |
| `Fight.MoonsOfPeril.js` | One player's fight: their own Moon health, HUD, curse stacks and copy of the special. |
| `Attacks.MoonsOfPeril.js` | The standard attack, the off-glyph burn, Blood Moon's healing, the self-damage. |
| `Curses.MoonsOfPeril.js` | Cold and blinding. |
| `Kill.MoonsOfPeril.js` | The kill and the camp landing. |
| `Arena.MoonsOfPeril.js` | The arenas (shared `Area`s, multi-combat), statues, exit stairs, hits on the Moon, logging in, dying. |
| `Pieces.MoonsOfPeril.js` | A special's personal NPCs and locs, and the knock-back. |
| `BloodMoon` / `BlueMoon` / `EclipseMoon` `.MoonsOfPeril.js` | Each Moon's two specials. |
| `Camps.MoonsOfPeril.js` | The cooking stove, supply crates, grubs, paste and potions, and Neypotzli's resources fizzling on the way out. |
| `River.MoonsOfPeril.js` | Bream from the two river spots, and (a spot's `method`) Vampyrium's leechfin: [docs/leechfin-fishing.md](leechfin-fishing.md). |
| `Chest.MoonsOfPeril.js` | The Lunar Chest and its loot, and Eyatlalli's offerings. |
| `Hud.MoonsOfPeril.js` | The Neypotzli HUD (`pmoon_hud`, 869) under the fights: open from stage 28 (or once the quest is done) until a fade or the portal takes the atmosphere layer, reopening after; closed outside Neypotzli. |
| `Scoreboard.MoonsOfPeril.js` | Eyatlalli's Scoreboard: chests opened and deaths, the player's and the world's. |
| `CombatAchievements.MoonsOfPeril.js` | The ten Combat Achievements judged from the fights and the chest. |
| `Commands.MoonsOfPeril.js` | `::moon <moon>`, `::moonphase <moon> <focus>`, `::moonhp <hitpoints>`, `::moonreset`, `::moondead [moon]`. |

The foods heal through `plugins/items/data/food.json` (a new `lowestOf` heal) and the moonlight
potion is one of `plugins/items/Potions.plugin.js`'s potions.

## Shared arenas, personal fights

The arenas are not instances. Each has one Moon NPC, `pmoon_boss_*_moon` (13016-13018), which
everyone in it sees. Its loop runs on the world's tick, so every fighter in an arena sees the
same glyph and the same special at the same time. Health is each player's own. The Moon keeps
its hitpoints locked; a player's hits come off their own 500 (`pmoon_boss_hp`, the boss HUD, and
the Moon's head bar on the tick they hit), and so does what they deal it without attacking: a ring
of recoil or of suffering, Vengeance, a thrall (`combat:locked-damage`; Wiki, each Moon's page:
"The ring of recoil now correctly loses charges against the boss"; recording 1693 shows
recoil on all three, as at ticks 2686-2688; none shows Vengeance, or what a thrall's hit does). A kill sets `pmoon_boss_hide_npc` for that player,
which turns the Moon into its empty form (13485-13487) for them alone. The pieces of a special
(jaguars, pools, ice blocks, ice floors, storms, braziers, clones, the shield) are each player's
own: owner-only NPCs and locs only they are sent. No recording has a second player in an arena,
so that part is a choice, not a capture. When a special takes the Moon away, it goes for everyone.

The Moons' own NPC ids have no name in the cache, so the stat loader skips them; they take
their visible forms' stats and immunity to poison and venom (13011-13013).

### Lobby observation

Players near a Moon's statue see its special-attack NPCs and scenery, including when the arena
is empty. The preview has no gameplay rewards or effects on spectators. It forwards visual
packets only: neither personal synth sounds nor area sounds are forwarded to lobby viewers
(recordings 1104/1135).


## Sources

| Recording | Revision | World | What it has |
| --- | --- | --- | --- |
| 1693 | 226 | normal | The quest's run: Blue (kill), Blood (two entries, kill), Eclipse (kill), camps built, Eyatlalli, the first chest. The only main-game recording, so damage, healing and xp come from here or the Wiki. |
| 1104 | 237 | Leagues VI | Eclipse (two runs, one kill), Blue (three kills), Blood (several entries, one kill), cooking, fishing, grubs, crates, teleports, three chest openings. |
| 3276 | 234 | Grid Master | Blood (kill, three entries) and Blue (kill) from a fresh start, chest. |
| 2278 | 228 | normal | Blood entry, Quick-escape on the exit stairs. |

Leagues and Grid Master change how hard the player hits and how much they take, so those
recordings are trusted for the bosses' side (ids, animations, graphics, projectiles, sounds,
locs, varbits, messages, the order and timing of everything) and not for damage numbers.

Coordinates below are relative to each Moon's south-west tile, which is fixed (no instance
offset in any recording):

| Moon | NPC (combat / visual multi) | Tile |
| --- | --- | --- |
| Blood Moon | 13016 `pmoon_boss_blood_moon` / 13011 | (1390, 9630, 0) |
| Blue Moon | 13017 `pmoon_boss_blue_moon` / 13013 | (1438, 9678, 0) |
| Eclipse Moon | 13018 `pmoon_boss_eclipse_moon` / 13012 | (1486, 9630, 0) |

Each Moon is 5x5, 500 hitpoints, combat 329, attack speed 6 (Wiki infobox). All three are weak to
air spells (15%) and have +500 magic and ranged defence. Their melee weaknesses differ: Blood Moon
to slash (-2 flat armour), Blue Moon to crush (-5), Eclipse Moon to stab (+6, or +4 during Clones).

## Shared fight state

Varp 4153, plus bits of 4154 and 4157, carry the fight to the HUD (`pmoon_hud`, 869):

| Varbit | Name | Captured use |
| --- | --- | --- |
| 9846 | `pmoon_boss_hp` | Boss hitpoints, sent on every change (500 on entry and after a kill). Mirrored in `hpbar_hud_hp` (6099). |
| 9847 | `pmoon_boss_in_combat` | 1 while in the arena. |
| 9848 | `pmoon_boss_current_focus` | The active sigil, 0-7 (see Sigils). 0 = new moon, 4 = full moon. |
| 9851 | `pmoon_boss_last_focus` | Follows current_focus on the next attack tick. |
| 9853 | `pmoon_boss_condition` | Curse stacks: Blue's cold, Eclipse's blinding. |
| 9854 | `pmoon_boss_blue_wearprevent` | 1 while the weapon is frozen (it can't be re-equipped). |
| 9855 / 9856 | `pmoon_boss_blue_brazier_lit_left/right` | 1 while that brazier is shrouded (out); 0 once relit. |
| 9857 | `pmoon_boss_ad_hp` | Blood: hitpoints sapped by the jaguars (25 on the special); Blue: the ice block's hitpoints (72). |
| 9858-9860 | `pmoon_boss_blood/blue/eclipse_dead` | Set on a kill, cleared when the Lunar Chest is opened. |
| 9862 | `pmoon_boss_hide_npc` | 1 while the Moon is hidden behind a stand-in (`pmoon_boss_tracking_npc`, 13009) during its death or the Weapon Freeze. |
| 9863 | `pmoon_boss_icicle_state` | Set to the broken block (1-3) when the weapon is retrieved, which turns that block into "Cracked ice"; 0 again with the next freeze. |

On entry: `multiway_indicator` 1, `hpbar_hud_basehp` 500, `hpbar_hud_boss` 1, varp `hpbar_hud_npc`
set to the Moon's id, `pmoon_boss_in_combat` 1, then `pmoon_hud` opens on the HUD overlay and
music 786 (The Moons of Ruin) plays. The HUD is already open in Neypotzli (`Hud.MoonsOfPeril.js`);
on entry the portal closes it and the fight opens it again. `gotr_overlay` (745) opens on the atmosphere layer while the
player walks in. Script 5984 runs with [52840, 12584775] for Blood and [38742, 10861264] for Blue,
and script 5985 runs when they arrive.

### The cycle

The Wiki gives the Blood Moon's loop as 156 ticks. The captures show each Moon's own segments
(data `moons.<moon>.cycle`): Blood 156 ticks, Blue 192 (its first glyph after Frost Storm lasts
24 ticks, its attacks 15 and 21 ticks in), Eclipse 187 (its first glyph after Clones lasts 17).
In general:

1. **New Moon special** (focus 0), about 50 ticks.
2. Sigils 1, 2 and 3: 12 ticks each, two attacks on each.
3. **Full Moon special** (focus 4), about 26-55 ticks depending on the Moon.
4. Sigils 5, 6 and 7, then back to the New Moon.

The Moon attacks every 6 ticks while a sigil is up. The focus moves on 3 ticks after every second
attack: the new `pmoon_boss_threat_circle` NPC (13015, spawn animation 10981) appears that tick,
and the old one is removed the next tick. Specials alternate because they sit at opposite ends
of the loop.

Entering joins the loop where it is. A fresh entry was seen at focus 0 (the New Moon special plays
straight away: Blood's jaguars on tick 5, Eclipse's rays on tick 2), and at 3 or 4 after a death
or quest step. A special that is already running is shortened to the time left (the Wiki says
"scaled to the remaining time"). For example, an Eclipse run that entered late got 22 ticks of
Searing Rays instead of 55. A few times the focus stepped forward and back on the same tick, and
the step then happened 12 ticks later. This was seen after every Eclipse Clones phase and twice
in Blue fights. The cause is unknown; **open question**.

### Sigils

The threat circle sits on one of eight 3x3 glyphs around the Moon, numbered clockwise from the
south:

| Focus | Glyph SW tile | Seen |
| --- | --- | --- |
| 0 | (+3, -2) | New moon (inferred from the ring) |
| 1 | (0, -2) | capture |
| 2 | (-2, 0) | capture |
| 3 | (-2, +3) | capture |
| 4 | (0, +5) | Full moon (inferred) |
| 5 | (+3, +5) | capture |
| 6 | (+5, +3) | capture |
| 7 | (+5, 0) | capture |

Standing off the glyph burns. The recordings that show it are all on league worlds: rsprox 1104
(rev 237, world flags 1073741825) and rsprox 3276 (rev 234, flags 67110913). The two normal-world
recordings with Moons fights, rsprox 1693 (rev 226) and rsprox 2278 (rev 228, both flags 1), never
stand off the glyph, so the burn's amounts and cadence have no normal-world support yet. A local
recording (rev 243) is not in the shared archive; its id and world type aren't recorded, and
nothing below rests on it alone except where it says so.

- A burn every 2 ticks, whether or not the Moon is attacking: 1104 ticks 24414 and 24416, 3276
  ticks 30053/30055 (league).
- The amounts go 1, 1, 2, 2, 4, 4, 8 within a fight: 3276 ticks 29921, 30010, 30053, 30055, 30065,
  30210 and 30221 (league). 30208 also hits 4 (+4 heal), which would make three 4s before the 8;
  it is unexplained, doesn't fit the count and isn't modelled (below). That count went on across
  two Blood Rains, and every recorded fight's first burn is 1. When, if ever, it starts again
  within a fight isn't recorded; ours keeps it for the fight. The cap of 16 is the Wiki's ("1
  damage per tick" doubling to 16, and a curse stack); no archive recording burns past 8.
- On the Blood Moon each burn heals the Moon by the same amount (`pmoon_boss_hp` +1, +2, +4, +8 on
  the burn's tick in 1104 and 3276, league).
- Each Blue Moon burn adds +2 cold. Only the rev-243 local recording shows this: no archive
  recording has a Blue Moon burn. Eclipse's 1 is the Wiki's curse stack.
- Two glyphs are safe: the lit one (`pmoon_boss_current_focus`) and the one of the fighter's last
  attack (`pmoon_boss_last_focus`, which moves with each glyph's first attack). A fighter who
  steps onto the new glyph as it lights takes no burn (1104 ticks 24418-24420: on glyph 2 from the
  tick it lit, last_focus still 1). One who stays on the old glyph is safe until the new glyph's
  first attack, and burns on that attack's tick (3276 ticks 30007-30010 and 30218-30221, 29918-29921;
  1104 ticks 24430-24432 crosses over without a burn). All league.
- A fighter who has just walked in, or come out of a special, has no last attack yet, and nothing
  burns until they are given one. `pmoon_boss_last_focus` is set then. When that tick is also an
  attack's, the burn can start on it (3276 tick 30053, league: last_focus, the attack and a burn
  of 2 on one tick); otherwise the first burn is the tick after (the rev-243 local recording only:
  armed at 185 and 396 with no attack, first burns at 186 and 397):
  - Out of a special, 3 ticks before the glyph's first attack, but never inside the glyph's first 3
    ticks: with the attack itself after the Blood Moon's jaguars (1693 ticks 2954/2957, normal
    world; 1104 ticks 24406/24409 and 24562/24565), at 12 of Blue's glyph after Frost Storm
    (attack at 15; 1693 ticks 2663/2675) and at 5 of Eclipse's after its clones (attack at 8;
    1693 ticks 3241/3246, 1104 ticks 25462/25467).
  - Just walked in, on the next glyph's first tick, set to the glyph going out; the attack then
    moves it on (3276: in at 30559, 1 at 30571 as focus goes 1 to 2, 2 with the attack at 30574;
    league).
  - Not modelled: 3276 tick 30208 hits 4 (+4 heal) on the third tick (offset 2) of Blood's glyph
    after Blood Rain, before last_focus moves at 30209 (league; one case). Only 30050-30051
    (offsets 0-1) in the same recording compare, with no such hit; at 30052, the matching offset 2,
    the fighter stands on the special's own tile (1390, 9635).
- Nothing burns during a special.
- While the fighter is off the glyph, the Moon's three hits pass them by (no hitsplats), and the Moon
  loses none of its own health (1104 ticks 24415-24418: an attack with no hits on the fighter and no
  1/100 loss, against 24409's 446 to 442; league).
- Stepping back off burns at once, a tick after the step, since the burn reads where the last tick
  left the fighter (1104: off at 24413, burnt at 24414; league).

### Standard attack

The Moon's attack plays a combo animation, and three typeless hits land over the next two ticks.
Each hit is rolled against the player's slash defence with +100 accuracy, max 4, 8 and 20. Once
one misses, the rest miss too. Protection prayers do nothing (Wiki). The captures show the spam
message on the first landing hit, and a melee-sound pair (518-521) per hit.

| Moon | Animation | Sounds the tick before (delay) | Message |
| --- | --- | --- | --- |
| Blood | 11004 `npc_djinn_01_combo` | 8847 (27), 8887 (39), 8889 (40), 8862 (51), 8694 (75), 8702 (76), 8716 (86), 8752 (103), 8725 (104), 8762 (110) | "The Blood Moon pierces your defence and saps your vitality!" |
| Blue | 11014 `npc_djinn_03_combo` | 8922 (50), 8923 (85), 8927 (115) | "The Blue Moon pierces your defence and chills your joints!" |
| Eclipse | 11023 `npc_djinn_02_combo` | 8655 (48), 8667 (80), 8624 (103) | "The Eclipse Moon's light pierces your defence and blinds you!" |

Hits on a Moon play sound 565 (Blood), 8917 (Blue) or 8681 (Eclipse). The Moon also loses health
of its own with no hitsplat (the Wiki's self-damage): `max(1, floor(hp / 100))` on the attack's
tick and on each of the two after it (capture 1693, all three Moons). It shows only in
`pmoon_boss_hp`.

Blood Moon heals 1x the first hit, 2x the second, and 30-50 from the third (Wiki). The heal shows
as a `fx_wardens_charging01` (2227) projectile from the player to the Moon (0-60, heights 15 to 87,
angle 135) with sound 8722, and `banshee_scream` (337) on the third hit.

### Knock-back

Every special that moves the player plays `human_troll_flyback_merge` (9799) with
`stunned_thieving` (245, slot 2, height 124), sound 3201, and an exact move over 60 cycles to the
special's tile:

- Blood Rain: a random arena tile.
- Clones: the Eclipse Moon's centre (+2, +2).
- Searing Rays: just outside the shield's start (+5, -3).
- Frost Storm: (+2, -1).

## Blood Moon

### Blood Moon step-under

Stepping under Blood Moon during its normal three-hit combo avoids the third attack as well as
its healing: no third accuracy/damage roll, curse stack or siphon. Earlier attacks and the separate
off-glyph burn still apply (OSRS Wiki, Moons of Peril/Strategies).



### Blood special damage timing

Rain pools hurt only on their explosion cue, not while forming or fading. Jaguar cleaves resolve
on the strike tick after player movement, and no seventh cleave fires after retreat. Entering an
otherwise empty arena immediately shows its current normal-attack circle.


### Blood Jaguar (New Moon)

| Tick | What happens | Source |
| ---: | --- | --- |
| 0 | Moon not attackable (`enabled_ops` 0). `pmoon_boss_ad_hp` = 25. `current_focus` 0, then straight to the safe glyph (random: 3, 5 and 7 seen). Eight `fx_wardens_charging01` projectiles go from the Moon's centre to the jaguar tiles (0-50, angle 32, heights 87 to 0). Sound 8885. | capture (4 jaguar specials) |
| 1 | The old circle goes. Sound 8842. | capture |
| 2 | Eight `pmoon_boss_jaguar` (13021) spawn at (0,-4), (+3,-4), (+7,0), (+7,+3), (+3,+7), (0,+7), (-4,+3), (-4,0), facing inward, with animation 9094. Moon-phase floor locs (shape 11) go on the same tiles: `overlay_new` (+3,-4), `quarter_waxing` (0,-4), `half_waxing` (-4,0), `threequarters_waxing` (-4,+3), `full` (0,+7), `threequarter_waning` (+3,+7), `half_waning` (+7,+3), `quarter_waning` (+7,0). Each gets loc animation 10978, then 10979 a tick later. The safe glyph gets its `pmoon_boss_overlay_*` NPC (13407-13414). | capture |
| 3 | "<col=e00a19>You suddenly feel drained. A blood jaguar is shaping from your blood!</col>". The player takes up to 15 damage, which heals the Moon. Moon animation 11000 (`npc_djinn_01_magic`, delay 30) every 6 ticks from here. Projectile 2227 from the Moon to the jaguar by the safe glyph. | capture; Wiki |
| 7, then every 6 | 24 `pmoon_boss_blood_pool` locs (51046, shape 10) on the ring next to the Moon (every tile at x=-1 or +5, y=-1..+5, and at y=-1 or +5, x=-1..+5). Sounds 8783, 8729. Despawn animation after 3 ticks, removed after 5. Seven waves. | capture |
| 10, then every 6 | Jaguars attack (animation 10959, sounds 8819 and 7878). Each cleaves the two tiles in front for up to 9, and pools hit for up to 6. Jaguar damage heals the Moon 3x and pool damage 2x. A hit shows loc animation `vfx_djinn_blood_pool_attack_01` on the pool tile and projectile 2227 to the Moon. | capture; Wiki |
| - | Hitting the jaguar by the safe glyph gives back the sapped hitpoints: a heal hitsplat of `floor(damage / 5)`, capped by remaining `pmoon_boss_ad_hp` and missing player HP (recording 1693: 32→6, 10→2, 36→3 capped). `pmoon_boss_ad_hp` counts down to 0. At 0: "This jaguar doesn't possess any of your blood!" | capture; Wiki (up to 25) |
| ~43 | The floor locs despawn (animation 10980). Jaguars play 10960 and lose their ops. | capture |
| ~45 | Moon attackable again. The focus is 0 again (7 of 7: 1693 tick 2946, 3276 ticks 29975 and 30131, 1104 ticks 24554, 25958, 26114 and 26270). The next circle spawns at glyph 1, and the focus becomes 1 eight ticks later. Jaguars are removed two ticks later. | capture |

### Blood Rain (Full Moon)

| Tick | What happens | Source |
| ---: | --- | --- |
| 0 | Moon not attackable. Focus 4. | capture (5 rains) |
| 3 | The player is knocked back to a random tile. Moon animation 11000. Area sound 8880 (delay 25, radius 20). | capture |
| 4 | `pmoon_boss_blood_fire` (51054) rings the arena: x -6..+10 at y=-6 and y=+10 (rotation 1), and y -6..+10 at x=-6 and x=+10. 64 locs, rising from the corners with loc animations `fx_fire02_spawn_idle` and `_delay_1`..`_delay_4`. | capture |
| 6 | Area sounds 8737, 8738, 8777 and 8840. | capture |
| 7-25 | Waves of 18-25 `pmoon_boss_blood_pool` on random arena tiles, almost every tick (sounds 8778, 8683). Each explodes 4 ticks after it lands (loc animation 10967, or 10969 on the player's tile) and is removed on the 5th (every rain pool in 1104, 3276 and 1693). A pool hits for up to 9 and heals the Moon 2x. Standing off the pools chips the Moon (-1 hitpoint every 4 ticks). | capture; Wiki |
| 8 | The Moon plays `npc_djinn_01_teleport_idle_disappear` (11003). It is removed 2 ticks later. | capture |
| 25 | The next circle at glyph 5. | capture |
| 26 | The Moon comes back (`jump=true`) with `npc_djinn_01_teleport_idle_appear` (11002). Focus 5 five ticks later. | capture |

## Blue Moon

Arena: storms cross it from x=-10 to +14, between rows y=-6 and y=+10. Its braziers are
`pmoon_boss_brazier_left` (52992) at (-13, +1) and `pmoon_boss_brazier_right` (52993) at (+15, +1).

### Cold (curse)

`pmoon_boss_condition` grows by 2, 4 and 10 with the three hits of an attack, and by storm hits.
Crossing a threshold sends a message:

| Threshold | Message |
| --- | --- |
| First stack | spam: "The Blue Moon pierces your defence and chills your joints!" |
| ≥3 | "<col=00e6e6>The Blue Moon pierces your defence. The cold is starting to get in...</col>" |
| ≥9 | "<col=00e6e6>The Blue Moon pierces your defence. Your joints are starting to lock up...</col>" |
| ≥18, on the next attack | "<col=00e6e6>Your joints lock up as you go to attack. The cold is too much to bear!</col>". The attack is cancelled, spotanim 502 (slot 2, height 60) plays on the player, and the cold drops to 2 (data `curses.cold.lockLeaves`): rsprox 1693 tick 2703 (rev 226, normal world) goes 22→2, its only lock. The Wiki says 18 stacks are removed. 3276 (Grid Master) and 1104 (Leagues VI) lock from 18 to 2 and take 16 above 18 (1104: 22→6 at tick 24301, 24→8 at 26709, 26→10 at 26779; 3276: 30→14 at tick 30388); being other game modes, they rank below 1693. |

The cold never wears off on its own. This follows rsprox 1693 (rev 226, normal world) over the
Wiki: there the cold holds 2 from tick 2703 to 2772 (69 ticks, Weapon Freeze included) and 10
from 2778 to 2790, while the Eclipse Moon's blinding later in the same recording falls by 2
every 5 ticks (22, 20, 18, 16 at ticks 3272, 3277, 3282). The Wiki (Moons of Peril/Strategies,
Standard attacks) says the curse "slowly degrades by 2 every 5 ticks" for every Moon; its one
cold-related Changes row (27 March 2024) predates rev 226 and is not about decay. 3276 (rev 234,
Grid Master) and 1104 (rev 237, Leagues VI) hold the cold for 68 and 76 ticks too; being other
game modes, they are corroboration only. Only the lock and the second brazier take it away. So
one full attack (2, 4, 10) followed by the next attack's first two hits (2, 4) reaches the lock
at 22, as in 1693 ticks 2684-2703 (data `curses.cold.decays`).
Off the glyph during an attack, the Grid Master and Leagues recordings show a single 1 with +2
cold (3276 tick 30293, 1104 tick 24201), not damage every tick.

### Weapon Freeze (Full Moon)

| Tick | What happens | Source |
| ---: | --- | --- |
| 0 | Focus 4, then the target block's index (0, 1 or 2; 5 freezes in 1693, 3276 and 1104, each the block later broken). Each block's floor loc is a multiloc on `pmoon_boss_current_focus` (52981: [51042, 51043], 52983: [51043, 51042, 51043], 52985: [51043, 51043, 51042, 51043]), so the glyph under the target block lights up (Wiki: "punch the ice with Eyatlalli's glyph under it"). `blue_wearprevent` 1. `ad_hp` 72. The Moon is not attackable. | capture (7 freezes) |
| 2 | `hide_npc` 1. Three ice blocks spawn at the same tiles every time: `pmoon_boss_icicle_1` (13022) at (-4,0), `_2` (13023) at (+5,-2) and `_3` (13024) at (+3,+7). Each has a blocking floor loc (`overlay_new_blocking`, `quarter_waxing_blocking`, `half_waxing_blocking`; 2x2, clipType 1, so nobody walks through a block), and each plays area sound 8914. A stand-in tracking NPC shows spotanim 2785 (`pmoon_boss_fake_blue_magic`). | capture |
| 4 | The weapon leaves the hands: `combat_weapon_category` becomes 0, then "Category: Unarmed". Spam "<col=00e6e6>Your weapon freezes over. You're forced to let go!</col>". Player animation 3170, spotanim 2754. Projectile 2756 (0-90, angle 150) from the player to the target block, and the block plays 11031 after 90 cycles. Sound 8918. Until the weapon is retrieved every block shows as "Frozen weapons" (13025). | capture |
| 5-8 | The stand-in fades (2787). The Moon disappears (11012) and is removed. | capture |
| 8, then every 8 | Ice floor waves: map animations `vfx_djinn_ice_floor_spawn_01`, then `_idle_01` (delay 30) and `_attack_01` (delay 90), on 27-132 tiles in crosses around the blocks. Area sounds 8925 and 8909 (delay 70) at each block. A shard hit does light damage, on wave+3, judged after wave+2's movement: captured players step off on wave+2 unharmed, and the one captured hit lands on wave+3. | capture; Wiki |
| - | The block's bar is headbar 22, 160 wide, empty after the last punch; the cracked block stays. | capture |
| - | Punching the target block (unarmed, animation 422) does 9 per hit (hitsplat 43; rsprox 1693, rev 226, normal world: 72 to 0 in eight, ticks 2719-2748; the rev-243 local recording too). The league-world recordings show 8 (rsprox 3276, rev 234; rsprox 1104, rev 237, ticks 24219-24235) off `ad_hp` (sound 8919). At 0: `icicle_state` set to that block, `wearprevent` 0, "You retrieve your weapon from within the cracked ice.", the weapon category comes back, the block cracks (11032), sounds 8921 and 3284. Clicking again: "You've already retrieved your weapon!" | capture |
| - | A player who walks in partway through gets a smaller block: rsprox 1104 enters at tick 21 (the weapon freezes at 22) and gets `ad_hp` 48, six punches. Ours scales the 72 to the time left between the freeze (4) and the burst (51), rounded up to whole punches; one capture, so the exact formula is a fit. In after the burst, nothing freezes. | capture 1104; Wiki (specials scale to the time left on entry) |
| 9-51 | The Moon loses about 7-8 hitpoints every 8 ticks while away. | capture |
| 51 | All blocks explode (11035, sound 8924) and are removed a tick later. The circle returns at glyph 5. | capture |
| 55 | The Moon comes back (`jump=true`, 11011). The focus is 4 again a tick later (5 freezes of 5: 1693 tick 2767, 3276 tick 30375, 1104 ticks 24270, 26766 and 26958; whenever the block was broken, and for a player who walked in part-way: 1104, in from tick 26921, back at 26958), and 5 at 58. | capture |

Not breaking the block in time does up to 28 damage. With no weapon equipped, the player gets "With no weapon in hand, your hands
begin to freeze over!" and takes 3-15 damage (Wiki; 9 in the rev-243 local recording, the only one with this message: no archive recording has it), and still has to break the block. Logging out leaves the weapon with Eyatlalli (Wiki). Ours: with room in the hands, the inventory or the bank it comes back as the player leaves; without any it is saved and comes back at the login, at their feet if there is still no room. A lost connection that still holds them in the fight counts as leaving.

### Frost Storm (New Moon)

| Tick | What happens | Source |
| ---: | --- | --- |
| 0 | Focus 0. Moon not attackable. Area sound 8926 (radius 10, size 15). The Moon loses `floor(hp / 5)` at once, with a heal hitsplat of 0 (59 to 48, 183 to 147). | capture (4 storms) |
| 1 | `pmoon_boss_blue_fire` (51053, "Moonfire") along the north and south edges (32 locs, corner-first fire animations). It is clipType 1 in the cache, so it blocks movement: the rows run wall to wall (y=+10 and y=-6), closing the arena's north and south ends. Ours blocks the tiles while any fighter's fire stands (the fighters share the map). | capture; cache |
| 2- | `pmoon_boss_winter_storm` NPCs (13027) spawn at the north or south edge (y=+10/+11 facing south, y=-6/-7 facing north), each with spawn animation 10970 and area sound 8900. They walk straight across one tile a tick, through each other and the player, and despawn at the far side (10972). Several spawn per tick, at random columns between x=-10 and +14. | capture |
| 3 | The player is knocked back to (+2, -1). Moon animation 11007, spotanim 2783 (delay 30, height 255). Projectile 2780 from the Moon to (-12, +2) and (+16, +2) (80-150, heights 830 to 50). | capture |
| 7 | Both braziers out: `brazier_lit_left` and `_right` 1. Sound 8903. | capture |
| every 10 | The Moon heals 10 per shrouded brazier (heal hitsplat). | capture; Wiki (5 times, up to 100) |
| - | A storm hit does light damage and adds cold, and switches the player's run off (varp 173 to 0) without stopping them. Run is off for 2 ticks (Wiki: the storms "force you to walk for two ticks"). A player walking already stays walking. Ctrl-click still runs. Recorded difference, not followed: rsprox 234/03276 (Grid Master world 683, not a normal world) has run back 7 and 6 ticks after a hit (off at 30431 and 30447, on at 30438 and 30453); the normal-world recordings (1693, 2278) show no storm hit. | Wiki; capture 3276 (Grid Master) |
| - | Brazier op1: player animation 811 (`human_casting`) and sound 8913. A tick later: spam "You dispel the blue moon's shroud over the brazier causing it to re-ignite!" and the varbit goes to 0. Lighting the second one sets condition to 0 with "Lighting the final brazier fills you with warmth, removing some of your cold buildup." | capture |
| ~50 | Focus 1. Moon attackable 6 ticks later. The north/south fire is removed on the next attack (30 `loc_del`). | capture |

## Eclipse Moon

### Blinding (curse)

`pmoon_boss_condition` grows with standard attacks (2, then +1, +14, +5 seen) and much faster from
Searing Rays (+9 a ray). It falls by 2 every 5 ticks. Blinded attacks glance: max hit -12 (-8 in
Clones), with a chance that reaches 100% at 100 stacks (Wiki).

### Clones (Full Moon)

| Tick | What happens | Source |
| ---: | --- | --- |
| 0 | Focus 4. Moon not attackable, animation 11017 (`npc_djinn_02_magic`). `pmoon_boss_small_threat_circle` loc at the centre (+2, +2). | capture (5 phases) |
| 2 | The player is knocked to the centre (+2, +2) and bound there. | capture; Wiki |
| 4-6 | The Moon disappears (11021) and is removed. | capture |
| 10 | Clones (`pmoon_boss_eclipse_clone`, 13019, 5x5, no ops) start: five waves of three, a clone every 2 ticks, waves 9 ticks apart (10, 12, 14, 19, 21, 23, ...). Each spawns 3 tiles from the Moon's tile in one of eight directions ((±3, 0), (0, ±3), (±3, ±3)), facing the centre, with animation 11019. | capture |
| +3 after each spawn | The clone attacks (11022). Facing it parries: the player's attack lands on the Moon (sound 8681) with 100% accuracy, and the player takes 0. The clone leaves (11021) at +5 and is removed at +7, even when this crosses the phase boundary. | capture; Wiki |
| ~55 | The circle returns at glyph 5. The Moon comes back (`jump=true`, 11020) facing it. | capture |

Only melee damages the Moon during Clones. Combat Achievement "The Clone Zone" fails with "You have
failed <col=06600c>The Clone Zone</col>: You attacked the main Eclipse Moon."

### Searing Rays (New Moon)

| Tick | What happens | Source |
| ---: | --- | --- |
| 0 | Focus 0. Moon not attackable, animation 11017. Retail faces the shield from this tick; our shared Moon starts coordinate-facing on ray ticks from 10 (each fighter has a personal shield). `pmoon_boss_eclipse_moon_shield` (13020, 2x2) spawns at (+5, -2) with animation 10973 and area sound 8678. | capture (5 phases) |
| 2 | The player is knocked to (+5, -3), behind the shield. `pmoon_boss_eclipse_pathing_blocker` (51049, 9x9, solid in the cache) at (-2, -2): it covers the shield's whole ring, so the player walks round outside it and can't step through the shield. The shield itself crosses it. | capture; cache |
| 10 | The shield walks the ring around the Moon, one tile a tick, counter-clockwise: west along y=-2 to (-2, -2), north to (-2, +5), east to (+5, +5), south to (+5, -2). It pauses about 3 ticks at each corner and turns to face the next leg. | capture |
| every 3 from 10 | A ray: Moon animation 11018 with spotanim 2784 (delay 5), sound 8645. A tick later, projectile 2781 (20-50, heights 152 to 50) hits the shield if the player is behind it. Otherwise it hits the player (20-60, heights 152 to 17, sound 8638) for minor damage and about +9 blinding. | capture; Wiki |
| ~49 | The circle returns at glyph 1 and the Moon is attackable. The shield despawns (10975, area sound 8630) and the blocker is removed. | capture |

## A kill

Same for all three:

| Tick | What happens |
| ---: | --- |
| 0 | `pmoon_boss_hp` 0, `<moon>_dead` 1, `hide_npc` 1. A tracking NPC on the Moon's tile faces the player (an instant face angle) and plays the death spotanim: 2789 Blood, 2790 Blue, 2788 Eclipse. |
| 4 | Player animation 388 (delay 15) with hitsplat 44 for 129-161 (purpose unknown; **open question**). |
| 5 | `pmoon_hud` closes, `gotr_overlay` opens with script 5984 [52841, 1355188], sound 7928. |
| 6 | `hide_npc` 0. The tracking NPC is removed. |
| 7 | HUD varbits back to 0, `pmoon_boss_hp` 500, `condition` 0. The player is moved to a camp by its cooking stove, and the next zone's NPCs load. |

Where the player lands depends on which Moons are already dead (Wiki):

| Kill | Lands at |
| --- | --- |
| Eclipse first | Earthbound Cavern, or Streambound if Blood is already dead |
| Blue first | Ancient Prison, or Streambound if Blood is already dead |
| Blood first | Earthbound Cavern, or Ancient Prison if Blue is already dead |

Captured landings: Blue kill (+74, +14) from the Blue Moon, Eclipse kill (+26, +62) from the
Eclipse Moon, Blood kill (-39, -48) from the Blood Moon.

The Combat Achievements a kill earns or fails are below.

Dying with the Moon: the player leaves with 1 hitpoint and the kill counts (Wiki). A normal death
sends unprotected items to a grave outside, and anything left on the arena floor is lost.

## Entering and leaving

| Thing | What happens | Source |
| --- | --- | --- |
| Statue (`pmoon_entry_statue_blood/blue/eclipse`, 51372-51374, Use) | The first time, a mesbox: "You are about to enter a dangerous area. <col=#f#>Items dropped within the arena may be irretrievable.</col>". Then face, sound 7928, `gotr_overlay` with script 5984 (the Moon's colours), the arena join (above), and the move to the arena two ticks later. | capture (13 attempts) |
| Exit stairs (`pmoon_boss_exit_stairs`, 53003; Quick-escape / Escape) | Leaves the arena, used from where the player stands (capture 2278 tick 335: from 8 tiles). Quick-escape is the default since 3 April 2024 (Wiki). Ours: an approach range of 10. | capture (rev 228, 4 attempts); Wiki |
| Tunnels (`pmoon_telebox`, `_3x3`, `_diagonal`, `_cave`, 51375-51378, Pass-through) | `fade_overlay` [0, 255, 0, 0, 15], the boss HUD cleared, the move about 2 ticks later with spam "You follow a long and winding tunnel before emerging on the other side.", then fade back in [0, 0, 0, 255, 15], `busy` 1 meanwhile, and music 785 (Lost to Time). Destinations from captures: (1439, 9509, 1), (1440, 9615, 1), (1423, 9615, 1), (1513, 9596, 0), (1510, 9675, 0), (1355, 9538, 0). | capture (126 attempts) |
| Moon rooms (#6937) | The Blood Moon's doorway is two stacked locs, 51375 at (1388, 9589) and (1388, 9591); both lead to (1418, 9632). Blue (1404, 9703) leads to (1440, 9653) and Eclipse (1509, 9673) to (1461, 9632). The ways back: (1419, 9631) to (1387, 9591), (1439, 9650) to (1403, 9704), (1458, 9631) to (1510, 9675). | rsprox 1104, 1135, 1137, 1140, 1150, 1693, 2278, 3276 |
| Between the caverns (#6937) | (1521, 9720) to (1390, 9676); (1345, 9590) to (1374, 9667) and (1373, 9664) to (1347, 9590); (1512, 9597) to (1526, 9671). A cavern's exit comes up beside its antechamber door: (1423, 9615, 1) from the Ancient Prison, (1457, 9649, 1) from Streambound, and for Earthbound (1423, 9649, 1) (1693, tick 1503). | rsprox 1104, 1162, 1693, 3128, 3276 |

## The quest's camp caverns

Perilous Moons (`PerilousMoons.Quest.js`) builds the camps in copies of Neypotzli, as rsprox capture
1693 (rev 226) shows (#5196).

| Thing | What happens | Source |
| --- | --- | --- |
| Entering a cavern, stages 8-14 | Every entrance sends rebuild_region: a fresh copy of the destination. The copies' build areas are the antechamber's map square (x 1408-1471, y 9600-9663), the Ancient Prison's (x 1344-1407, y 9536-9599), Streambound's (x 1472-1535, y 9664-9727) and Earthbound's 8x13 chunks from (1344, 9664). They hold the cavern's map NPCs, except that the antechamber's and prison's copies have no moths and Earthbound's no wyrmlings. The way in from Cam Torum at stage 7 sets 8 first. From stage 15 the entrances send rebuild_normal (the real map). Ours: a copy goes when the player leaves it; a logout inside one is saved at the cavern's landing, and the login copies that cavern again; the prison has 14 sulphur nagua (npc-spawns.json), live's 15. | capture 1693 |
| Antechamber copy | `pmoon_camp_supplies_1..3` (50855-50857, Take-from) at (1435, 9636, 1), (1436, 9636, 1) and (1436, 9637, 1) while a camp is left to build. Attala, Zuma and Jessamine stand in it. | capture 1693 |
| A camp not built yet | The copied map has every camp built. loc_del on the camp's stools, crate and barrel; `pmoon_campbox` (50858, Build) on (1348, 9580) / (1373, 9710) / (1509, 9693) and `pmoon_range_notbuilt` (53007) on the range's tile, as loc_add_change. | capture 1693 |
| Build | From the click's arrival: `human_poh_build_wall` (3684), sound 938, loc_del of the camp spot and a fade out [0, 255, 0, 0, 50]; +1 minimap off; +2 the camp's locs (barrier, range, two stools, supply crates, barrel; the crate faces 0 where the map's faces 2); +3 animation -1, fade in, minimap back; +4 `human_pickuptable_walkmerge` (9401); +6 "You drink some tea from the newly built camp and find yourself feeling energised!", `pmoon_camp_N` 1, "Aaah, nothing like a nice cuppa tea!", `human_eat` (829), one camp supplies (28968) gone, sound 2401, full run energy. The third camp sets `pmoon_quest` 10->12 on that tick. In the tick the locs come, a player standing on one of their tiles is moved: from (1351, 9581) to (1350, 9582) in the prison (tick 1346). Built from (1351, 9581), (1375, 9709) and (1512, 9693). | capture 1693 ticks 1344-1350, 1454-1460, 1575 |

## Camps and supplies

`Camps.MoonsOfPeril.js` and `River.MoonsOfPeril.js`, data `supplies`, `river` and `neypotzli`.
The quest opens them (`moons-of-peril:camps-open`) from its camp stage (10) on, so a player gathering
for Eyatlalli's ritual (stage 23) gets the same crates, grubs and bream as at the Moons and after the
quest; before the camps Jessamine only warns the player off. The quest's own steps are the knife
recipes, whose lines, cutting animation and sounds are from capture 1693 ticks 2095 (the bream's
scales) and 2180 ("You cut the tail off the lizard."). Moonlight moths and the moss lizard traps (below) are the Hunter plugin's.

| Thing | What happens | Source |
| --- | --- | --- |
| Cooking stove (`pmoon_range`, 51362) Cook, or raw bream / moss lizard used on it | One action a tick until none are left: `human_cooking_walkmerge_norestart`, sound 2577. 30 Cooking; bream 45 xp and never burns, "Your cooking knowledge allows you to cook two fish at once!" for a second; a lizard 60 xp and up to two extra cuts ("Your cooking knowledge allows you to cut extra meat from the lizard!": estimate). "You haven't got anything to cook." | capture (90 attempts); Wiki |
| Cooking stove, Make-cuppa | `human_eat` (829), sound 2401, "You drink the tea and find yourself feeling energised!" (spam), full run energy. | capture (10 attempts) |
| Supply crates (`pmoon_supply_crate`, 51371) | The Fishing, Hunting and Herblore kits hand over the tools the player lacks, and two vials of water every time, in an object box: "You take a knife and a big net from the crates.", "You take some rope and a butterfly net from the crates.", "You take a pestle and mortar and some vials of water from the crates."; `human_pickuptable_walkmerge`, sound 2582. Take-from asks which kit (estimate: no response was captured). | capture |
| Grubby sapling (`pmoon_grub_sapling`, 51365) Collect-from | One click keeps collecting every two ticks after the first two-tick delay, until movement, logout, an inventory or attack action, a full stop, another Moons action, or a full inventory; each yield plays `hunting_searching_bushes_norestart` (13149) and sound 7925, and gives a moonlight grub (sometimes two, with "Your hunting knowledge allows you to find an extra grub.") and 0.05 Hunter xp per level for each grub. Any number of grubs may be held. "Your inventory is too full to hold any more grubs." | Official OSRS videos [4:15](https://www.youtube.com/watch?v=LNKOF0IkXJ4&t=255s) and [1:44](https://www.youtube.com/watch?v=cR9LPjTR_xM&t=104s) show repeated yields; issue #7030 video. Rec 1693 tick 2062 shows the first yield. Rec 1104 (rev 237, Leagues VI) ticks 25280-25282 and 26605-26607 shows no second yield despite free slots; this conflicts with the videos. Their world, date and revision are unknown. Wiki (xp) |
| Pestle and mortar on a grub | `human_herbing_grind_restart`, sound 2608 (delay 25), paste; sometimes two grubs at once, "Your herblore knowledge allows you to crush an extra grub." | capture |
| Paste on a vial of water | 38 Herblore: `human_herbing_vial` (363), sound 2608, a Moonlight potion of 2 doses, or 3 / 4 with "Your potion making knowledge allows you to squeeze out an extra dose!" / "...two extra doses!" (no xp, Wiki). One use keeps mixing, a potion every 2 ticks (Wiki recipe) until the paste or vials run out; movement or another action stops it. | capture (11 makes); Wiki. Rec 1104 shows potions a tick apart, but that player held the Friendly Forager relic ("All items are processed at once") |
| River fishing (`river_fishing_spot` 62193 at (1501, 9698) and (1521, 9689)) | 20 Fishing and a big fishing net. Fish sets `river_fishing_is_fishing` (15454), `river_fishing_dir` (15453) to the middle lane and plays `human_largenet_looping`; the spot and the stream's click zones (`river_fishing_clickzone` 62191) turn into "Stream" tiles to Align-net in, which sets the lane without walking. A fish (`pmoon_fish`, spotanim 2799) sets off every 2 ticks in a random lane and swims straight down it, one projanim of cycles 15-195 (at the eastern spot from x 1528; capture 930111, rev 243, normal world: 269 fish, none changing lane). It is caught 6 ticks after that projanim by the lane the net is in once that tick's clicks are in, so an Align-net into its lane on that tick, or the Fish click itself, still catches it (930111: 61 of 61 catches) (3 xp), a second on a skilling roll (7-35 xp by level, Wiki) with "You manage to catch an additional fish!". Walking, a full inventory or 30 seconds without a click stop it. | capture (rev 237's click zones; 930111's fish and catch tick); Wiki; the rev 241 locs and varbits. Estimates: the western spot's fish (unrecorded since the 30 June 2026 update; straight in the lane from 4 columns east and 9 rows south, timed the same), the roll's odds, a catch when the net moves off on the landing tick, and a catch on every fish that lands (930111 has five that reached the net uncaught, unexplained). Live fish keep swimming while you stand there without fishing, so a catch can come 0-1 ticks after casting; here they start when you start, so the first comes about 7 ticks in |
| Food | `food.json`: cooked bream heals the lower of Cooking/3 and Fishing/3, to the nearest ("You eat the bream.", capture); cooked moss lizard the lower of Cooking/3 and Hunter/2, rounded down. | Wiki; capture |
| Moonlight potion (`Potions.plugin.js`) | Prayer: the greater of 7 + 25% Prayer and 7 + 30% Herblore (none below 38 Herblore). Attack, Strength, Defence: 3 + 10% from 33 Herblore, 5 + 15% from 45 / 55 / 66; Defence 7 + 20% from 70, held like a divine potion's for five minutes without its damage. | Wiki |
| Leaving Neypotzli | Bream, moss lizards, grubs, paste and sulphurous essence go and moonlight potions turn into vials of water: "The resources from Neypotzli fizzle to dust as they are severed from its magic." Checked on every map square crossed and at login; a copy of Neypotzli counts as Neypotzli. Neypotzli is the caverns (x 1344-1535, y 9536-9727, plane 0) and the antechamber (x 1408-1471, y 9600-9663, plane 1). | capture (essence: local 1001301 tick 2048, rev 237); Wiki |
| Dying in Neypotzli | The same items, potions included, are gone: neither on the floor with the other supplies nor in the grave, no vials of water, no message. | capture 1104 (rev 237) ticks 23713 (the death) and 23867 (the grave emptied) |

Cooking commits at most one action per player per world tick, including a stove re-click after
the automatic cook on that tick. Re-clicking keeps automatic cooking going. The existing
Cooking-level chances still determine a second bream or extra lizard meat; two fish are not
guaranteed. This addressed #7050 item 1; potion batching (item 2) is described in the camps table, and the catch tick (item 3) and the straight lanes (item 4) in the river row, from the reporter's normal-world recording 930111 (rev 243), which supersedes the rev 226 and 237 recordings where fish changed lanes.
The packet/repeater regression is in `server/tests/perilous-moons-camp-instance.test.cjs`.

## Moss lizard traps

`plugins/skills/hunter/Dungeon.Hunter.js`, at the two spots in the Earthbound Cavern: four rocks in a
row with a trap site between each pair (locs `pmoon_trap_1..3`, 52994-52996, on the map; varbits
9871-9873: 0 empty, 1 set, 2 sprung) and two bushes. From capture 1693 ticks 2151-2186; level 20 and
90% of the Hunter level in xp (up to 90) from the Wiki.

| Step | What happens |
| --- | --- |
| Trap on a rock (rope carried, not used up) | A tick after arriving: animation 9401, sound 1774, "You set up the first half of the trap." |
| Trap on the rock next to it | The site between them is set: "You finish setting up the trap." (sound 7924), then the first-half line again for the new rock. |
| Rustle a bush | A tick after arriving: animation 9401, sound 7925, "Your hunting knowledge allows you to spook more lizards!" when there is more than one. Moss lizards (13028) run from the bush to the sites, the first two ticks later and one a tick after, each with sound 607. |
| A lizard reaches a set site | Three ticks later: animation 11066, loc animation 11065, varbit 2; a tick after, the varbit is 0, a raw moss lizard lies on the site and the xp is given. |
| A lizard reaches an empty site | It runs on into the bush at the other end (to 1380,9677 for the bush at 1380,9676) and is gone. Sound 7912 as it leaves the site and 606 when it gets there, both at that tile. |
| Rustle the same bush again too soon | Nothing. |

Estimates: a set trap lasts 100 ticks, a bush rests 10, each extra lizard is a 10% (level 20) to 80%
(level 99) roll, the order of sites after the set ones, and the message for two lizards (the
capture's is for three). 1693 has two lizards miss in one run but 7912 and 606 once each, so only
the first of a run is heard. Live also sends unprompted runs of lizards from the bushes (ticks 2184
and 3088); that is not implemented.

## Lunar Chest

`Chest.MoonsOfPeril.js`, data `chest` and `eyatlalli`. `chest_sun01_default01` (51346) at
(1512, 9579), Claim:

| Tick | What happens |
| ---: | --- |
| 1 | Every `<moon>_dead` varbit back to 0. "Your Lunar Chest count is: <col=ff0000>N</col>." through Combat Achievements' "Moons of Peril" kill count (varp `total_pmoon_chests`, 4186). The loc shows `chest_sun01_open01` (51347) to the player for 4 ticks, then `chest_sun01_default01` again, whether or not the reward window is still open (1693 tick 3604-3608; 1104 ticks 24762-24766, 26839-26843, 27157-27161; 3276 ticks 30822-30826). `pmoon_rewardinv` (847) is filled and `pmoon_reward` (868) opens as a modal, with sound 2655, or 6765 in its place when the roll gave a piece of a Moon's set (1104 tick 26839, [unique-drop-sounds.md](unique-drop-sounds.md)), and `interface_inv_init` on `reward_inv` (868:5, "Withdraw-1" / "Withdraw-all", ops 1, 2, 10). |
| - | Withdraw-1 / Withdraw-all ("You take the items from the chest." once it is empty). `bank_all` (868:20): "You deposit your items into the bank." Uniques and loot go to the collection log as they are rolled. Loot left in the chest waits for the next Claim. |

With nothing subdued: "You need to subdue at least one of the Moons before you can claim a
reward." (estimate).

Loot (Wiki):

- Each Moon subdued is a 1/56 roll for a piece of its set, never one already given until the set
  is complete (kept per player).
- Only if no unique hits: 1, 3 or 6 standard rolls for 1, 2 or 3 Moons, on a weight-30 table:
  atlatl dart 72-120 (5), blessed bone shards 160-179 (2), wyrmling bones (noted) 42-54 (1),
  sun-kissed bones (noted) 6-12 (3), swamp tar 79-119 (4), water orb (noted) 30-45 (2),
  supercompost (noted) 6-12 (3), soft clay (noted) 15-25 (3), grimy harralander (noted) 12-18 (3),
  grimy irit leaf (noted) 12-18 (1), maple seed 1-2 (2), yew seed 1 (1).
- Sets:
  - Blood: dual macuahuitl and Blood Moon helm, chestplate, tassets.
  - Blue: Blue Moon spear and helm, chestplate, tassets.
  - Eclipse: Eclipse atlatl and Eclipse Moon helm, chestplate, tassets.
- The armour's wear, Check, breaking and repair are in [Moon equipment](moon-equipment.md).

Eyatlalli (Wiki): a Moon armour piece used on her asks "Sacrifice your <item>?" and, on Yes, is a
1/50 chance at any of the twelve pieces, the same one too, with no duplicate protection;
sulphurous essence used on her is 50 Runecraft xp each. The dialogue and messages are estimates.

Her Scoreboard (Wiki, Eyatlalli) is op3 of the post-quest Eyatlalli: the shrine spawn is
`pmoon_eyatlalli_postquest` (12868) at (1523, 9578, 0) facing west, as rsprox 237/01104 and
234/03276 show it, which the client shows as `pmoon_eyatlalli_vis_postquest` (12870, Talk-to and
Scoreboard) while varbit `pmoon_eyatlalli_vis` is 1. Every recording with it at 1 has the quest
done (`pmoon_quest` 36: 237/01104 at login, 234/03276 later in the session), and nothing else reads
it, so Perilous Moons sends 1 once the quest is complete (it used to send 1 only during the quest)
and again on completion. The Wiki's two 12869 pins at the shrine are a lasting skip in
`npc-spawn-sync.json`, so the Wiki sync leaves them out. The board opens `perilous_moons_scoreboard` (870): the player's Lunar Chest count (the
chest's own) and deaths in a Moon's arena, then the world's, kept in
`data/saves/moons-of-peril-scoreboard.json`. No recording reads it; numbers are written as the
other boss boards' recordings show them.

## Combat Achievements

All twelve can be earned. Perilous Novice and Perilous Champion finish from the Lunar Chest's count. The other
ten are `CombatAchievements.MoonsOfPeril.js`'s, which the fights report to: a Moon is shared and never dies,
so the shared tracker of NPC deaths has nothing to go on. Descriptions are the cache's.

| Task | How it is judged | Source |
| --- | --- | --- |
| Fortified | Nothing eaten or drunk from walking in to the kill. Fails on the bite or sip. | 1693 tick 2764 (failed on the tick of eating), 3042; Wiki |
| Betrayal | The Moon's own weapon worn as it falls: the dual macuahuitl, Blue Moon spear or Eclipse atlatl, whatever did the damage before. Fails on the kill. | Wiki (it can be equipped just before the death); 1693 ticks 2805, 3037, 3341 |
| High Hitter | Fewer than two specials begun with the player inside; one already running on the way in isn't counted. | Wiki; 1693 (in at 2637 during Frost Storm, Weapon Freeze from 2711, down at 2805, done) |
| The Clone Zone | The Eclipse Moon itself never attacked. Parried clones are fine, and so are recoil, Vengeance and thralls. Fails as the hit lands. | 1693 tick 3245; Wiki |
| Fat of the Land | 30 Moons subdued without leaving Neypotzli. The count is saved, so a logout keeps it. Fails on leaving with 1 to 29. | Wiki; 1693 tick 3636 (left with three) |
| Back to Our Roots | Every attack on a Moon or a clone in the run is melee with a dragon scimitar, the (or) included, judged by the weapon the attack was made with, and Neypotzli isn't left before the third Moon falls. Recoil and thralls are no attacks: a run on recoil alone earns it. Fails as the first other hit lands, or on leaving. A logout inside isn't leaving. | Wiki ([oldid 14958248](https://oldschool.runescape.wiki/w/Back_to_Our_Roots?oldid=14958248): "without leaving Neypotzli"); 1693 tick 2674 |
| Perilous Dancer | No damage in the run but the regular attacks'. The off-glyph burn fails it, the jaguars' first drain doesn't. Fails a tick after the damage. | Wiki; 1693 ticks 2867-2868 (a burn of 1); 2278 ticks 335-336 |
| Speed-Trialist, Speed-Chaser | All three Moons down in under 8:00 (800 ticks) or 6:00 (600), to the third kill. | 1693 (704 ticks: Trialist and no Chaser) |
| Lunar Triplet | The chest opened with all three down, told right after the count. | 1693 tick 3604 |

A kill's own tasks are told 5 ticks after it and the run's 8 ticks after the third (1693 ticks 2805/2810,
3037/3042 and 3341/3349). One earned but not told before a logout is told at the next login.

**A run** starts each time the player walks into an arena with no Moon subdued. That is when live sets
`ca_pmoon_time` (varp 4206): 1104 has it on ticks 23633, 24182, 25350 and 26924, its values as far apart as
the ticks, and not on the entries with a Moon down (24354, 25953, 26646). The Wiki starts the clock in the
statue's room instead. The run is saved, but its clock isn't read after a server restart, which starts the
tick count again.

Failure lines go through `combat-achievements:failed`, worded as in 1693. That recording has none for High
Hitter, the speed tasks or leaving Neypotzli during Back to Our Roots, so those send none.

Ours, with no source either way:

- Walking in with no Moon subdued also clears the run's failures, as it does the clock.
- The clock stops at the kill, not at the line 8 ticks later: 1693's 704 ticks fit both.
- Leaving Neypotzli with a Moon down fails only Back to Our Roots. Perilous Dancer and the speed tasks go on,
  as the subdued Moons are kept too.
- A missed attack counts as an attack. Punching the ice blocks and hitting the jaguars don't.

## Our choices and estimates

Where neither a capture nor the Wiki gives the value, the data marks it `estimate`:

- The off-glyph burn doubles from 1 within each attack (the Wiki says "up to 16" without saying
  over how long).
- The Moon's self-damage during Weapon Freeze: health / 31 every 8 ticks, fitted to the captured
  `pmoon_boss_hp`.
- Ice-floor strikes up to 10, unparried clone strikes up to 15, storm hits up to 8, ray hits up
  to 10. Storms appear about once a tick, at each column's open ends.
- Statue messages for a Moon already subdued ("You have already subdued the Blood Moon. Claim your
  reward from the Lunar Chest first.") and before the quest ("You need to have completed Perilous
  Moons to face the Moons."), the frozen weapon's equip refusal and its return at login.
- The Moonfire locs' collision is only client-side; the server lets the player walk through them
  (the Eclipse pathing blocker is solid).
- The Blood Jaguar's ring pools despawn a tick early against the captures (animation 10968 at +3
  and removal at +5 in 1104, 3276 and 1693; ours at +2 and +4). Their hit window is left as it is.
- Blinding's glance takes 12 (8 in Clones) off the hit's damage rather than its max hit.

### Late entry during Blood Jaguars

An entrant joining at special offsets 3–41 schedules their initial drain for entry +3 ticks,
with the message and projectile, once only. The raise sound plays at entry +1.
Entries at offsets 42–44 have no drain because it could not land before retreat. Leaving or stopping the special cancels
it. This implementation retains the existing 1–15 damage roll and matching Moon heal.
**Parity limit:** recording 1104's offset-39 entry shows the delayed effect but a zero hitsplat;
the retained late-entry damage roll is not established by that recording. Scaling across late
entry offsets remains unresolved.



## Status

Built and checked with the agent MCP:

- **The fights:** entry (gate, warning, portal, landing on the active glyph), the loop, standard
  attacks with curses, all six specials, kills and camp landings, the exit stairs.
- **The camps:** the stove (cooking, tea), the crates' kits, grubs, crushing, potion making and
  drinking, river fishing, the fizzle on leaving.
- **The reward room:** claiming, the loot, withdrawing and banking, the kill count, Eyatlalli's
  sacrifice and essence.

Bloodrager: the dual macuahuitl rolls two splats with the maximum divided between them; a missed first ordinary splat makes the second miss. Each accurate splat with the full Blood Moon set (including broken armour) has a 33% chance to bring the next attack one tick earlier, capped at one tick per attack. Blood Infusion rolls each splat independently with 25% more accuracy and maximum hit and guarantees that effect if either is accurate. The engine uses one tick between splats for both NPC and player targets; player-target spacing follows the general equipment description and is not capture-verified. The effect is evaluated when the attack is launched. rsprox captures 3929 and 3932 match that: a proc shows `special_dual_macuahuitl_spotanim` (2792) in slot 1 on the swing that procs, before its hits land, and the next swing comes 3 ticks later (see weapon-data.md, "Dual macuahuitl").

Frostweaver (Blue Moon set effect) is documented in `blue-moon-spear.md`.

## Perilous Moons: Locate

The infused earth (28967) and water (28966) talismans' Locate, from capture 1693 (ticks 1840-1921), in
`PerilousMoons.Quest.js`. Away from the target the earth talisman prints "The talisman pulls you
north." or "south" (the north-south axis) and the water one "east" or "west", whichever floor the
player stands on, with one of the pull sounds 4043-4046. Next to the target the click starts
Eyatlalli's scene instead. Fitting every click of the capture gives a 3x3 around (1485, 9694) or
(1485, 9695): found from 1484,9694, a pull from 1484,9692 and 1487,9695. The server uses the first.
Not captured: a click level with the target on the talisman's axis (the first direction is
used) and whether the target differs per player (the Wiki says it does).

Found (ticks 1921-1947): NPC 12866 appears at (1483, 9692) with animation 10996 and sounds 4045 and
3201, and the player is thrown to (1482, 9691) (animation 9799 over 60 cycles). She talks two ticks
later; the screen shakes (sound 1678) at "The screen shakes briefly."; she leaves with animation
10998 and is gone two ticks later. In the antechamber she is NPC 12867 at (1443, 9633, 1), from
Jessamine's "Argh!" (`pmoon_quest` 20) with animation 10996. 12866 and 12867 are `pmoon_quest`
multinpcs that show as `Eyatlalli` (12869) but carry the nagua's size 3 and idle 10995, which 12869
lacks.

## Perilous Moons: the Eclipse Moon meeting

The first use of the Eclipse statue in the quest (stage 28) plays capture 1693 ticks 3150-3184 before
the fight, in the player's own copy of the 13 x 13 chunks from (1424, 9584): the Moon (13019) at
(1486, 9630) and Zuma (12859) walking up to it, the captured camera track, the Moon's strike
(animation 11022) throwing Zuma back, and the player's "Get out of here!". The stage goes to 29 and
the player is put in the arena. `Arena.MoonsOfPeril.js` offers the way in as
`moons-of-peril:before-enter`. Ours: Zuma takes no hitsplat; world clicks, movement keys and Esc are
not taken while it plays (no capture closes it). Leaving mid-scene (a logout) keeps
stage 28, so it plays again.

## Perilous Moons: the story scenes (#5161)

From capture 1693 and the Wiki, in `PerilousMoons.Quest.js`:

- **The gate:** a builder (12871, Talk-to) stands at (1435, 3121) facing north, and the two gate
  guards (13054) face south. Builder lines use the heads 12872 and 12873 and the guard's lines 13054. During
  Attala's "No! We've more than enough humans" a messenger guard (12880) comes out of the gate to
  (1435, 3125), and goes back and is removed after "Get back to your post!". Zuma leaving is a fade
  (out, controls off, stage 5 on the third tick, back in on the fourth).
- **Passing the gate and Cam Torum:** a 50-cycle fade, the player moved on the third tick. The first
  arrival sets stage 6. A plank carrier (12874) walks the main street, and each new street zone
  (`9826`, one bit per zone; count in `9827`, up to 4) has the nearest citizen or guard jeer at the
  player three ticks later. Ours uses the Wiki-sourced street NPCs, not the capture's.
- **Neypotzli:** the entrance fades (stage 8 on the second tick); tunnels and cavern doors use a
  15-cycle fade with "You follow a long and winding tunnel before emerging on the other side." Builders (12876 at the gate, 12877 in
  Neypotzli) answer Talk-to by stage. At the murals Attala walks to Zuma at (1446, 9631) over
  13 ticks, and varbit 9823 counts the murals (1, then 2).
- **The forge:** the blacksmith scene plays in the player's own copy of the forge with NPC 12882
  (forge animation 899 and sound 2725, anvil animation 8894, sparks 199), then puts the player back
  at (1448, 9582, 1).
- **The ritual:** each item placed is animation 827 with sound 2739 and an item box; the paste starts
  the ritual (stage 27): the monolith (51379) animates 11052 then 11053, with a camera shake and
  sound 1678.
- **The Moons:** a kill plays no conversation; two ticks later "Eyatlalli's voice echoes through the
  surrounding earth..." as a game message and Eyatlalli's overhead line for that Moon (another once
  all three are dead). Recs 226/01693 (three times) and 228/02278 end the message "..."; the Wiki prints a full stop.
  The stage stays 29 after the last kill, and the journal moves on to the trio then. The first of the trio's last lines after the kills sets 30; once Jessamine's and Zuma's have both
  been heard it is 31.
  Completion fades out and in before the scroll.

- **Zuma:** the quest's Zumas (13363 at the gate, 13364 in the city, 13365 in Neypotzli) show as
  12860, which the generated dialogue index does not list, so by name they got his own page (his
  post-quest talk). His Talk-to now plays the quest's variant for the stage.

Closed (recs 1693, 2278, 2282, 2287): the Neypotzli HUD (869) is open all over Neypotzli from the
glyph line (28) on, quest done included; a fade or the portal overlay closes it, it opens again
once the overlay has gone (that tick or the next, 1-4 ticks after the move), and leaving Neypotzli
closes it. Teumo's basement under Cam Torum lies inside the caverns' bounds but has no HUD (rec 3128,
rev 232: stage 36, into the basement at tick 1403 without it; the HUD's area is `neypotzli.notHud`).
A login in Neypotzli opens it (rec 2287 tick 6). At the glyph line Eyatlalli casts (10997) and a glyph (`pmoon_boss_overlay_new`, 13407)
rises on the player's tile facing south, sinks eight ticks on (10983) and is gone the tick after
(rise 10981). Ours: asking "Could you remind me what your glyphs look like?" draws the same glyph,
and the HUD is settled a tick after login.

## Open questions

- The Locate target: whether it is fixed or per player, and its exact row (see Locate above).

- Hitsplat 44 on the player four ticks after a kill (129-161): find out what it shows.
- Why the focus sometimes steps and steps back on the same tick (modelled as those glyphs lasting longer).
- How a special's pieces look to a second player in the same arena (no recording has one).
- River fishing in rev 241: how often fish come and how lanes are chosen (the captures are rev 237's click zones).
- Weapon-freeze punch damage: 9 at rev 226, 8 at 234-237.
- Late-drain scaling for Blood Jaguar entry offsets 3–44.
