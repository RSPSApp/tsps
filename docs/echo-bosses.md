# Leagues V and VI Echo bosses

**Raging Echoes (Leagues V)** runs the same encounters, orbs and kill counts for the eight bosses the
two leagues share (`plugins/modes/echobosses/Leagues.EchoBosses.js` says which league has which
orb); its tasks are "Kill N unique Echo bosses" and "Kill 25 / 75 Echo bosses". Its committed
distinct-boss progress also awards the three Combat Mastery points, including saved-state login catch-up.
Its equipment includes the empty Drygore blowpipe (1/20 from the Kalphite Queen's Echo; the
double accuracy roll, without Demonic Pacts' burn), the Amulet of the monarchs and the Emperor ring (1/25
each from the Dagannoth Kings' Echo; the cache's stats), all guaranteed at twice the rate, from
`plugins/modes/data/league-5-echo-equipment.json`. The Devil's element (1/25, Thermonuclear smoke devil's Echo) doubles the weakness a spell meets and supplies the
runes; the crystal blessing (1/15, Hunllef's Echo) is melee only there; the Gloves of the Damned (1/25,
Grotesque Guardians' Echo) are Barrows.ts's. The dogsword (1/25, Cerberus' Echo), the Thunder khopesh
and the Thousand-dragon ward (1/25 each, King Black Dragon's Echo) are listed too; with the Sunlight spear and
the Sunlit bracers they are Grid Master's items, so `EchoBosses.plugin.js` attaches `Weapons.GridMaster` and
`Items.GridMaster` for a Raging Echoes character as well (a Grid Master world attaches them itself; the
plugins register once). Sol Heredit's Echo (Raging Echoes' Varlamore Echo) is `plugins/minigames/colosseum/Echo.Colosseum.js`:
completing the Fortis Colosseum always drops the Varlamore echo orb (Wiki); carried, the tunnel asks "Fight the Raging Echo of Sol
Heredit?" and Yes skips the waves into the boss fight, with the Echo's 1,725 hitpoints and stats
(`data/league-5-echo-profiles.json`, from the Wiki infobox), molten pools every 3 ticks from the landing, healing totems (17 HP each)
after each phase change and a crystal that follows the player. It drops wave 12's loot and the Sunlight spear (1/5, the 10th kill
guaranteed) and Sunlit bracers (1/7, the 14th). Ours: the totems' number, places and timing, no Glory or wave credit for an Echo run,
Sol's own hits staying the normal fight's damage tables (his area attacks already reach the Echo's max hit of 44; the profile's `maxHit` is not applied to them), the Sunlight spear's special not destroying totems in its 7x7 area (Wiki; not implemented),
and the normal Sol's look (the cache has no Echo Sol model). Nature's reprisal (1/15, the 30th kill guaranteed) drops from the Echo Hespori; it is
`plugins/items/NaturesReprisal.plugin.js`: Melee, Ranged and Magic from 7 tiles, charged with nature and earth runes, with
the look, sounds, timing and charging flow of the Leagues V recordings (Ranged is Rapid, 4 ticks). Missing: the Raging Echoes stats and
models where they differ (the cache carries only Demonic Pacts' Echo stubs, so
the Echoes look and fight as Demonic Pacts' do).


A Demonic Pacts League (Leagues VI) character carrying a region's Echo orb is asked at the
boss's entrance whether to fight its Echo. Yes starts a private encounter with that boss's
Echo. No orb is consumed. All nine encounters exist, with the Wiki's Echo stats and Echo
equipment rolls. **The Echo Thermonuclear smoke devil, the Echo Amoxliatl, the Echo Kalphite
Queen, the Echo Dagannoth Kings, the Echo Grotesque Guardians, the Echo Corrupted Hunllef, the
Echo Hespori and the Echo Cerberus fight as live does**, from their recordings (Thermy's smoke pools, shot sets, charged special,
prayer and enrage: [thermonuclear-smoke-devil.md](thermonuclear-smoke-devil.md); Amoxliatl's
shots, black icicles, phase casts, enrage and pools: [amoxliatl.md](amoxliatl.md); the Queen's
attack cycle, piercing attack, charge bar and lightning in both forms:
[echo-kalphite-queen.md](echo-kalphite-queen.md); the Kings' shared hitpoints, one attack cycle,
rotating prayers, poison and enrage: [dagannoth-kings.md](dagannoth-kings.md#echo-dagannoth-kings);
Dusk (Echo)'s cone, orbs and echoing flames with Dawn and Definitely Not Dusk joining:
[echo-grotesque-guardians.md](echo-grotesque-guardians.md); the Hunllef's triple prayer, attack
cycle, tornadoes, floor and two-part death: [echo-corrupted-hunllef.md](echo-corrupted-hunllef.md);
the Hespori's fourteen praying flowers, vine wave and harvest: [echo-hespori.md](echo-hespori.md);
Cerberus' eight-attack style cycles, lava spray, howl with its three rows of souls and half-health
summon: [echo-cerberus.md](echo-cerberus.md)).
**The Echo King Black Dragon fights as the Wiki describes** (`plugins/bosses/kingblackdragon/Echo.KingBlackDragon.js`, [king-black-dragon.md](king-black-dragon.md)): no melee,
six breaths, four Echo black dragons at half health with the dragon invulnerable until they die, then an enrage. No
recording of it exists, so how often each breath comes, the flight times and every graphic are ours. The
recordings found were not searched exhaustively, so others may exist too. Each boss's module and page says what it keeps.

Source: [Echo bosses and echo equipment](https://oldschool.runescape.wiki/w/Demonic_Pacts_League/Echo_bosses_and_echo_equipment)
and each linked boss page.

## How an Echo boss is built

An Echo boss **is the normal boss NPC**, spawned privately and dressed for that one instance by
`plugins/modes/echobosses/Actors.EchoBosses.js`. It keeps the normal id, Attack action,
animations, combat definition and controller, and changes only:

- **Appearance, name and level:** `NPC.setTypeCustomisation`, the NPC update's
  TYPE_CUSTOMISATION block (OSRS body customisation, name change and level change): the Echo
  stub's whole model list and recolours, the Echo name and the Wiki Echo combat level. The client
  resolves it as a synthetic type, so menus read the name and level. It holds through the normal
  boss's transformations, as live's does.
- **Combat values:** the Wiki Echo profile through the per-instance overrides other bosses use:
  `setMaxHitpoints` and `setCombatOverride` (stats, max hit, attack speed). A value the Wiki
  omits keeps the normal boss's. Status immunities and weaknesses stay the normal boss's.

This is what live does. RSProx recordings rsprox.net 1158 and 1161 (rev 237, Leagues VI, found
by searching the `league_echo_killcount_*` varbits) show two Echo bosses:

- **Echo Corrupted Hunllef** is added as the normal `crystal_hunllef_melee_hm` (9035), and in the
  same update gets `body_customisation` model 60373 (the `league_6_crystal_hunllef_melee` stub's),
  `name_change` "Corrupted Hunllef (Echo)", `level_change` 1,117 and a head icon. Its style
  changes are normal transformations (9035/9036). At death it takes `body_customisation` 60374
  (the `league_6_crystal_hunllef_death` stub's) and transforms to `crystal_hunllef_death_hm` (9038).
- **Echo Thermonuclear smoke devil** is added as the normal `smoke_devil_boss` (499) with
  `body_customisation` model 60399 (the `league_6_smoke_devil_boss` stub's), `name_change`
  "Thermonuclear Smoke Devil (Echo)", `level_change` 602, and an Echo spawn spotanim
  (`leagues_6_lore_dust_devil_spawn_spotanim`) and sequence (`lore_lust_devil_spawn`).
- A completion sends `tracking_echo_bosses_killed`, `league_echo_killcount_<region>` and
  `league_echo_pb_<region>`, and "Your <col=a53fff>Corrupted Hunllef (Echo)</col> kill count
  is:<col=ff3045>1</col>". Echo Hunllef also keeps the Gauntlet's own duration and personal-best
  messages, and adds Echo-only crystals (`crystal_hunllef_crystals_echo_crystals`, 14142).

The cache's `league_6_*` NPCs (15611-15623, 15635) are therefore appearance stubs: the normal
bosses with their models swapped (same size, scale and animations; no Attack action except Dusk
and Dawn, no levels or hitpoints). The other seven bosses follow the same pattern by inference:
the Wiki lists their Echo ids as `override<normal id>`; no recording of them has been examined
(see Not implemented).

Sent here as live does: the Echo models, name and combat level; Thermy's spawn spotanim and
sequence; and at completion the kill-count message (no space after "is:" on the first kill, a
space after), then "You have set a new personal best" or else "Duration" (timed from entry; Amoxliatl from each Echo's rise, as live times her), and
the `league_echo_pb_`/`killcount_` varbits. Echo Hunllef first sends the Corrupted Gauntlet's
own "Corrupted challenge duration" and "Preparation time" lines. It shares the Corrupted personal
best but adds no Corrupted completion count (live's `total_completed_gauntlet_hm` is unchanged).
Echo Hunllef's death form (`crystal_hunllef_death_hm` with the `league_6_crystal_hunllef_death`
stub's model) is the `death` role; the fight and its timings are in
[echo-corrupted-hunllef.md](echo-corrupted-hunllef.md).

| Boss | Echo appearance | Notes |
|---|---|---|
| Cerberus, Thermonuclear smoke devil, Corrupted Hunllef, Hespori, Kalphite Queen (both forms), the three Dagannoth Kings, Dawn, Definitely Not Dusk and the Guardians' death forms | Echo models | The stub's whole model list and recolours (Rex and Prime drop their normal recolours) |
| King Black Dragon | Echo model | No NPC stub: the single model (60340) its `leagues_echo_bosses` row's struct gives the League Areas panel (param 1999; param 1322 is the normal model) |
| Amoxliatl | Echo models, as recorded | No NPC stub: live sends 60338 (her row's model) in place of her body (54438), her 54437, and 60339 (rsprox.net 1140, 7 of 7) |
| Dusk (Echo) | Echo model, as recorded | The size-6 phase-4 Dusk wearing model 60406, which no stub has (live sends it so) |

Every Echo is named `<normal name> (Echo)` with its Wiki Echo combat level, except where live sends otherwise: Dawn keeps her name, Definitely Not Dusk has his own, and his death form shows the normal death form's level (328). Thermy's name keeps
live's capitalisation, "Thermonuclear Smoke Devil (Echo)". That name shows in menus. The health bar
(interface 303) is titled by the client's own script from the npc id: its param 510 if it has one,
otherwise its cache name. So an Echo's bar reads "Corrupted Hunllef", "Dawn" and so on. The normal
Dagannoth Kings' param 510 is "Dagannoth Kings (Echo)", so their bar says "(Echo)" even in a normal
fight (see dagannoth-kings.md).

## Data

- **Echo profiles and equipment:** `server/data/definitions/npc-encounter-variants.json`,
  generated by [osrsreboxed-db](https://github.com/RSPSApp/osrsreboxed-db)
  `scripts/monsters/encounter_variants.py`. Never edited by hand (server rule 16).
- **Roles:** `Actors.EchoBosses` `ROLES` maps each adapter role to the normal form's gameval,
  the Echo stub's gameval and the profile. A missing gameval or profile logs "Echo bosses
  unavailable" at startup.

## Encounter flow

1. The boss's entrance emits `echo-boss:entry`; LeagueMode's `EchoOrbs` asks Yes/No.
2. Yes emits `echo-boss:start`. The owning boss module (`Echo.<Boss>.js`, or its own file for
   KBD, Amoxliatl and Hespori) claims a session (`echo-boss:claim`) and builds a private area.
3. It spawns the normal boss and emits `echo-boss:configure { player, boss, role, npc, token }`.
   `Sessions.EchoBosses` checks the token, dresses the NPC and marks it (`echo-boss:encounter`).
   A form change re-emits `configure` with the new role; the damage dealt is kept.
4. When the encounter ends (the airborne Queen, the last King, Dusk), the module emits
   `echo-boss:completed`. Sessions commits it once and calls `Loot.EchoBosses`; Progress
   credits the completion. Sessions answers `completed: true` when it accepted it, so a module
   that rolls the normal boss's loot itself (the Guardians) rolls it only then. `area` and `exit` on
   the event say where the equipment goes when the player is leaving, as on `npc-drops:place`
   ([npc-drops.md](npc-drops.md)).

The marker keeps an Echo kill out of the normal boss's kill count, kill-count Combat
Achievements, League kill tasks, collection-log kill count and normal Echo-orb rolls. Its loot is
still logged. Echo Hunllef is the exception the Wiki gives: its kill counts as a Corrupted
Hunllef kill for Combat Achievements and League tasks (rsprox.net 1158: Echo kills complete
"Corrupted Gauntlet Master" and "Complete the Corrupted Gauntlet 50 Times"), though not as a
Corrupted completion. Its time and fight Combat Achievements judge the run; the ones about
preparation and the kit don't, since the Echo run skips the first and supplies the second.
The Echo of the Grotesque Guardians counts for their speed tasks alone (rsprox.net 1754 and 1144:
kills of 0:33.00 and 1:17.40 complete "Grotesque Guardians Speed-Runner").

## Loot

- **Normal loot** comes from the normal path, as for every kill of that boss: NpcDrops at the
  boss's death (each Dagannoth King the player damaged its own), the Guardians' table, the Gauntlet's reward chest,
  and Hespori's harvest (in the player's Hespori patch, which the Echo's Yes resets).
- **Echo equipment** (`Loot.EchoBosses`) rolls once per completed encounter, at the Wiki rate.
  A player who has not received an item gets it on the kill at twice its listed rate (1/30: the
  60th). The world's `NpcDrops:bossRareMultiplier` applies once; league drop boosts do not. The
  guarantee stays at the listed count.
- Saved per player (`echo-boss:loot`): completions per boss and items received. Trading or
  losing an item never restarts its guarantee.

## Not implemented

Whether an Echo kill
counts toward a Slayer task is unverified; the normal boss's rule applies.

Captures of Echo mechanics, for that follow-up:

| Recording | Fights | Echo-only mechanics recorded |
|---|---|---|
| rsprox.net 1158 (rev 237) | 111 Echo Corrupted Hunllef kills | Implemented, with the Wiki: see [echo-corrupted-hunllef.md](echo-corrupted-hunllef.md) |
| rsprox.net 1161 (rev 237) | 31 Echo Thermonuclear smoke devil kills | Implemented: smoke pools, the ranged/magic shot sets, the charged special, its prayer and the enrage ([thermonuclear-smoke-devil.md](thermonuclear-smoke-devil.md)) |
| rsprox.net 1140 (rev 237) | 6 Echo Amoxliatl kills | Implemented: see [amoxliatl.md](amoxliatl.md) |
| rsprox.net 89, 86 (rev 227) | Leagues V Echo Dagannoth Kings encounters | Implemented, with the Wiki's Leagues VI page: see [dagannoth-kings.md](dagannoth-kings.md#echo-dagannoth-kings) |

A search of rsprox.net/database for the `league_echo_killcount_*` varbits also matched three
more Leagues VI recordings (19-20 April 2026, rev 237) that have not been examined; they may hold
other Echo bosses.

## Tests

`server/tests/echo-bosses.test.cjs` (dressing on the real cache and profiles, sessions, loot),
`echo-boss-controllers.test.cjs` (Cerberus, Queen, Kings), `echo-cerberus.test.cjs`, `echo-cerberus-core.test.cjs` and
`echo-cerberus-drops.test.cjs` (Cerberus), and the Echo cases in the KBD,
Thermonuclear, Guardians, Gauntlet and Hespori suites.

Raging Echoes entrances ask “Fight the Raging Echo of …?”; the Kalphite Queen prompt retains the
recorded “Kelphite” spelling (rsprox 95/96), and King Black Dragon follows that pattern without a
recorded title. Demonic Pacts keeps its existing prompts. The Raging Echoes khopesh special uses
150% maximum on its two hits and a bolt up to 225% of the ordinary maximum (Wiki Thunder khopesh,
Past appearances); Grid Master keeps 100%/100%, and both keep the 20% passive chance/50% bolt.
