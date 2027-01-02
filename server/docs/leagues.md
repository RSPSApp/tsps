# Leagues

The Leagues game mode (https://oldschool.runescape.wiki/w/Leagues) on this server: a league
character per account, League Points, tasks, ranks, relic tiers and relics, area unlocks, combat
masteries and the league screens. The `LeagueMode` plugin switch controls all of these.
`plugins/modes/LeagueMode.plugin.js` attaches the base module (the profile,
its league, XP rate, the tiers' passives, journal tab, Summary / Info / Rank, ranks, statistics
and shared content), `Points.LeagueMode.js` (points), `Tasks.LeagueMode.js` (the task catalog, triggers and list), `Relics.LeagueMode.js` (tiers and
relics), `AreaUnlocks.LeagueMode.js` (areas), `CombatMasteries.LeagueMode.js` (Raging
Echoes' combat masteries) and `Pacts.LeagueMode.js` (Demonic Pacts' pact tree); data in `plugins/modes/data/leagues.json`, `league-ranks.json`,
`league-relics.json`, `league-areas.json`, `league-boosted-drops.json` and
`league-combat-masteries.json`, `league-tasks.json` (generated), `league-task-list.json` and
`league-task-triggers.json`.

## The league character

Live OSRS runs Leagues on their own worlds, where an account plays a fresh character. Here a
world runs a league when its plugin config says so:

```json
"pluginConfig": { "league:type": 6 }
```

A league world tells the client what it is, as live does (rsprox 227/63, 237/01098): script 876 says `LEAGUE WORLD`, and
the gateway's world list and `/api/world-info` carry the seasonal type bit `0x40000000`, with the activity "Leagues VI".
RuneLite keeps a separate XP session for it. The web client's XP Tracker has one session and restarts it when the world type or
the name changes, so on a league world its counts start over once, at the first login after the update that added this.
The gateway's jav_config says the same as the world list: param 3 (members) and param 5 (the world's flags).

The league options are also on the [world config page](../../docs/world-configuration.md#world-config-page).

(every league the cache names in enum 2670: 1 Twisted, 2 Trailblazer, 3 Shattered Relics, 4
Trailblazer Reloaded, 5 Raging Echoes, 6 Demonic Pacts, the league this cache carries and the
data's `default`, which a league character takes when the config names a type the data does not
know; `world.local.json` can set it per
deployment, and `pluginConfig` `"league:start"`, an ISO date, says when the league began for the
client's league clock). LeagueMode reads it at startup and claims the world's character profile
(`api.setWorldProfile`, `GameConstants.WORLD_PROFILE`), so every login is the account's **league
character**, a save kept apart from its main one (`persistence/PlayerProfile.ts`):

- JSON saves: `data/saves/characters/league/<name>.json` beside the main `<name>.json`.
- SQLite and IndexedDB: the key `league:<name>`, prefixed after the name is normalised, so no
  account name can collide with it.
- `Player.getProfile()` says which character is online; it is never written into the save. Both
  share the name, so only one can be online at a time, as on live, and friends see the account
  online either way.
- The account has one credential: its main character's. A league character's own hash only
  stands in while no main character exists (an account first made on a league world), and a
  main character made later takes it. So a name can't be claimed on either world with a password
  of one's own, and `::changepassword` (`PlayerPersistence.changePassword`) writes the new hash
  to both characters and signs out every remembered login on both.
- A "Stay logged in" token belongs to the character it was issued on (each save keeps its own),
  and the world decides the character, so a token from one world's character never opens the
  other's.
- Every league character plays as a standard Ironman (Wiki "Player restrictions": all players
  are Ironmen). Every league login sets a character that is anything else (new, made before this
  rule, or changed with `::ironman`) through the Ironman plugin's `ironman:set-mode`; the Ironman
  plugin's trading, loot, shop and Grand Exchange rules then apply as to any Ironman. The mode
  stays: the Ironman tutor's and Adam's setup ask `ironman:change-mode` before a change, and
  LeagueMode refuses it for a league character ("As a league character, you are always an
  Ironman.", ours). `::ironman` overrides it only until the next login. A main character's mode is
  its own. The rule needs the Ironman plugin enabled; with it disabled in world.json a league
  character is not an Ironman and nothing says so.
- Admin and save commands that look a save up by name address the character this world logs in:
  the league character on a league world (`GameConstants.WORLD_PROFILE`), the main one elsewhere, so a plain world is unchanged. That is
  `::snapshots`, `::rollback` and `::reprocorruptsave`, and the save-exists check of `::mute`,
  `::unmute`, `::ban` and `::unban` (those four are still stubs that punish nobody).
- Known limits: the SQLite backend's one-time import of legacy JSON saves reads only the main
  files; an offline update to either save (an external store purchase) is refused while the
  account's other character is online, since both share the name.
- The friends chat's offline owner lookup (`FriendsChatManager.js`) reads the world's character
  too, and a new AI bot never takes a name any character is saved under (`RegisterAiBots`). Bots
  themselves are always main characters, so their own saves (`PlayerFactory`) stay main.

The world's league is the one a new league character joins; the character keeps it in
`league:type`. A new character starts at the league's levels (Wiki: Trailblazer and Trailblazer
Reloaded Herblore 3, Runecraft 5, Agility 10; Raging Echoes and Demonic Pacts Herblore 3 and
Runecraft 5; Twisted Herblore 3; Shattered Relics none, its skills being unlocked with Renown). A
main character never has a league, whatever its attributes say. Twisted has its own tasks and relics but no area picker.

### Twisted League progression

Twisted uses 495 task slots and 15 relics in five tiers. The task order determines the saved
completion bits. Keep it stable. The five house favour tasks and Architectural Alliance
remain visible as unavailable. Login gives no automatic credit for them. The server no
longer has favour and does not implement that miniquest. The relic screen uses the
Trailblazer Reloaded sprite sheet. This patch does not enforce the historical region boundary.

Konar uses the [Twisted Slayer guide](https://oldschool.runescape.wiki/w/Twisted_League/Guide/Slayer)
assignment ranges and the cache's named targets. Each eligible target has
equal weight because original selection weights are unknown.
Raid unique collection starts with drops recorded by this version.
Spirit of Dinh triples Wintertodt reward points and Arcane Courier banks
cart rewards using the current Wintertodt system instead of the old crates.

Konar keeps each matched assignment's location list. Arcane Courier converts
Blast Mine and Wintertodt notes to ordinary bank items. Spirit of Dinh protects
feeders from interruption while still reporting an extinguished brazier.

The task generator reads the ordered rows in `scripts/twisted-tasks.tsv`.
To rebuild just Twisted from the server directory, copy the existing
`plugins/modes/data/league-tasks.json` to a baseline file outside the checkout and run
`yarn generate:league-tasks --twisted-only --preserve-offline-from <file> --baseline-sha256 <sha256>`.
Repeat with `--check` to verify the output. Keep existing row order and IDs.
Hand-authored triggers live in `league-task-triggers.json`, relics and effects in `league-relics.json`.

The historical task names, scoring and relic order
are adapted from the OSRS Wiki contributors’ [Twisted tasks](https://oldschool.runescape.wiki/w/Twisted_League/Tasks)
and [Twisted relics](https://oldschool.runescape.wiki/w/Twisted_League/Relics).
Those adapted tables are licensed under [CC BY-NC-SA 3.0](https://creativecommons.org/licenses/by-nc-sa/3.0/).

### Characters and profiles

An account can own several characters ([character slots](../../docs/character-slots.md)), and each has its own league save. The character picker lists them on a league world too; picking one loads its `league:` save, and a character with none starts a new league character. Credentials still come from the primary character's main save, with the existing fallback to its league save when it has no main save.

## Events

| Event | Payload | Who answers |
| --- | --- | --- |
| `journal:tab-mounted` | `{ player, groupId, tabIndex }` (SideJournalDefaults) | LeagueMode listens |
| `league:profile` | `{ player } -> { league: type \| null }` | LeagueMode |
| `league:login` | `{ player, league }` after a league profile's login | Points, Relics listen |
| `league:highest-tier` | `{ player } -> { tier }` (0-based, -1 none) | Relics |
| `league:award-task` | `{ player, id, points, name } -> { awarded }` | Points (once per id) |
| `league:points` | `{ player } -> { points, tasks }` | Points |
| `league:saved-points` | `{ save } -> { points, tasks }` (an offline league character's save) | Points |
| `league:account-points` | `{ player } -> { leagues, total }` (a main character's league points, by type) | LeagueMode (Records) |
| `league:award-renown` / `league:spend-renown` | `{ player, amount } -> { awarded }` / `{ spent }` (Shattered Relics' Sage's Renown) | LeagueMode (Shattered) |
| `league:renown` | `{ player } -> { renown }` | LeagueMode (Shattered) |
| `league:grant-fragment` | `{ player, id, xp? }` owns a Shattered Relics fragment | LeagueMode (Fragments) |
| `league:unlock-skill` | `{ player, skill }` unlocks a Shattered Relics skill for free | LeagueMode (Unlocks) |
| `league:unlocks` | `{ player } -> { skills, bosses, quests }` | LeagueMode (Unlocks) |
| `league:open-tasks` / `league:open-fragments` / `league:open-unlocks` | `{ player }` from Shattered Relics' side panel | Tasks (#1358) / Fragments / Unlocks |
| `league:completed-tasks` | `{ player } -> { ids }` | Points |
| `league:complete-task` | `{ player, id } -> { found, completed }` (a catalog task, by id) | Tasks |
| `league:points-changed` | `{ player, points, previous, tasks, previousTasks }` | LeagueMode (journal), Tasks, Relics, Area unlocks listen |
| `league:has-relic` | `{ player, relic } -> { active }` | Relics |
| `league:masteries` | `{ player } -> { league, masteries: { melee, ranged, magic }, passiveTier, points: { earned, spent, available }, challenges }` | Combat masteries |
| `league:mastery-point` | `{ player, challenge, earned }` after a Combat Mastery point | - |
| `league:mastery-unlocked` | `{ player, style, tier, key, passiveUnlocked }` after an unlock | - |
| `stats:heal` | `{ player, previous, amount, hitpoints }` before any heal (core); `amount` may change | Combat masteries |
| `skills:restore` | `{ player, skill, amount, max }` before a stat restore or boost (core); `amount` may change | Combat masteries |
| `combat:hit-rolled` | `{ attacker, target, combatType, damage, minimum, maximum }` after a hit's damage roll, before defences (core); `damage` may change | Combat masteries |
| `league:relics` | `{ player } -> { league, chosen }` (tier index -> slot) | Relics |
| `league:content-rows` | `{ player, league, base, structs, enums, dbRows }`: units push the rows the client lacks | Relics (Catalog), Tasks (Catalog), LeagueMode (Rank), Area unlocks answer |
| `league:send-content` | `{ player }`: send the content payload again (before an interface opens) | LeagueMode (Content) |
| `league:rank` | `{ player } -> { rank, name, next }` (ranks reached 0-7, the next threshold) | LeagueMode (Rank) |
| `league:statistics` | `{ player } -> { counters }` (the summary's rows by name) | LeagueMode (Statistics) |
| `league:joined` | `{ player, league }` the first time a character joins its league | LeagueMode (Tutorial) listens |
| `league:area-unlocked` | `{ player, league, area, slot, lines }` when an area is unlocked; chat lines pushed to `lines` are sent just before the area's own | Area unlocks (#1352) emits; Tutorial and the area items listen |
| `league:tutorial-stage` | `{ player } -> { stage }` (league_tutorial_completed while a tutorial runs) | LeagueMode (Tutorial) |
| `screen-highlight:show` / `:close` / `:finished` | a walkthrough in an interface (see Tutorial) | ScreenHighlight |
| `interface:opened` | `{ player, groupId, targetUid, type }` whenever a group is mounted (core, PacketSender) | Tutorial listens |
| `welcome-screen:shown` | `{ player }` when the welcome screen is up | Tutorial, Welcome listen |
| `league:areas` | `{ player } -> { league, areas: [the league's area ids], unlocked: [area ids], next: { slot, tasks } \| null, available }` | Area unlocks |
| `league:area-at` | `{ x, y, player \| league, orBase? } -> { area: id \| null, name }` (`orBase`: the cache's areas for a league without its own) | Area unlocks |
| `construction:starter-house` | `{ player, location } -> { location }` (the town's name a bought starter house is in: the league data's `house`, Brimhaven for Raging Echoes and Aldarin for Demonic Pacts) | Construction asks; Area unlocks answers |
| `league:near-bank` | `{ player, distance?, chestDistance?, chests?, except? } -> { near }` (a bank loc or banker within `distance`, Shattered Relics' `bank.distance` unless given, bank chests and bankers within `chestDistance`, the same unless given; `chests: false` leaves bank chests out, `except` names bankers who don't count; a player or a banker on a boat's deck is where the boat is) | LeagueMode (NearBank) |
| `league:teleport-cast` | `{ player } -> { cast: { steps, lockTick, landTick } \| null }` (the league's area-teleport cast, `teleportCast`) | Area unlocks |
| `league:relic-triggered` | `{ player, relic }` when a once-in-a-while relic fires (Undying Retribution, Last Stand) | Relics emits |
| `player:death-announce` | `{ player }` on a death's respawn tick, just before "Oh dear, you are dead!" (also when a plugin says its own line); a tick before it in the Theatre of Blood and the Tombs of Amascut, whose respawn comes a tick later (core, PlayerDeathTask) | Last Stand listens |
| `ironman:set-mode` | `{ player, mode } -> { handled }` (the Ironman plugin's) | LeagueMode emits at a league login |
| `ironman:change-mode` | `{ player, from, to, allowed, reason }` (the Ironman plugin asks before a setup choice) | LeagueMode refuses for a league character |

The client keeps one `structOverrides` and one `enumOverrides` set and replaces each whole on
every dataset (`GamemodeContentStore`), so no plugin sends them itself: LeagueMode sends the lot
at login and whenever a plugin emits `league:send-content` (before its interface opens), after
collecting every plugin's rows with `league:content-rows`.

The tier passives answer other plugins' questions rather than events of their own (below):
`npc-drops:chance` and `drops:chance`, `minigame:points`, `slayer:task-reward`,
`slayer:superior-spawn` and `treasure-trails:scroll-boxes`.


The relics also answer these generic questions, which their owners ask of any content (the
relics are the first askers; nothing changes when nobody answers):

| Event | Owner | Payload |
| --- | --- | --- |
| `ranged:ammo-saving` | core `CombatFactory.decrementAmmo`, the blowpipe, chinchompa and Dizana's quiver handlers | `{ player, itemId, amount, saved, extra }`: `saved` shots are neither broken nor dropped; `extra` shots are given back on top. A blowpipe's dart and a shot from Dizana's quiver also carry `ownSpending`: no other ranged ammo handler is asked for them |
| `combat:consume-charge` | the powered staves, the crystal and venator bows, the toxic blowpipe (`itemId` is the scale), scythe, crystal halberd, Arclight, warped sceptre, bone staff, revenant weapons, Webweaver bow, Tonalztics of Ralos and the abyssal tentacle | `{ player, itemId, skip, extra }`: `skip` keeps the charge; `extra` charges are given back on top |
| `combat:bolt-proc-chance` | EnchantedBolts | `{ player, target, itemId, chance }` after the gear's and the special's multipliers |
| `combat:status-apply` | core `CombatFactory.poisonEntity` (poison, venom), DragonfireProtection (dragonfire) | `{ target, kind, allow }`; `allow = false` and the status never takes |
| `combat-special:cost` | core `CombatSpecial` (the energy check and the drain) | `{ player, specialId, cost, available, allow, phase }`; `phase` is "check" or "drain"; `allow` lets a short player use it |
| `combat-special:regenerate` | core `RestoreSpecialAttackTask` | `{ player, amount }` a restore cycle (the cycle length is the lightbearer modifier's) |
| `registerMeleeStrengthBonusModifier` | core `DamageFormulas.calculateMaxMeleeHit` | `(entity, strengthBonus) -> strengthBonus`: added to the worn melee strength bonus before the max-hit formula (Demonic Pacts' prayer-bonus and Strength-level pacts) |
| `registerRestingLevelModifier` | core `SkillManager.getRestingLevel`, read by `Player.processStatRestoration` and Potions' boost decay | `(player, skill, level) -> level`: a permanent boost; restoration climbs to it, decay stops at it (Demonic Pacts' Defence pact) |
| `skills:experience-gained` | core `SkillManager.addExperience`, after the gain | `{ player, skill, experience, multiplied, rate }` |
| `storage:gather`, `storage:room` (extended) | Mining, Woodcutting, Fishing | the existing `{ player, itemId, amount, stored }` now carries `skill` and the resource's `xp`, so a listener can bank or double what a skill gathered; `storage:room` carries `skill` too, so a relic answers room only for its own skill's resource (and for what its tool's mode turns it into) |
| `mining:attempt`, `woodcutting:attempt`, `fishing:attempt` | the skill, after its success roll | `{ player, ..., success }`: a listener may turn a miss into a hit (Fishing then lands the best fish the player can) |
| `wintertodt:root-chopped` | the Wintertodt's bruma roots, before the root is given | `{ player, fletched }`: a listener that sets `fletched` gives the player kindling in the root's place, with its Fletching XP |
| `mining:deplete-rock` | Mining | `{ player, object, rock, handled }`: handled keeps the rock standing |
| `fishing:tool`, `fishing:interval` | Fishing | `{ player, variants, variant }` when no tool was found (a `variant` with `baitless` fishes without bait and uses none); `{ player, ticks }` before each catch roll |
| `woodcutting:tool`, `mining:tool` | Woodcutting (`findBestUsableAxe`, so `woodcutting:axe` without an `itemId` too), Mining (`findBestPickaxe`, so `mining:best-pickaxe` too) | `{ player, axes, axe }` / `{ player, pickaxes, pickaxe }` when the player holds none they can use: a listener may stand in for one (the lists are the skill's own, best first) |
| `cooking:cooked`, `smithing:bar-for-ore`, `crafting:cut-gem`, `fletching:shafts` | Cooking, Smelting, Gems, Fletching | lookups: what a raw item, ore, uncut gem or log turns into and the XP |
| `hunter:catch-chance`, `hunter:rewards`, `hunter:lure-interval`, `hunter:jar-kept` | Hunter | `{ player, npcId, chance }` in the shared roll; `{ player, kind, npcId, rewards, xp }` for a trap's catch; `{ player, kind, ticks }` between an idle trap's looks; `{ player, kept }` for an impling jar |
| `thieving:loot`, `thieving:done`, `thieving:deplete-stall`, `thieving:stall-watch`; `pouchLimit` and `alwaysSucceeds` on `thieving:pickpocket-target` | Thieving | `{ player, npc, target, loot }` before the loot is handed over; `{ player, kind, npc \| object, succeeded, again }` after a pickpocket or theft (again repeats the click a tick later, while neither the player nor the NPC has moved); `{ player, object, handled }` before a stall empties; `thieving:stall-watch` `{ player, object, unseen }` before a theft's guard and owner check (`unseen` skips it) |
| `revenant-caves:counts-as-pvp` | Revenant Caves | `{ player, pvp }` as a player dies in the caves: false makes it a PvM death with a grave, as in every league and for a bot (the bots plugin) |
| `revenant-caves:fee`, `agility:mark-overlevel` | Revenant Caves, Agility | `{ player, fee }` before the entry fee is read; `{ player, applies }` when a lap's mark chance would be cut for out-levelling |
| `thieving:roll` | Thieving locks, doors, chests, safes, the blackjack, Pyramid Plunder | `{ player, success }` after the roll; content may force it |
| `agility:roll`, `agility:lap-reward`, `agility:mark`, `agility:mark-chance`, `agility:mark-taken` | Agility | `{ player, objectId, success }` after the obstacle roll; `{ player, course, count, xp }` before a lap is recorded; `{ player, location, items }` as a mark spawns; `{ player, course, chance }` before a lap's mark roll (after the overlevel cut); `{ player, course, completesLap, items }` as a course's own mark is picked up (with room for it): `completesLap` finishes a lap of that course, `items` go to the inventory (the floor when full) |
| `agility:course-item` | Agility, as an obstacle's own find is handed over (Prifddinas's portal shard) | `{ player, course, itemId, amount }`: `amount` may change; what the inventory can't take goes to the floor |
| `skills:level-boost` | Crafting, Smithing, Herblore, Fletching and Cooking, where they check their own level | `{ player, skill, boost }`: an invisible boost |
| `skills:actions-per-cycle` | every make-X loop of those five skills (smithing sessions, fletching, mixing, cleaning, the crafting loops, pottery, cooking) | `{ player, skill, kind, recipe?, actions }`: how many items one cycle makes; `kind` names the loop (`smelt`, `smith`, `cannonballs`, the fletching group, `mix`, `clean`, `gems`, `leather`, ...) |
| `skills:action-scheduled` | SkillActions and repeating Crafting sessions | `{ player, skill, ticks }` reports the final wait after content, tools and world speed. Golden God holds automatic alchemy through this wait. |
| `skills:action-interval` | Mining, Woodcutting, Cooking (fires, ranges), Firemaking, BoneAltars, Fletching, Smithing sessions, Crafting loops and pottery, Farming (rake, harvest), core alchemy, Superheat Item, jewellery enchanting, Transmute's casts, Wintertodt (roots chopped and fletched, a brazier lit), Tempoross (harpooning) (`SkillActions.actionInterval`) | `{ player, skill, kind, ticks }`: the ticks to the loop's next roll, item, offering or cast; a listener may lower `ticks` (never under 1); a tool's saving (a fletching knife's tick) comes off after the answer, so the two stack; `kind` names the loop (`mine`, `chop`, `cook`, `light`, `tend`, `offer`, the fletching group, a smithing session's type, a crafting kind, `rake`, `harvest`, `alchemy`, `superheat`, `enchant`, `transmute`, `roots` (Woodcutting and Fletching at Wintertodt), `brazier`, `tempoross`) |
| `skills:produced` | each product of those loops | `{ player, skill, itemId, amount, xp }` once it is made |
| `herblore:mix` | Herblore, before a potion's ingredients go | `{ player, recipe, consume, returns, productId }`: a listener may lower a `consume` or `returns` count or change the product |
| `herblore:herbs` | Herblore | lookup: every herb `{ grimyId, cleanId, level, xp }` |
| `firemaking:light-roll`, `firemaking:logs-per-action` | Firemaking | `{ player, success }` after the lighting roll; `{ player, logId, amount }` for the logs one action burns |
| `shop:buy-price`, `shop:delivery` | core `ShopManager` (the price shown, the value check and the purchase; the purchase) | `{ player, shopId, shopName, currency, itemId, price }`: a priced item may become free (0), never below; `{ player, shopId, currency, itemId, deliverId }`: the purchase is handed over as `deliverId` (a note), whose own stacking decides the room it needs |
| `shop:keep-stock` | core `ShopManager` (a purchase, as it takes the stock) | `{ player, shopId, itemId, amount, keep }`: `keep` leaves the shop's own stock as it was, so only stock above its own amount (what players sold it) goes; ShopStock.LeagueMode.js keeps it for a league whose `shopStock.keep` is set (Leagues VI) |
| `shop:can-sell`, `shop:sell-price` (extended) | core `ShopManager` | the existing payloads now carry `player` (when a player is selling) and `currency` |
| `magic:alchemy-policy` (extended) | core `MagicOnItemPacketListener` | asked before the level check (the zone rules still follow it), now with `requiredLevel`, `freeRunes`, `keepItem` and `recast` (cast again on the slot once this cast ends while it holds the same item); a plugin that turns the cast into something else (Mage Training Arena, While Guthix Sleeps) clears `confirm`, `keepItem` and `recast` |
| `bone-altars:offering` | BoneAltars | `{ player, itemId, boneItemId, cost, anyAltar }`: an item that is not a bone offered as `boneItemId`, `cost` of it an offering, and with `anyAltar` on any altar one prays at (the bone's burying XP; a private area's altars, a house's, stay its own) |
| `farming:plant-rules` | Farming, as a seed or sapling is planted | `{ player, crop, seedId, patch, keepSeed, grown, diseaseFree, undying, line, message }`: `line` words the planting's own spam line (empty for none; Enlightened Journey's sapling), `message` a line said after it; keep the seed, grow the crop at once (not anima plants), keep it from disease, or keep a diseased crop from dying (it waits for a cure); the last two are kept on the patch's state |
| `farming:resurrect-rules` | Farming (Spells), before Resurrect Crops is checked against the patch | `{ player, anyPatch }`: Farmer's Fortune sets `anyPatch`, so the spell may be cast on a crop that is not dead (paid and counted, the patch unchanged) |
| `farming:level-rules` | Farming, as a seed or sapling is planted, a seedling made or a scarecrow made or placed without the level | `{ player, kind, required, waived }`: `kind` is `plant`, `seedling` or `scarecrow`; set `waived` to let the player do it anyway |
| `farming:check-health` | Farming, after a grown crop's health check | `{ player, crop, type, patch, experience }`: `experience` is the check's Farming XP |
| `runecrafting:essence` | Runecrafting, at an altar that binds pure essence (the Ourania Altar and the combination runes too) or Kourend's dark essence fragments | `{ player, dark, pure }`: push item ids that bind there as pure essence would, or with `dark` as the fragments would |
| `farming:harvests-per-action`, `farming:pick` | Farming | `{ player, patch, crop, harvests }` picks an action; `{ player, crop, patch, itemId, amount, experience, stored, sackRoom }` before a pick is handed over (`experience` is the pick's Farming XP; `stored` what a listener took itself, as the bank; `sackRoom` how many of the herb an open herb sack takes) |
| `skills:produced` (extended) | the production skills | now with `kind` (the loop, as `skills:actions-per-cycle` names it) and, for leather and jewellery, `materials` (`[id, amount]` one product used) |
| `construction:materials` | Construction, before a build's materials go | `{ player, buildable, materials }`: a listener may lower an amount |
| `magic:enchant-pieces`, `magic:spell-batch` | the jewellery enchantments; the Lunar crafting spells | `{ player, spellName, itemId, pieces }` pieces a cast enchants, each with its XP; `{ player, spellName, batch }` items a cast converts |
| `magic:alchemy-policy` (extended) | core alchemy | now with `high` (High Level Alchemy) |
| `minigame:chance` | the Motherlode Mine (`golden-nugget`), Hunter's drift nets and the Volcanic Mine (`fossil-island` `fossil`); the Fishing Trawler (`angler-outfit`), the Hallowed Sepulchre (`ring-of-endurance`), Pyramid Plunder (`pharaohs-sceptre`), Tai Bwo Wannai Cleanup (`gout-tuber`) and aerial fishing (`golden-tench`), which the league answers through `MINIGAME_FINDS`; also asked, with nothing in a league answering: the Hallowed Sepulchre's `strange-lockpick` and the Gnome Restaurant's hard tip (`unique`: the goggles and scarf rows) | `{ player, minigame, kind, multiplier }`: the find `multiplier` times as likely (below 1 counts as 1) |
| `big-chompy-bird-hunting:kill-credit` | Big Chompy Bird Hunting's kill count | `{ player, kills }` a chompy kill counts for |
| `thieving:pickpocket-target` (extended) | Thieving | now with `chanceBonus` (a percent more success, stacking as the gloves of silence do) and `painless` (a stun without the damage) |
| `thieving:looted` | Thieving | `{ player, npc, target, loot }` after the loot is handed over, as given (every `thieving:loot` change applied); `pickpocket-loot` tasks count it |
| `thieving:loot` (extended) | Thieving | now with `multiplier`, applied with the rogue outfit's doubling as the loot is handed over |
| `prayer:bury` (extended) | Prayer | now scatters demonic ashes too (never for the bonecrusher's `crushed`) |
| `teleport:landed` | core `TeleportHandler`, as a teleport lands; the home teleport, fairy rings, spirit trees and Wilderness obelisks, which move the player themselves | `{ player, from, fromInstance, to }`: where it began, whether in an instance, and where it landed |
| `league:fragments-changed` | LeagueMode (Fragments) | `{ player }` after Equip, Unequip or Unequip all changes the fragment slots |
| `cox:completed`, `mess:served`, `pets:morph-unlocked`, `magic:thrall-summoned` | Chambers of Xeric, The Mess, Pets (metamorphic/sanguine dust), Arceuus thralls | `{ player, challenge, solo, ticks, inTime }` per raider of a finished raid; `{ player, dish }` per serving; `{ player, itemId }` (the dust used); `{ player, npcId }` per thrall resurrected. Shattered Relics' tasks read them |
| `woodcutting:nest-chance`, `woodcutting:nest-drop` | Woodcutting | `{ player, multiplier }`: a bird nest `multiplier` times as likely; `{ player, itemId, handled }` before a nest falls (handled: a listener took it) |
| `woodcutting:roll-nest` | Woodcutting | `{ player, chance, position }`: rolls a bird nest for a tree another plugin cuts (Animal Magnetism's undead trees), at that chance and on that tile; the two events above apply |
| `woodcutting:clue-nest` | Woodcutting (clue nests) | `{ player }` after a clue nest, or a scroll box and its empty nest, falls |
| `farming:open-seed-vault` | Farming (the guild's seed vault) | `{ player, opened }`: the vault's menu from anywhere, behind the Bank PIN as at the guild |
| `miscellania:rules` | Managing Miscellania | `{ player, ruler, royalTrouble, payMultiplier, outputMultiplier, approval, visiting }`: who rules the kingdom (the quests), what the workers' pay costs, how much they gather (clues as rolled), an approval held fixed, whether a catch-up away from the islands counts as a visit |
| `miscellania:open` (extended), `miscellania:check`, `miscellania:collect` | Managing Miscellania | `{ player, opened }` opens the kingdom's interface; `{ player, handled }` reports the approval and coffers, or collects as Advisor Ghrim's Collect does |
| `npc-drops:tertiary-chance` (extended) | NpcDrops | a rule may give `outOf` (each matching entry at least 1 in that many) or `guarantee` (the rarest matching entry when none hit) instead of `multiplier` |
| `hunter:impling-clue-chance` | Hunter, opening an impling jar | `{ player, impling, tier, oneIn }` for each clue the jar can hold |
| `hunter:impling-loot`, `hunter:rumour-reward`, `hunter:sack-rolls` | Hunter (impling jars, Hunters' rumours, Hunters' loot sacks) | `{ player, impling, rewards }` for a jar's loot, before its clue rolls; `{ player, tier, xp }` as a rumour is handed in; `{ player, tier, rolls }` for a sack's loot rolls (not its blueprint, kit and outfit rolls) |
| `quetzals:whistle-charge` | Quetzals (a whistle's flight, as it lands) | `{ player, itemId, kept }`: `kept` and the charge stays |
| `treasure-trails:vessel-chance` | Woodcutting and Hunter (clue nests), Mining (geodes), Hunter's drift nets and aerial fishing (bottles) | `{ player, vessel, tier, multiplier }`: the vessel `multiplier` times as likely |
| `treasure-trails:trail-length`, `treasure-trails:casket-rolls` | Treasure Trails (both trail kinds) | `{ player, tier, length, minimum, maximum }` as a trail starts; `{ player, tier, rolls, minimum, maximum }` as a casket opens; both kept within the tier's range |
| `treasure-trails:casket-opened` | Treasure Trails' caskets | `{ player, tier }` after a casket's rewards are handed over (not the Mimic's: a casket that becomes the Mimic sends `treasure-trails:casket-mimic` instead, which only Deadman's Skull Points hear) |
| `treasure-trails:requirement-waived` | Treasure Trails | `{ player, kind, waived }`: `kind` "emote" (what to wear), "falo" (the item to show) or "charlie" (the item to bring) |
| `slayer:task-only` | Melee pacts, before Thorns | `{ player, npc, refused }`: a monster that may only be fought on a Slayer task the player doesn't have |
| `slayer:always-on-task` | Slayer, for a Slayer monster the task does not cover | `{ player, npc, npcId, name, onTask }`: counted as on task everywhere `slayer:on-task` is asked, and a kill gives its Slayer XP and superior chance without counting down the task (`offTask` on `slayer:task-kill`; keys only through `slayer:keys-anywhere`) |
| `slayer:task-waived` | Content with a monster Slayer-task requirement at a boss door or lair | `{ player, waived }`: a relic that leaves the player always on task (Slayer Master) waives the requirement |
| `slayer:keys-anywhere` | Keys.Slayer.js, for every Slayer kill (merged with the task master's own key) | `{ player, masters }`: a relic pushes the masters (8 Konar, 7 Krystilia) whose key may drop from the kill |
| `slayer:superior-again` | Slayer's superiors, as one dies | `{ player, npc, chance }`: the chance (0 to 1, 0 unless answered) of another of the same superior where it died |
| `slayer:helmet` | SlayerHelmet, Slayer's protective equipment, when no mask or helmet is worn | `{ player, worn }`: set `worn` to `imbued` or `plain` for that helmet's on-task boosts and protection |
| `slayer:superior-spawned`, `slayer:superior-rewards` | Slayer's superiors | `{ player, npc, superior }`; `{ player, npc, normalId, drops, uniqueBoost, extraRolls }` as a superior drops: more rolls on the normal monster's table, a higher unique chance, drops of its own |
| `slayer:reward-cost` | Slayer's reward shop | `{ player, kind, cost, bit?, itemId? }` for an unlock, extension, cancel, block or purchase; never below 0 |
| `slayer:task-combat` | Slayer, for each task a master could give | `{ player, task, min, max }`: the combat levels it is given between; turning combat checks off lifts only `min`. Demonic Pacts sets both from its [Wiki task table](https://oldschool.runescape.wiki/w/Demonic_Pacts_League/Guide/Slayer) (`slayerTaskCombat` in leagues.json) |
| `slayer:task-available` | Slayer, for each task, boss task and Konar area a master could give | `{ player, master, task, bossId, area, wilderness, counts(npcId, name), available }`: set `available` false to leave it out (a league's locked areas) |
| `fairy-rings:destinations`, `spirit-trees:destinations` | FairyRings, SpiritTrees | `{ list }` -> `{ code, name, location }` for every ring with a destination; `{ player, list }` -> `{ name, location }` for the trees the player could travel to now |
| `construction:jewellery-box-destinations` | Construction's jewellery box | `{ player, list }` -> `{ label, location, wildernessLevel }` for the ornate box's destinations (its jewellery's Wilderness level: 30 for dragonstone pieces) |
| `treasure-trails:stashes`, `treasure-trails:current-step` | Treasure Trails | `{ list }` -> `{ tier, location }` for every STASH unit; `{ player, location, target }`: where the clue read last leads, while that trail is carried; `requirement-waived` now carries `itemId` (Falo's item) |
| `magic:spell-unlocked` | the Mage Arena's god spells | `{ player, spellId, unlocked }` asked before a locked spell is refused |
| `slayer:bracelet`, `slayer:remote-task` | Slayer | `{ player, npc, bracelet, chance, consumeCharge }` for the bracelet of slaughter (`"slaughter"`) and the expeditious bracelet (`"expeditious"`); `{ player, allowed }` after a gem, ring or helmet check: a new task from the last master or a cancel, from anywhere |
| `object:operated` | the object interaction pipeline (`ObjectActionPacketListener`), when a loc's menu option was answered by a plugin or the engine's own Bank | `{ player, object, objectId, option, location }`: `option` is the menu option lower-cased ("open", "bank", "fire", "fill"); a click no plugin took and no engine option covers is silent, so a mere attempt is no deed |
| `item:operated` | `PluginManager.emitItemAction`, when an inventory item's own action was answered | `{ player, itemId, option, amount }`: `option` the menu option lower-cased ("open", "open-all"), `amount` the stack the action covered at once (before the handler took it) |
| `stash:filled` | Treasure Trails' STASH units (`Stash.TreasureTrails`), as a unit is filled | `{ player, tier }`: `tier` the unit's tier name ("beginner", "easy", "medium", "hard", "elite", "master") |
| `water-source:filled` | `WaterSources.plugin.js`, as a container is filled from a water source | `{ player, objectId, name, itemId, filledId, location }`: `name` the source's display name ("water pump", "sink", "fountain") |
| `construction:portal` | Construction's portal nexus (`Nexus.Construction`), as its own teleport is used | `{ player, destination }`: `destination` the teleport's spell name ("Weiss teleport") |
| `collection-log:obtain` | the reward plugins that fill the Collection Log (Tempoross, the Colosseum's loot, ...), beside `collection-log:slot-filled` | `{ player, itemId, amount }`: an item a reward just handed over |
| `npc-drops:roll` (extended) | NpcDrops, at each kill's table roll | `{ player, npc, npcId, drops, damagers }`: the drops the roll really granted (empty when nothing dropped), never a potential entry |
| `coin-pouch:opened` | `CoinPouch.Thieving.js`, as a coin pouch is opened (a refused `open-all` emits nothing) | `{ player, coins, all, pouches }`: the coins a pouch (or an `open-all`) paid, whether it was the whole stack, and how many pouches it opened |
| `chest:opened` | `WildernessChests.plugin.js` (muddy chest) and `Catacombs.ShadesOfMortton.js` (Bronze/Black/Gold chests), as a chest really gave its loot | `{ player, objectId }`: a locked chest, a wrong key or no room for the loot returns first and emits nothing |
| `pottery:fired` | `Pottery.Crafting.js`, as an oven fires a piece | `{ player, objectId, itemId }`: the oven clicked (null if fired from elsewhere) and the fired piece; a cracked piece and a refused menu emit nothing |
| `fishing:junk` | `Fishing.plugin.js`, on a junk catch | `{ player, itemId, amount }`: a casket or an old boot |
| `mining:gem` | `Mining.plugin.js`, on a gem pre-roll | `{ player, itemId }`: the gem found (a gem rock's own find is a plain `mining:success`) |
| `mining:geode` | `ClueGeodes.Mining.js`, as a clue geode is found | `{ player, itemId }`: the geode (after any clue-box rewrite) |
| `motherlode:nuggets` | the Motherlode Mine's sack (`Machine.MotherlodeMine.js`) | `{ player, amount }`: the golden nuggets the sack handed over |
| `archery-competition:score` | the Archery Competition (`Session.ArcheryCompetition.js`), as a round ends | `{ player, score, tickets }`: the round's score and the tickets it paid |
| `miscellania:collected` | Managing Miscellania (`Ghrim.ManagingMiscellania.js`), as Advisor Ghrim collects | `{ player, approval }`: the collection and its approval percentage (0-100) |
| `colosseum:glory` | Fortis Colosseum (`Rewards.Colosseum.js`), after each wave | `{ player, glory }`: the run's running Glory |
| `brimhaven-agility-arena:streak` | the Brimhaven Agility Arena (`Shared.BrimhavenAgilityArena.js`), as a tag is made clean | `{ player, tickets }`: the run of tags with no missed pillar (a missed pillar resets it) |
| `woodcutting:nest-search` | `Woodcutting.plugin.js`, as a bird's nest is searched | `{ player, itemId }`: the seed taken from the nest |
| `rogues-chest:loot` | `WildernessChests.plugin.js`, as the Rogue's Castle chest is looted | `{ player, drops }`: the loot the chest handed over |
| `phantom-muspah:frozen-cache` | `Loot.PhantomMuspah.js`, as an opened Frozen Cache gives another | `{ player, itemId }` |
| `random-events:reward` | `Rewards.RandomEvents.js`, as a random event hands over its reward | `{ player, itemId, amount }` |
| `herblore:secondary-save-chance` | `FriendlyForager.LeagueRelics.js`, before it rolls a mix's secondaries; Prescription goggles add theirs | `{ player, chance }` |
| `tai-bwo-wannai-cleanup:gout-tuber` | `Events.TaiBwoWannaiCleanup.js`, as a gout tuber is dug from the minigame | `{ player }`: the dig succeeded ("Find a Gout Tuber") |
| `bees:stung` | `MerlinsCrystal.Quest.js`, as an unprotected beehive stings the player | `{ player }`: the 2-damage sting ("Get Stung By Bees") |
| `pennant:crystal-acorn` | `Pennant.plugin.js`, as Pennant trades a crystal seed for an acorn | `{ player, itemId }`: the acorn given ("Receive a Crystal Acorn from Pennant") |
| `stray-dogs:fed` | `StrayDogs.plugin.js`, as a public dog eats food used on it | `{ player, npc, itemId, food }`: `food` "bones" or "meat" ("Feed a dog some bones", mapped in league-task-triggers.json) |
| `darkmeyer-wall:rope-attached` | `DarkmeyerWall.plugin.js`, as a long rope is attached to a Darkmeyer wall | `{ player, wall }`: `wall` "inner" or "outer" ("Create the long rope shortcut in Darkmeyer", mapped in league-task-triggers.json) |

## What the client is sent

From the rsprox Leagues V recordings (osrs-captures 227/00070 and 227/00075; the packets are the
same for every league):

- Login: varbits `league_account` 10031 = 1, `league_type` 10032, `league_tutorial_completed`
  10037 = 12, `league_total_tasks_completed` 10046, `league_rank_notification` 17299 (the ranks
  reached), `current_runeday` 9535 (whole days since 27 February 2002: live sends it with the
  journal tabs and the Info panel's script reads it); varps `league_points_completed` 2614,
  `league_points_claimed` 2615, `league_points_previous` 2807, the summary's tracking varps
  (below) and, when the world's `league:start` is set, `tracking_playtime_leagues` 4523 =
  minutes since the epoch of the league's start (the same value for every player in the Leagues V
  captures, 27 November 2024, so it is the league's clock, not a play time); the relic selection
  varbits.
- A task award: 10046 and 2614 rise, then 2615; the popup (`notification:show`) "League Task
  Complete!" / "Task Completed: <col=ffffff>Name</col><br><br>Points Earned: <col=ffffff>N</col>"
  in the league's colour with jingle 283, the game message "Congratulations, you've completed an
  easy task: <col=20C2FE>Name</col>." (the league's colour), and script 3226 refills the side
  panel's bar (656:23). `league_reward_points_buffer` (13341) then goes 10 and back to 0 for the
  bar's animation; not sent.
- The journal's Leagues tab (side_journal 629:34) shows once the varbits are set; a click mounts
  the league side panel (656) in the journal's content container (629:43) with the tab varbit
  8168 = 4, the way this client mounts its other journal tabs (live mounted it in its own slot).
- XP: the league's rate (5x; 8x from relic tier 2, 12x from tier 5, 16x from tier 7, Wiki tier
  passives) multiplies every gain after the world's rate, through the can-gain-experience
  hook's `multiplier`; the other tier passives are under "Tier passives" below.

## The content payload

A league's screens read structs, enums and DB rows the rev 241 cache only holds for the current
league (Demonic Pacts): the relic catalog, the task list, Leagues I-III's rank thresholds.
`league/Content.LeagueMode.js` asks every unit for its rows (`league:content-rows`) and sends them
as one `structOverrides` / `enumOverrides` / `dbRowOverrides` payload (`sendContentData`; the
client's `GamemodeContentStore` replaces the whole set on each payload, which is why no unit sends
its own; rows for one struct from several units are merged into one) at a league login and on
`league:send-content`. Virtual struct and enum ids start at 200000 + league type x 1000; the relics
use offsets 0-199, the ranks 900-901. The tasks' DB rows are their own id space (300000 + league
type x 10000 + position) and replace the cache's task enums 5950 and 2671. A league the cache
carries sends no enums or structs of its own, which also clears whatever another league left in
the client. Its only rows are the cache's task rows it never had (`hiddenRows` in league-tasks.json:
the generator's cache rows with no Wiki row, rev 243's "Reach Level 99 Sailing", added after
Demonic Pacts ended), sent whole as the cache has them but with column 34 ("in current league") at
0, so the list script (9428) hides them as the cache hides "Equip a Dragon Crossbow".

The official client can't take content data, so the payload for the world's league is also public
at `/api/league-content` on the game port (`{ league, datasets }`, `league` null on a plain world).
The RuneLite gateway reads it when a client starts loading the cache and serves the rows in the
cache over JS5 (`runelite-gateway/README.md`). A unit's rows must therefore depend on the league
only, never on the player.

## Panels

Every league screen opened as the main modal (Summary, Info, Rank, the areas, the relics) does so
in the Leagues VI recordings' wire order (237/01104): varbit `busy` (12393) to 1, an open task list
closed (its close script 9431), script 2524, the modal, its events; closing it, by any route,
sets `busy` back to 0 (`league/Modals.LeagueMode.js`, over `league:modal-opening` { player, group }).
Live kept `busy` at 1 while a confirm's modal waited to reopen; here a close always clears it.

The side panel's three top buttons, each opening its interface as the main modal with the click
events on its menu frame, as captured (227/00075, 227/01845, 227/00579); the client draws the rest
from varps and the league struct, so the server sends nothing else (`league/Panels.LeagueMode.js`,
data `panels`):

- Before each, script 2524 sizes the modal, as live ran it: (-1, -1) for the Summary and Rank,
  (-1, -3) for the Info panel and the relic interface.
- **Summary** (656:7 -> `league_summary` 529): sound 2266, `if_setevents` on the stats row 2 (Time
  Played, OP1 and the six target kinds) and script 7741 `[529:23, 2, "(Click to reveal)"]`; a click
  on that row closes and re-opens the summary with the time played, in the captured shape (the two
  largest non-zero units: "17 days, 2 hours", "17 days, 58 minutes", "19 hours, 46 minutes"), and
  it stays revealed for the session. The time is the character's time online, counted here
  (`league:play-time`, milliseconds, saved every minute and at logout) since the capture has no
  play-time varp. Each of the three asks for the content payload again before it opens.
  Live also ran the account summary's playtime script (3970) on the open; not sent, since that
  panel is not mounted here. The rows read the points and task varps (LeaguePoints), the relic and
  area selection varbits, varp 5484 `talent_points_earned` (Demonic Pacts' masteries, theirs) and
  the statistics below. Every league type.
- **Info** (656:2 -> `league_info` 654): `if_setevents` OP1 on `league_menu_frame` 654:17 slots
  12-18. The panel's texts are the league struct's (the cache's, every league type). Trailblazer Reloaded's
  own panel had no 656:2: its Info was the bottom-left button (OpenRS2 1642: 656:20/21), so there
  656:32 opens it too (`info.buttonByLeague`).
- **Rank** (656:10 -> `league_rank` 64): `if_setevents` OP1 on 64:16 slots 10-18; script 730 draws
  the seven ranks from the struct's threshold enum (param 1857) and trophy enum (2041), the names
  from enum 5201 and `league_points_completed`.

**The bottom-left label.** 656:33, the label of 656:32, is static text this cache has as "Demonic
Pacts", and no script writes it. Each mount of the panel on an older league sends that league's own
with IF_SETTEXT (`journal.buttonText`, `league/Journal.LeagueMode.js`): "Masteries" on Raging Echoes
(its cache, OpenRS2 2023), "Info" on Trailblazer Reloaded (OpenRS2 1642). Twisted and Trailblazer
reuse Reloaded's Info button on this panel. View Areas in Twisted explains the fixed Great Kourend
and Kebos Lowlands region in chat. The op stays "View Demonic
Pacts" (both older caches said "View Info"): no server packet sets an op, and every cache script that
sets one from its arguments also replaces the listeners script 3225 gives the button.

**Busy refusal.** View Demonic Pacts / Combat Mastery (656:32), View Relics (656:44), View Areas
(656:40) and View Tasks (656:36) answer a locked player (`Player.isLocked`: a teleport's cast, before
the move, or an agility obstacle) with the game message "Please finish what you are doing first." and
open nothing, through the plugin API's `refuseWhileBusy`, which the interface-click packet checks before
any handler. As captured: View Tasks two ticks into a standard teleport cast, the tick before the move
(227/00075), and View Tasks during the Varrock Rooftop wall swing (227/01723).

Not modelled (those clicks still open here):
- The Royal seed pod's arrival: live refused View Demonic Pacts one and four ticks after the move,
  during the arrival animation, and opened it the tick after the pod's message (237/01149). Here a
  teleport releases the player on the tick they move.
- Live also refused during a stall theft (237/01148) and on the tick a box trap check finished
  (237/01108). Neither locks the player here.
- A few refusals came in states the captures don't make clear: after dialogues, banking or inventory
  clicks (227/00552, 01710, 01757, 01768).
- Other holds (a spell freeze, a boss's stun or knockback, a cutscene, a ride, a loc's climb, the
  Leagues home teleport's cast) don't count.
- Summary, Info and Rank have no captured refusal and aren't gated.
- The same line answers other interfaces (the account tab's bond and inbox buttons, settings buttons),
  which this doesn't cover yet.

### Ranks

`league/Rank.LeagueMode.js`, data `league-ranks.json`: seven ranks a league (Bronze to Dragon) at
the League Points thresholds the trophies are awarded in. Leagues IV-VI's are the cache's enums
(5237 / 5719 / 5979; the Wiki's League_trophy tables agree, and the test checks it); Leagues
I-III's structs carry none, so their rows are the Wiki's thresholds and the cache's trophy items
by name, sent through the content payload. As captured, varbit `league_rank_notification` 17299 =
the number of ranks reached, sent at login and on the award that crosses a threshold, with one
game message per rank (`<col=229628>You've obtained Iron rank! You can claim your trophy from the
Leagues Tutor in the main game.`); no popup. Trophies themselves (447) are not handed out yet.

### Statistics

`league/Statistics.LeagueMode.js`, data `statistics`: the summary's rows read the `tracking_*`
varps 4510-4527 and varbit 11561; the server counts what its hooks see for a league character,
one attribute `league:statistics` (name -> value), sent at login and as each changes: NPCs killed
(`onNpcDeath`; bosses by the cache's boss param 1361, as NpcDrops reads it), deaths, players
killed (`onPlayerDefeated`), damage dealt to NPCs and the highest hit (each hitsplat's `onApplied` as it lands, attached in
`onCombatHitResolved`, so a cancelled projectile counts nothing),
damage taken from NPCs (`onCombatHitResolved`), food (`food:eaten`),
fish (`fishing:success`). Logs, ore and potions (varps 4525 `tracking_logs_chopped`, 4526
`tracking_ore_mined`, 4519 `tracking_potions_sipped`) are not this unit's: Woodcutting, Mining and
Potions count and send them on every world, one per log or ore kept (stardust through
`mining:count-ore`; captures 237/01098, 01101, 01102, 01104, 01105) and one per potion dose
([potion drink lines](../../docs/potion-drink-lines.md#potions-sipped)), so there is one writer.
Its `league:statistics` answer reads them back with `woodcutting:logs-chopped` /
`mining:ores-mined` / `potions:sipped` (`{ player, count }`, data `skillCounters`). Stubbed at 0 for
want of a source: coins gained and lost, clues completed (no
completion event), special attacks used (the special flag is cleared before the hit resolves) and
the highest value item worn.

## Tutorial

`league/Tutorial.LeagueMode.js`, data `league-tutorial.json` (generated from the two recorded runs
on new characters: osrs-captures 227/00196 Raging Echoes and 237/01098 Demonic Pacts). A new
league character starts at `league_tutorial_completed` 0; the client draws every page (title,
body, buttons, picture) from the league struct's param 1033 tutorial struct, with enums keyed by
that varbit, so the server only moves the varbit and opens the screens. A character that joined
before the tutorial existed has no stage and counts as finished: the login sends the league's
finished value, 12 (every Raging Echoes capture's login) or Leagues VI's 14 (243 logins sent it).

- **Screens, as captured before every page:** `league_tutorial` (653) in the toplevel's
  `overlay_atmosphere` (161:1) with its click blocker 653:1 shown, `mesoverlay` (263) in
  `chatbox:crmclose` (162:565 in this cache), script 1974 with an empty line, script 2524 (-1, -1)
  and `league_tutorial_main` (677) as the main modal, closed and reopened at each stage so the
  client draws the new page. `orbs_disabled` (4084) and `chatoverlay_allowmesoverlap` (10690) are 1
  while it runs. It opens once the welcome screen's Play is clicked, or the new character's design
  closes. Not sent, though captured: `minimap_toggle` (no such packet here), `side_journal_tab` = 1
  with the quest list mounted on Get Started (this client mounts journal tabs on their click).
  As captured, a login while it runs leaves the orbs (160) closed, and the end opens them again
  (`settings:restore-data-orbs`, which keeps them closed for a player who hid them).
- **The central pact's buy:** the tree closes and comes back five ticks later with the last steps,
  nothing in between (237/01098). The client reports that close, so the closed-screen check waits
  `reopenWaitTicks` for the tree; the Demonic Pacts page returns only if it never reopens (ours).
- **Stages** (Raging Echoes; Demonic Pacts adds 11-13 and finishes at 14): 0 the welcome page, Get
  Started (677:9) sets `league_3_has_seen_cutscene` and jumps to 3; 3 flashes the journal stone
  (`flashside` 3, OP1 armed on stone2 of every gameframe layout: 161:61, 164:54, 548:66) until it is
  clicked; 4 flashes the journal's Leagues tab (script 3162 on 629:42) until the side panel (656)
  mounts, which awards "Open the Leagues Menu" (`open-the-leagues-menu`; a mount at stage 3 counts
  for both steps); 5 / 7 / 9 pulse the Tasks / Areas /
  Relics buttons (script 3185 on 656:35 / 39 / 43, 3186 stops it) and, when the section's screen
  opens, run its walkthrough (6 / 8 / 10); Raging Echoes then waits for an area unlock
  (`league:area-unlocked`) and every league for a relic pick (`league:relic-unlocked`); 11 (13 for
  Demonic Pacts) is Finishing Up, whose End Tutorial (677:8) awards "Complete the Leagues
  Tutorial" (`complete-the-leagues-tutorial`), restores the orbs and closes the screens. Both tasks
  go through the task catalog's `league:complete-task` (its points, list bit and message); with no
  catalog on the server they pay 10 points each through `league:award-task`. Exit
  Leagues (677:8 on the first page) logs the character out (ours: never pressed in a recording).
- **Other plugins' screens:** the task list (657) and the area map (512) belong to their own
  plugins. The tutorial never handles their buttons; it watches for their screen to open through
  the core's `interface:opened` (reacting once the opening plugin has finished, a microtask
  later), and a section whose screen has not opened two ticks after its button was clicked is
  skipped (on a server without the
  tasks and areas plugins, 5 goes to 7 and 7 to 9). Demonic Pacts' pacts section (stage 11, the
  tree 647) runs no walkthrough: its middle step waits for a pact point to be spent in an interface
  this server does not have, so its button goes straight to 13.
- **Always finishable:** besides the skip, a relic picked or an area unlocked before its page counts
  when that page's walkthrough ends (the relics' `league:relic-unlocked` state, the area selection
  varbit 10663); the page or a section's screen closed half way (Escape, walking away) brings the
  page back a tick later unless another screen replaced it, and the walkthrough starts again when
  the screen is reopened (a walkthrough already seen this session is not shown twice); a relog
  resumes at the page of a walkthrough stage.
- **Walkthroughs** (`plugins/interface/ScreenHighlight.plugin.js`, usable by any content): the
  cache's `screenhighlight` (664) in the screen's `tutorial_highlight` layer (657:14, 512:13,
  655:13) with OP1 on Continue (664:31) and Previous (664:32) slot 9, script 3408, the varbits
  `hnt_selected_hint` / `hnt_hint_step` / `hnt_hint_max_step`, and per step a box (3409) or a
  framed component (2463) and its text (3413 or 2465), with the arguments, texts and colour (the
  league struct's param 1027) each recording shows. The pause button live also arms (664:9) is not:
  its resume packet reaches this server as a dialogue continue. On this web client the first click
  after a step redraws can go to the component that was under the pointer before; a second click
  (or any mouse move first) reaches Continue.
- **Per league:** Raging Echoes and Demonic Pacts are as recorded. Trailblazer Reloaded and
  Trailblazer use Leagues V's tutorial struct (747), whose text this cache writes for Leagues V, so
  they get copies of its title and body enums with their own name through the content payload, and
  Raging Echoes' walkthroughs with their name. Twisted's struct has no tutorial and Shattered Relics'
  is a different flow (its class choice), so neither starts one.

## Welcome screen

`league/Welcome.LeagueMode.js`: on a league world the welcome screen's message of the week
(`welcome_screen:motw`, 378:6) reads, as captured, `Welcome to Old School RuneScape: <league>!`
and, when world.json's pluginConfig `league:end` (an ISO date) is set, `There are N days remaining
in this League.` WelcomeScreen emits `welcome-screen:shown`.

## Records

`league/Records.LeagueMode.js`: the main game's league screens, as captured on rev 229
(osrs-captures 229/00690-00702). Each opens as the main modal after script 2524 (-1, -1).

- **Points:** at a main character's login on a plain world, the account's league save is read
  through the persistence backend. LeaguePoints totals its tasks (`league:saved-points`), and the
  total goes out as that league's main-game varp (2771, 2772, 3275, 4032, 4556 or 5507, the ones
  script 9462 reads). An account keeps one league character, so the other leagues read 0.
- **Trophies (447):** the Leagues Tutor's Claim-trophies, its conversation's open_interface
  "League trophies", and `::leaguerecords trophies` open it. The setevents cover OP1 and OP10 on
  447:3, and script 1128 takes the title and five masks over enum 2778's trophies. A set bit shows
  Take, a clear one Store. The client hides a trophy above the league's points (script 1129).
- **Take and Store:** a trophy is the Tutor's to hand out while the character holds none of it in
  the inventory, equipment or bank (a bank placeholder doesn't count), so a lost one can be taken
  again (Wiki "League trophy"). Take hands out an earned one; Store takes it back from the
  inventory. Each click resends the masks through script 1130, and op10 examines. A click with
  the screen closed does nothing.
- **Accomplishment scroll (41182):** League-statistics opens 449 with script 1110 (the owner's
  name and each league's points). League-rankings opens 445 and nothing else. League-firsts opens
  676 with script 3698 on the newest league, with OP1 on one dropdown slot per league; a pick
  redraws that league. Rankings and firsts are the cache's own tables.

On a league world none of this applies: the Tutor's Claim-trophies and the scroll's options fall
through to their defaults. Bots and agent players never read a league save.

## Reward shop

`league/Rewards.LeagueMode.js`: the Leagues Reward Shop (`league_rewards`, 658), as captured on
league worlds (osrs-captures 227/00100, 02120, 237/01098).

- **Stock:** the cache's. Each league struct lists its reward structs in param 87, with the name
  (363), item (150) and cost (151). A set (the Relic Hunter outfits, six ornament kits) lists every
  item it gives in the enum param 915 names; param 2068 is how many of the item a set-less reward
  gives. The client draws every league's rewards, rows running across the leagues in order; this
  cache has 65, as rev 237 did.
- **Opening:** the Leagues Tutor's Trade (main game) and Rewards (league world) options, the
  conversations' open_shop "Leagues Reward Shop", and `::leagueshop`. It sends script 2524 (-1, -1),
  the modal, and OP1 on 658:9 over one slot per reward. The Bank PIN guards it first.
- **Buying:** a row click sets `league_rewards_shopselection` (10110) to the row. Confirm (658:22)
  sells the selected reward in the main game, if the points left cover it and the inventory has a
  slot for each piece. The points left are each league's points (Records) less what the character
  spent of them (`league:reward-points-spent`, by league type), sent as varp 2613. Confirm's click
  shows a loading layer (658:24) no script hides, so the shop closes and opens afresh a tick later.
  Closing the shop forgets the selection.
- **League worlds:** the shop opens to browse. Live sends no points there, and the client hides
  Confirm where the league struct's param 2053 says so. A Confirm that reaches the server gets the
  client's own line, "You can purchase these rewards on a Non-Leagues world."

The Wiki pools every league's points. This server knows one league per account, the one its league
character played. On this server's NPC spawns only `::leagueshop` reaches the shop: the one Leagues
Tutor spawned (315, Lumbridge) has neither Trade nor Rewards.

### League animation scrolls

The Trailblazer Reloaded reward scrolls unlock their cosmetic override when read (Wiki "Animation
overrides"): the home teleport (`combat/HomeTeleports.plugin.js`, picker entry 7, 21 ticks), and
death, Vengeance and alchemy (`combat/AnimationOverrides.plugin.js`). The cache's picker (525)
toggles them: the spell's "Animation" option, or "Can I change how I die?" at Death. Sequence ids are
the cache's; no recording shows one, so timing, the dialogue lines beyond the Wiki's and which
respawn tick plays are ours. The Raging Echoes death and Astral Contact scrolls work
the same way (the picker's Raging Echoes entries; Astral Contact unlocks by bit 1 of varp 4565).
The rejuvenation pool scroll and the Raging Echoes house scrolls are the house kits below.

### God Wars Dungeon kill count

A league character's God Wars kill count never goes down: the boss doors (Nex's too) and the rope
keep it (`godwars:keep-essence`; Wiki, "Revenant Cave Tweaks and Leagues II Fixes"). The first 40
kills are still needed.

### Player-owned house kits

The Leagues IV rejuvenation pool scroll restyles every ornate rejuvenation pool in the house
(`skills/construction/Ornaments.Construction.js`): use it on one in building mode; Revert clears
the theme from every ornate pool and returns one scroll. A newly built or loaded ornate pool
takes the fiery look, and `poh_decor_leagues_4_pool` follows the house. The Raging Echoes spirit
tree, scrying pool, portal nexus and marble portal scrolls decorate one piece each: use the
scroll on it in building mode; Remove gives the scroll back and leaves the furniture. After a
view on a decorated scrying pool, the player returns to the house entrance portal. A decorated
marble portal keeps that look after a logout. The Raging
Echoes rug and curtains are ordinary furniture: the build menu lists each greyed when that League
item is missing, building fills that room, Remove returns only the League item, and deleting the
room gives that item back. A walled League curtain draws the League wall decoration. Not done: the Demonic Pacts throne scroll.

## Shattered Relics

Leagues III's own screens (`league/Shattered.LeagueMode.js`, `Fragments.LeagueMode.js`,
`Unlocks.LeagueMode.js`, `Sage.LeagueMode.js`, `NearBank.LeagueMode.js`, data
`league-shattered.json`). No recording exists (the league ended in
March 2022, before the captures' rev 223), so every packet is from the cache's scripts and every
rule from the Wiki's Shattered Relics pages. They draw only for league type 3 (varbit 10032).

- **Catherby:** a new character starts with Tutorial Island's items (leagues.json `starterKit`, `starterBank`) beside the Sage, a death that would go to Lumbridge lands there too (a chosen respawn point stays: ours), and every spellbook's home teleport goes
  there (Wiki, Shattered Relics League; the tile is ours). Unlocking Obor, Bryophyta or Skotizo
  gives 5 giant keys, mossy keys or dark totems (Wiki /Guide), into the inventory, else the bank.
- **Side panel (736):** the journal's Leagues tab mounts it instead of 656
  (`journal.sidePanelByLeague`). It draws points, tasks and Sage's Renown from varps. Its Info
  button opens the Info panel, Tasks emits `league:open-tasks` (the task list, `Interface.LeagueTasks`
  opens it), and Fragments and Unlocks open their screens.
- **Tasks:** `league-tasks.json` league `"3"` holds the Wiki's 1,260 tasks (`/Tasks/<tier>` pages, read from the offline
  mirror by `server/scripts/generate-league3-tasks.mjs`, which sets only that league and its points as text; run it again
  after `generate-league-tasks.ts`, which does not know league 3). The client's list has five tiers, so the Wiki's
  Beginner (61) and Easy (158) tasks are both tier 1 (5 points, 1 renown each); Medium 314 / 25, Hard 330 / 50,
  Elite 336 / 125, Master 61 / 250. Area is General (the Wiki names none); the category is a rule (a skill
  requirement: Skill, a quest: Quest, else Other). **1,216 tasks have a trigger**: the same task id's trigger from another league's
  catalog or overlay, copied by `server/scripts/copy-league-triggers.mjs <repo root> 3 --same-description` only
  where the task reads the same (so "1500 Lizardmen shamans" there is not "5000" here), and hand-mapped ones in the overlay
  block "3" (diaries, Stealing Artefacts, Lizardman shaman and Chambers of Xeric counts, cacti, Wintertodt, Tempoross,
  Sarachnis, Skotizo, Alchemical Hydra, Mimic, Nex, Nightmare and Theatre of Blood counts, Shades of Mort'ton chests,
  equips and ornament kits). A task that names a region ("in the Fremennik Province") carries the area id: the league has
  no areas of its own, so the tasks ask `league:area-at` with `orBase: true` and get the cache's geographic areas.
  Combat Achievement tier counts, farming contracts, library books and grubby chests are mapped too. The other 44 have none
  yet: a count the server does not emit (fragments, CoX times) or a deed no other league has; they are separate batches. Whether the client draws the list for this league
  (its struct 3771 and the list's scripts were written for the leagues after it) is not verified; there is no
  Shattered Relics recording.
- **Sage's Renown:** `league:renown`, sent as varp 3276. A task award pays its tier's renown, read
  from its points (Wiki /Tasks: 5 points pay 1, 25 pay 2, 50 pay 3, 125 pay 4, 250 pay 5). Other
  amounts pay none. `::renown <amount> [player]` grants it too.
- **Class choice (737):** at the first login, and every login until chosen. Select sets varp 3345
  so the client shows that class's confirm panel. Accept unlocks its combat skill (script 5830's
  varbit), gives its fragment at level 1 and its items. 737 names the items; their amounts are this
  server's choice. Items that don't fit the inventory go to a bank tab with room; with no room for
  the whole kit, Accept gives nothing and the class stays unchosen.
- **Fragments (735):** owned fragments (fragment XP, varbits 13403-13455) and the seven slots
  (varbits 13395-13399, 13401, 13402) are saved. Slots open at the points enum 4127 gives. Equip
  puts an owned fragment in the first open empty slot, never twice; Unequip and Unequip all clear
  them. The screen opens anywhere, but fragments change only in a bank, near a bank chest or near
  the Sage (Wiki /Fragments): within 8 tiles of a loc with a Bank option (booths, counters, tables;
  a closed booth has none), a usable bank chest or an NPC with a Bank option (bankers of any name),
  or of the Sage. The Wiki gives no distances, and no message for elsewhere; both are this
  server's.
- **Free fragments:** each newly opened slot brings the Wiki's (/Shattered_Relics_League, Tiers):
  Smooth Criminal at the second, a random tier 1 / 2 / 3 combat fragment at the third / fifth /
  seventh, a random skilling one at the fourth and sixth (data `slotRewards`), on the task award
  that opens it, once; a character already past a slot gets it at login. Random ones come from
  those not mastered, and one already owned gains the duplicate XP.
- **Choosing the Slayer task:** from the sixth fragment slot a master offers every task he could
  give, to pick from, the last one included (Wiki /Shattered_Relics_League, Tiers); he rolls the
  count. The menu is Culling Spree's (ours; no recording).
- **Fragment XP:** each equipped fragment gains 1 XP for any XP gained in an unlocked skill, at
  most once every 4 ticks (Wiki), through the core `onExperienceGained` hook. Levels 2 and 3 come
  at 2,000 and 8,000 XP (script 5789), where a fragment stops. A set's tier counts the equipped
  fragments that list it (enum 4137: 2 or 3 pieces).
- **Drops:** a skill's XP may turn up its category's Unidentified fragment, the likelier the more
  XP; a kill may turn up the combat one, by the NPC's hitpoints, carrying the NPC's tier on the
  item (the Wiki's boss lists; any other NPC tier 1). Break opens it into a fragment not yet
  mastered whose own item it is (enum 4136 param 1462), for combat of its tier (param 1454) or the
  nearest with one left: new at level 1, or 500 XP for one already owned (Wiki). A skill's item
  opens only into that skill's fragments (data `skillFragments`; once all are level 3 it drops no
  more), one not yet owned three times as likely (a hotfix favoured them; the weight is ours).
  Magic XP rolls only out of combat. Misc items come from clue caskets and minigame payouts
  (Wiki). The rates are this server's.
- **Effects (batch 1):** Unholy Warrior / Ranger / Wizard (accuracy at 0 Prayer points),
  Bottomless Quiver (ammunition and bow charges saved, through the core `combat:ammo-saving`),
  Arcane Conduit (runes and powered-staff charges), Larger Recharger, Divine Restoration,
  Venomaster (poison on hit, poison and venom immunity), Slay All Day, and the sets Absolute Unit,
  Drakan's Touch, Twin Strikes, Double Tap and Chain Magic. Each fragment works with the number
  its level gives in the cache (params 1456-1458; Venomaster's are poison severities 15/25/35,
  hitting 3/5/7); the sets' numbers are only in their texts. Venomaster's chance (25%) is this
  server's, and its immunity stops new poison without curing a running one. The extra rolls are
  rolled with the hit's own spell, never a special attack, and pay XP like any hit, for no more
  than the hitpoints left after the damage already queued (none after a killing blow). The per-tick
  effects run as one task per Shattered Relics character, from login.
- **Effects (batch 2):** Tactical Duelist (melee weapon charges saved: the scythe of vitur, the
  crystal halberd and Arclight ask `combat:melee-charge` before spending one), Livin' On A Prayer
  (the core `registerPrayerDrainRateModifier` scales what active prayers add to the drain counter
  each tick), Special Discount (the core `registerSpecialEnergyCostModifier`, which every energy
  check and `CombatSpecial.drain` use; the cache's 500/400/250 are tenths of a percent; the Dragon
  hasta's Unleash spends all energy, which isn't its cost, so it isn't capped), Thrall
  Damage (`magic:thrall-max-hit`, asked on each thrall attack), Superior Tracking
  (`slayer:superior-spawn`; this server reads its text, which names no unlock, as working without
  Bigger and Badder, but never once superiors are toggled off), Slay 'n' Pay (`slayer:task-reward`'s multiplier,
  Mortimer's too), the god-armour four, and the sets Fast Metabolism (each Hitpoints regen heals
  four times as much, through `stats:hitpoints-regen`) and Knife's Edge (every style's max hit, in
  permille so it stays exact). The god-armour four need four worn items of their god, counted as
  the God Wars Dungeon counts protection (`godwars:god-items`, so a godsword counts): Bandosian
  Might adds its number to the melee max hit per tick of the weapon's attack speed, Zamorakian
  Sight raises magic accuracy, Armadylean Decree raises enchanted bolt chances
  (`combat:bolt-effect-chance`, after the Kandarin diary and the Armadyl crossbow's special), and
  Saradominist Defence adds to every style's max hit for 6 ticks after combat damage from an NPC
  or player lands (poison isn't a hit, so it never counts; nor does a boss's scripted damage that
  skips the combat hit). Max hit bonuses add before Knife's Edge multiplies. The god-armour count
  is God Wars' protection count (the Wiki's tables, so god books, symbols and blessings count too);
  magic specials with a fixed max hit skip both max hit
  bonuses, as they skip every magic max hit modifier.
- **Gathering effects** (`league/FragmentGathering.LeagueMode.js`, data `gatheringEffects`): the
  harvesting fragments, Message In A Bottle, Greedy Gatherer and Personal Banker, through the
  skills' own events (Tempoross and aerial fishing by `league:minigame-gather`;
  harpoonfish never leave the cove, so they are not banked). Chef's Catch cooks a caught fish (`cooking:cooked`), Molten Miner smelts an
  ore into the bar whose main ore it is (`smithing:bar-for-ore`; coal makes nothing) and Slash &
  Burn burns a log (`firemaking:log-xp`), each with that skill's XP whatever its level. Greedy
  Gatherer brings two or three of each Mining, Woodcutting, Fishing and Farming resource with the
  XP of each, and Personal Banker banks them at 50% or always (then a full inventory gathers on).
  They compose on one resource: the fragment's change to every piece, the extras, then the bank or
  the inventory; extras go to an open container (a fish barrel, a log basket) first and fall to the
  floor when nothing has room (ours). What a container took of the resource itself stays as it was
  gathered (the containers hear `storage:gather` first), and a changed item the bank has no room
  for is banked as gathered, without the change's XP. Farming's extras never take the room the pick
  itself needs; a Fishing Trawler trip is no catch for Catch Of The Day. Farming's harvest (`farming:pick`, now with the pick's `experience` and
  a `stored` count) is noted and maybe doubled by Certified Farmer; Seedy Business keeps a seed
  (`farming:plant-rules`); Rock Solid keeps iron, sandstone and granite standing
  (`mining:deplete-rock`); Homewrecker makes Woodcutting's bird nests 2-4 times likelier and banks
  them (`woodcutting:nest-chance`, `woodcutting:nest-drop`); Message In A Bottle multiplies the
  clue nests, geodes and bottles (`treasure-trails:vessel-chance`); Catch Of The Day rolls
  NpcDrops' rare drop table once (`npc-drops:roll-table`) on a 1-in-N catch; Chinchonkers adds
  Hunter XP for a chinchompa and two of them at level 3 (`hunter:rewards`). The banked nest and
  rare catch messages are this server's.

- **Production effects** (`league/FragmentProduction.LeagueMode.js`, data `productionEffects`):
  the production fragments, The Alchemist, The Craftsman and Unchained Talent. The two
  all-at-once sets answer `skills:actions-per-cycle` with the inventory (28) for the Wiki's
  activities only (The Alchemist: cooking, jugs of wine, cleaning, mixing; The Craftsman: smelting, smithing,
  cannonballs, leather, glass, uncut gems, pottery, battlestaves, spinning, fletching logs (bows
  and shields) and bolt tips). Unchained Talent keeps the non-combat skills 8 over their level, checked every tick
  (`league:fragment-tick` from the fragment task), and takes the boost off with the set; Sailing,
  which the league predates, is left out (ours). The fragments hear `skills:produced`, which now
  carries the loop's `kind` (and `materials` for leather and jewellery): Smithing Double (an anvil's
  product again with its XP, falling when the inventory is full), Imcando's Apprentice (gemmed
  jewellery again with its XP, only with room), Dragon On A Bit (dragonhide armour's leather back
  to the bank), Dine & Dash (another cooked food to the bank, no XP, never untradeable food or in an
  instance), Profletchional and Just Druid! (more XP for logs and stringing, and for cleaning),
  Pro Tips (more bolt tips a gem, rounded down: ours). Mixologist answers `herblore:mix` (a potion
  from an unfinished one with four doses; its secondary kept at the Wiki's 20/50/100%), Rooty Tooty
  2x Runeys `runecrafting:success` (each rune its chance of another, Guardians of the Rift's altars
  too), Plank Stretcher `construction:materials` (a build's planks kept: hotspots, staircases and
  the workbench's flatpacks, through House's `useMaterials`), Enchanted Jeweler
  `magic:enchant-pieces` (jewellery only, not a quest's enchanted rod or sickle),
  Rumple-Bow-String `magic:spell-batch` (Spin Flax) and Alchemaniac `magic:alchemy-policy` (High
  Alchemy only, by the policy's new `high`). Rune Escape zeroes the Ourania Altar's mind weight at level 1, body too at 2, and
  the four elemental weights at 3 (`runecrafting:ourania-weights`), the rest keeping their odds against each
  other (ours; the Wiki only says those runes are no longer received).

- **Fragment effects elsewhere:** Seedy Business also keeps a seed sown in a plant pot
  (`farming:sow-pot`), Hot On The Trail hears pyre logs alight at Mort'ton
  (`shades-of-mortton:burning`), Mother's Magic Fossils stops a sulliuscep's mushrooms
  (`woodcutting:sulliuscep-mushroom`) and Deeper Pockets adds its line after the rogue outfit's.
- **Skilling effects** (`league/FragmentSkilling.LeagueMode.js`, data `skillingEffects`): the
  skilling fragments and Clued In. Praying Respects buries and scatters the remains a kill drops
  through Prayer's own `prayer:bury` (which now scatters demonic ashes too) at 50/100/200% of their
  XP, and takes them off the drop (`npc-drops:roll`; NPC drops only: ours), leaving remains above
  the player's Prayer level and the long and curved bones kept for Construction (ours). Smooth Criminal raises
  Thieving's own pickpocket chance by its percent, stacking as the gloves of silence do, and from
  level 2 stuns without the damage (`chanceBonus` and `painless` on `thieving:pickpocket-target`).
  Deeper Pockets doubles the loot through `thieving:loot`'s new `multiplier`, which Thieving's
  own handover multiplies with the rogue outfit's (a pouch's coins come directly; a clue never twice). Hot On The Trail gives
  the Wiki's tier of scroll box for the log lit (`firemaking:success`, and `league:log-burnt` for
  Slash & Burn's logs; Woodsman's and Infernal Gathering's burnt logs send it for the Burn tasks only) while the clue capacity allows another (`treasure-trails:can-receive`); logs
  the league predates give none (ours), and Wintertodt's bruma roots and kindling, fed to its
  brazier rather than lit, never do here. Golden Brick Road puts its coins beside a mark of grace
  (`agility:mark`). Grave Robber raises a coffin's hallowed marks, the Grand Hallowed Coffin's too
  (ours), through the minigames' `minigame:points` (tier passives, below); a part mark is that chance of a whole one. Clued In makes each clue scroll an NPC drops
  at least 1 in 30/25/15 (`npc-drops:tertiary-chance`). The scroll box message is this server's.

- **Minigame effects** (`league/FragmentMinigames.LeagueMode.js`, data `minigameEffects`):
  Barbarian Pest Wars (Pest Control's commendation points, Soul Wars' zeal tokens and Barbarian
  Assault's honour points), Rogues'
  Chompy Farm (the Tithe Farm's points; a chompy kill counted 2-4 times on the ogre bow's count)
  and Mother's Magic Fossils (the Mage Training Arena's pizazz points earned in its rooms; the
  Motherlode Mine's golden nuggets and Fossil Island's unidentified fossils, from drift nets and
  the Volcanic Mine, likelier) pay x2/x3/x4, through the
  minigames' `minigame:points` (tier passives, below) and new `minigame:chance`, and the quest's
  `big-chompy-bird-hunting:kill-credit`. Rogues' Chompy Farm also raises the Rogues' Den maze safe's chance by 10/20/40% of itself (ours: the safe's roll is Mod Ash's slip chance, scaled).
- **The Sage's items** (`league/FragmentSage.LeagueMode.js`, data `sageEffects`): Endless
  Knowledge, Last Recall and Trailblazer give the item their set struct names (param 1471: the
  Arcane grimoire, the Crystal of memories, which this cache calls Crystal of Echoes, and the
  Portable waystone), handed over when the set becomes active (`league:fragments-changed`, from the
  fragments screen, and at login) to a character holding none (in the inventory, worn, banked
  rather than a placeholder, in its grave or at Death's Office), into the inventory, else the bank,
  else the floor; the Wiki has the Sage give it (ours). As with the grimoire's own unit (Leagues polish), holding it is
  the token, so it keeps working when the set comes off. The crystal's Teleport-back returns to
  where the character's last teleport began, from the core's new `teleport:landed` (`from`,
  `fromInstance`), unless that was in an instance, Fossil Island's underwater area, Entrana, the
  rune essence mine, Pyramid Plunder, the Agility Pyramid's upper floors, Mogre Camp or Crash
  Island's dungeon (the Wiki's exclusions
  this server has; boxes ours), up to Wilderness level 20 (ours); Check-memories says whether one
  is kept, and Save-memory that it keeps itself. Every teleport counts, the crystal's own too, so a
  second Teleport-back returns to where the first was used. Home teleports, fairy rings, spirit
  trees and Wilderness obelisks move the player themselves and send the same event. The waystone's Teleport lists the league's twelve
  waystones in pages, not past Wilderness level 20, Canifis needing Priest in Peril and Prifddinas
  Song of the Elves.
- **Waystones** (`league/Waystones.LeagueMode.js`): the twelve stand at the Wiki's pins (Waystone
  (Shattered Relics League)) as the cache's multilocs 43068-43079 (varbits 13509-13520). Activate
  turns one on for the character; its Teleport offers the other activated ones. The portable
  waystone reaches all twelve. Arriving beside a stone (south where it is free), the two messages and
  requiring activation at both ends are this server's.

- **Slot passives:** this league has no relic tiers; its tiers are the fragment slots (Wiki
  /Shattered_Relics_League, Tiers), so `Fragments.LeagueMode` answers `league:highest-tier` with
  the open slots and leagues.json league 3 uses the usual tier passives: XP 8x / 12x / 16x at the
  third / fifth / seventh slot, run energy and scroll boxes from the second, boosted drops 2x at
  the fourth and 3x at the sixth (league 3's rows of league-boosted-drops.json). The doubled
  Kourend favour (favour is gone) and repeatable Slayer task choice are not done.
- **Unlocks (733):** skills, bosses and quest packs bought with renown, at the cache's prices for
  skills and bosses. Quest packs have no price in the cache: each pack's varbit holds its price
  now, from the Wiki's Initial Cost less the prerequisite packs already unlocked, and 0 once
  unlocked. Buying a pack unlocks its prerequisites. Defence, Fishing and Thieving start unlocked.
  Nex can be bought only once every God Wars general is unlocked. Unlocking Herblore also
  completes Druidic Ritual, as a pack completes its quests, if it isn't complete, and sets the
  skill's experience to 174 (level 3) when it has less (Wiki /Unlocks footnote; data
  `skills.unlockQuests`).
- **Quest packs:** bought only in a bank (the launch news: "you can only auto-complete quests while
  in a Bank"; the same check as the fragments', `NearBank.LeagueMode.js`, before any renown is
  spent; the message is the news's wording). Buying one completes the quests the Wiki's /Unlocks
  table lists for it (main and additional quests) and for its prerequisite packs, each through its
  own `quest.complete` (quest points, final rewards, the message, `quest:completed`), prerequisites
  first. The Wiki: "Auto-completing quests will not grant the experience", so `complete(player, {
  experience: false, scroll: false })`: no XP lands while they complete, a reward's later XP prompt
  is held back (The Fremennik Isles reads the option), and the rewards that are XP in an item (the
  lamps and Tomes of Experience in `experienceItems`, found by completing every pack) are taken
  back. The quest runtime saves which quests were completed so (`quest.experienceWithheld`, the
  attribute `quest.experience-withheld`), and their post-quest XP claims pay nothing: Ellen's
  training (Dragon Slayer II), Daero's (Monkey Madness I; the Wiki: "No post-quest XP from Daero"),
  Lydia's lamps (A Kingdom Divided), Veos's lamp (X Marks the Spot) and Ivan's tome (Sins of the
  Father). There is no jingle or scroll per quest, so the unlocks screen stays open. Each quest
  runs against an empty inventory; the character's own comes back, and the rewards go into it,
  then the bank (counting what the bank really takes: a full bank or a capped stack takes less),
  and what neither takes is dropped at the character's feet, as a quest reward past a full
  inventory is (`forceAdd`). The other final rewards stay (Plague City's Ardougne teleport scroll,
  Monkey Madness II's royal seed pod, Roving Elves' crystal bow, Drakan's medallion). A quest that
  fails to complete is logged and the rest go on. Recipe for Disaster's rescues the packs list
  (Wiki /Unlocks: "Completes part of Recipe for Disaster": Gnome II, Dorgeshuun, Pirate II,
  Legends) complete through that quest (`recipe-for-disaster:complete-rescue`): the rescue's flag,
  its quest list entry and its quest point, without the rescue's own XP; Recipe for Disaster
  itself stays incomplete. Demonic Pacts' area lists (`league:complete-quests`) complete their
  rescues the same way; their "Another Cook's Quest" is no rescue and is skipped. The Frozen Door
  and Enter the Abyss are registered miniquests, so Desert II and Temple Knight II complete them;
  Architectural Alliance, which this server doesn't have, is skipped. Camelot II also does the
  eight Knight Waves and Troll III lights every fire pit (data `event`, sent again at login for a
  held pack); Kourend favour isn't given.
- **The Sage (NPC 11232):** a world running Shattered Relics spawns it at Catherby (2774, 3433,
  the Wiki's map; the main world's spawns don't have it). Talk-to plays its transcript. Its "Do I
  have any League items to collect?" (the transcript's two conditions and its "You receive an item
  from the Sage." action) and Collect-items hand over what the unlocked packs let a character
  claim (Wiki /Unlocks): Gnome I the Karamjan monkey greegree and the M'speak amulet, Elf I Iban's staff, Elf II a new
  crystal bow or shield (a menu), Morytania II Drakan's medallion, Fairy I magic secateurs and a
  Dramen staff, Heroes ice gloves. Only what the character owns none of, carried, worn or banked
  (a bank placeholder doesn't count): a lost one can be collected again, as the transcript's "I'll
  be here if you ever do" has it, and one a quest's own reward already gave (Drakan's medallion,
  Roving Elves' crystal bow or shield) isn't given twice. Collecting again after alching or
  selling one works too (Iban's staff alchs for 25,500); live's rule there isn't recorded.
  Check-pets and the transcript's "League Intro cutscene replays." do nothing.
- **Intro cutscene (734):** not built, because the cache can't drive it. 734 is a layer of static
  models (43335, five of 43342, 43334), an empty text, a rectangle and a Mute / Unmute Music
  toggle (scripts 5836-5838, which only set game option 7 and swap the two buttons). No script
  animates or moves the models except 5835, which nothing in the cache calls and which only places
  734:12 and turns 734:5 once; no script reads `league_3_has_seen_cutscene` (varbit 13488). The
  sequence (the River of Souls, the Sage's lines, model animations and camera) was the server's,
  and no recording of it exists, so playing it would mean inventing it.
- **Locks:** a locked skill gives no XP, and a locked boss can't be attacked, by the player or its
  thrall (its NPC names are in the data, raids by their final boss). Kraken's Disturb and Vorkath's
  Poke ask `league:boss-locked` before waking them. So do Wintertodt's doors, Tempoross' rope
  ladder, the Gauntlet's entrance and Zulrah's boat, which refuse the way in (refusing entry is
  ours; the Wiki says the content is locked). The Wiki gives no message for either lock; the boss
  one is this server's, said once per boss every few seconds.
- **Raid locks:** the Chambers of Xeric's entrance and the Theatre of Blood's (party and entry
  mode) ask `league:boss-locked` too, and refuse the way in before any warning (refusing entry is
  ours).

Not yet: the ranged weapons' own charges, which
no hook reports. Fishing has no clue bottles of
its own, so Message In A Bottle reaches only Hunter's aerial fishing and drift nets for bottles.
A listed fragment can also be dragged onto a slot (no recording; the cache's drag scripts):
each fragment's icon gets DEPTH1, a slot's fragment (735:36) and its frame (735:35) DRAGTARGET,
and the drop puts it in that open slot, taking off a fragment already there (an inference).
The Display Fragments toggle (varbit 12383) is the client's own. The intro cutscene (734) has no recording
or client driver, so it isn't played. The Sage's Check-pets remains unimplemented.
A quest the character had started keeps its quest items when a pack completes it.


## Relics

`Relics.LeagueMode.js`, data `plugins/modes/data/league-relics.json`: eight tiers a league,
each with a point cost, a passive and three relics (Wiki); a tier's pick is permanent. A
character's picks live in `league:relics` (tier index -> slot 1-3).

A league character keeps its league's relic items on every death, beyond the kept count, in every
form of the same name (rsprox 1161, 1156, 1749), so no grave holds one for the Tutor to duplicate.
The rune pouch Trailblazer Reloaded hands out keeps its own death rule.

On this cache (rev 241, as the Leagues VI recordings 237/01098, 01102, 01104 show) the unlock is
`confirm_button` 655:51 (rev 227's confirm_text 50 has no op now), the open adds IF_SCRIPT_TRIGGER
(bit 23) on `toggles` 655:38 (the relic effect toggles), script 3193 takes rev 237's components
and, after the two structs, the relic's description and the tier's passive text, and 3181's
tooltip is 655:53.

- **The catalog.** The cache's relic interface (655) reads the league struct's tier enum (param
  870), tier structs (877 cost, 878 relic enum, 2045 passive struct) and relic structs (879 name,
  880 description, 885 tier, 1855 has-item), but the cache only carries the current league's.
  The server sends a league's own as `structOverrides` / `enumOverrides` datasets through the
  content payload above (`GamemodeContentStore` and the cs2 `struct_param` / `enum` ops read them
  before the cache) at login and before the interface opens. Ids start at 200000 + league type
  x 1000. A relic's icons (params 881-884, 1853, 1854) are its league's own sprites, which this
  cache still names (`league_5_relics`, `_tli`, `_off`, `_large`, `_medium`, `_medium_off`, each with
  27 frames `,0`-`,26`): the data gives the league's sprite name and each relic's index, the one its
  struct in the league's own cache (OpenRS2 1642, 2023) gives all six params. Demonic Pacts
  (`"6": { "fromCache": true }`) is read from the cache instead: its tiers, costs, passives and
  relics come from struct 6436's enums, the relic keys are their names slugged, and a relic's
  item is its struct's param 2049 (param 1855 says it has one); such a relic unlocks only in a
  bank or near the Leagues Tutor ("You must be within a bank or near the Leagues Tutor to unlock
  this as it gives you items.", 237/01102), then the captured line and a "You receive ..." box.
  In a bank is the bank open, or a bank loc or banker within 4 tiles (`league:near-bank`; ours:
  live unlocked 3 tiles from the Colosseum's tables but refused 2 from Nemus Retreat's Bank
  buffalo, 237/01098, so live's bank is an area the server has no data for).
- **The flow, as captured.** The side panel's View Relics (656:44) opens 655 as the main modal
  with `if_setevents` on its slots (655:22, 0-23) and menu (655:6, 10-20). A slot click sets
  `league_relic_last_viewed` (10048) to the raw slot and runs the client's redraw scripts 3193
  (the panel's components, the relic's state, the relic struct, the tier's passive struct) and
  3181. The state is what the client's buttons and toggles read: 1 the character's own relic
  (237/01104; it also unlocks the relic's effect toggles, which refuse with "You need to have that
  relic unlocked in order to toggle its effects." otherwise), 4 another relic of a chosen tier
  (Reloaded's extra pick aside), 0 a tier the points don't reach, 2 one to choose, 5 another
  relic of a chosen tier that Reloaded's unused extra pick may take (rec 1135). Client script 3189
  numbers the slots with one counter over every tier's relics, so Demonic Pacts' two-relic tier 7
  makes tier 8 slots 20-22 (rec 1135: slot 19 is Reloaded, struct 1127; slot 22 Flask of Fervour,
  struct 6454). Reloaded (rec 1135): its unlock sends "You can now pick another relic below tier
  seven!" after the congratulations and sets `league_relic_repick_0`-`5` (17562-17567) to 1; the
  extra pick sets its tier's `league_relic_selection_other_N` (17554-17561, which client script
  3697 reads) to the slot, with the usual congratulations and nothing more, and clears the repick
  varbits. Login sends both again.
  Known issue: on this web client the relic information panel stays blank after those two
  scripts (`extra_info` 655:27 remains hidden, for data-driven and cache-native leagues alike;
  every component id was re-checked against the rev 241 gamevals and the scripts run without a
  cs2 error), so the pick is only reachable through `::relic` until the client's cs2 side is
  fixed. Confirm (655:50) unlocks the viewed relic: its tier's selection varbit
  (10049-10053, 11696, 17301, 17302) = the slot, animation 8524, the league's unlock graphic
  (struct param 1021: 2603 Trailblazer Reloaded, 3044 Raging Echoes) at height 92, the modal
  closed, sounds 4215/4211/4213/4212 at 8/44/80/104. Points crossing a tier's cost show "New
  Relic Available!" / "You've gained enough points to unlock a tier N Relic!" with jingle 281, in
  the orange the capture shows on a Raging Echoes world (the task popup, by contrast, uses the
  league's colour). Slot and confirm clicks count only after View Relics opened the interface.
- **Twisted and Trailblazer (2020) tier order.** The relic screen and the server require one choice in each
  earlier tier, even if a player has enough points for several tiers. Existing picks remain
  permanent. A returning player who skipped a tier can fill the earliest gap.
- **The checks.** A league character, a real slot, no pick in that tier, the tier's points, a
  bank open when the Wiki says the relic must be unlocked in one (`requiresBank`: every
  Trailblazer Reloaded item relic; Raging Echoes' Clue Compass, Bank Heist and Fairy's Flight,
  while its tier-1 tools are handed out anywhere, as the Leagues V tutorial's Animal Wrangler
  unlock in osrs-captures 227/00196 shows; the modal replaces the bank as the main interface, so
  what was open when View Relics was clicked counts), and room for every item in the inventory
  or a bank tab, so a permanent pick is never saved without its items; the room check is
  item-aware (a stackable item joins its inventory stack, an item already banked joins its bank
  stack and needs no slot, a new bank stack takes one slot of the player's bank space, which
  every tab shares, and a slot one item takes is not counted for the next), and each item
  goes where that check placed it: the inventory if it fits, else the bank tab holding it, else
  its tab or any tab with room. Refusals are game messages of ours. Items no longer in this cache (the Trailblazer tools, the crystal of
  memories) are not granted; the data says so.
- **Effects** are other plugins' business: they ask `league:has-relic { player, relic }`, true
  only when the character's league has that relic and chose it. The tier passives are
  LeagueMode's (`league:highest-tier`), under Tier passives below. The relics this
  plugin implements itself are units `leaguerelics/<Relic>.LeagueRelics.js`, gated by
  `Common.effectActive(player, effect)`: the effect's `league` (a type, or several for a relic
  both leagues have) and its `key` (or an alias: the catalog's `last-stand-preview` and
  `treasure-seeker-preview` stand in for relics the Wiki lists once; #1324 pads those tiers).
- **The catalog's padding.** The Wiki gives Trailblazer Reloaded's tiers 2 and 3 and Raging
  Echoes' tier 6 two relics each; the catalog fills the third slot (`crystal-of-memories`,
  `treasure-seeker-preview`, `last-stand-preview`). The previews get the real relic's effect.

### Demonic Pacts' relics

Each unit's head gives its hooks and what it leaves out; the relic toggles (655:38's script
triggers) are `Toggles.LeagueRelics.js`, over the cache's `league_relic_effect_toggle` rows and
varp `league_relic_effect_toggle_1` with the recorded "Relic - ..." lines (237/01104).

| Tier | Relic | State |
| --- | --- | --- |
| 1 | Endless Harvest | done (Trailblazer Reloaded's unit; banking by toggle, resources never deplete) |
| 1 | Barbarian Gathering | partial: second chance, Strength/Agility XP, bare hands that fish without bait (`fishing:tool`) and chop and mine as the crystal axe and pickaxe (`woodcutting:tool`, `mining:tool`); the Knapsack's storage, a StorageItems container (3 kinds, 140 in all; Fill, Check, Open/Close, Dispose asking which kind, banked by the bank's Empty containers and Empty; Hotfoot's products go in: docs/storage-items.md). The Leagues Tutor's Collect-items gives back a lost Knapsack, and a closed one counts as owned (`storage:owned`). No recording has the Knapsack, so its lines are ours |
| 1 | Abundance | done: the +10 is a visible, permanent boost of every non-combat skill's current level with the resting level raised to match, as the Defence pact's (233/246 Leagues VI recordings: base + 10, Slayer and Sailing too, combat skills unboosted, kept through level-ups) |
| 2 | Hotfoot | partial: cooked fish, smelted ore, running XP in the boots (10 + floor(Agility x 2/3) every 10 ticks of 2-tile moves, Wiki: Searing boots), laps counted twice with +25% XP, no failures, a 33% mark chance on the nine rooftop courses (`agility:mark-chance`; the mark cooldown still runs), a picked-up course mark or Colossal Wyrm termites finishing the lap with 10,000 coins (`agility:mark-taken`, `agility:course-find-taken`), Prifddinas's portal shards tenfold and the Wyrm courses' termites twofold (`agility:course-item`; the portal's own shard and line, 237/01149, are new to the course), the Brimhaven arena's tickets and vouchers twofold (`minigame:points`) |
| 2 | Friendly Forager | partial: Raging Echoes' unit, plus Herblore at once and 100 of each herb (Wiki, 15 April 2026); the recorded lines, the Withdraw menu and the bank's Empty. The worn Withdraw-all and Withdraw-last are ours (no source); the herb sack's store is shared with a carried sack |
| 2 | Woodsman | partial: Fletching batches, log burning, Hunter catches, impling loot doubled and noted (`hunter:impling-loot`), double rumour XP and sack loot rolls (`hunter:rumour-reward`, `hunter:sack-rolls`), whistles that keep their charges (`quetzals:whistle-charge`); each harvested trap and each moth caught bare-handed also finds one seed (butterflies and netted catches too: ours, unrecorded), "You find an extra <seed> while hunting!", weighted by `trapSeeds`: 911 seeds counted off a holder's chatbox on stream (Faux; 574 red chinchompas, 325 moths, 12 pyre foxes), herb seeds 90.7%, tree 4.4%, fruit tree 4.9%, chinchompas and moths alike; never seen but weighing 1 each, as rare as the Yew and Mahogany seen once (none in 911 puts each under about 0.3%): the Magic seed, on the Wiki's linked tree seed list, and, ours by analogy with seeds seen, Teak, Pineapple and Palm; left out (ours): Redwood, Celastrus, Spirit, Hespori and the Sailing hardwoods, patch types no seen seed comes from; the seed and banked lines come when the catch is collected, before "You dismantle the trap." (`hunter:rewards` `lines`, none on a refused Check); with banking on, a trap's banked loot says "You bank the <item> you would have gained, giving you a total of <n>." (one line per item, as the chinchompas show; live's pyre fox prints two Fox fur lines of +1 where we print one of +2) and a catch counts twice for hunt tasks, as Catch 500 Chinchompas completing at 500 banked red chinchompas shows (that task also counts red and black chinchompas: the Wiki's grey-only generator row is overridden in `league-task-triggers.json`, black ours); no Leagues VI recording has a Woodsman holder (every trapper in them chose Friendly Forager) |
| 3 | Bank Heist | done: the briefcase's region menus as Evil Eye's (the Wiki's Demonic Pacts map pins by region, plus three underground banks; Misthalin's left out; Zanaris under Varlamore, ours), its own cast (bank_heist01, map_anim leagues_6_bank_heist, the move 4 ticks on; other players' casts in rsprox.net 1104); not recorded: the region title's wording, the order within a region, the caster's synths |
| 3 | Evil Eye | done: the Wiki's 60 bosses and raids by area, each on live's recorded landing where one is recorded, else the entrance tile the server's own data gives (`league-evil-eye.json`), with the eye's recorded cast (evil_eye_cast01, leagues_6_evil_eye, synths 11467 and 11466, the move 4 ticks on, varp league_default_teleport_last_destination; 237/04057, rsprox.net 1098-1162 and 4190) and live's menus (interface 187 "Select a region", locked areas struck through, "Evil Eye teleports - <region>" with Back; live's labels for the five recorded areas; Inferno and TzHaar-Ket-Rak struck through until the Fight Caves are completed, Amoxliatl until The Heart of Darkness is; Doom of Mokhaiotl until The Final Dawn is, Wiki) |
| 3 | Map of Alacrity | all 141 rows of the Wiki map (`league-map-of-alacrity.json`): 135 with an `agility-shortcuts.json` entry and 6 without one, landing on open floor at the Wiki's pin or the shortcut's end by it, with a `note` where the pin does not settle the side; no Agility level to teleport (Wiki: the shortcut keeps its own), the Wiki's "to use the teleport" quest notes, interface 187's menus as Evil Eye's; its own cast (hotfoot_grace_teleport, leagues_6_hotfoot; inferred, unrecorded) |
| 4 | Transmute | done: Alchemic Divergence and Convergence (218:199, 218:200) move up to 10 of an item a tier along the cache's `transmutation` table, 10 Magic XP each, no level or runes, every 5 ticks, a stack cast on again while its slot holds it, noted stays noted, to the bank by toggle, loose items in place, the first 10 by slot, never needing a free slot (237/01102, 01106, 238/04211: 01106 converts 10 of 13 held with 6 free; launch day's refusal of more than 10 held was fixed on 16 April 2026); the alchemy spell while toggled off; the ledger's endless nature runes and its scroll for an item used on it; not Divergence on a top tier (unrecorded), the ledger's Read (nothing says what it shows), or which skilling pauses the casts |
| 4 | Conniving Clues | done |
| 4 | Butler's Bell | done but for the bell's Check (its line is in no source): Ring summons the Demon butler beside its owner (not in an instance; in view, he asks to be spoken to), one job of the cache's butlers_bell_actions at its rate a minute or half that processed, rolled on the Wiki's weighted tables, reckoned from the clock (offline too), 10 XP a processed item in the row's skill; Talk-to and Collect as the Wiki transcript, the collection shown on 954. Ours, unsourced: the job menu (the cache's nouns), where he stands and when he leaves, the collection banked, and the stop at the change's collection (his work stops until a new job is assigned — nothing accrues while the player is away or re-talks, offline too; a request left half-done leaves the old job running, as live); the new-job flow itself (apology, collection, conversation ended; the player re-talks for the new job) is the live transcript's (`league-butlers-bell.json` `_ours`) |
| 5 | Nature's Accord | partial: noted yields, undying crops, kept seeds, the Fairy mushroom (its real fairy ring dials and spirit tree menu, as Fairy's Flight), Tree Gnome Village on unlock, no Farming level to plant, make a seedling or a scarecrow (`farming:level-rules`); the Tithe Farm too (Wiki: seeds saved 20% of the time, any seed at level 1 (also from the seed table), plants that cannot die, tenfold fruit and harvest XP: `tithe-farm:plant-rules`, `tithe-farm:pick`, `farming:level-rules` kind `tithe`); not the spirit tree count |
| 5 | Larcenist | partial: sure pickpockets, tenfold pouches and noted loot, repeats, stalls that stay stocked and guards that never catch you (`thieving:stall-watch`); a repeating pickpocket follows the NPC as it wanders (1104-1106: the player steps with it, no clicks, an attempt every 2 ticks until a click or the pouch limit); tenfold Varlamore house valuables (`house-robbery:loot`) |
| 5 | Soul Harvest | partial: shards from bones, ashes (our 0.8 x XP; the Wiki gives none), crops (`farming:harvested`, as well as the crop itself, one a 4 base XP: before Nature's Accord's tenfold, Wiki Notes) and health checks (`farming:check-health`), bound as pure essence, at the Ourania Altar and for combination runes too, and as dark essence fragments at Kourend's Blood Altar (`runecrafting:essence`), sacrificed at the Teomat's libation bowl (550 Prayer XP a 100, no wine: `LibationBowl.RalosRise.js`); not the minigame altars |
| 6 | Grimoire | done (every prayer as well) |
| 6 | Eternal Sustenance | done |
| 6 | Culling Spree | partial: the three-task choice, one a boss from the unlocked areas with Like a Boss, and a typed count of 5-200 (`slayer:task-offer`, a chatbox menu: no Leagues VI recording has a Culling Spree holder, and the cache's slayer_task_choice (236) is now Mortimer's, reading his rows), free perks, elite clues per superior, a 50% second superior (`slayer:superior-again`), the Slayer helmet (i)'s boosts and protection unworn (`slayer:helmet`); its facemask and nose peg protection also covers Nex's Smoke virus, Duke Sucellus's gas, the sulphur mine (clouds and mining) the Smoke Dungeon's smoke and the Blood Moon Rises' Wyrd screech; not the equipment screen's Slayer line, which reads the worn item |
| 7 | Flow State | done: a 2-tick pace for Fishing, Mining, Woodcutting, Cooking, Firemaking (lighting, campfire tending), bone offering, Fletching, Smithing (furnace, anvil, cannonballs: the Wiki's current list), Crafting, Farming (raking, harvesting), alchemy, Superheat Item, enchanting and transmutation (`skills:action-interval`), Wintertodt's root chopping and fletching and brazier lighting, Tempoross's harpooning, stealing valuables' searches, with a fletching knife's tick off after it (1 tick) |
| 7 | Reloaded | done (a pick from tiers 1 to 6) |
| 8 | Executioner | done: the execute (never Yama or the Gemstone Crab) and the axe's 6 tiles of reach for its owner, 8 on Longrange (`onCombatAttackDistance` over the profile's 5, 7 on Longrange: its `longRangeFightType`; Trailblazer Reloaded's stays 5 and 7); the Gauntlet takes it in (`gauntlet:starting-kit`) |
| 8 | Minion | partial: Blow summons the minion for 30 minutes with the recorded melee spawn and the client's buff timer (league_guardian_active, map_clock), Banish; it follows and fights its owner's NPC, or with none the NPC fighting its owner (never a player, Yama or the Gemstone Crab), every 3 ticks in the target's weakest style, attack roll 45,000, 3 to 10 +2 a unique Zamorak item fed to the whistle (up to five, the Wiki's list by id), each hit holding off the target's regeneration; a thrall's pursuit and reach (ours). Its look is the cache's debug_thrall_imp_melee / _ranged / _magic, transformed on a change of style: the models and bas live dresses league_guardian in (server-only columns). The whistle's Rules set league_guardian_aoe_disabled, _follow_disabled (honoured: it waits between fights), _pickup_items_disabled, _pickup_noted_disabled and league_guardian_pickup_value, saved and sent at login; Check says the time left (both unrecorded: lines ours). Auto-loot (Wiki): while the minion is out and Looting items is on, the owner's kill drops worth at least the threshold (Grand Exchange value of one) are taken from the floor through the ground pickup (a second looting bag stays, herbs and gems go to an open herb sack or gem bag when the noted setting is off; every pile that will not be noted, a fire feather say, is offered to the pickup hooks first so quest guards apply), noted by the noted setting, while the inventory has room, once every `npc-drops:generated` listener has run and the drops are placed (`npc-drops:placed`: a drop another plugin claims, or one that merged into a stack the player dropped earlier, is never looted; where and when are ours: no source says). Not the AoE (no source gives its reach), whose setting is stored for it; the Gauntlet takes it in (`gauntlet:starting-kit`) |
| 8 | Flask of Fervour | done: explosions 1, 3 and 5 ticks on with the recorded impacts (237/01158), each hit on an NPC with 1% of the owner's defence bonuses more for the pact that adds it to recoil and Thorns (the item's Wiki page; 237/01158: 59 without it, 71 with it; not on the reduced hits, and not on players, which no recording shows), 30% to players the area lets the owner fight, 10% to The Nightmare and Phosani's Nightmare (237/01156: 9 at base Prayer 92) and, on the word of the item's Wiki page and with the same figure (ours), to Skotizo, Vyrewatch Sentinels and the Chambers of Xeric Guardians, a quarter to the Alchemical Hydra while its shield holds, none to Yama, the Moons of Peril, the Fragment of Seren, tier 3 vampyres, the Great Olm (the relic's Wiki page; the item's says reduced) and the Nightmare's Sleepwalkers, Parasites and Husks, and what they take counts as the owner's damage for the kill; the buff bar's cooldown varp as the map_clock tick it ends on (the clock + 301 on Activate, each cut, at login), now that core sends map_clock every tick |

Barbarian Gathering uses the cache sequences for tool-free mining and woodcutting
(`13869 human_mining_demonic_pact` and `13870 human_woodcutting_demonic_pact`).
Tool-free fishing uses the standard barehand cast and loop (`6703` and `6704`),
which [RSProx 1149](https://rsprox.net/download/1149) shows for ordinary barehand fishing.
The [relic gallery](https://oldschool.runescape.wiki/w/Barbarian_Gathering_(Demonic_Pacts_League)#Gallery)
shows the three skills. Using these fishing sequences across tool-free methods and leaving
usable tools on their original animations are parity assumptions without a comparative capture.

### Not in this cache

No unit, and the data says so: the Guardian horn, the Sage's greaves and the Crystal of memories are copies of cache items
this cache has renamed (data/custom-items.json).

**Crystal of memories** (Trailblazer Reloaded's tier 3 passive, `CrystalOfMemories.LeagueRelics.js`, custom item 50006
over the Crystal of Echoes): every tier 3 relic grants it (the catalog's tier 2 padding slot too, so that pick is not
a dead one), and Reloaded's Sage (NPC 14144, Lumbridge courtyard, Wiki; `Sage.LeagueRelics.js` now serves both leagues'
data `sage`) gives it back once a tier 3 relic is held (the relics' `grants`; the Sage's own `items` is the Dramen staff only). Raging Echoes' Sage hands out the free Dramen staff too
(Wiki, Raging_Echoes_League, Player restrictions), and her transcript sells a max cape and hood for 2,277,000 coins at a total
level of 2,277 without Sailing. Teleport-back goes to where the character last teleported from
(`teleport:landed`, not from an instance nor a Shattered Relics `noRecall` place: Entrana, the essence mine, Pyramid Plunder...; inferred), with a cooldown of 6 minutes less 1 per 300 total levels (Wiki). No
recording of Trailblazer Reloaded exists; the options and lines are ours.

### Ruinous Powers (Trailblazer Reloaded)

`leaguerelics/RuinousPowers.LeagueRelics.js`: the Ruinous powers book's **Change Prayerbook** swaps
the prayer tab (varbit prayerbook 14826; every prayer goes off). The client draws the 24 prayers from
the cache; they are prayer ids 30-53 in `PrayerData` in the order of the book's children 9-32, lit as
bits of varbit 14827 (`PrayerHandler.sendRuinousMask`). Working: levels and drain effects (Wiki table).

**The numbers are Trailblazer Reloaded's, not the Wiki table's.** On 21 January 2026 ("Holy Moleys and the
Hooded Slayer Helm are Here!") the Ruinous Powers values were changed for Deadman: Annihilation, so the
table now states those; the Changes rows give the earlier ones, which are used here: Decimate/Annihilate/
Vaporise +25% attack (not 30%), Intensify +40% (not 50%), Rebuke recoil +50% (not 10%), no magic damage
bonus on Ancient Will and Trinitas (3%/2% are Deadman's), Dampen taking 10% more (rounded down) from the other
styles, and Glacies' Vow working on players. Inferred from "from X to Y" and "no longer"; no recording of
either mode.

The stat prayers (`PrayerHandler.ruinousBoost`, read by the accuracy and damage formulas: Ancient
Strength/Sight/Will +20%, Trinitas +15%, Decimate/Annihilate/Vaporise +25% attack and +27% strength/+4%
magic damage for Vaporise), Dampen Melee/Ranged/Magic as protection prayers (`PrayerHandler.isProtecting`,
with the other styles' +10%: `PrayerHandler.dampenWeakness`) and Intensify's +40% attack roll. A prayer-disable
(Sever, Nex, Vardorvis, ToA, Yama, ...) takes Dampen away and blocks it too: `PROTECTION_PRAYERS` now holds the
three Dampens, so every mechanic that reads it covers them (a plugin that reads `PROTECT_FROM_*` directly does
not). Also: Rejuvenation (x3 a Hitpoints regen, `stats:hitpoints-regen`; the Wiki describes a faster timer, the
total over time is the same only while it stays on; switching it on or off restarts the countdown and discards cached healing), Protect Item (one more item kept, `PlayerDeath.getAmountToKeep`, refused under a
red skull as the standard one is, and counted by the Items Kept on Death preview),
Ruinous Grace (at zero Prayer bonus, a Prayer point per 100 run energy units of the step's own cost, before stamina and the league's
free running: `movement:run-step`; the Wiki gives no rate, and says stamina potions are not taken into account;
the energy itself is never spent; Prayer bonus scales the cost with normal prayer-drain resistance, an inferred formula), Berserker (Preserve's stretch of the boost decay), Purge (33% of damage dealt,
from both players' Prayer), Vindication (Redemption's: `CombatFactory.handleRedemption` after the damage lands,
with its heal, graphic, sound and prayers off), Umbra's and Glacies' Vows (5% of the damage dealt off Defence/
Magic, to 85% of the base; Glacies' on players too; only one Ancient Vow at a time) and Cruor's Vow (a kill),
Metabolise (food's action delay 1 tick shorter after 15 seconds on, wall-clock time and not 25 ticks,
`PrayerHandler.metabolising`), Rebuke (recoil, ring of suffering and Vengeance +50%, `CombatFactory.rebuked`),
Fumus' Vow (a fifth of a non-venom poison's severity at once, only when the poison took or raised a lower one)
and Wrath (the Retribution plugin over a 5x5 area). The quick-prayer orb and setup do nothing while the book is
open (the quick prayers are the standard book's). All 24 activation sounds reuse their Wiki-named standard prayer sounds; Rigour and Augury use the existing server mappings. Dampen's damage increase preserves the original roll through capped hits and later shield reductions. No head icons for the book. No rsprox recording has the book.

### Trailblazer Reloaded's combat relics

These relics have their effects (`leaguerelics/*.LeagueRelics.js`, numbers in the data's
`effects`; the Wiki's, as no recording of Trailblazer Reloaded exists):

- **Superior Sorcerer** (tier 4): magic attacks every 2 ticks (the new `onAttackSpeed` hook, asked
  after the weapon's, spell's or special's own speed), magic accuracy x2.75 and +200 permille
  magic damage (the equipment-effect modifiers), a 90% roll a cast that keeps the runes (the
  existing `magic:rune-saving`, asked once the cast has checked the player has them, so they are
  required but not spent) or the staff's charge (`combat:consume-charge`, asked by the trident in
  core and by the Sanguinesti staff and Tumeken's shadow before a charge is spent), in multicombat
  a landed spell also hits up to five attackable targets within a tile of its target for 0 to 25%
  of its damage (fixed-damage hits that pay no XP, never splash themselves and are not scaled
  again by Berserker, since the hit they derive from already was), and the standard
  binds and Ancient ice spells always land unless the target is frozen or still freeze-immune.
- **Berserker** (tier 7): every hit is multiplied by 1 + 0.004 x missing hitpoints (floored), and a
  hit on an NPC at full health is forced accurate at its max.
- **Undying Retribution** (tier 8): when a death would go ahead (`onPlayerBeforeDeath`, after any
  other content kept the player alive) and three minutes have passed since it last fired:
  hitpoints and prayer to their max, poison, venom and the poison immunity cleared, the
  Retribution prayer's graphic 437 (ours), and a reflected hit of 0 to 2 x Prayer level on every
  attackable NPC within three tiles that is not attack-immune and that the area's policy lets
  the player fight (recoil-immune ones only if Nex, the Hespori, Vorkath or a Wilderness boss)
  and 0 to half the Prayer level on each player fighting them. The cooldown is
  a timestamp attribute (0 when ready), reset by a real death (the defeated hook, which every
  death reaches; the death hook stops at the first plugin that handles the death, as the raids
  do, so a death inside one would never have reset it). A plugin that already prevented the
  death on this hook is honoured; one attached after this plugin would see the relic fire first,
  since every before-death hook runs. A prevented death counts for nothing in a raid (Wiki: no
  raid death penalties): core never starts the death task, so the Chambers, Theatre, Tombs and
  Archive death handlers, which take points, count deaths, jail, ghost and check wipes, never run.
- **The Arcane grimoire** (`ArcaneGrimoire.LeagueRelics.js`), the item Superior Sorcerer, Raging
  Echoes' Grimoire and Grid Master's Grimoire perk grant: for a league or Grid Master character its
  cache options, from the inventory or worn, are Change Spellbook (a chat choice of the other
  three books), Previous Spellbook (back to the book the last change left; it toggles) and Check
  Previous (ours: "Your previous spellbook was the Ancient spellbook."). The swap is the altars'
  (`MagicSpellbook.changeSpellbook`:
  Lunar's 40 Defence, autocast cleared, the tab, "You have changed your magic spellbook."); this
  server's altars gate the books on nothing else, so neither does the grimoire where the
  Trailblazer Reloaded relics page says "providing players have unlocked them". The previous book
  is the attribute `league:grimoire-previous-spellbook`, remembered only when a swap went through.
  Holding the item is the only check (it is untradeable and only a relic grants it; a spawned one
  works for any league or Grid Master character). It also acts as a Book of the Dead for the
  resurrection spells, worn or carried (Wiki; core `ArceuusSpells`). Raging Echoes' Grimoire unlocks every prayer
  too (`prayer:unlocks-bypass`, Wiki, no rsprox); the prayer level still counts. It also opens the Arceuus, Ancient and Lunar
  books with no Tyss, Desert Treasure I or Lunar Diplomacy (`magic:spellbook-unlocked` { player, book, unlocked } from core `lockingQuest`;
  the Arceuus book through its existing query; rsprox 1764 tick 413 shows the swap to Arceuus on a fresh character, the other two are the
  Wiki's "regardless of quest"). Demonic Pacts' Grimoire keeps the cache proc for Arceuus only.
- **Archer's Embrace** (tier 4): ranged speed halved (`onAttackSpeed`: above 4 rounded down,
  below 3 rounded up, so 3, 4 and 5 all become 2 as the Wiki's notes say), ranged accuracy x2,
  on a landed ranged hit a 10% chance of an extra `PendingHit` at the same target with a roll of
  its own (no ammunition spent and no projectile shown for it, a second hitsplat: ours; the extra
  never fires another, and is an ordinary shot: it is rolled as if no special were armed, its
  accuracy and damage included, and a special armed after the original shot stays armed with its
  energy, `PendingHitConfig.ordinary`), 90% of each volley's
  shots kept (`ranged:ammo-saving`, so an Ava's device recovers its share of the rest, the
  Wiki's 98%), the same 90% for a ranged weapon's charge (`combat:consume-charge` while the
  player's combat method is ranged: the crystal bow, venator bow, blowpipe scales and
  chinchompas), and enchanted bolts' chance x2 (`combat:bolt-proc-chance`). The Bow of Faerdhinen's charge goes through the same
  question (it is a crystal weapon).
- **Brawler's Resolve** (tier 4): melee speed halved the same way, melee accuracy x1.5, every
  defence x1.5 (the melee defence modifier, whose effective level the ranged roll shares too, and
  the magic one), a landed melee hit has a 10% chance to deal double damage
  (`onCombatHitDamage`), 90% of a melee weapon's charges kept (scythe, crystal halberd,
  Arclight), and immunity to poison, venom and dragonfire (`combat:status-apply`). Stuns and
  freezes still take, as the Wiki says roots and stuns do. Not done: "icy breath" and the other
  NPC-specific statuses the Wiki does not name. Superior Sorcerer's charge saving now checks the
  attack is a magic one, since every charge weapon asks the same question.
- **Soul Stealer** (tier 7): the minimum hit rises to 10% of the max hit (the max as combat
  computes it for that hit, floored, applied to every accurate hit), and a landed hit has a 50%
  chance to restore hitpoints and prayer by 10% of its damage rounded up. The restore skips
  special attacks and launches that struck more than one target in the same cycle (a scythe
  whose three hits land on one target counts; an enchanted bolt's effect is part of its hit, so
  it counts; a venator bow's bounces make its first hit a multi-target launch here, where the
  Wiki lets the first hit heal).
- **Weapon Master** (tier 7): special attacks against NPCs are forced accurate
  (`onCombatHitRoll`) and every special's hit is floored at 20% of the max hit, every restore
  cycle gives 30% energy (`combat-special:regenerate`; the cycle stays the usual 30 seconds, 15
  with a lightbearer), and a player short of energy may still use a special (`combat-special:cost`
  "check": `allow`), whose drain then costs 25 hitpoints and no energy ("drain": `cost` 0). Ours:
  the sacrifice needs more than 25 hitpoints, so it cannot kill.
- **Executioner** (tier 8): the Sage's axe is a ranged weapon in core's table
  (`RangedData.SAGES_AXE`, a dart-interface thrown weapon with +0 bonuses; the cache has no
  spotanim of its own for it, so it flies as a rune thrown axe: ours), with the relic page's 5
  tiles of reach (7 on long range; the item page's 6/8 is the later Demonic Pacts version) from a
  weapon profile and never used up (a ranged ammo handler). Its requirement in item-gameplay.json
  is 0 (Wiki: no requirements). A ranged hit on an NPC under 20% of its hitpoints (after the hits
  already queued) deals the rest of them (`onCombatHitDamage`), for the relic's owner only. The
  Kraken's ranged reduction applies afterwards as to any hit. Demonic Pacts' owner reaches a tile
  further, 6 (`onCombatAttackDistance`, the effect's `reach`), as the shared profile stays 5.

### Raging Echoes' combat relics

- **Specialist** (tier 8): every special costs 20% (`combat-special:cost`), rolls accuracy
  x2 while a special is active (the three accuracy modifiers), a special that misses refunds 10%
  (`onPlayerDealtDamage`, one refund a failed accuracy roll of the special's own hits,
  `PendingHit.isSpecialAttack`: not a spell or an extra hit that misses while a special is armed),
  and any NPC kill restores 15% (`onNpcDeath`).
- **Last Stand** (tier 8; the catalog's tier 6 copy is an alias): a lethal hit from any source
  (`onPlayerBeforeDeath`) leaves the player at 1 hitpoint, boosts Attack, Strength, Defence,
  Ranged and Magic to 255 and opens a 16-tick window in which every lethal hit again leaves 1,
  food is refused (`onCanEat`) and any other heal is undone on the next tick (the Wiki forbids
  healing above 1 by any means and names no mechanism: ours). A tick task drains each boost 16 a
  tick down to base + 15; when the window closes the player is
  healed by the damage their hits did as they landed in it (`HitDamage.onApplied`: an impact
  cancelled before it lands counts nothing), capped at their max (ours: the Wiki shows a bar over the
  head and gives no formula; no bar here). Once every three minutes, reset by a real death, which says so the line before the death line (`player:death-announce`)
  (`league:last-stand-ready-at`). Not done: the Wiki's instant-kill exceptions (they are not
  hits here either), and the skills packet carries a boost as a byte, so the client's boost
  overlay for a 255 may read oddly while the level itself shows.

### Trailblazer Reloaded's gathering relics

- **Infernal Gathering** (Trailblazer Reloaded tier 5, `InfernalGathering.LeagueRelics.js`): the Trailblazer
  axe, pickaxe and harpoon (custom items 50003-50005 over the Echo tools, whose ids 25110, 25112 and 25114 were
  Trailblazer's: the cache renamed them), granted at a bank. Carried or wielded, the axe burns what it chops
  (Firemaking XP at any level, no fire), the pickaxe smelts what it mines (Smithing XP, no coal: Power Miner's
  `smeltBars`) and the harpoon cooks what it catches (Cooking XP); the axe's chop is a tick and the harpoon's roll two
  ticks quicker, the pickaxe's 2-tick roll is Mining's table row, and the wielded harpoon fishes at any spot.
  Toggle on any tool switches the burning, smelting and cooking (the line is ours); the tools' speed is theirs and stays. The harpoon's speed and cooking apply only when it is the tool in use (wielded, or matched at a harpoon spot). With Endless Harvest two sets of logs burn (the extra log pays Woodcutting XP too) and the
  doubled bars and cooked fish go to the bank with the Smithing or Cooking XP for both (Wiki; the cooking is by analogy). Their special attacks are
  the Echo tools' they copy (the Wiki says they inherit the crystal tools'); no recording of Trailblazer Reloaded exists.
  A lost tool comes back from the Sage (Collect-items gives the held relic's `grants`, #7429).
- **Endless Harvest** (tier 1): what Mining, Woodcutting and Fishing gather is doubled and banked
  (`storage:gather` with the skill: two go to the bank and the inventory gets nothing; an open
  container such as a coal bag keeps what it took and the rest goes to the bank; when the bank
  has no room the extra goes to the inventory if it fits), the extra pays the resource's XP again
  only when it was placed, and `storage:room` says the bank's room counts so a full inventory
  keeps gathering.
  Forestry bark, Volcanic Mine fragments and sulliusceps never pass through `storage:gather`, so
  the Wiki's exclusions hold by construction.
- **Trickster** (tier 1): pickpockets always land and the pouch limit is tripled
  (`thieving:pickpocket-target`), the loot is doubled and noted (`thieving:loot`; coins come as
  pouches, so a second pouch stands for the double: ours; a clue, and an item that neither
  stacks nor notes, once), the pickpocket repeats itself while neither the player nor the NPC
  has moved (`thieving:done`), Agility rolls and fire lighting succeed (`agility:roll`,
  `firemaking:light-roll`), Hunter catches never fail (`hunter:catch-chance`), box traps give
  double loot and XP (`hunter:rewards`, whose `catches` also makes the catch count twice toward
  Hunter tasks: rsprox 120's "Catch 50 Grey Chinchompas" rose by 2 a catch) and look for prey every 2 ticks instead of 3
  (`hunter:lure-interval`: the Wiki says "faster" and no more, so the number is ours), impling
  jars never break (`hunter:jar-kept`), and up to nine logs burn in one action
  (`firemaking:logs-per-action`, one fire, XP for each). It grants the Sage's greaves (see Corner Cutter). Not here: the barbarian firemaking hotfix. "Always succeed" covers what the Agility,
  Hunter, Thieving and Firemaking plugins roll themselves: Ape Atoll's stalls ask `thieving:stall-roll` (only the
  chance roll; the stall's level and inventory refusals stay); every other Thieving chance roll (blackjacking, H.A.M.
  trapdoor and cells, picklock and soul chests, locked, Ardougne Castle, Yanille dungeon and Port Sarim jail doors and
  the Chaos Druid Tower trap, Rogues' Den lobby safes, Fossil Island underwater searches, the Tombs of Amascut lobby
  sack, the Abyss eyes, player-owned house dungeon door picks, dairy cow cowbells, Dorgesh-Kaan's wire machine, Hallowed Sepulchre coffins, the Chambers of
  Xeric thieving chests, house robbery searches, Pyramid Plunder urns, doors, spear traps and chest swarms) asks `thieving:roll` (not the Rogues' Den maze
  safes or rolls inside quests); the Werewolf course goes through the
  Agility plugin's roll so it always succeeds; the Brimhaven Agility Arena's traps (darts, blades, spikes, pads)
  ask `agility:roll` too (`objectId` is -1 for pressure pads, which have no loc; below the trap's level it still always fails; the broken planks are not rolls);
  the Hallowed Sepulchre's Agility obstacles and the Chambers of Xeric tightrope (a level check) are not rolls here.

### Raging Echoes' gathering relics

The Echo pickaxe, axe and harpoon sit in Mining's, Woodcutting's and Fishing's own tool tables as
crystal tools with no requirement (the Echo pickaxe page: always a 2-tick cycle, quicker than
this server's crystal pickaxe, which rolls every 3 ticks with a 1 in 4 chance of 2), and their
Toggle option cycles the relic's modes (`league:<relic>-mode`, our messages). Each tool's own
effects need the tool carried or wielded (Wiki); a relic's other effects (Lumberjack's sure fires,
Animal Wrangler's Hunter and cooking ones) do not. Wielded, they have the dragon tools' special attacks
(Wiki): Rock Knocker, Lumber Up and Fishstabber, +3 to the skill for all the energy
([pickaxe](../../docs/dragon-pickaxe.md), [axe](../../docs/dragon-axe.md), [harpoon](../../docs/dragon-harpoon.md)).

- **Power Miner** (tier 1): a failed swing's second 50% chance (`mining:attempt`), ore straight
  to the bank (`storage:gather`), a rock that stands until its fourth ore
  (`mining:deplete-rock`; counted per rock for everyone who mines it: ours; an ore mining gloves
  save is on top of the four, so expert gloves make seven at most, as on the Wiki), and the toggles: ore smelted into
  the relic's bar (`smithing:bar-for-ore`, `smeltBars`: iron becomes steel, the other ingredients waived) with the Smithing XP whatever the
  level, and gems cut (`crafting:cut-gem`) with the Crafting XP. Coal, never a recipe's main
  ore, is banked as it is.
- **Lumberjack** (tier 1): a failed chop's second 50% chance (`woodcutting:attempt`), logs
  straight to the bank, the toggles (logs burnt for their Firemaking XP, the default, through
  `firemaking:log-xp`; or fletched into arrow shafts for the bank with the Fletching XP, through
  `fletching:shafts`, which answers arrow shafts only, so a teak or mahogany log is banked as
  it is), and fires that never fail to light (`firemaking:light-roll`). At the Wintertodt the
  fletching axe turns each bruma root into kindling as it is chopped (`wintertodt:root-chopped`),
  with the Fletching XP and no knife; the kindling stays in the inventory (ours: neither leaves the
  prison), a burning axe leaves the roots alone (ours, as the infernal axe does), and the second
  50% chance is not rolled for roots.
- **Animal Wrangler** (tier 1): the harpoon stands in for any fishing tool when none is held
  (`fishing:tool`; bait is still needed), catches come a tick sooner (`fishing:interval`), a
  failed catch's second 50% chance (`fishing:attempt`; it lands the best fish the player can
  catch at the spot: ours), fish straight to the bank (not
  karambwanji, which stay with the player as on live), half of them cooked on the way when the
  harpoon says so (`cooking:cooked`, the Cooking XP whatever the level; never the big shark,
  swordfish or bass), food that never burns (`cooking:burn`), and the box-trap, catch and jar
  effects Trickster has.
- **Corner Cutter** (tier 2): Agility rolls always succeed (`agility:roll`), a lap counts twice
  and its completion bonus pays 25% more (`agility:lap-reward`; the obstacles' own XP is not
  raised: ours), and a mark of grace spawns with 10,000 coins
  (`agility:mark`). Pyramid tops and crystal shards (`agility:course-item`), and Hallowed marks and
  Brimhaven vouchers (`minigame:points`; not the arena's tickets) come doubled. It and Trickster
  grant the Sage's greaves: while running in them, about every 10 ticks, Agility XP of 2/3 of the
  level in Trailblazer Reloaded, 0.66 of it in Raging Echoes and 10 + 2/3 of it on Grid Master. The run
  is watched from every login (the player login, which Grid Master characters get too; `league:login`
  is a league character's only) and from the relic's unlock.
- **Dodgy Deals** (tier 2): every pickpocket lands (`alwaysSucceeds` on
  `thieving:pickpocket-target`) and the pouch limit is tripled, the loot is noted and multiplied
  by the NPCs of the same name alive within 5 tiles of the player (the Wiki's 11x11; coins a pouch
  each: ours; a clue, and an item that neither stacks nor notes, once, as the Wiki says),
  pickpockets and stall thefts repeat themselves while neither the player nor the NPC has moved
  (`thieving:done`; chests have no repeat here either), and a stall never empties for the owner
  (`thieving:deplete-stall`; another player's theft still empties it for everyone, as on live).

### The production relics

- **Production Prodigy** (Trailblazer Reloaded tier 1): Crafting, Smithing, Herblore, Fletching
  and Cooking boosted by 12 (`skills:level-boost`; invisible, wherever those skills check their
  own level, Superheat Item included, so requirements and success charts both see it: the Wiki
  does not say which; the Blast Furnace's own Smithing check is not boosted), the
  Wiki's activities all at once with full XP (`skills:actions-per-cycle`: smelting, smithing,
  cannonballs; fletching logs (shafts, shields and unstrung bows), stringing, bolt tips (the
  group also cuts kebbit and antler bolts and wolfbone arrowtips: batched too, ours); cleaning herbs
  and mixing potions whose secondary does not stack; cooking; leather, jewellery, battlestaves,
  pottery, gems, glassblowing, spinning), and a 25% chance of the same product again, banked with
  its XP (`skills:produced`; only when the bank has room). "All at once" is up to 28 a cycle, the
  inventory's slots: ours. Molten glass, smelted at a furnace, is Crafting and not on either
  list. Jugs of wine are made all at once too (kind `wine`). The pheasant costume (kind
  `pheasant`) is not on the Wiki's list, so it is not batched, but the 25% extra product still
  applies. Guardians of the Rift's essence is not a Crafting loop here, so the Wiki's exclusion
  holds. Grid Master's own Production Prodigy (the cache reward, not Trailblazer Reloaded's)
  also makes headless arrows, regular arrows, bolts and gem-tipped bolts, darts and javelins,
  capped at 10 times the usual a cycle (kinds `arrows`, `bolts`, `tipped`, `darts`, `javelins`;
  `leagueBatch["5"]`, Grid Master's effect league); Trailblazer Reloaded's own batches no
  ammunition. A batched dart click reports one line with the total made ("You finish making 100
  darts."), while bolts keep one line per set.
- **Production Master** (Raging Echoes tier 5): the same list all at once, plus arrow shafts,
  headless arrows, arrows, bolts and gem-tipped bolts, and darts (10 times the usual a cycle,
  Wiki; darts and bolts by default fletch in one click, and that click makes 10 too; a batched
  dart click reports one line with the total made, while bolts keep one line per set), and amethyst
  (10 December 2024), jugs of wine, and pies and pizzas (kinds `wine`, `pie`). No boost and no
  extra product.
- **Friendly Forager** (Raging Echoes tier 2): the Forager's pouch, carried or worn, finds a
  grimy herb when the player mines, chops, fishes or hunts (their success events), at most once
  every 9 ticks, one the player could clean at Herblore level + 25 and of a kind the pouch holds
  fewer than 30 of (`herblore:herbs` lists them); a minigame's reward (the Fishing Trawler, the
  rumour sack) is not gathering. The herb's cleaning XP for each find is ours (the Wiki: "a small
  amount"); with every herb it could find full, it says so (spam) on the same cooldown. Check,
  Fill and Withdraw are the cache's options, on the pouch clicked, with the herb sack's recorded
  lines: Check lists the herbs in the herb sack's order (huasca last), Withdraw opens the "Withdraw
  Herb" menu (Empty Pouch, each herb with its count, Exit; a herb asks how many and comes out as
  notes), and the bank's Empty puts them all in the bank, unnoted and silently. With a herb sack
  carried (plain or silklined, open or closed; a silklined one first) the pouch shares its store
  (Wiki: it "functions as a silklined herb sack, and shares an inventory with it"): finds, Fill,
  Check and Withdraw use the sack's own `farming:stored` meta, and herbs the pouch found before
  a sack was carried move into it at the cap (100 in Demonic Pacts, 30 in Raging Echoes). A sack
  in the bank or none at all leaves them on the player (`league:forager-pouch`). A death that
  empties the sack empties the shared herbs too. In Herblore
  (`herblore:mix`), a secondary ingredient (any after the recipe's first, its primary, that is
  not a potion or a vial, so a haemostatic dressing's poultice is always used; and a
  super combat's or anti-venom+'s torstol potion (unf), Wiki, whose vial is kept with it) is
  kept 90% of the time, never crystal dust (Wiki), and a potion brewed from an unfinished one
  comes with 4 doses instead of 3, whatever the recipe calls its product (Compost potion(4) from
  supercompost; an upgrade of a dosed potion keeps its doses). Unfinished
  potions keep their herb. These Herblore perks need only the relic, not the pouch (ours: the
  Raging Echoes page does not tie them to it). Not here: the Menaphite remedy (no recipe in this
  server).

### The economy and farming relics

- **Fire Sale** (Trailblazer Reloaded tier 3): every shop with the standard shop interface that
  takes coins sells for nothing (`shop:buy-price`; the stock still limits what can be bought, so a
  shop with one left sells one a click), what it sells comes noted when the item has a note
  (`shop:delivery`) while the shop's Noted items toggle is on (below), and it buys nothing for coins
  (`shop:can-sell`). Tokkul and
  the other currencies are untouched (selling to a Tokkul shop works), as are costs outside shops
  (sawmills, servants). The Grand Exchange and the reward shops (Omnishop) are not this interface.
- **Golden God** (Raging Echoes tier 4): High and Low Level Alchemy need no runes and no Magic
  level, give 15% more coins (rounded down), keep the item 65% of the time (a kept item frees no
  slot, so a full inventory without coins refuses the cast rather than lose them), and cast again on what
  is left in the slot once each cast ends, until the stack is gone or moved (walking and attacking
  do not stop it; logging out does), with the usual XP and speed (`magic:alchemy-policy`). A cast
  another plugin has turned into something else (Mage Training Arena's coins, While Guthix Sleeps'
  explosive) keeps only the free runes and the level. 20,000 coins are offered on an altar as one
  dragon bone (`bone-altars:offering`): the Chaos Temple's and a house's altar give their own
  experience and keep the coins as they keep bones; any other altar one prays at gives the bone's
  burying experience (Wiki); the offering repeats while the coins last, at the altars' own pace,
  stopped by a walk or click (the Wiki: until logout). The Ectofuntus and the Libation bowl take no
  coins. What a coin shop sells comes noted while the shop's Noted items toggle is on (as Fire Sale, below). The automatic casts
  pause while the player smiths, cooks, fletches, crafts or makes potions (the Wiki's production
  skilling; the skills are ours; the hold lasts to the loop's announced next item, or four
  ticks after each item made; it ends when the loop stops) and retry each tick. Not
  here: the Wiki's other chaos altars that take coins (Ourania, the Asgarnian and Black Knights'
  temples, Underground Pass) are plain altars here.
- **The Noted items toggle** (Fire Sale, Golden God; `ShopNoting.LeagueRelics.js`): Leagues V recordings
  (227/00067 to 00090, about 120 shop opens) show the cache's shop_main_init (script 1074) drawing a
  "Noted items" / "Toggle" button on `shopmain:note_button` (300:17) through script 2461, with the server's
  `if_setevents shopmain:note_button 1..10 [OP1]`. The script draws it only when its relic check (scripts
  2288 and 3697, relic structs 1131 and 4716) finds the relic in the cache's league relic varps; a
  league's relics are this server's own catalog, which that check cannot see (Grid Master's perks it can), so the
  server runs script 2461 itself, with the button's events, each time a holder's shop interface is sent
  (`shop:interface-drawn`: on opening and on every refresh, whose re-sent interface clears the client's
  events on it). Varbit `league_shop_noted_items_disabled` (17300),
  0 to start, is the state; a click flips it and says "You will now <col=ff3045>receive items in noted
  form</col> when buying from select shops." (on) or "You will <col=ff3045>no longer receive items in
  noted form</col> when buying from select shops." (off), then redraws the button with script 2460
  (227/00070 ticks 13406 and 13416), and the character keeps it. Which shops note
  stays the relics' rule (coin shops; live says "select shops" and names none). Omnishops draw the same button
  (`omnishop_main:note_button_layer`) where the client sees the relic itself, so on Grid Master; live enables
  its op on opening (rsprox 821, 3276). No recording clicks it there or shows it change a purchase (the one bought,
  aldarium, is always sold noted), so there it only flips the setting.
- **Automatic alchemy and the spellbook tab:** only a clicked cast switches the side panel to the
  spellbook (`toplevel_sidebutton_switch` 6); Golden God's automatic recasts leave the open tab alone
  (Leagues V recordings 227/00075 and 00086: every switch within 3 ticks of a clicked cast, none in the
  automatic runs between).
- **Farmer's Fortune** (Trailblazer Reloaded tier 6): a 20% chance to keep the seed or sapling
  planted (with its pot, and no Amulet of bounty charge; the message is ours), patches grown the moment they are planted and never
  diseased (`farming:plant-rules`; anima plants still grow, their last stage is their end),
  harvesting 25 times faster (25 picks an action, `farming:harvests-per-action`), and each pick
  three times the produce, noted (`farming:pick`; the herb sack takes only unnoted herbs, so these
  go to the inventory). The usual Farming XP a pick, not tripled: ours, the Wiki gives no XP rule.
  Wood trees, which are chopped and not picked, give the usual logs.
- **Overgrown** (Raging Echoes tier 7): the Leprechaun's vault opens the seed vault anywhere
  (`farming:open-seed-vault`); crops never die (a diseased crop waits for a cure instead,
  `farming:plant-rules` `undying`); planting keeps the seed 75% of the time, with live's message
  ("Botanical allows you to keep your ...", Wiki trivia). These need only the relic (Wiki). Both
  rules are kept on what is planted from then on. While its owner is online, a herb, allotment,
  hops or flower patch treated with ultracompost is harvested on reaching maturity if the vault
  holds as many of its seed as a planting takes (herbs and flowers 1, allotments 3, hops 3 or 4):
  the crop goes to the bank, awards normal Farming XP and completes a matching Guild contract
  without manual harvest tasks or pet/Hespori rolls; a flower pays one pick for its whole yield, as
  by hand. Belladonna is replanted too, for its harvest XP with no nightshade (Wiki), and a vine patch treated with saltpetre banks plain grapes (never Zamorak's, whatever is carried) and is replanted with saltpetre applied again, taking none from the bank (Wiki). The patch is replanted with those seeds under the existing planting rules (applying the
  seed-saving roll here is our inference). Without enough seed at maturity the crop remains for
  manual harvesting; depositing seed later does not restart it. The Wiki's auto-farming happens
  while logged in, so a crop that matured offline is picked by hand. Bushes, cacti, mushrooms and seaweed are picked
  and replanted the same way (a berry or cactus pick is one more pick of its lives, with the
  health-check XP as the vines have), and so are fruit trees, calquat and celastrus (a fruit
  tree's picks are fixed, only the variable-yield crops can save a life, as by hand). Wood, hardwood,
  redwood and spirit trees are health-checked for that XP and replanted, with no logs or roots (Wiki). The replant
  takes the vault's seed, or its sapling once no seed is left (Wiki). Talk-to on a tool
  leprechaun offers the owner the tool store or switching the automatic harvest off and on (Wiki:
  "Talk to a leprechaun to disable the auto-harvest"; wording ours). A patch needs ultracompost applied by
  hand before its first automatic harvest. Our capacity policy stops a full bank without losing
  produce or XP; a partially banked cycle may resume during the same session, but a manual
  patch action, logout, disconnect or missing seed/relic cancels the remainder. Retail full-bank behaviour is not established.
- **Pocket Kingdom** (Raging Echoes tier 7): the Pocket kingdom's Check (the approval and coffers;
  the wording is ours), Collect (Advisor Ghrim's collection, to the bank) and Manage-kingdom (the
  kingdom's interface) work anywhere, without Throne of Miscellania and with Royal Trouble's
  enhancements (`miscellania:rules`); the workers cost half the coins for the same work, gather
  twice as much (every resource doubled; the easy clue stays as rolled: ours), and approval is held
  at its maximum (127, 100%). Managing it anywhere counts as a visit (`visiting`), so the subjects'
  30 days without a visit run from the last login or use of the item. The kingdom is paid and
  works every hour (`periodMs`), hours spent offline included, each as much as a day at the full
  wage; at half price the coffers give up the usual tenth, at most 37,500 an hour, from 375,000
  held (Wiki "Pocket kingdom (item)"). Ours: the first hour counts from the first time the item's
  kingdom is brought up to date (days still owed by the daily rule when the relic is taken are paid
  first, as ordinary days), and like the daily cycle it is brought up to date when asked
  (a login, the item, a visit), not on a timer.

### The clue and Slayer relics

- **Treasure Seeker** (Trailblazer Reloaded tier 5, and the catalog's tier 3 preview of it) and
  **Treasure Arbiter** (Raging Echoes tier 5) share their clue perks: each clue scroll an NPC
  drops comes at least 1 time in 15 (the Wiki's "a 1/15 chance to drop one", read per clue:
  ours), and an impling jar's too; clue nests (trees, birdhouses), geodes and bottles (drift nets,
  aerial fishing) come 10 times as often (Fishing has no clue bottles here); every trail has its
  tier's fewest steps (1 to 6) and every casket its tier's most rolls (3 to 7; the data's ranges
  are the Wiki's).
- **Treasure Seeker** also brings another reward casket from an opened one (not the Mimic's), at
  times a tier higher (never above master), to the inventory or else the bank. The Wiki gives
  no numbers ("more common at lower tiers"): ours, 1 in 5 for a beginner casket down to 1 in 20
  for a master one, a quarter of them upgraded. The messages are ours; with neither inventory nor
  bank room the casket is not given, and a message says so.
- **Treasure Arbiter** also lifts the item requirements of emote steps (what to wear; the elite
  and master steps' Uri outfits are part of the step, not lifted), Falo the Bard's songs (any item
  shown is right, but something must still be shown to him: ours, his steps answer only to an item
  used on him) and Charlie the Tramp's errands (he is thanked without it).
- **Bloodthirsty** (Trailblazer Reloaded tier 5): the enchanted gem, slayer ring and slayer
  helmet's check offers a new task from the last master or a cancel at the usual price
  (`slayer:remote-task`; not Mortimer's tasks, a choice with modifiers made in person: ours); the bracelet of slaughter works 35% of the time and uses no charge;
  superiors come 1 time in 25; each gives Slayer points (ours: 5 plus a fifth of its Slayer
  requirement, the Wiki says only "based on" it) and six rolls in all on its normal monster's table (the Wiki's "six rolls", a kill total: what the superior's own table already rolls counts, three for a superior whose page says rolls=3, so the relic adds 3 there and 5 elsewhere);
  a quarter spawn bloodthirsty (a message of ours says so): nine rolls in all, a clue scroll for sure when
  its table has one (the rarest the player can take now, by its chance), three times the unique chance and a roll on the bloodthirsty
  table (Wiki, Bloodthirsty Nechryarch). The expeditious bracelet and the bracelet of slaughter (`slayer:bracelet`) are covered.
  Not here: the variants' stronger stats, names and icon (no NPCs of their own in this cache).
- **Slayer Master** (Raging Echoes tier 5, and Grid Master's perk of the same name): every Slayer monster counts as on task
  (`slayer:always-on-task`; a monster some task counts, not one only a boss task gives): its Slayer
  XP, its superior (with Bigger and Badder), the slayer helmet's bonus and every "on task" check,
  without counting down the real task. A boss door that asks for a monster task is waived too
  (`slayer:task-waived`): Araxxor's web tunnel and lair and the Dagannoth Kings' Slayer entrance let
  the player through. The Wilderness boss lairs are not: their gate is the medium Wilderness Diary
  or a boss task of that boss, not a monster's task (a bear task does not count either). So combat achievements done "without a Slayer task" cannot
  be done on those monsters with the relic (ours: the Wiki does not say); the reward
  shop's unlocks, extensions, cancels and blocks and its rune pouch, herb sack and looting bag cost
  no points (`slayer:reward-cost`; unlocks still take a click: ours); and the 100th kill of each
  Slayer monster (by name) gives bonus Slayer XP, "You gain [X] bonus Slayer XP." (Wiki), from
  1,000 at Slayer level 1 to 15,000 at 99 in a straight line (ours), with the usual multipliers.
  Brimstone and Larran's keys drop from any such kill with Great Kourend and the Wilderness
  unlocked (Wiki; `slayer:keys-anywhere`), at the usual combat-level chances, on a kill your task covers too (ours: a superior's
  guarantee included; Leagues V recordings 1000510/1000505/1000456 show about 1 Brimstone key in 23-45
  araxyte/catacomb kills, 2-3 times the formula's, so the recorded rate is higher and not matched yet).

### The item and teleport relics

Their teleports share the standard animation (Demonic Pacts' Map of alacrity: its own cast,
hotfoot_grace_teleport with spotanim leagues_6_hotfoot, inferred from the Wiki's video and the
cache's names; the Evil eye: its own recorded cast), their item's Wilderness limit, and the league's
areas. An item's own cast is not ended by combat (rsprox.net 1137 ticks 6238-6254: hit, the Evil Eye
cast, a block mid-cast, the landing), and starts on the pick's own tick, as live's (`startItemTeleport`
plays its tick 0 at once); walking still ends it before it locks. On the league's
areas: a destination in an area the character has not unlocked is refused (`league:area-at`
and `league:areas`, answered by the league's area unlocks; with nobody answering, everywhere is
open). A tile that content gates is refused with that content's message, and struck through on
the menus (`teleport:destination-refusal`): Mor Ul Rek's inner city, behind the hot vent doors,
until the Fight Caves are completed (a TzTok-Jad kill on Combat Achievements' count), access was
given or a fire cape is carried or worn; a cape lost or sacrificed to the Inferno since does not
shut the player out. Live strikes Evil Eye's Inferno and TzHaar-Ket-Rak and Bank Heist's Mor Ul Rek
for a character without a Jad kill (rsprox.net 1098; 3270, 3275, 3276), and opens Bank Heist's
straight after one (3276: varp total_jad_kills 0 -> 1, the cape carried and shown to a guard only later);
that live reads the completion rather than the cape is inferred, as both changed together. Each item remembers its last destination. The menus' grouping and wording are ours.

- **Fairy's Flight** (Trailblazer Reloaded tier 2, Raging Echoes tier 3; Demonic Pacts' Nature's
  Accord): the fairy mushroom's Teleport asks in the chat as live does ("Fairy mushroom teleports":
  "Fairy rings.", "Spirit trees.", "Tool Leprechauns."; rsprox 234/3275), and worn, Fairy-Ring,
  Spirit-tree and Tool-leprechauns go straight to one. Fairy rings opens the real dials and travel log
  (FairyRings' `fairy-rings:configure` with a `relic`: no staff or quest asked, only unlocked areas,
  any Wilderness level), and Confirm teleports as a ring does. Spirit trees opens the spirit trees'
  own menu (`spirit-trees:menu`, greyed as a tree greys it), and a pick teleports as the mushroom does
  on live (human_fairy_vanish, fairy_flower_ring, synth 1098, the move 3 ticks later; level 20
  Wilderness, Wiki). Tool Leprechauns lists them in interface 187's menu (no recording: ours, as the
  trees'), each named after its nearest fairy ring (ours). Last-destination repeats the last with
  the same cast; after a ring it lands on the ring's centre, as the ring did, though that tile is
  solid to the movement queue (the relics' teleports otherwise land on the nearest open tile).
  Unlocking it completes Tree Gnome Village (Wiki), as a league pack does.
- **Globetrotter** (Trailblazer Reloaded tier 2): the pendant's Nexus goes to the spellbooks'
  teleports (standard, ancient, lunar, Arceuus) and the other landings the Wiki's table lists
  (Seers' Village, the Grand Exchange, Yanille, the Troll Stronghold's entrance and Weiss), and to
  the house when the character owns one, inside (not a Last-destination, which could not enter it)
  or outside; its
  Jewellery to the ornate jewellery box's 27 destinations, up to level 20 Wilderness, 30 for a
  dragonstone piece's destination and its last destination (Wiki, 6 December 2023). No runes.
- **Banker's Note** (Trailblazer Reloaded tier 3, Raging Echoes tier 6): an item used on the note
  is noted, a note unnoted (as many as the inventory and the stack's limit hold); Activate repeats
  the last item;
  Note-Quantity and Un-note-Quantity set how many each use converts (all until set: ours); Toggle
  switches Activate between noting and unnoting (ours: the Wiki does not say). Not here: Guardians
  of the Rift's essence rule.
- **Clue Compass** (Raging Echoes tier 3): the compass goes to any STASH unit, built or not, and
  to Falo the Bard; Current-step to where the clue read last leads (not a step that asks for a
  kill, nor a hot-cold step's spot: ours), from any Wilderness level, onto the nearest open tile
  when the spot is solid; used on Falo it is the item he asks for. The Wiki's three Varlamore
  units left out near the Twilight Temple count here. Not here: beginner clues' Current-step
  (their trails are kept apart).
- **Bank Heist** (Raging Echoes tier 3, Demonic Pacts tier 3): in Raging Echoes (and Grid Master) the
  Banker's briefcase's Teleport opens interface 187's menu, "Bank Heist teleports", with live's 113
  banks in live's order (rsprox 234/3278); one in an area not unlocked, behind the Wiki's quest for it, whose guild the character
  can't enter, or inside Mor Ul Rek's doors (as above) is struck through, and picking it says why. The guilds, as live strikes them (3270, 3275,
  3278, against the recorded levels) and the Wiki gives them, on current levels: Farming 45, Fishing
  68, Mining 60, Woodcutting 60, Crafting 40, Warriors' 130 Attack and Strength combined (or 99 in
  either), the Cooks' Guild bank's hard Varrock Diary or 99 Cooking, and Alchemy Guild's Children of
  the Sun with 70 Herblore (live strikes it at 68 with the quest done; the Wiki says 60, and no
  recording shows 69). `plugins/modes/data/league-bank-heist.json` (hand-kept) has each bank's
  tile: a recorded landing (22), else the Wiki's pin (Bank Heist (Raging Echoes League), which
  matches every recorded landing but Chest-wreck's and Tal Teklan's; 87), else the bank there for three places newer than that list
  (its `source`), and Bank Heist (Demonic Pacts League)'s map pin for Mistrock. Tal Teklan's
  (1242,3121) is Grid Master's recorded landing (3340): its Demonic Pacts pin, 1245,3120, is closed in behind
  the booths. Chest-wreck's (3766,3899) is the tile live's varp gave in 3282, whose player arrived one tile west; its pin, 3771,3898, is in the sea. In
  Raging Echoes the teleport is the standard one, from any Wilderness level, onto the nearest open
  tile with floor to walk from; as it starts the tile goes to varp league_bank_heist_last_destination
  (plane << 28 | x << 14 | y), as live sends it. Last-destination repeats the last.
  In Demonic Pacts the briefcase has the Evil eye's area submenu in this cache, so its menus are Evil
  Eye's: "Select a region" (an area not unlocked struck through), then "Bank Heist teleports -
  <region>" (ours, after Evil Eye's) with Back, struck and refused as above. A region's banks are the
  Wiki's map pins on Bank Heist (Demonic Pacts League) with their regions (97, each in the area the
  server's map gives its tile), plus Alchemy Guild, Giants' Foundry and Guardians of the Rift,
  underground and unpinned; in live's order of 3278. Misthalin's 13 banks are not listed (the league
  never opens it; the Wiki pins none), and Zanaris, open from everywhere, is under Varlamore (ours, as
  Evil Eye's data lists the Abyssal Sire). No recording shows the relic's own menu: every Leagues VI
  upload is one player, who took Evil Eye. The cast is the relic's own, as other players' casts show
  it in rsprox.net 1104 (rev 237; ticks 7141, 11484): bank_heist01 on the caster and map_anim
  leagues_6_bank_heist on their tile, no area sound, the move four ticks later; the pick (on
  the cast's own tick, as the Evil eye's) and the caster's own synths are not seen from outside. The varp is
  league_bank_heist_last_destination, as in Raging Echoes (no recording shows which one Demonic Pacts
  sets).
- **Evil Eye** (Demonic Pacts tier 3): the Evil eye's Teleport (an area submenu in the cache,
  carried or worn) lists an area's bosses and raids, Last-destination repeats the last; to the
  entrance of each (Barrows' chest or its surface, each Moon of Peril), from any Wilderness level,
  only in unlocked areas (the submenu's area and the tile's own). The Wiki's pins often mark a
  dungeon's surface: `plugins/modes/data/league-evil-eye.json` takes each tile from live's landings
  where rsprox.net records them (1098-1162, rev 237; 4190, rev 238; 127 casts: the Abyssal Sire by
  the Abyssal Nexus's fairy ring, the Thermonuclear smoke devil's dungeon entrance on the surface,
  the Gauntlet's and the Colosseum's lobbies, the Hueycoatl's camp, Ver Sinhaza west of the Theatre),
  else from the server's own lair, raid or teleport data (its `source`), checked open on the cache's
  map. Live's recorded landings for one destination spread over up to 3x3 tiles; here, the
  centre, every time. A boss's own requirements
  (kill counts, keys, tasks) are met or refused at its entrance; Mor Ul Rek's inner city (the
  Inferno, TzHaar-Ket-Rak) is refused before, as above, and Amoxliatl until The Heart of Darkness is
  complete (live strikes it until then: rsprox.net 1098-1140, opening in 1140 straight after the
  quest). The cast is the
  eye's own: evil_eye_cast01 and spotanim leagues_6_evil_eye on the pick's own
  tick (all 298 recorded menu picks; the click may be transcribed a tick early), with the caster's synths 11467 and 11466 (delays 36 and 76; every recorded cast), the
  move four ticks later, and varp league_default_teleport_last_destination set to the
  tile (packed z << 28 | x << 14 | y). Live's menus are interface 187's (script 217): "Select a
  region" with locked areas struck through, then "Evil Eye teleports - <area>" with live's own
  labels ("Barrows Chest", "Fight Caves", "TzHaar-Ket-Rak", ...) and Back; only five areas' lists
  are recorded (237/04057, 04070, 1104, 1107, 1159), so the other areas keep the Wiki's names.
  The menu closes before the pick runs (a teleport is refused while an interface is open); a
  region or Back opens the next menu in its place.
- **Map of Alacrity** (Demonic Pacts tier 3): the Map of alacrity's Read (an area submenu) lists
  an area's Agility shortcuts in interface 187's menu (as Evil Eye's; the map's own titles are
  unrecorded, ours), Last-destination repeats the last; from any Wilderness level, in unlocked
  areas, with no Agility level (Wiki: "teleporting to a shortcut does not require you to have the
  Agility level to use it") and only the Wiki's "to use the teleport" quest notes (Shadows of
  Custodia, The Final Dawn, Legends' Quest, Sins of the Father; `quest:is-complete`). The shortcut keeps its own
  requirements. `plugins/modes/data/league-map-of-alacrity.json` has every row of the Wiki's map,
  each on open floor at the Wiki's pin or at the end of the server's shortcut by it (the Wiki's
  "less favourable side"). Where the pin is mid-crossing, on neither end or shared by two rows,
  the row's `note` says which end was picked; those picks are unrecorded. 6 rows have no
  `agility-shortcuts.json` entry (the God Wars Dungeon's crack and Saradomin rope cross in the
  GodWars plugin). The River Lum's east bank and raft count as the Desert (the
  Wiki's Misthalin outline), so the Broken Raft row can be reached; the crossing to a locked far bank
  is refused before it starts (ours).
- **Total Recall** (Raging Echoes tier 6): the Crystal of Echoes' Save-memory keeps the place,
  Hitpoints (up to 127, as live), Prayer and special attack energy; Teleport-back returns there
  from any Wilderness level and sets the three back; Save-memory says "Your Crystal of echoes stores a memory of your saved memory from <area>." with the region table's area name (rsprox, 659 lines, e.g. 1756 tick 288); Check-memories says "You have a memory of teleporting from <area> stored in your Crystal of echoes." with the saved tile's area (if_button3 on league_trailblazer_last_recall_teleport, rsprox 1836 tick 3502, 1000310 tick 6925, 1000324 tick 10104, 1000283 tick 12994); a refused save says "You are unable to store this location." (rsprox). Not
  in an instance, nor underwater at Fossil Island. No cooldown; the memory outlasts death.
- **Grimoire** (Raging Echoes tier 7): spells' area, quest and diary requirements are lifted
  (`magic:spell-unlocked`; here the Mage Arena's god spells without their 100 casts); the Prayer
  level still counts, and no prayer here is gated by a quest. The Arcane grimoire's spellbook
  swap is the item's own plugin (above).
- **Reloaded** (Raging Echoes tier 4): one more relic of tiers 1-3, a different one from that
  tier's own pick, chosen with the same click on it (`league:relics-extra`; any item it hands out
  is given). The relic interface shows only each tier's own pick: ours.

### Equilibrium (both leagues)

Leagues II's tier 5 Equilibrium shares the module with a flat, unmultiplied 10% of total level and no least-experienced fifth (`leastExperiencedLeagues`).

Trailblazer Reloaded's tier 6 and Raging Echoes' tier 4: every gain of experience
(`skills:experience-gained`, emitted after the gain) adds a bonus in the same skill of 10% of
the total level, 20% when the skill is the one with the least experience, added with the
multipliers off (neither the world's nor the league's rate) and floored to tenths like any
gain; the bonus's own gain brings no bonus. Several skills tied for least experience (a fresh
character) resolve to the first in skill order: ours. Live tracks and shows the relic's XP; here
it is a plain XP drop.

## Tier passives

Each tier's passive text is the Wiki's (`league-relics.json`); the effects are
`leagues.json` `passives`, per league, each from the 1-based tier its `fromTier` names (a map
picks the highest tier reached), applied by `league/Passives.LeagueMode.js` and
`league/BoostedDrops.LeagueMode.js` to a league character of that league and to nobody else.
Tier 1 counts once the character chose its first relic.

- **XP rate** (5x; Raging Echoes 8x from tier 2, 12x from tier 5, 16x from tier 7; Demonic Pacts
  8x, 12x and 16x from tiers 2, 4 and 6, as its tier structs' passive text says): the
  can-gain-experience hook's `multiplier`, as above.
- **Combat XP** (Raging Echoes tier 3 x2; Demonic Pacts tier 3 x1.5): Attack, Strength, Defence,
  Ranged, Magic, Hitpoints and Prayer gains multiplied on top of the league rate (multiplicative, as the Wiki says; Slayer is not
  listed and not included).
- **Challenge Mode scrolls** (Demonic Pacts): the Chambers of Xeric Challenge Mode weighs the arcane and
  dexterous prayer scrolls 5 (`cox:unique-weights`).
- **Forestry events** (Demonic Pacts, always): the Wiki's "3x more likely" is applied to the chopping before an
  event only (a third is needed, `forestry:event-odds`). The 40-120 s buffer and falling trees are unchanged,
  so steady chopping brings only slightly more events.
- **Dizana's quiver** (Demonic Pacts, always): ammo saving is on without an Ava's device applied
  ([Wiki](https://oldschool.runescape.wiki/w/Demonic_Pacts_League#Boss_and_drop_changes): "Dizana's quiver had ammo saving enabled by default").
  The Wiki and the recordings give no rate. 80% (Ava's assembler's) is the project owner's decision; Ava's accumulator's 72% was the
  alternative. Neither is sourced: `dizanas-quiver:ava-recovery`.
- **Loot keys and Wilderness deaths** (Raging Echoes and Demonic Pacts, always): loot keys are disabled
  (`loot-keys:disabled`), and a PvP death in the Wilderness, or one that counts as such within 30 seconds of leaving it
  ([items kept on death](../../docs/items-kept-on-death.md#leaving-the-wilderness)), is treated as a PvM one (Wiki Areas/Wilderness):
  the core asks `player-death:treat-as-pvm` before any item rule and, when answered, drops the killer, so kept items,
  Ironman loot, broken items and components all take the PvM branch and the lost items go to a gravestone; the league
  answers `gravestones:grave-location` for that death with the tile the player respawns on (`league:respawn-tile`: the
  `respawn-point:location` tile, or the league home when that area is locked), so the grave moves to the respawn point. PvM deaths and other worlds are unchanged.
  The Items Kept on Death screen puts the same question with `preview` true, and so opens on that PvM death; Trailblazer
  Reloaded, whose PvP deaths there lose nothing, answers it then too.
  A Wilderness death more than 30 seconds after the last fight with a player is a PvM one in every league
  ([items kept on death](../../docs/items-kept-on-death.md#long-after-the-last-fight)): the grave stays where the player died.
- **Closed minigames** (Leagues II, IV, V and VI, always): Nightmare Zone, Last Man Standing and Bounty Hunter answer
  `minigame:closed` { player, minigame, closed } (`leagues.json` `minigamesOff`). Each league's Guide/Magic page on the Wiki names the
  last two, and so does Raging Echoes League/Areas/Wilderness. For Bounty Hunter the Ferox Enclave portal, the arena
  gates and Teleport to Target refuse; the crater's exits still work.
  Where the Nightmare Zone is shut, Dominic Onion sells its reward points at 1 coin each (`nightmare-zone:point-price`).
- **Sailing quests** (every league, always): no league has Sailing, so `quest:closed` { player, key, closed } keeps Pandemonium,
  Prying Times, Current Affairs, Troubled Tortugans, The Red Reef, Crab Quest and Fallen From Grace from being started. The
  Wiki's quest pages say so for the first five in Demonic Pacts; the other two start across the sea. Will and Anne give their
  own "not currently in a place where we can take on any more staff" lines, their ship can't be boarded, and the quest list's
  overview says the quest can't be started. A quest already under way goes on, except that
  Pandemonium's ship stays shut before the voyage; whoever is aboard can still get off at Port Sarim.
- **Respawns** (Raging Echoes and Demonic Pacts, always): the rocks and trees measured in league recordings come back in their
  recorded time (`respawn.rocks`, `respawn.trees`, in ticks; depleted to full loc, Leagues V 1858 and 1723, Leagues VI 1098,
  1102 and 4046; teak and mahogany 75, maple 1098, yew 70 and 1098, magic 559 and 1098): copper, tin, iron and clay rocks 2, coal 11, silver, gold and mithril 19, normal trees 14 to 19 (19 half
  the time, as recorded), oak, willow, teak and mahogany 2, maple 14, yew and magic 19 (maple is recorded in Leagues VI only,
  mahogany in Leagues V only; both leagues use the one time). Every other rock, tree and NPC takes a third of its time (`divisor` 3, at least a tick; Wiki
  "3x in most cases", "much higher" for some, such as runite rocks: the rest is ours, no recording of NPC respawns).
  Respawning ground items take a third too, as recorded in both leagues: a 100-tick item is back in 22 to 28 ticks in Leagues V
  (rsprox 227/00069, 227/01718 and 227/01788) and 23 to 29 in Leagues VI (237/01098, 237/01102 and 237/01108), a 30-tick one in
  6 to 7 (227/00086, 227/01710) and 7 to 8 (237/01104, 237/01108). Live also shortens every wait by the players on the world
  ([Wiki](https://oldschool.runescape.wiki/w/Item_spawn)), which no world here does.
  Hooks `mining:respawn-ticks`, `woodcutting:deplete-tree` (`tree`, `respawnTicks`), `npc:respawn-ticks` and
  `ground-item:respawn` (`item`, `ticks`).
  A tree on a farming patch keeps the main game's wait (`patchTicks` of `woodcutting:deplete-tree`): in Leagues V a magic
  patch's stump stood at least 96 ticks (rsprox 910435 ticks 4324-4420) and a yew's 43 until it was dug up (910375 ticks 831-874).
  In the Mining Guild's members' area the guild's halving runs first: a
  recorded rock time replaces it (coal stays 11), while an unrecorded rock takes half and then a third
  (ours: no recording of a league character in the guild).
- **Minigame experience** (Raging Echoes, always): Soul Wars and Pest Control sell none
  ([Wiki](https://oldschool.runescape.wiki/w/Raging_Echoes_League)): `minigame:xp-reward`. The refusal line is the recorded one
  ("Buying XP from Soul wars & Pest Control has been disabled this league.", rec 1000248 tick 2153, Soul Wars; Pest Control is inferred), carried by the passive's `message`; other worlds keep the minigames' own line.
- **Tormented synapse** (Raging Echoes, always): Inspect offers the emberlight, scorching bow and purging staff and
  converts at once, with no notes, levels or materials ([Wiki](https://oldschool.runescape.wiki/w/Raging_Echoes_League#Combo_boss_drops): it "could be instantly converted to an emberlight,
  scorching bow, or purging staff"; what it waives is ours): `tormented-synapse:instant`.
- **Zulrah** (Raging Echoes and Demonic Pacts, always): no damage cap, so hits are not reduced to 45-50
  ([Wiki](https://oldschool.runescape.wiki/w/Demonic_Pacts_League#Boss_and_drop_changes),
  [Raging Echoes](https://oldschool.runescape.wiki/w/Raging_Echoes_League)): `zulrah:damage-cap`.
- **Wilderness bosses** (Demonic Pacts, always): the lairs need no medium Wilderness Diary or boss task
  ([Wiki](https://oldschool.runescape.wiki/w/Demonic_Pacts_League/Areas/Wilderness)): `wilderness-boss:gate`.
- **Run energy** (tier 1): the run energy drain modifier (`api.registerRunEnergyDrainModifier`)
  returns 0 for the character, so running never drains.
- **Boosted drops** (Trailblazer Reloaded 2x/3x/4x/5x from tiers 1/4/6/8; Raging Echoes and
  Demonic Pacts 2x then 5x from tier 4): `league-boosted-drops.json` is each league's Boosted drops
  page (fetched 2026-10-26; Demonic Pacts' and the area Notable drops subpages it transcludes
  2026-11-01), a source per Wiki row group with the NPC names it covers and the item names it
  boosts (group rows expanded by hand; N/A rows left out; rows one page lists carry `leagues`).
  NpcDrops asks `npc-drops:chance { player, npc, npcId, source, rules }` once per roll and the
  league pushes one rule `{ pattern, multiplier }` matching that source's items, which NpcDrops
  applies to every form of roll ([docs/npc-drops.md](../../docs/npc-drops.md)): a weighted roll's
  boosted weight grows and the pool with it, so 1/512 at 5x is 5/516 (the Wiki rounds to 1/102).
  Superior Slayer monsters' unique tables and Treasure Trails caskets' "clue uniques" rows ask the
  same over `drops:chance { player, source: "superior-slayer-monster" | "treasure-trails-casket",
  rules }`, the pages' Global entries (a tier's "clue uniques" and mega-rare rows; an ordinary
  casket's Open and the Mimic's reward share `Rolls.uniqueMultiplier`). Kills whose
  table NpcDrops rolls are covered as they are, Araxxor's and Zalcano's included (their plugins
  roll through NpcDrops with the NPC named); the giant lairs' chests pass `source` (Obor,
  Bryophyta). The Desert Treasure II bosses' uniques and Awakener's orb are stages of an ordered reward
  chain ([docs/npc-drops-ordered.md](npc-drops-ordered.md)): the rule scales the stage by its rows, so
  each boosted row that many times as likely (at 5x the Whisperer's 1/512 bellator vestige is 1/102; the
  chromium ingot in the same stage is Trailblazer Reloaded's row alone, so in Demonic Pacts it keeps its rate). Revenant kills (the revenant's name; the Revenant maledictus's two rolls too) ask
  `drops:chance` for their own table's unique and ancient artefact rolls, and the Barrows chest
  asks with `Barrows` for its equipment roll: a boosted row's weight grows and its table's
  chance with it, as NpcDrops does. The raids' unique rolls ask per raider with `Chambers of
  Xeric`, `Theatre of Blood` and `Tombs of Amascut`: each raider's share of the unique (points,
  or ToB's damage by standing) counts that many times, so the team's chance grows by the shares'
  boosted mean (at most certain) and the finder is drawn by boosted shares; solo, the chance is
  simply that many times as large, as the Wiki's rows list it (pets are not boosted).
  Wintertodt's reward cart and supply crates (`Wintertodt`), Tempoross's reward pool
  (`Tempoross`) and the Rewards Guardian's rare table (`Guardians of the Rift`) ask per search:
  each boosted unique's own 1-in-n roll is that many times as likely (warm gloves 1/150 to 5/150,
  the Wiki's 1/30); the pets and the intricate pouch are not boosted. Minigames that ask
  `minigame:chance` { player, minigame, kind, multiplier } for one rare find get the rate on
  that find when its source's row names it (`MINIGAME_FINDS` in `BoostedDrops.LeagueMode.js`):
  Pyramid Plunder's sceptre (`Pyramid plunder`), the Grand Hallowed Coffin's ring of endurance,
  Fishing Trawler's angler pieces, Tai Bwo Wannai's gout tuber and, in Raging Echoes and Demonic
  Pacts, aerial fishing's golden tench (the coffins' strange lockpick is not on the pages).
  The Gauntlet's reward chest (`The Gauntlet`, `The Corrupted Gauntlet`) boosts the crystal
  seeds' own 1-in-n rolls (not the clue or Youngllef); the Lunar Chest (`Moons of Peril`) each
  Moon's 1/56 unique roll (not the standard table or Eyatlalli); each Fortis Colosseum wave
  (`Fortis Colosseum`) the echo crystal (the page's echo boots row), sunfire fanatic and
  Tonalztics rows, multiplied in the wave's table while the other rows share what is left (not
  the pet); a Doom of Mokhaiotl delve (`Doom of Mokhaiotl`, Demonic Pacts) its unique roll (not
  Dom); and a pickpocket target's `dropSource` (pickpocketing.json) its `first` rolls: vyres'
  blood shard (`Vyre`) and Prifddinas elves' teleport seed (`Elf (Thieving)`).
  The key chests ask `drops:chance` with the chest's name for their pre-rolls: Larran's big
  chest, the brimstone chest, the Zombie Pirate's Locker and the Elven Crystal Chest (the page's
  Enhanced crystal chest; the dragonstone armour, not the onyx). The Grotesque Guardians roll
  their own table through NpcDrops with Dusk named, and Corporeal Beast's sigils are a pre-roll
  group of its table. Item names are matched whole, as the tables name them: Hueycoatl's
  `Tooth half of key (moon key)` and the frost nagua's `Pendant of Ates (inert)` take a
  `/^.../` pattern, and Araxxor's row names the `Araxyte fang` its table drops for the amulet of
  rancour (`tests/league-boosted-drops-data.test.cjs` checks every NPC row against its tables).
  Hunter's own rares ask with their rows' names (`dropMultiplier` in `Context.Hunter.js`): the
  loot sacks' four 1/50 rares (`Hunter rumours`), the adult tecu salamander's 1/1,000 (`Hunting`)
  and the crystal impling's 1/128 elven signet (`Crystal impling`).
  The other own rolls ask with their rows' names too: the Warriors' Guild cyclopes' defender
  (`Cyclops`; 1/50 upstairs, 1/100 for the dragon defender), Vale offerings' unique pre-roll
  (`Vale offerings`; 1/100 times the uniques' boosts averaged by their weights, so each keeps its
  share), each high-tier seed pack roll's Hespori seed (`Seed pack`; its own chance that many
  times, the other seeds sharing the rest), a silver chest's runescroll roll (`Shades of
  Mort'ton`), a glory's 1/25,000 at the Fountain of Rune (`Fountain of Rune`), the Volcanic Mine
  ore pack's 1/100 dragon pickaxe (`Ore pack (Volcanic Mine)`) and the 1/256 dragon full helm from
  chewed bones on a funeral pyre (`Chewed bones`).
  The one source in the data that nothing asks for yet is the Shrine.
- **Minigame points** (Trailblazer Reloaded 3x/5x/8x from tiers 2/5/7; Raging Echoes and Demonic
  Pacts 4x/8x from tiers 1/4): a minigame asks `minigame:points { player, minigame, points }` as it awards and
  the league multiplies `points` (floored) when the passive's `minigames` (leagues.json) lists it. Other
  minigames ask too, for other content, and the passive leaves them alone: Wintertodt's rewards owed,
  Tempoross permits, Forestry bark, Gnome Restaurant credits, Last Man Standing points, Shades of
  Mort'ton keys, Tai Bwo Wannai trading sticks, Vale offerings outside Demonic Pacts, Hunters' loot sacks, and the Motherlode
  Mine's nuggets (a find's chance instead, below).
  Wired, from the Raging Echoes League page's "Boosted
  minigame points" section (https://oldschool.runescape.wiki/w/Raging_Echoes_League; the
  Trailblazer Reloaded's own page lists fewer: Trailblazer Reloaded uses the Raging Echoes list, which adds Hallowed marks, marks of grace, stardust, Brimhaven tickets and vouchers, Mastering Mixology resin and Guardians of the Rift points that its own page omits; trimming it is for a separate change): Pest Control
  commendations, Soul Wars zeal, Castle Wars tickets, Guardians of the Rift points, Mage Training
  Arena pizazz points, Volcanic Mine points, Giants' Foundry reputation, Mastering Mixology resin,
  Mahogany Homes points, Tithe Farm points, Brimhaven Agility Arena tickets and vouchers,
  Warriors' Guild tokens, Hallowed marks, marks of grace, stardust, Barbarian Assault points, and
  (all three leagues' pages list them) molch pearls (`aerial-fishing`), the queen kills, the
  abyssal pearls, Tai Bwo Wannai favour, Trouble Brewing, and Vale Totems offerings for Demonic Pacts.
  The finds the Wiki lists as likelier rather than larger are `chances` (`minigame:chance` { minigame, kind }
  times the same rate: Motherlode Mine's nuggets, Fossil Island's fossils, the Mining Guild's minerals, the
  Rogues' Den lobby safe), and a chompy kill counts as many kills as the rate
  (`big-chompy-bird-hunting:kill-credit`), as Grid Master's. Not here: Kourend Favour (no minigame hook
  to ask, the favour is the Kourend plugin's own count), and the gout tuber chance during Tai Bwo Wannai Cleanup,
  which the Wiki lists with these but which stays on the league's Boosted drops (`BoostedDrops`, the drop
  rate, e.g. x2 not the minigame's x3 in Trailblazer Reloaded tier 2; the rate live used is inferred, no recording),
  as Grid Master's `_chances` leave it; adding it to `chances` as well would stack with the Boosted drops.
- **Slayer** (Trailblazer Reloaded tier 4, Raging Echoes and Demonic Pacts tier 3): the Slayer plugin asks
  `slayer:task-reward { player, master, freeTasks, multiplier }` as a task completes (the league
  sets `freeTasks` 0 and x5 the points; every master's, Mortimer's and Krystilia's included, the
  Wiki naming none) and `slayer:superior-spawn { player, npc, unlocked, chance }` on a task kill
  (the league unlocks Bigger and Badder and makes the chance 1 in 50; the Slayer rewards'
  toggle-off still holds; a better chance from elsewhere stands). Trailblazer Reloaded only: a character that bought Bigger and Badder
  before the tier is refunded 150 points once, at login or on the unlock (`league:bigger-and-badder-refunded`;
  Wiki: "If already purchased, 150 slayer reward points are refunded"; the message is ours). The check settles at the first login or unlock with the passive on, so buying it after the tier pays nothing. This cache sells it for 50 points (Wiki, Slayer Rewards: cut from 150 on 27 August 2025), so a purchase before the tier still nets 100.
- **Scroll boxes** (tier 1): ClueCapacity asks `treasure-trails:scroll-boxes { player, unlocked,
  capacity }` and the league answers unlocked with no limit, so every clue drops as a stackable
  box (the Wiki says stackable; live Leagues had no cap) before X Marks the Spot.

Demonic Pacts' passives are Raging Echoes' but for the combat XP, from the tier structs' text in
this cache (struct 6436's tier enum, param 1020). Its boosted drops rest on the drop tables this
server has: the Wiki's "every Desert Treasure II boss drops every Soulreaper axe piece" is the
piece swap below, plus the boost on the pieces.

Every Desert Treasure II boss also drops any Soulreaper axe piece in Raging Echoes and Demonic Pacts: its
own piece is swapped for one the character does not hold (`league-combo-drops.json` `pieces`).

Its combo boss drops, as Raging Echoes' ([Wiki](https://oldschool.runescape.wiki/w/Demonic_Pacts_League#Combo_boss_drops),
[Raging Echoes](https://oldschool.runescape.wiki/w/Raging_Echoes_League#Combo_boss_drops)): a part that
needs other regions to become usable drops as the finished item, for every character of either league
(relics or not); Doom's cloth and Vorkath (its head drops as Ava's assembler) are Demonic Pacts' only, the adamant and rune dragons' slice and lump
(as the dragon kiteshield and platebody) Raging Echoes' only, and the hydra tail is finished from the
Alchemical Hydra only, and in Demonic Pacts from ordinary hydras too (29 April 2026). `league/ComboDrops.LeagueMode.js` swaps them by
`data/league-combo-drops.json` (cache gamevals) on the rollers' loot before it is kept: NPC kills
and the bosses rolling through NpcDrops (`npc-drops:roll`: the Grotesque Guardians' core, Araxxor's
fang, the Alchemical Hydra's claw, leather and tail, Cerberus's eternal crystal, Phantom Muspah's
icon, Zulrah's magic fang, the four Desert Treasure II vestiges) and Doom of Mokhaiotl's cloth (its
descent then asks nothing: the warning is for the delve's own uniques), and
the rollers that emit `drops:rolled { player, source, drops }` (the Theatre of Blood's avernic hilt,
the Chambers of Xeric's kodai insignia, the Colosseum's echo crystal, the brimstone chest's broken
hasta, a Frozen Cache's ancient icon,
and, in Raging Echoes only, the Volcanic Mine ore pack's broken dragon pickaxe, which comes repaired). A finished item is one, unnoted, whatever the part's stack (ours: the Colosseum's 2-3 echo
crystals give one pair of echo boots). Boosted drops still match the parts' names, as they roll.
The drop's message names the finished item and the collection log takes the part, with the part's name in
its line and popup (rsprox 227/555 t15473 the Magus vestige, 550 t4951 the Venator vestige, 1754 t8131 the
tourmaline core, 1837 t7061 the avernic hilt, 910506 t2008 the hydra tail, 910530 t3614 and t14880 the hydra
leather and claw; 237/1156 t3115 the araxyte fang, 237/1150 t15013 the echo crystal; the other parts are taken to
be the same). The brimstone chest's line names the "Dragon hasta" itself (227/910489 t15738); ours fills the broken
hasta's slot, once, where live printed the line again on a second hasta (227/910543 t20240 and t20315).

### Raids megarare voucher

In Raging Echoes and Demonic Pacts a raid's Twisted bow, Scythe of vitur or Tumeken's shadow drops as a
Raids megarare voucher ([Wiki](https://oldschool.runescape.wiki/w/Raids_megarare_voucher)), by the same
swaps (`drops:rolled`; the Tombs' sarcophagus included). Using it on the Sage (Raging Echoes) or the
Leagues Tutor (Demonic Pacts) trades it for any of the three, the weapons uncharged
(`league/Voucher.LeagueMode.js`). The exchange is Raging Echoes' recording (227/01757 ticks 26310-26333);
Demonic Pacts has none, so it uses the same lines.

Left out, with why: Raging Echoes' and Demonic Pacts' clue-step progress saved between clues (the trail
runtime has no per-step save to carry across scrolls); the crystal of memories's recording (none exists).
The ironman restriction is under "The league character" above: every league character is a standard
Ironman.

Demonic Pacts' Chambers of Xeric Challenge Mode, Theatre of Blood Hard Mode and Tombs of Amascut at
level 500 or more have monsters with 50% more hitpoints and 25% more Defence, and hit raiders 25%
harder (`raidDifficulty`, event `raid:difficulty`, `minigames/RaidDifficulty.js`;
[Wiki](https://oldschool.runescape.wiki/w/Demonic_Pacts_League)). A raider's own overload damage is
unchanged.

The Echo home teleport scroll (Raging Echoes reward) unlocks its home teleport animation, picker
entry 8 (`combat/HomeTeleports.plugin.js`, varbit 17584; ids from the cache, not captured). The
Demonic Pacts Impish ritual scroll does the same for entry 10 (varbit 13332).

In Raging Echoes and Demonic Pacts a unique in the Theatre of Blood's Hard Mode, or in a Tombs of
Amascut raid at level 500 or more, gives every raider a unique of their own (`teamUniques`, event
`raid:team-uniques`; [Wiki](https://oldschool.runescape.wiki/w/Raging_Echoes_League#Changes_from_Trailblazer_Reloaded_League);
rsprox 227/01852 ticks 9421-9439: five raiders, five uniques). In the Tombs a teammate's is in
their own chest and only the finder's is in the sarcophagus (rsprox 227/01759 ticks 2695-2737).

In Demonic Pacts the elven rabbit cave is instanced (`instancedRabbitCave`, event `prif-rabbit:instanced`;
[Wiki](https://oldschool.runescape.wiki/w/Demonic_Pacts_League)): walking in opens a private cave with a fresh rabbit,
which goes when the player leaves. No recording; a death inside takes the default instance grave.

The Scythe of vitur charges with blood runes only in Raging Echoes and Demonic Pacts
(`scytheBloodRunes`, 3 a charge, no vials; [Wiki](https://oldschool.runescape.wiki/w/Raids_megarare_voucher)):
the uncharged scythe's Charge asks how many charges to apply
(rsprox 227/01845 ticks 5122-5125). The vyre well takes 300 runes a set and gives no vials back.

## Combat masteries (Raging Echoes)

`CombatMasteries.LeagueMode.js`, data `plugins/modes/data/league-combat-masteries.json`
(https://oldschool.runescape.wiki/w/Raging_Echoes_League/Combat_Masteries): three styles of six
tiers, each needing the previous tier of its style (`requires` in the data), paid with Combat
Mastery points; the first time any style reaches a tier, a passive for every style comes with it.
Only a Raging Echoes character (league type 5) has any of it; a Trailblazer Reloaded or main
character sees nothing and earns nothing. Tiers live in `league:masteries` ({ melee, ranged,
magic }), points in `league:mastery-points` (challenge key -> 1) and the counted challenges'
progress in `league:mastery-progress`.

- **Points.** The Wiki's ten challenges, a point each in any order: a giant (the Giant page's
  race, `giants` in the data), ten monsters of combat level 100+, Scurrius with no other
  damager, a monster with a Slayer requirement of 55+, TzTok-Jad, combat level 100 (checked on
  every level-up and at login), one, two and three distinct Echo bosses, and TzKal-Zuk. Kills are
  judged on `onNpcDeath` by the NPC's name, combat level or Slayer level. As captured
  (227/00075) a point flips its `league_combat_mastery_point_unlock_N` varbit (11585-11594),
  raises `points_earned` (11584) and `points_to_spend` (11583) and shows the green game message.
  The [Echo encounters](../../docs/echo-bosses.md) publish committed distinct-boss progress;
  Raging Echoes earns those three mastery points from it, with saved-state catch-up at login.
  Live gives each point with its unique-Echo task (rsprox 89 t5351, 95 t11114, 1754 t5637: 1, 2 and 3 unique).
  Sol Heredit's Echo and league-specific encounter stats/models remain unimplemented.
- **The interface, as captured.** The league side panel's mastery button (656:32) opens
  `league_combat_mastery` (311) as the main modal with `if_setevents` on its clickzones (311:36,
  0-18), menu frame (311:78, 10-18) and style tabs (311:73, 0-26), then runs 3186 on the panel's
  highlight (656:31). A tab click sets `league_combat_mastery_tab` (11596, the slot / 9); a
  clickzone click sets `league_combat_mastery_last_viewed` (11595) to its slot (Melee 0-5, Ranged
  6-11, Magic 12-17; 18 is nothing) and runs 7674 with 17 components, the node's struct (the
  cache's: Melee 1165-1170, Ranged 1171-1176, Magic 1159-1164) and its tier's passive struct
  (1153, 1154, 1156, 1155, 1157, 1158, the order the captured views used). Confirm (311:71)
  unlocks the viewed node: the style's progress varbit (11580-11582), `points_to_spend`,
  animation 8524, `league_5_mastery_unlock_spot` (3045) at height 92, the modal closed, sounds
  4215/4211/4213/4212 at 8/44/80/104. Close (311:76) closes it. Clicks count only after the button
  opened it. Login also sends `league_combat_mastery_tutorial` (17553) = 5 as both recordings
  did. The cache carries this league's masteries, so nothing is sent as struct overrides; script
  2524 before the open is not sent, as for the relic interface.
- **The checks.** A Raging Echoes character, a real tier, not yet unlocked, the previous tier of
  the style, a point to spend. Refusals are game messages of ours. Unlocks are permanent.
- **The masteries** (the Wiki's numbers in the data; `leaguemasteries/Melee|Ranged|Magic|AttackRate.LeagueCombatMasteries.js`):
  - The roll effects (Melee I, an echo's roll, Ranged I, Magic I and IV) act on the core's new
    `combat:hit-rolled`: the undefended roll and the range it came from, before protection
    prayers, shields and incoming-damage modifiers reduce it, which then apply to the result.
  - Melee I: a quarter of landed hits roll again and keep the higher. Melee II: a tenth of melee
    attacks on an NPC queue an echo a tick later, an ordinary melee hit of its own accuracy
    rolled from half the max hit (a special armed since the swing neither shapes it nor is spent
    on it, and stays armed), queued as any hit (its guards and XP), with the captured echo
    projectile (3186/3187, alternating). Melee IV:
    a twentieth of landed hits heal 40% of their damage. Melee VI: echoes on a fifth, and an
    echo may echo in turn, up to eight in a row.
  - Ranged I: a landed roll below 30% of the max hit (with Ranged II's bonus on it) becomes 30%.
    Ranged II: each attack after the first raises the max hit another 5%, back to nothing after
    +20% (counted on the attack's first accuracy roll of a cycle, which comes before the max hit
    is asked for a normal attack and for a special alike). Ranged IV:
    every fifth landed hit heals 5 a hitsplat. Ranged VI: a ranged roll against an NPC is forced
    accurate (an immune target still takes nothing).
  - Magic I: a landed roll above 90% of its max hit (the target's own: a barrage's secondary
    targets have theirs) deals 50% more. Magic II: +5% max hit for
    every idle tick between two magic attacks, up to +40% (our reading: the gap less the attack's
    own tick, noted on the cast's first accuracy roll; the first cast since login takes the cap;
    the Wiki does not say). Magic IV: a roll above 90% heals 10% of the damage when it
    lands. Magic VI: +1% max hit for every 100 hitpoints the target has, up to +10%, added to
    Magic II's, and a target with fewer hitpoints than the max hit (before Magic I, Wiki) takes
    the max hit. The max-hit changes ride the core's `combat:magic-max-hit` request.
  - Tiers III and V: the style's attack rate x0.8 rounded down, or x0.5 rounded down from five
    ticks and up below (`onAttackSpeed`, after the weapon's or spell's own speed, never under a tick).
- **The passives** (`Passives.LeagueCombatMasteries.js`), live once any style reached the tier:
  1 a 95% roll keeps the runes (`magic:rune-saving`), the staff's charge (`combat:consume-charge`)
  and the ammunition (the ranged ammo handler claims the decrement, so nothing is used or
  dropped; a blowpipe's dart and Dizana's quiver ask `ranged:ammo-saving`, a blowpipe's scale
  `combat:consume-charge`; a chinchompa is always spent, as recorded);
  2 every heal +20% (the core's new `stats:heal`, emitted by `Player.setHitpoints`
  whenever hitpoints rise: a raised heal reaches full hitpoints at most, an overheal keeps its own
  target); 3 the three attack rolls x2 (the accuracy modifiers); 4 damage taken -15% (the
  incoming-damage modifier). The cut is rounded down, not the damage left, so 1 to 6 are not cut and
  7 becomes 6. In Leagues V recordings of characters past tier 4, 6 and 12 stand out among 27,123
  damaging hits (2,426 and 959, against 1,547 5s and 510 11s): 6 is what 6 and 7 become, 12 what 13
  and 14 become. Rounding the damage down would double 5 and 11. Hits of a known size in Grid Master,
  which has the same passive, agree: the bears' orb of 5, 20, 35 and 50 came as 5, 17, 30 and 43
  (docs/wilderness-bosses.md); 5 Prayer restores x1.25 (the core's new `skills:restore`, emitted by
  `SkillManager.increaseCurrentLevel`, whose cap stays the caller's: prayer and restore potions,
  the Prayer plugin's bone restores, Doom's holy water and the Theatre's entry go
  through it; enchanted bolts, a few specials and the Falador shield set the level directly and
  are not raised); 6 60% Prayer penetration:
  the roll bypasses the target's protection prayer and the damage then takes 40% of the usual
  reduction (0.6 + 0.4 x the core's constant).

### Shops that never deplete (Leagues VI)

`league/ShopStock.LeagueMode.js`, data `leagues.json` `shopStock`: "Most shop stock will not
deplete" (Leagues VI's news posts, the Wiki's guides). A league character's purchase leaves the
shop's own stock as it was (`shop:keep-stock`), and a sale adds nothing (the same event with
`selling: true`, ShopManager.sellItem): 237/01102 sold 21 sapphires to Toci's Gem Store, whose
stock stayed 3, and the 10 general-store opens in the Leagues VI recordings show only base stock.
Only stock main characters sold still goes, down to the shop's own amount. Every league buy in
the recordings (39 shops, 600+ buys) left the stock unchanged; the exceptions "most" implies are
not recorded, so there are none.
Trailblazer Reloaded (4) keeps stock the same way (Wiki: "shops will restock after every transaction").
Trailblazer League (2) adds 2kg granite to Trader Stan's Trading Post at Port Khazard and Catherby (the Wiki's trivia; the amount, 5, is ours).

### Echo orbs (Leagues VI)

`league/EchoOrbs.LeagueMode.js`, data `league-echo-orbs.json` (Wiki: Demonic Pacts League/Echo
bosses and echo equipment, Echo orb). Each region's regular boss drops its echo orb: Cerberus
(Asgarnia, 1/50), the Kalphite Queen (Desert, 1/30), the Dagannoth Kings (Fremennik, 1/30), the
Thermonuclear smoke devil (Kandarin, 1/50), the Grotesque Guardians (Morytania, 1/30), the
Corrupted Hunllef (Tirannwn, 1/15, in the reward chest), the King Black Dragon (Wilderness, 1/30),
Hespori (Kourend, every kill) and Amoxliatl (Varlamore, 1/40). The orb is certain once the kills
since the last one reach the rate (the Wiki: "guaranteed to drop at the expected kill count").
A kill through NpcDrops is rolled on `npc-drops:add`; the Gauntlet's chest passes
`source: "Corrupted Hunllef"` on its `npc-drops:roll`. As 237/01158 shows, the smoke devil's orb
lands on the floor with the rest of the loot, the Hunllef's goes into the pack from the chest, and
the killer sees `<col=005f00><name> received a drop: Kandarin echo orb</col>`. On the floor the orb
stays the killer's and lies 18,000 ticks (the capture's `despawn=18000, ownership=self,
neverturnpublic=true`; the loot beside it shows `reveal=100, despawn=200`): the drop
carries data `ground` (`{ goesGlobal: false, despawnDelay: 18000 }`), which NpcDrops' `placeDrops`
lays over the placement's options for that drop only. The Gauntlet's chest passes the same
options on when a reward overflows a full pack onto the floor.

Each boss's own entrance emits `echo-boss:entry` `{ player, boss, enter, handled }` just before
it lets the player in: the Iron Winch's Turn (after its task check), the Queen's roped tunnel,
the Kings' ladder (Standard and Slayer), the smoke devil's crevice going in, the Roof Entrance
(after its key and task checks), the Corrupted Gauntlet's entrance (before its checks, as live
asks with a full pack), the King Black Dragon's lever in the spider room, Hespori's cave in the Farming Guild
and Amoxliatl's door. A league character carrying that boss's orb (Wiki: in the inventory; not
used up) gets the captured menu, "Fight the Echo of the Thermonuclear Smoke Devil?" /
"Fight the Echo of the Hunllef?" with "Yes." and "No.": No goes in as without the orb, Yes calls
`startEchoFight(player, boss)`, which asks the boss's plugin to start its private Echo encounter.
The player keeps their orb. See [Echo bosses](../../docs/echo-bosses.md) for the current encounters
and remaining combat differences.

#### Ours (echo orbs)

- The menu titles of the seven bosses with no capture follow the captured pattern
  (`titleOurs` in the data).
- No continues the normal entry. The answer comes later than the click, so normal entry proceeds
  only while the player is still on the tile the menu
  opened on, logged in and alive, and each entrance asks its own rules again (the winch's and the
  Roof Entrance's task, the Kings' Slayer task, the Queen's rope still tied, Amoxliatl's quest and
  open chamber), with the usual refusal and without asking about the orb a second time.
- The drop line goes to the killer only (live's audience for it is not known).
- The three Dagannoth Kings share one kill count toward the Fremennik orb, each king's kill
  rolling it.
- An orb can drop again once one is owned, and the count starts again after each orb.
- Hespori and Amoxliatl are matched by id, so the quests' versions of them drop no orb; the other
  bosses by name (an echo variant added later must be kept out of these lists: the Wiki gives the
  orb to the regular boss only).
- The Cerberus winch and the Grotesque Guardians' entrance keep their Slayer task rule with the
  orb (the Wiki waives the task only for the echo smoke devil); the Kalphite Queen's rope and the
  winch's Peek never ask.

## Demonic Pacts

`Pacts.LeagueMode.js` (units in `leaguepacts/`), data `plugins/modes/data/league-pacts.json`:
Demonic Pacts' pact tree (Wiki Demonic_Pacts_League/Demonic_Pacts). Only a Demonic Pacts
character has it; other plugins ask `league:pacts` { player } (pacts, earned, spendable, resets)
and `league:pact-effect` { player, effect } (an effect varbit's gameval name -> value).

- **The tree is the cache's**: DB table `talent_tree` (216), 132 rows in row order, each a node
  whose index is its bit in `combat_mastery_perm_0..5` (bit index % 32), with `linked_nodes` and
  `effect` [effect id, value]. The table names no varbit, and the ids are not the varbits' order,
  so the data's `effects` maps each of the 73 effect ids to the `talent_*` varbit its text
  describes; the recordings confirm 18 of them (237/01098, 01158). A node's value adds to its
  effect's varbit (`talent_prayer_pen_all` 25 -> 50 -> 75; an NPC whose own content keeps its prayer asks for the share with `combat:npc-prayer-penetration`,
  mostly through `plugins/combat/PrayerPenetration.js`: that share of every prayed hit lands, and the
  accuracy roll is untouched). The combat masteries' 60% answers the same event. Each node costs one point. The node
  values are the numbers the texts show, and the Wiki's agree with every one.
- **The screen**, as recorded (237/01098, 01102, 01149): View Demonic Pacts (656:32) closes the main
  modal, runs `league_border_pulse_stop` (3186) on the mastery highlight, mounts `talent_tree` (647)
  in the floater, sends its events (frame 647:5 slot 11 OP1, data_layer 647:11 IF_SCRIPT_TRIGGER,
  perm_floating_panel_content 647:20 OP1 + IF_SCRIPT_TRIGGER), then `talent_tree_init` (7892) [1]
  and script 9397. A second click while it is open: "The Demonic Pacts interface is already open."
  The frame's slot 11 closes it.
- **A buy** is Apply Changes, the data layer's script trigger: one int array of the selected
  nodes, its length as a plain varint and each node zigzag-encoded like any int (237/01098:
  `[1, 126]` set bit 63; 238: `[2, 88, 94]` bought nodes 44 and 47). The web client wrote the
  nodes unsigned until it matched (node 63 arrived as 63, which the server refused). Each is checked in the order selected (a later one may link to an
  earlier one), and each sends its own varps and effect; the unlock below plays once. The first pact must be the central one
  (node 0); later ones must link to one held, with a point left and fewer than 40 spent. Then, in
  the recorded order: `talent_points_spent`, the unlock bit, the effect varbit, human_relic_unlock
  with `leagues_6_mastery_unlock` at height 92, `pvp_icons_comlevelrange` (5224) with the combat
  level, the tree closed, sounds 4215/4211/4213/4212 at 8/44/80/104, and the tree again five ticks
  later. `league:pact-unlocked` { player, node, effect } follows.
- **A reset** is the panel's script trigger (237/01158): the messagebox "Are you sure you want to
  reset your pacts, this opportunity might not arise again.", then "Reset Pacts?" Yes / No; Yes
  uses a reset and clears the bits, the points spent and every effect varbit: "Demonic Pacts have
  been reset, you have N points to spend." Without a reset or a pact our own line says why.
- **Points and resets** (Wiki; 237/01098, 01158, 04052, 238/01219): a new character has no point
  and the two free resets, both flagged (`talent_free_reset_1`, `_2`). Every pact task (the
  catalog's `pactTask`, 79) adds a point on `league:task-completed`, after the task's own line: the
  earned varp, then "Congratulations, you've earned a Demonic Pact! You now have N Demonic Pacts to
  spend." in 229628 ("1 Demonic Pact" for the first point earned, as 237/01098 shows; plural
  otherwise, even at 1). The tutorial's two points are two of these tasks, Open the Leagues Menu and
  Complete the Leagues Tutorial, as recorded. A reset task (data `resetTasks`) adds a reset after
  its point: `talent_resets_available`, then "Congratulations, you've earned a Full Pact reset! You
  now have N Full Pact resets" ("Full Pact reset" at 1). The Hueycoatl's first kill
  is one since 23 April 2026 (Wiki; it also sets `talent_huey_pact_reset`), and three come from
  echo bosses (Wiki): the 1, 2 and 3 unique-echo-boss tasks (237/01140, 01144, 01158). Each
  pays once. Saved in `league:pacts` (node indices), `league:pact-points`, `league:pact-resets` and
  `league:pact-rewards`; every login resends the tree in the recorded order (237/01170, 238/01223):
  earned, the free-reset and Hueycoatl flags, the resets, spent, the unlock varps, the effects.
- **The tutorial's pacts page** runs the recorded walkthrough in the tree (647:14): three steps, the
  last waiting for the central pact; the tree comes back with two more, then the next page.
- **The effects** (`leaguepacts/General|Melee|Ranged|Magic.LeaguePacts.js`; each unit's head
  lists its effects, hooks and readings): every one of the 73 reads its value from
  `Common.effect(player, varbit)`, so what a pact gives is the node values the client also shows.
  Shared within the plugin: Regenerate (General: `magic:spell-cost`/`magic:rune-saving`/
  `magic:cast-committed` for runes, `ranged:ammo-saving` per shot, `combat:consume-charge`) emits
  `league:pact-regenerated` { player, kind rune | ammo | charge, itemId, weaponId?, amount, combat,
  target?, special? }, which the element pacts (Magic), the staff-charge rune pacts (Magic) and the regen
  echo (Ranged) hear. The ranged echo accepts regenerated ammo and charges from the currently
  equipped, registered ranged weapon identified by `weaponId`; melee/magic charges and stale
  item IDs cannot trigger it. It rolls once per Regenerate event, even when more than one copy
  is returned, and retains the NPC-only, ordinary-attack and pact/profile restrictions. The
  actual Bowfa charge owner has a producer regression, alongside registered-weapon contract
  cases in `league-pacts-ranged.test.cjs`; Wiki [Demonic Pacts](https://oldschool.runescape.wiki/w/Demonic_Pacts_League/Demonic_Pacts)
  (the 23 April 2026 change explicitly includes crystal/corrupted bow Regenerate).
  Every pact heal goes through `league:pact-heal` { player, amount } (General,
  overhealing up to `talent_overhealing_via_talents`); a Ranged echo is Ranged's, also fired by
  the two-handed melee pact over `league:pact-ranged-echo` { player, target, source }. Each small
  damage node's "+10% accuracy in all combat styles" is applied by its own style's unit (7 Magic,
  14 Melee, 15 Ranged); General has the +% accuracy pact. PvP (Wiki): stat boosts, attack speed
  and melee range apply against players; Thorns, Echoes, Blindbag, reflect and the hit-forcing
  pacts do not. Read as its rule ("effects like"): every pact that changes a stat (accuracy, max
  or min hit, strength, speed, range) applies, and no other effect of hitting or being hit by a
  player does: no extra light-weapon hit, spec energy (on hit or from range), distance or block
  heal, water heal, fire burn, earth drain or forced air max hit. The self-only Regenerate, free
  specials and Prayer restore still work. Thorns pays combat XP for its damage like a melee hit, on the tick the NPC's hit
  lands: the current melee style's skills and Hitpoints, or Attack with a weapon that is no melee
  weapon or while autocasting, whatever style came before (rsprox captures, Leagues VI: 237/01104,
  237/04057, 237/04099, 238/04142); its second hit pays too (ours: no capture on real stats shows it).
  Off task, Thorns does not hurt a task-only monster (`slayer:task-only`): after the task ended its
  hits still landed with no Thorns hit and no XP (237/04091 t8386, 237/04092 t389-397, 237/04066
  t1137), while araxytes outside the task-only part kept taking it (local 1001310 t32972-32973).
  A recoil ring still hurts one off task (ring of suffering in the task-only Wyvern Cave: 231/03038
  t13-14, 231/03040 t22057-22058 and t22103-22104), so the rings are not held back, nor the
  reflected hit, which bounces damage the same way (ours: no capture).
  How they show, as live does (238/04190: Thorns, its double hit, shield reflect and the block
  heal): a reflected hit is hitsplat 18 on the player (its pair 19 for others) with
  `leagues_6_fire_shield`; Thorns and the reflected hit are the player's max hits (43: fixed damage
  is its own maximum, within the max hit settings; 1140 shows Thorns as 43 too); a block heal is a
  heal splat (6) of what it healed with `leagues_6_health_regen` (the ring alone at full or capped hitpoints: 237/04092), never for a reflected hit's 0 (29 of 29
  reflects alone; no cooldown: block heals come on consecutive ticks). Not matched yet: 04190's hitsplat
  67 (always 3, beside a 0 or a heal), the distance heal's splat, and `leagues_6_sigil_of_life`.
- **Readings of ours** (the units' heads list every one): an off-hand is any shield-slot item,
  shields included (the Wiki's Off-hand page is the shield slot table); shields go by name for
  Thorns and reflect, and Dinh's bulwark by its bulwark weapon interface, so the "Crate of
  shields" prop is not one; min-hit pacts act only on hits past accuracy (a miss stays 0, as
  237/01098 shows; a landed hit is at least the minimum even above the max hit, as it shows too: 3
  at Strength 1); the fire burn is
  Burning claws' burn, and the fire spell's bounce (its projectile from the target to up to two
  targets within 3 tiles, 2 ticks: rsprox 4086 t4164-4167) rolls its own accuracy and damage and does not
  bounce again or launch a quadrant/Twinflame second spell. The original quadrant cast's two hits
  each bounce; its bounces use engine height 31 for the recorded wire height 124. Target selection
  keeps local-list order (live's selection policy is unrecorded); a Regenerate proc saves the whole cast's runes; the crossbow pact's
  echo chance is a roll of its own; the two-handed melee echo rolls only on an accurate, damaging
  hit (the text's "when hitting") and takes the crossbow echo pact's chance, as it counts as a
  bow, crossbow and thrown attack; chinchompas (category 7) count as thrown weapons; a pact
  counting an Ancient family as an element does so for every elemental effect (weaknesses, tomes,
  amulets, fragments) through `elemental-spells:element`, not only the pacts; a weapon's own
  spell is no family and keeps its own handling (the Fang of the hound's Flames of Cerberus keeps
  its fire weakness, without an elemental amulet, fragment or tome); PvP beyond
  what the Wiki names (it says stat boosts, attack speed and melee range apply and Thorns, Echoes
  and Blindbag never do).
- **The core hooks** the pacts need, generic: `registerMeleeStrengthBonusModifier` (the prayer-bonus
  and Strength-level pacts add melee strength bonus as the max hit is worked out, so specials and
  the hit modifiers after it scale it) and `registerRestingLevelModifier` (the Defence pact's
  permanent, visible boost: decay and restoration settle at base + boost, as 237/01170 and
  238/01219 show Defence 114 with 99 and 15). Both are in the generic hooks table under Events.
- **Not here:** live's second free reset given
  later to characters that already played ("Yama has taken kindly...", 238/01219) and its one-off
  points for tasks done before 23 April (`talent_extra_retro_*`, 237/01167): a character here
  earns those from the tasks. Regenerate reaches the abyssal tentacle (Wiki, 6 May 2026);
  Dizana's quiver's stored ammunition rolls as worn ammunition does (Wiki,
  Update:Leagues VI Changes: "Ammo fired from Dizana's Quiver will now regenerate correctly"). The Gauntlet's crystal and corrupted bow and staff (Wiki, 23 April says
  they regenerate), salamander tar, the charged bows without modelled charges, and the rune pouch
  (no event adds a rune to it) remain outside here.

### Echo equipment: Infernal tecpatl, Shadowflame quadrant, Devil's element, Lithic sceptre, Crystal blessing

Wiki: [Demonic Pacts League/Echo bosses and echo equipment](https://oldschool.runescape.wiki/w/Demonic_Pacts_League/Echo_bosses_and_echo_equipment)
and each item's page. How the echo bosses drop them: [Echo bosses](../../docs/echo-bosses.md), Loot.

- **Infernal tecpatl** (`combat/MultiHitWeapons.plugin.js`, `combat/specials/InfernalTecpatl.SpecialAttack.js`):
  two independently rolled half-max hits, its cache swing and sound; 10% demonbane
  (`combat/effects/Demonbane.EquipmentEffects.js`, a Demonic Pacts character only); Brand, 50%
  energy, four hits at +25% accuracy and max hit.
- **Shadowflame quadrant** (`items/ShadowflameQuadrant.plugin.js`, `items/ElementalStaves.plugin.js`,
  Autocasting): the four elemental runes, every spellbook's autocasts, a second standard elemental
  spell for 40% of the first's damage, and spells counting as the target's weakness (with the
  Devil's element, that weakness plus its 30%).
- **Devil's element** (`items/DevilsElement.plugin.js`): +30% weakness to every element on every
  target, through `added` on `elemental-spells:weakness` (Common.ElementalSpells), and the four
  elemental runes from the shield slot. The Demonic Pacts pact keyed on a weakness to air counts it.
- **Lithic sceptre** (`items/LithicSceptre.plugin.js`, `combat/specials/LithicSceptre.SpecialAttack.js`):
  a powered staff with the captured cast, impact and splash; body and earth rune charges and the
  captured Check line; Shatter stacks in varbit `lithic_sceptre_shatter_stacks` (one an attack as
  its hit lands, a splash too, up to 14, one lost every 50 ticks out of combat, all on a teleport
  or on joining an instance, through the private area's `private-area:entered` { player, area });
  Explosive Shatter fires from the bar at the target for 5 stacks and no energy, with the captured
  look and refusal line, only at a target the sceptre's cast may attack and reach (the ordinary
  attack permission, then range and line of sight).
- **Crystal blessing** (`items/CrystalArmour.plugin.js`): crystal armour's accuracy and damage bonus
  for melee and powered staves, and +20 magic attack and +2% magic damage a piece, which Tumeken's
  shadow multiplies.
- **Per league:** the Devil's element's +30% weakness, the crystal blessing's magic bonuses and the
  tecpatl's demonbane are the Demonic Pacts versions, so they apply to a Demonic Pacts character
  only (`items/EchoItems.js`). Raging Echoes and Grid Master have their own (Wiki, past appearances):
  the Devil's element gives infinite elemental runes and doubles the weakness a target already has,
  adding none (`inRagingEchoes`, `inGridMaster`); the crystal blessing, in Raging Echoes only (Grid Master
  had none), works for melee only (`inRagingEchoes`; tests/echo-equipment-captured.test.cjs). The
  items' own attacks, charges and specials work for whoever holds the item, as the quadrant and the
  tecpatl's double hit already did.

**Ours** (no capture or Wiki source):
- Brand's damage split over the accurate hits (the first accurate roll shared out, at least 1 a
  landed hit); its animation is the cache's `human_infernal_tecpatl_spec`, whose frames carry
  its four sounds, so no other sound is sent.
- The sceptre's charge, uncharge and empty messages and the Uncharge prompt; a stack lost "out of
  combat" means while the player has no combat target.
- Explosive Shatter: the 3 tiles counted round the target; the magic part as the spell's roll
  times 1.5; the typeless part as a uniform roll up to 75% of the max hit, raised to 10, that never
  misses; one sceptre charge a use; nothing happening, and nothing spent, with no target the cast
  could attack and reach.

**Not covered:** the quadrant and the tecpatl's double hit staying open to any character, as they were;
the Lithic sceptre's flask of fervour rule (the flask's explosions are its own hits here, so no
charge is taken anyway).

### Echo equipment without a Leagues VI capture

Five echo boss uniques (Wiki: Demonic_Pacts_League/Echo_bosses_and_echo_equipment and each item's
page). Their effects are a Leagues VI character's only (`league:profile` 6); elsewhere each is the
plain weapon or helm its cache stats make it. How they drop: [Echo bosses](../../docs/echo-bosses.md), Loot.
Only King's barrage shows in a Leagues VI recording, and only its shot (rev 237, another
player's: the projectile, the impact spotanims and sound); the Drygore blowpipe was recorded on
Raging Echoes (rev 227-235), the same item without the burn, and its loading, Check, attack
animation and dart projectile follow those recordings.

- **Fang of the hound** (`items/FangOfTheHound.plugin.js`, `specials/FangOfTheHound.SpecialAttack.js`):
  each landed hit has a 5% chance to cast Flames of Cerberus, a fire hit of base max 10 that needs
  no accuracy roll, raised by magic strength and the target's fire weakness, and a fire spell to the
  element pacts: the hitpoints-for-damage pact counts it as a cast (`league-pacts:weapon-cast`; ours, the
  Wiki says only that it "benefits from pacts"), and the burn pact's bounces show the Flames where they
  hit. Ferocity (50%) is an instant hit, one a tick, that always casts it when it lands.
- **Nature's recurve** (`items/NaturesRecurve.plugin.js`, RangedData `NATURES_RECURVE`): fires
  arrows up to dragon; half its landed hits restore Hitpoints and Prayer by 10% of the damage,
  rounded up, never above 99 Hitpoints, and not from a pact echo.
- **V's helm** (`items/VsHelm.plugin.js`): a Slayer helmet (i) (`slayer:helmet`); 5% of hits of 1
  or more deal 0 with "V's helmet fills you with energy." (Wiki), and the next special within 60
  seconds costs no energy (`combat-special:cost`), shown by `league_v_helm_special_active`; it does
  not stack.
- **King's barrage** (`items/KingsBarrage.plugin.js`, RangedData `KINGS_BARRAGE`): fires bolts up to
  dragon; two hits an attack at half the max hit each, the bolt and an ice bolt that freezes for 24
  ticks (Toggle-Freeze, with the Wiki's two lines), regenerates no rune and gives Magic XP; with
  the ice-as-water pact the ice bolt takes water weaknesses and the water pacts
  (`combat:ranged-ice-*`, Ranged.LeaguePacts.js). Full damage to the Corporeal Beast. Each attack
  sends one `vfx_kings_barrage_projectile` (start 41, angle 5, progress 70, heights 145 -> 124),
  which ends with the hits: 15 client cycles plus 30 a tick of the crossbow's landing delay (45 at
  1-2 tiles, 75 at 3-8). On a Leagues VI character `vfx_kings_barrage_impact` (slot 1) and
  `ice_burst_impact` (slot 5, 10 cycles later) play on the target, with area sound 170 (range 10),
  timed to that end.
- **Drygore blowpipe** (`items/DrygoreBlowpipe.plugin.js`, loading in `items/ToxicBlowpipe.plugin.js`):
  darts only, never poisoned ("You can't use that kind of dart."), no scales; two accuracy rolls;
  a 25% burn on a landed hit. Against players it is as slow as the toxic blowpipe.

Ours (neither a capture nor the Wiki):
- Fang of the hound: "every hit" read as every landed melee hit; the Flames land with the hit that
  cast them, earn no Magic XP, and show `vfx_flames_of_cerberus` for the target's size; outside
  Leagues VI Ferocity is the same instant hit without the Flames. Its swing is the cache's
  `human_karambit_attack` and Ferocity's `human_karambit_spec` (the item's text calls it a dagger;
  the karambit sequences sit beside its own VFX in the cache), each with its sound in its frames,
  so the style's swing sound is not sent.
- Nature's recurve: the restore on the hit's landing, from the health it took, up to base levels, with
  `vfx_natures_recurve_spotanim_01` on the player.
- V's helm: the stored special is used with or without the helm worn and is not kept over a
  logout; the zeroed hitsplat is the blocked (blue) one.
- King's barrage: one bolt spent an attack; the ice bolt freezes on a miss too and earns its XP at
  the bolt's rates; the ballista's swing (`ballista_attack`, `ballista_attack_pvn` against NPCs),
  the item's stance being the ballista's (`ballista02_ready`); outside Leagues VI Toggle-Freeze does
  nothing.
- Drygore blowpipe: Unload returns the darts with no prompt, as the toxic blowpipe's does (Raging
  Echoes' version had an Uncharge with a confirm instead; this cache's pipe has Check and Unload);
  a pact echo does not burn; picked-up darts go into a carried pipe loaded with them, as the
  toxic blowpipe's do.

## Areas

Demonic Pacts Waystones and their root decorations are placed from RSProx rev 237:
Varlamore (1098), Karamja (1102), Tirannwn (1105), Kandarin and Morytania (1149).
Asgarnia, the Fremennik Province, the Kharidian Desert, the Wilderness and Great Kourend
stand at the Wiki's pins (Waystone (Demonic Pacts League)), which match those five tiles
exactly; no recording reaches them, so their rotations are ours.
Channel opens the Areas map. The region-specific Channel option opens that same map on the
stone's area as a fallback. The area teleport remains available from the Leagues panel.

`AreaUnlocks.LeagueMode.js` (units in `leagueareas/`), data `plugins/modes/data/league-areas.json`.
A Trailblazer Reloaded character starts in Misthalin and Karamja (the Wiki's start; live unlocks
Karamja free during its tutorial, which this server has none of for that league). A Raging Echoes
character starts in Misthalin alone and picks Karamja free during the league tutorial, whose areas
page waits for it (`firstPick` at 0 tasks; Wiki Raging_Echoes_League/Areas, recording 227/00196).
Each then picks up to three more areas as its
completed tasks reach the league's thresholds: Trailblazer Reloaded 60, 140 and 300 tasks from
Asgarnia, the Fremennik Province, Kandarin, the Kharidian Desert, Morytania, Tirannwn, the
Wilderness and Kourend; Raging Echoes 90, 200 and 400, Varlamore among them (Wiki). Only the next
slot can be filled, a pick is permanent, and the unlocks live in `league:areas` (area ids in
unlock order). An area the league does not offer (Varlamore on a Trailblazer Reloaded world) stays
locked for good.

**Demonic Pacts** (Wiki Demonic_Pacts_League/Areas, recordings 237/01098, 01102, 01104, 01107,
01149) starts in Varlamore alone; Misthalin is never open, while Zanaris and the Abyssal Area are
open from everywhere (overrides with `area: null`). Its first unlock, at 80 tasks, must be Karamja
(`firstPick`; any other area shows the details' message state with our line, the refusal live
gave was not captured), then three picks at 200, 300 and 450: the cache's own thresholds (structs
5971-5975). The unlock plays Raging Echoes' spotanims, as recorded, and the area teleport its own
cast (`leagues_6_home_teleport_player_01..08` every three ticks from +1, landing at +23). An
area's quests complete on its unlock's +14 tick (237/01098's Karamja), the starting Varlamore's at
the league's start: the data's `quests`, each area's Wiki list (Demonic_Pacts_League/Areas/<area>)
with the quests they need nested under them, completed in reverse through LeagueMode's
`league:complete-quests` { player, quests } as a Shattered Relics pack is (no XP, rewards kept;
Recipe for Disaster's rescues through that quest, its "Another Cook's Quest" left out). With them go the area's Achievement Diary tasks
(`diaryTasks`, the Wiki's lists matched to the diaries plugin's task keys by their text; the
Desert elite Kalphite Queen head and the Wilderness easy earth warrior have no task there) over
`diary:task`, before the unlock's own line as recorded, and its Combat Achievements
(`combatAchievements`, by name) over `combat-achievements:complete`. Trailblazer Reloaded's and Trailblazer League (2020)'s areas carry
`diaryTasks` too, and so do Raging Echoes', completed without the "Well done!" lines (`announce: false`; rsprox 227/00196
tick 93, Karamja); its Desert leaves out the Kalphite Queen head, which the Wiki completes on receiving the head. A league's `tasks` (area id to task ids) are completed with the area over `league:complete-task` (`gift`, so a task filed under a locked area still counts), after the area's line, and again at each login: Demonic Pacts' Thurgo pie (Asgarnia), rum (Morytania) and aether runes (Kourend), Wiki 23 April 2026; Raging Echoes' Conrad King (Kourend) and Garden of Death (Desert), 10 December 2024. Reloaded's were matched by hand from its area pages ("Pickpocket Movario" was replaced by the pylon task in 2024; the Fremennik elite "Kill the generals" is the plugin's `kill-the-generals-of-armadyl-bandos-saradomin-an`); 2020's were matched against the diaries plugin's task keys by the tasks' text ("Pickpocket Movario" has no diaries task and has no row; the Fremennik elite "God Wars Dungeon Generals" is the same plugin task). Both are given with the area's quests. A character who already had the area gets the ones not yet done at login. A character born in
Varlamore is treated as having visited it: `varlamore_visited` (the varbit the fairy rings'
AIS/AJP/CKQ and the charter ships' Varlamore routes gate on) is set at creation, saved in
`league:varlamore-visited` (varbits are not saved) and sent again at every login, so a character
made before the rule gets it too; any other character's first visit still comes from the
quetzals' first Fortis landing.

**Items an area gives.** Unlocking the Fremennik Province puts a pair of ice gloves in the bank in
Trailblazer (2020), Reloaded, Raging Echoes and Demonic Pacts (Wiki, each league's Fremennik page),
with the line recorded in Raging Echoes (227/01710, 910219, 910392: "Some Ice gloves have been added
to your bank!..."), sent fourteen ticks on, just before the area's own line. A character that owns a pair gets none; smiths gloves (i) are not a pair (227/00551,
01750: the Sage gives one to a character with those in the bank). With no room in the bank nothing is added and
the line says so (ours). The Sage or Leagues Tutor gives a pair to anyone with the area who owns none.

**Collect-items.** Raging Echoes' Sage and Demonic Pacts' Leagues Tutor give a Dramen staff on every ask (the
data's `always`): all 17 recorded ones do, first of all, with one carried (227/910220 t25877, 910520
t3086, 237/01107 t5093) or up to three banked (227/910334 t2170). The spade, impling jar, both
strange devices and ice gloves come only when none is carried, worn or banked, in the same recordings. One item
shows the single item box; two or more show the first two in the double one (227/00551 t13702, 01718
t1480, 237/01098 t300). Trailblazer Reloaded's Sage, never recorded, still gives the staff only to a
character without one. Four recorded asks also gave a Locator orb (227/910298, 910466, 237/01107,
01156), one with the same areas as a character who got none (910250): what decides it is not known, so
it is not given here.

The data is `areaItems` (area id to items) in league-relics.json, under the league's `sage` or, for
Demonic Pacts, its `tutor`. The other areas recorded being unlocked in those two leagues (Karamja,
Asgarnia, Kandarin, Morytania, the Kharidian Desert, Tirannwn, Kourend) name no item.

**The way to Vardorvis.** The Stranglewood counts as Varlamore in Raging Echoes and Demonic Pacts, so
on those worlds the League Navigator (14145, `plugins/areas/LeagueNavigator.plugin.js`) takes players
between Quetzacalli Gorge (1486, 3234: 237/01098, 01105, 01140) and the Stranglewood (1198, 3450: Wiki
pin) for free, by Travel or Talk-to. No recording rides with him: where a trip lands (1486, 3232 and
1194, 3452) is ours.

**Demonic Pacts' League Home Teleport** (`leagueareas/HomeTeleport.LeagueAreaUnlocks.js`, data
`homeTeleport`; spellbook 218:5; 237/01098, 01107, 01149, 238/01248): Cast asks "Select an
option" with "Yama's lair." and "Civitas illa Fortis.", its other ops go straight there.
Civitas plays the area teleport's cast, whose steps also put `leagues_6_home_teleport_spotanim_0N`
on the caster's tile as a map graphic (the shared HomeTeleportSequence's new `mapGraphic`);
Yama's Lair sets `busy`, opens the portal (3274) on the tile, plays the fall two ticks on and
lands at +4 by the lair's exit, face down under the portal's second graphic. No cooldown was
recorded; the usual teleport rules apply.

**Automatic quests** (leagues.json `startQuests`; Wiki Demonic_Pacts_League, Auto-completed quests):
Account completes Dragon Slayer I, Druidic Ritual, Rune Mysteries and the other 13 at every login
through `league:complete-quests` (`items: false`), so a character made before the list gets them
too; none gives experience (Unlocks' hook) or items: live's new character has only its starting
levels and the starter kit (237/01098), no Air talisman, Elemental shield or Wolfbane. An area's
quests (`league:complete-quests` from the area unlocks) and Shattered Relics' packs keep their
item rewards.
Trailblazer Reloaded's areas (`leagues.4.quests` in league-areas.json, Wiki Areas pages) complete theirs the same way:
Misthalin's and Karamja's at the first login, each pick's on its unlock; the Rising Sun and Rusty Anchor bars are not.

**The starter kit** (leagues.json `starterKit`, obj gameval names): a new Demonic Pacts character
starts with what live's holds at its first login (237/01098, in slot order): the Lumbridge kit
(bronze axe, pickaxe, dagger and sword, tinderbox, small fishing net, shrimps, wooden shield,
shortbow and 25 bronze arrows, 25 air, 15 mind, 6 water, 4 earth and 2 body runes, a bucket, a pot,
bread) and a Dramen staff, nothing worn. Account gives it once, as the character joins: a league
character does no Tutorial Island (its profile has the league's onboarding instead), whose leaving is the only other kit. The
Wiki has the Leagues Tutor hand out the Dramen staff (with a spade, an impling jar and two strange
devices); with no Leagues Tutor here, the staff comes with the kit, as the recording shows it held.
The other leagues have no recorded kit, so none.

**Yama's Lair** (Demonic Pacts' start, `start` 1503, 5602; 237/01098): its 24 NPCs are world
spawns from that recording (`npc-spawns.json`, source `rsprox:237/01098`); the Glowing portal's
Leave (`YamaExit.LeagueAreaUnlocks.js`, `exit`) goes to Civitas through the shadow fade.
**Yama's stepping stones** (`YamaStones.LeagueAreaUnlocks.js`, data `stones`; 673 jumps in
237/01098, the Wiki's Yama's_Lair): no start, end or laps, a count of stones
(`league:yama-stones`, announced every tenth). The stones are the 72 placements of the loc on the
cache's map (`yarn dump:loc 13621`; the recording only played the west cluster) and the shore is
any standable tile that is not a stone. A jump reaches a stone 2-3 tiles off (4 from the shore),
else "I can't reach that!"; clicked from further off, the player walks to the nearest shore tile
within 4 of the clicked stone, and resolves on the click's own tick:
the player is on the stone with `human_yama_shortjump01`'s slide from the stone left (PlayerSession
writes an exact-move's end from the current tile, as the protocol does), and the next tick's
start clears the slide before that tick's click, so a stone a tick. The stone left burns for six
ticks (`league_6_yama_agil_fire_npc`, six at most): landing on it hits 1 with "The stone burns your
feet…" and no experience, yet counts. Otherwise 3.6 Agility experience, which the recording's
level-ups give at the starting 5x (about 18; the Wiki says 8). Each stone is the course's lap
(`agility:lap`, course `yama-stepping-stones`), for "Jump on Yama's stepping stones 666 times".

**This cache's buttons** (rev 241, as the Leagues VI recordings use them): the details' teleport
is `select_button` 512:84 and the unlock `confirm_button` 512:62 (rev 227's echo_boss_map_button
82 and confirm_frame 60 have no op on this client), and script 3668's components are rev 237's
(the data's `_rev241`). The screen opens as the other league modals do (Panels, below).

- **The areas** are the cache's: DB table `region_data` (82) gives each area its id (1 Misthalin,
  2 Karamja, 3 Asgarnia, 4 Kandarin, 5 Morytania, 6 Kharidian Desert, 7 Tirannwn, 8 Fremennik,
  11 Wilderness, 20 Kourend and Kebos, 21 Varlamore), name, the interface's shield and name
  components and its teleport hub (`area_teleport_coord`). The unlock spotanims are the cache's
  `league_<type>_area_unlock_emote_spotanim_<area>`.
- **The map** is ours, since the cache has no map-square to area table: each area lists 64 x 64
  map squares (`rects` and `squares`, map coordinates = tile >> 6) drawn from the Wiki's
  descriptions, over the cache's own map list (`CacheMaps.getRegionIds`). The lowest-numbered area
  naming a square owns it. `tilePolygons` refine named mixed squares using sourced tile-grid outlines,
  sampling each tile at its centre (`x + 0.5`, `y + 0.5`) with the crossing rule; outline edges
  are not included separately.
  The northeast Lumbridge squares use the Wiki's mainland Misthalin outline, leaving Al Kharid's
  mine outside it. Explicit underground squares include the Chasm of Tears and the Dorgesh-Kaan
  mine; they do not inherit the Desert from the unrelated surface square. A league's `overrides` reassign squares (the Stranglewood: Kourend in
  Trailblazer Reloaded, Varlamore in Raging Echoes), an unnamed underground square (map y >= 100)
  follows its surface square (the Wiki's "underground areas with an entrance in X"; Taverley
  Dungeon is Asgarnia's, the Underground Pass Tirannwn's by explicit squares; dungeons on no surface
  square of their own are named with their entrance's area: the Lithkren Vault and Fossil Island's
  Wyvern Cave with Misthalin, the Ancient Cavern with Kandarin, Waterbirth Island Dungeon's lower
  levels and the Dagannoth Kings' lair with the Fremennik Province, and in Raging Echoes the Lithkren
  Vault with the Fremennik Province, whose unlock its metal dragons need), and a square nobody
  names is open to everyone: instances, Death's Office, the POH, random events, the essence mine,
  Tutorial Island (the Wiki's accommodations). The surface-offset fallback remains an
  approximation of entrance ownership, not an authoritative dungeon map. Known approximations
  of the remaining grid: map square 44,53 (Catherby's beach and Harry's Fishing Shop) is wholly Kandarin, including White Wolf Mountain's southern slopes and the white wolves there, since the Wiki puts the mountain on the Kandarin/Asgarnia border and gives no tile outline (Asgarnia's rect starts at 44,54, whose west edge holds Catherby's wheat field, Kandarin by its own outline), the River Salve's east bank at Paterdomus with Misthalin, the Citharede Abbey and the
  Giants' Plateau east of Al Kharid (the map square holding the abbey's own cabbage field) with the
  desert while the Abandoned Mine in the square below stays Morytania, Tutorial Island's eastern
  tip with the desert. `league:area-at { x, y }` answers for any tile.
- **Enforcement** (a main character is never asked): a map-square change into a locked square
  (`onPlayerMapSquareChange`, once per square crossed, by a step or by a teleport, ladder, boat or
  dialogue) goes back to where it started when that is open (the Wiki's magical barriers, at
  square granularity), else to the league home; a respawn goes to the league home. The correction's
  own move is not treated as a new crossing. A teleport whose destination is known
  (`onCanTeleport`) is refused with a message. `player:respawn` sends a respawn another plugin
  landed in a locked square, or the world's spawn when that is locked, to the league home; the
  `onPlayerDeath` hook flags the player for that tick so a later respawn handler's landing is
  caught by the map-square rule too. Death's Office asks `deaths-office:exit { player, destination }`
  before its exit portal opens, and a locked destination becomes the league home (the respawn rule
  applied to the portal; ours, as no capture shows a locked exit). The league home is the world's spawn, or Misthalin's hub
  (Lumbridge) when the spawn is locked (this world's spawn sits on the Wilderness ditch), so it is
  always open. Within mixed squares, the synchronous `onPlayerLocationChange` hook checks the
  committed tile after occupancy and existing map-square hooks, before the movement queue continues.
  The tile briefly exists in memory before correction; this is post-commit correction, not a veto.
  A callback redirect clears stale queue directions and synchronizes the actual location as placement.
  No Area ownership or global player-tick sweep is added. A character that logs in inside a locked square (a new one at that spawn, an old
  one whose square the data no longer gives it) starts there.
- **The interface**, as captured (227/00070, 00075, 00095, 00196, 01710): the side panel's View
  Areas (656:40) opens `trailblazer_areas` (512) as the main modal with `if_setevents` on its menu
  frame (512:7, slots 10-18). A shield, a name or the name header (512:44) sets
  `league_area_last_viewed` (11693) and runs script 3668 with the area, the state and (rev 241) a
  string: 1 unlocked ("Teleport to"), 2 affordable ("Unlock"), 0 more tasks needed, 4 no slot left,
  3 a server message (an area outside the league); the texts of 0 and 4 and the refusal messages
  are the client's own (script 3676). Confirm (512:60) unlocks: `trailblazer_league_area_unlock_emote`
  8792 with the league's spotanim for the area, the modal closed, sounds 2353/2344/2330/2331 at
  24/116/241/273, and `league:area-unlocked` at once (the save is immediate); fourteen ticks later
  (the emote's length) the slot's `league_area_selection_N` (10662-10667) = the area id, the chat
  message "Congratulations, you've unlocked a new area: <col=league colour>Name</col>.", the
  interface opened again and the popup "Area Unlocked!" with jingle 281 (a logout in between
  loses only this half; the login resends the varbits). A task award that reaches the next slot's tasks shows
  "New Area Available!" with jingle 283 once and sets `league_area_available` (11695; recomputed
  at login and after an unlock, which the one capture of it did not show). The slots' task counts
  go to the client as `structOverrides` of structs 5971-5975 (param 1010, read by script 3682),
  through LeagueMode's content packet. Shield, teleport and confirm clicks count only after View
  Areas opened the interface, until it closes.
- **The teleport** (512:82 on an unlocked area): the modal closes and a home-teleport cast lands
  the player within two tiles of the area's hub, as captured (Lumbridge, Brimhaven, Rellekka,
  Canifis, Al Kharid; the other hubs are the table's). No cooldown (some ninety casts in one
  recording); interrupted like a home teleport; refused in combat (ours) and by the usual teleport
  rules. Raging Echoes plays its captured cast (`home_teleport_human_echoes_1..5` with
  `vfx_league_5_home_teleport_01..05` at +1, +4, +9, +14, +18 ticks, landing at +21,
  `HomeTeleportSequence`'s `cast` option); Trailblazer Reloaded's own was not captured, so it plays
  the standard home teleport cast.
- **Slayer** (`leagueareas/Slayer.LeagueAreaUnlocks.js`; Wiki Demonic_Pacts_League/Areas: masters
  "assign their standard task list, taking into account unlocked areas"): a master leaves out a
  task none of whose monsters spawns (npc-spawns.json) in an area the character unlocked or on a
  square the league opens to all (`area: null` overrides: Demonic Pacts' Zanaris and Abyss), a
  boss task whose boss is in a locked area or missing from the Slayer guide's table (Culling
  Spree's `bossAreas`; the Shellbane Gryphon and the Maggot King) and a Konar area whose box is
  locked (`slayer:task-available`). A square no area names (an instance such as Cerberus' lair)
  does not count. Krystilia's tasks count only Wilderness spawns. A task with no placed monster is left to
  the master (ours).
- **The tutorial's first unlock** is the Tutorial's areas section (above: Raging Echoes waits on
  stage 8 for the pick, `areasNeedUnlock`).
- **The world map's greying of locked areas** (`league:content` dataset `leagueLockedAreas`, the
  client's `game/worldMap/WorldMapLockedAreas.ts`): the live client draws it itself from state this
  server never sent (the recorded world map opens with no league packet, 227/00070 tick 258), so
  here the server sends the ground the character may not enter: whole locked map squares, and
  the locked part of the squares two areas share, to the tile. Surface only, never ground open to
  everyone (Zanaris, the Abyss), adjacent rects joined (about 225 for a new Demonic Pacts character,
  about 5 KB). It is sent with the league's content at login and again at each unlock. The client shades them dark grey (ours: no recording shows
  the colour), cut to the part of each rect that is on the map. Seen working in a browser:
  Misthalin shaded, Varlamore and Tutorial Island not. Transports that ask
  `TeleportHandler.checkReqs` or `destinationAllowed` on their landing (the ferries, charter ships,
  magic carpets, fairy rings, and since #5677 gnome gliders and spirit trees) refuse a locked
  destination with the league's line before they leave; the others are sent back on arrival by
  the map-square rule above.

## Tasks

`Tasks.LeagueMode.js` with its units in `plugins/modes/leaguetasks/`: the catalog of each league's
tasks, the triggers that award them and the cache's task list interface. A completed task is a key
of LeaguePoints' `league:tasks` (id -> points); the task's points are its tier's.


**Demonic Pacts task receipts (#7455).**

The [task requirements](https://oldschool.runescape.wiki/w/Demonic_Pacts_League/Tasks)
allow both a Jaguar and Jaguar warrior for the no-damage task. Only positive resolved damage
to any player disqualifies that individual NPC; a missed/zero hit does not. Hotfoot reports
actual cooked fish received in the inventory, bank or open Knapsack, including Endless Harvest's extra fish,
to the generic product counter (so 100 Swordfish completes that task). Rejected output does
not count; partial Knapsack acceptance counts only the accepted output, and raw fish stored before
Hotfoot processes the remainder do not count as cooking. The receipt identifies automatic cooking and does not invent a fire/range location.
This follows [Hotfoot's automatic cooking](https://oldschool.runescape.wiki/w/Hotfoot_(Demonic_Pacts_League))
and the existing product task contract; no retail capture of the 100-fish completion is claimed.

A `chop-logs` task checks Woodcutting's actual tree tile. The Tlati task accepts any successful
chop on the approximate surface peninsula, including normal trees outside the old hardwood
groves. The bounds use the [Tlati Rainforest](https://oldschool.runescape.wiki/w/Tlati_Rainforest),
[Tal Teklan](https://oldschool.runescape.wiki/w/Tal_Teklan) and
[Kastori](https://oldschool.runescape.wiki/w/Kastori) map pins and nearby landmarks. The northern
edge excludes [Auburn Valley](https://oldschool.runescape.wiki/w/Auburn_Valley). The southeastern
edge stops in the channel north of [Aldarin](https://oldschool.runescape.wiki/w/Aldarin). Tests
chop a tree on each side of the southern cut and check which one counts. The exact retail task
boundary is unknown.

The Civitas pottery task credits a successfully fired piece at either oven in the east workshop
(1764, 3094) or (1767, 3094). Both placements use rev 242 object 11601. The event identifies the
oven tile, so the same object ID elsewhere does not award credit. Opening the menu and cracking a
piece do not count.

`server/tests/league-trigger-harness.test.cjs` is a reusable harness over the Demonic Pacts, Trailblazer 2020, Trailblazer Reloaded and Raging Echoes catalogs (with the overlay's triggers): for every plain `produce`, `burn`, `prayer`, `kill`, `equip`, `eat`, `drink`, `cast`, `experience`, `enter`, `collection-log` and level task (`level`, `any-level`, `base-level`, `total-level`, `combat-level`; an `area` or `place` condition is met by standing there) it drives every name the trigger lists on a fresh character (one short of the count where a count applies, then the last) and fails by `id[index]` any that does not complete. Equip is the real wear click; equip items it does not complete are listed in `NEEDS_FALLBACK` (`task id:item name`, other leagues prefixed `type/`) and get the worn item put in the weapon slot instead: an unlisted item fails, as does a listed one that no longer needs it. Credited kills (`combat-achievements:kill`) are driven too; collection-log tasks climb one login's log per category (lowest count first, one slot short, then the slot that does it, counting linked slots through `collection-log:slots`); level tasks are driven one level short first; each kind reuses one login. Add a kind as a `DRIVERS` entry. Eat and drink go through the real inventory click; the items whose click does not complete their task (Kovac's grog: a content gap) are pinned in `CLICK_GAPS`, and tasks of a driven kind it cannot drive (the cast spellbook swap, "Gain 35 Unique Items From Beginner Clues") in `UNDRIVABLE`, so an unlisted one fails. Quests (the real quest's `complete`, or the `league:login` sweep when an area unlock already finished it), diaries (all tasks of the tier but the last silently, then the last through `diary:task`) and plain deeds (the trigger's own event with its item, `where`, `atLeast`/`atMost` and `sum` fields, a spoken line with its `step`, then `event.after`) are driven; a static check per league finds every deed event name in some plugin or core source outside `leaguetasks/`. Not driven: wearing, near, outside, source and event-field conditions, `level` and `notWhere` deeds, and the other event kinds.

`server/tests/league-kill-spawns.test.cjs` takes every kill task with an `area` or a `place` (Leagues II, IV, V and VI) to the NPCs `npc-spawns.json` really puts there: an accepted name that spawns only outside, or a task none of whose names stands inside, fails, and a plain `kill` is driven at the spawn (outside, one short, then the last). Bosses and minigame monsters their plugin spawns have their tile in `PLUGIN_SPAWNED`.

`server/tests/league-2020-trigger-groups.test.cjs` drives the Trailblazer 2020 groups the plain kinds do not: `equip-all`, `equip-any-set` and `equip-each` (every worn piece through the real Wear click, quests done), `hunt` (`hunter:success`) and `agility-laps` (`agility:lap`). It found three tasks the catalog derived as `equip-all` over one slot (the four Dagannoth King rings, the primordial, pegasian and eternal boots, the three draconic shields), which could never complete; the overlay makes them `equip-each` (and the Dagannoth King rings in Raging Echoes and Demonic Pacts, the rings and draconic shields in Trailblazer Reloaded, which the groups test also drives).

`server/tests/league-2020-trigger-groups-2.test.cjs` drives every other Trailblazer 2020 kind that has a deed event, one shared login per kind: bury, burn-food, chop-logs, gather-with, item-op, clue, bird-nest, obtain, obtain-all, coin-pouch, pickpocket and its loot, plant, prayer-restore, steal, cook, object-op, npc-op, agility-tickets, pest-control, temple-trek, plunder-chest, bank, check-health, rc-essence, superior-kills, teleport, motherlode-nuggets, open-chest, sepulchre-floor, slayer-tasks, shortcut, miscellania, pet, emote, buy, tob, ca-complete, level-up, kill-any-one, kill-each (the Dagannoth Kings and Vorkath `noLeave` ones too), the `credited` kills (a death must not count) and prayer-bonus (real prayer gear through the Wear click). Each deed is the event the producing plugin emits (each event name has an emitter in the plugins), one short of the count and then the last. Not driven: the nine catalog tasks with no trigger (the tutorial and Leagues menu, completed natively; Volcanic Mine, the slayer helm, Daeyalt shards, the runite fragment, the two Agility Arena ticket tasks and the Prince Awowogei monkey back, content that is retired, removed or not built), and any task whose trigger adds `wearing`, `wearingAll`, `near`, `outside`, `solo` or `window` (the wearing/near/outside/source/deed conditions are the other harness branch's).

`server/tests/league-task-deeds.test.cjs` exercises the native producers. It also walks the Ent
trail from the [#7455 report](https://github.com/RSPSApp/tsps/issues/7455), including running over
the first flower as an intermediate step. The first flower awards the League task and the second
activates the four-action Fletching perk. Each stepped-on flower plays its captured active
animation and the completing flower also blooms. See [Vale Totems](../../docs/vale-totems.md#ent-trails).

- **The catalog** is `data/league-tasks.json`, **generated** by `scripts/generate-league-tasks.ts`
  (`yarn generate:league-tasks [--from <dir>] [--save <dir>] [--check]`) from the Wiki's
  Trailblazer_Reloaded_League/Tasks, Raging_Echoes_League/Tasks and Demonic_Pacts_League/Tasks
  pages (one `{{TRLTaskRow}}` / `{{RELTaskRow}}` / `{{DPLTaskRow}}` template per task in the raw wikitext: name, description, requirements, tier,
  region, the Wiki's id), the rev 241 cache and each past league's era cache (below); never edit
  it by hand, change the generator and re-run it (same inputs, identical file; `--check` fails
  when the committed file is stale). A task has a stable string id (the Wiki name's slug; saves
  hold ids, so the list order is free to change), `wikiId`, tier 1-5, points (Easy 10, Medium 40
  Trailblazer Reloaded / 30 Raging Echoes, Hard 80, Elite 200, Master 400: the Wiki rows show the
  first two, the pages' per-area totals reproduce the rest, and each era cache's enum 2671 agrees),
  the client's area id (enum 3412: Global 0, Misthalin 1 ... Kourend 10, Wilderness 11, Varlamore
  21), a category (enum 3411: 1 Skill, 2 Combat, 3 Quest, 4 Achievement, 5 Minigame, 6 Other) and,
  where derivable, a `trigger`.
- **Era caches** (`eraCache` on a league; `scripts/league-era-cache.ts`). A past league's task list
  is in the caches Jagex served during it, not in ours: enum 2670 gives the league's struct, its
  param 868 the list enum (position -> task struct), and a task struct its id (873, the Wiki's id),
  name (874), description (875), category (1016, enum 3411) and area (1017, enum 3412); the tier is
  param 1852 for Trailblazer Reloaded, 2044 for Raging Echoes, and a missing param reads its default
  (Trailblazer Reloaded's "Equip a Full Angler's Outfit" has no area: Global). The generator fetches
  only the config reference table and the enum, param and struct groups of a cache pinned by its
  OpenRS2 id (`/caches/runescape/<id>/archives/<archive>/groups/<group>.dat`, CRC-checked against
  the reference table) into `server/era-caches/` (gitignored), and takes each task's name,
  description, category and area from it (`categorySource: "era"`): the text and filters the
  client showed. The Wiki keeps the tier (which must agree), requirements and the id, so a task the
  game spells differently ("Pickpocket a HAM Member", the Wiki's "H.A.M.") keeps its saved id. The
  trigger is derived from the Wiki's text only, which keeps details the in-game text drops. A rule
  only the in-game text words is shown but not enforced, because where a live capture tests one the
  league did not enforce it either: Raging Echoes' "Use the special attack of a Dragon Axe in the
  Fremennik Province" completed in Varrock (capture 227/00086), and "Reach level 10 in any skill (not
  including Agility and Hitpoints)", Trailblazer's text, on Agility 10 (rsprox.net capture
  20241209T063558). "Burn 200 Redwood Logs in Kourend" and "Fletch a Redwood Shield in Kourend" follow
  the same reading; no capture shows them either way. Two Wiki remarks the
  captures bear out shape the trigger too: "(does not require a kiteshield / Crozier)" leaves that
  piece out of a god set (a Leagues V capture completed the rune set without a shield), and
  "(actually on Waterbirth Island)" is the place ("Pick up Snapegrass from Lunar Isle" completed at
  2553,3754). Category ids are
  the same since Trailblazer; an era area id keeps its number where today's enum 3412 names it the
  same (all of these do; Kourend & Kebos is 10). The pinned cache is the league's last whose list
  is final: Trailblazer Reloaded 1642 (12 Dec 2023; its list last changed by 6 Dec, and 1677 on the
  last day is the same), Raging Echoes 2023 (15 Jan 2025; three descriptions changed by 10 Dec, and
  2028 on the last day is the same). Twisted and Trailblazer can plug in the same way (their tier is
  param 876; Twisted's task structs have no category or area, so it needs its own). The Demonic Pacts task of the same name, or
  a rule, would give 241 Trailblazer Reloaded and 119 Raging Echoes tasks another category (the
  generator reports the counts). The Trailblazer Reloaded id 1522 is on two tasks (The Frozen Door,
  Defeat Vardorvis) on the Wiki and in the cache alike, told apart by name.
- **Demonic Pacts' catalog is the cache's own list** (`fromCache: true`): this cache (rev 241) is
  the Demonic Pacts cache, so its task enum 5950 and table 118 rows are that league's. The
  generator reads them in position order: name, description, tier, area and category as the client
  shows them, tier points from enum 2671 (10, 30, 80, 200, 400), and the position as the task's
  `position`, its completion bit. Only rows marked in the league (column 34) are tasks: 1592 of the
  1593 ("Equip a Dragon Crossbow", position 1431, is not), so a task past it keeps its position,
  not its index. A missing column reads table 118's default, -1 (one task has no category). The
  Wiki's Demonic_Pacts_League/Tasks page (`{{DPLTaskRow}}`) joins by its `id`, which is the cache
  position for every row, for the requirements, `pactTask` (79 tasks that award a pact point) and
  the description a trigger is derived from (it keeps "(not including Agility and Hitpoints)",
  which the cache's shorter text drops; live counts Agility for the first level 5 and 10, rec 1098
  ticks 476 and 820, so league-task-triggers.json overrides those two); the cache's name wins where the Wiki's differs ("Fully
  clear a dense jungle", the Wiki's "Chop a dense jungle"). The client needs no overrides for it,
  so `league:content-rows` adds none.
- **The list** (`league_tasks`, 657; `data/league-task-list.json` holds every id below). As the
  cache's scripts read it (3202 -> 3204 -> 9428): the rows come from enum 5950 (position -> a row
  of DB table 118: 0 name, 1 description, 32 tier, 34 "in this league", 35 category, 36 area),
  a tier's points from enum 2671, and a task's **completion** from bit `position % 32` of varps
  2616-2631 (positions 0-511), 2808-2835 (512-1407), 3339-3342 (1408-1535) and 4036-4049
  (1536-1983) (script 9470). The cache only carries the current league's rows, so a league's own
  catalog goes in the content payload (see above) as `enumOverrides` (5950 and 2671) and
  `dbRowOverrides` (rows 300000 + league type x 10000 + position), at login and again before the
  list opens (`Catalog.LeagueTasks.js` answers `league:content-rows`; `GamemodeContentStore` and the
  cs2 `db_getfield` / `db_getfieldcount` / `db_getrowtable` ops read the rows before the cache, the
  only table reads the list's scripts make). The
  recordings never carry the completion varps, the scripts read them, so they are sent at login
  and whenever the points change (`Complete.LeagueTasks.js`, only the varps that changed). The
  task's position in its league's list is its bit.
- **The flow, as captured** (227/00070, 00067, 00068, 01710): View Tasks (656:36) opens 657 in
  the toplevel floater as an overlay (the main modal closed first) with `if_setevents` OP1 on the
  five dropdowns' option lists (7, 8, 15, 7 and 4 slots from 1: the tier, type, area, skill and
  completed enums 2676, 3413, 3414, 4105, 2677), the task rows (0 to the task count) and the menu
  frame 657:6 (10-18). A dropdown option slot N sets its filter varbit to N - 1: the tier
  (`league_task_filter_tier` 10033: slot 3 -> 2, 5 -> 4, 1 -> 0) and type (11689: slot 2 -> 1)
  picks are captured, the area (11692), skill (13340) and completed (10034) ones follow. The
  recordings are revision 227, where the lists were 657:35-39 and the rows 657:17; in this cache
  (241) the lists are the components the filter rows' scripts (3207) build each one in,
  `dropdown_tier` 657:37, `_type` 38, `_area` 39, `_skill` 40 and `_completed` 42, and the rows'
  Expand ops sit on `tasks_background` 657:18, so those take the events (the cache wins on ids;
  the recordings' components would never reach the server from this client). The client's
  scripts filter the rows from the varbits (3699; the area filter's "Unlocked" reads the area
  varbits, the areas plugin's), plus a client-side search. The filters are kept in
  `league:task-filters` and re-sent at login, as the recordings show (10034 = 1, 11692 = 13). A
  row click is the client's expand/collapse and gets no reply; the close button (657:3) closes
  the floater. Clicks count only after View Tasks opened the list.
- **The Leagues VI flow** (rev 237/238 recordings 1098, 1102, 1104, 1105; this cache's list):
  the events go out in the order tier, completed, mastery, type, area, skill, rows, menu frame.
  The mastery dropdown (657:41, enum 5944, `league_task_filter_mastery_point` 20357) is the
  pact-task filter. The rows' events end at the list enum's last key (Demonic Pacts 0-1592, the
  cache's list; Raging Echoes' recordings 0-1589, its task count, which a league we send keeps),
  then `league_task_override_task_wipe` (9404). The search bar (657:45) sets
  `league_tasks_is_searching` 17310 and `league_tasks_search_listen_for_keyboard` 17311 to 1 and
  runs `chatdefault_stopinput` (2157); the typing is the client's. A close during a search resets
  both, closes the floater and runs `chatdefault_restoreinput` (2158); every close then runs script
  9431.
- **Completing** a task (`Complete.LeagueTasks.js`, `league:complete-task { player, id }`): a league
  character, a task of its league, not yet done, and its area unlocked; the completion bit goes
  out first (the points varp's redraw then shows the tick), `league:award-task` pays the points and
  shows the popup, then the captured game message in the league's colour with the tier's name.
  **Locked areas:** "Completing a task requires its respective area to be unlocked, unless
  otherwise stated" (the Wiki's [Demonic_Pacts_League/Tasks](https://oldschool.runescape.wiki/w/Demonic_Pacts_League/Tasks);
  Trailblazer Reloaded's rows say the same per task, "Requires Fremennik area to be unlocked for task
  completion"). A task whose `area` (enum 3412) is one of the league's areas (`league:areas`'
  `areas`) and not in its `unlocked` does not complete, wherever the deed was done: "Catch a Snowy
  Knight" (Fremennik) in Varlamore or Kourend completed with Fremennik locked before this. The enum
  numbers areas as the region table does except Kourend & Kebos (enum 10, region 20). General tasks,
  areas the league lacks, Grid Master and a world nobody answers `league:areas` on are open. The
  refused deed is not lost: a count task ("Make 20 Stamina Potions") keeps counting while its area
  is locked, capped at its count, and the first counted deed after the unlock completes it (its
  progress is dropped only once the task completes; the Wiki says nothing on progress made while
  locked, this is our reading). A single-deed event task (a catch, a kill of 1) refused while its
  area was locked must be done again after the unlock. A state task (a quest, diary task, Combat Achievement, level,
  experience, worn item or collection log slot) completes at the unlock itself: `league:area-unlocked`
  runs the login sweeps again (Triggers' and Actions' `areaUnlocked`), so Trailblazer Reloaded's
  Death to the Dorgeshuun, which "Can be done without Asgarnia unlocked", pays its task when Asgarnia is. The tasks the Wiki has "Automatically completed on <area> region unlock" complete with
  that unlock, so the area is open by then.
- **Triggers** (`Triggers.LeagueTasks.js`) are data: a task's `trigger` from the generator, or from
  the hand-maintained overlay `data/league-task-triggers.json` (by league type and task id; it
  wins). Kinds: `kill { npcs, count }`, kills of any of the NPCs (by name) added up per task in
  `league:task-kills` (task id -> kills); `level { skill, level }`, `any-level { level,
  excluding }`, `total-level` and `base-level` (both leave Sailing out: no league had it) and
  `combat-level { level }` on `onPlayerLevelUp` and at login; `level-up` on any level gained;
  `quest { name }` on `quest:completed` and at login (`quest:is-complete`). A kill is credited
  from an NPC's death (`onNpcDeath`, to its killer; not to an Ironman, as every league character
  is by default, if another player damaged it, unless it is one of the Wiki's group bosses: `ironman:mode`) and from the shared credited-kill event
  `combat-achievements:kill { player, monster, amount? }` that scripted encounters emit for each
  rewarded player when no NPC dies (the Nightmare's ending transforms her) and some bosses emit
  beside the death, a singles boss under its main boss's name (Artio as Callisto); within one
  tick a task takes the larger of the two counts, so one kill reported both ways counts once and
  several kills in a tick all count. The generator derives a kill only when every NPC the task
  accepts is a cache NPC of that exact name and the description adds no place or condition
  ("Defeat a Goblin", "Defeat Cerberus 50 times", "Kill 5 Sand Crabs"; the alternatives its
  description lists join it: "Defeat Callisto or Artio 50 times", "Defeat The Nightmare or
  Phosani's Nightmare 50 times combined"; "in the Fremennik Province", "on Ungael" or Raging
  Echoes' "must be of one difficulty" leave the task unmapped, the places
  until the area unlocks exist, even for a boss with one home ("Defeat any TzHaar in Mor Ul Rek"
  is the four attackable city castes, TzHaar-Ket, TzHaar-Xil, TzHaar-Mej and TzHaar-Hur; TzTok-Jad
  and TzHaar-Ket-Rak are other tasks; "Reach a combined kill count of 500 across all God Wars
  Dungeon bosses" is Kree'arra, General Graardor, Commander Zilyana, K'ril Tsutsaroth and Nex, one
  total; "Defeat any one of the God Wars Dungeon bosses 100/250 times" is `kill-any-one`, one of
  the five reaching that count on its own, not their total); a monster whose every location line
  on its Wiki page is the task's place, and whose name the cache gives one attackable monster, is
  killed there whatever the task adds: "Defeat a Drake in the Karuulm Slayer Dungeon", the pages
  saved as `<dir>/npcs/<page>.wikitext`; a Combat Achievements monster no NPC is named after is the
  NPCs that plugin counts for it, its `monsters.json` `npcs`: the Grotesque Guardians are Dusk;
  "Help the Shayzien house by dealing with 150 Lizardmen shaman" is their kills), a quest only when
  `plugins/quests/quests` registers that name, and a level only for a known skill; its report
  lists the kill tasks it could not map. To map more: add a kind (a trigger kind is a few lines in Triggers.LeagueTasks),
  a rule in the generator, or an entry in the overlay; or have the plugin that knows the deed emit
  `league:complete-task`. Everything else in the catalog is visible and counts once mapped.
- **Conditions** on any counted deed trigger (`Actions.LeagueTasks.js`, `conditionsMet`):
  `wearing: [items]` (or `{ items }`), one of the items worn as the deed happens ("Cook something with an
  apron": a Brown or White apron; the Wiki: a Golden apron does not work), and `near { npcs?,
  objects?, options?, distance }`, an NPC or loc of one of the names, or a loc offering one of the
  options (an altar's `Pray-at`; "near an altar" takes `Pray-at` and `Pray`, so a god statue,
  shrine or statuette with Pray counts too, ours), within `distance` tiles of the player (Chebyshev, to the nearest
  tile of its footprint, same plane and instance), `outside { rects, z? }` (not in those boxes) and
  `inside { rects, z? }` (only in them: Leagues V's "Drink a beer in the Longhall", the Wiki's table pins
  3077-3080, 3439-3443; the hall's walls, 3075-3082 x 3436-3445, from the server's wall clipping: ours). An equip trigger takes the
  same conditions, checked as the worn set changes: Leagues IV's "Equip the Amulet of the eye under the
  Portal" is `inside` 3340-3350 x 3290-3300, round the portal north of Al Kharid (the box is ours).
  `catspeak: true` needs a catspeak
  amulet worn or Dragon Slayer II's lasting cat speech (`catspeak:can-understand`): Leagues IV's "Have a
  conversation with a cat" is a Talk-to on a grown cat (the Wiki: a kitten does not count). The Demonic Pacts tasks the generator could not
  word-map are in the overlay (issue 6108). The distances are fitted to rsprox.net recording 1098
  (rev 237, Leagues VI), the only one that completes them; the Wiki gives none:
  - "Cry near a child" (Cry, slot 16): cried 2 tiles from a child at tick 14398, the task at 14399; distance 2.
  - "Dance near a bard" (Dance, slot 12): no task 3 tiles from the Avium Savannah bards (tick 25550),
    completed 1 tile from one (25555); distance 2.
  - "Bow near a quetzal" (Bow, slot 2): completed 2 tiles from Civitas' quetzal (spawn 13355, a
    size-3 multinpc with no name of its own, whose forms are Renu; tick 14440); distance 2. A
    multinpc matches by the form the player sees and by its forms' names.
  - "Salute next to a statue of Quoatlos" (Salute, slot 21): completed 3 tiles from the Grand
    Museum statue's 3x3 footprint at 1719,3155 (tick 15055); distance 3.
  - "Activate a prayer near an altar": completed beside the altar at 1225,3103 (tick 9770);
    distance 2 is ours (the nearest the other tasks use).
  The other mapped deeds, each on the tick the recordings show: "Cast Home Teleport" on the landing
  (`magic:home-teleport-landed` { player, to }, from the standard home teleports and the league's
  own, 1098 tick 4444), "Light a Torch" as the torch lights (LightSources' `light-sources:lit`
  { player, itemId }, 1098 tick 16024), "Turn any Logs Into a Plank" on the sawmill choice
  (`sawmill:planks-made` { player, npcId, itemId, amount }, 1103 tick 485), "Chop Some Logs" on the
  log (1098 tick 11083), "Pet a Caique" on the peck (`caique:pecked` { player, npc }, 1098 tick
  27022) and "Pet Xolo in Civitas" on the Pet (`npc-op`, in Varlamore, area 21: the catalog names no
  Civitas place, so the Xolo of Aldarin, 1354,2951, counts too; 1098 tick 14824). "Pet Frank" (all three leagues) is the Pet of Darkmeyer's Frank, `DarkmeyerFrank.plugin.js`: "You pet the bloodveld." and the task on that tick (1757 tick 897, 1140 tick 21111). The four Varlamore
  emote tasks also count only in Varlamore (area 21), as their region says: a "Child" stands in many
  towns. Leagues 4 and 5 share the first four of these tasks and take the
  same triggers. Five more are the content's own `deed` events (docs/varlamore-small-interactions.md):
  "Milk a Buffalo" (`dairy-buffalo:milked`), "Drink from a bird bath" (`bird-bath:drank`), "Admire
  some beautiful scenery" (`scenery:admired`), "Give Oli some Stew" (`oli:fed-stew`) and "Fill a
  Grape Barrel for the Foreman" (`vineyard:barrel-handed-in`); Raging Echoes shares the buffalo, Oli
  and the barrel.
  "Unlock Free Use of the Blast Furnace" (all three leagues) is the Foreman's "A human has level 60 smithing? How extraordinary!" (`npc-dialogue:line`; 1757 ticks 22778-22780, the task two ticks on, ours: the line plays), with 60 real Smithing (Wiki requirement; our line plays at any level).
  Trailblazer Reloaded's seven "Receive a Slayer Task" tasks are deeds on `slayer:task-assigned` { master } (Turael or Spria 1/9, Mazchna 2, Vannaka 3, Duradel 5, Nieve/Steve 6, Konar 8).
  "Check a grown Cactus / Potato Cactus / Calquat / Palm / Mahogany / Magic Tree" are `check-health` on the crop. Calquat "on Karamja", Potato Cactus "in Al Kharid" and Mahogany "on Fossil Island" carry the Karamja, Desert and Misthalin areas (ours: each holds only the named patch of that crop; calquats, hardwoods and cacti have others elsewhere). The Cactus counts in any patch (the Wiki's note); the Magic Tree "in Lumbridge" has no trigger, since no Lumbridge place bounds it.
  Shop purchases are deeds on `shop:purchase` { shopName, itemId }: "Purchase a Reward From the Hallowed Sepulchre" (any item of Mysterious Hallowed Goods; 1862 tick 22483), and in Trailblazer Reloaded the Ash Covered Tome (Petrified Pete's Ore Shop) and a Saradomin, Zamorak or Guthix halo (Castle Wars Ticket Exchange): those two from the Wiki, no recording. The Ectoplasmator is Soul Wars' own purchase (`soul-wars:bought`), whose shop is not a ShopManager one.
  Trailblazer Reloaded's and Raging Echoes' "10 Skotizo Kills"-style names read as "Kill 10 Skotizo" for the kill rules, and their "subdue the Wintertodt / Tempoross" wording as the minigame completions.
  Two more had no producer at all (2026-11-30): "Pet Renu" on the headpat (`quetzals:renu-petted`
  { player, npc }; Renu.Quetzals.js now answers her Pet, which said "Nothing interesting happens.",
  1098 tick 9661; Raging Echoes shares it) and "Shoot 6 iron arrows" (`ranged:ammo-fired`
  { player, itemId, amount } from the core's payment for worn ammunition or a thrown weapon, saved
  or not; plugin-owned ammunition, charged bows and a shot `combat:ammo-saving` spared outright are
  not reported; `sum` of `amount`).
- **Small content built for its task**: the Alpaca's Shear (`alpaca:sheared`, docs/varlamore-small-interactions.md)
  and Karamja's pineapple plants (`world:picked` of a Pineapple, docs/karamja-pineapple-plants.md).
- **Wilderness and leftover deeds**, from their content's events:
  - The ecumenical key: `obtain` of a dropped "Ecumenical key" (Keys.GodWars adds it to the drop).
  - `revenants:bracelet-full` { player } when ether takes the bracelet to 16,000; `mage-arena:cape-imbued`
    { player, itemId } on Kolodion's imbue.
  - Pickpockets by the Thieving target group: `thieving:success` `where` method "pickpocket" and target "vyre"
    or "elf" (50 each), or "bandit" (the desert Bandit Camp's, the target's only npc ids).
  - `desert-quarry:claimed` { player, amount } on Drew's claim, `atLeast` 500 in one claim (the Raging Echoes
    Wiki row: "All buckets of sand must be claimed in one go"); `waterskins:cactus-cut` { player } on every cut
    (Ours: watered or not); `zulrah:unique-dismantled` { player, itemId } on the blowpipe's Dismantle.
- **Ornament kit rows** (overlay): `ornament-kits:applied` { player, kit, result } with `where` kit and, for the two scythe
  tasks (Leagues IV and V), the scythe's result id, charged or uncharged (Holy 25736/25738, Sanguine 25739/25741; the Holy kit also
  fits the Ghrazi rapier and Sanguinesti staff); "Recolour a piece of the Ancestral robes" (IV, V, VI) is the Twisted ancestral colour kit (Wiki:
  Twisted ancestral colour kit, Holy ornament kit, Sanguine ornament kit; no recording of these three tasks found).
- **Dark Chest and Mark of Grace rows** (Leagues IV and V, overlay): the Isle of Souls Dark Chest is an `object-op` on
  `chest:opened` (DarkChest.Thieving emits it as the loot is given; rsprox 1842 t1398); "Obtain a Mark of Grace" is
  a deed on `agility:mark-obtained` { player, course } from Agility's course-mark pickup, the nine rooftop courses
  only (not Shayzien or Werewolf marks; rsprox 1718 t8659).
- **Fossil Island and Tears of Guthix deeds** (Leagues IV and V), from their content's events:
  `woodcutting:success` now carries `itemId` (the yield), so "Chop a Sulliuscep Cap" is a `deed` with
  `items` ["Sulliuscep cap"] (rsprox 1843 tick 10833, the cap lands with the mushroom line);
  `birdhouse:placed` { player, itemId } when a birdhouse is set up (Yew, Magic: 1835 tick 7139);
  `birdhouse:emptied` { player } for a filled one dismantled for its catch, counted to 20 (1851 tick 18056;
  Ours: the plain "Dismantle my trap" of an empty house is no filled one); `strange-machine:fed` { player, itemId }
  as an enriched bone is consumed (1862 tick 9263); `tears-of-guthix:drank` { player } as the drink starts with
  tears collected (90 tick 9807; Ours: a visit with none is no drink).
- **Kourend and Karamja deeds**, from their content's events:
  - TzHaar-Ket-Rak: `tzhaar-ket-rak:challenge-completed` { player, number } with the completion lines, 5 ticks after
    the last Jad falls, or at a server stop before them (`where` number 1-6); `tzhaar-ket-rak:infinite-ended` { player, kills } (`atLeast` 18 for "6,6,6"). The past leagues' "S.T.A.S.H. Unit" rows
    are `stash:filled` rows (recorded in Leagues V: rsprox 1858 t10730, 1768 t10371), "Harvest an Irit Leaf" (also
    Raging Echoes; 1858 t14601) is `farming:harvested` crop IRIT, and "Harvest some Sweetcorn in Prifddinas" the
    sweetcorn crop in the city's region 13151 (Wiki Prifddinas, Sweetcorn; no recording).
  - `inferno:cape-sacrificed` { player } on TzHaar-Ket-Keh's hand-over; `brimhaven-dungeon:permanent-access`
    { player } on Saniboch's 1,000,000 coins.
  - Existing: `piscarilius-crane:repaired`; `stealing-artefacts:handed-in` (1, and 15 for "Steal 15 Artefacts",
    whose Wiki description says 10: Ours, the name and id); `mining:saltpetre` summed; `farming:harvested` of
    Zamorak's grapes summed; Omnishop's `omnishop:purchase` of a Seed box.
  - `tithe-farm:planted` { player, crop } (`where` crop: Golovanova, Bologano, Logavano);
    `woodcutting:shrine-offered` { player, count }; `ornament-kits:applied` { player, kit, result } (`where`
    kit "Sanguine ornament kit" or "Holy ornament kit").
- **Varlamore deeds**, from their content's events:
  - Quetzals: `quetzals:flown` { player, site } on landing (Renu's and Primio's flights, not the whistle's
    teleport); `quetzals:site-built` { player, site, all } (all: every site that needs building is built);
    `quetzals:whistle-crafted` { player, itemId }.
  - `smithing:calcified-crushed` { player, itemId } per deposit; `fletching:spool-filled` { player, added,
    stored } (`atLeast` stored 10,000); `hunter:barehand-caught` { player, name }, `where` "moonlight moth".
  - Achilka: Ferries' existing `ferries:arrived`, `where` route varla-kastori, -tal-teklan or -gloomthorn.
  - `gemstone-crab:burrowed` { player } for each player at its mine when it burrows.
  - The Cam Torum beard: Makeover's existing `makeover:applied` with type 1 (facial hair), `near` Sonalo.
- **Forestry deeds**, from the Forestry events' own rewards:
  - `forestry:root-chopped` { player, kind } on a rising root's bark; `forestry:entling-pruned` { player } on a
    cut an entling wanted; `forestry:leprechaun-banked` { player } when the leprechaun banked something.
  - `forestry:event-completed` { player, event }, `where` event: "flowering" and "sapling" with their gifts,
    "ritual" for a player with a step done, "pheasant" at the event's end for each player who handed in an
    eligible egg (Ours: the Wiki's end bonus of Woodcutting XP and bark isn't paid yet).
- **General deeds**, from their content's events:
  - Slayer: `slayer:on-task-kill` { player, npcName } for a kill that counts for the player's own task (250 of
    them; an "Abyssal demon" by name).
  - Random events: `random-events:jekyll-traded` { player, herbId } on Dr Jekyll's trade (rsprox.net 560);
    `random-events:sandwich-lady-cross` { player } when the wrong food is taken ("Hey, I didn't say you could
    have that!"; Ours: that is what makes her cross); Postie Pete is the existing `random-events:completed`
    kind "eviltwin".
  - `construction:jester-won` { player } (Jacky Jester); `deaths-office:coffer-sacrificed` { player, itemId,
    amount, value }; `scaly-dragonhide:scraped` { player }; `abyssal-sire:font-consumed` { player, itemId }.
  - `herblore:extra-dose` { player, itemId }: a recipe's 3-dose potion that came out 4-dose.
  - Anvil smithing's `smithing:success` now names `metal` ("runite") and the slot's `label`; "Smith a Runite
    Item" excludes, with a deed's new `notWhere`, what each league's row names: rune dart tips, arrowtips,
    nails, bolts (unf) and javelin tips in Demonic Pacts, dart tips, arrowtips and bolts in Trailblazer
    Reloaded, rune nails in Raging Echoes (its Wiki row: "Rune nails do not work"; the generated catalogue
    doesn't carry that note). Furnace jewellery's `crafting:made` now names `bar` ("Silver
    bar", 20 of them).
  - Existing: `farming:protected`; `firemaking:success` of red, green, blue, white or purple logs; `produce` of
    100 empty light orbs (Ours: glassblown, not filled), 100 pies of any kind, and a mith grapple.
- **Player-owned house and altar deeds**, from Construction's and BoneAltars' events:
  - The estate agents: `construction:house-bought` { player }; `construction:house-moved` { player, location }
    with the town's name, `where` the task's town (Yanille, Prifddinas; league 4's Taverley, Pollnivneach, Rellekka); the existing `construction:house-redecorated`.
  - Daddy's Home's free house (`construction:grant-house`) also sends `construction:house-bought`.
  - Entering: the existing `poh:entered`, now also sent by a teleport into the house (location null). Rooms: `construction:room-built` { player, room } from the viewer, a
    door hotspot or a staircase (not a move).
  - Furniture: `construction:furniture-built` now carries `key` (the buildable) and `hotspot` flat, `where` key:
    OAK_LARDER, MAHOGANY_PORTAL_FRAME, GILDED_ALTAR, DEMONIC_THRONE, LUMBRIDGE_LANDSCAPE. Ours: the Lumbridge
    landscape is the task's "Painting of Lumbridge Watermill".
  - The games room: `construction:ranging-hit` { player, game, score } on a scoring shot, `where` game "hoop".
  - Altars: BoneAltars' `bone-altars:offered` { player, itemId, site, burners } per bone offered; site is the
    data altar's loc ("chaosaltar", the Western Chaos Temple) or a house altar's buildable ("GILDED_ALTAR", with
    `atLeast` 2 burners for the dagannoth bone).
- **Leagues IV and V rows over existing kinds** (overlay): tasks another league already maps under the same
  deed (boss counts, moons, outfits, STASH units, TzHaar-Ket-Rak) and plain skill, equip, kill and building
  tasks; plus `mahogany-homes:completed` { player, tier, completed } as a contract is handed in (rsprox rec
  1863 ticks 5028, 5295) and `dairy-cow:milked` { player } on a bucket filled (rec 1718 tick 2211).
- **Fossil Island deeds** (Leagues IV and V), from their content's events: `museum-camp:built` { player, key } (the
  bank chest's key `bank-chest`), `museum-camp:dog-petted` { player }, `magic-mushtrees:discovered` { player, index, all }
  (`all` once the fourth tree is used), `ferries:arrived` of the `fossil-island` and `fossil-barge-island` routes, the
  Digsite pendant's `jewellery:teleport-arrival` (label "Fossil Island"), `hunter:success` of method `herbiboar` (the
  harvest counts), `hunter:herbiboar-herb` { player, itemId } for each herb a harvest gives (the Torstol row) and kills of
  the four wyverns. Recordings: 73 (bank 5698, travel 5584), 75 (dog 14051), 90 (mycelium 8435), 91 (wyvern 11478), 1843 (pendant 12362).
- **Morytania and Desert deeds**, from their content's events:
  - The Sorceress's Garden: `sorceress-garden:picked` { player, season } on a sq'irk picked, `where` season;
    `sorceress-garden:juice-handed-in` { player, season, amount } on the glasses given to Osman or Selim (every
    glass carried goes at once; ours, from the "in one go" tasks and the transcript's single [amount] box). The
    winter juice, the 50 summer ones (summed over hand-ins) and the 10 spring and 25 autumn ones (`atLeast`
    that many in one hand-in) are mapped.
  - Also by deed: "Pick Wheat in Catherby" (`world:picked` { plant, region }, the field's map square 11318),
    "Take a Carpet Ride from Pollnivneach to Sophanem" (`magic-carpets:arrived` { player, from, to } at the
    step-off; rsprox rec 1858 tick 9080), "Redeem 50 Wilderness Agility Tickets"
    (`agility-dispenser:tickets-redeemed` { player, count }) and "Turn in 100 Mole Claws to Wyson"
    (`wyson:mole-claws-traded` { player, amount }, summed).
  - Simon Templeton: `pyramid-plunder:pyramid-tops-sold` { player, amount }.
  - The Taxidermist: `taxidermist:stuffed` { player, itemId }.
  - The Necropolis obelisk: `pharaohs-sceptre:communed` { player } on Commune with a sceptre in the pack (league 4
    spells its task id "pharaoh", leagues 5 and 6 "pharoah").
  - The bark runescrolls: BarkArmour's existing `runecrafting:bark-learnt`, `where` kind.
  - Shades of Mort'ton's existing `shades-of-mortton:cremated`: one pyre log burnt per cremation.
  - Sacred eels: `cooking:sacred-eel-dissected`; Andras: `ferries:andras-permanent-access`.
- **Asgarnia, Kandarin and Fremennik deeds**, from their content's events (all new but Castle Wars' and Fishing's):
  - The Warriors' Guild: `warriors-guild:shot-put` { player, distance } on a landed throw (`atLeast` 12), and
    `warriors-guild:kegs-balanced` { player, kegs } as each keg goes on the head (`atLeast` 5).
  - `gnomeball:goal` { player } on a goal; Kylie's `minnows:traded` { player, amount }, summed to 1,000.
  - Barbarian Assault: `barbarian-assault:role-levelled` { player, role, level } on an upgrade (`atLeast` 5).
  - Castle Wars: the existing `castlewars:player-result`, `where` result "win".
  - The Fishing Trawler: `fishing-trawler:completed` { player } on docking back in port.
  - The Fountain of Heroes: `jewellery:recharged` { player, site, piece } once per kind of piece charged,
    `where` site "heroes" and piece "glory" or "glory_trimmed" (piece is undefined for rings of wealth, whose
    table entry has no key; no trigger reads it).
  - Taverley Dungeon: `taverley-dungeon:key-door` { player, key } when a locked door's key lets the player
    through, `where` key "DUSTY_KEY".
  - The Blast Furnace: `blast-furnace:bars-taken` { player, itemId, amount } from the dispenser, by bar, summed.
  - Camdozaal: `camdozaal:lockbox-opened` { player, itemId }, the Ornate lockbox.
  - The pyre ship: `barbarian-pyre:lit` { player, logsId } on lighting it.
  - Barehanded sharks: Fishing's `fishing:success`, `where` barehand true.
- **Varlamore and Kourend deeds**, from their content's events:
  - Fortis Colosseum waves: Run's new `colosseum:wave-completed` { player, wave }, with `atLeast` wave 1
    and wave 12.
  - Mixology's Reagent pouch and Chugging barrel: Omnishop's `omnishop:purchase`, by item.
  - Stealing Valuables:
    - valuables taken: HouseRobbery's new `house-robbery:stole` { player, amount }, counted with a deed's
      new `sum` field (a shiny object is 14);
    - house keys: `pickpocket-loot` of the wealthy citizen's "House keys". `pickpocket-loot` now reads the new
      `thieving:looted` (the loot as given), so the 40th dry pick's key counts;
    - an urchin paid: HouseRobberyCrew's new `house-robbery:informed`, on a paid Yes only (a Gladiator's free word
      sends nothing, as the task names paying).
  - The Arceuus Library's books: `arceuus-library:book-handed-in`.
  - The Chambers of Xeric completions: credited kills of the CoX plugin's "Chambers of Xeric" and "CM:
    Chambers of Xeric".
  - Doom of Mokhaiotl at delve level 8 or deeper: the new `doom:delve-defeated` { player, level }, with
    `atLeast` level 8.
  - The Garden of Death: `quest`.
- **Spells and item teleports**, each from its own content's event:
  - Moonclan Teleport: `spell:teleport-arrival`, which LunarSpells already sends for its teleports.
  - Spellbook Swap: `cast` on LunarSpell's new `magic:lunar-cast` { player, name }. It is sent for every
    Lunar spell cast through `LunarSpell.cast`, except the teleports, which have their arrival. Spells that
    pay per item (Bake Pie, String Jewellery, Plank Make) don't send it.
  - Fertile Soil: Farming's `farming:spell-fertilized` { spell: "fertile soil" }.
  - Degrime "26 herbs at the same time": ArceuusUtilities' new `magic:degrimed` { player, herbs }, with a
    `deed` `atLeast { herbs: 26 }`.
  - Xeric's talisman to Xeric's Honour: `xerics-talisman:teleported` { destination: "honour" }.
  - The Calcified Moth: `cam-torum:arrived`.
  - The Giantsoul amulet to the Royal Titans: its new `giantsoul-amulet:teleported` { lair: "branda and
    eldric" } on the landing.
  - Icy Basalt to Weiss: BasaltTeleports' new `basalt:teleported` { itemId } on the landing.
  - The teleport anchoring scroll: TeleportAnchoringScroll's new `teleport-anchoring:learnt` { player } when
    the scroll is absorbed, not when Read opens the question (a Cancel, or a player who already knows it,
    is no use of it).
  - Crafting runes: a combination rune (Mist, Dust, Mud, Smoke, Steam, Lava), and 200 / 2500 essence
    whatever the rune. That is the new `rc-essence` kind, counting `runecrafting:success`'s `rolls` (a
    combination craft its `bound`, the essence that became runes). `exceptRunes` names runes the task does not
    take: Demonic Pacts' 2500 says "Aether runes do not work". Its "Craft 100 Aether runes" is a `produce`, and its
    combination rune can be an aether or a sunfire rune (Wiki).
  - The churn's butter: `produce`.
  - A piece of Crystal armour: CrystalSinging's new `crystal-singing:sung` { itemId, amount }. It is not
    `skills:produced`, which production relics would double.
  - An Amulet of blood fury (league types 2, 4, 5 and 6): AmuletOfBloodFury's `blood-fury:created` { player, itemId }
    when a Blood shard on an Amulet of fury is confirmed (#6854). No skill makes it, so the generator's
    `produce` trigger never fired; a recharge is not a creation.
  - Claws of Guthix, Flames of Zamorak and Saradomin Strike: `cast`, with a new `outside { rects, z }`
    condition. Its box is the Mage Arena as `Spells.MageArena.js` bounds it (3089-3117 x 3921-3946, plane 0),
    since a player's first casts are the arena's 100 before the spells work outside it.
- **More conditions** (`Actions.LeagueTasks.js`, `Triggers.LeagueTasks.js`):
  - `resetOn { event, items?, npcs? }` on a counted trigger: that event starts its count again.
    - "Cook 5 pieces of food in a row without burning them" is `cook` reset by `cooking:burnt`.
    - "Cook 20 Karambwans in a row" is the Cooked karambwan reset by a Burnt karambwan.
    - "Successfully pickpocket a regular Citizen 10 times in a row" is the man table's picks reset by
      Pickpocket's new `thieving:failure` { player, method, target, npcId, npc }. That event is sent on every
      failed pick, a Shadow Veil save too. Ours: Varlamore's Citizens share the man table, so men and
      women count too, as the generated "Pickpocket a Citizen" already does.
  - `prayer-bonus { min }`: the worn items' prayer bonus at least that, as BonusManager sums it
    (checked with the equip kinds). Used by "Reach a Prayer Bonus of 15 / 30".
  - `hit { min, spells?, weapons? }`: one hit of at least `min` a player lands on an NPC, from
    `onCombatHitResolved`, as its hitsplat shows it: capped at the hitpoints left after the damage queued
    ahead of it the same tick. Used by "deal at least 66 damage ... using elemental spells" (the 20 Strike to
    Surge spells) and "Hit 150 damage or more with the Keris Partisan" (25979, as "Defeat a Kalphite
    with the Keris Partisan" names it).
  - `ca-boss { monsters }`: the Wiki task rows' groups of Combat Achievement monsters (below).
  - Solo encounters: a `credited` kill that is also `solo` counts only a `combat-achievements:kill`
    whose `solo` is true, the encounter's own word (overlay). "Defeat the Royal Titans solo" ("without
    any other player joining"): the player spawned the fight alone and nobody joined before the kill.
    "Defeat Nex Solo" ("in a private instance without help from any other player"): a private
    chamber, the player alone at the start and at the kill, and no other player's damage.
  The Prifddinas lap in 1:10 is a deed on `agility:lap`'s `ticks` (the helper clock's difference from the course's first obstacle, 0.6 s a tick as 1106's "Lap duration" lines show; `atMost` 114: live's lap duration is 2 ticks over this clock, 1149's two Prifddinas laps showing 1:12.60 at a clock of 119 and 1:04.80 at 106, so 1:10 is a clock of 114). Not yet: the timed runs (Corrupted Gauntlet 4:30, Sepulchre 6:30) and "Vorkath
  15 times without leaving". Each needs its encounter's own event first.
- **Places from location lines** (`generate-league-tasks.ts`, `PLACE_DEFS` with `locLines`): a task
  whose place is where its subject stands takes the subject pages' own location lines for bounds. The
  `{{LocLine}}` / `{{ObjectLocLine}}` pins whose `location` links the place, three tiles round each (a pin
  is the object's south-west tile: a 3x3 object's far sides are three off, and a pin may be a tile off its
  object), or their whole map square for an area of its own:
  - `stonecutter-outpost-rocks`: Coal rocks and Mithril rocks at "Stonecutter Outpost".
  - `shayzien-yew-trees`: Yew trees in "Shayzien".
  - `forsaken-tower-magic-trees`: Magic trees at "The Forsaken Tower (location)".
  - `rellekka-sand-pit` and `sunset-coast-sand-pit`: the Sand pit page's two.
  - `lands-end-bank-chest`: the Bank chest at "Land's End".
  - `puro-puro`: Baby impling's "Puro Puro" lines, their map square 2560-2623 x 4288-4351. That matches
    the server's own Puro-Puro bounds (`Catching.Hunter.js` `inPuroPuro`).
  These are named for their subject ("Stonecutter Outpost rocks"), so the phrase rules never take one
  for a whole town. The overlay names them by key, and the generator writes every place the overlay
  names as well as the ones its own triggers name; an overlay place with no `PLACE_DEFS` row fails the
  run. Mapped with them, in each league that has the task:
  - Mine some Coal from / 20 Mithril Ore in the Stonecutter Outpost;
  - Chop 15 Yew Logs in Shayzien, and a Magic log at the Forsaken Tower;
  - fill buckets of sand at Rellekka (20) and the Sunset Coast (`sand-pit:filled`);
  - Bank at Land's End;
  - catch 50 / 200 implings in Puro-Puro.
- **A second batch of Demonic Pacts mappings** (overlay only, existing kinds): the hunter catches
  (snared birds, butterflies, swamp lizards and salamanders, the Feldip Hills' crimson swift and spined
  larupia in Kandarin, the sabre-toothed kyatt), Tirannwn's gold ore and cooked rabbit, the nine
  crafted snelms (broken bark too), rune brutal and broad ammunition, the Fish stall, Civitas' Spice stall (by its loc id, 51936: Port Roberts' has the same name and
  area; Stalls now sends `objectId` with `thieving:success`) and Hosidius'
  Golovanova fruit top, and shooting stars (Mining's new `shooting-stars:mined` { player, size } per
  stardust: "Mine a Shooting Star", and `where` size 8 or 9). "Activate Deadeye" / "Activate Mystic
  Vigour" count Eagle Eye's / Mystic Might's slot with its prayer scroll read (PrayerHandler's own
  `deadeyeActive` / `mysticVigourActive`). Not mapped yet: what needs a named place the catalog lacks
  ("in Shayzien", "in the Stonecutter Outpost"), a Lunar or item teleport the server names no cast
  of, or content the server doesn't have (pineapples are not pickable). Trailblazer Reloaded and Raging
  Echoes take the same entries for the tasks they share.
- **Travel and tracking deeds** (overlay): the Aldarin fairy ring is `fairy-rings:travelled` code
  CKQ; the two named voyages are `charter-ships:arrived` by `fromPort` and `toPort`; Molch Island
  is the Boaty's `lake-molch:travelled` { player, dock }; a polar kebbit is `hunter:success` by its
  `creature` (tracking names no NPC); the red salamander is an ordinary `hunt`.
- **Forthos Dungeon's temple key** (Demonic Pacts "Obtain the Temple Key"; `ForthosTempleKey` plugin): Olbertus'
  transcript trades the temple coin for five unnoted dragonstones (and gives it again when it is lost);
  the coin used on the closed Stone Relief opens it for good and Travel crosses it; bones used on the
  Sacred Bone Burner count 1 point (baby, regular), 2 (lava) or 3 (superior), 3x Prayer experience from
  100 points, and the 200th puts a temple key on the ground for that player (`forthos:temple-key-taken`
  when taken, which Brother Aimeri's "received a temple key" check reads). Wiki only, no recording: the
  Shaeded Beast fight branch (curses the Altar of the Sun, faith from 1), the lever and the burner gate
  are not here, so faith starts at the dragonstone trade's 100.
  Relief Travel lands at (1810, 9954) inside the chamber and the Passage returns to (1810, 9960);
  these reachable tiles are inferred from the cache map, not a recording. Only draconic bones gain
  faith, with the message for the resulting tier; Zealot's robes cannot spare the offering. Moving
  away ends the offering loop. A transferred key counts after either Take or Telekinetic Grab;
  Brother Aimeri returns a previously received key only when none is carried or banked and there is
  inventory space. A key never picked up can still despawn without unlocking reclaim. Remaining
  gaps: the key does not yet unlock the Temple Doors, ashes are not offered, and relief Operate/Inspect
  are not implemented. Native tests cover the packet-routed chamber journey, offering and relocation,
  actual Aimeri transcript, and the Telekinetic Grab transfer; no rendered client check is claimed.
- **Lumbridge and Varrock deeds for Raging Echoes** (overlay): "Ask for a Quest from Bob" credits continuing
  the player's "Give me a quest!" line; "Upset the homeless" credits continuing "Sorry, you'll have to
  earn it yourself, just like I did." or "I haven't got any.". Both complete as the NPC's reply appears,
  even if it is then closed (RSProx 1718 tick 1533 and 1723 tick 11297; the coinless refusal is inferred).
  "Pray at an Altar in Lumbridge" requires at least one restored Prayer point in `altars:prayed-at` at
  the church altar (3243, 3207): full Prayer gives no credit (1718 ticks 1688 and 1736).
- **Emblem Trader's ancient artefacts** (Trailblazer 2020's "Trade With the Emblem Trader", overlay): an ancient
  emblem, totem, statuette, medallion, effigy or relic given to the Revenant Caves' trader (npc 7943; used on him or
  through Talk-to, after a confirmation: Revenants' `Artefacts.Revenants.js`) sends `emblem-trader:artefact-sold`
  { player, itemId } for each artefact exchanged.
- **Atlas re-training** (Trailblazer Reloaded): the 25,000-coin replay payment emits
  `league:complete-task` after taking the coins, before starting the existing workout. Post-quest
  Talk-to uses the canonical Atlas transcript page (including its coin conditions and repeated-workout
  Yes branches); the unfinished quest retains the Below Ice Mountain transcript. Native packet regressions
  cover one, two and three earlier sessions, with insufficient and exact payment. No generated dialogue
  data is changed; the Wiki transcript supplies the replay, with no recording of that payment.
- **Farming contracts** (overlay): `farming:contract-completed` { player, completed }, sent when
  Guildmaster Jane takes a finished contract; the tasks ask `completed` to be at least 1, 10 or 50.
- **Crafting deeds** (overlay): Ancient essence sums `mining:success` `amount` (0 when the ore was
  not kept); any Shayzien (1) piece is a `produce`; the colossal pouch is
  `runecrafting:pouches-stitched` { player }.
- **TzHaar-Ket-Rak's Special challenge** (overlay): on a league character the menu lists the
  "League-only Challenge" once the Sixth is completed - six Unbound JalTok-Jads (Wiki stats, 700
  hitpoints) - and completing it emits `tzhaar-ket-rak:challenge-completed` number 8.
- **Awakened Whisperer** (overlay): the Whispered combat achievement; an awakener's orb at the Odd
  Figure now starts the awakened fight.
- **Awakened Leviathan** (overlay): the Leviathan Sleeper combat achievement; an awakener's orb at his
  handholds now starts the awakened fight.
- **Awakened Duke Sucellus** (overlay): the Duke Sucellus Sleeper combat achievement; an awakener's orb at
  the asylum gate now starts the awakened fight.
- **Bone statuette** (overlay): a blessed bone statuette found while stealing valuables.
- **Leagues IV emotes** (overlay, type 4, existing kinds): "Transform into Uri" and "Flex in front of The Guns" are `emote` rows on slots 45 and 40 (the Emotes tab's own, the second within 3 tiles of 'The Guns'). "Have a conversation with a cat" stays unmapped: every Talk-to gets the without-catspeak "Purr!" lines, and the task needs a real catspeak conversation (amulet worn or Dragon Slayer II progress), which has no dialogue path yet.
- **Trailblazer Reloaded copies** (overlay, type 4): 23 tasks the league shares with Demonic Pacts word for word (Fishing Guild, Penguin course, Hallowed tools, ...) take the same trigger; the test pins each to its Pacts one.
- **Varrock deeds** (overlay, type 4, area 1): `stray-dogs:petted` { player, npc } (a Stray dog's Pet that happened: not the cat-ears refusal), `stray-dogs:exotic-refused` { player, npc, itemId } (Shaikahan or marinated J'bones offered to a dog) and `web:slashed` { player, object } (Wilderness.plugin's web cut, whichever web, sent when the web turns slashed, 2 ticks after the message, as live awards it).
- **Trailblazer Reloaded siblings** (overlay, type 4): the Sepulchre in 8:00 (800 ticks), the Farming Guild's mid tier (65), Blast Mine adamantite (449), 8 penguins in 5 seconds, 3 chickens in 6 seconds, the Inferior Demonbane kill and a Port Sarim prisoner reuse their Pacts siblings' kinds.
- **Gilded and wizard sets** (overlay, type 4): `equip-any-set` over the Gilded rune sets (full helm, platebody, legs or skirt, kiteshield), the Gilded dragonhide set (body, chaps, vambraces), and the blue/black gold- or plain-trimmed wizard hat, robe and skirt of one colour and trim (Wiki, Item sets).
- **Aldarin statue** (overlay): `death-on-the-isle:statue-activated`, sent when the icon is placed on the Aldarin statue.
- **Leagues II relics**: `league-relics.json` `"2"`: the Wiki's six tiers and 17 relics. Effects: Endless Harvest, Production Master (its own 2020 list, effect `leagueBatch["2"]`) and Fairy's Flight (no Tree Gnome Village completion for 2020: `completes` is per league). Eternal Jeweller is `leaguerelics/EternalJeweller.LeagueRelics.js`: the six pieces it grants at a bank, and the Jewellery plugin's dueling, returning, games, skills, passage, slayer, glory, Digsite and combat pieces spend no charge (`jewellery:use-charge`; the ring of wealth's teleports ask it too (`RingOfWealth.plugin.js`, key `wealth`), the Master scroll book's stored scrolls ask it with key `scroll_book`, burning amulets are not listed). No rsprox capture of the relic. Unnatural Selection is `leaguerelics/UnnaturalSelection.LeagueRelics.js`: Culling Spree's task offer with every eligible task, five to a page ("More..."), the count the master's own roll (`amount: "master"`; the Wiki gives the relic no count choice), and superiors 1 in 25; superiors roll six times in all and always drop a clue if they can (Bloodthirsty's hooks). The Botanist is `leaguerelics/Botanist.LeagueRelics.js`: four-dose potions and 95% secondary saving (Friendly Forager's `mix` with the relic's chance) no boost decay and doubled farming picks (`farming:pick`; the core's Hitpoints timer asks `stats:boost-decay` too (`skill: "HITPOINTS"`), so overheal is held; Rogues' Den's hold ignores that ask, as Hitpoints still drain in the maze); farming ticks every minute (`farming:player-growth-rate`, set as a player's farm is read, five times the growth speed for that player only). Boosted drops follow the nine 2020 Notable drops pages (rows carry `leagues`). Quick Shot, Fluid Strikes and Double Cast are in `leaguerelics/Trailblazer2020.LeagueRelics.js` (speed halved rounding up; accuracy by target: Quick Shot x2 vs NPCs and x1.5 vs players, Double Cast x2.25 and x1.5, Fluid Strikes x1.25; ammo/rune saving, chinchompas excepted; Double Cast's binds always land on a creature at +60 Magic attack, +20 in Void mage; Fluid Strikes' 15% cut applies to every hit taken that is not fatal (Wiki, 4 November 2020): a combat hit with the incoming-damage modifiers (its roll, or its impact for a queued hit), so ring of recoil, Vengeance and the escape crystal see the cut hit, and poison, venom, recoil and typeless hits where they land, against the hitpoints left then; its regeneration is 4x, 2x on top of a Hitpoints or Max cape, which the Wiki says it does not stack with). Treasure Seeker is `leaguerelics/TreasureSeeker2020.LeagueRelics.js` (clue scrolls 1 in 20 from NPCs, clue vessels x10, the fewest steps; not Reloaded's impling-jar chance or maximum casket rolls, `implingJars`/`maxCasketRolls` off in the data), and every clue a scroll box without a limit. Skilling Prodigy is `leaguerelics/SkillingProdigy.LeagueRelics.js` on the shared `LevelBoost.LeagueRelics` (Abundance's boost half): a visible +12 current and resting level on every non-combat skill (Slayer included), not stacking with a stew or potion. Equilibrium (tier 5) shares `Equilibrium.LeagueRelics.js` with a flat, unmultiplied 10% of total level (`leastExperiencedLeagues`: no least-experienced fifth). Tier 6 (Draining Strikes, Exploding Attacks, Weapon Specialist) is `leaguerelics/Trailblazer2020Tier6.LeagueRelics.js`: +10% accuracy and damage with every style; Draining Strikes restores 10% of a landed non-special, single-target hit's damage half the time (a scythe's hits on one target count); Exploding Attacks copies a landed non-special hit onto up to five targets within one tile (ours: the Wiki gives no reach) in multicombat, not for special, multi-target or Scythe of Vitur attacks, off the primary target only; Weapon Specialist regenerates special attack energy 30% a cycle and caps a special's cost at 20%. Hits are classed by their launch (`Launch.LeagueRelics`). Last Recall is the Crystal of memories (see "Trailblazer League 2020: Last Recall"). Infernal Gathering is the Trailblazer tools (see "Trailblazer League 2020: Infernal Gathering").
- **Tanning** (overlay, type 4): `tanning:done` now carries `itemId` (the raw hide tanned), so "Tan a Cow Hide in the Kharidian Desert" is a deed on Cowhide in area 6.
- **Al Kharid gate, Puro-Puro** (overlay, type 4): `al-kharid-gate:crossed` { player } when the toll gate opens for a player, and `impetuous-impulses:entered` { player, mainland } on arrival in Puro-Puro ("Enter Puro-Puro from Gielinor" needs `mainland: true`: the Zanaris crop circle, the only one here, does not count, so it stays untriggered until mainland circles exist).
- **Draynor Manor** (overlay, types 2 and 4): `draynor-manor:front-door` { player } when `ErnestTheChicken` lets a player through the entrance doors from the south; "Enter Draynor Manor (through the front door)" is a deed on it, not on the grounds.
- **Lumbridge Castle** (overlay place `lumbridge-castle`, the Wiki's outline): "Use the Range in Lumbridge Castle" (leagues 2, 4 and 5) is a `cooking:success` deed on range object 114 inside that place, so a fire lit in the courtyard or on the top floor, or a range elsewhere, does not count.
- **Cooks' Guild** (generated trigger, place `cooks-guild`, the Wiki's outline; "Enter the Cooks' Guild west of Varrock" in leagues 2, 4 and 5: the generator's enter rule accepts a compass suffix).
- **Farming spells** (overlay, type 4): `farming:spell-cast` { player, spell, success } from Spells.Farming once a Farming spell is paid and cast, after its outcome ("Cast Resurrect Crops" needs `success`: a failed roll clears the crop and does not count; with Farmer's Fortune the spell is cast on any patch and counts); those spells are not in CombatSpells/EffectSpells, so the `cast` kind can't name them.
- **Canoe, lantern, rune multiplier** (overlay, types 2, 4 and 5; the recordings, rsprox 1723, 95 and 1757, are Raging Echoes', rev 227): `canoes:shaped` { player, shape } (Network.Canoes), `oil-lights:lit` (a bullseye lantern lit), and `runecrafting:success` with `atLeast: { amountPerEssence: 4 }`.
- **Digsite pan and pockets** (overlay, types 4 and 5, the pickpockets also type 2; the recordings are Raging Echoes'): `digsite:panned` { player, itemId } from a searched full panning tray (an uncut jade, item 1627), and `pickpocket` of a H.A.M. Member or a Hero (Pickpocket's `thieving:success`).
- **Leagues II catalog** (type 2, generated): the Trailblazer League (2020)'s 963 tasks from the offline Wiki (`scripts/generate-league2-tasks.mjs`, docs/plans/leagues-ii.md), tier points 10/50/100/250/500, areas from the page's region, triggers derived from names as for the other leagues; the overlay (`league-task-triggers.json`, key `"2"`) holds the ones the name rules cannot map: "Pickpocket a Diamond From a TzHaar" (the pocket gives an `Uncut diamond`).
- **Leagues II overlay** (type 2): 187 tasks whose name and description match a Leagues IV-VI task reuse its trigger (same events, same kinds); the rest of the type 2 list still has none.
- **Leagues II overlay, by name** (type 2): 19 more tasks whose Wiki name matches a Leagues IV-VI task (different description wording: rooftop laps, Zenyte jewellery, Teleport crystal, Elven chest...) take its trigger.
- **Leagues II areas**: `league-areas.json` entry `"2"`: the nine areas of the Wiki's Trailblazer League (2020) Areas page (Misthalin and Karamja to start, three picks at 60/140/300 tasks), on Trailblazer Reloaded's map squares without Kourend. A type 2 character is now bounced out of locked areas, and `league:area-at` answers for it (so area-bound overlay triggers work). The starter house is in Brimhaven (`house`, Wiki Areas/Karamja; no recording).
- **Gorak gem** (overlay): `gorak:gem-dropped` { player } from `npcs/Goraks`, after an exported gem-table result survives the normal kill filters. Both Gorak IDs use Full until a saved Gorak Plane kill, then Gems unless the killer has the engine's uninterruptible teleport/agility hold. The first Plane kill itself uses Full. The Plane's own map square is General in Demonic Pacts; neighboring locked GWD areas remain locked. Wiki: [Gorak](https://oldschool.runescape.wiki/w/Gorak), [General](https://oldschool.runescape.wiki/w/Demonic_Pacts_League/Areas/General). Native PendingHit/NPCDeath regressions cover both tables, saving/reload, a teleport hold, actual assisted Ironman filtering and the region boundary. Other uninterruptible actions such as the Wiki's kitten interaction are not modeled by this engine hold; no rendered gameplay proof is claimed.
- **Memories of Seren** (overlay): all four memoriam crystals added to the Memoriam Device; the Fragment of
  Seren killed in the device's rematch.
- **Blast mine** (overlay): runite ore collected from the operator at the blast mine (`areas/BlastMine`).
- **Boss jar** (overlay): a jar stored in the achievement gallery's boss lair display.
- **Statues, bells and Bardur** (overlay): all six statues of Ates activated
  (`ates-statues:activated` from the pendant; the Aldarin one is Death on the Isle's, so the single Aldarin task stays unmapped); all eight Prifddinas bells rung (`prifddinas-bell:rung`); Fremennik gear
  traded to Bardur after The Fremennik Trials (`bardur:traded`).
- **Tickets, tools, tiers and times** (overlay): 50 Wilderness agility tickets redeemed at once; all four
  Hallowed tools obtained; rum smuggling, which the Wiki says completes on unlocking Morytania; the Farming
  Guild's 85 tier gate; the Sepulchre's fifth floor within 6:30 of the run's start; a trident enhanced by
  Lieve McCracken.
- **One-off uses and places** (overlay): Saradomin's light consumed, a gold ring lost in the Volcanic
  Forge, a herring on the Grand Tree (`novelty:used`, `items/NoveltyUses`); sweets fed to a ghast, awarded when a Mort Myre
  ghast rots purple sweets in the pack (`nature-spirit:food-rotted` { player, itemId }, `NatureSpirit`; rsprox 237/01149 tick 2203,
  where using them on a ghast only says "Nothing interesting happens." at tick 2130); a mithril
  bar at Mount Karuulm's Volcanic Furnace; a dense Tai Bwo Wannai jungle cut to its last stage; buying a
  Paramaya ticket spent at the inn's dormitory ladder (`paramaya-inn:dormitory-entered`, `areas/ParamayaInn`: the
  barman takes the ticket and the climb follows, as rsprox 242/930036 ticks 6171-6175, 237/01102 and 227/00090 show;
  buying one awards nothing; ours: no sleeping scene exists).
- **NPC errands and Peer** (overlay): Arnold's cabbage, a beer at the Old Nite, 20 iron sheets sold to
  Franklin (after Swan Song) and Longramble fed through The Path of Glouphrie (`npc-errand:done`, `npcs/NpcErrands`); Malignius' mushroom line; a deposit in
  Peer the Seer's box (`bank:deposit-box-deposited` with `source`); the headbang emote by Ket'sal K'uk.
- **Galvek again** (overlay): Galvek killed in the Pool of Dreams "Reminisce" rematch.
- **Ents and penguins** (overlay): a step onto an ent trail flower; an ent seed exchanged with an ent for a
  nest; a Penguin Agility Course lap (the four sections in order).
- **Chasm and bandits** (overlay): a recorded lift ride ending on the Chasm of Fire's third level
  (`areas/ChasmOfFireLifts`); a desert bandit shouting at a Saradomin or Zamorak item as it attacks (`npcs/BanditInsults`; Wiki: aggressive to such a player, not recorded in a normal world).
  Gorak's parser prerequisite now resolves bare alternative versions and uniform version headers;
  its exported Full/Gems tables include the hard clue, long/curved bones and conditional location rows.
- **Fishing Guild, own spirit trees, Inferior Demonbane** (overlay): coming in through the guild door
  (`fishing-guild:entered`, from `Guild.Fishing` as the player crosses; rsprox 1149 tick 9188, refusal box rsprox
  1001592 t22789); a trip from one grown spirit tree (or the player's house tree) to another; any kill whose
  final blow is Inferior Demonbane (only demons can be hit with it).
- **Existing content, newly tasked** (overlay, Demonic Pacts): reading the Rite of vile transference
  (`arceuus:death-charge-upgraded`); Thurgo's redberry pie (`knights-sword:pie-given`); Grandpa Jack's rod
  (`fishing-contest:rod-bought`); a Corrupted Gauntlet under 4:30 (`gauntlet:timed`, Echo runs only: rsprox 237/01158 awards the 1:38.40 Echo run at tick 10001 and not the normal Corrupted 4:24.00 run at tick 9688, which beats the Wiki task note that says Echo does not count); a Water Surge
  hit or splash on a Black dragon in Kandarin (`hit` with `npcs`); climbing Civitas' secret passage out
  (loc 52624; rsprox 1098 tick 28178).
- **Sit near a stolen cabbage** (overlay): the Sit down emote (tab slot 54) within 2 tiles of the Stolen cabbage by
  Outer Fortis (rsprox 1098 tick 15647, done 1 tile away; the 2-tile reach is ours).
- **Redwood shafts and the Karamja Spirit tree** (overlay): "Fletch 250 Redwood logs into arrow shafts" counts one
  `fletching:made` per redwood log in League IV and sums the shafts in VI (its task note: 250 shafts, not logs); "grow a Spirit tree on Karamja" is `check-health` of
  SPIRIT_TREE in area 2. Wiki only, no recording.
- **Overlay-only places** (generator `PLACE_DEFS`): Auburn Valley (the Wiki's highlighted area, less Auburnvale), the Deep Wilderness and
  Wilderness God Wars Dungeons and Ungael (map squares), Hosidius and Kourend Castle (boxes of ours). Used by: a cup
  of tea in Auburn Valley (rsprox 1104 tick 1286), exactly 14 Prayer at a Hosidius altar, steel smithed at the castle
  anvil, and 15 Vorkath without leaving Ungael. The dungeon entry and Golovanova theft rows are the generator's own.
- **Jail and remains** (overlay, new places): a Port Sarim jail prisoner defeated in the cells; wyrm or
  wyrmling bones buried within fifteen tiles of the Colossal Wyrm Remains (the distance is ours).
- **Recorded deeds** (overlay), at the point live awards them: any Regicide trap is
  `regicide:trap-passed` { player, trap } (a snagged tripwire is no hop; rsprox 1103); the moon
  chest is `chests:opened` `key` moon (both tasks at once, rsprox 1151); the cow bell is
  `dairy-cow:cowbell-stolen` in the Fremennik area (rsprox 75); Sophanem pottery is a `produce`
  of an unfired piece there (rsprox 1757).
- **More recorded deeds** (overlay): `spirits-of-the-elid:statuette-prayed` (rsprox 1788),
  Runecrafting's `runecrafting:daeyalt-used` (rsprox 1862), and three different snelms worn by
  `equip-count` (rsprox 1149, which awards it on the third chiselled and worn).
- **Shop and sanctity deeds** (overlay): Omnishop's `omnishop:bought` { player, shop, itemId,
  amount } for Pirate Jackie's snapdragon (rsprox 1102), and
  `shades-of-mortton:full-sanctity` when sanctity reaches 100% (rsprox 1846).
- **Patch harvests** (overlay): `farming:harvested` now carries the patch's map square `region` (and the pick's Farming XP, `experience`, and its XP before the `farming:pick` modifiers, `baseExperience`);
  Weiss (11325, rsprox 1858: the first pick counts), the Troll Stronghold herb patch (11321) and
  the Prifddinas allotments (13151).
- **The green flame** (overlay): `green-flame:inspected`, the campfire near the Salvager
  Overlook (loc 55099, rsprox 1106).
- **Ashes in Yama's lair** (overlay): `prayer:scattered` { player, itemId, region }, map square
  5975 (rsprox 1098).
- **Entrances the game answers** (overlay): `object-op` on `object:operated`, which only a click that
  something handled sends: the Haunted Mine's stairs (loc 4919, Walk-down; rsprox 1149 t912) and the
  Hunter Guild's cave (loc 51761, Enter; rsprox 1107 t1632).
- **Single deeds** (overlay), each sent only on success: `silk-merchant:sold` { player, amount }
  (the Ardougne haggle, and a silk sold into the Fortis Silk Stall by `shop:sale`, as rsprox 1098),
  `fremennik-trials:branch-cut` { player }, and Runecrafting's `runecrafting:brimstail-essence`.
- **Deeds** (`Actions.LeagueTasks.js`) listen to the events the skills already emit, counted per
  task in `league:task-progress` (task id -> count) until done (a trigger with an `area` counts
  only deeds done on its map there, where the player stands, `league:area-at`; a potion counts by
  its name without doses); `tests/league-task-deeds.test.cjs` drives each kind through the plugin
  doing the deed: `equip { items, count? }` (any one worn; a `count` the stack it must be worn with,
  "a stack of at least 100 Black Chinchompas"), `equip-all { items }` (all at once) and
  `equip-any-set { sets }` (every piece of one of the sets) on `equipment:changed` and at login, with
  `equip-each { items, any? }` (every one worn at some point, `any` completing alone) and
  `equip-count { items, count }` (that many different ones over time) for the items sharing a slot
  that cannot be worn at once (five godswords, six god books, the four Zenyte pieces); the gathered
  ones are kept in `league:task-worn` (task id -> the worn units seen, by the unit itself; older saves' list indexes are moved on read, and dropped for Demonic Pacts' four echo item tasks, whose lists changed), so the same item worn twice
  is no new one and the progress survives a logout; a unit is an item's name, its cache id, or a list
  of either ("any of"); `produce { items,
  count }` from `skills:produced` (cooking, crafting, fletching, herblore, smithing, with its
  `amount`), `fishing:success`, `woodcutting:success`, `mining:success` and
  `runecrafting:success` (rolls x runes per essence), whatever the skill, and from `items:made`
  { player, itemId, amount } for what is made outside those loops (see "Items made outside the
  skills' loops" below), `crystal-singing:sung`, `sawmill:planks-made` and `magic:plank-make`; `hunt { npcs, count }`
  from `hunter:success`; `pickpocket { npcs, count }` from `thieving:success` (pickpockets only), by the
  kind of target (`target`: "man") or the NPC's own name (`npcId`: both cities' knights are a "knight");
  `clue { tier, count }` from `treasure-trails:casket-opened`; `agility-laps { courses, count }`
  from `agility:lap` (its `count`: a lap reward of several counts them all; "Complete a lap of /
  N laps of the X Agility Course", the course from the description's link or, where that names
  both Shayzien courses, the name; Yama's stepping stones); `eat { items, count }` from
  `food:eaten`, `drink { items, count }` from `potions:drunk` (the potion's name, any dose) or
  `food:eaten` (a drink that is food), `burn { items, count }` from `firemaking:success`,
  `burn-food { count }` from Cooking's `cooking:burnt`, `bury { items | any, count }` from
  Prayer's `prayer:buried` (by hand; pyre logs and a place are no plain count), `cast { spells,
  count }` from `magic:cast-committed` (a combat cast) and `magic:item-spell-cast` (an alchemy),
  named by the CombatSpells / EffectSpells keys (teleports, Lunar and Arceuus spells are not mapped:
  the server names no cast of theirs), `steal { stalls, items?, count, area? }` from
  `thieving:success` (a stall: its loc name, the item if named; a place other than a league area,
  or a stall no loc names, is left out), `pick { plants, count, place? }` and `pick-each { plants: {
  plant: count } }` from Pickable's `world:picked` (Wheat for its grain; a `place` counts only picks
  inside its bounds, "Pick up a Cabbage in the Citharede Abbey"), `collection-log { category,
  count }` (no category: the whole log, "Obtain 15 unique Collection Log slots"; a clue tier's
  Treasure Trails slots: "Fill 15 slots in the Hard Clue section", "Gain 10
  unique items from Reward casket (easy)") asked of the log's `collection-log:slots` when
  `collection-log:slot-filled` fills one and at login, `check-health { types | crops, count }` from
  `farming:check-health` (its crop type, or a cactus by its crop), `slayer-tasks { count }` from
  Slayer's `slayer:task-completed`, `superior-kills { count }` from `slayer:superior-killed` (on
  task or off), `temple-trek { difficulty, count }` from `temple-trekking:completed` (its own
  difficulty), `pest-control { boats, count }` from `pest-control:won` (a rewarded win; "or
  higher" the harder boats too), `prayer { prayers, count }` from `prayer:activated` (PrayerData's
  names; a prayer the server lacks is left out), `tempoross { count }` from `tempoross:subdued`
  (no NPC dies), `open-chest { chests, count }` from KeyChests' `chests:opened` (the crystal,
  enhanced crystal and Larran's chests by name), `plant { crops | patches, count }` from
  `farming:planted`, `harvest { crops, count }` from `farming:harvest` (a patch emptied, so a
  count of a crop is no harvest count), `foundry { quality?, count }` from
  `giants-foundry:sword-handed-in` (a successful sword: a ruined one, quality 0, is none),
  `plunder-chest { room, count }` from Pyramid Plunder's `pyramid-plunder:chest-searched`,
  `sepulchre-floor { floor, count }` from `hallowed-sepulchre:floor-completed`, `rumours { count }`
  from Hunter's `hunter:rumour-completed`, `random-event { events, count }` from the random
  events' `random-events:completed` (an event ended with its reward; a task whose name and Wiki
  description disagree, "Postie Pete" described as the Evil twin, is left out), `totem { woods,
  count }` from Vale Totems' `vale-totems:decorated` (a totem's final decoration), `dummy { count }`
  from the attack dummies' `dummies:hit`, `gather-with { skill, tools, items?, count, area? }` from
  `woodcutting:success`'s `axeId` and `mining:success`'s `pickaxeId` ("Chop any kind of logs using
  a steel axe"),
  `teleport { spells, count }` from `spell:teleport-arrival` (a teleport spell landed, by
  SpellTeleports' name: "Cast Kourend Castle Teleport", "Teleport to Civitas illa Fortis" with its
  spellbook, "Teleport Using Law Runes" every one whose runes have a law rune; the Lunar and Arceuus
  books' teleports name no arrival, Home Teleport is its own),
  `rifts { count }` from Guardians of the Rift's `guardians-of-the-rift:rift-closed` (its own total
  of rifts closed reaching the count: "Guardians of the Rift 10 Rifts closed"),
  `tob { modes, count }` from the Theatre of Blood's `tob:completed` (a raid of one of the modes:
  "on normal or hard mode 25 times"; the server's raid sends normal and entry),
  `emote { slots, count }` from the emotes plugin's `player:emote` (by the tab's slot; "Use the
  Fortis Salute emote", named as its locked emotes are in `emotes.json`),
  `chop-logs { count }` from Woodcutting's `woodcutting:success` (any item named "... logs" given:
  "Chop Some Logs"), `cook { count }` from Cooking's `skills:produced` of kind `cook` (anything
  cooked on a fire or range), `prayer { any: true }` (whichever prayer is switched on),
  `take { items, source, count }` from ItemOnGroundManager's `ground-items:taken` (a ground item
  picked up, "pickup", or telegrabbed, "telegrab": "Pick up 10 White berries in Tirannwn", "Telegrab
  a Bloody bracer in Slepe"; a field's crop is a pick),
  `pickpocket-loot { npcs, items, count }` from Thieving's `thieving:loot` (that item in the
  pocket's loot: "Pickpocket an uncut diamond from a TzHaar-Hur", "a gnome for a King Worm"; a clue
  scroll is its tier's scroll or scroll box, as the pocket hands either),
  `bird-nest { count }` from Woodcutting's `woodcutting:nest-drop` or `woodcutting:clue-nest`
  ("Obtain a bird nest whilst cutting down trees"; 237/01098 completed it as an empty nest fell),
  `buy { items, shops, count }` from ShopManager's `shop:purchase` (that item bought from a shop of
  that name in `shops.json`, every variant of it: "Purchase an Uncut onyx from TzHaar-Hur-Lek's Ore
  and Gem Store"; an item's uncharged form is the one sold),
  `alch { coins, count }` from `magic:alchemy-completed`'s new `coins` (what the cast paid: "convert
  an item into 500 coins or more"),
  `bank { place, count }` from the bank's `bank:opened` (opened inside the place: "Use the Bank in
  Nardah" inside the Nardah bank page's square, "Bank at Mount Quidamortem" inside its bank's outline,
  "Use the Bank on Lunar Isle" anywhere on the island, which has one bank, "Use the Bank Chest inside
  Fortis Colosseum" in the lobby under it, the box round the walls around the Bank chest page's pin
  for it: a page's location lines, `{{ObjectLocLine|x:..,y:..}}`, are map points too),
  `npc-op { npcs, option, count }` from the NPC option listener's new `npc:operated` { player, npc,
  npcId, option } (a menu option something answered: a Talk-to that started a dialogue, a Pet;
  "Nothing interesting happens" is none): "Talk to a Gladiator (Fortis Colosseum)", "Talk to Ilfeen in
  Tirannwn", "Talk to the Mysterious Old Man in Falador", "Pet Renu"; every cache NPC of the name
  with that option is one of the linked NPC page's ids (`<dir>/npcs/<page>.wikitext`), so the name
  is that NPC,
  `object-op { objects?, objectIds?, option?, event?, place?, area?, count }` from the object interaction
  pipeline's `object:operated` (a loc's menu option something answered, not a click nothing did;
  `objectIds` cache ids and/or `objects` the loc's names, the option lower-cased): "Fill a Crate
  with Bananas" (the crate's `fill`, so a `Search` is none), "Use the Mine cart transportation
  system" (the Lovakengj and Keldagrim mine carts), "Use the Abyss" (the twelve rifts' `Exit-through`).
  An `event` names the content's own success event instead ("chest:opened", "pottery:fired"), so only
  a real deed counts: "Open a Bronze / Black / Gold Chest" (the Shades of Mort'ton chests, by name and
  `open`), "Open a Muddy Chest" (its cache id, "open", one per open; "Open 10 Muddy Chests" the same
  trigger with a count) and "Use the Pottery Oven in Civitas illa Fortis" (the oven id and `fire`,
  the cache's spellings of its name) credit nothing for a locked chest, a wrong key, an empty pack or
  an empty oven. The option must be the one the task names, so a wrong option or another id is no deed,
  `item-op { items?, itemIds?, option?, amount?, count }` from `PluginManager.emitItemAction`'s
  `item:operated` (an inventory item's own action something answered, by cache id and/or name, the
  option lower-cased): "Open the Mystery Box", "Open a Frozen Cache"; a single `open` of one pouch is
  not the `open-all` of twenty-eight (that task is a `coin-pouch`, below),
  `shortcut { shortcuts, count }` from the Agility plugin's `agility:obstacle`, now with the
  shortcut's own name (`agility-shortcuts.json`'s; a course obstacle has none): "Use the Stepping stone
  (Shilo Village) in Shilo Village", "Cross a Pillar (Revenant Caves) in the Revenant Caves" (any of
  the easy, medium and hard pillars; the place only says where it is),
  `deed { event, items?, where?, level?, count }` (`level { skill, level }`: the player's real level) from a content plugin's own event of one deed, the generator's
  table naming the event for the task's name and description (its `itemId` one of the items when the
  trigger names them): "Worship the Ectofuntus" (`ectofuntus:worshipped`), "Fill a Large / Giant
  Pouch" (`runecrafting:pouch-filled`, essence put in that pouch), "Activate an Imbued Heart"
  (`imbued-heart:invigorated`), "Load a blowpipe with Rune / Dragon Darts"
  (`toxic-blowpipe:darts-loaded`, those darts, unpoisoned), "Open a Looting Bag" (`looting-bag:opened`),
  "Activate an Arcane or Dexterous Prayer Scroll" (`prayer:scroll-read`, either scroll read),
  "Switch to the Lunar Spellbook" (`MagicSpellbook.changeSpellbook`'s new `magic:spellbook-changed`
  { spellbook: "lunar" }, `where` the event's own fields), "Turn off your run" (the run toggle's new
  `player:run-toggled` { running: false }), "Perform a Special Attack", "Use the Special Attack of a Dragon Axe", "Blow the
  Soulflame Horn" (`CombatSpecial.drain`'s new `combat-special:performed`, its `itemId` the weapon
  wielded), "Set Up a Dwarf Cannon" (`dwarf-cannon:set-up`, the fourth part on), "Rake a Flower
  Patch" (Farming's `farming:raked` { patchType: "FLOWER" }), "Fill a Bucket With Supercompost"
  (`farming:bin-taken`, a bucket filled at the bin), "Defeat the Penance Queen"
  (`barbarian-assault:queen-kill`, Barbarian Assault's queen killed),
  "Find a Gout Tuber" (the tai bwo wannai clean-up's `tai-bwo-wannai-cleanup:gout-tuber`),
  "Get Stung By Bees" (Merlin's Crystal's hive's `bees:stung`), "Receive a Crystal Acorn from
  Pennant" (Pennant's `pennant:crystal-acorn`, its `itemId` the acorn),
  `pet { skilling, count }` from Pets'
  `pets:obtained` (a skilling pet has its skill, a boss pet none: "Obtain any Boss Pet", "any
  Skilling Pet"), the items a source obtains (`obtain`, `obtain-all` and the per-source kinds,
  below), and `eat-heal { heal }` from `food:eaten`'s `restores` (what
  the food restores, at full health too): "Eat / Drink a X" by the description's item or else the
  name's, a place ("in Auburn Valley", "from a bird bath") none. The generator derives them from the
  name and the Wiki's description, read with its links' targets (something worn in a league area,
  "while inside" too, is an equip task with an `area`, checked as it goes on and as the player
  crosses into a map square; a set an equip task names is the
  cache's item set, enum 1034's pieces as the Grand Exchange's set exchange reads them: "a full set
  of Ahrim the Blighted's equipment" every piece, "any piece of the Justiciar Armour set" any,
  "a full set of any Barrows equipment" one whole Barrows set (`equip-any-set { sets }`); a set the
  cache has no item set for is its Wiki page's (the description's link, saved as
  `<dir>/sets/<page>.wikitext`): its `{{Infotable Bonuses}}` or `{{Skill outfit}}` table of pieces,
  or the pieces its `{{Infobox Set}}` pictures link to, every one a cache item ("a full set of Armadyl
  armour"; Void Knight's three tables, one per helm, are three whole sets; tables that share no piece,
  Crystal armour's weapons, armour and tools, leave it unmapped), and a
  Barrows "piece of armour" is no weapon; an equip-all slot may be "either
  some platelegs or a plateskirt"; a worn item is as the cache spells it, "Seer's Ring" the Seers
  ring, "vambs" vambraces; what only restates the deed is
  dropped first: "whilst fishing", a rune's "from Essence at the Fire Altar", where something worn
  comes from ("Amy's Saw from Mahogany Homes", "a Pearl fishing rod, purchased from Alry"), the
  tree logs come from ("Chop 75 Magic Logs from Magic Trees"); a produce task's
  trailing league region is its `area`; a subject the name doesn't resolve is taken from the
  description: "Clean a Grimy Guam" is the guam leaf, "Equip an Enchanted Slayer Staff" its "Slayer's
  staff (e)", "a pair of Dragon Claws"; a linked subject whose title is no cache name is what the
  linked page's infobox names (`<dir>/subjects/<page>.wikitext`, the redirect followed), when every
  cache entry of that name, less banknotes and placeholders, is one of the page's ids: "Mithril
  Grapple" would be the Mith grapple but the unfinished grapple shares the name, "Red chinchompa
  (Hunter)" is the Carnivorous chinchompa, "Granite" any of its three weights, "the Webweaver" either
  Webweaver bow (no Chompy bird hat rank is one: every rank's hat has the one name); "Chop down an
  arctic pine tree" is its logs; "Ferment" makes wine; a tree chopped is its logs; a boss "in" its
  own lair, a Combat Achievements monster, is just its kills: "Defeat Vorkath on Ungael 50 times";
  a minigame or group encounter completed is the monster its plugin credits (also the Moons of
  Peril, the Royal Titans, the Wintertodt), `credited` so a death of the same name
  elsewhere is none: the Gauntlets' Hunllefs, the Fight Cave's TzTok-Jad, the Inferno's TzKal-Zuk,
  Tombs of Amascut's normal and expert raids) ("[[Oathplate chest|chest]]" is
  the Oathplate chest): "Equip a/an X" and the description's list ("either A, B or C" any one, "A,
  B and C" all); "Catch / Chop / Mine / Cook / Craft / Fletch / Smelt / Smith / Make / Create /
  Brew / Clean / Cut / Spin [N] X" ("Successfully" before it is the deed; a potion's name without
  "potion", whatever its dosage) as an item made (a fish caught raw, a herb counted clean; a catch with
  no raw fish is a creature hunted); "Pickpocket X [N times]" with the description's
  alternatives; "N <tier> Clue Scroll(s)". "Equip any Godsword" is every godsword its page's
  {{plinkt}} names, plus an ornament kit the cache has of one. "Equip any piece of Zenyte Jewelry"
  is the four enchanted pieces and each one's cache forms; "Equip every piece" the same four
  gathered over time (`equip-each`; the amulet and the necklace share the neck slot, so they cannot
  be worn at once). "Equip any piece of armour from the moons
  of peril" is every piece of the Moon equipment page's three tables. "Equip any Mithril weapon" (and
  the adamant, rune and dragon ones) is that equipment page's Weapons tables. "Equip a basic elemental
  staff", an elemental or combination battlestaff or mystic staff, is the linked section's table (a
  plain battlestaff is not an elemental one). "Equip any piece of Crystal Armour" and the full set are
  the helm, body and legs, including a degraded piece. "Equip a piece of Beekeeper's Outfit" is the
  outfit page's pieces. "Equip a full set of tier 5 Shayzien armour", of Graceful and of the prospector
  kit are those pages' pieces (a graceful recolour shares the cache's name, so it is the same set). Trailblazer Reloaded's prospector outfit also takes golden pieces, mixed (6 December 2023 changes).
  "Equip a completed God Book" is the six books; "Equip a Damaged God
  book" is the cache's "Damaged book". "Equip any Team cape in the Wilderness" is the cache's team
  capes, worn there. "Equip any Godsword"/"any spear (kp)" and the recoloured Graceful, the guild
  hunter, Smith's, Farmer's, Carpenter's, Raiment of the Eye, Tai Bwo Wannai Villager and Vyre Noble
  outfits are those pages' pieces (the Farmer's jacket or shirt one slot); a full Tai Bwo Wannai
  Villager set is its five. "Equip a Full God Dragonhide/Rune/Vestment Set" is one god's whole set
  (each of the six gods' coif, body, chaps and bracers; full helm, platebody, legs or skirt and
  kiteshield; or robe top, legs, mitre, cloak, stole and crozier). "Equip an Ornament Kit Item" is
  the cache's 68 worn "(or)" items; "Equip an Eternal Slayer Ring" the "Slayer ring (eternal)".
  "Equip a Chompy Bird Hat" by rank is the cache id whose examine names that rank (the one name
  every rank shares needs id). "Equip a Monkey Backpack" is the cache's worn "Monkey"; "a full set
  of Yakhide Armour" the two worn "Yak-hide armour" ids; "a Gilded or Trimmed Wizard Item" the gilded
  armour page's Armour section or a (t)/(g) wizard piece. Tasks naming a count of distinct items
  gathered over time are `equip-count` ("N unique Echo Items": the cache's "echo ..." items, one
  item's charge states grouped, and Demonic Pacts' ten echo uniques) and `equip-each` (every godsword,
  every completed god book, the three Cerberus boots - or Avernic treads (max) alone). "Restore 75 or more Prayer Points at any altar" is `prayer-restore`; its `place` (as `check-health`'s) counts only restorations the player stands inside ("Restore 90 Prayer in Prifddinas" at the city's own altar). A description naming a group ("any kind of logs"), a
  place or a condition leaves the task unmapped; so does a parenthesis remark, while one without a
  space is part of a name ("(c)", "(u)").
- **Obtained items** (`obtain { items, source?, count }`, `obtain-all { items, count }`, and the
  per-source kinds `coin-pouch`, `archery-target`, `miscellania`, `colosseum-glory`,
  `motherlode-nuggets`, `nest-seed`, `haircut`, `agility-tickets`, `agility-ticket-streak`): an
  item a source really hands over, told apart by source so a deed is credited only from the one it
  names: `"fishing"` (`fishing:junk`: a Casket, an Old boot), `"mining"` (`mining:gem`, and a gem
  rock's own `mining:success`), `"geode"` (`mining:geode`), `"random-event"` (`random-events:reward`),
  `"impling"` / `"crystal-impling"` (`hunter:impling-loot`), `"nest"` (`woodcutting:nest-search`),
  `"rogues-chest"` (`rogues-chest:loot`), `"cache-open"` (`phantom-muspah:frozen-cache`),
  `"drop"` (`npc-drops:roll`: only the drops the roll really granted, never a potential entry) and
  `"logged"` (`collection-log:obtain`, the reward plugins). A task naming no source takes any of
  them, its item being unique to its source (e.g. the Big Harpoonfish). `obtain-all` gathers every
  one of its items over time, kept in `league:task-obtained` (task id -> the units seen) so the same
  item twice is no new one and the progress survives a logout ("Obtain every Revenant weapon"). A
  single-source task reaching an amount is its own kind: `coin-pouch { coins?, pouches? }` a completed
  open's coins or pouches ("Obtain 800 Coins From Coin Pouches At Once", "Open 28 Coin Pouches at
  once"), `archery-target { points }`
  a finished Target round's score, `miscellania { approval }` a collection made at least that
  approval ("Collect Miscellania Resources at Full Approval"), `colosseum-glory { glory }` a run's
  running Glory ("Obtain 40,000/58,000 Glory"), `motherlode-nuggets { count }` golden nuggets from
  the Motherlode sack, `nest-seed { items }` one of the seeds a bird's nest hands over,
  `haircut { count }` a makeover kept on the hair type, `agility-tickets { count }` the Brimhaven
  Agility Arena's tickets ("Redeem 50 Wilderness Agility Tickets"), and
  `agility-ticket-streak { tickets }` a run of clean tags with no missed pillar ("Receive 30 Agility
  Arena Tickets without missing any pillars"). The streak adds tickets after modifiers such
  as Hotfoot and Karamja Diary bonuses. Voucher-only multipliers do not advance it.
- **Named places** (the catalog's `places`, by key: a guild, a dungeon, an island, each `{ name,
  page, source, rects }`, boxes of tiles on any plane): a task's place that is no league area
  ("Enter the Crafting Guild", "Defeat a runite golem inside the Wilderness Resource Area") is a
  `place` on its trigger when the generator's place table knows its bounds, each from one source
  checked against another: the Wiki page's own outline (`{{Map|mtype=polygon}}`, or its
  `square` or `rectangle` as Module:Map draws them; the tiles whose centre it holds; Marcellus's
  patch its own `mtype=square|r=5`), the server's Slayer areas (`slayer-areas.json`, less any other area's box that
  overlaps), an explicit rectangle the plugin names (Prifddinas, Catherby, the Mage Arena bank), or the
  tiles the cache's walls, fences and shores enclose around the page's map point
  (with what they surround; an island in open sea its box); every place must hold one of its page's
  map points, or every spawn of the NPCs it lists. The pages are saved as
  `<dir>/places/<page>.wikitext`, and a place is at most 192 boxes. A trigger with a `place` counts
  only deeds done, and kills made, inside it: a kill ("in the Wilderness Resource Area"), a
  produce ("Cook 20 Sharks in Darkmeyer", "Craft a Lava Rune at the Fire Altar"; the name's and the
  description's place must agree) or a theft ("Steal a Chisel from a crafting stall in Keldagrim";
  "Thieve" is "Steal"). `enter { place }`: the player inside it, each of its
  boxes a zone (`onZoneEnter`, so a step, a teleport or a login there counts): "Enter the X" or
  "Visit X" whose description names the same place ("in the Kebos Lowlands", where it lies, says
  nothing more). A place without such bounds stays unmapped. A Demonic Pacts place may come from the
  server itself when the page's own outline is unusable: the Dagannoth Kings' lairs in the Waterbirth
  Island Dungeon (the DagannothKings plugin's own boxes) and the Karuulm Slayer Dungeon
  (`slayer-areas.json` with the regular Hydra's spawns, its page having no map point), or a box the
  plugin names (Prifddinas's own walls with the crystal patch, the house portal and the altar inside;
  Catherby's farming area; the Mage Arena bank cave's room, where Gundai the banker stands) and the
  cache's walls around the page's pin for an open town (Lletya, with its fruit tree patch inside).
- **One of each**: `kill-each { npcs: { name: count }, area? }`, that many deaths of each NPC,
  counted per NPC in `league:task-kills` ("Defeat a Moss giant, Fire giant & Hill Giant in Kourend",
  every one a cache NPC, the league area that follows).
- **Kills in a league area**: a kill task whose place is a league area ("Defeat a Snake in
  Karamja", "on Karamja", "within Morytania", "in the Fremennik Province", "in Varlamore
  underground") gets `area`, the areas plugin's id (`league-areas.json`; the task list's own enum
  numbers Kourend 10, the map 20), and counts only kills whose tile `league:area-at` puts there
  (the death's tile, or the player's for a credited kill). A task whose NPC has another name where it stands takes that
  name in the overlay ("Defeat a Bloodveld in Tirannwn" is the Mutated Bloodveld, a troll the Mountain and Ice trolls),
  or its id where two share one name (the tortoise with riders, 6076).
- **Conditional kills** (`kill { ...condition }`, read off the killing blow): the runtime records
  the last hit each player lands on an NPC (`onCombatHitResolved`) and reads it at the NPC's death,
  so a task can require the final blow from a named weapon or weapon type (`weapons`, "with a
  Mithril Spear"), a spell (`spells`, "with an earth spell"), a combat style (`style`, "with
  melee"), equipment worn at the death (`worn`, "while dressed like it"), a single blow of at
  least the target's hitpoints (`oneHit`, "in one hit"), a target that never hurt a player
  (`noDamage`, "without taking any damage from it"), or no other player's damage (`solo`; on a
  `credited` kill it is the encounter's report instead, above); a count
  within a time window (`window { count, ticks }`, "3 chickens in 6 seconds", "8 penguins within 5
  seconds") keeps the ticks of its kills for the session (not persisted). `kill-any-with { items,
  count }` is any attackable NPC killed with one of the items as the final blow ("5 creatures with a
  mace"); an `excluding` list of names does not count (Inferior Demonbane: "Imps do not count"); `kill-any-one { npcs, count }` is one of a group reaching the count on its own (the God
  Wars generals). A `kill-each` may carry `noLeave`, keeping its one-sitting kills only while the
  player stays inside its place ("the Dagannoth Kings without leaving"; reset when the player
  leaves, read off a zone exit from the place, a crossed map square and login rather than a per-tick
  hook). A task that is itself a Combat Achievement is `ca-complete { task }` off the
  achievements plugin's `combat-achievements:completed`, backfilled at login from the plugin's
  `combat-achievements:has-task` ("Defeat Awakened Vardorvis" is "Vardorvis Sleeper", "Defeat Vorkath
  5 Times Without Special Damage" is "Dodging the Dragon").
  "Convert 2,000 Daeyalt shards into essence" is the deed `daeyalt:converted { amount }` (Noranna, one go).
  "Complete a task for the Wise Old Man" is the deed `wise-old-man:task-completed { hard }` from wiseoldman/Tasks.WiseOldMan.js's item deliveries.
- **Experience** (`Triggers.LeagueTasks.js`): `experience { skills, amount, count }`, at least
  `amount` XP in `count` of the skills, on `onExperienceGained` and at login. "Obtain N Million
  <Skill> XP"; "... XP in a combat skill" takes the description's list (Prayer is in the 100
  million one's); "... in any non-combat skill" and "... in N non-combat skills" every skill but
  the six the description excludes (Sailing left out).
- **Diaries**: `diary { diary, tier }` ("Complete the Easy Ardougne Diary", "Kourend and Kebos Hard
  Diary Tasks"; the diaries plugin's keys), complete when `diary:is-complete` says so, checked after
  every `diary:task` (the diaries plugin, loaded first, has counted it) and at login. A kill
  task's league area may come from its description too ("Defeat Callisto": "... in the
  Wilderness").
- **Combat Achievements**: `ca-tier { tier }` ("Combat Achievements Easy Tier", the plugin's
  `combat-achievements:tier`; `all: true`, "All Easy Combat Achievements", its `allTasksDone` instead of the points), `ca-points { points }` ("100 Combat Achievement Points": the plugin's summary `points`), `ca-count { count, type?, tier? }` ("1 Combat Achievement", "100 Combat Achievements", "Complete
  5 Speed Tasks", with `tier` "10 Medium Combat Achievements": that many of the tier's tasks), `ca-bosses { count }` ("Complete all tasks for 3 bosses") and `ca-boss
  { monster }` or `{ monsters }` ("Kraken Combat Achievements": a monster of enum 3970, the plugin's list;
  a group every one of them, as the Wiki's task row names it: "all three Dagannoth Kings" are DK: Prime,
  Rex and Supreme, "the Gauntlet & Corrupted Gauntlet" both Hunllefs, Chambers of Xeric "Normal mode and
  Challenge mode", Theatre of Blood and Tombs of Amascut their three modes, Godwars Dungeon "including
  Nex" its five bosses; the single-monster rows the generator could not word, such as "for the Kalphite
  Queen", are in the overlay), from the plugin's new
  `combat-achievements:summary` { player } -> completed, speed, tiers, monsters, checked on
  `combat-achievements:completed` and at login. "Within the areas you have unlocked" is not
  checked.
- **Not mapped yet:** deeds with a condition (a streak), boss kills whose wording is about the
  encounter rather than the fight ("Defeat Vorkath 15 Times Without Leaving" wants a 15th no-leave
  signal the encounter does not keep), the Echo bosses
  and the awakened variants no plugin completes (no content), a kill that is really a Slayer task's
  own condition, and kills whose NPC is never attackable (the Port Sarim prisoner); places with no
  sourced bounds (open towns, regions), open groups ("any Dragon weapon"), transport without an
  arrival signal, the minigame steps and interactions whose plugins emit no event (a dialogue's
  trade or service, a quest-only step, house building), and names the cache gives several things
  (every Chompy bird hat rank's); the Leagues tutorial's tasks are completed by the tutorial itself.
  A chest with no handler stays unmapped: the Grubby Chests (a loc the cache gives no Open), the
  Zombie Pirate Lockers (the plugin drops loot with no menu-option event), the Ornate Lockbox (a
  "Take", no lockbox handler), the Varlamore Moon Chest and its "moon key" chest (no content); so do
  a bucket of sand (no sandpit fill), a grape barrel for the Foreman (its loc has no actions), the
  icy basalt's Weiss teleport, a herring on a Mighty tree, an Elven teleport crystal, and a
  teleport-anchoring scroll (its Read task is now mapped; Abyssal demon player teleports are handled,
  while Elder Chaos druid pulls remain unsupported; see teleport-anchoring-scroll.md), and a Sacred
  eel dissection (no dissection interaction). Obtain tasks with no content behind them also stay
  unmapped: Arnold Lydspor's Swan
  Song hands over only a small fishing net ("Receive a gift from Arnold"), an Ecumenical Key is only a Nex shard
  combine here, not the Wilderness God Wars drop the task names ("Obtain an Ecumenical Key"), the
  Forthos Dungeon's Temple Key is not implemented ("Obtain the Temple Key"), the four Mysterious
  Hallowed Goods are granted nowhere ("Obtain Every Hallowed Tool"), the Memoriam Device's crystals
  are not on the server ("Find Every Memoriam Crystal"), and no Blast Mine plugin exists ("Obtain
  Runite Ore at the Blast Mine").

## Developer commands

- `::league [player]` - the character's league and points.
- `::leaguetask <id> [points] [name]` - complete a catalog task by its id, or award an ad-hoc task
  with the points given, through the real award path.
- `::leaguetasks <search>` - find a league's tasks by name or id, with tier, points and whether done.
- `::relic [tier 1-8] [slot 1-3]` - list your relics, or choose one through the usual checks.
- `::leaguerecords <trophies|statistics|rankings|firsts>` - open a main-game record screen.
- `::leagueshop` - open the Leagues Reward Shop.
- `::mastery` - your combat masteries, points and challenges; `::mastery <melee|ranged|magic>
  <tier 1-6>` unlocks one through the usual checks; `::mastery point <1-10>` awards a challenge's
  point through the real path (the only way to the Echo boss challenges here).
- `::areas [id or name]` - list your areas, the next unlock and the area you stand in, or unlock
  one through the usual checks (`::area` is AdminCommands' Area-class debug).
- `::renown <amount> [player]` - grant Shattered Relics' Sage's Renown.

## Not yet

Most task triggers (see Tasks; Shattered Relics has none yet), remaining Echo encounter coverage (notably Sol Heredit), the tier
passives left out above (clue-step progress), the boosted sources their own plugins have yet to ask
about, and Shattered Relics' rules (see its section). Each is its own item on the progress tracker.
Of the relics, the ones this cache cannot carry are their own item (Not in this cache, above).

The POH League hall's trophy case opens the same trophies screen as the Leagues Tutor
(`league_trophies` 447). Pedestals hold a displayed trophy, which still counts as held so Take
cannot duplicate it. The accomplishment scroll's options answer in that room.

The cache's "League Skill Cape Shop" (652) is not a shop: its only script (3201) creates 22 tiny
cape items and prints "Loading: <cape>" for each, a model preloader. Nothing sells through it, and
the Wiki names no such shop.

When Tutorial Island is enabled on the same world, league character profiles use the league's
onboarding only. The profile is selected before login hooks run; Tutorial Island neither starts
nor resumes on that profile, including old saves with island progress. Main characters still
use Tutorial Island normally. This keeps the quest journal mounted for the league tutorial's
Open the Leagues Menu step, including after the welcome screen rebuilds the gameframe.

The separate Leagues VI Yama's Lair plays **Sign Here** (Wiki
[Yama's Lair](https://oldschool.runescape.wiki/w/Yama%27s_Lair), cache song 280).
`YamaLair.LeagueAreaUnlocks.js` supplies the existing area's music policy for plane 0 of cache
map square 5975, including the recorded start (1503, 5602) and League Home Teleport landing
(1502, 5592). The whole map square is used as the isolated lair's boundary; the Wiki names the
music but does not draw a music polygon for this copy. The session owns unlocking and playback,
so relog/return work and manual music modes remain respected. The generated Modern and Classic
Wiki music maps are unchanged. The regression records server music output and unlock bits;
it does not establish client audio rendering or a natural end-to-end World login playthrough.

- **Leagues IV batch V**: Dig up some Magic Roots (`farming:roots` for the magic tree, also type 2); Mine 5 gem rocks in a row without failing (`mining:streak` { player, rock, streak } from Mining: consecutive landed rolls on one rock type in one mine, ended by a miss, a different rock, another mine (over 64 tiles away, a dungeon folded onto the surface above it) or logging out, so five one-gem rocks add up but four on Lunar Isle and one in Shilo do not; deed `atLeast` streak 5 on "Gem rocks" in the `shilo-village-gem-rocks` place, the Wiki's Shilo Village mine pins, since gem rocks also stand at Lunar Isle and The Onyx Crest).
- **Leagues IV batch U**: Defeat Cerberus before she summons souls (`cerberus:killed` { player, souls } from her death; `atMost` souls 0, also type 2); Complete the Theatre of Blood without any party member dying (`tob:completed` now carries `deaths`, counted per `tob:player-died` on the raid; `atMost` deaths 0, also type 2).
- **Leagues IV batch T**: Keep the veteran Void Knight at 150 hitpoints or more: `pest-control:won` now carries `knightLowest` (the Knight's lowest hitpoints in the game, tracked each tick); deed on a veteran win with `atLeast` `{knightLowest: 150}` (also types 2 and 5).
- **Leagues V gap, Aldarin nest** (overlay `5`): "Obtain a Cake from a Nest" is a deed on `aldarin-nest:retrieved` { player, itemId, swapped } (Search of the nice nest), `where` the cake (1891) that came back swapped (the Adamant scimitar left over a logout; Wiki Nest (nice)). No rsprox recording. Not done: "Use Broken Hand'z telescope" (the spectate view of a Zulrah fight has no equivalent here).
- **Leagues IV batch S**: the Natural History Quiz on `museum:natural-history-quiz` { player } (Orlando's hand-in reward, once; also types 2 and 5).
- **Leagues IV batch P**: Awakened Whisperer and Leviathan use the `ca-complete` kind on their awakened Combat Achievements ("Whispered", "Leviathan Sleeper"), so the task backfills at login and lands after the CA line; also type 5 (and 6 for the Leviathan).
- **Leagues IV batch R**: Catch a Lucky Impling bare-handed (`hunter:impling-caught` now carries `key` and `barehanded`; deed `where` `{key: "LUCKY", barehanded: true}`, also types 2 and 5).
- **Leagues IV batch Q**: Obtain a pufferfish from Drift Net Fishing: `obtain` with `source: "drift-net"`, on `drift-net:caught` { player, itemId, amount } (each item a net-owner collects, taken or banked; a discarded catch tells nothing).
- **Trailblazer League (2020) clue caskets** (overlay, type 2): the beginner to master "Complete a ... clue scroll" rows reuse Leagues IV's `clue` kind (`treasure-trails:casket-opened`).
- **Trailblazer League (2020) timed runs** (overlay, type 2): the Gauntlet in 5:00 / 8:00 and the Corrupted Gauntlet in 5:00 / 7:00 / 8:30 on `gauntlet:timed` (`atMost` 500 / 800 / 500 / 700 / 850 ticks: "or less" is inclusive, unlike the Pacts "under 4:30"); `boss:timed` { player, boss, ticks } from the Zulrah and Vorkath fights (the length their speed Combat Achievements use): Zulrah in 1:30, 0:54 and 0:42 (150, 90, 70 ticks), Vorkath in 2:00, 1:00 and 0:45 (200, 100, 75). No recording: Wiki task rows.
- **Leagues IV batch N** (overlay): `zahur:unfinished-made` { player, amount } (summed: "Have Zahur make 1,000 Unfinished Potions"), `arceuus:offering-cast` { player, spell "sinister" | "demonic", offered } ("Cast Full Sinister Offering" asks for 3 offered).
- **Trailblazer League (2020), siblings and timed runs** (overlay, type 2): Leagues IV's rows for the sawmill plank, the Varrock stray dog, the Taverley Dungeon, Steve's Slayer task, the Al Kharid gate, the desert cowhide and the juice hand-ins (100), `tob` 200 / 350 / 500, herbiboar 100 / 250 / 500; the Fight Caves in 35:00 / 25:00 on `fight-caves:completed` { player, seconds } (a won run, the clock the speed Combat Achievements use) and the Inferno in 75:00 on `inferno:completed` (`atMost` seconds).
- **Leagues IV batch H** (overlay): `enter { place }` for Zanaris and the Kalphite Lair (the lair derived from its name), `kill` Lesser demon in `wizards-tower`; Soul Wars' `soul-wars:won` { player } (the winner's `release`, rsprox 79 tick 885) and Runecrafting's `runecrafting:located` { player, itemId } (a talisman's Locate that names a direction, rsprox 83 tick 269; the message now reads "The talisman pulls towards the south-west.", as live)); the place-bound rows `lumbridge-tree-patch` (Check a grown Magic Tree in Lumbridge, types 2/4/5) and `potato-trees` (Chop a log from a potato tree: the two trees at 3146,3274 and 3259,3300, types 4/5).
- **Leagues IV batch J** (overlay): `prayer { all: [names] }` (every prayer named on at once, checked as each is switched on: "Superhuman Strength and Improved Reflexes", rsprox 73 tick 780); `fight-caves:jad-hit-unprotected` { player } (TzTok-Jad's Magic or Ranged hit that lands and is survived with no protection prayer on, rsprox 83 tick 8892); `kill` Dark wizard in `varrock-stone-circle` (rsprox 69 tick 1239).
- **Leagues IV batch M** (overlay): `thieving:dorgesh-chest-looted` { player, kind, itemId, amount } (what a Dorgesh-Kaan chest gave; "Steal a Diamond" is the Uncut diamond), and a `kill` window of 6 cows in 16 ticks (10 seconds, as 5 seconds is 8 ticks).
- **Leagues IV gaps, batch 6** (overlay `4`): "Build a Gold Sink" (the Gold sink is a sink-space piece, row 5568: Construction 47, 11,144 XP, ten condensed gold; `construction:furniture-built` key `GOLD_SINK`), "Fully deplete a Blood Essence" (blood essence is new, `BloodEssence.Runecrafting.js`: Activate, Check, a 50% extra blood rune a bound essence, a charge a rune, `runecrafting:blood-essence-depleted` at 0; docs/runecrafting.md), "Read a prayer book near a lectern" (the Great Brain Robbery's prayer book's Read emits `prayer-book:read` with `nearLectern`: a lectern object within 5 tiles, the radius ours; mapped in overlays `4` and `5`, but a god book is not counted so the task remains partial) and "Fish an old boot in stranglewood" (the dock's fishing spot, NPC 12267 "Cast", is new: a rod and bait, the Wiki's table, 7.5 XP a catch, the catch rate approximates the Wiki money-making guide's 100 catches/hour; Rada's blessing also doubles non-fish, clue bottles use base 99,000 and acorns use the Wiki's noteworthy line; `fishing:junk` now carries `place`). Not covered, and why: the five "Friend of House" tasks and "Complete Architectural Alliance" need Kourend favour, which live removed.
- **Leagues 2020 gap** (overlay `2`): "Obtain a Rune Crossbow From a Lucky Impling": successful jar loot and unjarred catches emit `hunter:impling-reward` per received item (Lucky key, rune crossbow 9185; the table already held the crossbow). Failed inventory exchanges and missed catches do not emit it. The task requires Morytania (`area: 5`); for jars, this follows the existing convention of crediting the region where the jar is opened. Not covered: the Daeyalt essence mine (the cache has the rock locs 39094/39095 but the map places none, so spawn spots are unknown), the Prince Awowogei monkey back (item and 2,000-lap Ape Atoll prize not built), Agility Arena tickets (removed live). The Trailblazer Boon completes on opening the Task List (`league:task-list-opened`, Update:Christmas 2020), for every 2020 character: live left out those who had already done "Complete 200 Slayer Tasks".
- **Leagues IV gaps, batch 5** (overlay `4`): "Spawn a Skeletal Mage" is Open on a pot of bone seeds (new `plugins/items/BoneSeeds.plugin.js`, Wiki: Bone seeds /
  Skeleton Mage (Bone Seed)): the non-attackable Skeleton Mage (NPC 4318) stands one tile away, does a random emote (the emote tab's 855-866, ours) and is
  removed 6 ticks later (ours); `bone-seeds:opened` credits the task. The pot stays (the Wiki's Open can be repeated). No recording shows it.
- **Leagues IV gaps, batch 2** (overlay `4`): a herring on a tree (`novelty:used` `herring-on-tree`, NoveltyUses), feeding the Draynor
  guard stew (`draynor-guard-tree:fed`), Conrad King's murder (`queen-of-thieves:conrad-murdered`, both options end brutally), being
  sent to Port Sarim jail (`shantay-pass:port-sarim-jailed`), charming Gertrude (`gertrude:kitten-colour-chosen`, her purchase menu),
  Ponts's "proven yourself worthy" line, praying while poisoned at Molch's altar (`altars:prayed-at` now sent for every prayer altar,
  with `x`, `y` and `poisoned`) and eating a Dorgeshuun delicacy (the Wiki's Gourmet rewards: loach, eel sushi, mushrooms, grubs a la mode, roast frog, fillets; plus bat shish, frogspawn gumbo and green gloop soup, which the Wiki's disambiguation pages also call one).
  The herring hook needs a loc named a tree with any woodcutting option (Chop, Chop down, Chop-down, Cut down, Cut), minus stumps, patches, roots, the house's Tree space and the Wiki's no-herring-line trees (Herring, Trivia: bloodwood, darkwood, strong yew, fallen, potted, tropical, Christmas, and the Halloween and Mac's evergreens; ordinary evergreens and blisterwood still answer), so spirit trees, which have no chop option, do nothing. Ponts's two Dragon Slayer II conditions are answered (finished on a members world), which the prove-yourself task needs.
  None has an rsprox capture of the task itself; the herring-on-tree lines are the Wiki's. Not done: the Draynor Manor chair that follows, Atlas, Broken Hand'z telescope.
- **Raging Echoes' Lumbridge and Pest Control kills** (overlay `5`): fists for a Chicken, an unarmed
  `UNARMED_KICK` killing blow for a Spider or Giant spider, a Cow or calf in one hit, a Duck with a fire
  spell, an Imp with an earth spell, a spear-holding Goblin (the NPC variant, whatever the player's
  weapon), a Barbarian and 5 Spinners. The Spider and Barbarian rows use Misthalin (`area: 1`), excluding
  Kourend and the Barbarian Outpost; these are regional filters, not precise Lumbridge or village boxes.
  RSProx 1718 tick 7800 records Giant spider 3017 kicked in the Lumbridge woods; 1723 tick 9718 records
  spear Goblin 2486 killed without a player spear; recording 70 includes the Barbarian Village task.
  The full spear-goblin list extends recorded IDs 2484/2486 using the shared cache model and the Wiki's
  level-5 variants. No new live-client verification is claimed.
- **Leagues IV gaps, batch 4** (overlay `4`): the Zanaris advanced jutting wall ("Take the Advanced Shortcut to the Cosmic Altar", `shortcut`) and the Wise Old Man's anger ("Have the Wise Old Man get angry with you": his shouted "EVEN IF SUCH A CREATURE WERE TO EXIST" line, the Sphinx branch of "Days gone by", or "ENOUGH! Begone from me, you foul trickster!", "Three gods?" after the Dig Site and Desert Treasure I; `WiseOldMan.plugin.js` now answers his page's "If the player has completed <quest>[ but not <quest>]:" and "hasn't completed" conditions from the quests' own state, so a player without Icthlarin's Little Helper never reaches the Sphinx lines). No rsprox capture of either; the lines are the dialogue data's. Not done: "Have a conversation with a cat" (Talk-to on a pet cat opens the Interact menu, never the catspeak conversation, and world cats play the variant without catspeak; the conversation has to be reachable first).
- **Shared deeds in Raging Echoes and Trailblazer League (2020)** (overlay `5`, `2`): the tasks these leagues share with another league by id (Puro-Puro by crop circle, Thurgo's pie, three chickens in 6 seconds, the Farming Guild tiers ...) copy the matching task's hand-maintained overlay or catalog trigger. A task with no matching donor stays open; Demonic Pacts' Morytania-unlock rum auto-award is excluded, and in Raging Echoes enhancing a trident requires a seas variant, not a swamp variant (Trailblazer 2020 accepts either). No new recording: the triggers are the donor league's, each from its own source.
- **Leagues IV gaps, batch 3** (overlay `4`): reading a Clueless scroll (NoveltyUses now answers its Read with the Wiki's line), the
  Deserted Keep lever's Edgeville option (loc 1815; Levers now emits `levers:landed` { objectId, option } once a pull really lands, so a
  teleblocked or cut-short pull credits nothing), the last Lighthouse basalt jump onto the shore (rock 4559, `agility:obstacle`; the earlier jumps
  and a jump away do not count), and a tribal mask worn with the Broodoo shield of its colour (`equip-any-set`; poison 6335 with 6215-6236,
  disease 6337 with 6237-6258, combat 6339 with 6259-6280, from the Wiki's colour pages). No recording of any of the four.
- **Leagues IV gaps, batch 4** (overlay `4`): "Equip Every Barrows Armour Set" is an `equip-each` of six `{ all: [...] }` units (a unit may now be
  a set worn together; each piece also takes its degraded names, "Ahrim's hood 75"), kept over time like other `equip-each` tasks. "Kill a
  creature in Mount Karuulm" is a `kill-any-with` in the Karuulm Slayer Dungeon with a new `without` list (Boots of stone, Boots of
  brimstone, Granite boots: the dungeon's heat protection, see karuulm-slayer-dungeon.md). No recording of either.
  Also in batch 5: "Craft a Chaos Rune using a Chaos Core": the Chaos Altar now binds every Chaos core held as eleven essence (so 22 chaos runes each at level 74) for 85 XP
  each (Wiki: Chaos core), on the same click as any pure essence; `runecrafting:cores-bound` credits the task. No other altar takes a core. Not capture-checked.
  And "Trade in a cat for death runes in Ardougne": the existing civilian sale (CivilianCats) announces `civilian-cats:sold` { itemId, price } once a sale really paid out
  (a refused or full-bag sale does not); the sale itself is unchanged.

### Demonic Pacts parity checks

- Transmute replaces loose non-stackable products in the slots consumed by the cast. The
  237/01102 shows ten loose gems converting in the same slots with no spare space
  (map clock 55046 and 55511). Its refusals of more than 10 held (55806, 55966; 23 held with 0
  free, 16 with 0, 15 with 1, 11 with 5) were a launch-day bug, fixed on 16 April 2026
  (r/2007scape, "You do not have inventory space for anymore transmuted items of that type.",
  JagexHusky); 237/01106 (tick 1690) then converts the first 10 of 13 mithril ore by slot with
  only 6 free, and no later recording shows the line.
- Hotfoot reports the runite bar as a Smithing product when delivered.
- The generic all-CA milestones count finished categories from the cache's CA boss list.
  Named sets retain their individual requirements. Existing earned points are preserved.
- The native Tasks bar uses claimed points and scales from zero up to the next relic
  marker (scripts 3204/3182). The journal scales within the current relic interval
  (3226/3227). On live, script 3226 refreshes the mounted journal after the
  claimed total. The Tasks popup keeps its native scale and packet order.

### Raging Echoes small tasks

`talk-to-hans` (a new `hans:age-told` event, emitted when Hans's age line is shown, from Talk-to's question or the Age option; Talk-to's greeting alone does not count), `teleport-to-the-fortis-colosseum` (the ring of dueling's `jewellery:teleport-arrival`) and `stroke-your-cat` (a new `cat:stroked` event from the cat Interact menu, `CatInteract.Pets.js`) are overlay rows in `league-task-triggers.json` `"5"`. No rsprox needed: the events are existing content's.

`use-the-northern-staircase-in-lumbridge` (Climb-up on loc 56230 in the hand-placed `lumbridge-castle-north-stairs` box), `pick-a-cabbage-in-varrock` (`world:picked` in map square 50,52), `get-a-gem-from-a-gorak` (an awarded uncut gem from a Gorak), `defeat-a-gang-boss` and the two Hunters' loot sack tasks (`hunter:sack-opened` { player, tier }) are overlay rows too.

### Trailblazer League 2020 small tasks

`earn-some-slayer-points` (the new `slayer:points-earned`, emitted by `Tasks.Slayer.js` when a task's points are granted: not Turael's, the free tasks', or another plugin's grant), `unlock-bigger-and-badder` (`slayer:unlocked`, the shop entry's cache name), both Dorgesh-Kaan diamond tasks (`thieving:dorgesh-chest-looted`) and `have-zahur-make-1-000-unfinished-potions-at-once` (`zahur:unfinished-made` with `atLeast: { amount: 1000 }`: one batch, "in one go") are overlay rows in `league-task-triggers.json` `"2"`, from the same events the other leagues' rows use.

The timed 2020 tasks: the Theatre of Blood in 20:00 and 16:00 (`tob:completed` now carries the challenge `ticks` and party `size`; three players or fewer, 2,000 and 1,600 ticks) and the Nightmare in 3:00 (a new `nightmare:killed` { phosani, ticks, team } from `Fight.Nightmare.js`; five players or fewer, 300 ticks, not Phosani's).

`reach-level-5-in-every-barbarian-assault-role` (2020): `barbarian-assault:role-levelled` now carries `lowest`, the least of the four roles' levels; a character who reached level 5 in every role before the league's task existed completes it with the next upgrade only (there is none past 5), so it counts roles levelled in the league.
### Trailblazer League 2020: Last Recall

Last Recall (tier 2) grants the Crystal of memories at a bank (the crystal and its Teleport-back are Trailblazer Reloaded's: `CrystalOfMemories.LeagueRelics.js`, effect `crystalOfMemories` now for leagues 2 and 4). The 2020 page names no cooldown, so it has none (ours; Reloaded's is 6 minutes less one per 300 total levels). The Wiki's excluded places (Agility Pyramid, Entrana, underwater Fossil Island, Mogre Camp, Pyramid Plunder: Last Recall (Trailblazer)) apply here too, through the shared `recallAllowed` (Shattered's `noRecall`). The Sage is not in a 2020 world, so a lost crystal is not given back.

### Trailblazer League 2020: Infernal Gathering

The 2020 tier 5 relic grants the same Trailblazer axe, pickaxe and harpoon at a bank (custom items 50003-50005) and burns, smelts and cooks what they gather as Trailblazer Reloaded's does (effect `infernalGathering`, now leagues 2 and 4), with two differences the Wiki gives (Past appearances): the 2020 tools had no Toggle, the effect always on (the op stays on the shared item and refuses in league 2: "Nothing interesting happens."; a stale off-attribute is ignored there), and no extra speed (Reloaded's relic text gives the one-tick and two-tick bonuses; 2020's calls the tools crystal-tool variants with no requirements). League 2's axe and harpoon are therefore ordinary speed, and its pickaxe mines at a crystal pickaxe's pace (3 ticks, 1 in 4 a tick less on a members world), given where Mining picks the pickaxe (`mining:pickaxe-row`), so shooting stars, Guardians of the Rift and the other loops pace the same. That the 2020 tools had no tick bonus is inferred from the Wiki not stating one. The 2020 tools are destroyed on death (Wiki, Trailblazer pickaxe, Past appearances: `effects.infernalGathering.destroyOnDeath` [2]; `keepRelicItem` otherwise keeps every relic item, and Reloaded's rule is unchanged) and a league 2 character gets a lost one back from the Leagues Tutor (the cache's one Leagues Tutor, multinpc 317 at 3226,3215 in npc-spawns.json, which shows as NPC 316 `league_tutor_normal` because tsps never sets the `league_account` varbit; no second tutor is spawned, and the Wiki's league-world version is 315 `league_tutor_league` with Collect-items, not used here. `sage` in the league 2 relic data has no `spawn`, only the `near` tile 3226,3215 and `nearDistance` 10, which covers the Wiki's pin 3225,3212; Talk-to "Do I have any League items to collect?", the same handover as the Sage. There is no Leagues Tutor at the Grand Exchange). No rsprox recording of either.



Catalog generation can preserve offline leagues when the legacy Wiki mirror is unavailable:
`--preserve-offline-from <baseline.json> --baseline-sha256 <sha256>` treats the existing complete
catalog as an explicit immutable input, preserves offline league sections and their referenced
places unchanged, and regenerates the live/era-backed leagues normally. The output records the
baseline hash and preserved league types. This does not regenerate Trailblazer 2020: its own
`generate-league2-tasks.mjs` still needs the offline Wiki database. The 7474 regeneration uses
main `6e2a5415bfa8ed3697ec1388988cd219ee312dbe`'s catalog (SHA-256
`a238d58649d21c271f656e586abb4722299b7682247cb1d34ea2c069ed0d3aac`) for league 2.

Raging Echoes reaches the Ancient Guthixian Temple and its tormented demons without While Guthix Sleeps: a sapphire
lantern on the Chasm's light creature, or the Guthixian temple teleport (Wiki, Raging Echoes League).
Echo boss kills count towards the Combat Achievements kill-count tasks (Wiki, Raging Echoes, 10 December
2024): the tasks compare the normal kill count plus the saved Echo count (`echo-boss:progress`), checked after
each Echo kill's lines and at login; the normal count and its varp stay as they are. Sol Heredit and the Corrupted Hunllef are
reported by the Colosseum and the Gauntlet.

### Items made outside the skills' loops

Some content makes an item without a skill's make-X loop and says so with `items:made` { player, itemId,
amount }. It is not `skills:produced`, which production relics add to. Its makers: `SunfireWine.RalosRise.js`,
`Saturate.ImbuedHeart.js`, `MagicFang.plugin.js`, `CelestialRing.ShootingStars.js` (the signet),
`DragonShields.Smithing.js`, the divine rune pouch in `Items.TombsOfAmascut.js`, Animal Wrangler's cooked catch
(`AnimalWrangler.LeagueRelics.js`), the juniper charcoal emptied from a furnace (`Charcoal.Farming.js`), dynamite and its pot
(`Dynamite.Firemaking.js`), and the bars and cooked fish of Infernal Gathering's pickaxe and harpoon
(`InfernalGathering.LeagueRelics.js`, with Endless Harvest's extras). The tools' burnt logs are sent as
`league:log-burnt` { player, itemId, amount, tasks: true }, as Woodsman's are, for the Burn tasks. The 5 November 2020
update (Update:Revenant_Cave_Tweaks_and_Leagues_II_Fixes) made the cook, smelt and burn tasks track progress when the
Trailblazer harpoon, axe or pickaxe effect triggers, and the 2020 relic page says the same; Reloaded carries it over (ours).
The same update names "any of the standard Infernal tools", so the infernal axe, pickaxe and harpoon tell the tasks too, though
they destroy what they process: the log burnt (`league:log-burnt`), the bar the ore would have made (`smithing:bar-for-ore`) and the
cooked fish (`cooking:cooked`), each `items:made` of one. Raging Echoes' Lumberjack (burnt logs) and Power Miner (smelted bars)
tell them as the Echo harpoon does (rsprox 227/910440 and 227/910486), and the Echo axe's burnt maple log moves the Burn task
in rsprox 234/3275 (tick 5802); no recording shows the Echo pickaxe on a Smelt task (ours). The infernal axe's
`league:log-burnt` carries `source: "infernal"`, which Hot On The Trail skips: the Wiki gives scroll boxes to logs burned when
Firemaking and by Slash & Burn (ours for the axe). The only listener of `items:made` is the task counter, and the only other
listener of `league:log-burnt` is that fragment. In Trailblazer
(2020) tin ore becomes the bronze bar (the relic page), which no later league's page says (`tinBronzeLeagues`).

- "Create 100 Jugs of Blessed Sunfire Wine" (leagues 5 and 6) counts each jug of sunfire wine as it is made, and
  not its blessing: the varbit `league_task_create_jugs_of_blessed_sunfire_wine` goes up on the tick of each jug
  (rsprox 4054 ticks 3954 and 3958), and both leagues' Wiki pages say blessing is not needed.
- "Drink a Strength Potion" also takes a moonlight potion in Leagues VI (the task's Wiki note; Leagues IV and V
  have none).
- "Craft a Celestial Signet" takes the signet charged or not; "Craft a Toxic Blowpipe" is the empty blowpipe in
  leagues 2 and 3 too.
- "Catch a wild kebbit", "Catch a Pyre fox" and the sunlight and moonlight antelope tasks count the catch
  (`hunt`), not the raw meat, which no event names.
- No trigger can fire yet for these, since nothing on the server makes the item: the Catherby and Ghorrock
  teleport tablets and the silklined herb sack.
