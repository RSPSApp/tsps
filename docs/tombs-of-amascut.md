# Tombs of Amascut

The whole raid, from the Jaltevas pyramid lobby to Osmumten's burial chamber. It is a single plugin, `server/plugins/minigames/TombsOfAmascut.plugin.js`, which delegates to one unit per area in `server/plugins/minigames/toa/`.

Behaviour comes from the OSRS Wiki and from live captures. The revision 243 ticks cited below for the raid itself are read from a live Expert raid; a public capture is cited by id with its link, and raw recordings and account details are not included.

## Layout

| File | What it owns |
| --- | --- |
| `Shared.TombsOfAmascut.js` | Room table (spawns, challenge floors, bounds), path table, ids, varbits, and helpers such as fades, tile graphics, projectiles and knockback. |
| `Invocations.TombsOfAmascut.js` | Invocation bitmaps read from cache structs (params 1159/1161/1162), raid level, mode, team lives, time limit and supply factor. |
| `Parties.TombsOfAmascut.js` | Lobby parties: applications, kicks, the party list and party settings. |
| `RaidState.TombsOfAmascut.js` | `Raid` and the `Room` base class: instancing, scaling, points, deaths, team wipes, the HUD and completion. |
| `Lobby.*` | Pyramid entry and exit, the grouping obelisk (772/774), the invocation board (776) and invocation presets. |
| `Raid.*` | Barriers, entries, exits, teleport crystals, Osmumten, safe deaths, ghosts, damage points and the invocation punishments. |
| `Nexus.*` | Path choice and path levels, the helpful spirit's supplies (777) and the supplies bag (778). |
| `Supplies.*` | Nectar, Tears, Ambrosia, Smelling salts, Blessed crystal scarab, Liquid adrenaline, Silk dressing and Honey locust. |
| `Scabaras.*`, `Kephri.*` | Path of Scabaras: the four puzzle variants and Kephri. |
| `Het.*`, `Akkha.*` | Path of Het: the beam and mirror puzzle and Akkha. |
| `Crondis.*`, `Zebak.*` | Path of Crondis: the palm-watering puzzle and Zebak. |
| `Apmeken.*`, `BaBa.*` | Path of Apmeken: Apmeken's Sight and Ba-Ba. |
| `Wardens.*`, `WardensData.TombsOfAmascut.js` | The Wardens: obelisk and core phases (WARDENS_P1) and the final phase (WARDENS_P3). |
| `Rewards.*`, `Loot.TombsOfAmascut.js` | The burial chamber, loot rolls, the loot interface (771) and the lobby retrieval chest. |
| `Summary.*` | The burial chamber's scoreboard: this raid's summary (`toa_raid_summary`, 482). |
| `Items.*` | Masori fortifying, Armadyl to Armadylean plates, Elidinis' ward (f), Thread of Elidinis and keris jewels. |

Tumeken's shadow is a weapon used everywhere, so it lives in `plugins/items/TumekensShadow.plugin.js` ([tumekens-shadow.md](tumekens-shadow.md)). The raid only answers its `toa:in-tombs` question (`Raid.*`), for the passive's ×4.

The keris partisans live in `plugins/items/Keris.plugin.js` and `plugins/combat/specials/`, and ask the same question. The sun partisan's two raid-only passives (Wiki, no captures): +25% accuracy against an NPC below 25% of its hitpoints, and a kill heals the player who landed the killing hit (`lastDamager` on the NPC death event) by 12 hitpoints, up to 12 over base, for 5 prayer points. Ours: below 5 prayer, or already at the cap, it neither heals nor drains; the heal lands when the NPC's death finishes, where Death Charge's restore does. Amascut's partisan has +108 stab and +67 strength in the raid, against +58 and +45 anywhere else, the lobby included.

The keris jewels (Eye of the Corruptor, Breach of the Scarab, Jewel of the Sun, Jewel of Amascut) go onto a keris partisan in the inventory by the jewel's own Attach option or by using one on the other (`Items.*`). Captured (rsprox 227/01751, 227/01864, Attach on the first three): the jewel goes, the jewelled partisan takes the keris partisan's slot (227/01864 tick 1148), and the game message names the jewel as the cache does: "You attach the Eye of the Corruptor to your keris partisan." Dismantle on a jewelled partisan (captured on the partisans of corruption and of the sun, 227/01864) puts the keris partisan in its slot and adds the jewel, with no message, sound or animation. Only plain copies are used, as for the ward: with only a preset jewel or partisan, Attach answers the file's "Preset items cannot be used for this.". Ours: Dismantle with a full inventory refuses with the ward's "You don't have enough inventory space."; Attach with no partisan in the inventory does nothing (no capture of it). Not done: attaching to a wielded partisan (the Wiki's 20 March 2024 change refuses it below 80 Attack, no capture), the jewels' Inspect (no recording or Wiki text), and the Jewel of Amascut's line, which follows the other three.

## Instancing

Each raid has one `PrivateArea` covering the tombs region (x 3520–3967, y 5120–5439, planes 0–3). Rooms stay at their real coordinates. The area isolates NPCs, objects, ground items and clipping per party, so two parties never see each other. `world.json` marks the region multi-combat.

Engine additions this feature needed:

- tile spot animations (`SPOT_ANIM` target type 2) in both the server encoder and the client decoder, used by `sendGraphic`/`sendGlobalGraphic`;
- per-NPC maximum hitpoints (`NPC.setMaxHitpoints`), used for raid scaling and the health bar;
- cache struct params (`CacheDefinitions.getStructParams`), used to read invocations;
- `ForceMovement`, `ForceMovementTask`, `OperationType`, `LocModelType` and `StatementDialogue` on `api.core`;
- a per-NPC defence roll factor (`NPC.setDefenceRollFactor`, read by the accuracy formulas), for the raid-level scaling of defence rolls that some NPCs skip (`scaleDefence: false`);
- the `combat:no-retreat` NPC flag (`Combat.shouldRetreat`), set with `combat:no-regen` on every raid NPC: Akkha, moved about by his own specials, otherwise dropped his target for being far from his spawn tile and stood idle.

Every player's NPC view distance is widened to 64 tiles as they enter the raid's area and put back as they leave it - the call the Inferno, the Colosseum, the Fight Caves, Yama, the Leviathan, the Doom of Mokhaiotl and the Fractured Archive all make. The 64 is that precedent's number, not one measured in the tombs: live was measured at 22-50 tiles, with rows out to 50-54, so 64 is headroom for the rooms wider than any one capture reached (the Wardens' room is 152 tiles across) and stays far under the engine's 127 limit. The world's own 15 is not the game's: Zebak is added to the client on the tick a player enters his arena at 41 tiles, its tail at 50, and the tail keeps animating at 20-27 tiles all fight (34 rows); a Path of Scabaras scarab is sent walking at 31-35 tiles for 36 ticks. Nothing under `server/plugins/minigames/toa/` had ever set it, so tsps's rows fell off at 18: the tail was never sent and the body only appeared at 15.

One room keeps a fixed scene. A `PrivateArea` can pin its scene base (`PrivateArea.pinnedSceneBase`, with the
session rebuilding when the pin starts or stops), and `TombsOfAmascutArea` pins the Path of Scabaras' region
(14162) at the region's base minus 16 tiles, so the room's tiles sit at scene 16-79 - where live's instance puts
them. The RuneLite Tombs of Amascut plugin finds the lights-out and addition starts at hardcoded scene points
(36,44), (36,56), (53,44) and (53,56) and draws no solution without them; with the scene centred on the player
they held nothing, so the plugin drew no solution. Live: rebuilt at tick 590, zone (1316,252), scene base
(10480,1968) - template minus (3504,5232). [rev 243 capture] Deliberately one room: no other room is named by a
plugin constant, and live's per-room offsets are not one formula (Het 0,16; Zebak 24,16; Akkha 0,24; Scabaras
16,16 against the scene). The pinned scene draws seven chunks of the real map around the room where live's
instance is empty outside it; the room's walls should hide that, which one visual check has to confirm.

## Scaling and points

These follow the wiki's *Tombs of Amascut* mechanics:

- **NPC hitpoints:** base × (1 + 0.4% per raid level) × party factor × path-level factor. The party factor is +90% for each of players two and three, then +60% each. Results are rounded as the Wiki's DPS calculator does: to 10 above 300 HP, to 5 above 100, and not below that. (OpenRune #274's Zebak checkpoints, 580 / 930 / 1,280 solo at raid level 0 / 150 / 300 and 1,760 for two at 150, come out the same.)
- **NPC accuracy and defence:** attack and defence rolls × (1 + raid level / 250), applied to the roll rather than the Defence level, so drains still bite.
- **NPC damage:** the same raid-level and path-level factors, capped at 2.5×.
- **The cap on damage:** the Wiki caps what the raid level adds (+150%, reached at 375) and doesn't say whether the path level's part counts under that cap or on top of it. The recordings differ by attack, so each is here as recorded:
  - Every recording that decides this is from Leagues V or Grid Master, and every player who recorded had the mastery that takes 15% off damage taken (`server/docs/leagues.md`, [phantom-muspah.md](phantom-muspah.md)). The boulders and elements don't show it: of those players' own 52 boulders at the cap 50 fit as they are and 29 after such a cut, and no whole number gives an element of 36 or 41 after it. The rock does.
  - On top: Akkha's elements and fire, Ba-Ba's rolling boulders, and her rock in a party (`Room.damageFactorPastCap`).
    - An element does 12 to 16 times the factors: 17 of 17 hits where the two readings differ fit (01751, 01759, 01762, 01838, 01852, 00581), 7 of 17 under one cap; `01852` 27643 has 41 at path level 5.
    - A boulder does 13 to 17 times them: 123 of 128 hits at the cap, with all five values at each path level from 3 to 6, and all 18 below it. Under one cap 13 to 17 could never do more than 42; 48 of the 128 did. The other five, and five more under 10, are what the raider had left. Two in ordinary worlds, 39 at raid level 345 and 42 at 355, both fit at path levels 1 and 4 (39 also at 5); their path levels aren't known. At raid levels 700 and 750, which only the temporary worlds reach, the raid level's part is 3.0 (00101 20814, 234/00844).
    - The rock does 25 times them, 67 to 70 at path levels 3 to 6; less the 15% that is the recorded 57, 58, 59 and 60 (15 hits, `01838` 1532, `01852` 28238 and 24004, `00581` 8204). In the same way all 79 hits on raiders behind cover are 3 times the factors (7, and 6 at raid level 300, path level 6), which ours don't take: these are from 2024, and since 25 June 2025 cover "always split[s] completely" (Jagex). That the 15% is in these numbers is inferred: no recording has the uncovered rock in an ordinary world.
    - A raider behind cover takes no share of a neighbour's: the one beside them took all of it (`01852` 28034, from 2024, before that update; at `01852` 28238 and `01838` 1532 the one without cover, who took all of it too, only stepped beside them on the landing tick). Two without cover side by side share it, as the Wiki's Ba-Ba page has another player among what one can stand next to: not recorded.
  - Under one cap: Kephri's fireball (144 of 148 hits of 40 and more are whole numbers times 2.5; 60, 57, 55 and 52 at path level 4) and Zebak's volley (97 of 122 hits at path level 3 are whole numbers times 2.5, rounded; with the path level on top 52).
  - Not known, and left under one cap: Akkha's ordinary hits (of 103, 43 fit on top and 41 under one cap), Ba-Ba's melee and slam (61, `01838` 1536, 62, `01852` 31998, and 69, `01852` 24118, are more than the 60 they can do here), her rock at one raider alone, Zebak's roar.
- **Damage taken, Deadly Prayers and Quiet Prayers** see every hit, the raid's own included (fireballs, orbs, falling rocks), not only its monsters' ordinary ones:
  - Damage taken counts the hitpoints lost, whatever took them, poison included. In 227/01753, 01757, 01844 and 00554, 868 of 1,037 rises of the counter match to the point; the rest share their tick with food, a bite or regeneration.
  - Deadly Prayers drains a fifth of each of the raid's hits, rounded down (01753: 25 costs 5, 47 costs 9, 50 costs 10). Poison (01753 ticks 4512 to 4632) and a player's own damage (Wiki) cost nothing. Live also spares Akkha's own attacks and some melee hits (01844 tick 2264: 52 for nothing); here those still drain.
  - Quiet Prayers lets 10% more through a protection prayer (Wiki), also from Kephri's fireballs, her spitting and arcane scarabs, Akkha's unstable orbs, Kephri's phantom and the Wardens' divine attack (01844 ticks 3934, 3969 and 4033: 4, 4 and 3, against 32 to 53 without the prayer). Zebak's blood barrage still lets nothing through: no source for it was found.
- **Points:**
  - Everyone starts on 5,000 points, which are taken off again for the loot and the purple chance.
  - Damage dealt × the NPC's points multiplier earns room points, capped at 20,000 a room, the Wardens included (Wiki, Tombs of Amascut: Points). They're added to the total, capped at 64,000, when the room is completed.
  - The room's top scorer gets an MVP bonus of 300 × team size.
  - Puzzle completions are worth Scabaras 300, Apmeken 450 and Crondis 400. These are OpenRune's numbers; the Wiki gives none.
  - A death costs 20% of a player's total (at least 1,000).
  - At the end, each player's loot points go to `TOA_PERSONAL_CONTRIBUTION` (varp 3606).
- **The Masori crafting kit** is in a raider's chest after a raid at level 350 or higher without a death in the party, for a raider with at least 1,500 points who has neither the kit nor a Masori assembler ([Masori crafting kit, revision 15191065](https://oldschool.runescape.wiki/w/Masori_crafting_kit?oldid=15191065)). The points are the ones the loot is rolled with, without the 5,000 everyone starts with ([Chest, revision 15385393](https://oldschool.runescape.wiki/w/Chest_(Tombs_of_Amascut)?oldid=15385393)).
- **Unique loot:** chance = total party points / (10,500 − 20 × (raid level up to 400 + a third of the next 150)) percent, capped at 55%. The points are the whole party's: 64,000 is each raider's own limit ("as an individual", Jagex, 28 October 2022, *Tombs of Amascut Drop Mechanics*), so three can have up to 177,000 between them. The pet's chance uses the party's points the same way. At most one unique per raid; the recipient is weighted by personal points. Weights out of 24: Lightbearer 7, Osmumten's fang 7, Elidinis' ward 3, each Masori piece 2, Tumeken's shadow 1. Below raid level 150, the ward, Masori and shadow need an extra 1/50 roll; below 50, so do all uniques.

## Status of the polish (feat/152-toa-polish)

Each room file's header lists its sources (rsprox rev/recording/tick, Wiki) and its estimates. Captures decide what the game shows, the Wiki the numbers, the cache the ids.

### Played over the agent MCP (2 November 2026)

Real objects, NPCs and paths, driven from scripts; nothing below was skipped unless it says so.

- **Puzzles, through their own objects:**
  - Crondis: the container, the waterfalls and the palm, with the crocodiles drinking, at full length (Normal, twice).
  - Het: a beam route found from the room's walls and mirrors, loose mirrors picked up, placed and turned, walls broken, the statue struck. The seal was mined over two phases; the first ran out as it should.
  - Scabaras: lights-out, memory (the sequence read off the plates tick by tick), obelisks (the order survived wrong strikes), addition (the tablet's number walked exactly), the passage, the platform and the matching boards, in two rooms. Het and Scabaras were played in Entry raids of their own; the whole Normal and Expert raids skipped them.
  - Apmeken: roof supports and vents with the real hazards, including a death, the team wipe, the retry and a clean second attempt (Normal).
- **Bosses:** Zebak at full length (Normal). Ba-Ba, Kephri, Akkha (all four thresholds and the final stand) and the Wardens (every phase) to death with their hitpoints cut by `set_npc_hitpoints`.
- **Raids:** Entry solo; Normal solo (Walk the Path, Pathfinder, Quiet and Deadly Prayers, Jog, Lively Larvae); Expert (17 invocations, raid level 305: Zebak, Ba-Ba, Kephri, Akkha and the Wardens, then the chest and the spirit); parties of two; up to four raids at once.
- **The end:** the vault, the sarcophagus reveal, a forced purple, the chest's Take-All with noted items, leaving through the vault spirit, the lobby niche.
- **Escape crystal:** Configure, refused on a teammate until configured, used on a teammate (both crystals used, both told), Teleport out, and a logout holding one.
- **Deaths and leaving:** a party death (the ghost waits at the room's entrance) and the revival when the room is won; a solo wipe and retry; a Hardcore wipe and the retrieval chest (the fee, the items back, the empty line); logging out mid-fight in a party (counted as a death) and rejoining; a solo logout outside a fight (ejected, nothing lost); a Hardcore logout mid-fight (a wipe: three items kept, the rest to the chest); a logout with an escape crystal (the crystal used, the gear kept); teleporting out.

Cheats used in those runs: infinite health (so one player in Ba-Ba's pit with Mind the Gap lived, and was moved out with `::tele`), and `::toaskippuzzle`, `::toaskiptowarden`, `::toaskiptoreward` where a run only needed later rooms.

### Played over the agent MCP (1 December 2026)

Main `e6966ec8a`, played from scripts with real objects and interface clicks. The agent MCP's login reply carries no messages, so login lines were read from a temporary log in the built server.

- **Rejoin (party of two):** a logout and a dropped connection in the Nexus rejoined with no death. A logout during the Apmeken challenge counted a death, and the player came back at the room's spawn as a ghost (the barrier refused: "A mysterious force prevents you from doing that."). "You rejoin your party in the Tombs of Amascut." was seen after a dropped connection.
- **Escape crystal, Auto-afk:** armed at the default 30 seconds, it fired on a hit in the Apmeken challenge while the player stood idle, used up one crystal and moved them to the lobby.
- **Escape crystal, ring of life:** worn, it fired at 8 of 99 Hitpoints, used up one of the worn stack and moved the player out. The hit was a Dwarven rock cake's Guzzle, not an enemy's.
- **Login lines:** the crystal's line after logging out with one in the Apmeken room once the challenge had started (from outside the barrier), and the retrieval chest's line after a solo logout mid-challenge with Try Again on. The chest returned the stored item and then gave its empty line. No fee was charged for it, so paying a fee wasn't checked.

RSProx's decoded game text has no rejoin or escape crystal line. It has the retrieval chest's lobby line (227/01753 tick 5089), which matches ours.

### Still unverified

- Full-length fights other than Zebak, and Normal or Expert with a real death invocation beyond Hardcore.

**Still only from Near-Reality or OpenRune:**
- Apmeken: the needless-fix texts and their full damage; clearing venom on completion. Het: which pickaxe maps to which stored value past rune.
- Scabaras: flip messages and animation; the tablet's refusal; the memory button's messages. Kephri: too many agile scarabs turning eggs into dung; an egg landing on a player; the spitter through prayer.
- Akkha: element cooldowns; lightning's prayer block; the unstable burst's graphic timing. Ba-Ba: solo rock 39; falling rock; sarcophagus shot and Faith's 15%; baboon max 12; the pit rows and deep-pit death.
- Crondis: the first crocodile after a reset, and why the first wave is a few ticks behind its 46-50 tick counter. Zebak: the bite through prayer; bleed numbers; the scream's hit; water crocodile bites.
- An NPC type change reaching a client: the capture of this raid carries no transformation for any NPC (the palm's stages, Zebak's enraged and dead forms, the jugs' rolling form), while the encoder itself writes the remove and re-add. One client look with the palm in sight on a rebuilt server, or a round-trip through the encoder, settles it.
- Wardens: entomb's timing; divine sounds; failed-siphon damage; rock damage; the Kephri phantom's Aerial bonus; ring lightning; clearing attack delay on skulls; Zebak's style flip, Vigilant's and the special's chances.
- Points: puzzle completion points (Scabaras 300, Apmeken 450, Crondis 400). Lobby: the shroud menu, the sack's dialogue, the cavity's text.

**Not built:** the first-raid freed gods and captured gods in the rooms; per-viewer corruption tint.

## NPC animations

Each Tombs of Amascut NPC (11689-11804) has its block and death animations in `npc-combat-defs.json`. Without them, they fell back to the player's block (424) and death (836), so Zebak "blocked" like a human when hit.

- **Block:** none of them has a block or defend animation, except Osmumten's ghosts, so a hit plays nothing.
- **Death:** each uses its own death sequence, identified by its Jagex name in RuneLite's gameval `AnimationID`, for example `NPC_ZEBAK01_DEATH` (9634) and `NPC_KEPHRI_DEATH` (9582). The Near-Reality data gives Zebak and Kephri zombie animations (5568/5569), which aren't used.
- **Scripted deaths:** the bosses' deaths are played by the plugins, and the definitions agree with them.

## Zebak

Checked against OpenRune-Server #274, which was built against a live capture, with the Wiki taking priority. RuneLite's gameval names the ids.

**From the Wiki:**
- Each roar wave hits each rock for 50; a rock has 150 HP and crumbles when it runs out.
- Blood clouds lose 2 for every tile they move, and drain 2 a tick from anyone beside them.
- His Defence drains by at most 20, so never below 50.
- A blood barrage heals him twice the damage it deals.
- A special still queued when he enrages is dropped.

**From captures:** one blood cast in three is the clouds and the other two the barrage, the cycle starting anywhere (8 public and private fights). A boulder special already under way at the enrage still ends in its roar, however many enraged attacks come first.

**From OpenRune, where the Wiki gives no figures:**

| What | Value |
| --- | --- |
| Acid | 6-10 a tick, scaled |
| Barrage | 3-5, scaled |
| Bite | Lands 2 ticks after it; Protect from Melee blocks half |
| First attack | After 10 ticks |
| During specials | His autos carry on; the roar holds them 10 ticks at the start and 11 for the scream |
| Great Roar | A timer on the special, not an attack count: scream at R+31 the first time and R+26 the second at a 6-tick interval (19 + 2 x interval and 14 + 2 x), the waves at +3/+5/+7 and the rocks gone at +12 from it |
| Tidal waves | Throws at 1, tail slam at 5, rocks fall at 7, rows at 14/21/28, done at 45 |
| Jugs | A push rolls them 8 tiles; a hit shatters them a tick later; only the first roar wave chips them |
| Rocks | Placed within (3925, 5401)-(3935, 5415); acid under one is cleared |
| Camera shakes | His death (2 ticks in) and the falling rocks before the waves |

**The volley as OSRS draws it:**
1. The volley rises (2176/2178) from height 200 to 700, arcing at 30.
2. It bursts (2186/2185) at height 750 on a helper NPC, `SPOTANIM_ZEBAK_RANGED01_NPC` (11744), spawned for 3 ticks so it is centred on the split point. A tile graphic's height is one byte, so it can't sit that high.
3. The fragments (2181/2187) drop from 700 to 90 over 90 cycles, arcing at 127.

**Quicker from path level 4** (public and our own kills at paths 0-5; the attack interval is separate):

| | Path 0-3 | Path 4+ |
| --- | --- | --- |
| Rise (starts at 60, or 30 enraged) ends at cycle | 120 | 90 |
| Burst | T+4 | T+3 |
| Fragment flight and impact graphic delay | 90 | 60 |
| Split / impact sound delay | 120 / 90 | 90 / 60 |
| Hit | T+8 | T+6 |

**Enraged** (below 25%) he becomes `TOA_ZEBAK_ENRAGED` (11732), with the enraged attack animations (9622/9623 melee, 9626/9627 ranged) and the enraged rising projectiles (2177/2179). RuneLite names them for the enrage; OpenRune uses the enraged melee only.

**Not done:** acid that ramps up the longer you stand in it (the Wiki describes it; neither source gives numbers).

## Path of Apmeken and Ba-Ba

Checked against a main-game rev 243 solo Expert raid (one kill each) and the public rsprox.net captures it cites; a value without a count is one sample.

### Path of Apmeken (Test of Companionship)

- **A venom pool venoms.** Standing on one sends "You have been poisoned by venom!" with the tick's damage, and the venom keeps going after you step off. The plugin only set the venom flag, and a flag without a stored damage is nothing (`isVenomed` is both), so the Cursed Baboon's whole mechanic was inert. The pool's damage is the raid's, like every other number in the room, and the venom it leaves is the core's own: this server's venom deals its stored damage and climbs two a hit to a cap of 20, so the pool starts it at 6, the start the core's venomous-monster roll and its venom data both use. Live's hitsplat on a pool reads 6-8; what the raid's factor makes of it at a known level is still unmeasured. [227/00553 ticks 6487-6489, 227/01852 tick 12084, 234/00844 tick 1265; 8 of 27 public rooms]
- **A venom pool lasts 30 ticks**, not 33: 514 of 514 resolved pools over five public rooms and the reference raid are replaced by `invisible_type8_nonblocking` (29733) exactly 30 ticks after they are laid. The Wiki's "now last for 20 seconds" would be 33, so the captures win here. [234/03280, 234/00844, 235/03429, 227/01838, 227/01852]
- **The end barrier opens three tiles**, not two, and leaves 29733 on each, at live's rotation 1: live replaces all three at (3820,5279-5281) on the completion tick and the player leaves through the third. Ours removed two, and the third went on refusing "Pass" - the player was walked back and forth for four ticks; then it sent the three open forms without clearing the tiles first, and all three still clipped, because the barrier is a map object outside the raid's area and registering the open form over it removes nothing. The replacement takes the map barrier's clipping with it now (the shared `setObject` clears the map's own copy for any id), so one placement per tile leaves all three walkable. [234/03280 tick 6157, twice on main game; the clipping in a live rev 243 Expert capture at 303-304 against twelve refused clicks]
- **A volatile baboon walks over other NPCs** and explodes when it is **one tile from a player**, not on a fuse. Live's 6-20 ticks from spawn are how long the walk took (7 samples, 3 rooms); ours was stopped by its own thralls and blew up at spawn+42 in one room, more than twice live's maximum. The flag is the outside-entity-collision one (`NPC.WALK_THROUGH_ENTITIES_FLAG`); live's thralls stack on each other too, so they get it as well. **That trigger is a rule from live play, not a measurement in these captures**, which show the gap at the blast (1 to 3 tiles end to end) and not what arms it - walk time and a fuse both fit. A capture with the player standing still and then running away, noting the gap on the tick `npc_mandrill_explode` (9756) starts, would settle it.
- **Its blast is the game's 3x3 explosion**: a temporary NPC (11745) one tile south-west of the volatile carrying graphic 2249, graphic 131 on the volatile's own tile, and the sound as an area sound of range 6, five client cycles late. Ours drew two map graphics on one tile and played a per-player sound with no delay. [234/03280 tick 1141 and six more explosions]
- **The room's sounds are area sounds**, with live's radii: a thrall arrives at range 4 (not 6), the pool's drip at range 4, the summon at 6, and the neutralise confirmation trails the pour by 30 client cycles. Sending a sound to each player already in range sent 20 of 195 pool drips in the one capture; the packet's own radius is what live uses.
- **Baboon projectiles home on the player**: every live send of 2242, 2243, 2247 and 2248 names one (1,379 across public and rev 243 rooms). Arc 32/128 (ranged) or 50/128 (magic). By tiles d, a thrown one ends max(80, 67 + 4d) cycles after the send and a bolt max(50, 37 + 5d); throwers and mages shoot from 5 tiles, the shaman from 7 with its own 2248; the second thrower throws 2243. The ranged end height is 146 on the wire.
- **A magic attack that lands sounds at the victim's tile** (158, or 227 for a splash), range 4, delayed by the flight that is still to come. Ours sent nothing but the engine's generic splash.
- **A spawn faces the player it goes for**, to the nearest of eight directions (117 of 118 adds, rev 243), holds for two ticks (first step three ticks after the add) and first attacks at +2 at the earliest. Cursed baboons face south (18 of 18). Thralls are not held.
- **A volatile stops beside a player and blows where it stopped**: 9756 two or three ticks after the step that got it there (31 of 31), the blast two ticks after that. Ours plays 9756 two ticks after the step.
- **A pool hits with the venom splat** (type 5) each tick a player stands in it, not the ordinary damage splat.
- **Live's message colours** are `@mes_hl_blu@` (Sight), `@mes_hl_pur@` (sense) and `@mes_hl_gre@` (a fix). Venom pools use rotations 0-2.
- **The path has its own track**: `Test of Companionship` (741) from its challenge start and `toa_ambience` (730) before and after it - 730 in 41 of 41 live starts, then 741 within 0-3 ticks (+0 9, +1 7, +2 23, +3 2), and 730 back over the three ticks after the completion (+0 15, +1 13, +2 13; 19 public rev 223-239 captures). Ours left the ambience playing throughout, on the reading that a puzzle room has no track; the same captures show the Path of Scabaras on its own 738, so the room supplies its track the way the boss rooms do.
- **A dead baboon's body waits three ticks** on its death animation, not two: 9755 to the `del` is +3 in 37 of 37 live baboon deaths. The room's end was already measured on the last corpse's removal; the corpse itself left a tick early, so the whole completion was a tick early against the kill. [deathTicks 3 for 11709-11718, the room's baboons; 37 live deaths]
- **The room ends on the last baboon's removal tick**: the despawn animation, the `del` and "Challenge complete" are 271, 274 and 277. Starting the count at 0 hitpoints put the line two ticks early, because this server's death animation begins a tick after the hit where live's begins three later. [234/03280, and 6154/6157 in the same room of 234/03280]


**Still to measure:** whether a **cursed** baboon also walks over other baboons (live has cursed+volatile overlaps only), the pool damage's base and factor at a known raid level, and the colour of the failure lines.

### Ba-Ba (Ape-ex Predator)

- **A destroyed boulder is gone the next tick** and rolls its last tile first: 5 of 5 in one kill (hit then `del` on the following tick, one tile further west). Ours lived five ticks and stopped dead on the hit tile, which is the four-tick gap that lets a player step through on live and not here.
- **One boulder contact is one hit.** Ours chained: the six-tile pull threw the player onto the boulder one wave behind and tested him again inside its box the next tick, for 45 then 52. Live knocked five tiles, hit once (42) and the player was free the next tick. A contact is now tested once per player inside a short grace, so neither that boulder on the next tick nor the one behind it can hit him again, and the push is live's five tiles.
- **A boulder's box is the three columns its model covers.** The east edge used two, leaving its third column safe.
- **A boulder a player's shot will destroy stops colliding**, as live's does: all three contacts in this run came from a boulder the player had already shot, and none of live's 10 boulder kills has one, with the player standing inside the dying boulder's box at +2 or +3 in six of them. The collision is skipped once the party's shots still in the air add up to its hitpoints. Live has no sample of the player inside that box at launch or launch + 1, so *from the launch* is the player's own rule rather than a measurement. A weak boulder dies to any hit (25 of 25), which is what makes one shot enough in practice.
- **A block rolls seven waves**, not ten: 20 blocks of exactly seven across nine public fights, and a block is 46 ticks long against our 62.
- **She leaps to her throne** as a 30-cycle exact move, facing (3812,5408), with 9748 (6 of 6). Her leap crushes each pile of rubble.
- **Two baboons in a solo raid**, on one tick (352, 564); public parties of 3 to 8 get 2 to 6. Ours spawned exactly one, and the count now follows the party.
- **The baboon and rockfall clocks run through a boulder phase.** The script's short-circuit froze them for its whole length, so the first pair came at challenge+110 instead of live's +38.
- **Every countdown is a due cycle**, not a number counted down in the room's tick. A count armed in the attack phase was decremented by the same cycle's room phase, so each one lost its first tick and landed a tick early: the rock throw at +6 against live's +7 (3 of 3 main game, 25 of 31 public), the slam's landing at +4 against its shadows +5 (51 of 51), and the rockfall at +5 against the mark +6 (6 of 6 main game). The same change covers the baboon pair's clock, the rubble's, and the one clock armed inside the room's own tick - the stomp under her, which is 2 ticks and unmeasured; live's footstep count for it does not pin the two ticks down.
- **The room's sounds**: the spawn scene's six (delays 9 to 109), the boulder wall's travel each wave (5960, 90) and the rockfall's impact (6014; 90 at path 2 and up, 150 below) are synth sounds; her defend (6017, range 10), the baboon's shot (871, range 5), the slam's rings (3737, range 10) and landing (5972, range 7) are area sounds. A player behind cover also hears 3947 (9 of 9).
- **The slam's landing covers a solid block out to its penultimate ring**, corners included; ours skipped every diagonal, so the four corners never showed an impact. Its outer ring is only the four cardinal tips: live's delay-18 graphics are 2 to 4 tiles there over 23 public slams and never a corner (3 of the 4 tips in a live rev 243 Expert capture at 356, the south one off the floor), where ours filled the whole 7x7 border. Rings 1 and 2 stay solid squares. Whether a ring-3 corner takes damage goes with its graphic here, and no live sample has a player hit on one.
- **A rock that lands behind cover draws 1605 on the player**, with no height, and 1463 on the cover. On rubble the pile is an NPC: it wears 1463 at height 50 and a splat of 12 (type 17), keeps its health bar up, and a spent pile goes a tick later. The 12 is what live shows; the pile still loses the Wiki's 10.
- **She stands through her spawn** (until +6), then runs when far. Her health bar is 21.
- **Rockfalls play 9743** on her, off her swing cadence (16 of 16). The first comes about 16 ticks in and about 18 after a boulder phase (14-18 and 15-21 over three raids).
- **The scream's exact move** starts 5 cycles in, faces east and ends at 30 x (half the tiles to the wall, clamped to 1-4) (82 of 82).
- **Her baboons** wait four ticks after the add, shoot first at +6, strike a sarcophagus every 4 ticks, and their 2243 homes and ends 80 + 3 x tiles cycles after the send.
- **A slam turns her** to a tile about ten off toward her target; the exact tile is a fit.
- **The boulder knockback's `human_knockdown` (7210) carries a delay of 20** on the push tick (1 of 1); ours sent it with none. **A rolling boulder spawns facing west**, as every live add does (`spawnangle=west`); ours spawned it facing south, which on a round model is probably invisible.
- **Her own track plays from the challenge start, over the raid's ambience**: `Ape-ex Predator` (740) while her challenge runs and `toa_ambience` (730) before and after. Live plays 730 from the walk in (41 of 41 starts) and 740 within 0-3 ticks of "Challenge started: Ba-Ba." (+0 6, +1 18, +2 12, +3 5; live's 314 then 315 in the reference capture), then 730 again over the three ticks after the completion (+0 13, +1 10, +2 18; 19 public rev 223-239 captures). The ambience is named out loud rather than left to the map's music area, which for this arena is already her own track: null leaves it running from the entry, and tsps sent `toa_boss_baba` at 397 for a 460 start (and `toa_boss_kephri`/`toa_boss_zebak` the same way).
- **Her lines are client colour tags** (`@mes_hl_mag@`, `@mes_hl_red@`), not `<col=ff289d>` / `<col=ff3045>`; the changed ones are the rock throw, the scream and the pit.
- **"I'm in a rush" fails on the sixth boulder destroyed**, which is what its own line says ("More than five rolling boulders were destroyed."); ours failed on the fifth.
- **The Perfect Ba-Ba line names the player**, as the other raid rooms' do - "<name> didn't pray against a melee attack.". Live's Perfect Crondis line is "<name> lost water from their container" (227/00553, 227/00554), and the Theatre's Perfect lines name the player the same way; the second-person ones belong to solo bosses. No capture here carries a Perfect Ba-Ba line, so the wording follows the raid rooms' pattern and is not a measurement.
- **Re-engagement after a block** goes to the player she was fighting rather than a fresh random one, else the nearest.
- **Only melee interrupts the boulder throwing**, and one attack does it, hit or zero: the Wiki says "If Ba-Ba is attacked with Melee, she will stop throwing boulders and start attacking players again early." In 75 public blocks, 23 ended early; all 19 melee swings seen in blocks ended theirs on the next tick, five of them with a zero, while 1,355 hits on her during blocks, ranged and magic among them, did not by themselves. Boulders already rolling carry on and a wave already thrown still lands (3 of 3). She is targetable in the digging body from her first throw of the block, the leap aside.
- **Her aggro is the descent**: only a player down in the arena is ever her target. She spawns facing (3812,5408), turns to them and takes her first step at +6 (22 of 22).
- **While she throws boulders she never turns to a player**, hit or not: she faces (3822,5408) from a tick after the digging form to the end of the block (6 of 6).
- **After a boulder phase she turns to a player at once** (6 of 6), but swings no sooner than +5 and steps no sooner than +7, whether or not anyone is attacking her.
- **The Mind the Gap pit**: a boulder that reaches a player standing on the wall column (x=3798) in a gap row pushes him one tile past it, and three ticks later comes "@mes_hl_red@You're pushed straight into a deep pit! Ouch!</col>" with a hit for exactly his remaining hitpoints and the hit's sound. Nothing is animated - live plays no fall animation - and the fall itself is silent. Ours fired from up to six tiles out (the capture's own surviving case, standing at 3803), killed a tick later, played a `PIT_FALL` animation live never plays, used a colour that is in none of the server's own entries, and played no sound. From further east the push is clamped to the wall and nothing happens. The scream always ends on the wall column (75 of 75 knockbacks), so it can no longer kill by itself - the boulder that arrives while the player stands there does. [rev 243 solo Expert 345: contact at 525, pushed at 530, the line and the hit at 533, death at 534]
- **Her death is the coffin form** (11779) from the killing hit, and the room is over on the removal tick: live's `del` and "Challenge complete" share a tick, four ticks after the death animation (hit 568, animation 569, both 573 in a live rev 243 Expert capture; animation to `del` +4 in about 20 public kills). Ours waited two on the animation and then completed on a count of its own, three ticks after the hit - two early. `deathTicks` 4 for 11778-11781 puts the removal on live's tick, and the completion follows her body's removal rather than a timer; her room's own baboons (11781) wait 4 on the same 9755 the Path of Apmeken's baboons wait 3 on. Her first block ends in her own body (11778, at 409 in a rev 243 Expert raid) and her second in the coffin form (11779, at 514), in which she stays to her death; the same order is in four public captures (234/03280, 234/00844, 235/03429, 227/00553).
- **She routefinds**: her chase is the engine's route finder's (`Combat.SMART_PATHING_FLAG`), rebuilt every tick, so a rubble pile, a baboon or the boulder wall standing in her lane is walked round instead of stopping the one-checkpoint chase against it - the same flag the Path of Apmeken's soldier scarab carries. **This one is not measured here**: no capture separates the two, because every step of her recorded chases is on the straight lane to the player and nothing stood in it. A fight with a rubble pile, a baboon or the boulder wall between her and the player would settle it.

**Left out of this pass:** the hostile baboon's own hit sound (5977, live's single sample) belongs in `npc-combat-sounds.json`, whose rows are mined from the public corpus; a run of its generator over the captures available here rebuilds a smaller table than the committed one, so the row is not hand-added and the generator or its corpus is the thing to look at first. The barriers' crossing animation and the completion's duration form are the shared layer's and are verified here, not changed. "Mind the Gap" beyond one row and a rock throw that is not followed by a block wait on a recording.

**Still to measure:** whether the player inside a doomed boulder's box at launch + 1 takes a contact (no live sample has him there at launch or launch + 1, so the launch-tick rule is the player's); whether a ring-3 corner of the slam takes damage with its graphic (no live sample has a player on one); the stomp under her (2 ticks here, no live sample); whether the `endtime=180` rock throw exists outside Leagues (every main-game throw was the 210-cycle flight); a second Mind-the-Gap sample at another row (the rows either side of 5408 are untested), and whether the second block at a threshold is its own 9748 after the first block's 9751.

## Path of Scabaras and Kephri

Measured against one rev 243 capture of each room (solo Expert, raid level 355, standing still)
against the same rooms played here. Every count below is that capture's; the puzzle room's sounds
also come from the captures in `227/01845` and `227/01852`.

**The puzzle room's sounds are positioned, not on the player.** Live plays a puzzle sound as a
`sound_area_v2` at the plate, the obelisk or the falling rock and only the player's own ones on the
player: 6561 range 5 at a flashed memory tile or a struck obelisk; 6561 range 3 at
each tile of a pair that matched; 6554 range 3 at each tile that flipped back down; the rockfall's
4459 (range 3, delay 155), 6575 (range 6) and 6556 (range 6, delay 180) at the falling tiles. This
room sent all of them as synths on the player (6561 36 times, 0 as an area sound). 6553 (a tile
turned up), 2655, 6549, 6559, 6557/6558, 1678 and 6548 stay on the player, as live has them, and so does 6561 at a lights plate: live sends it there as a synth on the player (608 and 609 of the reference raid, the second beside 2655). The addition plates are the same: in `227/01852` each step on the sum plates sends a synth 6561 on the stepping player, the two first steps together and the completing one beside "Puzzle 1 has been completed!", each next to the `toa_scabaras_fx` object it lights.

**The addition tablet's line is the client's colour tag.** Reading it prints `The number @mes_hl_red@31</col> has been
hastily chipped into the stone.` with the goal in the tag, as two live revision-243 raids send it (31 and 34), and plays 6548
on the player in the same tick. Older captures (`227/00101`, `235/03429`) carry `<col=ff3045>44</col>`, the form this
line used before; revision 243 moved it to the tag, like the room's other lines. The RuneLite Tombs of Amascut plugin
strips tags and reads the goal with `The number @.*@(\d+) has been hastily chipped into the stone.`, so a `<col=ff3045>`
id left its addition helper without a goal and it drew no solution; the tag fixes that, and the web client and RuneLite
show the number red.

**Puzzle 5's completion is its pair, not `found_gem`.** Live sends no 2655 when the last pair
matches (5 of 5 captures): the two positioned 6561s are the completion sound, and `found_gem` is
only what the chest and the coin purse use. The room's own completion line is `@mes_hl_gre@`, the
client's green, like every other `Puzzle N has been completed!`.

**The puzzle scarab's fireball arc is 11 to 22 on the wire.** A capture's `startheight`/`endheight`
are the packet's values, which `sendProjectile` multiplies by 4, so the code's heights are
`11/4` and `22/4`; passing 11 and 22 (as this room did) sent 44 and 88, four times live's arc. The
same mistake made the exploding scarab's arc 1800 to 152, where live's is 450 to 38.

**Kephri aims at the player's tile on every awake tick, and faces nobody while she sleeps.** One
Expert capture, read tick by tick, has 347 facing blocks on her in 462 ticks: 302 `facing coord=`
aimed at the tile the player stood on when the tick ran (a step behind a running player), 40
`facing player=` (the challenge tick, one 35-tick stretch from her first auto after the first wake,
the first tick after the second, and the two death ticks) and 5 `facing type=reset` (the four ticks a
throw flung a player away, and the death). The wire is not change-deduped: **220 of live's 302 tile
faces repeat the previous tile and only 82 change it, over 35 tiles**, and a tsps run of the same room
repeated 172 of 244 over 38 tiles, so the tile re-aimed every tick is live's own form and the room
keeps it as it was. Both sleeps are silent: 0 facing blocks in their 57 and 54 ticks — her last aim is
on the downing tick itself, which is also where a viewer arriving mid-sleep sees none — and her first
one after a wake comes with her first attack, 7 ticks later (831 -> 838, 954 -> 961). tsps re-aimed a
tile on 54 and 51 of those ticks, which is the one difference there was. A `facing type=reset` is not
expressible from a plugin, so live's five are left to the engine's re-add.
The spitter, by contrast, faces its target as an entity on 26 `facing player=` (none of them a coord),
and an NPC's interaction is dropped past two tiles, so that facing needs the engine's
`interaction:keep` flag (`faceTarget`, the pattern the Sire, Zulrah and the Inferno's creatures use).
The arcane scarab faces neither — 8 `facing coord=(3551,5408)` and no `facing player=` at all — so it
holds her centre and carries no interaction flag. The spitter also walks: live took it from
(3556,5413) to (3553,5413) with the player on (3553,5411), stepping from three to five tiles out and
stopping two short, inside its spit's reach rather than outside it.

**Every countdown the room arms ran one tick short.** A countdown is armed during a tick (in a task
or in combat) and the room's own tick then counts it down in that same tick, so a setting of 54
produced 53: the eggs' 15-tick fuse went off on the 14th and the first spit 4 ticks after spawning
instead of 5. Now a sleep of 54 lasts 54 ticks and a sleep of 51 lasts 51. Countdowns a handler re-arms after firing already
measured right and are unchanged. The sleep lengths follow More Overlords, not Medic!: 54 then 51 without it (25 of 25 first sleeps, 23 of
25 second ones), 51 then 48 with it (22 of 22 first sleeps; 15 of 22 second ones, the other 7 last 60,
cause unknown). The first swarm is not part of that: live
spawns it six ticks into the sleep at both downings (rel 80 with the down at 74, 207 with it at 200),
so the sleep's length does not move it and the room now arms six for both.

**The room's thirteen sounds.** Her auto is a synth 6435; the fall of the fireball is 5896 at her
centre within 12 tiles, its impact 6475 once per event at the tile it lands on (range 6 — the room
sent it once per AoE tile, 441 against live's 48); 6592 on each hit she takes and 6596 on each hit a
scarab takes (range 10 each); 6462 both for a swarm reaching her (at the swarm's tile, range 8, no
delay) and with each soldier heal (at her centre, range 9, 30 client cycles late) and 6427 the soldier's (range 9); 6446 on each
egg landing (range 7); 6483 the throw (a synth 70 cycles out); 6436 and 6479 an egg exploding or
killed (range 5); 6480 one per dung tile (range 10, 17 client cycles out and ten apart); 6442 the
dump-throw at her centre (range 9) and a synth 3201 on the thrown player; 6482 the arcane scarab's
relocation (range 9).

**Her shield is four spotanims.** 2141 every three ticks while she is up, 2142 every three while
she sleeps, 2143 on each of the three downings (rel 74, 200, 399) and 2144 on each wake (125, 248).
None of the four was sent. It is one uninterrupted three-tick clock and the tick a transition goes out
on is one of its slots — 2141 at 777, the death 2143 at 780, 2142 from 783 — so both transitions
re-phase the clock instead of letting it run free. Her bars are 13 for the shielded and the downed
form, 21 for the enraged one and 17 for the three overlords, drawn at the cache's own widths (140 and
60).

**Her shield has its own splat, and the bar empties before she goes down.** Damage on the shield forms
takes splat 18 (44 on a max hit) where the enrage form takes the plain 16: live's 82 samples against
this room's 34 of 16. The breaking hit goes out with `headbar id=13 fill 0` and HUD hp 0, and the new
form, the stun and hp 1 all land a tick later (73 -> 74, 199 -> 200; the final hit at 457, the death
at 458 and the challenge complete at 461). At the third shield live sends `headbar id=13
removed=true` (rel 399) and shows the enraged bar 21 only with the next hit (404), and the boss HUD's
three bar components are teal while the shield forms are up — `health_bar_back` 132, `_sliding` 623,
`_remaining` 853, 525 and 58 sends — going back to the plugin's own 25600 / 576 / 800 from 11721
(121 sends).

**A heal shows the shield regaining.** Live sends a heal splat (id 11) on her for both the swarm's
39-43 and the soldier's 7 down to 2 as it is hurt: 36 a fight, 18 in each intermission. The room
raised her hitpoints silently.

**An egg killed by a hit leaves at once.** Live deletes a killed egg the tick after the hit (3 of 3
samples), with no death animation at all and a positioned 6479 where it stood; the engine's death
task kept the body for three ticks. Their 15-tick fuse was one tick short but is right now.

**The overlords depend on More Overlords.** Without it the first sleep brings the spitter alone and the
second the soldier, then the arcane a tick later (25 of 25 fights). With it they are spitter and soldier,
then arcane, spitter and soldier (22 of 22). The soldier heals every 5 ticks (14 samples), the first 7
ticks after it spawns.

**Swarm spawns are bands, not three tiles.** 62 swarms in the capture stand on 22 tiles: five along
the east wall (y 5402-5406), four along the west (5402-5405), and the north and south rows as the
room had them. A trio sits on three consecutive tiles of its band; a single swarm takes any tile of
it. (One kill: a second would be worth having before the north and south bands are widened to match.)

**The exploding scarab is two graphics on one tile.** Live draws 2148 once per bomber (8 for 8 bombers), with
one of the four bursts 2156-2159 on the same tile at `delay=1` and the same height (8 of 8, in the same game tick), where the room drew
2148 on all nine tiles of its 3x3 (171) — only the shadows belong on every tile. The fireball's blast keeps its
per-tile graphic, as live has it.

**The exploding scarabs come only while she sleeps.** All eight of live's are inside the two sleeps:
the first eight ticks into one (74 -> 82, 200 -> 208), then every twelve, four per sleep, the last of the first
sleep bursting three ticks before she wakes (828, the wake at 831) and the last of the second on the wake tick (954). This room kept sending them through her wake, 14 of its 22 while she was
up; the countdown is armed at every down and cleared at the wake.

**The soldier scarab paths smartly.** Her first throw walls off the north-east, so live's soldier walks
21 steps round her body and the dung and attacks on arrival; here it stood behind the trail for 20 and
30 ticks and never attacked in that life. It now carries the engine's `combat:smart-pathing` flag, as
Amoxliatl, Yama, Nex and Vardorvis do.

**A bodyguard heals only what can be healed.** Live's 14 heal projectiles (2150) are its 14 heal
splats: none above the 115% cap and none after she wakes. This room sent 18, two of them at the cap
and three past the wake, with nothing to heal.

**An egg takes the weapon's own maximum.** 3 of live's 3 egg hits in this raid are melee one-shots
(35 damage), and the Wiki's rule is "players will deal their max hit on the eggs regardless of combat
style". This room computed that max from the *selected spell*, so a powered staff (Eye of Ayak) hit an
egg for 1 and it survived (2 of 2); the engine's hit-roll hook now forces the weapon's own maximum for
every style, the way the Nightmare's sleepwalkers do.

**Every projectile has live's own `progress`.** The encoder's default is 64, which all of this room's
went out with. Live's are 0 on her rising and falling fireball (44 and 41 sends) and on a bomber (8),
30 on the soldier's heal (14) and 96 on both eggs (21 and 13); the spitter's 2152 is 64.

**The arcane scarab relocates without blinking.** A `moveTo` drops an NPC from every view for the tick
it moves, so it uses a `telejump`, with its 6482. It takes off with 9598 (78 public samples to one
9597), and the hit that kills it starts no relocation.

**A thrown player is busy.** Live sets `busy` (12393) on the throw tick and clears it the tick after
at four of its six throws (rel 308->309, 387->388, 399->400, 442->443; 29->31 and 167->169 take two),
so the client cannot act while the throw carries the player.

**Her dung lands on live's tiles, not on the straight line.** A throw's trail is its distance + 1 tiles
long. A cardinal throw, and one that leaves her along a pure diagonal, dungs the straight line from
the player's tile with the start tile included; otherwise the trail starts one step along the axis the
player is furthest on the other side of and puts its one narrow-axis step last, so a +5,+5 throw from
rel (2,3) dungs (3554,5411) (3555,5412) (3556,5413) (3557,5414) (3558,5415) (3558,5416) — the start
tile is not dunged. This room dungs the straight line including the start for all of them, 4 of 6
tiles wrong on that same throw. The `exactmove` also starts 5 client cycles in (88 of 89 throws) and
faces the direction thrown, where the room sent 0 cycles and a fixed angle. 23 of the 25 measured live
throws fit this rule; its two leftovers are another party member's trail crossing the box, and of this
raid's own six the (+5,-5) one puts that narrow step a tile earlier, which nothing explains yet. The
dung tile's own `rotation` follows no direction on live either.

**A clicked matching tile turns on the tick the player walks up to it.** Of 19 live clicks 9 flip on
the click tick, all of them made in reach, and the other 10 on the tick the walk ends; in one live
Expert capture 16 of 16 picks turn their face up on the arrival tick, 7 of them clicked from further
off. The 12 clicks here that needed a walk flipped a tick after the arrival (arrival 589, the tile at
590); the 5 made from beside the tile were already right. The engine answers an approached loc click on
the tick after the arrival and takes the opt-in from the click's route, so the board's tiles ask for it
there and every other object click is untouched. A mismatch still flips both faces back down a tick
after the pick, as live does.

**A memory plate turns for the tile the player ended the tick on, one tick later.** Over 11 raids live
turns 89 of 89 plates on the tick after the tick the player ended on the tile, and a run's middle tile
never turns one (0 of 60 passes across a plate). The room's own tick runs before the tick's steps, so
it remembers the last tile of a tick and turns it in the next one. The addition puzzle is left as it
was - every tile walked over counts, running included, which is a reading rather than a measurement; how
live treats a run across it is not measured either (the live raid kept for reference drew no sum puzzle,
and the public captures' activation signal needs decoding).

**Player hits on the healing swarms always deal their maximum.** Every damaging hit on a living swarm
is its full 10 (888 of 889) and all 104 zero splats on swarms come after the killing hit.

**Fireballs and exploding scarabs hit on the explosion's own tick**, on the tile the player ended the
previous tick on (about 50 samples, none a tick later). Nothing is drawn or damaged under her 5x5
(0 of 20,500 shadows and explosions).

**Agile scarabs run and keep their distance.** All 555 recorded steps are runs; they stand 5-6 tiles from
their target, back off from 4 or closer, close in from 7 or further, and spit every 4 ticks all the
while, moving or not. The room drives them itself: with the engine's combat a throw or a dung slide
placed the player and they never attacked again. Their spit flies 50 client cycles plus 5 a tile. The
exact thresholds are fitted.

**Timing.** The first auto after waking is 7 ticks after it (43 of 102; never sooner). A swarm takes its
first step 3 ticks after spawning (140 of 140) and one that reaches her is removed 3 ticks after its
absorb animation.

**Against the Wiki.** The Wiki gives no tick figures for any of the above; the captures are followed
where the two could differ.

**Left out, with the reason.**

- *The player does not turn to the Continue object after clicking it.* Live sends a tile facing at
  the object's own tile (with its `sizez`), for every object click in the game. A generic
  interaction change, not this room's.
- *A throw to the north-west's facing.* Live's `exactmove` facing is recorded for every direction but
  (-,+) (0 north and north-east, 512 east and south-east, 1024 south and south-west, 1536 west and
  north-west); the last is the pattern's and needs a recording standing north-west of her.
- *The flying scarab's death variants.* Live plays one of four (`9597`-`9600`); the capture has two
  samples (`death02`, `death03`) and none repeats, so nothing says whether they are random, per
  scarab or per phase. Needs ten kills in one fight.
- *A second sleep of 60 with More Overlords.* The room plays 48; what selects 60 is unknown.
- *Autos between specials across a sleep* (7 in all six private cases against this room's 5, but 2 to 10
  in public runs), and *the first exploding scarab's tick* (live 4-9 ticks into a sleep, here always 8;
  live also throws one a tick or two after a wake if it is due).
- *The rockfall's third sound, 4459.* In `227/01845` it sits on one fixed tile in all five of its
  events while 6575 and 6556 follow the falling tile, and in three other captures it spreads over two
  or three fixed tiles, so the room's "the next falling tile" is a guess. Needs a capture that names
  the tile and says whether it moves.

Both rooms supply their own track through the hook the raid now asks each tick
(`TombsOfAmascutArea.getMusicTrack`): `toa_boss_kephri` (737) from the tick after "Challenge started:
Kephri." (live 706 -> 707) until the fight completes, and `toa_path_scabaras` (738) for the Path of
Scabaras from its own challenge start (live 601). Outside their challenge both name `toa_ambience` (730)
rather than leaving it to the area, because a room's own map area already plays its track - an untouched
tsps run started `toa_boss_kephri` on the entry, five ticks before the challenge - so the ambience has to
be asked for. A ToA jingle is preceded by silence (147), as live (`sendJingle`'s `silenceFirst`).

Thralls: their hits skip the hit-modify hook, so the shield's own splat (Kephri 18, the Warden 53) is set as the
damage applies; no thrall turns to the Wardens' core. Agile scarabs are outside entity collision.

## Path of Crondis and Zebak: the trap's pose, the roar's sounds and the jugs

Measured on 46 Path of Crondis rooms and 2 Zebak fights of the public rsprox.net archive plus the local
captures of this raid; the ids are the cache's.

**Room graphics** (the Crondis acid clouds, Zebak's dust and splashes, and the other rooms') are sent out to 32
tiles: live sends the clouds up to 31 from the player, the engine's default is 15.

**Path of Crondis.** A spear trap hurts one row: its own, from the spear tile to two tiles past it (spear+0..+2),
on the three ticks after the spear shows (the plugin's `since` 4, 5, 6), and at most once an activation (the
three tick cooldown). The tiles behind the spear and the rows beside it are never hit. A trap reads the tile the
player ended the *previous* tick on, as it already did: the room ticks from the area hook of the first mobile
processed, and NPCs (the palm among them) are processed before players, so no player has moved yet. The plugin
reads `lastTile`, the same tile, so that holds whichever mobile runs the tick. Acid reads the same tile.

Replayed tick by tick on 45 player-rooms of 20 public rsprox.net captures (revisions 223-235, 14 of the worlds Leagues
ones; 74 trap hits, 20 of them spears that no acid cloud could explain): the plugin as it was (a spear hurts its
whole row) lands 72 of the 74 but hurts on 189 ticks live does not. With the footprint above it lands 67 and hurts on
3 ticks live does not. The local captures of this raid (three rooms, 274 trap hits, 118 of them spears) agree: the
whole row lands 252 of 274 with 139 false, the footprint 250 with none. The earlier reading that live hits "off the trap's own column" (25 of 45 hits, 9.4 % of the row's
exposures) counted the whole row as exposed; `223/00014` tick 192, a player on x 3931, is the east statue's spear+2
and is hit with this footprint. Which cells count at the edge does not fall out of the public archive, where every
player is running: a reach one tile wider (spear-1..+3) lands the same 74 hits there and no more false ones, and
spear-1..+2 is free there too. The stand-still runs of the local captures are what separate them - spear-1..+3 would
hurt on 97 of their ticks that live never takes, spear-1..+2 on 25 - so the reach above is the one those runs support,
not one this archive can prove.

**A run's middle tile.** The one thing a 2-tile step adds: the trap also reads the tile *between* the two steps. On
the tick a run starts (the tick before it does not move) that tile counts one tick later; on the tick a run ends (the
tick after it does not move) it counts two ticks later (`spearTiles`). So a player who runs through a firing row is hit
even though neither the tile they started from nor the tile they stopped on is in reach. The interior ticks of a run never expose it (0 of 88 passes, and a
2-tile-a-tick dodge back and forth over a row was never hit). It takes the public archive from 67 of the 74 hits to all
74, and the local captures from 250 of 274 to 266, at 4 false hits publicly instead of 3 and 7 locally instead of 0.

Those are the only two ticks the tick order allows: a trap checks inside the room's tick, when the latest steps it has
been told of (`onStep`, reported after the room's tick) are the previous tick's, so only a run's first or last tick can
be told apart from the ticks in the middle of one.
Nothing here has to know how the run continues.

What is left:

- No public hit is missed. The 4 false ones are two acid hits a tick off (`227/00553` tick 9938, `227/01759` tick 9167),
  one run's middle tile on a firing row that live did not punish (`234/00844` tick 332), the same shape as the hits it
  explains, and `231/00389` tick 183: this rule is right about most runs and wrong on a few.
- 8 hits in the local captures are still missed: the first capture's ticks 1946, 2168, 2464 and 2537 and the third
  capture's 433 and 1209 are spears, its 281 and 301 are acid-or-spear. None of them is a run's middle tile: they are
  the same class as the 7 false hits - the tick a spear's cell is read on is not the tick this rule says - and no
  shape tried (a middle tile at its own tick, a reach one row over, a window a tick wider) lands them without hurting
  on a hundred ticks live never does.

- A trap's hit now also plays the pose of what the player is holding (`getBlockAnim`: block, spear,
  shield or parry on 52 live hits). The hurt voice that goes with it is the engine-wide gap.
- "Water" on the palm resolves one tick later than using the container on it does. Both paths were
  sampled at only two of the same distances (gaps of 3 and 6 tiles), and at both the click lands one
  tick after the item; tsps's click in turn landed one tick before live's click at four of the five
  distances it was measured at. The Wiki states the rule outright ("this saves 1 tick on each
  interaction"). The waterfall's op 1 path is sampled (clicks at 1225 and 1244 of the reference raid) and
  the item-on path is not; neither is changed.
- A spill is a chat-filtered **spam** line, as all ten live samples are, not a normal game message.

**Zebak.** The roar's pools stay the iteration's fixed tiles plus a few at random: at 1431 of the
reference raid the first roar's six sounded pools are exactly the table's, and the tiles east of its rocks
are wet a tick later by the pools' own spread (1432, and 1561 for the second roar). Its sounds are
the scream's seven (5860 5836 5845 5904 5838 5851 5863, at their own delays) and three tremors at
+3/+5/+7, each at delay 1. Live also sends the hydra's 4089 with each tremor, with `loops=0`, which is silent;
the shared sound path would play it, so it is not sent. The first auto after the roar is 11 ticks on (5 of 5).

- **Behind the rocks.** The three tiles east of every rock have acid within 4 ticks of the rock landing (122 of
  122 rocks, public and local), while the island is 30-60% covered: the pools' spread is not left to chance
  there. A pool otherwise spreads to four of its neighbours (live: 3-4 each, fewer when taken); Upset Stomach's
  5x5 keeps the old 1 in 3, unmeasured.
- A wave washes away the acid it passes over (390 of 417 tiles gone after six wave specials).
- Each rock flies 90, 120 or 150 cycles on its own, in both specials; jugs and pools 150. The fixed pools are
  projectile 1555, the random extras 2194.
- The roar's dust is delayed 1 + the Manhattan distance from (3926, 5408) (279 of 279 tiles), covers acid
  tiles, and starts at x 3927.
- A jug rolls from the tick after a wave reaches its tile. A broken jug splashes with 2496 (range 10); one
  rolling into the water with 5869 (range 2) and graphic 68 at height 10.
- Rocks, jugs and Zebak himself end with an empty bar, not one hitpoint.

- The tidal wave slides: a row is added on its start row facing the way it travels, moves by teleport a
  tile a tick and never plays a walk, and turns bloody only on a bleeding player's own splatter, never
  on the arena's scenery. A wave that runs out of floor still throws the player in the water.
- A jug glides a whole tile with the angle it travels: `exactMove` takes the tile it starts from, so the
  glide goes first and the teleport after it, or both ends of the move are the same point and the client
  snaps the jug there instead of sliding it. Rolling north is angle 1024 and the one diagonal 1791; the
  engine's own angle for that step is 1792, the same direction (one unit of 2048, 0.18 degrees, off
  because live's product truncates). A push fires from a diagonal tile too, without the player stepping
  to a side tile first (4 of 4 live diagonal clicks), and rolls one diagonal tile (live: player
  (3930,5413), jug at rest (3931,5412), op 1, to (3932,5411)). The rock it rolls into takes its 5 before
  it shatters, and the seventh acid look (45576) is drawn too.
- A jug's 5 shows on the tick it takes it, on the rock it rolls into and on every jug the first wave of
  either roar catches (`hit id=17 value=5` at the wave, `del` the tick after); the queue's pending damage
  landed after the jug had left the world and was dropped, which is why neither showed.
- The second rock special throws on its own tick, the first a tick later.
  His throw projectiles start 100/128ths into their tile, as live's do.
- The tidal-wave special throws its jugs and pools on its own tick with 9624 and 5908 (1374 and 1480 of
  the reference raid; a tick later in the older captures) and they land on the tail-call tick itself five
  ticks on, not the one after it; blood spells start at
  S+40 and no special pauses their countdown; his barrage heal shows the amount he actually regained.
- `later()` registered inside another tick's callback runs a tick
  after the numbers suggest, which is why the block had drifted. Everything the roar does after itself -
  the dust, the three waves' hits, the crumble, the clear and the special's end - is anchored on the
  roar's own tick rather than on the special's start, so the second roar is 26 ticks in rather than 33.
- A rock worn to nothing keeps its place at 0 hitpoints so the crumble (7717) and
  break graphic (2191) have something to play on. Both it and a jug show their damage as live's own
  splat id 17.
- His hit sound carries ten tiles, not fourteen; he holds one facing at the arena from his add tick
  instead of a compass point, as live does; and the dead form is set on the completion's tick. Both
  bodies then stay until the players leave: live's `del` comes with each player's own exit (1717 after
  `opnpc3` at 1714, with the old instance's coordinates; 204 after 200 in `235/03431`).
- The roar's dust covers the island's walkable floor rather than the bounding box around it (live: 279
  tiles with two rocks).

**Open, and left alone until it is settled.** NPC transformations do not appear on the wire in our own
capture at all: no type change in 4,759 ticks against live's 183, the palm's stages only at the cull
re-adds, the jugs rolling as their plain form, and Zebak's enraged and dead ids zero times - while the
encoder, driven on its own, does write a remove and re-add. So the palm's stage model, the enraged form,
the dead form and the jugs' rolling form are all set correctly in code and cannot be shown to reach a
client yet; what drops them is upstream of the encoder and unidentified. Listed under "Still unverified"
above, with the check that settles it.

**Also left out.** The blood spells' pre-enrage interval (live shows 75/55/51 against the fit's 45; three
samples); the wave's mid-sweep turn to blood at the arena's edges (no capture settles what it reacts to);
the first crocodile wave's few ticks (see "Still unverified"); and the player's hurt voice, engine-wide.

The diagonal push's reach is the engine's own one-tile entity reach widened to the corner: the room asks
its NPC route for `reachDiagonal`, and core judges the arrival as within one tile with the diagonal
included when both tiles beside the corner can be walked onto, while the route still aims at a side tile
(a player two tiles out walks, as live's own two-tile click does). And Zebak's music is the room's now:
the arena's own map music area is `toa_boss_zebak` already, so the room names `toa_ambience` (730) before
the challenge and its own track (736) from the challenge's tick, which the area's music manager sends a tick
later as live does (1309 -> 1311). Returning nothing would leave his track running from the moment a player
walks in - tsps sent it at 2201 for a 2206 start, where live is still on the ambience. The Path of Crondis
answers nothing, because it plays no track of its own: its map area keeps `toa_ambience` through the puzzle,
as live does (the Path of Scabaras is the one that names `toa_path_scabaras`).

## Path of Het and Akkha

Both rooms were compared tick by tick against a live rev-243 solo Expert raid, then every mechanic was re-measured over
the public Het rooms in the capture set (20 rooms including the main-game one). Where a number below is a count, it is
one of those measurements; the room's own comment block carries the ticks.

### Test of Strength (Path of Het)

- **The strike clears the orbs of darkness.** Over 88 strikes in 20 rooms (87 in the 19 public rooms and one in the
  rev-243 raid), 175 of 175 orbs alive on the tick before the shield statue is struck are gone on the strike tick, and
  none without a strike dies there. Each gets its `shadow_rush_impact` (379) a tile away from where it was: 110 one tile
  along its direction of travel, 24 on the orb's own tile and 41 on another adjacent tile. The strike's burst sound (179)
  accompanies 47 of the 175, so live sent one on at most 47 of the 88 strikes; the room sends one per strike, about twice
  that, and it is the one number here that is modelled rather than measured. The orb cadence is not reset: warnings keep
  their 7-tick grid across a strike.
- **The camera shakes on the strike and on the completion**, and nowhere else in the room: axis 2, random 2, sine 10 at
  rate 10 with the reset 3 ticks later on the strike (3 rooms, identical), and axis 0, random 5, sine 15 at rate 10
  with the reset 2 ticks later on the completion. The room sends both through the `CameraShake` plugin, which is this
  file's own pattern (Zebak's death shake goes the same way) - a choice about where a shake comes from, not a
  measurement; both are combat shakes, so the player's display setting governs them.
- **A newborn orb starts on the tile that was warned about.** All 1886 captured orb adds land on a 382 warning's tile
  four ticks after it, and 1768 of their first steps are on the following tick. The room used to move an orb in the tick
  it was born, which reported it one tile along.
- **Mining the seal** runs from the click: the swing message and the opening animation a tick later, the first full swing
  (its animation, `mine_ore` and the Mining xp) 3 ticks after the click and its hit a tick after it (4 after the click),
  then a swing and a hit every 3 ticks, and the room closes the tick after the hit that empties the seal (rev 243: click
  1778, message 1779, swing 1781, hit 1782). It used to run 2 ticks early and close 1 tick late, with the swing's
  animation and sound on the hit's tick.
- **The rockfall** is 6 graphics at a delay of 15, drawn from the ring x 3674-3686 by y 5274-5286 less the block the
  statues stand in. 528 captured rockfall tiles cover 123 of those 129; the four small boxes the room used reached 56 of
  them, so half its bursts fell where live never draws one. Tiles repeat within a strike, as live's do.
- **Every sound the room's mechanics make is positioned** (`sound_area_v2` at a tile with a range): the beam 6540 at
  range 30 at the caster, 6538 at range 3 at a mirror, 6536 at range 15 a tile before the shield, the impact's 6546 at
  range 5, `windbolt_hit` (219, six loops) at range 6 wherever the beam stopped (a wall, the caster, the seal or the
  shield statue), and the orbs' 6545 and 179 at range 4. The pickaxe, mirror and item sounds stay synthesiser sounds on
  the player, which is live's own form for them.
- **A full inventory picking a mirror up** says `You need more space to take this.` (two live samples) and the mirror
  stays on the floor.

Left as they are: the wall layout order (live repeats a layout and skips in 20 of 74 risings, which the room's strict
three-layout cycle cannot produce; the recording that would settle it is listed in the findings) and the pickaxe stand's
full-inventory line, which no capture shows.

### Akkha (Sands of Time)

- **The hit that crosses a threshold stops on the floor.** Live reaches 218, 436, 654 and 872 of 1090 exactly, with the
  cumulative damage matching each floor and the splat reporting the applied amount; the room used to let the crossing
  hit run past it every time (877, 651, 398, 166), which brought every later phase, and the enrage, forward. The clamp is
  applied before the hit lands, so the splat shows what was applied.
- **His bar reads 0** on the hit that takes him down and after the killing blow, as live's does, and the final stand
  itself - the line, the form and 9779 - comes the tick after that hit (2231 -> 2232; the heal 2234, the vanish 2236 and
  the hop 2237). Writing 0 hitpoints does not re-enter the fall: a flag marks the transition, so the death still comes
  from the last blow.
- **His next target** after a special is the player closest to his centre tile; of several as close, the one with the
  highest single defence bonus, half as much again with Dinh's bulwark on, then the first in the party (Wiki, Mod Ash).
- **His specials** come at random, never the same one twice in a row (Wiki). Of the 88 that followed another in 20 group
  fights, each of the six changes came 12 to 18 times; here they used to go round in one order. [581](https://rsprox.net/download/581),
  [1753](https://rsprox.net/download/1753), [1759](https://rsprox.net/download/1759), [1838](https://rsprox.net/download/1838),
  [1844](https://rsprox.net/download/1844), [1845](https://rsprox.net/download/1845) and [1852](https://rsprox.net/download/1852)
  (revision 227, Leagues V). With Double Trouble he picks among the three pairs the same way, and alone he has only the memory
  and the orbs (Wiki). The pair of the detonation and the memory never came here. Two at once go under one animation: the
  memory's with the orbs, the orbs' with the detonation, the detonation's with the memory (1753 ticks 4936, 4889 and 4996, the
  only group fight with Double Trouble found on rsprox.net, and there is none on rsprox.com). The raiders are told of both in
  that order, and beside the orbs or the memory the mark has a tint of its own (4891 and 4998).
- **A special starts two ticks after its animation**: the message two ticks after (16 of 16 in 1753), and with the memory he is
  gone after three (7 of 7), back after 18 with Feeling Special (4996 to 5014) and after 26 without (1106 to 1132). That is
  counted from the tick of the animation, as the room has its turn with the first of its NPCs: before his attack once a shadow
  has a slot below his, after it otherwise.
- **A full attack cycle after the memory blast.** He reappears and attacks 6 ticks later (one cycle), where the room
  attacked 1-2 ticks later, which is the "too fast after a special" a player feels.
- **His hit reaction** is `toa_akkha_defend_01` (5688) as an area sound of range 10 at his feet, once per hitsplat that
  carries damage on him or on a shadow (117 in one live room; a hit that rolls two parts is still one hitsplat, and a hit
  blocked to a 0 sends none: 0 of 30 such ticks). Both captures carry it on the hit
  tick as an area sound and never as a synth on the attacker, so the shared combat-sound table never sends it for him:
  the miner's scoped list keeps it for the other NPC that makes it and leaves it to the room.
- **Wording and ordering:** the trailing orbs materialise *behind* you, and *around* you with Feeling Special. All nine
  recorded fights with "around" (`227/00553`, `00554`, `01751`, `01753`, `01757`, `01762`, Leagues V) have memory blasts 2
  ticks apart, the 32 others with 4 ticks say "behind", as does the main game's `223/00014`. `243/930108` says "around" (2046
  and 2140) and its memory from 2080 to 2102 fits only the 2-tick blasts. The shadows line goes out a tick after the
  crossing hit (live 4 of 4).
- **The detonation** goes off 8 ticks after "You have been marked for detonation!" at path levels 0 and 1, 6 at level 3 and
  4 at levels 4 and 5: 40 of 40 in `227/00581`, `01753`, `01759`, `01838`, `01844`, `01845` and `01852`, all Leagues V. The
  white tint lasts as long (245, 185 and 125 cycles) in 38 of them; the two with Double Trouble have tints of their own (`01753` 4891: 605 cycles, hue 10, saturation 1, lightness
  60, with the orbs; 4998: 245, 6, 4, 86, with the memory). The Wiki has it faster every two path levels, capping at four, without numbers; the 6 ticks at level 2 are
  ours, as no recording has it. He attacks again 6 ticks after the special at every level.
- **Thresholds:** a roll is no more than the hitpoints he has above the next threshold as the attack is made, and pays
  XP for that (1751 with 25, 31, 4 and 47 left is paid for exactly those; the same in 844, 1753, 1757, 1759, 3280, 3429
  and 3431, and no swing there pays for more). It is cut again as it lands if other hits have used up the room, and he
  stops exactly on the threshold (no crossing in 20 recordings goes past it). Attacks made with the crossing shot
  still in the air are rolled and paid the same way and land what is left (3280 pays for 17 and 6 at 5821 and 5822; 6
  lands at 5823). All the hits of one player's attack share the room (ours: no recording has a multi-hit attack crossing a
  threshold); other players' attacks have their own. A thrall's hit stops at the threshold too (1759, 930108 and 1838: 23
  crossings, none past it).
- **Immunity:** (a league's prayer penetration lets its share through his prayer, not through the rest; ours) what is rolled at Akkha in a shaded quadrant, in the style he prays against, or on the tick he reaches a
  threshold is a 0 that pays no damage XP (`onNpcImmune`; 192 "currently immune" ticks in ten recordings,
  none with XP). "Akkha is currently immune to your attacks" goes to the attacker as the attack is made (recording 14
  shadows 2312, swing and line 2316; 1753 swing and line 1158, shadows 1159), never twice within 6 ticks (581 ticks 7615, 7621,
  7627). An immune shadow says so on the swing too (1753 tick 9213).
- **Fire** (all of it from Leagues V, rev 227: no main-game recording has anybody burning): a hit by the fire quadrant says
  "You have been set alight!" and brings five flames, 1, 4, 7, 10 and 13 ticks later, a burn a tick after each, and "The fire
  around you goes out." at 15 (`01757` 30277-30292). Every flame sets those beside alight on its own tick: "Someone has set
  you alight!" to them, and "You have set someone alight!" at each flame with somebody burning beside to the one who burns
  (`01845` 1793-1806, `01838` 1060-1073). Beside is where the two stood before that tick's steps (`00581` 7707). A caught fire
  goes on from the flame it was caught from: five flames from the first, a tick later, and 6 - n from a later one, two ticks
  later (`01852` 31318-31329, `00581` 5142-5149; 17 of 18, the eighteenth raider died on that tick, `01753` 5014). Another hit
  starts five flames anew, line and all (`01753` 4953, `01762` 19877 and 19878). All these lines are on the filtered channel
  (105, 47 of 47). The fire of somebody who leaves the raid is over at once (ours): until their screen has faded they still
  stand in the room, but nobody can catch it from them any more.
- **A burn** does 2 or 3, times the raid's factors, with the +150% cap on the raid level's part alone: 4 or 6 at raid level 310
  and path level 0, 4 or 7 at 300 and 3, 5 or 7 at 500 and 1, 5 or 8 at 500 to 555 and 3 to 5 (121 burns). The Wiki has 5.
  Below raid level 300 there is no recording. A raider whose fire is out can catch another at once, but never the same one
  twice; both are ours, no recording shows either.
- **Stay Vigilant** keeps his style when he has not attacked since the last special: an auto landed is what lets the next
  special switch him, and the special still runs either way. It is latent here, not demonstrable: the room only runs a
  special once its autos are spent, so the no-attack case cannot arise. Live's specials are not gated on landing autos,
  which is the open item and needs a kill where a special comes before he has attacked.
- **The death** is a tick after the killing blow - `npc_akkha_death_spear` (9792) on him and all three enrage shadows,
  their options and graphics cleared, the unstable orbs gone - and the room closes at +3, where it used to play the death
  on the killing tick and close at +2.
- **An unstable orb that hits a player** leaves `akkha_enrage_orb_impact` (2260, delay 10, height 158) and
  `toa_akkha_unstable_orb_impact_01` (5735, range 4, delay 10) on its tile before it vanishes; it used to disappear
  silently. The style switch's 5585 is an area sound of range 14 at him, and the blast's 5727 goes out once a tick
  however many shadows slam together (13 blasts in a live kill, one sound each).
- **His enrage hops are telejumps**: the model stays in view and swaps with the shadow beside it in the same update,
  instead of dropping out for a tick. The shadow he swaps with vanishes and telejumps with him, as live's does.
- **He wanders the arena until the challenge starts** (ordinary NPC wandering, the farthest 14 tiles out), and chases
  through the route finder, a tick behind the player's tile: 779 of 784 live steps fit it, 636 a naive step.
- **Facing.** A living shadow faces out from its corner; in the final stand Akkha and the fakes face in, and never a
  player. Immune shadows keep their tint through the memory and lose their health bar as another is dispelled.
- **The restore in the final stand** shows as a heal splat, and the ranged and magic sounds and the magic impact land
  30 client cycles after the projectile is sent.
- **NPC combat levels** (every room): live sends a level over its scaled NPCs. Ours is a fit to 450 live samples, not a
  known formula: the type's level x (1 + 0.15 x the hitpoints' rise + 0.0014 per raid level + 0.5 x the path level's
  rise + 1% per invocation), within 0.5% of 84% of them. Puzzle rooms' NPCs take no path level.
- **The Path of Het's seal** takes the miner's own hitsplat, and the shake and swing lines are on the filtered channel.
- **Bars:** type 19 at width 100 on every form of his and type 12 at width 70 on his shadows, from the shared bar table.
- **He decides before he moves.** 0 of 1,399 auto-attacks across 20 recordings land on a tick he stepped, and a tick he
  swings he does not move, so a player who leaves his old tile is never hit: one live kill holds 42 ticks of that kiting
  with no swing at all. The room stepped first and swung at the tile the player had not left yet - 8 of its 15 melee
  ticks in one run, 5 of them hitting a player who had already stepped away. A swing already thrown is still not
  cancelled by the player moving, which is live's too.
- **His melee reach is one tile of his footprint**, the corner tiles and the tiles under him included (19 of 20 diagonal
  ticks and 9 of 10 inside-footprint ticks across those recordings). The engine's shared-edge and overlap rules refuse
  both, so melee asks for a two-tile range and the room's own reach check is what holds him to one tile.
- **The living shadows do not stop him:** his footprint enters one 9 times in a live kill and he stands on a shadow's own
  tile on 5 ticks. He walks through NPCs; he keeps his own tiles, and players still stop him.
- **A threshold's two lines come one tick after the crossing hit** (the shadows line, then the immune line; live 4 of 4). The
  room's tick already sees the hit the tick after it landed and deferred the shadow spawn once more, which put both at +2.
- **A blast's damage is taken a tick after it is sent**, from the tile the player stands on then: 6 of 6 steps out of a
  blasted quadrant were not hit, where the room hit all 23 dodges in two runs on the send tick. The far half lands a
  second tick later, which no capture measures: it is the room's own near/far split, shifted by one.
- **The killing blow is not one of the hits that move him** in the final stand: live's kill plays no vanish and makes no
  hop, where the room hopped him onto another tile as he died.
- **An unstable orb** slides along by an in-view teleport instead of walking, spawns facing the direction it travels, and
  ends silently at a wall - 57 of 58 in a live kill, where the room burst 32 of 63. Its 2260 impact stays for an orb that
  hits a player. An orb born on the arena's rim, where live starts them too, takes its first step: 18 of 63 used to die
  on that check without ever moving.
- **His music.** The arena's own map area is `toa_boss_akkha` (739), so it used to start with the entry; live runs
  `toa_ambience` (730) there until the challenge and brings his track in two ticks after it starts (730 throughout
  1804-1829, 739 from 1832 for a start at 1830, 730 again at 2279 after the kill). The room returns both through
  `getMusicTrack`, naming the ambience rather than returning null, and the Path of Het puzzle plays `toa_path_het` (732)
  while it is on and the ambience around it.
- **The room's lines use the client's own tags** - `@mes_hl_mag@`, `@mes_hl_pur@`, `@mes_hl_gre@`, `@mes_hl_red@` - as
  the rest of the raid does, so the colour follows the player's chat settings, and the trail orb's spawn sound 5722 is an
  area sound of range 4 at the orb rather than a synth on the player.

Left as they are: the arena entry tile, whose spawn line lives in the shared room table rather than in this room's file,
and the far half of a blast's damage, which no capture measures.

## The Wardens

Measured over **43 recorded Wardens fights**: 41 in the public archive (revs 223-235, each split at its own
`Challenge started: The Wardens.` message - for example `227/00101`, whose Wardens room carries 154 of the pyramid
despawns below), one rev-243 main-game solo Expert kill at raid level 355 (the reference raid, recording `243/930108`, which the review bot indexes and whose ticks are cited below), and one kill on ours. Every number below
is re-derived over all of them; where one kill and the corpus disagree, the corpus wins, and every count here is the
corpus's with the one sample it contradicts said out loud.

**Hitsplats.** Every hit that lands on a shield form is splat **53**, and a max hit **55**, for player and thrall
alike: 53 appears in all 42 fights with a shield hit, 55 as the max hit in 22 of them, and the rev-243 kill alone is
87 x 53 and 4 x 55. A hit that does nothing - the wrong style, or any hit while the siphons are up - is the block
splat **12** (13 on the shield forms in one kill, 294 on the final Warden, 100 on a siphon over the corpus), not the
red zero the engine draws when a hit's damage is zeroed. What is rolled at the final Warden while the skulls are out,
or at a siphon with ranged or magic, is a 0 from the roll (`onNpcImmune`; Wiki). A shot already on its way as the skulls go out
lands in full: 19 recordings from 227 to 243 show damage 2 or 3 ticks after the skulls, 101 swings 13069 and 13122 with the
XP for the 13 and 29 that land, 930108 for 9 and 7. Only 14 (rev 223) has a 0 (4109). No thrall attacks the Warden while the
skulls are out, or a siphon (930108). A burn does hurt a siphon: the Wiki says so of the Eclipse atlatl's set effect. The combat masteries' 60% prayer penetration lets 60% of an attack made during the skulls through, with XP for that: in Leagues V 101, 1753 and 1852 land 13 to 36 (the 60% is the Wiki's; the shots are too few to measure it). Demonic Pacts' prayer penetration pacts let their own share through the same way.

The splat goes on each **part** of the hit. What `onNpcHitModify` hands over is the `PendingHit` wrapper, which has
neither `setSplatTypes` nor `isMaxHit` - its `HitDamage` parts do - so setting it on the wrapper was a silent no-op
and none of 53, 55 or 12 reached a client until this was corrected.

The **exposed body** is hit by nothing but the core's mirror: a hit on the core puts **43** of five times its damage
on the kneeling Warden, in the same tick, 22 of 22 (`Elidinis' core 53 -> Warden 265`), and a 43 on the core's own hit
with it (`243/930108` tick 2577: 43 of 53 beside 43 of 265). Written through the hit queue
that mirror landed a tick later and with the engine's own 17, so the splat and the hitpoints are set together on the
tick of the hit. The core itself sends no overhead bar at all; every other NPC of the room does, and live's ids are
now on them - **20** on the obelisk, **36** on both phase-one wardens (driven by the platform's charge), **38** on
Elidinis' two shield forms, **21** on the exposed Warden and on Tumeken's final body.

- Against the Wiki: the Wiki's Warden pages give no splat ids at all, so these are the recording's.
- **Not implemented, deliberately:** a second shield splat, **54**, appears 3794 times in the twenty rev-227 public
  fights and never in rev 243 or rev 223. It is interleaved with 53 at the same values and the same player
  animations, so it looks like a shield-soak splat, and it is left out because a rev-227-derived rule would invent
  it. **16 also appears on the shield**, 443 times across 40 of the 42 fights, so "16 means we are wrong" is not a
  rule either - the bulk is what is implemented. And **43 on the body is a rev-223/243 behaviour**, not a universal
  one: the rev-227 fights mostly send plain 16/17 there.

**The room's music.** The Wardens room is **silent** while it is idle and plays **`toa_boss_wardens` (735)** from
the challenge: live sends silence (147) 0-2 ticks after the rebuild into the room, "Challenge started" is followed
by the boss track 0-3 ticks later, and that first send has every fade at 0. The room answers the area's
`getMusicTrack` hook, so the raid's own `TombsOfAmascutArea` passes it through and the music manager sends it a tick
after the start, as it does for the other bosses. The silence is named rather than left to the ambience: the
arena's map music is the boss track itself, so "no track" would start it on arrival, 54 ticks before the challenge.

**The boss bar.** On a shield form live draws it blue - `if_setcolour` 303:14/15/16 = **5280 / 21088 / 28480**, in
3 of 3 shield episodes - and the value it writes each tick is **its basehp minus the shield still standing**: with 8
of the shield left the bar carries 332, and at none left it carries the full 340, so the bar fills as the shield is
broken rather than emptying. The exposed form and Tumeken's final body use the HUD's own 25600 / 576 / 800.

**The energy skulls (P1).** Orbs are added in pairs, one on each of live's two trough tiles, `(3805, 5154)` and
`(3811, 5154)`, every 2 ticks: 1524 adds over 42 fights on those two tiles and nowhere else. tsps had them a tile in
from that, which is why the tile a player learned to block from did nothing until the orb stepped onto it.

- **A block is within one tile, not the exact tile.** Of 70 absorptions over 6 fights, 63 are on the orb's own tile
  and 7 one tile **orthogonally** - never diagonally. "Within one tile" (Chebyshev 1) is what is implemented, so
  four diagonal tiles are accepted that no recording has ever shown; the alternative is Manhattan distance, which
  matches all 70 and is a stricter rule than any of them requires.
- **A successful block is three things in two ticks**: `fx_wardens_energy_death01` (9735) as the orb's own
  sequence, its 3 damage on that tick, and the orb gone on the next. 70 of 70 absorptions have all three. An orb
  that would appear beside a player never comes at all - the player takes the 3 and no skull reaches the Warden.
- **An orb moves the way live's do.** Every one of live's 1,017 steps is a teleport with its `exact_move`
  (`delay2=30`), not a walk, so each step glides the skull from tile to tile.
- **The tick an orb is added, it stays on its trough tile**, so a player blocking one bursts it at **add + 1** (6 of 6
  skulls blocked as they spawn) and an orb that gets through reaches its Warden at **add + 9** (123 of 123).
- **The client's glide out of the trough** is live's: the add carries an `exactMove` over 30 cycles from one tile back
  in the trough onto the spawn tile, straight outward (218 of 218), west at angle 512 and east at 1536. An orb keeps
  that angle on every step and faces the tile it goes to.
- **Failing to block is a miss, not damage.** The other 1153 skulls in the corpus reach a Warden, play the same 9735
  and touch nobody: there is no 3-splat, and the only feedback is the Warden's charge bar and the energy ball that
  fills it.

**The energy siphons (P3).** Each one is heard landing (6159, range 6: 22 a room) and on every 2-tick feeding (6230,
range 7: 170 a room); tsps sent neither. They are added facing the tile **north** of themselves - 1316 of 1316 live
adds look north out of the obelisk - and a damaged one turns the other way, to the tile **south** of itself, the
Warden's side, on the same tick it goes red (1070 of 1070 hit siphons turn south, 18 of 18 in the rev-243 kill). Both
directions were the wrong way round before. The turn is a face-coord on the wire rather than a transformation the
transcript shows: live and tsps captures carry no `[transformation]` block at all.

**The turn is one tick after the hit, and the pair never splits.** Over seven live recordings, 769 hit siphons: the
turn and the red form are on **one tick** in all 679 that respond - the tick after the siphon's killing splat in 621,
and on the splat's own tick in 58, which are the ones where two attacks resolve in that tick. The room sends both from
one `later(1)`, so a tsps capture shows the turn at hit + 1 in 18 of 18 and the red form is in the same callback.

A siphon is also worth the raid's own **1x** points. The room spawned them at `points: 0`, so a whole set of siphons
paid nothing where live pays for the damage - about 90 points of one kill. One sample, kept as one.

**The siphon countdown is 2N+4.** Live's sets expire after 12, 14, 16 and 18 ticks with 4, 5, 6 and 7 siphons left:
exact in **6 of the 172 sets** in the corpus, and **no set anywhere exceeds it**, which is the stronger statement.
152 of those 172 sets end when the players destroy the last siphon, so most cannot measure a countdown at all. tsps
had 3N-3, and its wire ran a tick short of even that.

- **Sets of 9 and up are unmeasured, not extrapolated.** Every group set in the corpus ends 1-5 ticks after the
  players' last kill, so a group's countdown never fires; 2N+4 is applied there because nothing contradicts it, and
  marked unmeasured.
- **Insanity's branch (2N-2) has no sample at all** - no capture has Insanity on - so it keeps the file's own value.
- Against the Wiki: the Energy Siphon page describes the mechanic but gives no tick count.

**The failed set's shockwave** travels out from (3936, 5161). Each tile is struck as the wave reaches it, its
graphic's delay (30 cycles and 6 a tile) in whole ticks after the set expires, so **+1 to +3**, on whoever stands there
then, as the floor slam does: 17 damage at +2 and 71 at +1 on live, and 10 of 10 players who had stepped off in time
took nothing. It covers a fan of **147 tiles less the set's own siphon tiles** (nine rows from y 5157, x 3932-3940,
widening to 3926-3946). It hits for 8 a siphon left, scaled (17 at raid level 290), and 32 under Insanity (71 at
310): one sample each, one siphon left in both.

**A floor slam** rolls a base of 12-20 and scales it (22 of 22 hits at raid level 290 are one of floor(12..19 x 2.16);
20 rests on two public hits).

**The siphons' bar** is live's headbar **0** (30 wide): full from the tick after a siphon appears, empty (red) on the
hit and the tick after, then removed. A siphon draws no hitpoints bar of its own.

**The energy ball (P1)** is settled a tick before its splats: the graphic, the landing sound (delay 15) and the damage
roll go out on shot + 13 from where everyone stands then, and the splats on shot + 14, so a player can eat for them.
It does nothing only if the obelisk fell at shot + 11 or sooner (9 of 9; every ball with a fall at + 12 or later hit).

**The enrage** restores a fifth of the Warden's hitpoints with heal splat **6** on her, and its tick is its own: no
slam and no aura goes over the Warden's 9684 or Amascut's 2231.

**Sounds.** The room sends the ones live sends with the Wardens' sequences (special 9667, waking 9663, death 9662,
stagger 9680, unpositioned, at their delays) and with the obelisk: its fall (6131, and 6191 along the trail), opening
(6182, 6256, 6234, 6135 at range 9), the beams (a whistle 6128 a tick before, then 6145 and a ten-part thunder at both
ends of each line), the windmill (6092 a turn), the skull bombs (6260, 6055, 6266), plus the ranged bolt's impact
(6257) and the core's landing (6201). The trail sounds on the west side are mirrored from the three recorded east ones.

**The pyramid special (P1).** The pieces land, their loaded forms follow a tick later, the strike animation is 4
ticks in, the leave goes out at 8 with `toa_wardens_magic_ceiling_lights_despawn_01` (6077) **once per pyramid** -
62 over the room's two specials, 30 and 32 pieces apiece, at **range 2** as the capture has it - and the tiles are
cleared at 9. Only the sound was missing; the
offsets are now named constants.

- **Unresolved:** measured from its own loc tick, the tsps capture put the strike at +2, the leave at +6 and the
  removal at +7, two ticks earlier than the code's own `later` schedule for all three. Nothing in the room explains a
  2-tick shift on three of five tasks and not the others, so the offsets are left at live's and this needs a fresh
  tsps recording of one blade special to settle.

**The last phase's floor.** The rows fall in one fixed order and no other: `y=5165` first, then 5164, 5163, 5162,
5161..., 21 columns from x 3926 to 3946, the first row **6 ticks after the enrage animation 9684 in 41 of 41 fights**
and the next **18 ticks later in 37 of 39 gaps**. **How many rows fall is only how long the fight lasts** - 1 row in 17
fights, 2 in 14, 3 in 6, 4 in 3, 5 in 1 - so there is no row count to implement, and the table simply runs out.

- Each row is now heard: `enraged_tile_swoosh_01..04` (6247, 6153, 6124, 6219) on the row's own tick, with delays of
  0/30/60/90 cycles and at **range 9** at (3936, row) as the capture sends them (the tile the room uses), and
  `enraged_strong_wind1/2/3` (6160, 6216, 6107) as `synth_sound`s with no position at the row minus 2, plus 4 and plus
  10 (3226, 3232 and 3238 for the row at 3228, and the same every 18 ticks).
- **Amascut herself:** her draining graphic (2229) rides the Warden's own 3-tick aura through the enrage, and her
  enraged form changes with the 9718 animation plus `_enraged01` (2231), both at delay 1 on the same tick. **2229's own source and
  cadence are not established:** 32 of them in a 76-tick enrage is faster than one every 3 ticks, so the aura pulse
  cannot be their only source - they are put on it as the nearest cue the room has. Her `_flash01` (2230) is left
  out: 3 events in a whole kill with no rule behind them.
- The kill is carried by `full_wind1/2` (6143, and 6044 at delay 330) a tick after the killing splat (3297 -> 3298) and,
  22 ticks later (3320), by `amascut_despawn_03` (6051) and the glow `spotanim_amascut01_sucking01_glow01` (2232), both at
  delay 30, with her leave animation 9719.

**The phantoms.** Zebak's breaks in the air four ticks into each attack: live spawns its helper NPC, `SPOTANIM_ZEBAK_RANGED01_NPC` (11744), at **attack + 4** with `zebak_mage_split` (2186) or `zebak_ranged_split` (2185) **on that NPC at height 535**, alongside the fragments (2181/2187) and the impact sound - 457 of 473 attacks over six recordings, and never a graphic on the tile. The room drew **no split graphic at all** there: it sent the fragments and the impact but not the split. It now spawns the helper NPC at attack + 4 and puts the graphic on it at height 535 - on the NPC and not on the tile, because a tile graphic carries its height in one byte and 535 would arrive as **23**, on the floor. Its **damage lands 8 ticks after the animation, 45 of 47**, and it was going out at 7.

Zebak's Phantom was also **silent**: five `synth_sound`s carry each of its 47 attacks, two of them delayed. The
volley of the style it drew - 5823 magic, 5819 ranged - and the jug or projectile it redirects (5878, 5896) at the
attack, the redirect 120 cycles behind it, and the split's impact (5884) with the split at +4, 90 cycles on. All
five are unpositioned.

Ba-Ba's boulders are heard as they leave (5949, at her animation) and as they land (6014, sent with `delay=150`
cycles, both of them unpositioned as live sends them), and they **hit 6 ticks after the animation**: measured as "on
the rubble tile at the end of anim + 5", 56 of 67 boulders hit there against 11 that did not, where anim + 4 reads 13
on and 86 off. The `11 of 11 at +4` this section used to cite were the **12:0 block splats of Zebak's Phantom**
landing on Ba-Ba's animation ticks, not her own hits. The Insanity pair (3 ticks) has no sample and is untouched.

**The moving Warden has no range.** Live Elidinis throws from 9 and 12 tiles off its footprint; an earlier count of 1,023 attacks that never went beyond
5 read the end-of-tick tiles of players who stayed close, so it showed no limit. It walks after its
target only in the two ticks before its next attack (the fourth and fifth of six), a tile a tick, and only while the
target is more than 4 tiles off the footprint; at the start it walks out the same way until within 4. Tumeken as the
moving Warden is unrecorded here and does the same. Which way a diagonal step bends is not settled.

**The phantoms** are added turned in to the floor, facing (3936, 5161) (54 of 54), and make their first attack a whole
interval after the add. The exposed Warden faces its core for as long as the core is out.

**The thunder of the enrage** strikes 9 tiles a tick until the set that starts a tick ahead of the second row, and 20
from then on. Live's counts vary from tick to tick (9, 9, 5; 22, 17, 15) by a rule the recordings don't settle.

**The slam cycle.** The first slam after a siphon set comes **9 ticks** on, and a set's ending chooses what it is
counted from: from the release (9681) of a failed set, 9 in 4 of 4 - and 6 of 6 in the public archive - and from the
stagger (9680) of a destroyed one, 9 in 133 of 133 over 18 recordings. Both were a tick early: the countdown is armed
from a `later` and the room's own turn takes a tick off in the same cycle, so each arm now carries that tick back.
The same arm puts the phase's own first slam at **+9** from the room starting, which is live's 21 from the phase-two
kill (12 of them the handover).

- **The skulls are sent on the slam cycle, one tick before the next slam**, not on the threshold crossing that starts
  them: live's last slam to its `charge01` (9682) is the slam interval less one - **+3 at speed 4, +4 at 5, +6 at
  7** - in about 100 measured sends (4 of 4 in the rev-243 main-game kill, and 16 of 16, 28 of 28 and 10 of 10 in
  three of the public rooms). The send takes the next slam's slot; the room no longer slams on it.
- The slam's own damage rolls on the tick its graphic reaches the tile, read against the player's tile at the end of
  the previous tick.

**Overclocked.** Slam speed is 7 normally, 4 with Overclocked 2 (10 slams of 10 on live) and 3 under Insanity; with
Overclocked **alone** tsps says 5, which is the Wiki's number (its invocation table: one tick faster, 5 ticks per
slam), and **no recording has Overclocked without Overclocked 2**, so that 5 has nothing to check it against.

**The revive between the two phases.** The fallen Warden's revival animation (9664) and graphic (2218) both go out
with live's 120-cycle delay and always did. The capture showed neither, and of the two causes to check, one is ruled
out by the code: `revived.npc` is the static Warden spawned once when the room is built, set untargetable and never
nulled, and the same object carries the phase's own leg graphic. What is left is distance - the revived Warden
stands 15 tiles from where the player was, exactly the NPC view distance tsps used to cull at - so the arena's view
distance is the fix, not a line in the room.

**A Warden killed as its core goes back.** A hit can still land on the core as it turns back, 3 ticks before the
kneeling Warden rises. If that hit kills it, it stays down: the other one has been restored.

**Penetration.** An obelisk hit turns the protection prayers off, with "You've been injured and can't use protection prayers!"
(a plain game message), and takes 30% of the current Defence, rounded down: 124 to 87 (`227/00553` 11013), 116 to 82 (`01753`
7126 and 7297; `01759` 4894 and 10952), 117 to 82 (`01852`, seven times) and 107 to 75 (24587). A hit comes before anything
else that moves the level on the same tick: smelling salts, which give 25 back, at `01852` 19994 (82 to 58 to 83, five ticks
after another hit) and 25020 (117 to 82 to 107), and a level of the slow recovery at `01759` 7275 (116 to 83). That is 16 of
16 hits, all Leagues V: no main-game recording has the invocation on, and the Wiki says "lower defence level" without a
number. All 16 also take 30% of the current Prayer points, rounded down, which the Wiki doesn't name: 85 to 60 (`00553`
11013). With Deadly Prayers its fifth of the damage goes on top, the 30% being of the points before it: 69 to 43 by a hit of
32 (`01753` 7126). No other skill falls. Of the 16, 11 are skull bombs, 3 the windmill (`01759` 4894, `01852` 20245 and 24909)
and 2 the beams (`00553` 11013, `01852` 25020); that lightning does the same is ours. Two of its strikes one tick apart, and
one that does no damage, aren't recorded: ours takes both levels at each.

**Left out of this section, with the reason:**

| What | Why |
| --- | --- |
| shield splat 54 (3794 hits, rev 227 only) | absent from rev 243 and rev 223; adding it would invent a splat from one revision |
| the group siphon countdown (N >= 9) | every group set in the corpus ends before its wave fires |
| the final Warden's add a tick later than live's | the handover fades and teleports, so the add reaches the wire 16 ticks after the kill against live's 15; the first slam is on live's +21 |
| `_flash01` (2230) | 3 events in one kill, no rule |
| the Warden's defend sounds (6591, 6595) | the engine's shared path, not this room |

## Simplifications

- **Logout and failure:** see `Raid.onLogout`, `Raid.rejoin` and `Retrieval.*` (built from the Wiki and 227/01762; the chest is the [shared retrieval service](gravestones.md#item-retrieval-services), its fee a grave's by value). A raid that fails with no attempts left loses what every other retrieval service holds; any other death here doesn't, and an unsafe death elsewhere loses the chest's items (Wiki, Death mechanics).
  - A login's game window is sent after `Raid.rejoin`, and again as the player presses Play on the welcome screen. It closes the raid's panel and has every side tab, so both times the raid opens the panel again (`Raid.showAfterLogin`), and a ghost still has no inventory or worn items tab. The lobby's overlay (773) comes back after Play too.
  - **Hardcore players** (Wiki: a death here is always dangerous, an eject is safe): at the next login, wherever it is, a rejoin that counts as a death costs the status or a group's life, with or without a death invocation, and so does a wipe. One logout costs at most one. A kick or a server update is not the player's doing and costs neither.
  - A member who has died in the encounter is still in it until the party completes or fails the challenge. Their logout is the death they already had, not a second, and an escape crystal does nothing for them: back while the party is still in the raid, they rejoin as a ghost; otherwise a death invocation's wipe takes their items at login, as a living member's logout in the encounter does. A living member's crystal still turns that logout into an eject with everything kept.
  - A member whose death is still under way counts as standing: the team wipe check waits for that death to finish as the raid's, so a failed run stores everyone's items in the chest, also the last to die. A failure also waits for any death under way elsewhere in the raid (10 ticks at most).
  - Every death begun in the tombs is the raid's, as is one under way when the raid lets its member go (a failure, a teammate's abandon) or when the leave's fade moves them out, wherever it finishes: the items stay with the player, nothing a failure stored in the chest is lost, and someone already out of the raid gets up in the lobby. A death that stops on an error before its death hooks ran is the raid's as well: a member in the raid is down as after any death. One that stops after them has been settled already and is not counted again. Either way the mark goes with it (`player:death-failed`), as it does on logout and login.
- **A party that doesn't move as one:** the first member out of a beaten room moves the party on, and the way out stays for the rest, whoever goes first.
  - Osmumten stays in a beaten boss's room, and the Teleport crystal in the Wardens', until the raid ends. They take a member left behind to the room the party has reached by then.
- **No raider or party is left without a way on.** Found by a party of three on a running server; no recording shows these moments, so what happens instead is ours:
  - Phase two's end takes every living raider to the last fight, also one still in the corridor, and so does arriving from the Nexus during it. The ledge above that arena has no way down, so only ghosts wait there.
  - One of Akkha's shadows is dispelled a threshold. A shielded one takes nothing, thralls and hits already on their way included, and of two that fall in the same tick the first counts.
  - A raider in the water as Zebak dies is put on the island.
  - Flipping one of Scabaras' tiles holds the raider for the flip only, however the challenge ends meanwhile.
  - The mirrors of a raider who dies, logs out or leaves in Het's puzzle go back to the loose mirrors' own places.
  - A member who died and logged out stands up on their return if the party has won or lost the challenge meanwhile, as they would have by staying.
  - A member who dies or is taken elsewhere in the fade from the lobby never went in, as on the way into the Chambers of Xeric: the death is one like any other outside, and rewards still waiting from the last raid stay theirs. Clicking Entry again changes nothing.
  - A member who never went in leaves the raid and its party where they are: by leaving the lobby or logging out there, or when the party moves on without them (ours, as in the [Theatre of Blood](theatre-of-blood.md)). One who did go in is taken back to the lobby, as before.
  - A member who dies in a beaten room after the party has left it gets up at the start of the room the party has reached, and is in it from then on.
  - A member who is logged out as the Wardens fall gets that room's points and has their own chest, roll and pet or unique, waiting for their return while the raid lasts (ours; Wiki: a player who rejoins "continues as normal", and the points of one who disconnects count towards the unique). One who left for good has none, and only their points count.
  - A question answered late (the entrance's warning, a path, a barrier, a way on, another party's) only counts while the player and the party are still where it was asked.
- **Restart recovery:** logging in inside the tombs without an active raid returns you to the lobby. The raid exit also returns stranded players to the lobby.
- **Lobby scoreboard** (46071, interface 775): personal records only; the world columns show "-" (no world-wide records).

## Checked against the Wiki and the cache

The first version was written without access to the Wiki or the cache, so it followed Near-Reality alone. A later pass checked it against both, along with RuneLite's gameval names (Jagex's own names for animations, spotanims, interfaces, varbits and varps).

**Ids:**
- **Animations:** every boss's matches its name. Zebak's and his tail's melee animations had been swapped.
- **Projectiles and graphics:** all are named and fit.
- **Interfaces 771–778 and 481:** all are the ToA groups they're used as. The boss health HUD (303 at `161:2`, varp 1683, varbits 6099/6100) matches a live capture from the Gemstone Crab.
- **Varbits and varps:**
  - The reward niche (46224) switches on `TOA_SHOULD_HAVE_LOOT` (14319); 14139 was a PvP Arena varbit.
  - Points had been sent to "varbit" 3586, a farming varbit in this cache. Now only each player's final loot points are sent, to `TOA_PERSONAL_CONTRIBUTION` (varp 3606), as OpenRune does.
  - The crocodile wall openings (`TOA_WALL02_CROCODILES04`, 45434) and Zebak's rock steps (`TOA_ZEBAK_CLIMBING_ROCK`, 45509) are the cache's.
- **The obelisk's interfaces:** the party list (772) and details panel (774) are built from pause buttons (`resume_pausebutton`), as OpenRune sets them. Ours had set op1 events, and the member rows always got the leader's view value.
- **The preferred number of completions** is cleared with 0, as the prompt says. The client answers 0 for a prompt that is closed as well (`meslayer_close`, script 299). The panel can be used behind the prompt, which ends with Back, Disband or anything else that closes the panel, when another screen opens over it (the chat channel's setup), and when another party takes this one's place on it. No number is asked for while another screen is in the panel's place. A number answers only the prompt it was typed into. The panel can be used behind its questions as well: clearing the Invocations, quitting for another party and overwriting a preset do nothing once the list or another party has taken the place of the one they were asked about. The two screens' buttons count in the lobby only (ours).
- *Ours:* whoever would quit their party for one that has gone in, ended or filled up meanwhile stays in their own. Applying to such a party leaves an earlier application as it was.
- **The details panel's button numbers** come from its cache scripts: the 12 fixed buttons (enum 4792), Kick at 12–19 (script 6725), Move up at 20–27 and Move down at 28–35 (scripts 6722 and 5345), the applicants' Accept from 36 and Decline from 44 (script 6746), and the invocations from 52 in enum 4664's order (script 6754). Ours had Accept at 20, Decline at 28 and the invocations at 36, so Accept toggled an invocation and the invocation buttons were 16 off. Enum 4664's last two, Blazing Tombs I and II (structs 5892/5893, an event's), aren't offered. Those buttons click through with `.cc_resume_pausebutton` (operand 1: the child found with `cc_find 1` on 774:1). The client used to resume the clicked button itself whatever the operand, so the server never heard those clicks.
- **Options:** every hooked NPC, item and loc option exists in the cache. The supplies bag's are *Open*, *Withdraw 1*, *Withdraw All* and *Resupply*, and now all work.

**Behaviour, against the Wiki:**
- **Raid scaling** (raid level, party size, path level) matches.
- **Zebak:** max hits are now 38 melee and 16 magic/ranged, and a wave hits for 6–10.
- **Kephri:** her attacks speed up with path level, and her fireball's max hit is 24.
- **Ba-Ba:** Protect from Melee fully blocks her melee (since June 2025), and her boulders have 27 and 31 hitpoints at path levels 2 and 4. She is worth 2 points per damage.
- **Zebak's water:**
  - A wave that runs out of floor throws the player into the water (5 tiles, from OpenRune).
  - Swimmers can't attack or run, and climb out by the rock steps.
  - The water crocodiles (11741: bubbles with strength 70, so a max hit of 8 before scaling) bite swimmers every 2 ticks.
  - A bite bleeds 1 time in 4 instead of hitting: 5–10 at once, then 1–8 on each tick spent moving, for 10 ticks. These numbers are OpenRune's; the Wiki only says moving makes it worse.
- **Crondis puzzle:**
  - The palm needs 175 water, plus 125 for each extra player.
  - The boss HUD counts the water from 0/175, and the palm's water bar is over it every other tick, empty until watered (private captures).
  - A crocodile bites for 18, plus 3 for each acid or spear hit in the last 30 seconds, up to 36.
  - Crocodiles go for anyone carrying water nearby, then a watered palm, then someone without a container who hit them.
    A player holding an *empty* container is safe, as the Wiki says: in a local solo capture of the room, with the palm dry
    and nobody carrying water, the player (container in hand, empty) hits a crocodile ten times over 258 ticks and it only
    turns to face them. The crocodile's combat method refuses a swing at such a player too, so a target the engine sets
    when they hit it never lands a bite. No capture has a player without a container hit one, so the third step is the
    Wiki's.
  - Left out: in that capture the crocodiles keep crawling about and closing in on the waterless player. Here they drop their
    target and wait while the palm is dry and nobody carries water; how they choose where to crawl is not measured.
  - One crocodile per corner every 46–50 ticks, at most 8 alive: `231/00389` fills to 8 over eight waves 46-50 ticks apart, and
    `227/01838`, a seven player room, spawns 4 and then 4 and stops. The wave is ceil(players / 2): the rooms' waves are 1, 2,
    3 and 4 as their parties grow.
  - A bite takes half of the water carried and says nothing - the container reads 25 % and then 13 % across one, with no spill
    line and no sound. A trap's hit is the loud one. Both keep the larger half, so neither ever empties a container: in the same
    capture the player fills once and takes 21 trap hits, each with its spill line, before filling again, and a crocodile
    still goes for them after 19 of them (a player with no water gets no spill line). This rests on that one solo capture,
    which is also the only place a crocodile bites a player at all: the public captures' crocodile attacks (25 over the 20
    captures) all land on the palm.
  - A bite still fails Perfect Crondis: the Wiki's task is "without anyone losing water from their container", and the capture
    cannot say otherwise - it carries no Perfect Crondis line at all, not even after its trap hits.
  - A palm bite is 2–5 from a solo palm in that capture: of its 31 bites the splats read 2 ten times, 3 seven, 4 nine
    and 5 five. The public rooms' eight solo bites are 3, 4 and 5, so 3–5 is the floor the archive itself shows; the
    party figures below stay a fit.
  - A failed attempt leaves the water container in the inventory, emptied, and the pair on the floor where it lies. In a solo
    capture (rev 243) the container stays through the reset and goes only as the raid is left; the next attempt's 16 trap
    hits spill nothing, where all 23 taken with water in the first one did (the container read 13 % just before it failed).
  - From OpenRune: crocodiles enter from one of three sides, a wave comes every 46–50 ticks, and they wake 4 ticks after spawning.
- **Invocations:**
  - On a Diet blocks all food, honey locusts and Guthix rest included, but not Saradomin brews (Wiki, Changes: hotfix of
    26 August 2022).
  - Dehydration blocks nectar, ambrosia, Saradomin brews and Guthix rests.
  - The help invocations cut supplies to 66%, 33% and 10%.
- **Supplies:** the helpful spirit's chaos pack is rolled (1–8 nectar, 0–6 tears, 0–2 salts, with rare ambrosia and adrenaline), and the power pack has 1 liquid adrenaline. A supply used on the bag goes back in (from OpenRune). Ambrosia acts as a dose of antidote++ (Wiki): besides curing poison and venom it grants 12 minutes of poison immunity, the first 18-36 seconds of it venom immunity too. The 36 seconds is the maximum — the dose joins the running poison pulse, so the first step can be short (rsprox 3280: venom resistance ended 33 ticks, about 20 seconds, after the drink; 1003237 on a fresh pulse).
- **The Wardens' void art:** the map keeps the collapsed floor's "Void" pieces (45726–45738) on plane 2, above the final arena. OSRS builds the room without them. The final room hides them, so they no longer show before the floor starts falling.
- **Tumeken's shadow:** see [tumekens-shadow.md](tumekens-shadow.md).
- **Ghosts:** a ghost's inventory and worn equipment tabs close until it's revived (from OpenRune).
- **Raid items:** logging in outside a raid strips raid supplies.
- **The chest:** the unique chance and weights, the pet, the Thread of Elidinis, the four keris jewels and the elite clue now use the Wiki's rates. The clue is 1% per 2,000 points to 25%, multiplied by 1.05 at the Elite Combat Achievements tier (Mod Ash, via the shared `combat-achievements:tier` event).
- **Collection log:** the loot is logged when the chest or sarcophagus is opened; the one Tombs of Amascut category (struct 4378) shows Entry, Normal and Expert completions separately (cache script 2735: varps 2941, 2048 and 2942).
- **The sarcophagus (Wiki):**
  - A unique turns the flames around Osmumten's sarcophagus purple, and its finder opens the sarcophagus to reveal it. Their chest has no common rolls; its tertiaries still drop.
  - The cache drives the vault from one varbit, `TOA_VAULT_SARCOPHAGUS` (14373). It switches the sarcophagus (46220: closed 44825, or purple with Open 44826), the floor glow (46222) and the barrier (46221).
  - Opening it plays `TOA_OSMUMTEN_CHEST_REVEAL` (9505, about 8 ticks), then shows the opened sarcophagus (44934) with `TOA_OSMUMTEN_CHEST_OPEN` (9506).
  - How OSRS hands the item over isn't known, so the unique then joins the finder's loot in the reward interface (771). The opened sarcophagus's Search reopens it.
  - An unopened sarcophagus's unique is kept (persisted) and comes out of the lobby chest.
- **The vault's chests:** each party slot has its own chest (`TOA_VAULT_CHEST_LOC0`–`7`, varbits 14356–14360 and 14370–14372). A player sees their own chest as theirs (2) or emptied (4), and the others as someone else's; another player's chest won't open for them.
- **The burial chamber's scoreboard** (`toa_vault_scoreboard`, Read): rsprox 227/01852, 00581, 01753 and 01845 show it opening this raid's summary, `toa_raid_summary` (482), not the lobby's records board. It shows the nine room times (the Wardens' phases together), the challenge total (their sum) and overall total, the active invocations and the raid level. Script 6590 then adds one row per member, most damage dealt first (every recording orders them so; the reader also dealt the most in each, so reader-first can't be ruled out): name, damage dealt, damage taken, deaths, title struct, -1, rank, party size and whether it is the reader. The titles ("The Brawler", "The Leech": structs with param 1525) are awarded by the Wiki's table; which of several earned titles is shown is an estimate (`Summary.*`). A member with none gets -1, drawn as "-".
- **Moving NPCs:** Zebak's waves and jugs, Akkha's unstable orbs, Ba-Ba's boulders and the moving Wardens move with collision off, as in Near-Reality. Before, the route finder couldn't move them over tiles the map blocks.

**Still open:**
- **Akkha's damage:** the Wiki's infobox gives a max hit of 55, and the plugin uses 22 for every style. 22 x 2.5 (the +150% damage cap) is exactly 55, so the 55 may be the capped value.
- **Impact graphics:** a few use generic graphics where the cache has dedicated ToA ones. Zebak's are settled: OpenRune's capture-based volley also lands with `FIREBLAST_IMPACT` / `DARKBOW_SMOKE_ARROW_IMPACT`, and `ZEBAK_MAGE_SPLIT` / `ZEBAK_RANGED_SPLIT` are the bursts.
- **Unnamed cache entries:** these keep their numeric constants: Warden charging orb 11769, hidden Warden 11765, departing spirit 11829, blade objects 45748/45749, platform 45606, siphon block 26209.

### Party panel

In the lobby, the leader can use Move up (774:1 children 20–27) and Move down (28–35) to swap adjacent members. A move into first place opens **Are you sure?**. Confirming puts the named member first and loads that player's preferred invocations. The former leader's open panel redraws with member rights immediately. The lobby HUD follows on the next tick, and the swap produces no chat message. [Wiki change](https://oldschool.runescape.wiki/w/Special:PermanentLink/15414756)

The recorded handover is one Move up on the second row, from the old leader's client in Leagues V. The press at 10745 opens a warning box (229) at 10746 and an **Are you sure?** menu (219) at 10748. After confirming at 10749, the panel redraw at 10750 changes the view value from 2 to 1, the active invocations from 22 to 23 and the raid level from 535 to 530. The HUD shows the new order at 10751. The implementation goes directly to the menu and uses original option wording. [227/1753, ticks 10742–10751](https://rsprox.net/download/1753)

Scripts 6722 and 6727 send member and applicant rows with plain names and no trailing pipe. Script 6601 closes the white highlight around the viewer's party leader's name and omits the trailing pipe. Panel openings send preset events on 774:98 to each viewer. The leader alone can use them. [227/1753, ticks 10742–10763](https://rsprox.net/download/1753) · [227/581, ticks 118–166 and 424](https://rsprox.net/download/581) · [227/1759, ticks 12–15 and 5625](https://rsprox.net/download/1759)

Each opening of the Grouping Obelisk's party list (772) sends all 45 rows with script 6601, then enables the pause buttons. Parties are sent newest first, with their age in ticks since creation. A row can become an empty string while the parties below it keep their indices. Script 6606 re-sorts the displayed rows and script 6601 hides empty rows, so the list looks much the same. A click uses the row's original index, including any blanks before it (script 6604). [227/581, ticks 118–233 and 1018–1021](https://rsprox.net/download/581) · [227/1838, ticks 115–132](https://rsprox.net/download/1838) · [223/22, ticks 8–17](https://rsprox.net/download/22)

### Party panel estimates

- **E1. Move up on rows 2–7** swaps the member with the preceding row immediately. Open panels and member HUDs redraw without a prompt or chat message.
- **E2. Move down on rows 1–6** swaps the member with the following row immediately, with the same redraws as Move up.
- **E3. Move down on row 0** offers the same handover to the second member as Move up on row 1.
- **E4. Invalid moves** leave the party as it was. These include moving above the first row or below the last occupied row, clicking an empty row, pressing an arrow as a member, and pressing an arrow during the raid.
- **E5. Cancel or closing the menu** reopens the leader's panel without a swap when they are still in the lobby and leading the party.
- **E6. Completions requirement** comes from the new leader's preferences along with the invocations. The recorded requirement was zero before and after.
- **E7. Other viewers** get their own rights when their open panels redraw. Every member's HUD shows the order. Applicants and the blocked list stay with the party. The handover capture shows only the former leader's client.

The cache labels establish the directions, and the confirmation in 227/1753 establishes the observed first-place move. The broader arrow and cancellation behavior follows the [Theatre of Blood party screen estimates](theatre-of-blood.md#party-screen-estimates), merged in [#6800](https://github.com/RSPSApp/tsps/pull/6800).

Party list estimates

- **E1. A blank row represents a party in its raid.** It keeps its index and sends an empty string. The captures show rows becoming blank, with the reason for the change unobserved.
- **E2. The blank row goes when the raid is disposed.** Later rows move up on the next opening. In the lobby, a disbanded party leaves immediately. The captures show blanks disappearing between openings, with the removal trigger unobserved.
- **E3. Blank rows count toward the 45-party limit.** A full list refuses creation while its slots are occupied, including by parties in their raids. The captures never reach that limit.

### Wardens ready-up

- Each new readiness before the last sends the room a plain party count. The member who readied then sees the two-minute message box in the same tick, with a line break after "your party is". The other members receive only the count. [227/581, ticks 2892–2897 and 5823](https://rsprox.net/download/581) · [227/1838, ticks 1718–1722](https://rsprox.net/download/1838) · [227/1845, ticks 2513–2525](https://rsprox.net/download/1845) · [227/1852, ticks 19849–19851 and 24280–24292](https://rsprox.net/download/1852)
- Choosing Begin again opens the short waiting box for that member. The final ready-up starts the challenge with only the start line, as does solo Begin. All cited party captures are from Leagues V. The solo start in 223/14 is from an ordinary members' world. [227/1753, tick 9910](https://rsprox.net/download/1753) · [227/1852, ticks 12370–12375 and 19872–19878](https://rsprox.net/download/1852) · [227/1759, ticks 10774–10777](https://rsprox.net/download/1759) · [223/14, ticks 3585–3586](https://rsprox.net/download/14) · [227/553, tick 10924](https://rsprox.net/download/553) · [227/1779, tick 14838](https://rsprox.net/download/1779)

The captures show both U+00A0 and ASCII spaces inside different player names in the same party overlay. One name retains its ASCII space in the overlay, a party details row and later raid messages. The rules for deciding which spacing to use remain open. [227/1838, ticks 144–145, 1159, 2283 and 2325](https://rsprox.net/download/1838)

### Ready-up estimates

- The fight starts 200 ticks after the first ready-up if anyone is still waiting. The captures show the two-minute notice and parties starting before expiry. The timer keeps the existing implementation.
- The denominator and the set of eligible readied players use current raid membership. The count goes to the members currently in the Wardens' room. The cited party captures show everyone together.

As before the ready-up count change, Begin starts the fight if every remaining member is ready after someone leaves. This departure case is covered by a server regression test.

### The raid's clock and its exits

- **A challenge start** sends, in the start's own tick, the room's two damage counters as 0 (`TOA_DAMAGE_DONE_CURRENT` 14374, `TOA_DAMAGE_TAKEN_CURRENT` 14375), the client's `busy` flag (12393) for one tick, and the boss bar hidden with its container emptied (`hpbar_hud` 303: the `boss-hud:reset` event). The room start and the client's raid clock (`TOA_SPEEDRUN_TIME_UPDATE`, 6580) go out together. Live repeats the hide-and-empty pair at every room transition, 46 times in one raid. [rev 243 capture, Path of Scabaras' start at tick 601]
- **A room's barrier** is crossed as a walk, not as a run: the click resets the movement queue, sets the location two tiles on - past the barrier's own tile - with the walking direction that way and the walk movement type, handles the region change, and clears the facing, so nothing points back at what the player crossed. Live's crossing reads the same way: the player stops at (3795,5281) facing the barrier (3796,5281), and the next tick is `[walk] newcoord=(3797,5281)` with `[facing] type=reset`, no player sequence and no placement. Six of six crossings in one raid have that shape (the Apmeken barrier, the Scabaras entrance, the Crondis end and the Het end, twice). One function serves every room and the Wardens' barrier. [rev 243 capture, tick 91]
- **A clicked object** turns the player towards it: for its own objects, inside the tombs or the lobby, the shared object funnel faces the object's tile as the click goes out and once more on the next tick while the player still stands where the click found them - so a handler that places the player by hand, such as a barrier's walk, and a click another plugin answers, both carry no angle from the new tile. Live faces the object's own tile with its footprint (`[facing] coord=(3582,5279), sizez=3` at the Scabaras continue); tsps sends the one-update angle form, so the footprint is an encoder change rather than a plugin's. [rev 243 capture, the Scabaras continue]
- **The clock** (6580) is sent on every tick of a raid: `[0, true]` from the entry until the first path is chosen, then counting whole ticks from that tick - the timer's start, "The timer has started!", and the tick `TOA_KICKED_FROM_RAID` goes to 1 - and then, from the win until the party leaves, the run's total with the flag `true` on every tick. That one base is also what the total completion time, the personal bests and the speed tasks are measured from. One raid enters at 64, sends `[0, true]` from 70 to 80, starts its timer at 84 and reads 4 at 88, 517 at its Path of Scabaras start (601), then `[3214, true]` 55 times from 3298 to 3357, four ticks before the exit: 3214 = 3298 - 84, printed as `32:08`. tsps sent 6580 only with the HUD, at room changes (19 sends in a whole raid), so the client's clock was corrected in jumps rather than kept. [rev 243, the timer at 84, the counter at 88 and 601, the frozen 3214 from 3298]
- **Damage** goes to a running total and to the challenge's own counter on every hit; live writes both 875 times in one raid. The challenge's counter starts again from 0 at each challenge start - at Ba-Ba it goes 0, 56, 58, 98 while the total goes 815, 871, 873, 913. `TOA_KICKED_FROM_RAID` (3211) is 1 from the timer's start until the way out, and is re-sent with the HUD to a player who joins or logs back in after it. [rev 243, Ba-Ba's start at 314; the timer at 84 in one raid and 144 in the other]
- **Leaving** - either exit - writes `TOA_KICKED_FROM_RAID` 0, zeroes the two damage totals and puts `TOA_MYCONTROLLER` (varp 3603) to -1: live's four writes. The room's two counters (14374/14375) are left to the next challenge start, as live leaves them. Live writes the lobby's controller id (227933) after a completion; that id is not one the cache the plugin reads offers, so both paths send -1. [rev 243, the completion at tick 3361 and the abandon at 569]
- **Levels after a finished raid** go back to their base, boosted or lowered, on the tick the raider stands in the lobby: 35 of 35 exits in 14 rsprox.net recordings, with skills outside combat as well (`223/00014` 4567-4570, main game: Attack 106 to 82, Defence 98 to 75; `234/03280` 6865-6868: Hitpoints 97 to 81, Prayer 98 to 99, Cooking 83 to 71). None of them left with Hitpoints below the base: ours restores those too. Whoever is killed on the way out gets their levels back with the respawn. Run energy and special attack were full at every exit, so ours leaves them alone. The one recorded abandon (`227/00581` 3915) had every level at its base, and an escape crystal or a logout isn't recorded: those ways out change no level.
- **The party** follows the exit's reason: a completed run keeps it (the overlay reopens with its names and the board still lists the row, `TOA_CLIENT_PARTYSTATUS` 14345 staying 1) and an abandoned run clears it (14345 goes back to 0 and the overlay reopens with eight dashes). Every other way out - a teleport away, a logout that cannot rejoin, a failed run - is an abandon's. While a teammate is still in the vault, the entrance refuses anyone who has already left the finished raid, so nobody walks back into it and no new run starts until the last raider is out; that refusal's wording is tsps's own, as no capture shows it. [rev 243, ticks 3358-3374 against 566-572]
- **Abandoning** asks in a message box, not a chat line: box 229 with `busy` 1, the `ad2800` emphasis on "abandon the raid" and "will not", and "Click here to continue"; the two-option menu ("Abandon the raid?", "Yes, abandon the raid." / "No, I want to stay.") opens on that click, not over the box - a multi prompt clears whatever dialogue it is opened on, so opening both at once shows the menu and loses the warning. `busy` comes down as the box closes, by its continue or by walking away from it; live keeps it until four ticks after the choice. [rev 243, box at 562, menu at 564, `busy` 0 at 570]
- **A death** takes eight ticks from no hitpoints left to the respawn, one more than elsewhere: the animation on the third as everywhere, then five (`respawnDelay` on `onPlayerBeforeDeath`). [3431](https://rsprox.net/download/3431) ticks 1299, 1302 and 1307 (revision 235, Grid Master). The seven in [554](https://rsprox.net/download/554) (11734), [1753](https://rsprox.net/download/1753) (5073 and 5871), [1759](https://rsprox.net/download/1759) (2655), [1762](https://rsprox.net/download/1762) (18789 and 19939) and [1852](https://rsprox.net/download/1852) (22078) took nine; they are of revision 227 (Leagues V), where every death took a tick more. All eight read "You have died.", without "Oh dear, you are dead!" or its jingle, which an ordinary death has (1762 ticks 7960 and 16724). What comes just before a death's line (`player:death-announce`: Last Stand's cooldown ending) comes a tick before this one, eight of eight, and on the same tick as an ordinary one. A raider killed on the way out, no longer a member, falls as long as anywhere else, and one let go during the fall reads "Oh dear, you are dead!" (both ours). Covered by `tombs-death-length.test.cjs`.
- **A wipe** spends an attempt and the room resets: the attempts line's number is `<col=ef1020>`, "You will respawn when your party completes or fails the challenge." goes out only while somebody else is still standing (2/2 party captures, 0/2 solo), and the screen is black for 5 ticks before the HUD returns. [rev 243, the death at 539, the wipe's messages at 541, the screen back at 546]
- **Durations** print whole seconds on rev 243 - `Duration: <col=ef1020>2:35</col>`, `total completion time: <col=ef1020>32:08</col>`, `Overall time to beat: <col=ef1020>35:00</col>`: 15 of 15 values, while older revisions print hundredths (365 values over 17 files). The raid summary's own scoreboard is left in hundredths, as no rev-243 capture shows it.
- **Colours** are the client's own tokens, `@mes_hl_blu@`, `@mes_hl_gre@` and `@mes_hl_red@`, not `<col=......>` ids, so they follow the player's chat settings. Captured: `blu` on the spirit's arrival and `gre` on the beat-the-target line; `red` on the failed-target line follows the client's token set, as no capture shows that line. [rev 243, ticks 1173 and 3298]

### The chest and the bosses' drops

- **The reward chest** sends only the slots it holds (`update_inv_full` for `toa_chests` 811 carries the filled slots alone; tsps sent all six, two of them empty), swaps its loc for `toa_vault_chest_open02` (44788) on the open tick and back as the interface closes, on a chest that holds something (an empty one only says so), plays `chest_open` (52) at a 20-cycle delay and `found_gem` (2655) - both on the open's own tick, a tick after the player's `human_pickuptable` (832, delay 10) on the click - opens the main modal (`toplevel_mainmodal_open`, 2524) before the interface, and puts `TOA_PERSONAL_CONTRIBUTION` (varp 3606) back to 0 as it rolls. [rev 243, the click at 3321 and the open at 3333]
- **The chest's lines** are the game's own loot notification, not a ToA copy: the chest hands its stacks to the generic feature (`drops:received` in `ValueWarnings.plugin.js`, which prints "Valuable drop: 46 x Dragonstone (485,208 coins)" past the player's own threshold setting and "Untradeable drop: ..." for what has no price). Live's announced totals bottom out at 76,516 coins over 11 lines in 4 captures, so its threshold sits at or below that; the player's setting decides. The lines go out once, as the loot is first opened: a chest reopened after a partial take, or collected later at the lobby, announces nothing. [rev 243, tick 3334]
- **A boss's capture book and its trophy** are the room's drop, once: the book for whoever has not read it, the trophy for the fight's top damager, owner-only and never public, with the loot tracker's entry (`loottracker_add_drop_npc`, live's own dead form of each boss: 11795 for Het's, 11722 for Scabaras', 11779 for Apmeken's, 11733 for Crondis') and the "Untradeable drop" line. The generated NPC tables carry both as always-drops, which is why a tsps kill dropped each twice - four objects where live sends one.
- **Ground drops** stay the recipient's, as live's `neverturnpublic` does, and are not announced twice.

### The lobby and the Nexus

- **The party overlay** (773) is the lobby's HUD: it closes on the entry tick into the tombs and is reopened on the way back - once each per raid. tsps left it up over the raid's own HUD.
- **The party board** (772/774) writes `TOA_CLIENT_PARTYSTATUS` alone. Varp 3603 is `TOA_MYCONTROLLER`, the client's raid controller, which live fills with instance ids; the board used to write it as a party flag.
- **The invocation board is kept with the save** (`toa:invocation-settings`): a new party starts with the invocations last set. The party works on its own copy, and a stored board changes only when its owner leads the party and edits it, so a handover leaves the next leader's alone. Live filled a new party's board at its creation in 3 of 3 private recordings. The one public sample that found a new board empty on an account that had presets fits an empty board having been the last one set; a logout between two parties on live hasn't been recorded.
- **Room changes** (`Shared.fadeMove`): fade out, `busy` (12393) up; `minimap_state` (6719) 2 a tick later; the move on the third tick; the fade in, minimap and `busy` released on the fourth; the HUD on the sixth. What somebody else has opened over the screen meanwhile, such as a house's loading screen, stays until they close it (ours).
- **Music around the rooms:** the Nexus names `toa_ambience` (730, its map track is a boss's, which restarted it on the way out), the Path of Crondis and Path of Het puzzles play their path track only while the puzzle is on, and `toa_victory` (731) plays from the Wardens' fall and in the burial chamber. ToA's jingles are preceded by silence.
- **The Nexus doors** of unfinished paths are selectable again on every return.
- **Osmumten** faces west in Ba-Ba's and Kephri's rooms, east in Akkha's and Zebak's, and north below the Wardens. Live's per-room ids (11830-11834) are multinpcs that show 11689/11690, which tsps spawns directly.
- **Walk the Path's rumbling** plays synth 1678 (20 loops, delay 90) with a raise.
- **"(noted)" commons** are held unnoted in the chest, as live's container has them, and noted as they move to the inventory (the noted form on taking is the Wiki's; no recording takes one).
- **A boss kill restores** (the Wardens' too, not a puzzle) special attack and run energy, cures poison and venom, and lifts every level below its base back to it; boosted levels stay. [12 boss and 3 Wardens kills, three private recordings]
- **The Cache of runes** opens into death, blood or soul runes, each as likely: 500-1,000 (6 in 10), 1,000-1,500 (3 in 10) or 3,000 (1 in 10) (Wiki, as of 25 June 2025). No recording opens one.
- **The Nexus deposit pot** (`toa_pottery_bankdeposit`, 49583) arrives with the helpful spirit on (3547,5154), shape 10 turned twice, and its Deposit option opens `bank_depositbox` (192). Neither the pot nor the box occurred anywhere in a tsps raid, so a party could not bank mid-run. [rev 243, tick 1173, the box at 1184]
- **The spirit's supplies** are one click on the spirit. The first meeting shows its message box, "The spirit looks at you without saying a word. However, as you approach, he offers you some items.", with `ITT_MET_TRADER` (14462) going to 1, and the packs open on that box's continue; after that a click opens the packs in the next tick. tsps showed the box and then needed a second click on the spirit. [public captures: the box and the packs on its continue in two of them; rev 243, ticks 1179-1180, an account that had met the spirit]
- **An invocation preset's** overwrite prompt is live's, word for word: "You already have a preset saved to this slot." with "Save and overwrite this preset." and "Cancel." [rev 243, tick 3396]

**Left out of this pass:** the supply packs' roll ranges (one offer's sample - the packs are still the file's own ranges), the deathless-Expert reward that hands out `avas_assembler_ornament_kit` (27372) instead of the Masori kit (the item the cache calls `masori_crafting_kit` is not in the dump, so it is a data-side fix), the lobby's NPCs (no `npc-spawns.json` rows; the data is generated), and `preload_keyframeset` (1846), which has no core hook to call it.

## Verification

Developer accounts can use `::toa` to teleport to the lobby beneath Necropolis (not from inside a raid).

Developer accounts can use `::toaskippuzzle` inside any of the four pre-boss puzzle rooms.
It completes that room for the party, removes its remaining NPCs, and opens the normal
route to the boss. Use the room exit afterward. It also works before starting the puzzle.
The command uses normal completion, including puzzle points and revival; it does not
complete bosses or work in the lobby or Nexus. Repeating it does not award points again.

`::toaskipboss` is also Developer-only. It completes the current boss encounter for the
party, removes remaining enemies, and preserves Osmumten and the normal route onward.
At the Wardens it first advances to the final phase; use it again after arriving to finish
the raid and unlock the normal reward route. Completion points and rewards still apply.

`::toaskiptowarden` (Developer-only) works in the Nexus. It marks all four paths complete and
rebuilds the Nexus, so the Wardens' entrance opens and the helpful spirit offers supplies.
The skipped paths give no points, so the loot reflects only what was actually fought.

`::toaskiptoreward [points] [raid level]` (Developer-only) works anywhere in a raid. It ends
the raid as if the Wardens fell and takes the party to the chest. Every player gets `points`
loot points (on top of the 5,000 start; 0–59,000, default 20,000). A raid level (0–600), if
given, replaces the invocations' level for the loot rolls. It doesn't add to completion counts.
Words after the numbers force loot for the player using it: `purple` (a unique picked by the
usual weights at that raid level), or one by name (`lightbearer`, `fang`, `ward`, `masori` for
a random piece, `mask`, `body`, `chaps`, `shadow`), and `pet`. For example,
`::toaskiptoreward 30000 500 shadow pet` or just `::toaskiptoreward purple`.

Run `npx tsc --noEmit -p tsconfig.json` in `server`, then load the plugins. With `TS_NODE_TRANSPILE_ONLY=1`, a `node -r ts-node/register` script that calls `PluginManager.loadFromDirectory()` should list `TombsOfAmascut` among the loaded plugins.

In-game follow-up, done by hand:

1. Form a party at the obelisk, set invocations and enter.
2. Clear each path's puzzle and boss.
3. Beat the Wardens and claim the chest.
4. Leave with unclaimed loot and collect it from the lobby chest.
