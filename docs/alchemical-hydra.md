# Alchemical Hydra

Code: `server/plugins/bosses/alchemicalhydra/` (Common, Lair, Combat, Fight, Kills), data in
`server/plugins/bosses/data/alchemical-hydra.json`. This page holds the capture facts the fight
relies on. Behaviour the [Wiki](https://oldschool.runescape.wiki/w/Alchemical_Hydra/Strategies)
states (max hits, damage, poison, the phase thresholds) follows the Wiki. Where a recording
disagrees with a Wiki value, the Wiki is used and the recording is listed as a **recorded
difference** (chosen under the Wiki-first rule before #7980; see
[sources.md](https://github.com/RSPSApp/tsps/blob/main/server/docs/agents/sources.md)).

The recordings are the user's own rsprox captures 1000143, 1000471, 1000473, 1000480 and 1000497
(revision 227, December 2024, 150+ kills from kill counts 1 to 99, two accounts). They are indexed in
the rsprox index. Ticks below are counts of events across them.

## Reach and movement (issue 6284)

- The Hydra (6x6) stays where it is while the player is within **4 tiles of its footprint**, and
  walks toward them at 5 or more. Measured against the player's tile on the previous tick (NPCs
  move first): it stays on 13,643 of 13,773 ticks at distance 4 and walks on 1,654 of 2,078 at 5.
  Most of the rest are its form changes and the flame special.
- It walks and attacks on the same tick.

## Attacks

- Every 6 ticks, 4 once enraged.
- **Pattern:** three basic attacks a style, then the other style. The count carries over a phase
  change (a phase ending on its first ranged attack opens "R, switch, M, M, special").
  `hydra_stage_N_switch_attack` (9111-9113) plays 3 ticks after the third attack of a style, also
  before a special. A phase's 4th attack is its special, then every 10th (nine basic attacks
  between), seen in 30 runs past the second special. Enraged, the style alternates every attack,
  the first opposite the last. Its poison is thrown with `hydra_stage_4_attack_ranged` and doesn't
  change the style.
- **Projectiles:** serpentine fires 2 a style, electric 2 magic and 1 ranged, flame and enraged 1
  (5,671 attacks). Each projectile is one hit. Flights start at cycle 30 and end at
  **40 + 5 per tile** (Chebyshev) from the Hydra's south-west tile to the target (2,786 flights, no
  exception). The hit shows `floor(end / 30)` ticks after the attack (an 85-cycle flight hits on
  the 2nd tick). The first head's flight starts at height 30, the second's at 35, ending at 16.
- **Heads:** the launch tile depends on how the Hydra faces the target. Magic comes from the head
  45 degrees to its left, ranged from 45 degrees to its right, on the footprint's edge (table
  `projectiles.heads`). A second head launches from the same tile pulled into the inner 4x4.
- **Max hits:** the Wiki infobox, per style. The electric magic is 17 per head (114 recorded
  electric magic hits never pass 17, while its ranged hits reach 31, or 45 empowered). So the
  infobox's electric "35" is its ranged attack and "26x2" its empowered magic.
- **Sounds:** magic 4083, ranged 4120 (on the target, delayed to the landing, range 1); switch 4106.

## Vents

- The three geysers (`hydra_geyser` 8279) erupt together every **8 ticks** of the world's clock
  (3,856 of 3,863 gaps). They keep going between Hydras and stop while nobody is in the chamber.
  `hydra_geyser_off` (8280) follows 5 ticks later. Sound 4078, delay 38, range 10, on each vent.
- **2 ticks after the eruption**, a vent tile **inside** the Hydra's 6x6 footprint counts (934 of
  934 messages; a vent a tile outside it never does):
  - its phase's colour, while shielded: the shield goes, "Roaaaaaaaaaaar!" (sound 4076), and
    "The chemicals neutralise the Alchemical Hydra's defences!". This happens once a phase.
  - any other vent: "The chemicals are absorbed by the Alchemical Hydra, empowering it further!",
    every eruption, the enraged form included.
- While shielded, a player's hit that lands shows "The Alchemical Hydra's defences partially absorb
  your attack!" on the attack's tick.
- The shield also takes three quarters off a thrall, a recoil, Vengeance and the explosions of the League relic Flask of
  Fervour (Wiki, Flask of fervour (item): reduced damage, normal if lured over the correct vent; the figure is the shield's).

## Phase changes

- At the threshold the Hydra becomes `hydraboss_pN_transition` with `hydra_stage_N_death`. It
  becomes the next form with `hydra_stage_N+1_spawn` after **2** ticks out of serpentine (142 of
  157 changes; otherwise 3), **1** out of electric (134; otherwise 2), and **2** out of flame (86;
  71 took 3).
- Attacking it meanwhile gives "You cannot attack the Alchemical Hydra as it changes form!".
- Its first attack comes 6 ticks after the spawn sequence, 4 once enraged. "The Alchemical Hydra
  becomes enraged!" shows on the enraged spawn tick.

## Poison (serpentine, enraged)

- Five blobs (`hydraboss_pools_proj` 1644, heights 40 to 31), the first on the player's tile, the
  others on tiles within a few tiles of it. Flights run 30 to **60 + 10 per tile**, each with sound
  4135 (range 5) at its landing, and `hydraboss_pools_splash` delayed to the landing.
- They land 3 ticks later (`hydraboss_pools_landing_<angle>`), and the pool
  (`hydraboss_pools_landed_<angle>`) shows a tick after that.
- The pool is the blob's own tile: players standing next to a fresh pool took nothing on 363 of 376
  ticks. It hurts on each of the 13 ticks after it shows (all 56 recorded ticks stood in), and
  never from the 14th.
- Enraged it throws **one** blob while the flame phase's fire blockers stand (94 of 98) and five
  once they are gone (53 of 55). This is the Wiki's "if fires from the previous phase are still
  present".
- **Recorded difference:** pool ticks hit 2-7 in the recordings; the Wiki's "up to 12" is used.

## Lightning (electric)

- `hydraboss_lightning_caster` (1664) flies 30 to 40 + 5 per tile onto (1367, 10267) every time,
  and shows there at height 255.
- 3 ticks later four `hydraboss_lightning_travel` (1665) flights leave it (start 15/45/75/105, end
  30/60/90/120), one to a random tile of each quadrant's 3x3 block (x 1360-1362 or 1371-1373,
  y 10261-10263 or 10272-10274), in a random order.
- Each current then shows `hydraboss_shockwave` (1666, sound 3887, range 3) on its tile once a
  tick, from one tick after its flight, stepping a tile toward the player each tick, for 12 ticks.
- Reaching the player: a hit, "<col=ff0000>The electricity temporarily paralyzes you!</col>", and
  the current is gone. A player who clicked on the hit tick first moved 3 ticks later, every time.
- **Recorded difference:** hits are 8-17; the Wiki's 22 is used.

## The bind (lightning and fire)

- Both the lightning's paralysis (3 ticks) and the fire's stun (7 ticks) are a bind: the Wiki's
  currents "will bind the player", the stunned player "can still attack it", and in the chamber
  "Teleports will still work". It is the engine's freeze timer, so it runs out on its own count;
  a later bind extends one still running, never shortens it. Before issue 6432 it was a movement
  block, released by a wall-clock check that the tick task nearly always failed: the player stayed
  stuck (no walking, teleports or door) until the next bind released it.
- Ours: being the engine's freeze, the bind shows the "Bound." buff (script 5931) with its
  countdown. Recordings 1000143, 1000471 and 1000480 run no script 5931 during the Hydra's binds,
  so live may not show it.

## Fire (flame)

- The Hydra walks to its spawn tile (1364, 10265), diagonal steps first. A player in the way doesn't
  stop it; one left under it when it arrives is pushed out to a random side (the Wiki: "forced out
  in a random direction"; the side picked is ours). The tick it arrives,
  `invisible_type8_blocking` (26209) covers its footprint, and a tick later "The Alchemical Hydra
  temporarily stuns you." shows (104 of 104). A stunned player first moved 7 or more ticks later.
- `hydra_stage_3_attack_special` plays three times, 3 ticks apart (blockers +3, +6, +9). The
  Hydra faces 15 tiles out (`face_coord`). From the player's diagonal the first breath is turned
  45 degrees clockwise and the second 45 degrees counter-clockwise: a player NW gets north then
  west, NE gets east then north (83 of 83 runs; none recorded from the south).
- Each of those two breaths is a wall **4 wide** (the footprint's inner four columns or rows) and
  **8 long** out of that side, with `hydraboss_fire` (1668) delayed 45 + 5 per tile.
  `hydraboss_fire_travel` (1667, 30 to 45) flies from footprint tile (+1, +4) onto the first row,
  and sound 4099 plays per row (range 15 for the first, 10 after).
- The third breath faces the diagonal itself and starts a tracking fire on the footprint's
  corner-adjacent tile (sound 4133). The fire follows the player for up to 11 ticks, sometimes
  two tiles in one tick (15 cycles apart). It hits on reaching their tile: "The fire scorches you
  leaving a lingering burn...".
- The burn: "You continue to suffer from the burn." at 5, 10, 15 and 20 ticks after the scorch, each
  with a hit of 5, then "The burn clears up." at 25.
- The next attack comes **12 ticks** after the third breath, every time it wasn't cut short by a
  phase change.
- The blockers turn into `invisible_type8_nonblocking` (29733) 56 ticks after they came (30 of 70
  runs). The rest were cut short by the kill or a phase change.
- **Recorded difference:** fire hits are 9-17; the Wiki's 25 is used.

## Death and kill

- At 0 hitpoints the enraged form plays `hydra_stage_4_death` (8257, sound 4080). 3 ticks later it
  becomes `hydraboss_finaldeath` playing `hydra_death` (8258), and it is removed 7 ticks after
  that (155 kills).
- On the removal tick: "Fight duration: ..." (counted from the Hydra's first attack), then "Your
  Alchemical Hydra kill count is: N.", then the Combat Achievements its count or time finishes, then
  its loot (all 155 kills have the loot on that tick; 227/910506 t8642 and 910530 t14516 a task before it).
- The Combat Achievements about how it was fought come with the killing hit, 10 ticks before the
  removal (227/910504 t10027, 10230, 10463, 11057 and 15512, 910530 t14870). No Pressure is not in a
  recording and is told with them.
- The Slayer credit comes with the killing hit too: 1,320 experience and one off the task (153 of the 155
  kills, such as 227/910176 t494 and 910504 t10027). A Konar task's brimstone key lies with the loot.
- A player who has left the chamber before the removal (its door opens with the killing hit) gets the
  lines on that tick all the same, and the loot under them (ours: no recording shows it).
- The next Hydra stands there 42 ticks after the removal on a main world (227/910176 t504 and t795; the
  Wiki infobox says 43) and 12 after on a Raging Echoes world (all 152 recorded there).

## Brimstone ring pieces

- The Wiki (Alchemical_Hydra#Drops): "a brimstone ring piece rate follows the formula
  1/(180 / ...) = 1/181.07", tried after the dragon thrownaxe, dragon knife, claw, tail and leather,
  and "The order in which players receive the items is: Hydra's eye, Hydra's fang and finally
  Hydra's heart." The export lists each piece as its own 1/181.1 pre-roll (the effective rate);
  NpcDrops makes them one 1/180 roll (`correctAlchemicalHydra`), which the other uniques' misses
  bring to the Wiki's 1/181.07 a kill, and `Loot.AlchemicalHydra.js` hands over the next piece in
  that order. Ours: the order starts again from the eye after the heart (the Wiki gives only the
  order).
- The count of pieces received is the persisted `alchemical-hydra:ring-pieces`. Ours: an account
  that has no count yet starts from its collection log, at the first piece in the order it has
  fewest of (the Brimstone ring page: no duplicate "until obtaining each of the other pieces").

## The door

- Through the Alchemical door the player steps one tile, on the door's own row, with sound 4129 and
  then 4102 (delay 60, range 3). While the Hydra lives the door says "The door is jammed.".

## Recorded values kept over the Wiki

These four follow the recordings although the Wiki's Strategies page says otherwise. That was
the user's decision for this alignment (PR #6346); a maintainer should confirm it.

- The fire walls are **4 wide and 8 long**, as every recorded breath is (83 runs). The Wiki says
  "a 5x5 layer of fire".
- The next attack comes **12 ticks** after the tracking fire, as in every run the phase didn't cut
  short. The Wiki says "roughly seven ticks".
- A lightning current lasts **12 ticks**, as in 231 recorded currents. The Wiki says "the
  lightning doesn't despawn".
- The currents start on the 3x3 blocks 5-6 tiles from the room's centre, one a quadrant, as every
  recorded spread does (152). The Wiki says they spawn "in the four corners of the chamber".

## Item retrieval service

A death in the chamber leaves no grave: Orrvor quo Maten (8608, at 1348, 10243, by the rocks into the lair) keeps every
lost item, untradeables included. Units: `alchemicalhydra/Retrieval.AlchemicalHydra.js` and, shared with the
[other retrieval services](gravestones.md#item-retrieval-services),
`server/plugins/bosses/itemretrieval/Service.ItemRetrieval.js`.

| Fact | Source |
|---|---|
| 100,000 coins for everything, once | Wiki, [Item Retrieval Service](https://oldschool.runescape.wiki/w/Item_Retrieval_Service); rsprox 227/910506 t5031, 910513 t13033 |
| Death's Coffer pays first, then coins carried, then coins among the items held if they cover the rest, otherwise the bank | [Paying the fee](#paying-the-fee) |
| Paying asks "Pay 100,000 x Coins?" first: "Yes, pay 100,000 x Coins.", "Yes, pay 100,000 x Coins and don't ask me again.." or "No, don't pay." The second sets varbit 13113 `gravestone_disable_warning` to 1, [All Settings row 192](settings.md). A yes brings the interface back, paid | 234/03279 t7915-7919, 227/910463 t829-831 and t4121-4123; Wiki, Item Retrieval Service, 3 November 2021 |
| A fee the Coffer covers alone isn't asked about | 243/980001 t723, t1049 and t1627, with 13113 at 0 |
| Clicking an item before paying takes nothing: "You must first pay to unlock the items. Click the padlock button." | 234/03279 t7912-7914, 234/03283 t33-34 |
| Another unsafe death anywhere, a raid's included (`item-retrieval:unsafe-death` { player }), loses them, paid for or not: "You have died again, so Orrvor quo Maten has lost the items he was holding for you." | Wiki; 227/910513 t13044 |
| Kept until then: no time limit is given | Wiki |
| Ultimate Ironmen use it as others do | Wiki, [Ultimate Ironman Mode](https://oldschool.runescape.wiki/w/Ultimate_Ironman_Mode): retrieval services "work as normal", Zulrah's excepted |
| "Orrvor quo Maten has retrieved some of your items. You can collect them from him in the Karuulm Slayer Dungeon.", the tick after the death line | 227/910506 t4520, 910513 t12835 |
| The interface (`gravestone_retrieval`, 602, over inv 525): the button pays, then takes what fits; one stack can be taken alone once paid for; `if1` is 13 unpaid, 14 paid, -1 empty | 227/910506, 910513, 910276; cache enum 1753 |
| "Your inventory is too full." and "There's nothing to take." | 227/910276 t24419, 910506 t5032 |
| Discard-All asks twice, then shows the interface empty | 236/911325 t5436-5440, at another service on the same interface |
| Collect with nothing held, his talk, and his warning on going back in with items held | Transcript:Orrvor quo Maten; 227/910513 t13315 |

A PvP death drops for the killer, and a safe death touches nothing.

**Ours:** his warning comes at the Alchemical door, where our private chamber begins (live's begins at the rocks). The
line about lost items comes just after "Oh dear, you are dead!", not just before. His login line follows the wording
recorded for the other services. The line when the fee can't be paid is Torfinn's, and it comes instead of the
question. "No, don't pay." brings the interface back, as a yes does. Discarding is free, paid for or not.

### Paying the fee

One rule fits all 248 recorded death fees in coins (revisions 227-243, retrieval services and graves alike):

1. Death's Coffer pays what it can.
2. The coins carried pay what they can.
3. The coins among the items held pay the rest if they cover all of it. Otherwise they are left alone and the bank pays the rest.

The lines: "Payment has been taken from your bank: 23,208 x Coins" for the bank's part, if it paid any. Then "Death
charges you 73,000 x Coins." for the whole fee, if anything but the bank paid any. If the Coffer paid, that line goes on
with "You have 48,793,280 x Coins left in Death's Coffer." or "You have nothing left in Death's Coffer." No line names the
inventory.

| Recording | Where | Fee | Coffer | Carried | Among the items | Bank | Lines |
|---|---|---|---|---|---|---|---|
| 243/980001 t723, t1049, t1627 | service | 116,000 | 48,909,280 → 48,793,280 | 0 | 0 | not seen | Death, Coffer left |
| 237/01148 t5368 | service | 60,000 | 17,970 → 0 | 0 | 493,587,231 → 493,545,201 | 0 | Death, nothing left |
| 236/911325 t4766 | service | 80,000 | 0 | 640 → 0 | 999,850 → 920,490 | 134m, untouched | Death |
| 237/01148 t7222 | service | 60,000 | 0 | 870 → 0 | 494,313,417 → 494,254,287 | 0 | Death |
| 237/01162 t15155 | service | 100,000 | 0 | 96 → 0 | 1,243,148,609 → 1,243,048,705 | 1, untouched | Death |
| 237/01156 t27066 | grave | 21,500 | 0 | 768 → 0 | 780,260,961 → 780,240,229 | 0 | Death |
| 238/04127 t715 | grave | 111,000 | 0 | 55,448 → 0 | 57,794,549 → 57,738,997 | 924m, untouched | Death |
| 227/910284 t8957 | service | 50,000 | 0 | 0 | 39,868,399 → 39,818,399 | 2,105m, untouched | Death |
| 227/910447 t12542 | service | 50,000 | 0 | 0 | 9,971,943 → 9,921,943 | 1,700m, untouched | Death |
| 227/910598 t10862 | grave | 73,000 | 0 | 87,982 → 14,982 | 0 (just taken out) | 1,573m, untouched | Death |
| 227/910600 t883 | grave | 73,000 | 0 | 49,792 → 0 | 0 | pays 23,208 | bank, Death |
| 227/910506 t5031 | service | 100,000 | 0 | 0 | 42,926, kept | pays all | bank |
| 227/01764 t11948 | service | 60,000 | 0 | 0 | 342, kept | pays all | bank |
| 227/910600 t1273 | grave | 73,000 | 0 | 0 | 3,586, kept | pays all | bank |

- The other bank payments (191) show no coins carried, among the items or handed back. The other "Death charges you" payments (41)
  either took it all from the items' coins or are graves looted unopened, whose contents aren't sent; none of them names the bank.
- 236/911325 and 243/980001 are normal worlds; the rest of the table is Leagues.
- A Coffer of 0 is the balance sent with the payment. The bank column is the bank as last opened, 0 being no coins seen in it.
- "Payment has been taken from your inventory: ..." is recorded four times, all for a private boss lair's entry fee
  (237/01150 t11119 and t11201, 237/01151 t3532, 243/923999 t1435), never for a death.

**Ours:** the Coffer and the bank paying together send both lines, and coins among the items that are enough only together
with the bank's don't pay: the fee is refused. Neither is recorded.

## Not reproduced

- Live's chamber is one per player at the real coordinates. Ours is a `PrivateArea` on the shared
  map, so the door's open/close loc swaps aren't sent. The blockers are sent only to the chamber's
  player, and the Hydra is made solid with `NPC.BLOCKS_PLAYERS_FLAG`.
- The chamber has the dungeon's heat: 4 damage a tick without the boots or the elite diary's reward (Wiki; no recording
  shows it, see [karuulm-slayer-dungeon.md](karuulm-slayer-dungeon.md)).
- "The chemical burns you as it cascades over you." (10 recordings, spam, 9-17 damage) doesn't line
  up with any vent or fire tile we can find, so it isn't sent.
- The first head's projectile `progress` is 64 or 0 in the recordings with no pattern found; ours
  sends 64.

## Ours (no source settles them)

- The tracking fire takes two steps a tick when the player is more than 2 tiles off, one
  otherwise. The Wiki says only that it is "faster the further away they are"; the recordings show
  steps 15 or 30+ cycles apart.
- Stepping onto a tile that is on fire scorches the player, the same as the tracking fire.
- The blobs other than the player's land on random distinct tiles of the chamber within 4 tiles of
  the player. Recorded offsets run 1-7, peaking at 3, with no pattern found.
- The fire walls for a player south of the Hydra follow the same rule as the recorded northern
  ones (south-west: west then south; south-east: south then east).
- The first style of a fight is random. The Wiki says "it can start off with either attack style",
  and both are recorded.
