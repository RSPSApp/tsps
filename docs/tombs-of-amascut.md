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

The keris partisans live in `plugins/items/Keris.plugin.js` and `plugins/combat/specials/`, and ask the same question. The sun partisan's two raid-only passives (Wiki, no captures): +25% accuracy against an NPC below 25% of its hitpoints, and a kill heals the player who landed the killing hit (`lastDamager` on the NPC death event) by 12 hitpoints, up to 12 over base, for 5 prayer points. Ours: below 5 prayer, or already at the cap, it neither heals nor drains; the heal lands when the NPC's death finishes, where Death Charge's restore does.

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
- **Points:**
  - Everyone starts on 5,000 points, which are taken off again for the loot and the purple chance.
  - Damage dealt × the NPC's points multiplier earns room points, capped at 20,000 a room, the Wardens included (Wiki, Tombs of Amascut: Points). They're added to the total, capped at 64,000, when the room is completed.
  - The room's top scorer gets an MVP bonus of 300 × team size.
  - Puzzle completions are worth Scabaras 300, Apmeken 450 and Crondis 400. These are OpenRune's numbers; the Wiki gives none.
  - A death costs 20% of a player's total (at least 1,000).
  - At the end, each player's loot points go to `TOA_PERSONAL_CONTRIBUTION` (varp 3606).
- **Unique loot:** chance = total party points / (10,500 − 20 × (raid level up to 400 + a third of the next 150)) percent, capped at 55%. At most one unique per raid; the recipient is weighted by personal points. Weights out of 24: Lightbearer 7, Osmumten's fang 7, Elidinis' ward 3, each Masori piece 2, Tumeken's shadow 1. Below raid level 150, the ward, Masori and shadow need an extra 1/50 roll; below 50, so do all uniques.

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
- Crondis: the first crocodile after a reset. Zebak: the bite through prayer; bleed numbers; the scream's hit; water crocodile bites.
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

**From OpenRune, where the Wiki gives no figures:**

| What | Value |
| --- | --- |
| Acid | 6-10 a tick, scaled |
| Barrage | 3-5, scaled |
| Bite | Lands 2 ticks after it; Protect from Melee blocks half |
| First attack | After 10 ticks |
| During specials | His autos carry on; the roar holds them 10 ticks at the start and 11 for the scream |
| Great Roar | Throws at tick 1, scream at 33, waves at 36/38/40, rocks cleared at 58 |
| Tidal waves | Throws at 1, tail slam at 5, rocks fall at 7, rows at 14/21/28, done at 45 |
| Jugs | A push rolls them 8 tiles; a hit shatters them a tick later; only the first roar wave chips them |
| Rocks | Placed within (3925, 5401)-(3935, 5415); acid under one is cleared |
| Camera shakes | His death (2 ticks in) and the falling rocks before the waves |

**The volley as OSRS draws it:**
1. The volley rises (2176/2178) from height 200 to 700, arcing at 30.
2. It bursts (2186/2185) at height 750 on a helper NPC, `SPOTANIM_ZEBAK_RANGED01_NPC` (11744), spawned for 3 ticks so it is centred on the split point. A tile graphic's height is one byte, so it can't sit that high.
3. The fragments (2181/2187) drop from 700 to 90 over 90 cycles, arcing at 127.

**Enraged** (below 25%) he becomes `TOA_ZEBAK_ENRAGED` (11732), with the enraged attack animations (9622/9623 melee, 9626/9627 ranged) and the enraged rising projectiles (2177/2179). RuneLite names them for the enrage; OpenRune uses the enraged melee only.

**Not done:** acid that ramps up the longer you stand in it (the Wiki describes it; neither source gives numbers).

## Simplifications

- **Logout and failure:** see `Raid.onLogout`, `Raid.rejoin` and `Retrieval.*` (built from the Wiki and 227/01762).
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
  - A crocodile bites for 18, plus 3 for each acid or spear hit in the last 30 seconds, up to 36.
  - Crocodiles go for anyone carrying water nearby, then a watered palm, then someone without a container who hit them.
  - From OpenRune: crocodiles enter from one of three sides, a wave comes every 46–50 ticks, and they wake 4 ticks after spawning.
- **Invocations:**
  - On a Diet blocks all food, honey locusts included.
  - Dehydration blocks every potion that restores health, Guthix rests included.
  - The help invocations cut supplies to 66%, 33% and 10%.
- **Supplies:** the helpful spirit's chaos pack is rolled (1–8 nectar, 0–6 tears, 0–2 salts, with rare ambrosia and adrenaline), and the power pack has 1 liquid adrenaline. A supply used on the bag goes back in (from OpenRune).
- **The Wardens' void art:** the map keeps the collapsed floor's "Void" pieces (45726–45738) on plane 2, above the final arena. OSRS builds the room without them. The final room hides them, so they no longer show before the floor starts falling.
- **Tumeken's shadow:** see [tumekens-shadow.md](tumekens-shadow.md).
- **Ghosts:** a ghost's inventory and worn equipment tabs close until it's revived (from OpenRune).
- **Raid items:** logging in outside a raid strips raid supplies.
- **The chest:** the unique chance and weights, the pet, the Thread of Elidinis, the four keris jewels and the elite clue now use the Wiki's rates.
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
- **The party** follows the exit's reason: a completed run keeps it (the overlay reopens with its names and the board still lists the row, `TOA_CLIENT_PARTYSTATUS` 14345 staying 1) and an abandoned run clears it (14345 goes back to 0 and the overlay reopens with eight dashes). Every other way out - a teleport away, a logout that cannot rejoin, a failed run - is an abandon's. While a teammate is still in the vault, the entrance refuses anyone who has already left the finished raid, so nobody walks back into it and no new run starts until the last raider is out; that refusal's wording is tsps's own, as no capture shows it. [rev 243, ticks 3358-3374 against 566-572]
- **Abandoning** asks in a message box, not a chat line: box 229 with `busy` 1, the `ad2800` emphasis on "abandon the raid" and "will not", and "Click here to continue"; the two-option menu ("Abandon the raid?", "Yes, abandon the raid." / "No, I want to stay.") opens on that click, not over the box - a multi prompt clears whatever dialogue it is opened on, so opening both at once shows the menu and loses the warning. `busy` comes down as the box closes, by its continue or by walking away from it; live keeps it until four ticks after the choice. [rev 243, box at 562, menu at 564, `busy` 0 at 570]
- **A wipe** spends an attempt and the room resets: the attempts line's number is `<col=ef1020>`, "You will respawn when your party completes or fails the challenge." goes out only while somebody else is still standing (2/2 party captures, 0/2 solo), and the screen is black for 5 ticks before the HUD returns. [rev 243, the death at 539, the wipe's messages at 541, the screen back at 546]
- **Durations** print whole seconds on rev 243 - `Duration: <col=ef1020>2:35</col>`, `total completion time: <col=ef1020>32:08</col>`, `Overall time to beat: <col=ef1020>35:00</col>`: 15 of 15 values, while older revisions print hundredths (365 values over 17 files). The raid summary's own scoreboard is left in hundredths, as no rev-243 capture shows it.
- **Colours** are the client's own tokens, `@mes_hl_blu@`, `@mes_hl_gre@` and `@mes_hl_red@`, not `<col=......>` ids, so they follow the player's chat settings. Captured: `blu` on the spirit's arrival and `gre` on the beat-the-target line; `red` on the failed-target line follows the client's token set, as no capture shows that line. [rev 243, ticks 1173 and 3298]

### The chest and the bosses' drops

- **The reward chest** sends only the slots it holds (`update_inv_full` for `toa_chests` 811 carries the filled slots alone; tsps sent all six, two of them empty), swaps its loc for `toa_vault_chest_open02` (44788) on the open tick and back as the interface closes, on a chest that holds something (an empty one only says so), plays `chest_open` (52) at a 20-cycle delay and `found_gem` (2655) - live sends both on the open's own tick and leaves the spacing to the delay; tsps puts the find on the next tick - opens the main modal (`toplevel_mainmodal_open`, 2524) before the interface, and puts `TOA_PERSONAL_CONTRIBUTION` (varp 3606) back to 0 as it rolls. [rev 243, the click at 3321 and the open at 3333]
- **The chest's lines** are the game's own loot notification, not a ToA copy: the chest hands its stacks to the generic feature (`drops:received` in `ValueWarnings.plugin.js`, which prints "Valuable drop: 46 x Dragonstone (485,208 coins)" past the player's own threshold setting and "Untradeable drop: ..." for what has no price). Live's announced totals bottom out at 76,516 coins over 11 lines in 4 captures, so its threshold sits at or below that; the player's setting decides. The lines go out once, as the loot is first opened: a chest reopened after a partial take, or collected later at the lobby, announces nothing. [rev 243, tick 3334]
- **A boss's capture book and its trophy** are the room's drop, once: the book for whoever has not read it, the trophy for the fight's top damager, owner-only and never public, with the loot tracker's entry (`loottracker_add_drop_npc`, live's own dead form of each boss: 11795 for Het's, 11722 for Scabaras', 11779 for Apmeken's, 11733 for Crondis') and the "Untradeable drop" line. The generated NPC tables carry both as always-drops, which is why a tsps kill dropped each twice - four objects where live sends one.
- **Ground drops** stay the recipient's, as live's `neverturnpublic` does, and are not announced twice.

### The lobby and the Nexus

- **The party overlay** (773) is the lobby's HUD: it closes on the entry tick into the tombs and is reopened on the way back - once each per raid. tsps left it up over the raid's own HUD.
- **The party board** (772/774) writes `TOA_CLIENT_PARTYSTATUS` alone. Varp 3603 is `TOA_MYCONTROLLER`, the client's raid controller, which live fills with instance ids; the board used to write it as a party flag.
- **The invocation board is not stored between sessions**, because live's is not either: the same account, with the same saved presets, found a brand-new party's board at 26 invocations and 355 points in one raid and at 0 and 0 in another, reaching 26 only after loading a preset. [rev 243 captures, ticks 27 and 83-88]
- **The Nexus deposit pot** (`toa_pottery_bankdeposit`, 49583) arrives with the helpful spirit on (3547,5154), shape 10 turned twice, and its Deposit option opens `bank_depositbox` (192). Neither the pot nor the box occurred anywhere in a tsps raid, so a party could not bank mid-run. [rev 243, tick 1173, the box at 1184]
- **The spirit's supplies** are one click on the spirit. The first meeting shows its message box, "The spirit looks at you without saying a word. However, as you approach, he offers you some items.", with `ITT_MET_TRADER` (14462) going to 1, and the packs open on that box's continue; after that a click opens the packs in the next tick. tsps showed the box and then needed a second click on the spirit. [public captures: the box and the packs on its continue in two of them; rev 243, ticks 1179-1180, an account that had met the spirit]
- **An invocation preset's** overwrite prompt is live's, word for word: "You already have a preset saved to this slot." with "Save and overwrite this preset." and "Cancel." [rev 243, tick 3396]

**Left out of this pass:** the supply packs' roll ranges (one offer's sample - the packs are still the file's own ranges), the deathless-Expert reward that hands out `avas_assembler_ornament_kit` (27372) instead of the Masori kit (the item the cache calls `masori_crafting_kit` is not in the dump, so it is a data-side fix), the lobby's NPCs (no `npc-spawns.json` rows; the data is generated), each room's own track (the hook now exists - `Room.getMusicTrack`, which `TombsOfAmascutArea.getMusicTrack` asks - but no room has filled it in yet, and the Wardens' victory track is not wired either), and `preload_keyframeset` (1846), which has no core hook to call it.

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
