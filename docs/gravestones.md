# Gravestones, Death's Office and Death's Coffer

A PvM death's lost items go to a gravestone only the player sees. It lasts 15 minutes, and then
its items go to Death's Office. Death returns them for a fee, and Death's Coffer pays fees from
sacrificed items. The first death that loses items brings the player to Death for a tutorial.

| Plugin | Units | Contents |
|---|---|---|
| `server/plugins/world/Gravestones.plugin.js` | `gravestones/` | the grave, its interface and timer, fees, and the storage of grave, office and Coffer |
| `server/plugins/areas/DeathsOffice.plugin.js` | `deathsoffice/` | the entrances, the office instance, Death, item retrieval, the Coffer interface, the tutorial |

Gravestones keeps everything a player owns here. Death's Office reaches it through `gravestones:*`
custom events (listed in `gravestones/Events.Gravestones.js`). Core gives them two things: the
`onPlayerDeathDrops` hook, which fires once per death with everything about to be lost, and
`Player.lastInputCycle`, for the idle pause.

**Sources:**
- **rsprox captures:**
  - deaths and graves (recordings 426, 1084, 1085, 2508);
  - Death's Office entrances and exits from Lumbridge, Ferox Enclave and Civitas illa Fortis (4266, 1106);
  - Death's greetings and early collection (86, 89, 1751, 1764, 1851, 2509);
  - every retrieval button but 1/5/X/All (86, 89, 1751, 4266);
  - Coffer deposits (1106, 4266).
- **the OSRS Wiki:** Grave, Death, Death's Office, Death's Coffer, Items Kept on Death, and Death's dialogue transcript (also in `npc-dialogues.json`).
- **this cache:**
  - the gameval names of every var, inventory, interface component, NPC and loc used;
  - the All Settings structs for the three settings;
  - the `gravestone_<style>_<n>` multinpcs.

## Which deaths make a grave
- **PvM deaths** put every lost item in the grave, untradeables included, but for a broken Dizana's quiver up to level 20 Wilderness, which stays with its owner ([broken items](broken-items.md#which-items-and-the-costs); `gravestones:pvm-stays`). Before, untradeables outside the kept ones were always kept.
- **A death to a player** drops the tradeable items for the killer and puts the untradeable ones that neither break nor come apart in the grave ([items kept on death](items-kept-on-death.md#a-players-kill-untradeables-in-the-grave)).
- **No grave:** a death to a monster in the Revenant Caves, which counts as a PvP one ([items kept on death](items-kept-on-death.md#in-the-revenant-caves)), a death in Bounty Hunter's arena, Ultimate Ironmen's deaths, and every death in a world with `pluginConfig` `"Gravestones:enabled": false`.
- **Plugins that already handle death items** (minigames, item retrieval services) run first. A grave only gets what they leave.
- **A looting bag's contents, and a charged bracelet of ethereum,** go with the other lost items after a PvM death: to the retrieval service where there is one, else to the grave.
- **Adding a retrieval service:** use the shared one, [below](#item-retrieval-services). One that takes items one by one in `onPlayerDeathItemDrop` (Nex, Hespori) also calls `takeLost` (`Extras.Gravestones.js`) for the untradeables and for what other items paid out, such as a looting bag's contents.
- **Losing what a service holds:** any unsafe death does it, PvP and deaths that lose nothing included (Wiki, [Item Retrieval Service](https://oldschool.runescape.wiki/w/Item_Retrieval_Service)). A service clears its lot in `onPlayerDeathDrops`, which safe deaths never reach, and on `item-retrieval:unsafe-death` { player }, which the raids and the Gauntlet send for a death that isn't the engine's own. It also answers `item-retrieval:items` and `group-ironman:wipe-tradeables`.
- A mode can route a death differently through the `gravestones:rules` request (`tradeablesToFloor`, `untradeablesToGrave`); only permanent Deadman does (docs/deadman-mode-preparation.md). `tradeablesToFloor` leaves on the floor what was tradeable as the player carried it, food and potions in the Wilderness too; the rest go to the grave, used Barrows pieces and an imbued ring of wealth with its coins included (`onPlayerDeathDrops`' `fromUntradeables`). With no listener `tradeablesToFloor` is false and `untradeablesToGrave` null, and nothing above changes. Bounty Hunter's arena answers `untradeablesToGrave` false: no grave.
- **Supply piles:** with "Food/Potions can form supply piles on death" on (setting 84, `gravestone_supplypiles_disabled` 0), lost food and potions drop where the player died: "Some supplies have been dropped where you died." Food and potions are items with an Eat or Drink option.
- **Wilderness PvM deaths:** food, potions and phoenix necklaces are deleted (a looting bag's go in the grave: [looting-bag.md](looting-bag.md#death-wiki)), and an existing grave moves to the new death.
- **Instances:** an instance plugin can say where its deaths' graves go by answering `gravestones:grave-location`. Otherwise a death in a private area puts the grave at the respawn point. The spots are [below](#deaths-in-an-instance).
- **Deaths without a grave in an instance** (an Ultimate Ironman's, or anyone's with graves off): the items drop on the grave's tile, in the open world. The Wiki: Ultimate Ironmen's items "will still be put outside" ([Ultimate Ironman Mode](https://oldschool.runescape.wiki/w/Ultimate_Ironman_Mode)), on "the tile other players would find their gravestone" ([Items Kept on Death](https://oldschool.runescape.wiki/w/Items_Kept_on_Death)). They keep their owner and their timer. Kept items that don't fit in the inventory land there too. Bones stay where the player died. Retrieval services (Vorkath, Nex, Zulrah and others) take the items first, as before, and PvP deaths drop where they happen.
- **The four God Wars boss rooms**, shared or private: the grave stands outside the room's door, and an Ultimate Ironman's items lie there too. In a shared room a normal player's food and potions stay inside (Wiki, God Wars Dungeon: "Consumables, however, will remain inside"). A private room goes with the player, so there they go in the grave. Elsewhere in the dungeon nothing moves.
- **The Moons of Peril arenas and Scurrius' shared lair** already sent graves outside. An Ultimate Ironman's items now go to the same tile.

### Deaths in an instance
Each plugin answers `gravestones:grave-location` with its own way-out tile. "Ours" means no recording or Wiki text gives the spot, so we use the walkable tile beside the entrance.

| Place | Tile | Source |
|---|---|---|
| Araxxor | 3658, 9815 | rsprox 1084, 1085, 1157: graves on this tile and beside it |
| Echo Thermonuclear smoke devil | 2379, 9452 | rsprox 1161: a grave one tile away |
| Brutus | 3264, 3291 | rsprox 911393: a grave on this tile |
| Yama | 1439, 10076 | rsprox 940003: a grave on this tile; 799, 3386, 900090: one or two tiles north ([yama.md](yama.md#a-death)) |
| Obor, Bryophyta | 3095, 9833 and 3174, 9900 | Wiki, Instance: "by the entrance"; the exact tile is ours |
| Mad Angel | 2539, 2216 | Wiki, Instance: "outside instance entrance"; the exact tile is ours |
| Skotizo | 1662, 10049 | Wiki, Instance: outside the altar in the Catacombs; the exact tile is ours |
| Echo King Black Dragon | 3067, 10254 | Wiki, Instance: a private lair's grave is beside the Lava Maze Dungeon's lever; the exact tile is ours |
| God Wars boss rooms | Bandos 2862, 5354, 2; Armadyl 2839, 5294, 2; Saradomin 2909, 5265, 0; Zamorak 2925, 5333, 2 | Wiki, God Wars Dungeon: outside the boss room; the exact tiles are ours |
| Alchemical Hydra | 1354, 10259 | ours; only kept items that don't fit: the rest go to [Orrvor quo Maten](alchemical-hydra.md#item-retrieval-service) |
| Grotesque Guardians | 3426, 3541, 2 | ours; only kept items that don't fit: the rest go to [the magical chest](#the-grotesque-guardians-magical-chest) |
| Shellbane gryphon | 3176, 2476 | ours |
| Tempoross | 3137, 2840 | ours: the Ruins of Unkah's dock |
| Drift net fishing | 3729, 10294, 1 | ours |
| Tithe Farm | 1804, 3501 | ours: outside the farm door |
| Camdozaal Vault | 2970, 5823 | ours: outside the vault door |
| Temple Trekking | 3436, 3485 or 3477, 3235 | ours: where the trek set out |
| Elvarg | 2845, 9636 | ours: the near side of the wall |
| Count Draynor | 3115, 3356 | ours: the top of the crypt's stairs |
| Getting Ahead's beast | 1212, 3648 | ours: outside the cave |
| A Porcine of Interest's sourhog | 3149, 3347 | ours: by the strange hole |
| Quest scenes in a copy of the map | the scene's own exit | ours |

The other bosses' and minigames' spots are in their own docs or plugins. Quest fights not listed here still use the respawn point, except those with an item retrieval service (below).

### Quest item retrieval services
A death in these quest fights stores every lost item with the quest's keeper instead of a grave, for every kind of account (Wiki: Item Retrieval Service, and each quest page's Instance notes). They use the shared service, [below](#item-retrieval-services); Torfinn's is Vorkath's.

| Quest | Keeper | Fee | Fights | File (`server/plugins/quests/quests/`) |
|---|---|---|---|---|
| Dragon Slayer II | Torfinn, Rellekka (2640, 3697) | 100,000 | the quest's Vorkath; the assault: the ship, its dragons and Galvek | `Retrieval.DragonSlayerII.js` |
| Dragon Slayer II | Item Chest (32440 at 2074, 3914) by the Ceremonial Brazier | 100,000 | Robert the Strong | `Retrieval.DragonSlayerII.js` |
| A Taste of Hope | the chests in Ver Sinhaza's courtyard (32656 at 3657, 3215 and 3657, 3223) | 20,000 | Ranis Drakan | `Retrieval.TasteOfHope.js` |
| Song of the Elves | Rebel Scout by Lletya's entrance (8965 at 2303, 3197) | 80,000 | Arianwyn | `Retrieval.SongOfTheElves.js` |
| Song of the Elves | Rebel Scout in the Underground Pass (8966 at 2153, 4546, 1) | 80,000 | the dwarven camp's siege, Essyllt, the Fragment of Seren | `Retrieval.SongOfTheElves.js` |
| The Fremennik Exiles | Brundt the Chieftain, Island of Stone (9268 at 2466, 4010) | 50,000 | Jormungand's Prison during the quest: Typhor and the Jormungand | `Retrieval.TheFremennikExiles.js` |

- **Keepers that hide:** the Item Chest, the scouts and Brundt are multinpcs or a multiloc that only show during their part of the quest. While a player has items there and can't see the keeper (quest finished, reset or moved on), they alone see a copy of it on the same tile (`Keeper.ItemRetrieval.js`). After a reset the Island of Stone is out of reach, so the longhall's Brundt hands the items over.
- **Going back in with items held:** a scout stops the player at the Underground Pass cave (3222 at 2150, 4545, 1; rsprox 236/911325 t4761), at Baxtorian's way back to the camp and before Arianwyn; Brundt stops them at the prison's cave (Transcript:The Fremennik Exiles). The other fights can be re-entered, and another death then loses what was held.
- **Whose death it is** is decided when the player starts dying, not when the items drop four ticks later (`insideAtDeath` in the shared service). A boss' death takes the player out of its fight three ticks after its hitpoints reach 0, so a player dying with Galvek, Robert the Strong, the Fragment, Ranis or the Jormungand would otherwise lose the keeper. A death that began outside a fight stays outside wherever the items drop. Who wins is unchanged: dying together with Galvek or Robert still beats them (Wiki: Dragon Slayer II).
- **The way back to the Underground Pass battles** is the scout's cave once he holds nothing: after a fight with the Fragment it asks "Return to the Temple of Light?" and Yes starts her fight again at once (236/911325 t5443-5449); before her first fight, which begins with Iorwerth's scene (t4176-4189), it doesn't ask. Otherwise, from chapter 17 until she is beaten, it leads down to the dwarven camp, by its cave, as recorded before the charges are placed (t3170-3178), and for the siege or Essyllt (Wiki: a death there means going back through the Underground Pass). In the camp Elena hands out the explosive potions only after Baxtorian has spoken there, as recorded (t3225-3247); until then she says Baxtorian wants to talk. The Wiki's note that Baxtorian in Lletya must be spoken to first isn't modelled. This also frees players left without a way back after a siege death.
- **Torfinn** has no Collect before Vorkath is beaten, so his talk asks what the player came for. That menu is ours; the lines are his.
- **Ver Sinhaza's chest** is shared with the Theatre of Blood: it opens Ranis' items first, then the raid's.
- **The rematches** (the Pool of Dreams, the Memoriam Device) lose nothing and store nothing.
- **Fragment of Seren:** a death now ends at the player's usual respawn, as recorded (236/911325 t4333), not in the dwarven camp; the scout's cave leads back.
- **Sources:** the scout's lines, titles, fee and cave come from 236/911325; Brundt's form on the island from 227/01768 t3705; Brundt's and Torfinn's lines from their transcripts; the rest from the Wiki and the cache (enum 1753 has the interface titles). **Ours:** the "has retrieved" lines of the Item Chest, Ver Sinhaza, Lletya and Brundt, every login line but Torfinn's, what an empty Item Chest and a scout with nothing say, 16 tiles around Ranis as his fight, the cave's fade back into the Fragment's arena (not sent), and "No." leaving the player at the cave.

### Item retrieval services
`server/plugins/bosses/itemretrieval/Service.ItemRetrieval.js` runs these: storing, the question, [the payment](alchemical-hydra.md#paying-the-fee), interface 602 (its count and value on 602:14 `info`), Discard-All, the login line, losing them and the Group Ironman wipe. Each one's `Retrieval.*` unit has only what differs. `if1` picks the interface's title (cache enum 1753).

| Service | Fee | `if1` unpaid / paid | Recorded |
|---|---|---|---|
| Alchemical Hydra (Orrvor quo Maten) | 100,000 | 13 / 14 | 227/910506, 910513 |
| Grotesque Guardians (magical chest) | 50,000 | 3 / 4 | 227/910276, 910284 |
| Vorkath (Torfinn) | 100,000 | 5 / 6 | 234/03279 (question, locked items), 227/01749 |
| The Nightmare (Shura) | 60,000 | 25 / 26 | the states only, in the cache |
| Phosani's Nightmare (Sister Senga) | 60,000 | 27 / 28 | 237/01148, 227/01764, 910426 |
| The Mimic (strange casket) | 90,000 | 17 / 18 | no; Wiki and cache |
| Zulrah (Priestess Zul-Gwenwynig) | 100,000 from 50 kills, free before | 33 / 0 | 227/910306 t29857-29870; free, 237/01161 t18456 |
| Hallowed Sepulchre (Mysterious Stranger) | 25,000 | 29 / 30 | no; Wiki and cache |
| Theatre of Blood (chest) | 100,000; Entry Mode free | 11 / 12 | 227/910463 t824-831 (question), 237/01162 t15153 |
| Tombs of Amascut (chest) | a grave's, by value | 39 / 38 | 235/03431 t1352, 227/01762, 243/980001 |
| Sins of the Father (Veliaf) | 50,000 | 31 / 32 | 227/910447 t12542 |

- **Items** are listed as recorded: the inventory in slot order, what was worn, then what came out of a container; two of the same item are one entry (237/01161 t18456, 227/01762 t18819, 237/01162 t15153).
- **The login line** names Torfinn, Sister Senga and the Slayer Tower's chest, as recorded, and Orrvor (ours). The others get the general one, "Please visit the last location you died." (27 recordings).
- **Ultimate Ironmen** pay with coins they carry or left there: they have no bank and can't use Death's Coffer (Wiki, [Death's Coffer](https://oldschool.runescape.wiki/w/Death%27s_Coffer)). Zul-Gwenwynig hands theirs over free.
- **The Items Kept on Death screen** says what a service holds while it does ([the message over the items](items-kept-on-death.md#the-items-kept-on-death-interface-rsprox-captures)), with the service's `retrieved` line; one that keeps items in its own way answers `items-kept-on-death:notice` with `heldNotice(line)`.
- **Nex, Hespori's Arno and Petrified Pete** hold items for a fee too, but still in their own way, without 602. Live opens 602 for all three: `if1` 36 / 37 (227/910540), 15 / 16 (227/910496) and 1 / 2 (227/01858).

### The Grotesque Guardians' magical chest
A death on the Slayer Tower roof stores every lost item in the Magical Chest by the roof entrance (`gargboss_gravestone_retrieval`, 31675, at 3422, 3544, 2) instead of a grave, for every kind of account. It is the same service as Orrvor quo Maten's: [how it works](alchemical-hydra.md#item-retrieval-service) (`server/plugins/bosses/itemretrieval/Service.ItemRetrieval.js`). What differs:
- **The fee** is 50,000 coins (Wiki, [Item Retrieval Service](https://oldschool.runescape.wiki/w/Item_Retrieval_Service); about 45 recorded payments, rsprox 227/910274, 910276, 910284, 910285).
- **The Roof Entrance refuses** a player whose items the chest still holds: "A magical force prevents you from accessing the roof. Please collect/discard your items from the magical chest first." (227/910284 t10565; the Wiki says the same). An Echo's entry is refused too.
- **After the death:** "A magical chest has retrieved some of your items. You can collect them from it in the Slayer Tower." (56 recorded).
- **An empty chest** says "The chest is empty, there's nothing to collect. If you died before collecting any items that were once in here, they will have been lost." (228/2222 t47).
- **The login line** is recorded (228/2224 t0).
- Collecting needs no task and no bell.
- **Ours:** the refusal comes before the task check, and no line is sent when a second death loses the chest's items (neither is recorded).

## The grave (captured)
- **The NPC:** a grave is the NPC `gravestone_default_<n>` (or `gravestone_angel_<n>`). It is the visible "Grave" (Check, Loot) only to a player whose `gravestone_visible` is n. Each live grave takes a free n from 1 to 255, and the NPC is also hidden server-side from everyone else.
- **Where:** on the death tile, or, if that tile is blocked, a random free tile in the nearest ring (up to 3 out).
- **On the death's last tick:** `gravestone_creation_death_coord`, `gravestone_duration` 1500 and `gravestone_visible` are set.
- **World map:** the grave's tile is the third argument of `worldmap_transmitdata` while it stands ([world-map.md](world-map.md#the-grave)).
- **A tick later:** "Some of your dropped items are being held in a gravestone, near where you died."
- **Hint arrow:** within 20 tiles, every grave tick resets the arrow and points it at the grave again (`current_hint_arrow` 9 → 0 → 9).
- **Contents:** stacked like a bank (two of an unstackable in one slot), at most 120 stacks. The server orders and retains them by the per-item fee value, sending the least valuable excess to the Office. This overflow priority is a server policy; live selection at capacity is unverified.
- **Check** works from up to 7 tiles away, in sight: with a wall in between, the player walks towards the grave until they see it (ours; no recording shows a wall). It sends, in order:
  1. the fee thresholds;
  2. the grave's inventory (inv 525);
  3. `gravestone_generic` (672) as an overlay in the floater;
  4. events on `freeitems` (op1, op10) and `payitems` (op1, op10, depth 2);
  5. `gravestone_transmit_data` (3478) with the fee and the Coffer's balance.
- **Loot** pays the fee and takes everything, on one click ([below](#loot)).
- **The fee thresholds:** `gravestone_feethreshold_under100k` / `under1m` / `under10m` each hold one past the first slot worth less than that amount, or 0 if no slot is. The client draws the free and paid sections from them.
- **Taking:**
  - An item click takes it, and Examine is op 10.
  - The free button takes every free item.
  - The pay button pays the fee, or once the fee is paid (or there is none) takes the paid items.
  - What doesn't fit stays, part of a stack included, and stays paid for. No line is sent if some of it fitted (237/01197 t8494). If nothing did: "Your inventory is too full." (237/01197 t8497), or for one item "Your inventory is too full to take that." (242/930021 t5641).
  - The last take sends "You successfully retrieved everything from your gravestone." and clears `gravestone_duration` and `gravestone_visible` on the same tick.
- **"Auto-equip & sort items from gravestone"** (setting 371, `settings_gravestone_autoequip`): taken items go back to the inventory slots they held before the death. Worn items, kept ones included, go back on a tick later (231/911282 t7290-7292).
- **A second death** adds to the grave (`gravestone_has_merged`, "Some of your items have been added to your previous gravestone."). It prunes the grave first:
  - resources (unpowered orbs, pure essence, bones, ores, planks; `plugins/world/data/gravestone-resources.json`) go to Death's Office with "Some items have been moved to Death's Office from your gravestone.";
  - unstackables past 28 go to Death's Office;
  - food and potions drop under the grave.

### Loot
85 recorded Loot clicks agree (revisions 227-243); 42 of them paid a fee. On the tick of the click:
1. the fee thresholds are sent;
2. the whole fee is paid, with its lines, if one is due ([Paying](#fees));
3. everything that fits is taken, free and paid items alike. The interface doesn't open, and the payment makes no sound.

With auto-equip on, the next tick puts the worn items back on, and in revision 243 it also takes what then fits (243/930006 t1649-1650, 930007 t492-494, 930009, 930010). In revision 231 that took another click (231/911282 t3796-3800).

| Recording | Fee | Paid by | Outcome |
|---|---|---|---|
| 232/00426 t1372, 233/00732 t144, 241/911403 t1622 and t3350 | 0 | - | everything |
| 229/02508 t1981, 237/01085 t241 | 0 | - | what fits, no line |
| 241/900051 t958 | 15,000 | bank | everything |
| 231/911282 t7290 | 113,250 | bank | everything |
| 243/930005 t3179 | 161,000 | bank | everything |
| 237/01196 t2440, 237/01197 t1301, 238/01232 t310 | 111,000 | not the bank | everything |
| 237/01197 t8494 | 111,000 | not the bank | what fits; the next clicks cost nothing |
| 237/01164 t1821, then t3476 | 52,750, then 211,000 | not the bank | the same items with and without the 75% discount |

**No question:** a grave pays at once, whatever All Settings row 192 ("Show confirmation when paying for items from gravestone", `gravestone_disable_warning`) says. 241/911393 has a full login burst that never sends the varbit, so it is 0 (the row on), and its pay button pays a 6,000 fee on the press (t1037). Every recorded paid Loot whose settings are known had it at 1. The row's question belongs to the [retrieval services](alchemical-hydra.md#item-retrieval-service).

**Ours:**
- **Without the coins,** Loot says so and takes the free items.
- **With no room for anything,** Loot says "Your inventory is too full." and doesn't pay.
- **Clicking again on an emptied grave** isn't possible: ours is gone at once, where live's stays for one to three ticks and says "You do not have anything to reclaim here." (243/930007 t495).

## Fees
- **A grave:**
  - items worth under 100,000 are free;
  - the rest cost 1,000 (under 1m), 10,000 (under 10m) or 100,000 coins each;
  - 500,000 at most in all, and ironmen pay half.
  - The client works out the same bands.
- **75% off a grave for newcomers:** a death in these fights costs a quarter, after the 500,000 cap. The instance plugin sets `feeMultiplier` in its `gravestones:grave-location` answer, by the numbers the Wiki gives ([Discounted deaths](https://oldschool.runescape.wiki/w/Items_Kept_on_Death#Discounted_deaths)):

  | Fight | Until | Set in |
  |---|---|---|
  | Duke Sucellus | 5 kills | `bosses/dukesucellus/Site.DukeSucellus.js` |
  | The Leviathan | 5 kills | `bosses/leviathan/Site.Leviathan.js` |
  | The Whisperer | 5 kills | `bosses/whisperer/Site.Whisperer.js` |
  | Maggot King | 5 kills | `bosses/maggotking/Recovery.MaggotKing.js` |
  | Yama | 10 successes | `bosses/yama/Voice.Yama.js` |
  | Doom of Mokhaiotl | 20 delves completed | `bosses/doom/Delve.DoomOfMokhaiotl.js` |
  | Fortis Colosseum | 100 waves completed | `minigames/colosseum/Arena.Colosseum.js` |
- **Death's Office:** 5% of each item worth 100,000 or more, and ironmen pay half.
- **What an item is worth** ([below](#item-values)): a tradeable item's official Grand Exchange guide price (`item-guide-prices.json`; the live quote when it has none). An untradeable is worth the most of its cache value and either Perdu's repair cost, if it breaks on a PvP death (`plugins/items/data/broken-items.json`), or else what it is made of, each part at its own worth (`untradeable-components.json`, from osrsreboxed-db: the Wiki's recipes, and a used or degraded item's new version). Every death fee uses this (`Fees.feeValue`): graves, Death's Office, Items Kept on Death's expected fees and the Tombs of Amascut. That screen's risk value counts [charged, used and ornamented items and stacks](items-kept-on-death.md#untradeables-in-the-risk-value) a little differently.
- **Paying at a grave:** Death's Coffer pays what it can, then the coins carried. The coins in the grave pay the rest if they cover it, otherwise the bank does. The retrieval services pay the same way: [the rule and its recordings](alchemical-hydra.md#paying-the-fee). `gravestones/Payment.Gravestones.js` has it for all of them.
- **Paying at Death's Office:** the bank comes before the office's own coins, and those pay what the bank can't:

  | Recording | Fee | Bank | Coins in the office | Lines |
  |---|---|---|---|---|
  | 227/00095 t10884, t14130 | 8,687 | pays all, of 1,058m | 900m, untouched | bank |
  | 227/00100 t4952 | 4,323 | pays all, of 946m | 987m, untouched | bank |
  | 243/923325 t93 | 14,145 | pays 11,962 | 19,800 → 17,617 | bank, Death |
  | 227/910295 t16648, t16668, t17109 | 29,994, 325,068, 355,062 | 0 | pay all, of 822m | Death |
  | 227/910469 t16523 | 14,088,924 | 0 | pay all, of 663m | Death |
  | 234/03276 t6354 | 6,000 | 0 | pay all, of 549m | Death |

  The other 68 recorded payments came from the bank with no coins in the office. Ours: Death's Coffer and the coins carried pay first, as at a grave. No recorded payment there shows either.
- **Messages:** "Payment has been taken from your bank: 1,000 x Coins" for the bank's part, then "Death charges you 1,000 x Coins." for the whole fee if anything else paid any. The office says "1,000 coins" instead. Ours: the office's line about what is left in the Coffer follows the grave's.

## The timer (captured)
- `gravestone_duration` counts down by 3 every 3 ticks while the player is online.
- **It pauses:**
  - while the grave interface is open;
  - while the player is idle: 16 ticks without a click or key press (`Player.lastInputCycle`; mouse movement sends nothing);
  - through the first-death tutorial.
- **At 0:** "<col=ef1020>Your gravestone has expired.</col> Items held there can now be reclaimed at <col=ef1020>Death's Office</col>, accessed from near the respawn points." The items go to the office.
- **Clicking the HUD timer** (`toplevel*:gravestone`) prints where the items are, and "In 13 minutes, 55 seconds it will expire, …" (whole seconds of the ticks left).
- **Logging in** with a grave, or with items in the office, prints the retrieval warning, unless All Settings row 278 is turned off (varbit 14194 `option_item_retrieval_warning_disabled` at 1); it shows by default. The grave and its timer come back.
- **`agent:advance-time`** moves the timer on.

## Death's Office (captured)
- **Entrances:** the eight Death's Domain locs. Each is listed in `plugins/areas/data/deaths-office.json` with its exit. The Lumbridge and Civitas exits are captured; Ferox Enclave's is from the Wiki; the others are the tile in front of the loc.
- **Enter:**
  - the kneel (`human_pickupfloor`, delay 20);
  - `overlay_portal` over the screen with its script (model 39504, colour 4128927) and sound 3952;
  - two ticks later, the teleport into a private copy of the office (x 3160–3191, y 5720–5735, planes 0–1) with Rest in Peace (midi 679) and the swirl's removal;
  - the overlay closes a tick after.
- **Arrival:** the player lands at (3171, 5726) facing Death and walks to his desk (3176, 5726), where he greets them. Talk-to and Collect reach across the desk.
- **The exit portal** plays the same effect without the kneel, and leads outside the entrance used.
- **Logging out inside** brings the player back to a new copy, at (3173, 5726).
- **Dropping an item** asks first, once per visit: "Are you sure you want to put that down here?<br>If you leave, it'll be lost.", with "Put it down." / "Don't put it down."
- **Death's dialogue** follows the Wiki transcript. The greetings (with and without a grave), early collection and "No, I want to talk about something else." have their captured chathead moods.
- **Early collection:** "I expect this fee to be about N coins for this reclaim." (or "I however expect it to be free for this reclaim."), quoting the office's fee for the whole grave. "Bring my items here now; I'll pay your fee." makes the grave expire and opens the office.
- **The angel grave:** 200,000 coins from the inventory or the Coffer, picked in `graphical_multi`. It changes a standing grave at once.
- **Item retrieval** (`death_office`, 669, inv 636):
  - Opening it: `if2` -1, the inventory, `toplevel_mainmodal_open`, the modal, and the item list's events.
  - An item worth under 100k is taken whole at once. A dearer one is selected (`if2` its slot, `if3` Death's fee for one).
  - Taking leaves the slot empty.
  - Take-All with nothing stored: "There's nothing here to take." With only free items it takes what fits.
  - Take-All with paid items closes the office and asks "Death will charge N coins." (every paid item) with "Pay Death's fee." / "Cancel". Paying takes what fits, charges for the paid items taken (coins come out last), plays Death's payment sound (2115, 10 cycles) and reopens the office.
- **Capacity:** the office holds 120 stacks; more is deleted.
- **For other plugins:**
  - `deaths-office:enter` { player } puts a player in, arriving as a login inside does.
  - `deaths-office:greet` { player, context, handled } lets a game mode give Death's words instead
    of his usual ones. `context` is { talk }, { login } or { arrived }.
  - `deaths-office:talk` { player, steps, then } has Death and the player say `steps` with the
    office's chatheads.
  - `deaths-office:collect` { player, handled } lets a game mode answer Collect instead of the
    retrieval interface.
  - `deaths-office:exit` { player, destination } can change where the portal leads, and
    `deaths-office:left` { player, destination } follows once it has.
  - Hardcore Worlds use all six ([hardcore-worlds.md](hardcore-worlds.md)).
- `deaths-office:outside` { player, tile } answers the portal's tile for a player who is in the office or
  logged out in it: a boss's loot for one who has lost connection lies there (Nex, the Nightmare).

## Death's Coffer (captured)
- **Sacrifice** opens `death_coffer` (670) with `death_coffer_side` (671) over the inventory (`interface_inv_init`, "Select"), the display blank.
- **Selecting** an item shows it and sets `if2` (slot), `if3` (count, 1) and `if4` (credit for one).
- **Confirm:**
  - credits the Coffer (`if1` is the balance) and clears the selection;
  - plays sound 1595, then Death's payment sound 10 cycles on;
  - shrinks the portal (`poh_portal_shrinkunshrinkloop`).
- **Credit:** 105% of the item's value, rounded down, capped at 2,100,000,000 per item and 2^31-1 in all.
- **Refused:** items worth under 10,000 each, untradeables and bonds. Ultimate Ironmen aren't invited.

## First-death tutorial (Wiki)
- **Trigger:** the first death that makes a grave, for a player who hasn't met Death. The respawn goes to Death's Office, and the grave's timer shows 1501 and holds. The office takes the player at the respawn (`player:respawn`, or `player:respawned` when a death hook made the respawn itself: a quest's, a respawn point's), after every death hook and `player:died` observer has run, so the first death reaches every plugin as any other death does and the office has the player last. The timer starts when the player leaves the office, and at once for a grave made without a death (a failed run of the Fractured Archive).
- **The menu:** Death explains graves, then offers four topics, struck through once heard.
  - "I think I'm done here." and the exit portal wait until all four are heard ("I haven't finished talking to you yet, …").
  - Afterwards the portal leads to the respawn point.
- **Ending it:** leaving the office by the portal or a teleport starts the timer.
- **Resuming:** talking to Death again or relogging resumes the tutorial ("I believe I was explaining gravestones to you."). Once all four topics are heard, he greets as usual, so the grave can be collected early. The Wiki has him offer a reminder ("Would you like me to remind you about gravestones?") until the player leaves; we skip that so Collect and early collection work straight away.

### Item values
Live recordings put untradeables in fee bands their cache values don't reach. Items Kept on Death sends each item's expected fee (inv `diango_hols_sack`, the fee plus one, 35 recordings), a grave's Check sends its contents with the threshold varbits and the fee, and a payment's line gives the total. No recording here records its account mode: the login bursts are cut, and `account_info_update`'s second flag is no Ironman marker (241/911393 has it set and pays a full normal fee). A fee that is half a sum of full bands is read as an Ironman's (or a League account's) half.

| Recording | What live charged | What it shows |
|---|---|---|
| 243/924000 t69, Death's Office, normal | 36,097 | 7,500 each for a fire cape and a fighter torso and 12,000 for a dragon defender: 5% of their repair costs (150,000, 150,000, 240,000). The other 9,097 is the dragon boots. Barrows gloves were free |
| 234/03276 t6354, Death's Office, mode not recorded | 6,000 for a dragon defender | 2.5% of 240,000, half of 5% |
| 243/940003 t485, grave, mode not recorded | 66,500 | half of 133,000. Seven paid slots of eight (`under100k` = 8): the infernal cape, fighter torso and dragon defender are paid, as here now |
| Items Kept on Death, 224/01463, 228/02286, 237/04030, 237/04060, 238/01240 | per item | an infernal cape, an infernal max cape (21285), elite void and the Pest Control helms at 1,000 (100,000 to 1m) |
| Items Kept on Death, 228/02286, 237/04030, 231/02979 | free | Void knight gloves (repair cost 120,000) and the Assembler max cape (240,000), so their repair cost is not their worth. No rule over repair costs fits: the void helms (160,000) and a dragon defender (240,000) are charged. `REPAIR_COST_NOT_WORTH` in `Fees.Gravestones.js` lists them with their (l) forms |

Every untradeable in the 35 Items Kept on Death recordings (172 items with a grave fee, tradeables included) gets live's band from these values but eight. One is Barrows gloves: live leaves them free, ours charges them (store value 100,000). The other seven are a band off at today's guide prices where the recordings are older: the band edges move with the market, and two tradeables (a Zamorak d'hide body, Aranea boots) are off the same way.

| Item | Live (recordings) | Ours now |
|---|---|---|
| Abyssal tentacle | 1m to 10m (228/02286 to 238/01244) | 809,179 (whip and Kraken tentacle) |
| Echo boots | 10m and up (228/02286, 237/04060, 238/01240, 238/01244) | 1.9m |
| Ferocious gloves | 10m and up (234/00780); 1m to 10m fits 243/940003 | 8.4m (hydra leather) |
| Slayer helmet (i) | 1m to 10m (237/04060) | 973,138 |
| Black slayer helmet (i) | 100,000 to 1m (231/02979, 234/00780) | 1.02m |
| Zamorak d'hide body, Aranea boots (tradeable) | 100,000 to 1m, 1m to 10m | 97,729, 659,114 |

Live's choices this follows:
- **Breakables are not split into parts:** an avernic defender stays in the 1m to 10m band its cache value gives (228/02286, 234/00780, 237/04030), not at its hilt's 35m.
- **Guide prices, not the live quote:** 243/940003's faceguard is a 1m to 10m item, as its basilisk jaw's guide price is (8.7m) while the live quote is over 10m.
- **Exceptions, each from the recordings:** Void knight gloves and the Assembler max cape are free although they break for 120,000 and 240,000 (`REPAIR_COST_NOT_WORTH`). The Rune pouch (made by redeeming a Rune pouch note) and the Eternal teleport crystal are free although the Wiki gives them tradeable parts (`PARTS_NOT_WORTH`).

The treads and the Nightmare staffs take their parts' worth too: 100,000 at a grave, and at Death's Office 5% of it with no cap (about 8m for the (pr)(et) treads and about 10m for the max treads), as the Wiki's Death's Office page states. No recording shows either in a grave or the Office.

## Not like live
- **Prices:** grave and Office fees use the official guide price snapshot (`item-guide-prices.json`) for tradeable items, and it moves only when the file is refreshed; an item without one falls back to the live quote, then its cache value. 243/940003's 66,500 (half of 133,000) is matched. Loot at 243/930009 t1152 cost 201,500, half of 403,000, where ours charges an Ironman 207,000: the faceguard is a 1m to 10m item at today's prices, and live's 403,000 has no item in that band, and Barrows gloves add 500. That recording does not show the grave's contents, so the items are the ones the inventory lost. 237/01196 cost 111,000 (half of 222,000) where ours charges 61,500: its Echo boots and Abyssal tentacle are a band under what rev 237 recordings charge ([Item values](#item-values)). Whether live applies the 500,000 cap before or after an area's 75% off isn't shown by any recording: every discounted one is under the cap. Coffer credit still uses the cache value.
- **Death's Office order:** live seems to keep a collapsed grave's items in the order they were lost, while here they keep the grave's value order.
- **"How does that work?":** live turns the camera to the Coffer. The client has no camera-move packet yet.
- **"Can I change how I die?":** Death stops at "How would you like to... die?"; the death animation picker isn't built.
- **Items Kept on Death** (`ItemsKeptOnDeath.plugin.js`) marks each item as the death treats it, with its grave fee ([interface](items-kept-on-death.md)).
- **Not built:**
  - the "Always empty … on death" settings;
  - grave items discarded into the Coffer;
  - Vardorvis' fee discount (Wiki: 75% off until 5 kills); the [other discounts](#fees) are;
  - the `busy` varbit;
  - the login warning's place after "Did you know?".
- **Guessed, tagged UNVERIFIED in the code:**
  - the chathead moods of uncaptured lines;
  - the uncaptured messages: no space at Death's Office, can't pay, pay first, the Coffer's refusals;
  - the angel picker's title;
  - which pays first for the angel;
  - the grave tile search;
  - the hint-arrow range;
  - the idle tick count;
  - five of the entrance exits.

## Checking it
`node --test tests/gravestones.test.cjs` (after `yarn build`) covers the fee bands, the threshold varbits, stacking, and which deaths fill a grave. `tests/grave-loot.test.cjs` loots real graves and covers the payment order. `tests/grave-fee-untradeables.test.cjs` prices the recorded deaths above. `tests/instance-death-outside.test.cjs` dies in each place above as a normal player, an Ultimate Ironman and with graves off. In game, with the agent MCP:
- `::mortal` on a test account and an NPC kill make a grave;
- `npc_option` Check / Loot on the "Grave";
- `advance_time` collapses it;
- `object_option` Enter on a Death's Domain loc;
- the office and Coffer buttons through `send_packet` `widget_action`.
