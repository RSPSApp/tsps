# Updating the cache revision

How the OSRS cache was moved from revision 237 to 241, 242 and then 243, written as a playbook for the next update.
The first half is the procedure and its tools; the second half records what 241 changed, what
broke, and how each problem was found, because the same kinds of change come back.

## Playbook

### 1. Work in a separate worktree with its own cache

`server/caches` is a symlink shared by every worktree, and `yarn ensure-cache` rewrites
`caches.json` for all of them. Give the update worktree a real `server/caches` directory, set
`server/target.txt` to the new cache (`osrs-<revision>_<date>`), and run `yarn ensure-cache` there.
Run the server and the client from that same worktree (see the client `node_modules` note in
`server/docs/agents/cache.md`).

### 2. Read what the revision changed

| Source | What it gives |
|---|---|
| [zwyz/osrs-cache](https://github.com/zwyz/osrs-cache) | Every CS2 command with its signature per revision (`data/commands/*.txt`, lines tagged with a revision override older ones) and every config opcode (`src/main/java/osrs/unpack/config/*Unpacker.java`) |
| [RuneLite](https://github.com/runelite/runelite) `cache/` | A "cache: rev N" commit with each revision's new config opcodes |
| [rsprot](https://github.com/blurite/rsprot) `WHATSNEW.md` | Protocol changes per revision (long varps, GE prices, ...) |
| rsprox captures | What a live server sends; ids are checked against the cache |

### 3. Identifiers

`npx tsx scripts/generate-identifiers.ts --dry-run` (in `server/`) first, then without `--dry-run`.
Names stay on the ids they had: an id that lost its display name keeps its constant, and a name the
committed file gave another id is never reused (a renamed id drops its constant and fails to
compile, rather than silently pointing at something else). Fix the compile errors by name.

### 4. Compare the two caches: `yarn compare:cache`

```bash
# from a worktree still on the old cache
yarn compare:cache <new cache dir>
# from the new worktree, auditing the code as it was before the update
yarn compare:cache <old cache dir> --older --code <checkout before the update>
```

It lists, old to new:

- interface components that moved or are gone, and literal `(group << 16) | component` in code;
- DB table columns that moved (code reads columns by number);
- every varp/varbit the code uses whose definition is gone or changed, with what the scripts that
  used it read now. A varbit that only moved bits under the same name is harmless while it is set
  by id.

The code is read as written for the older cache: scanning code that is already migrated reports
the migrated ids as wrong, hence `--code`.

It only recognises `(group << 16) | component`. A component written any other way is missed:
`groupId === 593 && childId === 39`, a named constant (`VIEW_SAILING_OPTIONS_CHILD = 46`), or a
list passed to a script (`[13, 14, 15].map(uid)`). For each group in its list, search the code
(server, plugins, client, tests) for the group id and check every component number near it.

An interface with most of its components moved or gone was probably rebuilt, not renumbered
(243's `misc_both_manage`): read it with `yarn dump:widget <group>`, since an option can move
to another component (a button's parent) while the old name stays on a child with no option.
A test that clicks the plugin's own component constants cannot see any of this; click the
components the cache names.

### 5. Config decoders

The client test `cache-config-decode` decodes every config entry (items, NPCs, locs, sequences,
spot animations, enums, structs, varcs, ...) and fails on an unknown opcode or an entry that does
not end where its bytes do. The normal decoder treats a dat2 overflow as the end of an entry, so a
new opcode with a payload otherwise misreads silently. Add the opcode from zwyz/RuneLite.

"Decodes" is not "decodes right". For each changed opcode, pick real entries that use it and check
the decoded fields against zwyz/RuneLite: for multilocs, every transform is a loc id or -1, never
`undefined`.

#### In the browser

The tests run the TypeScript sources through tsx, the browser runs what webpack bundles, and the
client type loader keeps going when a type throws: it logs `Failed loading type <id>` and keeps
the half-decoded type. A decoder that breaks only in the browser shows up as missing locs, NPCs or
items, not as a crash. After 242, `ByteBuffer.readSignedMedium` existed only in `ByteBuffer.ts`, the
browser bundled a stale `ByteBuffer.js` beside it, and every multiloc lost its model and options
while every test passed (#4007). The `no-shadowed-js` test now keeps a `.js` from sitting beside a
`.ts`.

So load the client on the new cache, walk a few regions, and read the console: about two seconds
after the last failure the loader logs one line, `type decode failures: locs=120, objs=3`: how many
distinct types failed, by config archive. The vision tools report the same counts as `typeDecodeFailures` in their
summary (`server/docs/agents/testing.md`). That count is the page's: the map-building workers keep
their own and log their own line in the same console.

The workers also store built map squares in IndexedDB (`game/worker/MapSquareCache.ts`). The key
covers the cache and the build inputs, not the client code, so a square built while a decoder
was broken keeps serving its missing locs after the fix. #4240 was this: WebGPU players who had
visited Edgeville before #4135 still saw no poll booth or loot chest. Picking resolved them through
the page's fixed loader, so they could still be hovered. Two guards cover it now:

- A worker stores no squares once any type has failed to decode there (`shouldStore`).
- A fix that changes what the loader builds bumps `CACHE_FORMAT`, so squares stored before the
  fix are built again.

### 6. Client scripts

```bash
cd client
npx tsx scripts/cache/generate-command-signatures.ts <osrs-cache checkout> <revision>
npx tsx scripts/cache/cs2-sweep.ts [--compare <old cache dir>]
```

- `rs/cs2/CommandSignatures.ts` is generated: what every command pops and pushes, per stack. Regenerate
  it first: the sweep checks against it, and a command whose signature changed passes against
  the old file (243's `mobile_keyboardshowstring`).
- `cs2-opcode-coverage` (test): every instruction the cache's scripts use has a handler.
- `cs2-sweep`: runs all scripts and checks every instruction's stack effect against its signature,
  runs every handler alone on neutral values (covers instructions no script reaches), and lists
  JavaScript errors in handlers. `cs2-script-sweep` (test) holds it at zero. With `--compare` it
  also lists script errors new since the old cache; scripts run with dummy arguments there, so read
  that list (most entries are `cc_create` on component 0).
- Commands for features this client does not have go in `rs/cs2/handlers/UnsupportedOps.ts`
  (they pop their inputs and push neutral results).

### 7. Interfaces

```bash
npx tsx scripts/cache/interface-sweep.ts [--compare <old cache dir>] [--all]
```

Opens every interface as the game does (onLoad, then every transmit listener and timer once, as
when the server's first update arrives) and lists script errors and components showing item 0 or
"null" text that the old cache did not have. `*` marks interfaces our server opens. The
`interface-sweep` test asserts those load without script errors.

### 8. Server data files

Data in `server/data/definitions` is keyed by id, and OSRS ids do not move, so most of it survives
an update. What to do with each source:

| Data | Source | On an update |
|---|---|---|
| `item-combat-styles.json` | cache DB table 78 | `yarn dump:item-combat-styles` (in `server/`) and commit the result |
| Construction hand data (`server/plugins/skills/construction/data/`) | cache DB tables 110 (furniture), 111 (poh_room), 112 (poh_hotspot), enum 5215 | the plugin reads the cache's fields at load; `yarn dump:construction` lists rows the data names that are gone (exit 1) and new furniture, rooms and trophies that need experience and built loc ids added by hand |
| `item-gameplay.json` | an old export, no generator | `ItemDefinitionLoader` skips an entry whose name differs from the cache's (ignoring case), so list the entries that match the old cache's name but not the new one's and fix them by hand, checking the item against the cache (a rename can be a different item: check its params) |
| `monsters-complete` | [osrsreboxed-db](https://github.com/RSPSApp/osrsreboxed-db) `docs/monsters-complete.json`, built from the live Wiki | Usually already on the new revision; refresh to pick up new content with `node scripts/import-osrs-monsters.mjs --source <osrsreboxed-db>/docs/monsters-complete.json` (in `server/`), which copies every record and only lays the file out one record per line; `--check` lists the ids that differ from the export |
| `npc-drops`, `npc-dialogues`, `npc-dialogue-index`, `shops` | [osrsreboxed-db](https://github.com/RSPSApp/osrsreboxed-db), built from the live Wiki | Usually already on the new revision; refresh only to pick up new content |
| `item-prices.json` | live Wiki buy/sell quotes | `yarn fetch:prices` if it predates the revision |
| `plugins/interface/data/grand-exchange.json` | live Wiki 24h volume and GE buy limits | `yarn fetch:prices` if it predates the revision |
| `item-guide-prices.json` | official GE guide prices (Wiki Module:GEPrices), shown by examine and trade values | `yarn fetch:prices` if it predates the revision |
| `item-alch.json` | [osrsreboxed-db](https://github.com/RSPSApp/osrsreboxed-db) `docs/item-alch.json` | Copy the generated file into `server/data/definitions/item-alch.json` after regenerating osrsreboxed-db |
| `untradeable-components.json` | [osrsreboxed-db](https://github.com/RSPSApp/osrsreboxed-db) `docs/untradeable-components.json` (the Wiki's recipes; death fees value an untradeable by its parts) | Copy the generated file into `server/data/definitions/untradeable-components.json` after regenerating osrsreboxed-db |
| `plugins/world/data/guide-risk-values.json` | the Wiki, the cache's names and rsprox recordings | hand-kept: a new charged item whose uncharged one is tradeable needs a pair in `forms`; the `death-screen-risk-value` test finds one that counts too low, when the two share a name and the charged one has an option to empty it |
| `item-gameplay.json` weapon types | the Wiki's combat style per weapon | `yarn sync:weapon-types` for new weapons (`weapon-data` test); check what it picks for new content, the Wiki can be incomplete on release day |
| Combat Achievements `data/bosses.json` | cache scripts 4778/4780 | `yarn dump:ca-bosses`; the monster keys (enum 3970) are alphabetical, so a new boss moves every key after it |
| `plugins/player-sdk/data/object-index.json` | the cache's maps | a read-only seed: when it names another cache or other tracked ids, a bots-on server start rebuilds `server/data/saves/bot-object-index.json` (ignored); copy that over the seed and commit it |
| Food (`food-effects` test) | the cache's Eat items | a new Eat item needs a food entry or a reason in the test's list |
| `cache-additions.json` and `plugins/world/seasonal/data/*-archive.json` | a newer cache's items, and past events' definitions ([definition-archives.md](https://github.com/RSPSApp/tsps/blob/main/server/docs/definition-archives.md)) | Delete the `cache-additions.json` bundles the new cache includes: their ids must continue its count. Rebuild each seasonal archive with its importer, because one built for another cache is refused |
| `npc-captured-death-ticks` | [rsprox.net captures](https://rsprox.net/database) (`rsprox_index.py npc-deaths` in osrs-captures, after `link-cache`) | Regenerate it after `link-cache` reads the new ids, and compare the startup line's `death ticks captured=..., by death animation=...` ([docs/npc-death-timing.md](npc-death-timing.md)) |
| `npc-captured-respawns` | [rsprox.net captures](https://rsprox.net/database) (`scripts/rsprox-npc-respawns.mjs`, over transcripts that carry the new ids) | Regenerate it with the row above ([docs/npc-respawns.md](npc-respawns.md)) |
| `npc-combat-defs`, `npc-captured-animations`, `npc-animations` | hand edits; [rsprox.net captures](https://rsprox.net/database) (`rsprox_index.py npc-anims` in osrs-captures, after its `link-cache` reads the new ids); an old RuneLite export | Nothing required: `NpcDefinitionLoader` takes each animation's role from its gameval name in the cache, and fills attackable NPCs nothing covers from their stand animation's family, so new NPCs get animations on their own. Regenerate `npc-captured-animations` to pick up new captures, and compare the startup line `service animations captured=..., guessed=..., by family=...` with the old cache's |
| `npc-captured-chatter` | [rsprox.net captures](https://rsprox.net/database) (`rsprox_index.py npc-says --tsps <checkout>` in osrs-captures, after its `link-cache` reads the new ids) | Regenerate: it is keyed by the new cache's ids. `NpcChatter` resolves each NPC by gameval and warns at startup about names the cache no longer has. See [npc-chatter.md](npc-chatter.md) |
| `npc-spawns`, `object-spawns`, plugin data | captures and hand edits | Check NPCs whose name moved into a transform (below); a `npc-spawns` entry may name an `NpcIdentifiers` constant with `key` instead of a raw `id`, which follows identifier regeneration |
Data matched by name is what breaks: the loader check above, and strings in plugins. Most of 241's
1,133 item renames are capitalisation ("Staff of the Dead"), which the loader's check ignores.

When a name moves into a transform, the spawn keeps the nameless parent id (e.g. Brundt's 3926
resolves to 9263) and the named variant ids stay in `NpcIdentifiers` and `npc-dialogue-index.json`.
NPC interactions pass the resolved variant as `event.npcId` (`NPC.getContentId(player)`), so quest
plugins and the dialogue index meet the spawn on the same id; an item-on-NPC event carries it as
`npcId` too. New content should key on the named variants, and should not hardcode the parent id -
`NpcIdentifiers` only keeps a parent constant when the old file already named it.

### 9. World map and the rest

- `world-map-cache-format` (test): every map area, composite map and geography file decodes.
- `graphics-defaults` (test): the default sprites (compass, head icons, hint arrows, scrollbars).
- Map XTEA keys: `ensure-cache` writes OpenRS2's keys to `keys.json`. Since 241 there are none and
  map files are unencrypted; a missing key means "read as is" on both server and client.
- Full client tests (`yarn test`) and server tests (`yarn build`, then `node --test tests/*.test.cjs`).

### 10. Play

The tools do not see behaviour that depends on server data, or features that never existed. Check
in game: the login screen (its art is the cache's `title.jpg`), world map (switch maps), compass and head icons, hover text and HUD overlays, chat, bank
(all buttons, tags), GE (buy, sell, collect, abort), shops, a skill menu, settings, sailing, and an
NPC whose name moved into a transform (see below).

A changed config opcode can break content whose ids, models and placements did not change. Check
a few entries that use each changed opcode in game. For locs that transform (242's opcodes 97/98):

| What to see | Locs |
|---|---|
| The model draws | Falador's Statue of Saradomin 9250 |
| Its options | Edgeville poll booth 8720, PvP loot chest 43486 |
| Its state changes when used | H.A.M. trapdoor 5492, Draynor Manor basement doors 137–145 |
| A quest picks the variant | Recruitment Drive statues 7290+ |
| A farming state picks the variant | Draynor Manor belladonna patch 7572 |

### 11. Publish the client cache

The production Deploy workflow runs `ensure-cache --publish /var/www/flarum/play/caches`
on the VPS as part of World 1 deployment. It downloads the exact cache in `server/target.txt`
if missing, stages the public copy, then atomically replaces `caches.json`. Existing versioned
cache directories stay available for clients that are still using them. It also repairs the
manifest when the cache is already present. CI verifies the public manifest and HTTP range
requests after deployment; a successful client JavaScript upload alone does not update the cache.

The VPS forced command is installed from `.github/scripts/deploy-world1.sh`:
`install -m 755 .github/scripts/deploy-world1.sh /usr/local/bin/tsps-deploy`.
Reinstall it on the VPS whenever that script changes.

## What revision 241 changed

### Cache formats

| Change | Symptom | Fix |
|---|---|---|
| Item opcodes 15 (not tradeable), 160 (never stackable), 251 (unlockable); later 99 (recolall, 2 bytes) and 161 (id list) | — | `ObjType` (client and server) |
| Seq opcode 19 (`crossworldsound`) | — | `SeqType` |
| NPC/loc/spot anim opcode 42 (recolall), spot anim 10 (`rotate=no`), varc opcode 3 (array type) | — (not used by 241 entries, except varc 3) | decoders; spot anims now throw on unknown opcodes |
| Graphics defaults: the sprite list moved to opcode 6 (12 sprites); opcodes 3/4/5 added | No compass, head icons, hint arrows, scrollbars | `GraphicsDefaults` |
| Map files are no longer encrypted: OpenRS2 has no XTEA keys for 241 (`keys.json` is `{}`) | none: with no key, map files are read as they are (all 2937 regions decode) | `CacheMaps` takes keys from `CachePipeline`; the edit-mode region pack no longer needs keys for loc data |
| World map (index 19) lost its group names; composite map entries lost their geography refs; geography (18) and ground (20) keyed by region `(x << 8) \| y` with file = map area id, headerless; chunk regions are one file per area holding only its chunks; decoration loc ids are ints | Map does not open | `WorldMapArea`, `WorldMapArchiveRenderer` |

### Client scripts

| Change | Symptom | Fix |
|---|---|---|
| New commands: long maths/vars (`LongOps`), array commands (`array_fill`, `resize`, `insert`, `delete`, `indexof`, ...), `mes_typed`, `cc_childcount`, `stockmarket_sellable/value`, platform features | `Cs2Error: Unknown opcode 8010` and others; scripts stop halfway | handlers; `UnsupportedOps` for features we lack |
| Arrays in client variables (varcs with an array type) | Bank: `RuntimeException` in script 9551 | an array varc starts as an empty array of its type |
| `stockmarket_value(obj)(status, long)`: guide prices come from a table the client loads | GE prices 0 | server `/api/item-prices` (GE plugin), client `itemPrices.ts` |
| `stockmarket_getofferprice/completedgold` return longs | Wrong offer amounts | push longs |

### Interfaces, variables and tables

| Change | Symptom | Fix |
|---|---|---|
| Bank components +6/+7; chatbox `chatmodal` 567 → 568, `chatdisplay` 56 → 57 | Bank buttons, chat dialogs | `Bank.ts` named constants, literals |
| Varbit 4398 `ge_newoffer_price` → long varp 5753 | GE price 0, confirm shows "---" | new `VARP_LONG` packet (id 44): `PacketSender.sendVarpLong`, client `VarManager.setVarpLong` |
| Varbit 12377 `mouseover_text_enabled` → varbit 10035 `mouseover_text_disabled` (inverted) | HUD overlays under the hover text; an aerial fishing option switched on | Settings plugin sends 10035 = 0 |
| DB table 166 gained a column at 27; table 179 lost three | Sailing parts and facilities | `BoatParts.Sailing.js`, `BoatFacilities.Sailing.js` |
| Display names moved into NPC transforms (Morgan 3479, Dr Harlow 3480: name `null`, a varbit picks the named variant) | none: hooks resolve the variant | — |
| 431 object and 23 item names gone or reused | compile errors | identifiers regenerated; plugins renamed (e.g. "Scythe of Vitur") |
| Eight items renamed outright: 9487–9490 "Wizard blizzard" → "Cocktail glass", 9735/9738 "Desert goat horn" → "Goat horn", 23595/23596 "Berserker ring" → "Berserker ring (i)" | Their `item-gameplay.json` entries were skipped (23595 lost its bonuses) | names updated; 23595 takes the imbued +8 its cache params give |

## What revision 242 changed

`osrs-241_2026-10-20` → `osrs-242_2026-11-03` (Mudfoot's Big Adventure, The Writing's on the Wall,
the Lumbridge tutors replaced). The user's live 242 RSProx captures (2026-11-03 on) settled the
NPC questions; transcribe them with an RSProx build that has `protocol/osrs-242`.

### Cache formats and scripts

| Change | Symptom | Fix |
|---|---|---|
| Loc opcodes 97/98: multiloc with 24-bit signed ids (98 adds the default). Every transforming loc (4,750) moved off 77/92 | Our decoders read 97/98 as the old payload-less flags: 120 locs fail, the rest misread silently | `LocType` (client and server), `ByteBuffer.readSignedMedium`; all but one of 4,725 transforms equal 241's (loc 5003 points at new ids). Shipped in `ByteBuffer.ts` only: the browser bundled a stale `ByteBuffer.js` without it, so every transforming loc lost its model and options (statues, doors, chests, the H.A.M. trapdoor) until #4007. The `.js` is gone (see step 5) |
| Client script commands 5100–5108 `displaynames_*` | — | `UnsupportedOps`; `CommandSignatures` regenerated |
| Gameval kinds 16–19 (sfx, midi, jingle, ambientsound) | — | none (we don't read them) |
| No loc id above 63,333 yet | — | the protocol's three-byte loc ids (below) are headroom; our own packets stay u16 |

### Names, tables and interfaces

| Change | Symptom | Fix |
|---|---|---|
| Every "X sword" is "X shortsword" (bronze to dragon, white, wooden, training, (cr)); Training bow → Training shortbow | Constants gone; `item-gameplay.json` entries skipped by name (swords lose their stats); constants named in JSON data (`quest-equipment.json`, `bot-combat-gear.json`, `phantom-muspah.json`) | references renamed; the 23 gameplay names fixed |
| Quest table (0): column 17 `questpoints` → `questpoints_override` (same values); `starter_order` inserted at 37 | The quest list's maximum QP reads 0 (by name) | `QuestRuntime` reads either name |
| Daddy's Home became a quest (type 0, 1 QP); new quests Mudfoot's Big Adventure and The Writing's on the Wall | — | Daddy's Home awards 1 QP (credited once to earlier completions); the two new quests were not implemented at the time, which kept the quest cape (every cache main quest) closed; both are now |
| `bond_main` (861) components +1/+2 | "View Your Bonds" unhandled | `Bonds.plugin.js` 861:7 → 8 |
| `didyouknow` (90) lost two columns | — | unused |
| Settings 218/219 "Hide quests in progress"/"Hide completed quests" became 3-way dropdowns "Show quests in progress"/"Show completed quests" (enums 3338/3339: 0 always first/last, 1 use sorting setting, 2 hide); varp 3408 re-laid out (13775 bits 7-8, 13776 bit 9, 13777 bits 18-19) | A saved 241 "hide" (1) would read as "use sorting setting" | `Settings.plugin.js` clears saved 13775/13777 once (live 242 logins show 0 for an account that hid completed quests on 241) |
| Native counts grew (16,876 NPCs) | Every seasonal archive (Christmas, Easter, Halloween, anniversary) targets the old cache and is refused (`ArchivedDefinitionRegistry`), and its appended private ids collide with new native ids | Re-run the four importers against reference directories rebuilt from the hashes the archives record (OpenRS2 groups / `disk.zip`, osrs-dumps `config/dump.*`); only `targetCache`, the private ids and recorded live CRCs change |
| Map edits (16 squares, Lumbridge `50_50` among them; new paving north-west of the Grand Exchange) | Shortest Path routes on old collision | `node scripts/export-collision-map.cjs` |
| Enum 5864 (rune pouch loadout names) gained a row; the Interfaces settings list gained one and reordered 217 | Test expectations only (the code reads both from the cache) | rune-pouch, settings-keybinds tests |
| Easy clue item 3499 (param 623) points at row 1328 (the Duke's bedroom chest, as item 2677) instead of row 1327 ("Search the boxes in a shop in Taverley."); that text moved to row 17195, which no clue item names | The easy catalogue has 165 steps (70 cryptic locs), not 166; a saved trail on row 1327 fails `Runtime.validState` and is re-rolled the next time the scroll is read | `treasure-trails-easy` expectations |
| Lumbridge tutors, Hatius (5523), Arthur the Clue Hunter (8665) and Floatsam (16475–7) have no name: new NPCs replace them (same models). Ranged, Magic, Cooking, Prayer and Banker tutors have none; Arthur moved to (3158, 3469); Mikasi took Hatius's Lumbridge diary role; Adam (311) shows only to iron accounts (`ironman` varbit 1777) | Spawns of blank NPCs; the tutors', diary's, Arthur's and Crab Quest's id checks miss | spawns moved to the successors, `plugins/npcs/data/retired-npcs.json` gives a successor its predecessor's transcript until the transcripts are regenerated, plugins key on the new ids |

A JavaScript plugin that names a removed constant gets `undefined` rather than a compile error:
after regenerating identifiers, list the removed names and search `.js`, `.cjs` and `.json` for
them as well (step 3).

### RuneLite gateway

rsprot `osrs-242` renamed `OpLoc6`/`OpLocT` to V1/V2 classes and added `OpLocV3`; the live client
sends `OPLOC*_V3`, `OPLOC6_V2` and `OPLOCT_V2`. rsprot has no 242 layout for `LOC_MERGE`, and the
242 client discards its bytes, so the gateway drops it. Client opcodes and field orders all
moved: the headless test client takes its opcodes from rsprot's `GameClientProt` and its layouts
from RSProx's 242 decoders. The jav_config's revision comes from the active cache; live 242 also
sends params 30 and 31 (display names), which we don't.

## What revision 243 changed

`osrs-242_2026-11-03` → `osrs-243_2026-12-09` (OpenRS2 2796; five new quests, Rag and Bone
Man III among them, and the butterfly nets renamed insect nets). The gateway, seasonal archives and tradeability data are in
[revision-243.md](revision-243.md); this is what steps 3 to 10 found.

### Cache formats and scripts

| Change | Symptom | Fix |
|---|---|---|
| No new config opcode (`cache-config-decode` passes); 17,005 NPCs, 35,077 items, 63,942 locs | — | — |
| Script strings carry `<int…>`, `<long…>`, `<bool…>` and `<cond,…>` templates | Tags drawn as text | `rs/font/*TextTemplates.ts` |
| `mobile_keyboardshowstring` (6522) takes a second int, `mobile_keyboardshow` (6520) one | `cs2-script-sweep` fails, but only against regenerated signatures: with revision 242's it passed | `ClientOps`; regenerate `CommandSignatures` before the sweep (step 6) |
| New commands: `cc_/if_settexttruncate`, `cc_/if_gettexttruncated` (1153/1154, 2153/2154), `minimenu_swaps_*` (7472–7474), `string_isempty` (4128), `long_pow`/`long_invpow` (4064/4065). No script uses them yet | — | `UnsupportedOps`, `StringOps`. The two long powers have no handler: `cs2-opcode-coverage` fails when a script first uses one, and the semantics should be taken from that use |
| The gameval index names 156 DB tables, not 271: 115 tables the client does not read (`events`, `woodcutting_resource`, the `sailing_*`, `drakan_*` and `tfa_*` server tables, ...) lost their names and column names. Their rows are still there | `getDbTableId`/`getDbColumn` return null for them; `compare:cache` lists each as "table gone" | None needed: no code reads one of them, by name or by number. A new reader has to use numeric ids and cannot be audited by `compare:cache` |
| `cs2-sweep --compare`: scripts 8705 and 8905 (the charting log) pass the sweep's 100,000-instruction limit on dummy arguments | — | none: the client's limit is 500,000 and `interface-sweep --compare` reports nothing new |

### Names, tables and interfaces

| Change | Symptom | Fix |
|---|---|---|
| `misc_both_manage` (391) was rebuilt as a script-drawn interface: 164 components moved, 102 gone, and the Help option sits on `help_button` (31), not on its question mark | Every Add/Remove, choice, Deposit and Withdraw reached the wrong handler or none (herbs Add ran wood Remove); the coffer text went to the farm's Remove button. Its tests clicked the plugin's own constants and passed | `Interface.ManagingMiscellania.js` resolves every component by gameval name; the test clicks the cache's components. The varbits and varps it draws from are unchanged |
| Odd Old Man 1259 and Keith 8596 lost their names: multinpcs on varbits 16877 and 16861, showing 16895 and 16886 at 0 | Dialogue still plays (the index falls back to the spawned parent), but Rag and Bone Man I could not be started: its hooks compared `event.npcId` with 1259 | `RagAndBoneManI/II` and `BoneVoyage` accept both ids |
| The retired tutor ids are reused: 3217/3218/3221 Farmer Bea, 3220 Bee dealer, 3222–3227, 5523 and 8665 wasps and buzzards; 3216, 3219 and 16475–16478 are multinpcs onto them | `NpcIdentifiers` dropped the tutor names, so `Tutors.plugin.js` read `undefined` (a `.js` file: no compile error) | the three retired ids it still names are local constants. None of these ids is spawned. `npc-dialogue-index.json` still lists the tutors' transcripts under them until osrsreboxed-db regenerates it |
| Items: "Butterfly net" → "Insect net" (10010, noted 10011, 15420), "Magic butterfly net" → "Magic insect net" (11259, 15658); the 35 "Bone in vinegar" items each have their bone's name ("Goblin skull in vinegar"); Halloween's Candy onion, Sugar, Molten sugar and Old onion (34732–34739) are "Null" | "Check totals" did nothing; both nets lost their `item-gameplay.json` rows (weapon interface, Hunter requirement, equip sound); the magic net was kept on an unsafe death | constants renamed; `Hunter.plugin.js` hooks, 38 `item-gameplay.json` names, `never-kept-on-death.json`, `entrana-items.json`. Game messages still say "butterfly net": no capture of the new lines yet |
| Loc 62697/62698 "Zarosian Censer" → "Ancient Censer" | Interact on that censer in the Ocellus room did nothing | `Ocellus.FracturedArchive.js` |
| Native Halloween NPCs 16777–16803 (Trick or treaters) are Fremennik NPCs and skeletons | — | none: nothing spawned or hooked them |
| Ram skull helm and Bonesack: Drop → Destroy | — | none (options come from the cache) |
| Five new quests in the quest table: A New Leaf, Rag and Bone Man III, A Shell of a Friend, The Birds and the Wasps, The Graveyard (11 quest points) | The Birds and the Wasps is implemented; the other four are not, so the quest cape (every cache main quest) cannot be bought until they are | — |
| `poh_options` (370) `doors_closed`/`icon_doors_closed` swapped 14/15; `fossil_driftnet` (607) `confirm_bank` 13 → 14, `cancel` 14 → 15; `tutorial_displayname` (558) −1; `displayname` (589) is gone (589 is `rag3_boss_overlay`); `quest_rating` (983) `close` 11 → 14 | — | none: House Options treats 14 and 15 alike, and nothing opened the others then (quests open 983 since December, with the new number) |
| Three new weapons (Painted shortsword, Painted shortbow, Sedridor's staff), two new Eat items: Communication cabbage (an A New Leaf quest item) and Guthixian root (The Fractured Archive's practice-mode consumable: one per room entered, 20 Hitpoints and potion effects) | `weapon-data` and `food-effects` tests | `sync:weapon-types`; the two listed as not food. Gap: practice mode exists here but hands out no Guthixian root, and its Eat does nothing |
| Map edits | Shortest Path routes on old collision | `node scripts/export-collision-map.cjs` |

Unchanged, checked: `dump:ca-bosses` (92 monsters, same keys), `dump:construction` (no row gone,
nothing new), `dump:item-combat-styles` (only the cache name), every varp and varbit the code
uses, and the columns of every table that kept its name.

Not done: `npc-captured-chatter`, `npc-captured-animations` and `npc-captured-death-ticks` were
not regenerated from the rsprox index (step 8).

## Weekly builds within a revision

Jagex ships content in weekly cache builds without a new revision. OpenRS2 lists each one
(`osrs-241_2026-10-20`); the same playbook applies, and usually only steps 3, 4 and 8 find
anything. Saved player data keyed by a cache position (an enum key, a list index) rather than an
id moves with it: look for such keys in persisted attributes.

`osrs-241_2026-09-30` → `osrs-241_2026-10-20` (Raids 4, The Fractured Archive):

| Change | Effect on the old code | Fix |
|---|---|---|
| Item opcode 161 (`keeponlyduringseqs`: a u16 count of u16 sequence ids) now used, by 4 new items; the server also read opcode 99 (`recolall`) as one byte instead of two | `ObjType: Opcode 161 not implemented` | server `ObjType` (the client already had both) |
| 102 items, 167 NPCs, 329 objects added; nothing renamed or removed | — | identifiers regenerated |
| `combat_interface` (593): `special_attack` 39 → 41, `switch_button` 46 → 48 | The special attack and sailing "View" clicks go unhandled | `NetworkBuilder` named constants, `Sailing.plugin.js` |
| `hpbar_hud` (303) gained `hp_bar_extra` at 11 (and a second bar at 22-27): everything from 11 up moves by one | The HUD scripts get the wrong components (bar colours, fades, text) | `BossHud.plugin.js` component lists, Opponent Info's HUD text 20 → 21 |
| `equipment` (84): weight 51 → 50, attack speed 53/54 → 52/53 | Wrong texts on the equipment stats screen | `EquipmentStats.plugin.js` |
| A Combat Achievements monster (The Fractured Archive) inserted at key 26: every later key +1 | Saved kill counts (keyed by monster key) would attach to the next boss; tasks bumped the wrong boss's counter | `dump:ca-bosses`; kill counts now saved by monster name, old numeric saves read through `data/legacy-monster-keys.json` (the 2026-09-30 keys) |
| Client script strings carry text templates: `<str_name=value>` defines a value, `<str_name>` draws it (2 scripts on 2026-09-30, 14 now: quest names in "Requires", "Quest:", the quest list and journal, region unlocks, Slayer unblock, Gauntlet shards) | The names were dropped (bitmap font) or the tags drawn as text (widget renderer) | `rs/font/textTemplates.ts`, resolved where text is drawn, measured or wrapped |
| The login art (binary index: `titlewide.png`/`.jpg`, 545x671, and `title.jpg`, 383x503, each the left half) is the Raids 4 art | The login screen kept showing the bundled classic archway (`public/images/loading-bg.jpg`, the old `titlewide` art), which never came from the cache | the client builds the background from `titlewide` (else `title.jpg`) and its mirror, 1089x671; the classic 765x503 scene is its top middle (162 columns in) |
| Graphics defaults opcode 3 (three five-colour flame palettes) turned green; the client skipped it and drew hardcoded red flames | Red login flames on the green Raids 4 art | `GraphicsDefaults.flamePalettes`, `LoginScreenAnimation` builds its palettes from them (the classic colours give the old palettes exactly) |
| Six new weapons, one new Eat item (Leftovers) | `weapon-data` and `food-effects` tests | `sync:weapon-types` (the Wiki gives Obligator and Zorya's tome "Unarmed" for now); Leftovers listed as raid food |

`compare:cache` reported only the Opponent Info literal; the rest were found by searching for the
group ids (see step 4).

## Bugs the tools found that predate 241

Found by the stack and interface checks, present on 237 too:

- Misnumbered commands: component finds 202–207 (`cc_find_parent` was at 202, entity overlays ran
  it and broke the stack), `if_query_next` returned nothing, input-field setters 1133–1146,
  settings and notification commands 3120–3173, sidebar 6231/6232, `loc_name` 6800, world list.
- `enum` pushed by the enum's declared type instead of the requested one (type arguments were
  also labelled the wrong way round); `enum_getinputs` (8020) returned outputs and always threw;
  `array_randomise` (8001) sorted instead of shuffling (now `java.util.Random`, the order is our
  best guess); `oc_find` ignored its boolean; `array_push` (8024) was treated as an insert.
- Unset varc ints read 0; the OSRS client reads -1 (bank tags test `!= -1`, so every tag showed
  item 0 "Dwarf remains").

Not from the cache: public chat went to friends chat (`FriendsList.plugin.js` claimed every social
packet), and the GE's Collect and Abort buttons were never wired (465:6 and 465:23, children
created by scripts 793 and 819).

## Known gaps

- `<switch,pronoun,"he","she","they">` in script strings (scripts 5077/5078, with `text_pronoun`) is not
  resolved: it needs the player's pronoun setting.

- Input fields (component type 16) are not drawn or edited; their setters only store values.
- GE: Modify offer and Repeat offer are not implemented.
- `chat_gethistory_*` (5003/5004) push eight values, more than the signature lists (the cache
  scripts read eight); `worldmap_getsourcecoord` (6618) is unused and its second output unknown.
- The script sweep's "new since" list needs reading; the interface sweep cannot reach code that
  only runs with server state (the bank crash needed tags that exist).
- REBUILD_NORMAL, REBUILD_REGION and world-entity packets still carry a key per region. The client
  decodes them but uses its own `keys.json`, and the server looks them up by region id while the
  keys are stored by archive id, so they are zeros. Dropping them changes the packet format, so
  they stay for now. XTEA decryption also stays for caches older than 241.
