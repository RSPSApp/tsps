# NPC drops

`server/plugins/npcs/NpcDrops.plugin.js` rolls an NPC's drops from three files in `server/data/definitions/`:

| File | What | Made by |
| --- | --- | --- |
| `npc-drops.json` | every drop table, and which NPC ids roll which tables | generated |
| `npc-drop-subtables.json` | the shared tables (rare drop table, gems, herbs, seeds, talismans…) | generated |
| `npc-drop-overrides.json` | hand edits on top of the two | by hand |

Corrections that need logic (Zulrah's two rolls, the Mad Angel's supply batch, Skotizo's shard roll, Amoxliatl's two rolls with one frozen tear roll, Araxxor's three halberd pieces as one 1/200 roll of the piece the player lacks, the animated bronze armour, the brimstone and Larran's keys taken off every table because `Keys.Slayer.js` drops them) stay in code, in `applyWikiCorrections`.

Loot that depends on where or what the NPC was rather than its table is added by other plugins on `npc-drops:add` { player, npc, npcId, drops }, emitted straight after the roll and before `npc-drops:roll` (so the Collection Log and Ironman rules see it): the Catacombs of Kourend's totem pieces and shards, and Skotizo's totem table ([skotizo.md](skotizo.md)).

A monster can take a shared table's items in amounts of its own: its `shared_table` row then carries `quantity_multiplier` [min, max], which multiplies every item's own amount, and `quantity_overrides` { item name: [min, max] }, which state an item's whole amount. The Abyssal Sire and the demonic gorilla take the tree-herb seeds twice over, the Alchemical Hydra two to three times (watermelon seeds 30 to 45), the Phantom Muspah three times (watermelon seeds 49). The drop viewer shows the scaled amounts. An exclusive tertiary group (fossils and numulite) leaves out a row limited to a place the NPC is not in, as other rows do; its other rows keep their own chances.

Rows the Wiki limits to a place ("Only dropped in Ruins of Tapoyauik", "only dropped by giants not on the Giants' Plateau"; nine places from the Iorwerth Dungeon to Karamja) are read from the row's note and roll only when the NPC stands in that place's boxes in `plugins/npcs/data/drop-locations.json`; elsewhere the row is an empty slot, so the other rows keep their published rates. A test fails when a note names a place with no boxes.

Tertiary drops can be made likelier per kill on `npc-drops:tertiary-chance` { player, npc, npcId, rules }, emitted once per kill before the tertiary rolls (only when the table has any): a listener pushes `{ pattern, multiplier }`, and each entry whose name matches is that many times as likely. An imbued ring of wealth adds ×2 for clue scrolls in the Wilderness; Mortimer's clue tasks add theirs ([slayer.md](slayer.md)).

Any entry can be made likelier per kill on `npc-drops:chance` { player, npc, npcId, source, rules }, emitted once per roll before anything is rolled: a listener pushes `{ pattern, multiplier }` as above (`pattern` needs only a `test(name)`), and every entry whose name matches - pre-roll, main roll, separate rolls, tertiary - is that many times as likely. `source` is the NPC's name, or what a `npc-drops:roll-table` request passed as `source` (a chest has no NPC). In the weighted rolls the entry's weight is multiplied and the pool grows by what was added, so w/N becomes mw/(N + (m-1)w) and the other entries keep their weights (1/512 at 5x is 5/516); the boss rare multiplier below rolls those entries on their own instead. A league's boosted drops answer this ([server/docs/leagues.md](https://github.com/RSPSApp/tsps/blob/main/server/docs/leagues.md)); rollers outside NpcDrops (superior Slayer monsters' uniques, Treasure Trails caskets) ask the same shape as `drops:chance` { player, source, rules }.

A boss's uniques can be made likelier world-wide with `pluginConfig` `"NpcDrops:bossRareMultiplier"` ([world-configuration.md](world-configuration.md)). Tables of NPCs the cache marks as bosses (param 1361), plus the bosses `npc-drop-overrides.json` lists under `bossNpcs`, get `boss: true` on load. An eligible row must be an individual item rarer than 1/10, and either be in a unique section or appear in the cache's boss collection-log tab (which includes rings, pets, jars and visages even when their drop sections are not called "Uniques"). Rarity or pre-roll placement alone never qualifies a row: ordinary supplies, equipment, clue scrolls and shared drop tables keep their rates. The cache lookup is independent of whether the Collection Log plugin is enabled. Eligible rows roll that many times likelier, on top of any tertiary multiplier. Pre-roll, separate and tertiary rows are rolled as before; a unique on the main weighted roll is rolled separately at its boosted chance, so ordinary main loot keeps its exact rate. Raid and other reward chests roll their own loot and are not affected.

Where the loot lies is answered on `npc-drops:location` { player, npc, npcId, location, public, area, exit, lostWithDeath }: a listener moves `location`, gives it to everyone (`public`), or sets the instance it lies in. `area` is the killer's own instance unless answered; null is the open world. `exit` is for loot that falls in an instance: if the instance closes within 5 ticks (`private-area:closing`), what still lies there of it moves to that tile of the open world, unless its owner is leaving the world. See [Leaving a private room](#leaving-a-private-room). `npc-drops:place` takes the same `npc`, `area`, `exit` and `lostWithDeath`, and a Slayer key passes them on, so it lies with the kill's loot, or is lost with it ([a death with the boss](#a-death-with-the-boss)).

Just before it lands, `npc-drops:landing` { player, npc, npcId, boss, drops, location, area } offers the drops with their place: a listener may change a drop's `itemId`, or give it `meta` for the item and `ground` options. Ensouled heads use it to remember where they fell ([arceuus-reanimation.md](arceuus-reanimation.md)). `npc-drops:place` emits it too when it names the `npc` or `npcId`; `boss` is true for the bosses named above.

## Desert Treasure II's bosses

The Whisperer, Vardorvis, the Leviathan and Duke Sucellus are beaten at their last hitpoint. The kill count, the loot and, in the quest, the chapter's step come together at the end of the death animation, once, also for a player who is no longer there: one who teleports out or takes the way out in between still has the kill. Their instance is gone by then, so the loot lies outside it, in the open world. For one who died in there it is lost: see [a death with the boss](#a-death-with-the-boss). One who is already on the way out of the room as the loot falls (a teleport under way) finds it there too; for one who leaves the world it [waits for the next login](#leaving-a-private-room):

| Boss | After the quest | In the quest |
| --- | --- | --- |
| The Whisperer | 2656,6393, outside the cathedral's doorway | the tile of the open cathedral she fell on |
| Vardorvis | 1117,3428, where Leave ends | the same tile, with the Temple key |
| The Leviathan | 2063,6435, the camp's boat landing | 3610,9473, outside the Scar, also after the island's rowboat |
| Duke Sucellus | 3039,6432, where Leave ends | 2927,10353, outside the prison, with the odd key |

No recording we have shows a player leaving in those few ticks, so the tiles are our choice. A kill's own graphics, song, respawn and opened exit are only for a player still there. `server/tests/dt2-boss-kill-settled.test.cjs` plays each of them, leaving on every tick.

### A death with the boss

A player whose death begins in the instance has the kill, but its loot goes with the instance as they respawn, normal, awakened or in the quest. It lies nowhere afterwards, for nobody, and does not wait for a login. The same holds for Zulrah's shrine and the Phantom Muspah's lair. Live: an awakened Leviathan falls on the tick its player respawns (rsprox 227/01751 t13118): the kill count, the fight's duration and the combat task come, the loot is laid on the arena's floor, and the player is in Lumbridge on the same tick. Vorkath's and Zulrah's rooms do the same up to five ticks before the respawn (227/00543 t2153, 227/00572 t22318, 227/910492 t1744, 227/910530 t23233, Zulrah 227/910306 t29803). All six recordings are from Leagues worlds, and one is of a Desert Treasure II boss; that the other three bosses, the Phantom Muspah and ordinary worlds work alike is ours.

- **Kept:** the kill count, the best time, tasks, the roll and what listens to it (collection log, broadcasts, pets) are as for any kill. The player's grave is outside as before.
- **The quest's items** are never lost for good. The Temple key is found by searching the rocks at 1118,3428, the odd key at the asylum's gate ([Wiki](https://oldschool.runescape.wiki/w/Desert_Treasure_II_-_The_Fallen_Empire): "you can claim the odd key by interacting with the door to the Asylum"). The Whisperer's and the Leviathan's medallions are not loot: they stay in the entrails and in the debris by the ship.
- **A death before the kill:** a dead player's own hits no longer land. Damage of the boss's own (poison, on Duke Sucellus and the Leviathan) can still end it, and that kill's loot is lost too.
- **Zulrah and the Phantom Muspah:** the one recording of Zulrah (227/910306) shows its loot two ticks before the respawn, in the shrine. We have none of the Muspah. Loot that would fall after the respawn is lost as well. In the Muspah's lair, loot that already lay on the floor at the player's last hitpoint, of this kill or an earlier one, is carried out to the crevice, as what the player had dropped is.
- **The quest's Whisperer:** her private cathedral ends a tick after the kill count. A death that begins after that is one in the open cathedral, where her loot stays on its tile.

NpcDrops remembers the instance and the NPCs a player's last death began with. `npc-drops:died-with` { player, area, died } answers it for a plugin that moves loot out of an instance itself. A listener of `npc-drops:location` answers `lostWithDeath: true` for loot that belongs in the room and nowhere else: whatever its `area`, it is not laid down once a player who died with the NPC in there has lost their last hitpoint (their respawn is some ticks off), and does not wait for their login, so it never goes into a dead player's pack, nor from there into their grave. Zulrah and the Phantom Muspah do, and so do the Desert Treasure II bosses, which answer an `exit`. Other bosses' loot is as it was.

## Leaving a private room

A private room closes with whatever lies on its floor. A kill's own loot is kept for a player who is on the way out as it falls:

- **Leaving the world** (a logout, a lost connection, a kick): loot that fell up to 5 ticks before they began to leave, or later, while a fight or the kill's rewards held them ([logout.md](logout.md)). It waits for their next login, in every room, and goes into the pack then, or at the player's feet when that is full. The same holds for a group's room that goes on without them, and for a player who is out of the room but still held in the world as it closes. `npc-drops:kept` { player, items } tells a quest that its own item is among it (the Temple key counts as picked up).
- **Leaving the room** (a teleport, its way out): loot that fell in the 5 ticks before the room closes goes to its exit, where the loot answers one (the table above). Not after a death in it: [a death with the boss](#a-death-with-the-boss).

- **Gone before the loot falls:** the kill still counts, but its room is closed by then. The loot of these bosses lies in the open world, where the room's way out leads, with its owner's usual time to take it; before, it lay on a tile of the closed room, which nobody can reach. A Slayer key of the kill lies with it.

| Boss | Where |
| --- | --- |
| The Phantom Muspah | 2909,10317, by the crevice; also loot that fell in the 5 ticks before |
| Vorkath | 2272,4052, outside the rocks |
| Skotizo | 1662,10049, by the altar |
| The Grotesque Guardians, and their Echo with its equipment | 3426,3541 on the second floor, by the way up |
| Obor and Bryophyta (their own drop; the chest is as it was) | 3095,9833 and 3174,9900, outside the lair |

The Desert Treasure II bosses have their own table above, and Zulrah's and the Alchemical Hydra's loot lies under the player. No recording shows a player leaving before the loot falls, so the tiles are ours. Loot that had already fallen does stay in the room on live, for a player who leaves three ticks later (Vorkath, rsprox 227/00572 t23826; Bryophyta, 227/00569 t1468) or six (the Muspah, 227/01762 t15802, 227/01767 t1259), all on Leagues worlds. `server/tests/boss-loot-after-leaving.test.cjs` plays each.

Loot that lay there longer goes with the room, as everything else on its floor does. No recording shows a player leaving the world in those ticks, so this is ours. Loot everyone sees at once (the Chambers of Xeric) is nobody's to keep. A plugin that lays a kill's loot itself takes its floor options from `npc-drops:ground-options`, which mark it as loot. `server/tests/private-room-loot-logout.test.cjs` plays three rooms.

## A kill as its player dies

A boss that has fallen is a kill, also for a player who dies with it. Live gives the kill count and the fight's duration once each, on the boss's usual tick (a new personal best and a combat task too, in the recordings where one was earned), whether the player's last hitpoint goes a tick before the boss's (Vorkath, rsprox 227/910530 t23225 and t23226; the awakened Leviathan, 227/01751 t13110 and t13111), on the same tick (Zulrah, 227/910306 t29797; Vorkath, 227/00543 t2147, 227/00572 t22311) or after it (Vorkath, 227/910492 t1737 and t1741). All are from Leagues worlds.

Zulrah, the Phantom Muspah, Araxxor, Yama and Duke Sucellus keep their own count and end their fight as the player leaves the room, so each counts a kill that is still to come then. One who walks or teleports out in those ticks has it too, which is ours. Zulrah, the Muspah, Araxxor and Duke count on their usual tick; Yama's count is an event of his fight, and comes as the player leaves if that is earlier. What belongs to the room (Zulrah's scroll, Araxxor's corpse, the next Muspah, Duke's loot graphic) is only for a player still there. We have no recording of the last four, nor of Zulrah a tick before or after: that they follow the others is ours. A player who has respawned before the boss falls has no kill. This is about the count only; for the loot of Duke, Zulrah and the Muspah see [a death with the boss](#a-death-with-the-boss). `server/tests/boss-kill-count-with-death.test.cjs` plays each.

## Regenerating

The two generated files come from the OSRS Wiki's drop tables, through osrsreboxed-db:

```sh
cd ../osrsreboxed-db
python -m scripts.drops.update          # writes docs/drops-json/
cp docs/drops-json/npc-drops.json ../tsps/server/data/definitions/npc-drops.json
cp docs/drops-json/subtables.json ../tsps/server/data/definitions/npc-drop-subtables.json
```

- **Never edit generated files or repair them through an override:** fix the canonical source/parser, add a regression, regenerate twice, and import exact output. Generated conflicts are resolved by regeneration.
- **The drop dumper reads monster pages** already fetched by the monster updater (`scripts.monsters.update`), and takes NPC ids from osrsreboxed-db's monster database. A monster that's new since the last monster update gets no table until that runs.
- **Noted drops:** the dump marks entries the Wiki shows as "(noted)" (`noted: true`).

## Forthos tattered pages

The Wiki gives each Forthos Dungeon monster one chance at "any tattered page" and says the player receives the page they have the fewest of. The dump exports the three page rows as one exclusive tertiary group (`tertiary_groups`), so a kill rolls at most one page at the published rate (baby red dragon 1/25, red dragon 1/10, Sarachnis 1/5, temple spider 1/30, undead druid 1/20). In Search of Knowledge's plugin then picks which page it is, and removes it outside the dungeon.

## God Wars variant loot

The four generals use `gwdRareDrop`, `gwdGem` and nested `gwdMegaRare`, exported from their own Wiki source page. Their 128-slot variant tables have no empty outcomes and do not respond to ring of wealth. The main accesses preserve the source 8/127 and 2/127 chances.

All main uniques and supplies are one exclusive loot outcome. Exact source fractions use a common pool of 1,524 integer subslots (127×12): armour 1/381, hilt 1/508 and shard 1/762 rates remain exact, and unique-table Coins 1.25/127 are preserved. The ordinary coin remainders are 330/336/396/480 over 1,524 for Zilyana/Graardor/K'ril/Kree; adding the exact nested variant coin routes reproduces displayed inclusive rates 31.2/31.7/36.7/43.7 over 127. The earlier local 29/30/34/42 remainder model was incorrect because it omitted unique probabilities and rounded fractional coins.

Imported output is from [canonical God Wars #15](https://github.com/RSPSApp/osrsreboxed-db/pull/15), built on canonical #14; this branch also retains the safe import/reward ownership from TSPS #882. Full NPC mapping and non-God-Wars data are unchanged. The generated hashes are `cecdb21e757007a75893b721ae9a81d283ba62c6cc409cfe808dd9af8120068f` (NPCs) and `70cfdff188712ed9321f6bfaed89de16e352b81ac7ffb2cb0dffbc13fa8203f3` (subtables).

The existing drop-import preservation suite checks every variant slot with and without wealth, exact pool weights and supply bundles, and the real roller's single unique outcome. Guaranteed/tertiary loot, Nex pairs, quest-only empty mappings and the Mimic/Feud reward paths retain their previous ownership.

Verification for this import: TypeScript build and 26 focused integration tests pass. The full server suite has 4,945 passes and two unrelated browser/network environment failures; the complete affected files pass 44/44 outside the sandbox, including the ephemeral localhost connection the sandbox denied. Those results are disclosed separately from a green full-suite run.

## The overrides

`npc-drop-overrides.json` is applied when the drops load. Where the dump already has a shared table, the dump's wins, so an override the dumper catches up with becomes a no-op. An `addNpcs` entry for an NPC the dump already maps appends the tables it names that the dump does not, keeping the dump's own first table as the default; an entry that adds nothing is dead weight. `tests/npc-drop-overrides.test.cjs` fails when an override is no longer needed, so it can be removed.

| Section | Does | Now |
| --- | --- | --- |
| `removeNpcs` | NPC ids that drop nothing themselves | the Ents (6594, 7234, 9474): their trunk gives the loot |
| `addNpcs` | NPC ids mapped to a table the dumper doesn't map them to, or given the extra tables it misses | 110 variants and versions (Phosani's Nightmare, the Nightmare, Ghast, Kalphite Guardian, Slagilith…), added by hand in September; the five Chaos Temple zombie pirates, whose page's `dropversion=Diary` table the dumper exports but does not map |
| `tables.<id>.addEntries` / `addTertiary` | entries added to a table | the Abyssal Sire's pet, the Abyssal orphan |
| `tables.<id>.removeSections` | sections of a table left out of every roll | Yama's Contract section (what his contracts reward, not a normal kill) |
| `subtables` | shared tables the dumper doesn't export | none: the uncommon seed table is in the dump since #1952 |

## A world's own edits

The browser host's **Content > NPC Drops** tab saves to `npc-drops-custom.json`, the same way spawn edits go to `npc-spawns-custom.json`. It holds only that world's changes, isn't in the repo, and is applied before the overrides, so tsps's own fixes keep reaching a world that has edited its drops. "Revert drops to default" removes the NPC's tables from it.

| Key | Does |
| --- | --- |
| `tables.<id>.setEntries` | dump row rates (`weight`, `out_of`) and `quantity` changed, keyed `field:index` |
| `tables.<id>.removeEntries` | dump rows removed, by `{ field, index }` |
| `tables.<id>.addEntries` / `addTertiary` | rows added |

Rows are addressed by their position in the dump, so regenerating `npc-drops.json` can move a world's edits onto different rows. `hits()` only rolls whole-number `out_of` values, so independent rows keep whole-number rates; main rows may use fractional weights.

`quantity` is `[min, max]`, whole numbers from 1, with `min` equal to `max` for a fixed amount; anything else is ignored and the row keeps its quantity. It replaces the row's conditional amounts (`quantity_alternatives`), such as more ashes at a preferred location, so the edited amount applies on every kill. Non-stackable items land as one ground item each, so a large quantity on an unnoted item floods the tile.

## The 2026-10-07 refresh

The generated files were replaced by osrsreboxed-db's 2026-10-07 dump, with the earlier hand edits moved into the overrides. Loading both the old and the new files and comparing every NPC's tables showed:
- **The same 3,201 NPCs** have drops, and the shared tables are identical.
- **One NPC changed:** the Sailing manta ray (15221) rolled both the monster and the Sailing manta ray tables on every kill. It now rolls only the Sailing one.
- **Noted drops: 120 → 3,068.** Everything the Wiki marks noted now drops noted, not just the hand-picked lists (Corp's resource drops were one). The Kalphite Queen's and the Mad Angel's noted lists in code are now redundant but harmless.

## Goblin energy potions (#1706)

Goblins dropped energy potions on about a third of kills. osrsreboxed-db had cached the Goblin page mid-way through the 19 August 2026 drop-table change, with its energy potions as "Common" and no rate, so each became an independent 1/8 roll (three on table 1, two on table 2). The current page has Energy potion(3) and Energy potion(4) at 3/128 each on table 1 and Energy potion(2) at 13/128 on table 2, all inside the 128 pool.

Imported from osrsreboxed-db [`c70ad220e7`](https://github.com/Bandit-HaxUnit/osrsreboxed-db/commit/c70ad220e7) (branch `fix/goblin-drop-rarities`, built on `2fe648dd71`, the export imported before), which re-fetches the page and regenerates; the same fix for master is [RSPSApp/osrsreboxed-db#27](https://github.com/RSPSApp/osrsreboxed-db/pull/27). Only `goblin_drop_table1` and `goblin_drop_table2` change, apart from `meta.generated`; `npc-drop-subtables.json` is byte-identical, and two runs match. The dumper now warns when several rows of one section have only a word rarity; six other tables trip it (the corrupted Gauntlet monsters, the elite Black Knight, Molanisk's energy potions, Nex) and are left for a check against their pages.

## Main-table roll counts (#1791)

The Wiki's `DropsLine` and shared-table templates carry `rolls` separately from each row's chance. The dumper discarded it, leaving Crushing hands with one normal loot roll rather than three. [The parser/export fix](https://github.com/RSPSApp/osrsreboxed-db/pull/28) preserves a uniform main-table count, excluding guaranteed and tertiary drops. Mixed-count tables keep their previous behavior because a table-wide count would repeat one-off rows.

This import is the entire output of pinned producer [`fbd9fa4e1af5cf55fa7f62589f2ff69917e8ebd7`](https://github.com/RSPSApp/osrsreboxed-db/commit/fbd9fa4e1af5cf55fa7f62589f2ff69917e8ebd7): the same source fixes backported onto `c70ad220e7`, whose unmodified generation is byte-identical to the previous TSPS import. Using current dumper master would also change 281 unrelated tables and NPC mappings; those changes are outside this import. No source inputs or generated output were patched.

Two full generations with `SOURCE_DATE_EPOCH=1793491200 python3 -m scripts.drops.update --out <directory>` match byte for byte. The timestamp input pins `meta.generated` to 2026-11-01 UTC, making the same command reproducible on later build days; without it the dumper retains its current-date default. The imported `npc-drops.json` SHA-256 is `4d9d5e05824d39e755e55643b9c5e13c9c8aa8c9278937b85233b9a0c0fb5974`. Subtables (`011008df793196844a7eb29464ecae50ecd8801dda5f5a30fb46f250c833a689`) and unresolved items (`e40dbeb02cea7ed1513c931cd169679861a494f73372f57954e7bd980bba62ef`) are unchanged.

Only 17 `rolls` fields change: 13 superior tables gain three rolls; Vorkath and Zulrah's two rolls already match their runtime corrections; the Ent table remains unmapped because its trunk owns the loot; scavenger beasts now get their two normal rolls plus bones directly from the table, replacing the CoX extra-roll hook. Native death tests cover Crushing hand loot and 550 Slayer XP on and off task, and the scavenger count. Rare superior uniques remain chance-based; the reported absence of superior loot remains unreproduced. The native path also grants 550 Slayer XP, with no XP behavior change in this fix.

## The uncommon seed table (#1952)

Lizardmen killed six times in a row dropped only bones. Nothing was wrong with the roller: the dumper had no mapping for `{{UncommonSeedDropTableInfo}}` / `{{UncommonSeedDropLines}}` and dropped the row without a warning, so the level 53 and 62 lizardmen and the brute lost their 15/87, 15/78 and 15/67 seed rolls and the empty part of the pool grew by 15 slots (bones only on 82% of level 53 kills instead of the Wiki's 64%). 54 monster tables use that template: moss giants, ice giants, ogres, trolls, Bryophyta and more. [The dumper fix](https://github.com/RSPSApp/osrsreboxed-db/pull/33) exports it as the shared table `uncommonSeed`, from the Drop table page, which retires the hand-made `subtables.uncommonSeed` override (Obor and Bryophyta's lairs keep using it by name). An uncommon seed access never suppresses a page's own listed seeds: `{{UncommonSeedDropLines}}` is that pool's listing, so rows beside it belong to other pools (the manta ray keeps its rare and tree-herb seed rolls, with its Yew, Magic and Redwood tree seeds).

Restoring the roll overfilled pools whose rows give a members-world rate ("decreased to X in [[members]] worlds", "decreases to X on a [[members]] world", with `altrarity=X`): the dumper kept the free-to-play rate. The dump describes members worlds, so those 19 rows now roll the alternate rate, and the moss giant, ice warrior, skeleton, zombie, White Knight and wizard pools fill exactly 128 slots again.

This import is the entire output of pinned producer [`682d17b97d05a2cb8b8e546fb45b7867dbab1af0`](https://github.com/BeefBeefs/osrsreboxed-db/commit/682d17b97d05a2cb8b8e546fb45b7867dbab1af0) (branch `fix/1952-uncommon-seed-table-pinned`): the same fix backported onto `fbd9fa4e`, whose unmodified generation reproduces the previous import byte for byte (`4d9d5e05…`, `011008df…`, `e40dbeb0…`). Exactly 66 tables change, plus the new `uncommonSeed` shared table and its name in `meta.shared_tables`; NPC mappings and every other table are unchanged. Two generations with `SOURCE_DATE_EPOCH=1793491200` match byte for byte: `npc-drops.json` `b30a24b7606d388edfe5c5249c5c0e0d733aa876d0fdbb9b1073523f2510186a`, subtables `a2a90b4467e86ad34afbe3788eda588ab1137a0f98d7a5a589cf0883b6684b12`, unresolved items unchanged.

The general seed table (`seed`) is exported as six combat-level categories (see "Ordered rewards, Forgotten Four and source categories" below); until then it was a flat list whose first eight allotment seeds already filled its 1,008 slots, so its herb, flower, bush and special seeds never dropped.

### Shared named-footnote repair

Pinned producer [b618aec953fb](https://github.com/RSPSApp/osrsreboxed-db/commit/b618aec953fbbdb1e661d4ed5228647ae2196baf) extends the import's `682d17b9` source with shared HTML, Refn and NamedRef drop-note resolution and a regression check. Explicitly referenced location notes apply to every referencing row, including all Karamja trading-stick rows and both Hill Giant weapon variants.

Regenerated with `SOURCE_DATE_EPOCH=1793491200 python3 -m scripts.drops.update --out <output>` twice from unchanged pinned inputs. The unmodified pinned producer exactly reproduces the prior imported hashes; repaired outputs are byte-identical across runs. Imported `npc-drops.json` SHA-256: `8dc7ed00369a7afef0410a64d3fead9a0779d84e1ea2edab3ed19a9796fc48d8`. Subtables remain `a2a90b4467e86ad34afbe3788eda588ab1137a0f98d7a5a589cf0883b6684b12`. No generated output was edited manually.

The shared-reference repair restores 214 note differences across 110 tables, including previously missing quest notes. NPC mappings, table IDs, rates, quantities, bonuses, roll counts and ordered-drop contracts are unchanged. These are source-attached notes recovered by the shared parser, rather than location-specific overrides.

## Warriors' Guild Cyclops (#4402)

The upstairs and basement Cyclops shared one `cyclops` table, so the Dragon defender's base row dropped upstairs too. The Wiki names the NPC variant "Warriors' Guild Rooftop" but its drops "Warriors' Guild Top Floor", and the dumper didn't match the two labels. [osrsreboxed-db#73](https://github.com/RSPSApp/osrsreboxed-db/pull/73) (`3266dfa45`, `_heading_matches_drop_version`) treats them as equivalent, so each room gets its own table.

This import is the entire output of pinned producer [`d0bec67f5d422d41e5190210613b17202748c0d6`](https://github.com/RSPSApp/osrsreboxed-db/commit/d0bec67f5d422d41e5190210613b17202748c0d6): the same change backported onto `368fd8764`, whose unmodified generation reproduces the previous import byte for byte. It was generated twice with `SOURCE_DATE_EPOCH=1793491200 python3 -m scripts.drops.update --out <output>`, with identical output both times (#4530). Imported `npc-drops.json` SHA-256: `d408f558f2d5bb549c7211fa3a45df9569a3e31d86b075933ddbb155b8bd115f`. Subtables remain `a2a90b4467e86ad34afbe3788eda588ab1137a0f98d7a5a589cf0883b6684b12`. No generated output was edited manually.

Only the Cyclops changed:
- The shared `cyclops` table is replaced by `cyclops_drop_table_warriors_guild_basement` and `cyclops_drop_table_warriors_guild_top_floor`, so `meta.table_count` goes from 1,105 to 1,106.
- The twelve Cyclops NPCs (2137-2142 and 2463-2468) now map to their room's table.

Every variant keeps one guaranteed Big bones row. The Dragon defender base row is only on the basement table. The guild's own defender progression still decides which defender drops.

A full re-import of osrsreboxed-db master was deliberately left out. nharrison93 reported that it changes 452 tables and fails 7 checks; those numbers haven't been re-run here.

## Ordered rewards, Forgotten Four and source categories

Imported from the output of producer branch `d1-on-d0bec` ([RSPSApp/osrsreboxed-db#75](https://github.com/RSPSApp/osrsreboxed-db/pull/75), based on the previous pin branch `codex/4402-split-cyclops-drops-pinned`; the data is commit [`396d094fdc`](https://github.com/autismoyah-hub/osrsreboxed-db/commit/396d094fdc8d693fe3ee779bfdffcb22c7d9c3e3) and the branch head `06bde8fe5b` only adds a docstring; update this link when #75 lands), which is `d0bec67f5d4` (the previous pin) plus the producer's ordered-reward export (`f40c729fd9`), its tests for included unique templates and source variants (`91f43cd461`; its source is already in `368fd8764d`), the Zalcano death rune test (`017a847806`), a fix that keeps `quantitynotes` footnotes out of a row's notes, and a regeneration of the producer's own `docs/drops-json`. An unmodified `d0bec67f5d4` regeneration reproduces the previous `npc-drops.json` byte for byte (SHA-256 `d408f558f2d5…`). Two generations of the new branch with `SOURCE_DATE_EPOCH=1793491200` match byte for byte. `npc-drops.json` SHA-256 `174d4a6f2abf3c41559e1b8d0a058754921b8d8a653e86196946c528c4d18681`; subtables `719e91adadfea92ee8d0dac8b66bfdb38b50104804a91bac059096783b8877ef`; unresolved items unchanged. The 1,106 tables, 3,086 NPC mappings, the Cyclops split and `rolls` are unchanged.

What changes (280 of 1,106 tables):
- **Forgotten Four** (`duke_sucellus`, `the_leviathan`, `the_whisperer`, `vardorvis`): their uniques move into an ordered `reward_chain` (state domain `forgotten_four`), read by `OrderedRewards.NpcDrops.js`; the flat `entries` keep the 24-25 remaining rows and `main_max_roll` goes 100 to 78.
- **`separate_roll` on `nothing` rows** of `bloodthirsty_spectre`, `dust_devil_drop_table_regular`/`_wilderness`, `tribesman`, `tribeswoman`, `tz_haar_hur`, `tz_haar_ket_drop_table149`/`_221` and `tz_haar_mej` (9 rows, none with an item).
- **Notes**: 132 rows in 88 tables (prose kept beside typed requirements, junk `|name=..|group=d}` fragments removed, 11 rows gain a free-to-play rate note) and 164 `tertiary` rows in 151 tables.
- **Roll counts and unresolved counts**: 29 shared-table access rows (all `shared_table: "herb"`) carry `roll_count_weights`, the Wiki's `rolls` for that row as relative weights (aberrant spectre: 1, 2 or 3 herbs at 11/26, 11/26, 4/26). Once the access hits, `NpcDrops` rolls the shared table that many times (`RollCounts.NpcDrops.js`; the weights are not multiplied by the access chance again). 16 of those rows were `shared_table: ""` before and dropped nothing; 13 already had `herb` and rolled it once. Expected herbs per kill now match the Wiki's roll counts (aberrant and abhorrent spectres about 1.05, deviant 0.85, chaos druid 0.45, king kurask 0.44). Five rows (`hydra`, `colossal_hydra`, `bloodthirsty_hydra`, `eagle_ray`, `butterfly_ray`) carry `unresolved_roll_count` and no weights: the Wiki's count is not stated, so they roll once. **Repugnant spectre status:** the current export carries `rolls: 3` for `repugnant_spectre`, which `NpcDrops` applies to the main table. `bloodthirsty_repugnant_spectre` still has no exported `rolls`; its intended roll count and effective herb rate remain unresolved here.
- **Typed quest requirements**: 217 unchanged, 7 renamed to real quest keys (`quest_lunardiplomacy`, `quest_observatoryquest`, `quest_undergroundpass`, `quest_thebloodmoonrises`, `quest_watchtower`) and 26 no longer typed. The producer names a quest only if its title is a quest transcript page, so Frozen Door and Hopespear's Will (miniquests, 16 + 5 rows), the Sir Amik Varze subquest (Dragon token) and delve levels are prose now. Only Rag and Bone Man, Lunar Diplomacy and Recipe for Disaster answer `npc-drops:quest-item`; Lunar's key constant follows the rename and the Dragon token is gated by item id in `NpcDrops.plugin.js`, so both still reach their handlers.
- **General seed table**: `subtables.seed` is `entries: []` plus `combat_level_multiplier: 10` and six categories. The Wiki's rule: roll `random(CombatLevel * 10)`; below 485 rolls the allotment seeds (8 rows, /1008), 485-727 hops and others (7, /1000), 728-849 flowers (5, /1000), 850-946 bushes (6, /1000), 947-994 herbs (14, /1000) and 995 or more the special seeds (4, /1100). The rows are the old flat list's 44 rows, split. `NpcDrops.plugin.js` keeps each category as its own pool and picks one with the killed NPC's combat level (`SeedCategories.NpcDrops.js`); the random upper bound is exclusive, and an NPC with no known combat level rolls the lowest category. The Wiki's "5 coins on free-to-play worlds" replacement of the seed roll is **not** applied: the plugin has no free-to-play world concept, so every seed roll behaves as on a members world.
- **Rules not applied, as before this import:** the Wiki's free-to-play replacements (5 coins for the general seed roll and for the uncommon seed table's roll, 10 coins for the herb roll) and the blood quartz's scaling between kill 0 and 300 (the producer marks it unresolved; the base rate applies until 300 recorded kills and the endpoint rate after).
- **Goblin tables**: `goblin_drop_table1` and `goblin_drop_table2` change only in the Goblin skull tertiary row's notes (a prose note "Goblin skulls are only dropped during Rag and Bone Man I." is kept beside the unchanged typed requirement). Their rows, rates and the energy potion fix already on `main` are unchanged.

## Table-wide roll counts for superior Slayer monsters

Imported from the output of producer branch `d1b-table-rolls` on the pin line (`906fab9846`, `docs/drops-json` regenerated with `SOURCE_DATE_EPOCH=1793491200`; two runs identical; `npc-drops.json` SHA-256 `4d86195fcc2ba5bd4611e6decc335332b48ca8984ea9397a729285fc1ba1d7fc`, subtables unchanged). The producer fix is merged upstream ([RSPSApp/osrsreboxed-db#76](https://github.com/RSPSApp/osrsreboxed-db/pull/76), merge commit `6d55af5a66b77c8887c41f920847c4e77471dc93`); tsps imports the pin-line equivalent `d1b-table-rolls` @ `906fab9846` until the pin moves, which stacks on [#75](https://github.com/RSPSApp/osrsreboxed-db/pull/75). A shared-table access is read from its `*DropTableInfo` template, which has no `rolls`; the page writes `rolls=3` on the sibling `*DropLines` template, so the producer exported no table `rolls` for pages that repeat every row three times. It now takes an access's count from the sibling template. Only the `rolls` key changes, on 21 tables: 20 with `rolls: 3` (abhorrent, repugnant and the other superior Slayer monsters, `nechryarch` and `nechryarch_2` included) and `bloodthirst_rockslug` with 9. The rockslug page says it "would have provided 9 rolls" had it been possible to kill; it is an unused variant with no spawn, so the 9 never fires. `mutated_tortoise` stays unrepeated on this pin because the pinned page cache gives its gem access no `rolls` (master's newer cache does).

What it changes in game: one kill of a superior with `rolls: 3` rolls its table (including the herb, seed and gem accesses; not the guaranteed or tertiary rows) three times, e.g. the repugnant spectre's herbs go from about 0.85 to 2.55 per kill, its gem-table and rare-seed-table rolls (the 32/128 and 16/128 accesses) from 0.25 and 0.125 to 0.75 and 0.375 per kill. The Wiki's superior page says a superior always rolls three additional items, of which only one may come from the superior unique table; `Superiors.Slayer.js` rolls the unique tables separately, so a kill can get slightly more than the Wiki's three when the unique replaces one of them.

League: the Bloodthirsty relic text ("Six rolls on their normal counterpart's drop table (excluding unique superior table)", nine for a bloodthirsty variant; Trailblazer Reloaded League/Relics, revision 15173899, 2026-04-12) is read as the kill's total. `Bloodthirsty.LeagueRelics.js` therefore adds `max(0, total - own)` rolls on the normal counterpart's table, where `own` is the superior's own table rolls (`npc-drops:table-rolls`, 1 when the table has none). A superior with `rolls: 3` gets 3 extra (variant 6); one without gets 5 (variant 8), where it used to get 6 and 9 on top of its single own roll (7 and 10 in all).

## Pre-roll uniques rolled once beside a repeated table

The producer change is merged upstream ([RSPSApp/osrsreboxed-db#78](https://github.com/RSPSApp/osrsreboxed-db/pull/78), merge commit `f9bdf7b9981b24157976d76abd67870bb0922e0f`); tsps imports the output of its pin-line equivalent (branch `d2-pin-preroll-once`, stacked on `d1b-table-rolls`; `SOURCE_DATE_EPOCH=1793491200`, two runs identical; unmodified `d1b-table-rolls` output is the previous import). A Wiki page writes `rolls=N` on the rows its table repeats and leaves its Pre-roll uniques without it: they are rolled once. The producer now exports `rolls: N` for such a table (a main row with `rolls == 1` under the `Pre-roll` heading no longer makes the count mixed) and flags those rows `once_per_kill: true`; `rollOnce` already skips such pre-roll rows after the first roll. A plain row without `rolls` (King kurask's Limpwurt seed; Chasm Crawler's moon key tooth half on the pinned page cache) still leaves the table without `rolls`.

Six tables change, only `rolls` and `once_per_kill`: `bloodstarved_venator` (3; Blood shard once), `colossal_hydra` (3; six uniques once), `shadow_wyrm` (3; four dragon uniques once), `alchemical_hydra` (2; eight once: what `correctAlchemicalHydra` already sets, so no change), `branda_the_fire_queen` and `eldric_the_ice_king` (2; three once each). Expected items per kill for the first three (main and access expectation × rolls plus the once rows): 1.218 → 3.254 (×2.67), 1.010 → 3.010 (×2.98), 1.002 → 3.002 (×3.00). A superior's own table now rolls three times, so the Bloodthirsty relic adds 3 (variant 6) rolls to reach the Wiki's 6 (9) in all.

Royal Titans: Branda and Eldric are rolled twice per claim (the Wiki's two primary rolls). The corpse's Loot used to add one extra roll to its own single roll; with `rolls: 2` exported the own roll is both, so `Corpse.RoyalTitans.js` asks `npc-drops:table-rolls` for the table's own count and adds only `max(0, 2 - own)` extra rolls (one with no exported count, none with `rolls: 2`). This also fixes the uniques: Branda's and Eldric's Pre-roll uniques (the Fire/Ice element staff crown, the prayer scroll, the Giantsoul amulet) used to be tried twice per claim, because the own roll and the extra roll were two separate table rolls that each tried them; with `rolls: 2` and `once_per_kill` they are tried once per claim (the Wiki's rolls=2 is on the repeated rows only). That halves the titans' unique rate as tsps had it; it is a fidelity fix, not a nerf by choice.


## Superior pages that state their roll count

The import is the output of pin-line producer commit `68dd512f85` (branch `pin-superior-roll-counts`: the merged pin tip `dcdde7392d` plus the parser change `db62f04d8b`, a docs regeneration `8cede4b0a3` and the once-per-kill fix `68dd512f85`; the same parser change on master is [#92](https://github.com/RSPSApp/osrsreboxed-db/pull/92), merged as `394d876472`). An unmodified `dcdde7392d` generation reproduces the previous import byte for byte. A superior Slayer page says "will always roll N additional items" for the whole table. When every explicit `rolls=` on its main rows is that N, a plain row or access that left `rolls` off no longer makes the count mixed, and the table exports `rolls: N`. A plain row keeps its own count of 1: a pool row is repeated with the table (King kurask's Limpwurt seed), and an independent (`separate_roll`) row with no `rolls` is flagged `once_per_kill`, like a Pre-roll row. Pre-roll rows stay once per kill; a page whose explicit counts disagree with its statement, or that has no statement, is unchanged.

Three tables change against the previous import: `chasm_crawler`, `king_kurask` and `mutated_tortoise` gain `rolls: 3`, and Chasm crawler's "Tooth half of key (moon key)" (a single 1/729 roll; the pinned cache files it under Other, the live Wiki page under Tertiary, with no `rolls=`) gains `once_per_kill: true`. Without that flag the table's three rolls would try it three times per kill (measured 3.12 times its rate in review). No other table changes: the other tables whose `separate_roll` rows lack `once_per_kill` carry their own `rolls` on the Wiki and stay repeated. Two generations with `SOURCE_DATE_EPOCH=1793491200` are byte-identical: `npc-drops.json` SHA-256 `18406d0b9c630d0b9000bc4d99bfc9826460a88a68248ba182c9514a4b7322ff`; subtables stay `719e91adadfea92ee8d0dac8b66bfdb38b50104804a91bac059096783b8877ef`. No generated output was edited manually.

Not covered: the `bloodthirsty_*` tables (their explicit counts are 9 beside plain rows, which the page's "3" does not explain) and the `venator` page (its statement still says 2 beside `rolls=3` rows). Both keep their previous export. Verified by unit tests only (`npc-drops-superior-rolls`: the three tables' `rolls`, the moon key's flag, and a seeded rate for it); not checked in game.

## Bare infobox id lists that open with a non-numeric token

Imported from osrsreboxed-db master `bba95d0713` ([RSPSApp/osrsreboxed-db#189](https://github.com/RSPSApp/osrsreboxed-db/pull/189)). A bare `|id =` list that opens with a non-numeric token (Alomone's `hist1204,12092,12093,12094,11976`) lost all its ids, so the `alomone` table had no NPC. The field is now read in full up to a comment, keeping the numeric tokens. Only Alomone's four ids are added (`npc_count` and `table_refs` +4); no table changes. Two generations match apart from `meta.generated`, and a run with `SOURCE_DATE_EPOCH` pinned to 2026-12-05 matches the committed export. The local `addNpcs` row for 12093 in `npc-drop-overrides.json` is removed. `npc-drops.json` SHA-256 `0d32045b5c114933f1060a6f1c00d6563035c6e20ea674db08c68bfb0818740a`. No generated output was edited by hand.

## A row's own drop version

Damis' first form (682) dropped a Shadow diamond. The Wiki row is `{{DropsLine|name=Shadow diamond|...|dropversion=Second form}}`, but the dumper only read `dropversion` on a table's header, so the `damis` table went to both forms. The dumper now gives a row with its own `dropversion` only to the infobox ids of that version ([RSPSApp/osrsreboxed-db#191](https://github.com/RSPSApp/osrsreboxed-db/pull/191), `split_row_drop_versions`). A version left with no row and no shared-table access gets no table; when several versions keep rows, each gets its own table, named after the versions of the rows it keeps. An id that no infobox version names (Ancient Zygomite's Ancient Fungi) keeps every row. An empty `|dropversion1 =` no longer reads the next line as its value.

Nine Wiki pages use a row `dropversion`, and all nine change:

| Page | Before | Now |
| --- | --- | --- |
| Damis | the Shadow diamond for 682 and 683 | 683 only; 682 has no table |
| Goblin (Goblin Village) | both goblin mails for every goblin | `_red` (655-661) and `_green` (662-668) tables, one mail each |
| Hill Giant | Giants' Plateau's Iron med helm and Steel scimitar everywhere | `hill_giant_drop_table_giants_plateau` (10374-10376) |
| Experiment | Cavern key for all three | `experiment_drop_table_level51` (1273) |
| Icefiend | the moon key half and Frozen tear for both | `icefiend_drop_table_level13` (4813) |
| Ghost | Looting bag for every ghost | `ghost_drop_table_level19` (the level 19 ghosts) |
| Ankou | Looting bag on the members' table for every Ankou | `ankou_drop_table_level86` (2516, 2519, 6608) |
| Lesser demon (The Scar) | the champion scroll for all five | level 82 (12389) only; the Wiki notes no data for the others, so 12361, 12363, 12365 and 12376 have no table |
| Ancient Zygomite | Fossil Island and Varlamore rows on one table | unchanged: both versions are the one monster id, and the fungi keep every row |

Imported from osrsreboxed-db `95b674b042` ([RSPSApp/osrsreboxed-db#191](https://github.com/RSPSApp/osrsreboxed-db/pull/191)), whose parent is master `604bf9bf`. An unmodified `604bf9bf` generation with `SOURCE_DATE_EPOCH=1796428800` (2026-12-05, the previous import's date) reproduces the previous `npc-drops.json` byte for byte (`0d32045b5c11…`). Two generations with the change and `SOURCE_DATE_EPOCH=1796601600` (2026-12-07) match byte for byte: `npc-drops.json` SHA-256 `44897ffe2c9981173b697220ae3d7be105fcbeda4f679d57ac917446e72b349e`, the same file the PR commits as `docs/drops-json/npc-drops.json`; subtables (`1a7818129d73…`) and unresolved items (`e40dbeb02cea…`) unchanged. 1148 tables, 3236 NPCs. Only the tables and NPCs above change. `npc-drop-overrides.json` drops its 682 entry; 683's stays, because Desert Treasure I drops that diamond itself (with its lost-diamond recovery). No generated output was edited manually.

## Gorak table selection and alternative bindings

The source dumper parses bare comma-separated drop versions and version-qualified table headings. Goraks now use its Full/Gems exports; the first Gorak Plane kill unlocks Gems for both Plane and GWD variants, with Full during the engine's teleport/agility hold. The shared roller reports its actual results through `npc-drops:shared-rolled`, and task credit waits until a result survives kill filters. Fairytale II retains its existing Plane-specific guaranteed claw producer and refuses that duplicate exported row; GWD claw rolls require the same quest stage.

The same generic parser correction maps both alternatives to public Scurrius and the five Chaos Temple Zombie pirate IDs. Their consumers explicitly choose MVP/non-MVP and regular/medium-diary tables; the obsolete pirate mapping override is removed. Nechryarch's uniform Normal/Greater headers preserve both bindings. NPC 3613 is the separate Take-only iron pickaxe, so the monster export no longer gives it a death-drop table; the monster IDs remain 3612, 6469 and 7268. No existing table bodies were changed. The complete generated import is repeatable from the same source inputs.

## The shared human drop table

Imported from osrsreboxed-db `02f6dce956` (branch `pin/human-drop-table-pre-yama`): the parser change of [RSPSApp/osrsreboxed-db#204](https://github.com/RSPSApp/osrsreboxed-db/pull/204) on master `0c50cff2b5`, the master before #203. #203 (Yama's ordered uniques as a reward chain) is left out: it moves Yama's dossier into the reward chain, which TSPS's Yama override and the Forgotten Four test do not expect yet; its own import adopts it. The unmodified `0c50cff2b5` export is the previous import, table for table.

Since the producer's 2026-11-09 regeneration, the Wiki's Man, Woman, Al Kharid warrior and other humans carry their main table only as `{{Human drop table}}` or `{{Human drop table members}}`, which the parser did not expand: 18 tables had no main rows, so men and women dropped nothing, Bones included. The producer now fetches those two templates with its included templates and pastes them into the page before parsing. Only these tables change: `afflicted`, `al_kharid_warrior`, `anja`, `breoca`, `ceolburg`, `cuffs`, `drunken_man`, `hengel`, `hygd`, `jeff`, `man`, `narf`, `ocga`, `penda`, `rogue_drop_table15`, `rusty`, `thief`, `woman`; no NPC mapping changes. Each has Bones (always) and a 128-slot main table with herb table access at 23/128. Two generations are byte-identical: `npc-drops.json` SHA-256 `e7e252da20c9afa7c4d8a475edbb5c61cf592d68a9400705436651a41af8130c`; subtables (`1a7818129d73…`) and unresolved items (`e40dbeb02cea…`) unchanged. No generated output was edited by hand. The Wiki's free-to-play-only rates (10 coins at 23/128, Nothing at 30/128) are not applied, as for other tables.

## Yama's ordered uniques and supply bundles

Imported from osrsreboxed-db master `969b12449eb`: [RSPSApp/osrsreboxed-db#203](https://github.com/RSPSApp/osrsreboxed-db/pull/203) (`4025d46b90a`, `3483db88625`) on top of the previous import's #204. The file is master's own committed export, `docs/drops-json/npc-drops.json`, as is. Yama's page states its loot as an order: roll 1/120 for the unique table (3/5 an oathplate piece, 2/5 the horn), else 1/12 for the dossier, else 1/30 for the forgotten lockbox, else 1/15 for 12 oathplate shards, else the standard table. The dump exported the uniques as separate rolls at the page's per-kill rates, so a kill could hold a dossier and a standard row. The supplies are one bundle ("a 15/95.11 chance of getting a supply drop. It will include" an item of each of three "Either ... or ..." lines), exported as six separate rows of 8/111, so a standard roll gave one of them and 43% did, against the page's 15.8%.

The dumper now reads the order from the page's text and exports the `yama` table with a `reward_chain` (`ordered_exclusive`, `state_domain: yama`, four stages, the format the Forgotten Four use; it keeps no state, so `OrderedRewards.NpcDrops.js` asks for none) and the supplies as 8 bundles with `bonus_drops` among the standard rows, whose weights are the page's numerators over 95.11 in eighths (`main_max_roll` 624). Every published rate is checked against the order (2/600, 1/12.1, 1/33, 1/17.07) and the standard table's 78 slots against the page's 95.11 (78/95.11 is the chance that no stage hit), or the dumper raises. Only the `yama` table changes against the previous import: no NPC mapping, `npc_count`, `table_refs`, `table_count` or `meta` change (`meta.generated` stays 2026-12-10). No Yama-specific loot code is added: the chain is rolled by `OrderedRewards.NpcDrops.js` (which now skips the state provider for a chain that keeps no state), and `Contracts.noStandardLoot` reads the chain's items instead of the table's `Unique` section. Monster Examine shows such a chain at its per-kill rates (each stage's chance times the chance that every earlier one missed; the standard rows times the chance that all missed, so the Law rune reads the page's 3/95.11); a chain that keeps state is still shown as progress-based.

An unmodified generation of the previous import's producer, `02f6dce9567`, with `SOURCE_DATE_EPOCH=1796860800` (2026-12-10) reproduces the previous `npc-drops.json` byte for byte (`e7e252da20c9…`). A generation of master `969b12449eb` with the same epoch reproduces master's committed export byte for byte: `npc-drops.json` SHA-256 `a41b287149e0ea81411bd8de49d50f5af9567a95f45c31fad50bec6f319695bf`, the file imported here; two further generations dated 2026-12-11 match each other (`0a680d374e90…`) and differ from it only in `meta.generated`. Subtables (`1a7818129d73…`) and unresolved items (`e40dbeb02cea…`) are unchanged. No generated output was edited manually.

## Zarosian spiritual mage and ranger: exact main pools

Imported from osrsreboxed-db master `62d8bc04f9` ([RSPSApp/osrsreboxed-db#219](https://github.com/RSPSApp/osrsreboxed-db/pull/219), commit `88c188441b`). The Spiritual mage (Zaros) page gives its herbs as 3.125/2.5/2.5/8.875 of 128 and says its five Ancient ceremonial pieces (1/640 each) are "a 1 in 128 chance of hitting the unique drop table". The dumper had rounded the herbs to fill all 128 slots and made each robe its own separate roll, so a kill could give a robe and a main drop. The reviewed tables now keep the published rates on one main roll: `spiritual_mage_drop_table_zaros` has `main_max_roll` 5120 (herbs 125/100/100/355, each robe 8, gem access 40) and `spiritual_ranger_drop_table_zaros` 640 (each robe 1), with each row's source rate as `published_rarity`. The roller already handles any pool size (`rollWeighted` rolls against `main_max_roll`, as the God Wars exact pools do), so no code changes.

This is the whole of master's export, copied as the recipe above says: `npc-drops.json` byte for byte (`subtables.json` was already identical). It therefore also brings in the Fractured Archive refresh (`d28e85e741`): tables for Bork, The Smorks and Xarth, and NPC mappings for those three and for Archive Guardians 16657, 16658 and 16660 (1153 tables, 3243 NPCs). Every row of those tables is an "Always" drop that the Wiki conditions on the raid. The Archive key comes only on the first Guardian kill after 100 completions, and `Records.FracturedArchive.js` already drops it then. The Big bones, Bones and Infernal ashes go only to the fight's MVP (and Bork's and the Smorks' only to the second of the two to fall). So `Raid.FracturedArchive.js` marks those four items as handled (`npc-drops:context` `handledItemIds`) for every NPC the raid spawned. The generic roller then gives none of them inside the raid, exactly as before the import, while loot tracking and the other drop events run as usual. tsps has no MVP measure yet, so the MVP drops are not given at all. The spiritual warrior (Zaros) is unchanged: its published main rows sum to 130/128, so no exact pool can be read from the Wiki. `drop-import-preservation` rolls every slot of both Zaros pools once and checks that each robe lands on its 8 or 1 slots and never beside another drop. `fractured-archive-records` rolls each raid NPC's table inside and outside the raid. `npc-drops.json` SHA-256 `ce666ccb6e03…`. No generated output was edited manually.
