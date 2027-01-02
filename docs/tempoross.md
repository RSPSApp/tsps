# Tempoross

Tempoross, the Spirit Anglers' skilling boss, built from the OSRS Wiki, live rsprox captures
(<https://rsprox.net/database>) and the rev 241 cache. It is one plugin,
`server/plugins/minigames/Tempoross.plugin.js`, which delegates to one unit per area in
`server/plugins/minigames/tempoross/`.

Status:
- **Done:**
  - the Ruins of Unkah: ferries, the rope ladder (Climb, Quick-climb, Solo-start), the lobby
    HUD and the 30-second departure;
  - a cove instance per departure, scaled to its crew;
  - the fight: intro, energy, essence, storm, submerging, enrage, win and loss, the HUD;
  - fishing spots (moving, and the jumping spot), the shrine, crates and cannons, supply
    crates, pumps, spirit pools;
  - the wave (tethering, masts and totems breaking, repairs), lightning and spreading fires,
    the torrent;
  - points, permits, kill count, personal bests; the reward pool, its net and casket;
  - the eight Combat Achievements: the subdued counts, five fires doused in one fight, a mast
    or totem repaired, both cannons on both ships loaded, a solo win with no fire, torrent or
    wave hit, ten permits from one win, and the angler outfit;
  - the `::teleports` Minigames entry and `::tempoross` developer commands.
- **Not done:** listed under "Not captured" and "Follow-ups".

## Layout

| File | What it owns |
| --- | --- |
| `Shared.Tempoross.js` | Ids, sounds, colours and helpers such as the fade and the one-per-player action. |
| `Cove.Tempoross.js` | The instance, template/instance tile mapping, what everyone in it sees, joining and leaving. |
| `Fight.Tempoross.js` | Phases, energy/essence/storm, points, the HUD, the win and the loss. |
| `Records.Tempoross.js` | Kill count, permits, personal bests (saved attributes and their vars). |
| `Spots.*` | Fishing spots, the jumping spot, spirit pools, harpooning. |
| `Cannons.*` | Ammunition crates, loading, cannon fire, stored ammo, disabled cannons. |
| `Tethers.*` | Masts and totem poles: tether, untether, repair, walking while tethered. |
| `Attacks.*` | The wave, lightning and fires, the torrent, item losses. |
| `Shrine.*`, `Supplies.*` | Cooking; supply crates and water pumps. |
| `Lobby.*`, `Hosts.*` | The ruins, ferries and departures; Forfeit and Leave. |
| `Rewards.*` | The reward pool, the Spirit Angler's net, the casket. |
| `Facts.*` | What a player knows beforehand, for the player SDK (`sdk.data.server.bossFight("Tempoross")`). |
| `Commands.*` | `::tempoross [lobby\|info\|surface\|energy n\|essence n\|storm n\|wave\|lightning\|torrent\|points n\|permits n]`. |

Data: `server/plugins/minigames/data/tempoross.json` (tiles, timings, points, loot).

## Sources

- **Wiki:** [Tempoross](https://oldschool.runescape.wiki/w/Tempoross),
  [Tempoross/Strategies](https://oldschool.runescape.wiki/w/Tempoross/Strategies),
  [Reward pool](https://oldschool.runescape.wiki/w/Reward_pool), and the pages for the
  ammunition crate, spirit pool, fires, masts, totem poles, harpoonfish and the reward casket.
  Numbers (XP, catch rates, points, permits, loot) come from the Wiki.
- **Captures:** the fight in recordings 552, 1858 (rev 227) and 3275 (rev 234). All three are
  Leagues V worlds, so they give the structure, ids, messages and timings but not Leagues
  rewards: the `human_harpoon_league_trailblazer` animation, the `smokepuff` graphic, Forager's
  Pouch messages, instant cooking and the boosted XP drops are Leagues relics. The lobby and the
  ferries come from ordinary worlds: 96, 101, 324, 326, 327, 1098, 1437, 1788, 1845, 3169, 3285.
- **The cove template moved.** In rev 227-234 the cove template was at y 2944-3008; in the rev
  241 cache it is at y 2816-2880. Every captured cove coordinate below is already moved by
  y - 128 (the ammunition crate the captures place at (3038, 2978) is loc 40968 at (3038, 2850)
  in our cache).

## Places

| What | Where (rev 241) |
| --- | --- |
| Ruins of Unkah lobby | around (3150, 2840); the rope ladder 41305 at (3135, 2840), the ferry 41311 at (3145, 2842) |
| Ferry to the lobby | Ferryman Sathwood (10610) south of Al Kharid bank, (3271, 3144) |
| Ferry back | Ferryman Nathwood (10611) at (3149, 2843) |
| Reward pool | loc 41296-41304 (by reward count), Spirit Angler 10605 at (3153, 2831) |
| Cove template | map squares (47, 44), tiles 3008-3071 x 2816-2879, all four planes |
| Player arrival | the west ship, (3035, 2852) (captures: (3035, 2979-2980) and (3038, 2981)) |

Tempoross Cove is an instance: a copy of the 8x8 chunks at chunk (376, 352). Ships, cannons,
crates, masts, totems, shrines and water pumps all come with the template; NPCs are spawned.

### Spawns (captured, y - 128)

| NPC | Tile(s) |
| --- | --- |
| Tempoross (10572 surfaced, 10573 drawing in water, 10574 submerged/whirlpool) | (3043, 2845) |
| Inactive spirit pool 10570 / spirit pool 10571 | (3046, 2843), (3046, 2853) |
| Fishing spot north 10565 | (3037, 2868), (3038, 2868), (3048, 2873), (3051, 2866), (3051, 2867) |
| Fishing spot south 10568 | (3036, 2835), (3037, 2835), (3046, 2826), (3046, 2827), (3048, 2829) |
| Fishing spot with jumping fish 10569 | at the same tiles as the others |
| Ammunition crates 10576-10579 | (3038, 2850), (3038, 2848), (3056, 2850), (3056, 2848) |
| Cannoneers 10599-10602 | (3039, 2850), (3039, 2848), (3055, 2850), (3055, 2848) |
| Captain Dudi (west, 10587) | (3036, 2852) |
| Captain Pudi (east, 10585) | (3058, 2846) |
| First Mate Deri (north, 10593) | (3043, 2869) |
| First Mate Peri (south, 10596) | (3041, 2834) |
| Lightning clouds 10580 | over the island and ships, wandering |

Locs from the template (rev 241): masts 41352 (west, (3036, 2849)) and 41353 (east,
(3058, 2849)); totem poles 41354 (north, (3044, 2867)) and 41355 (south, (3043, 2833));
shrines 41236 at (3035, 2827) and (3039, 2873); cannons 41238-41241; ammunition crate locs
40968-40971 (empty), 40972-40975 (8+ fish), 40976-40979 (15+ fish); supply crates
40964 Hammers, 40965 Ropes, 40966 Buckets, 40967 Harpoons; water pumps 41000 (Use) and 41004
(Fill-bucket).

## Ids

| Kind | Ids |
| --- | --- |
| Items | raw harpoonfish 25564, harpoonfish 25565, crystallised harpoonfish 25566, reward casket 25590, tiny tempor 25602 |
| Interfaces | tempoross_hud 437 (overlay_atmosphere), tempoross_lobby_hud 687 (overlay_hud), fade_overlay |
| Varbits | tempoross_tethered 11895 (0 none, 1 north totem, 2 west mast, 3 east mast, 4 south totem); tempoross_current_points 11897; tempoross_rewardpermits 11936 |
| Varps | total_tempoross_kills 2934 |
| Client scripts | 4074 HUD update; 4068 wave overlay show; 4069 wave overlay hide |
| Seqs | tether 8868, tether loop 8869, untether 8870, cannon firing 8871/8872, lightning cloud 8875-8881, torrent 8882, disabled cannon 8883/8884, torrent electric shock `human_killerwatt_electricshock` 3170; boss spawn 8897, ready-to-whirl 8900, whirl-to-ready 8901, tidal wave 8902, torrent cast 8903, death 8904, lightning cast 8905, enraged transition 8906, enraged spawn 8908 |
| Spotanims | fishing spot splash 3, stunned cannoneer `stunned_thieving` 245 (height 124), harpoonfish projectiles 525 (cooked) / 528 (raw) / 1837 (crystallised), torrent electric shock `skeleton_killerwatt_electricshock` 560, impact 1838, fire spread 1839, fire spawn 1840, torrent 1841/1842, water splash 1843, tether 1844/1845/1846 |

The masts and totem poles are multilocs on varbit 11895: a player tethered to that site sees
"Untether" (40998 mast, 41012 totem), everyone else "Tether" (40999, 41233). A broken site is a
different loc put in its place: "Damaged mast" 40996/40997, "Damaged totem pole" 41010/41011,
each with "Repair".

## The HUD (script 4074)

Sent on every change while the fight HUD is up, with 15 arguments:

| Arg | Meaning |
| --- | --- |
| 0 | true before Tempoross surfaces (the bars show the surfacing countdown) |
| 1 | points (red below 2,000, white from 2,000) |
| 2, 4 | energy and its maximum |
| 3, 5 | essence and its maximum |
| 6 | storm intensity, out of 350 |
| 7-10 | the four tether sites are whole (1) or broken (0) |
| 11-14 | fire warnings on the four areas (shown when 1) |

Energy and essence are stored ten times the Wiki's numbers (a cooked fish takes 150). Each
player's contribution follows the Wiki/Mod Squid approximation quoted in #2455: 2,600 energy
and 2,500 essence solo, falling linearly to 1,800 and 1,700 per player with 40. The captures'
solo HUD reads 2683/2492, which those numbers round, and that solo maximum is the anchor used
here; this is an approximation, not the exact OSRS formula.

## The fight (captures)

- **Boarding:** Solo-start: +2 `human_reachforladder`, +3 "The Spirit Anglers weigh anchor and
  sail you out to face Tempoross.", jingle 171, sound 2163, the lobby HUD closes, the fade-out
  opens; +10 the player is in the cove. Two ticks after the screen fades back in the fade closes, as
  the ferry's does (rsprox.com 6667abd0d5054cbab79cf729616d2525 t78-80, 66aab5f08d794d8da3f4b57b4e02ca7e t15980-15982).
- **Intro:** the HUD opens 3 ticks after arrival with arg 0 = true. The hosts say "Tempoross
  will surface soon, prepare yourselves!". The countdown bar rises 2 a tick from 130 to 240,
  then (about 60 ticks after arrival) "Tempoross has surfaced, keep those cannons firing!" and
  the bars show the real energy and essence.
- **Storm:** intensity rises 1 a tick from 0 while Tempoross is up. At 350 the fight is lost.
  It resets to 0 when Tempoross submerges.
- **Wave:** "A colossal wave closes in..." (red) with sound 2165, Tempoross becomes 10573; the hosts say
  "Tempoross is drawing in water, prepare yourselves!"; +2 script 4068 (300); +13 the wave hits:
  tethered players get "...the rope keeps you securely upright as the wave washes over you."
  and 10 points, Tempoross is 10572 again with seq `fsb_spawn`, water splashes (1843) and debris
  locs 41292-41295 appear. Untethered players are knocked down: "...the wave slams into you,
  knocking you to the ground.", a same-tick teleport up to five tiles along the eight-way octant
  away from the boss base (3043,2845), stopping at the first blocked tile, with
  `human_knockdown_loop` (7211) and facing the boss; a player already at an edge stays put but
  still plays the animation, and the loss line ends "to the waves." (rev 241/242 captures). Two ticks later, with the tethers,
  every knocked-down player plays human_getup (534; 60/60 in recordings 1001529, 1001553, 1001559, 1001563, 1001799, 1001832), also if
  the fight is lost meanwhile, so the player can walk off (#7131).
  Untethering sends script 4069 (60). If Tempoross submerges before
  the hit, there is no hit, but everyone still gets 4069 so the overlay closes (no capture of
  that case).
- **Lightning:** "A strong wind blows as clouds roll in..." (red); a cloud's shadow
  (41006) shows below it; +13 Tempoross plays `fsb_lightening_cast` (8905); then fires (NPC 8643 "Fire" with loc 37582 on its 2x2) start.
- **Torrent:** on cast (tick 0), players near the targeted cannon receive `"A charged torrent of water surges towards a nearby cannon..."` (red, verified up to Chebyshev distance 7 in [rev 241 `46bc97e1a44c43adb87f487620a1d30c@291`](https://rsprox.com/recordings/46bc97e1a44c43adb87f487620a1d30c/?from=291&to=297#t291); not sent off the ship at distance 9 in [rev 243 `3212c143aa564f4fabfcd0c9214a32e0@2500`](https://rsprox.com/recordings/3212c143aa564f4fabfcd0c9214a32e0/?from=2500&to=2506#t2500)), Tempoross plays `fsb_torrent_cast` (8903) with map graphic 1841 at `(3047, 2849)`, area sounds `fishboss_torrent_appear` (4957) and `waterwave_cast_and_fire` (213) (range 30, at `(3047, 2855)` for north cannons and `(3047, 2843)` for south cannons), and projectile 1842 from that same edge tile to the inboard side of the targeted ship (`(3041, 2851)` / `(3041, 2846)` west, `(3053, 2851)` / `(3053, 2846)` east). On cast +4 and +5, the targeted cannoneer (`10599-10602`) is electrocuted with `human_killerwatt_electricshock` (3170), `skeleton_killerwatt_electricshock` (560), and area sounds `killerwatt_electrocutes` (577, +4) then `killerwatt_electrocute` (581, +5, range 5). On +6 the cannon disables for 24 ticks (`41242-41245` -> `41238-41241` at +30) with area sound `hal_sep_lightning_trap_3` (4386, range 6) at the cannon's tile, its cannoneer pulses `stunned_thieving` (245, height 124) every 2 ticks on +1..+25 after impact, and every player within Chebyshev distance 1 of that cannon's ammunition crate (loading or not, matching Wiki Trivia and 144/144 vs 0/25 tracked at distance 2 across 31/31 decoded impacts, e.g. non-loading rev 243 [`3212c143...@2506`](https://rsprox.com/recordings/3212c143aa564f4fabfcd0c9214a32e0/?from=2500&to=2510#t2506) and [`60cab166...@1504`](https://rsprox.com/recordings/60cab166a5444f83af39e903199cbed7/?from=1498&to=1508#t1504)) gets `"The surge of lightning arcs from the cannon into you..."`, plays `3170` + `560` on impact ticks +0 and +1, and is stunned for 4 ticks before moving/loading again on +4 (31/31 hits across 19 normal-world rev 241-243 captures, e.g. [rev 241 `46bc97e1...@664-674`](https://rsprox.com/recordings/46bc97e1a44c43adb87f487620a1d30c/?from=664&to=695#t670), [rev 242 `f3b3009c...@6180-6211`](https://rsprox.com/recordings/f3b3009c4cee42759b7ed514844d7f58/?from=6180&to=6212#t6186), [rev 242 `8d814646...@1850-1860`](https://rsprox.com/recordings/8d814646c32d4f7f86d09253c09aa971/?from=1850&to=1862#t1856), [rev 242 `e0b3f752...@12118-12128`](https://rsprox.com/recordings/e0b3f7529ba940e1a44e0531cbc12f83/?from=12118&to=12130#t12124)).
- **Surfacing:** the first rise plays `fsb_spawn` (8897); every rise after a submerge plays
  `fsb_whirl_to_ready` (8901).
- **Submerged:** when energy reaches 0: "Tempoross is vulnerable!" (cyan) with sound 2742, Tempoross becomes
  10574 with `fsb_ready_to_whirl` (8900), the hosts say "Tempoross has submerged, fish from the
  whirlpools!", 11 ticks later the pools become 10571. The storm resets. Energy stays at 0 for
  those 11 ticks, then comes back 35 a tick (solo: full in 77 ticks); at full it surfaces again
  with 8901 ("Tempoross has surfaced, keep those cannons firing!") and the pools go inactive.
- **Enraged:** after the third surfacing: "Tempoross has gathered too much energy. The storm is
  out of control!" and the hosts say "Tempoross has gathered too much energy!". The first
  enrage plays `fsb_enraged_transition` (8906) on the ready form, then five ticks later becomes
  10575 with `fsb_enraged_spawn` (8908); later enraged surfacings are 10575 + 8908 directly.
- **Win:** essence 0: "The skies clear as Tempoross retreats to the depths." (pink), "The
  Spirit Anglers will ferry you back to the Ruins of Unkah in 20 seconds.", "Subdued in
  <time>. Personal best: <time>.", "Points: <n>. Personal best: <n>.", "Reward permits: <n>.
  Total permits: <n>.", "Your Tempoross kill count is: <n>.", jingle 288 (a win short of 2,000 points has its own
  permit line and no kill, see "Message types"); the hosts say
  "Tempoross has retreated to the depths!". Tempoross plays `fsb_death` (8904) and the hosts turn into their
  victory variants (10586, 10588, 10595, 10597, with "Leave"). A tick later the hosts and the
  cannoneers cheer (862); then the hosts dance every 5 ticks (`emote_dance` 866 or
  `emote_dance_scottish` 2106) and each cannoneer cheers again every 5-9 ticks. After 31 ticks: mesbox "Victorious, you sail back to
  the Ruins of Unkah to prepare for the next encounter...", then Captain Pudi: "Excellent work
  out there! The seas are safe for a little longer thanks to you!".
- **Loss:** mesbox "The force of Tempoross' storm forces the Spirit Anglers to sail back to
  safety...", jingle 289, then Captain Pudi: "Argh, we let that storm grow too fierce... As soon
  as it's safe we'll 'ead straight back out!".

## Interactions (captures)

| Action | Response |
| --- | --- |
| Harpoon a fishing spot | "You start harpooning fish."; on a catch "You catch a harpoonfish!", +5 points (see "Tick rates") |
| Harpoon a jumping spot | as above; on a bonus: "You manage to catch an extra harpoonfish as it jumps out of the water." |
| Cook-at the shrine | `human_cooking`, sound 2577; every 3 ticks "You successfully cook a harpoonfish.", +10 points |
| Fill a crate | "You start loading harpoonfish into the cannon."; every 2 ticks `human_cooking` (delay 1), sound 4959, one fish out, +65 points cooked / +20 raw; next tick the cannon's `loc_anim` 8871 (8872 on the east ship), area sounds 4949/4945 and projectile 525 from the cannon's muzzle tile ((3040, 2851), (3040, 2847), (3054, 2851), (3054, 2847)) to the middle of Tempoross (3047, 2849), start height 57, end 90, 100 cycles, with impact 1838 sent alongside (delay 100, height 24) |
| Fill a crate with no harpoonfish | mesbox "You need to catch some harpoonfish first." a tick after the click (13 on `rsprox.com`, e.g. `33c7506e` t3529-3530, `4399f2c5` t323) |
| A fire takes the loader's last harpoonfish | mesbox "The cannon is full." at the next load, two ticks after the last one, to that player only (8 on `rsprox.com`, e.g. 242/911784 t7344, 243/920759 t301). Loading the last one says nothing (626 loads) |
| Fill after the fight is won | mesbox "The cannons aren't needed anymore." |
| Tether | `human_bone_sacrifice`, spotanim 1844, sound 1439 (2 loops), varbit 11895 set; +2 spotanim 1845 looping; "You securely tether yourself to the mast." / "...to the totem pole.". Without a rope or complete Spirit Angler outfit: game message `"You need a rope or must be wearing a complete Spirit Angler outfit to tether yourself to the <mast|totem pole>."` plus `OBJECTBOX_DOUBLE` (interface 11, Rope 954 + Spirit angler headband 25592) ([rev 243 `ac6a503575c8445fb84175431d244b4b@4187`](https://rsprox.com/recordings/ac6a503575c8445fb84175431d244b4b/?from=4186&to=4188#t4187)) |
| Untether | `human_pickuptable`, spotanim 1846, sound 2247, varbit 0; "You untether yourself from the mast." |
| After a wave | tethered players are untethered 2 ticks after the hit (captured at +2; done for them, not by a click) |
| Walk while tethered | "You must untether yourself to move away." |
| Repair | `human_poh_build`, sound 938, "You repair the mast." / "...the totem pole."; with an Imcando hammer, main or off-hand, worn or in the pack, `human_poh_build_imcando_hammer` ([`50fb21eb` t2909](https://rsprox.com/recordings/50fb21eb09d34b6d9b3434a8d1e00634/?from=2907&to=2912#t2909), revision 242, normal world 422); 40 points, and Construction XP of 4 x the level for the owner of a house only (Wiki, Mast: since 29 March 2021); without a hammer: mesbox "You need a hammer to repair the mast."; clicked again while repairing: game message "You're already repairing that." and the running repair goes on ([`d02b7091` t2664](https://rsprox.com/recordings/d02b70914fed4bcdbca06ced647950ac/?from=2661&to=2665#t2664), revision 241, normal world 422) |
| Douse a fire | `skip_throw_bucketofwater`, sounds 1733 and 2412, "You extinguish the fire.", bucket of water to bucket, +40 points; without water: game message `"You need a bucket of water to put out the fire."` (rev 241-243 normal captures, e.g. [rev 241 `0e9d7f0c...@1021`](https://rsprox.com/recordings/0e9d7f0cbea341f4b39a64ff2903516f/?from=1018&to=1025#t1021)). Clicked while standing in the fire, the player steps out of it first (rsprox 227/00552 tick 18225). A bucket of water used on it also douses. |
| Standing in a fire | every 2 ticks: "You lose some <col=ff9e7a>fish</col> and a <col=ff9e7a>Bucket</col> to the fire." (the items lost named in that colour) |
| Harpoon a spirit pool | "You start harpooning fish."; per scatter "The glowing fish scatter, shedding their magical scales.", +55 points |
| A supply crate | "You take a Hammer from the crate." / "You take some Buckets from the crate." |
| Fill-bucket at a pump | one bucket a tick until none are empty, each with `human_pickuptable`, sound 4950 and "You fill the bucket with water." (captures 552, 1858) |
| Points reach 2,000 | "You have earned enough points for a reward permit." |
| Ferry (Sathwood) | fade, +4 teleport to (3148, 2842), "You ride the little boat south to the Ruins of Unkah.", jingle 171, sound 2163; the same after agreeing to it in his talk |
| Ferry (Nathwood) | +3 teleport to (3272, 3143), "You ride the little boat north to Al Kharid." |
| Lobby ladder Quick-climb | +3 teleport to (3134, 2840) |
| Lobby HUD (687) | "Players Ready<br><col=ffffff>None</col>" / "<n>", "Next Departure<br><col=ffffff>Awaiting players</col>" / "<n> seconds" |

## Message types

On `rsprox.com` every hit read for these lines (up to 400 a line) is one type, on normal worlds in rev 241-243:

- **Spam (the player can filter them):** "You fill the bucket with water." ([`6667abd0`](https://rsprox.com/recordings/6667abd0d5054cbab79cf729616d2525/?from=23&to=25#t24) t24), "You start loading
  harpoonfish into the cannon." ([`6667abd0`](https://rsprox.com/recordings/6667abd0d5054cbab79cf729616d2525/?from=250&to=252#t251) t251), "You extinguish the fire." ([`6667abd0`](https://rsprox.com/recordings/6667abd0d5054cbab79cf729616d2525/?from=1778&to=1780#t1779) t1779), "You securely tether
  yourself to the ..." ([`6667abd0`](https://rsprox.com/recordings/6667abd0d5054cbab79cf729616d2525/?from=198&to=200#t199) t199), "You untether yourself from the ..." ([`6667abd0`](https://rsprox.com/recordings/6667abd0d5054cbab79cf729616d2525/?from=203&to=205#t204) t204), "You repair the ..."
  ([`f3b3009c`](https://rsprox.com/recordings/f3b3009c4cee42759b7ed514844d7f58/?from=9707&to=9709#t9708) t9708), "The Spirit Anglers weigh anchor and sail you out to face Tempoross." ([`6667abd0`](https://rsprox.com/recordings/6667abd0d5054cbab79cf729616d2525/?from=68&to=70#t69) t69), "You ride
  the little boat south to the Ruins of Unkah." ([`66aab5f0`](https://rsprox.com/recordings/66aab5f08d794d8da3f4b57b4e02ca7e/?from=15975&to=15977#t15976) t15976), the fishing
  spot lines, the spirit pool's "The glowing fish scatter, shedding their magical scales." ([`6667abd0`](https://rsprox.com/recordings/6667abd0d5054cbab79cf729616d2525/?from=418&to=420#t419) t419)
  and the reward pool's ordinary loot, "You found some loot: ..." (soaked pages and uniques are game messages).
- **Game messages:** the warnings, the wave's two results, the cannon's shock, the losses, the refusals, "You take
  a Rope from the crate.", the permit lines and the rest of the end-of-fight lines.

Three more lines have no hit there but are in older captures on `rsprox.net`, and are spam too: "You ride the little
boat north to Al Kharid." (3169, rev 232, an ordinary world: 2 of 2), "You successfully cook a harpoonfish." (552 and
1858, rev 227, Leagues V: 249 of 249) and the forfeit's "You sail back to the Ruins of Unkah." (552: 2 of 2).

A win that earns a permit says "Reward permits: <col=ef1020>1</col>. Total permits: <col=ef1020>1</col>."; one short
of 2,000 points says "You didn't gain enough points to earn a reward permit. Total permits: 0." instead, with no
colour ([`0e9d7f0c`](https://rsprox.com/recordings/0e9d7f0cbea341f4b39a64ff2903516f/?from=718&to=720#t719) t719, 1,935 points).
Such a win is no kill either: 0 of 41 of them (1,460-1,990 points, 19 recordings) sent "Your Tempoross kill count is:"
or raised `total_tempoross_kills` (varp 2934), against 183 of 183 wins from 2,000 points. The personal bests and the
jingle still come. The kill-count Combat Achievements follow the count: [`f3b3009c`](https://rsprox.com/recordings/f3b3009c4cee42759b7ed514844d7f58/?from=4741&to=4743#t4742)
logs in with 2 kills, wins three times without a permit, and gets Tempoross Novice at kill 5 (t4742) and Tempoross
Champion at kill 10 (t8624). Ours: such a win also gives none of the other tasks decided at the win (Dress Like You
Mean It, Why Cook?, The Lone Angler) and no league credit, which no recording shows either way.

## Tick rates

The captured fights ran the Raging Echoes relic that makes fishing attempts 1 tick faster and
cooks half the catch, so their fishing is quicker than on a normal world:
- **Harpooning harpoonfish:** a roll every 3 ticks (captured every 2, one faster).
- **Spirit pool:** normal-world captures 1001559 and 1001832 show a scatter every 4 ticks, matching
  the Wiki's "3% every four ticks" run-energy timing. League captures 552, 1858 and 3275 show a
  scatter every 2 ticks. Animal Wrangler's one-tick speedup predicts a 3-tick interval from the
  4-tick base, leaving the League's additional reduction to 2 ticks unexplained and unmodeled.
- **Cooking at the shrine:** every 3 ticks (capture and the Wiki's 3-tick harpoonfish).
- **Filling a crate:** a fish every 2 ticks (capture; no relic touches it).

## Wiki numbers

- **XP** (base Fishing level L): catching a harpoonfish floor(450 + 550 (L - 35) / 64) / 100
  below 70 and floor(890 + 110 (L - 70) / 29) / 100 from 70; filling a crate ten times that per
  fish; a spirit pool scatter 1.1 times it. Crystallised fish give 20% more for filling.
- **Catch chance:** low 170 / high 255 (dragon 178/267, crystal 187/280) out of 256; the jumping
  spots give a bonus fish half the time.
- **Infernal harpoon:** a charged one fishes as a dragon harpoon and cooks 1 in 3 harpoonfish as
  they're caught (the cooked fish is kept): 5 Cooking XP (half the shrine's 10) and one charge a
  cook, no shrine points. The jumping spot's bonus fish rolls its own cook. An uncharged one
  fishes as a dragon harpoon only.
- **Damage:** raw and crystallised 10 energy, cooked 15. A spirit pool scatter deals 8-12 essence
  in captures 552, 1858 and 3275, including at Fishing 40-42; the Wiki confirms a maximum of 12
  and that boosts don't help.
- **Points:** fish 5, cook 10, load raw 20 / crystallised 20 / cooked 65, repair 40, douse 40,
  survive a wave 10, scatter 55. Capped at 32,000.
- **Permits:** 1 at 2,000 points, +1 per 700 more; the remainder is a linear chance at one
  more.
- **Attacks** only above 10% energy. A wave breaks each tether site with 15-25% chance
  (scaling with the storm). Fires take a hammer, rope, bucket, bucket of water or fish every 2
  ticks; each fire spreads twice; a wave puts every fire out.
- **Reward pool:** 1 reward per 3 ticks with Net, 5 with Big-search; 10 Fishing XP each;
  rolls by base Fishing level (tables in `server/plugins/minigames/data/tempoross.json`).

## Not captured (ours, from the Wiki's descriptions)

- **An untethered player hit by a wave:** they lose one tool and 1-3 harpoonfish; how many fish
  is ours, and the loss line follows the captured "to the waves." A player stood between the
  ammunition crates is not pushed (Wiki), though they still lose items.
- **Fires:** a fire takes one tool and 1-3 harpoonfish every 2 ticks; how many fish is ours.
- **Lightning:** eight strikes, one tile from each of eight recorded groups: three on the north
  island, three on the south island and one on each ship, wherever the players stand (rev
  241-243 recordings, 510 shadow events; #7131). Each tile is picked as often as it was recorded.
  Live also lit 27 rare tiles (once or twice each, now in their nearest group). With these groups,
  35 of 510 events lit two tiles of one group (10 of them two busy tiles, the rest a rare tile beside a
  busy one), which ours does not. A cloud NPC is spawned over each strike for its animations (live moves its
  wandering clouds there instead).
- **Torrent:** a quarter of the gaps between attacks get one, aimed at a cannon being loaded
  if any (frequency remains unconfirmed). The warning uses Chebyshev `<= 7` from the targeted
  cannon, which matches most positions (warned at 7 in rev 241 `46bc97e1@291`, unwarned from 8+
  off-ship), except four casts at the south-east cannon `(3054, 2846)` where players standing on
  the south approach at `(3052, 2840)` or `(3054, 2842)` (Chebyshev 4-6) received no warning
  (rev 242 `911817@2866`, `e0b3f752@9775`, rev 243 `3212c143@3714`, `923240@327`); the exact
  deck/approach rule for those south-east tiles is not yet derived.
  Its 1842 projectile uses `startHeight: 90, endHeight: 0` because live's `startheight=0, endheight=0, angle=127` threw the projectile out of view in our renderer.
- **Spirit pool damage:** 80-120 stored (8-12 essence) per scatter, matching captures 552, 1858
  and 3275; the Wiki confirms the maximum of 12.
- **Energy regeneration for a crew:** every captured fight is solo (35 a tick of 2683). Ours
  scales it with the maximum, so any crew gets the same 77 ticks; a flat 35 gave a crew of
  several minutes of essence fishing.
- **The jumping spot:** rev 241-243 recordings (~1,400 spawns; #7131): the first of a game comes
  5-17 ticks after Tempoross first surfaces, the next 70-80 ticks after the last fell due, and each
  lasts 40-45 ticks. The timer keeps running while Tempoross is under and a spot that falls due
  then is skipped, so after a resurfacing the next comes when the timer next falls due (156
  resurfacings: 141-158 or 219-229 ticks after the last spot before the submerge). A spot that is up
  goes 1-4 ticks after "Tempoross is vulnerable!" (142 cases; Wiki: "these disappear when Tempoross
  goes under"). Ours does the same, uniform in each range.
- **Enraged storm:** 12 a tick, so the loss comes ~30 ticks after the enrage, as captured.
- **Messages with no capture:** "The crate holds <n>
  harpoonfish waiting to be fired." / "The crate is empty.", "You need a bucket to fill with
  water.", "You have no raw harpoonfish to cook.", "You need a harpoon to fish here.",
  "There are no rewards for you to find in the reward pool.".
- The crystallised harpoonfish projectile and the east ship's views.

## Follow-ups

- Item perks the loot gives: tome of water charging, fish barrel, tackle box, spirit flakes'
  extra fish (if not already in tsps).
- Harpoon special attacks.
- The Retired sailor's Exchange menu, the hosts' Talk-to variants in the cove.
+
+## The Retired sailor's exchange

Using an item on the Retired sailor (npc 10612 at the Ruins of Unkah) trades it for 25 soaked
pages with its box (Wiki, Transcript:Retired sailor). Only the empty tome's box ("You exchange
a tome for 25 soaked pages.") and the refusal ("No thank you.", for any other item) are in the
transcript's item-on section; the barrel and tackle box lines ("You exchange a barrel for
25 soaked pages.", "You exchange a tackle box for 25 soaked pages.") are borrowed from its
Exchange interface section, and the big harpoonfish has no recorded line, so its box follows
theirs (ours). His Exchange menu (cache op3) opens the same trades as an interface; that
interface is not built yet.

## The Spirit Angler stats board

The board by the Ruins of Unkah dock entrance (loc 41314, "Spirit Angler stats": View) opens
interface `tempoross_stats`: the reader's total completions, fastest completion, best points
and total rewards claimed, then the world's total completions and fastest completion (Wiki,
Spirit Angler stats). The personal rows are the records the fight already keeps (kill count,
best time, best points, permits claimed); the world's are kept in
`data/saves/tempoross-stats.json`. The fastest rows follow the fight's personal-best rule -
every win updates them, permit-less wins included - while completions count only counted
kills, as the kill count does. No recording reads the board, so the number and time formats
follow the Araxxor board's recording, as Amoxliatl's tablet does, and an unset time keeps
the cache's "-".

## Bots

The `tempoross` bot script (`plugins/bots/bot-scripts/minigames/Tempoross.BotScripts.js`) plays whole fights through the
player SDK, alone (`tempoross_solo`) or as a crew (`tempoross-team`): it fishes, cooks and loads what his energy calls for, ties
itself down before a wave, mends, puts out fires, harpoons the spirit pool and empties the reward pool into the bank. Below 10%
energy he sends no attacks, so it fills its bag then and opens the next phase with it. Tests: `server/tests/tempoross-bot.test.cjs`.
