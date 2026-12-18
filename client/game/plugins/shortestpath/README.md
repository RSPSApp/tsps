# Shortest Path

A port of [Skretzo's Shortest Path](https://github.com/Skretzo/shortest-path). The code is ported
from commit `142e73e2` (2026-10-20, before v1.22.2). The transport data (`item-variations.tsv` and
`transports/*.tsv` in `client/game/plugins/shortestpath/assets/`) is v1.23.1 (commit `0effba9d`), byte for byte;
`client/tests/shortest-path-transports.test.ts` checks each file's git blob id. It finds the quickest route to a tile, walking and using the transports and teleports
the account can use, and draws it on the scene tiles, the minimap and the world map. It is off by
default, as an unenabled plugin hub plugin is; turn it on in the plugin list.

## Using it

- **Shift + right-click** a tile: **Set Target** sits just under "Walk here", which stays the
  left click. Ctrl + Shift leaves the menu alone, so the dev teleport still works.
- **Right-click the world map** anywhere: **Set Target**.
- Once a path is shown, both menus also offer **Set Target 2** (another target; the search ends at
  whichever is cheapest), **Set Start** (route from that tile instead of the player), and
  **Clear Path** (on the world map, or on a tile of the path). The world map orb's menu has
  **Clear Path** too.
- The path is recalculated when you stray more than `recalculateDistance` tiles from it (or
  cleared, with `cancelInstead`), and ends when you are within `finishDistance` of the target.
- It waits while you are animating or busy (a shortcut moves you through tiles the route skips),
  and recalculates from where you stand when you switch spellbook.
- With a bank, deposit box, shop or Grand Exchange window open, the route is planned again on
  the next tick: once when the window opens, and after any change to your inventory, equipment,
  bank or rune pouch while it is open. A teleport item you take out is used straight away.

The path is red when it reaches the target, blue while it is being calculated, and purple when the
finished path falls short of the target (`unreachableTargetDistanceThreshold`). Where the next step
is a transport, its tile names it: "Varrock Teleport", "Climb-up Staircase", a fairy ring's code.

## Other plugins: `PluginMessage`

As upstream ([Cross-plugin communication](https://github.com/Skretzo/shortest-path/blob/v1.23.1/docs/Cross-plugin-communication.md)),
namespace `shortestpath`:

```ts
eventBus.post(new PluginMessage("shortestpath", "path", { start, target }));
eventBus.post(new PluginMessage("shortestpath", "clear", {}));
```

- `path`: `target` is a WorldPoint (`{ x, y, plane }`), a packed point, `{ point }`, or an array or
  Set of them. `start` defaults to the player. No `target` while a path is shown recalculates it
  from `start`. A malformed target is logged and ignored. `config` overrides settings by key until
  `clear`.
- `clear`: removes the path and the overrides.

`PluginMessage` gained RuneLite's `(namespace, name, data)` constructor for this, with `namespace`
and `name` fields. Server plugin messages keep the `(channel, data)` form, with an empty name.

## The collision map

`client/game/plugins/shortestpath/assets/collision-map.zip` is made from this server's own cache, not taken from
upstream, so routes follow the walls the server moves players through. It is generated output:
never edit it, rerun the exporter after a cache update or a `data/regions` replacement.

```bash
cd server && yarn build && node scripts/export-collision-map.cjs
```

[`server/scripts/export-collision-map.cjs`](../../../../server/scripts/export-collision-map.cjs)
boots `CachePipeline`, loads every cache region through `RegionManager.loadMapFiles` (so
`data/regions` replacements count), and writes each tile's north and east edges in upstream's format
from `Region.clips`, with `RegionManager.canMove`'s masks. It keeps two of upstream's dumper rules:
doors are passable (a wall loc with actions, except the locked and quest doors upstream excludes),
and a tile with no floor is blocked. The output is deterministic;
`server/tests/export-collision-map.test.cjs` reruns it and checks the committed file is current.
On Lumbridge and Varrock it differs from upstream's own map by a handful of tiles, and the
Lumbridge to Varrock route is identical on both.

## What is ported

| Upstream | Here |
|---|---|
| `Pathfinder` (the default "Legacy" backend, extended with a 2-layer `CARRIED → BANKED` bank-visit state), `NodeGraph`, `IntMinHeap`, `IntDeque`, `VisitedTiles`, `TargetGoals`, `WildernessChecker`, `BankVisitState`, `BankPickupAnalysis`, `BankPickupProjection` | `pathfinder/` |
| `CollisionMap`, `SplitFlagMap` | `pathfinder/CollisionMap.ts`, `SplitFlagMap.ts` |
| `PathfinderConfig` (refresh, transport pricing, avoid wilderness, bank destinations `bank.tsv`) | `PathfinderConfig.ts`, `resources.ts`, the plugin's `buildRequest` |
| The pathfinding thread | a Web Worker (`ShortestPathWorker.ts`) that runs the search in slices and posts the partial path, as upstream's render thread polls it |
| `Transport`, `TransportType` (with v1.23.1's `TELEPORTATION_TABLET`), `TsvParser` and its field parsers, `ResourceLoader.transports`, `ItemVariations`, `destinations/game_features/bank.tsv` | `transport/`, `resources.ts` |
| `Requirements` (types, teleport item mode, carried vs. banked eligibility, bank destination requirements, respawn, unlocks, skills, quests, varbits, varps), `TransportEligibility`, `TransportItems` (OR groups, staffs, offhands, currency threshold) | `requirement/`, `transport/TransportItems.ts` |
| `PathTileOverlay` (all 6 styles: Tiles, Lines, Arrow line, Turn markers, Tracer, Sprite markers; teleport origin tile pulse, once-per-bank-visit pickup label, transport hints, tile counter, unreachable text, transport and collision map debug views), `PathMinimapOverlay` (with off-minimap directional arrow), `PathMapOverlay` (with `marker.png` target marker and arrow path), `InventoryHighlightOverlay` / `SpellbookHighlightOverlay` (current-edge teleport items, fairy ring staff scan, and spellbook spells), `BankItemHighlightOverlay` (highlights items to withdraw in the open bank, clipped to the viewport and gated on `BANK_CURRENTTAB <= 9`) | `ShortestPathOverlays.ts`, `overlay/TeleportHighlightOverlay.ts`, `overlay/BankItemHighlightOverlay.ts` |
| `MenuVerbs`, `PluginMessageHandler` (`path`, `clear`, instance real-tile conversion), `PathScheduler` / `RefreshCoordinator` (restart, set start, off-route recalculation and its animation/busy wait, finish distance, item re-plans at item panels, spellbook restarts) | `ShortestPathPlugin.ts`, `InstanceWorldPoint.ts` |
| `ShortestPathConfig`, and the routing settings upstream shows in its sidebar panel (`ConfigKey`, `config-items.tsv`, `useTeleportationTablets`, `teleportationItemsEnabled`, `Inventory (all) and Bank (perm)`) | `ShortestPathConfig.ts`, same group, keys, names and defaults |
| `RespawnService`, `RespawnPoint`, `respawn-signals.tsv` (the Respawn Point setting, followed from the spawn varbits and the NPCs' confirmation lines, kept per account) | `requirement/RespawnService.ts`, the plugin's `respawnTick` |

Quest states come from the `QUEST_STATUS_GET` clientscript, as RuneLite's `Quest.getState`; levels,
varbits, varps and items from the client's own state. The bank counts once it has been opened.

The settings are shared by every browser tab (RuneLite has one client per profile), so the Respawn
Point is also kept per tab: a tab logged in to another account does not take its point. Mor Ul
Rek's doors open from varbit 5646, as upstream; the server sets it when the fire cape is shown to
the guard or sacrificed to the Inferno.

## Not ported

- **The A\* backend, sailing, target item requirements, and secondary bank-routing settings.** Upstream's A\* (~6.4k LOC) requires an
  offline-generated 2 MB `routing-components.bin` fingerprinted to `collision-map.zip`; our 2-layer
  BFS+heap backend already matches legality and bank-pickup detour routing without extra binary
  assets. Sailing routes need the boat state from the Sailing skill. Plugin-message target
  `requirements` (items needed at the destination itself, not for travel) and upstream's
  `includeBankPath`, `preferredBank`, and `costOtherBank` settings are not ported yet. Note also
  that `BankItemHighlightOverlay` outlines pickup items with a filled+stroked rectangle whenever a
  bank is open (not only when the player's current path step is a bank tile).
- **The sidebar panel, `query`, `getTarget`, `transports` messages, the debug panel, the hotkey.** The routing settings are in the plugin's
  config panel instead. Nothing here uses the other messages yet.
- **POH, jewellery boxes and seasonal (Leagues) transports.** The offline world has no player house
  or Leagues; `teleportation_portals_poh.tsv`, `teleportation_boxes.tsv` and
  `seasonal_transports.tsv` are not bundled.
- **Planted spirit trees** (the Port Sarim, Etceteria, Brimhaven, Hosidius and Farming Guild patch
  trees) are never used: upstream reads which are grown from the farming patches, which isn't
  ported, and treats them as unplanted until it knows. **Collection log unlocks** ("Unlocked" teleport mode) are not read: "Unlocked" behaves
  as "All".
- **Moving the debug views into a separate plugin** (v1.23.1 `f4ff9018`): debug drawing toggles remain in `ShortestPathConfig` for now so local map debugging stays accessible.
- **The rest of `RefreshCoordinator`:** its spirit tree, sailing and POH channels (none of those
  systems are ported), the A\* backend's provisional path, and the post-login and world-hop
  refresh (every search here reads the settings and the player afresh).
- **Spellbook swaps, teleport restrictions, music tracks.** `teleportation_spells_swapped.tsv`,
  `teleportation_spells_home_swapped.tsv` and `teleport_restrictions.tsv` are not bundled, and the
  music track requirement (the Music cape's "Max Music") is not read; the cape itself is still
  required.
- "Max" quest point requirements never pass: the client doesn't know the maximum quest points.

## Transports the offline world may lack

The TSVs are upstream's, unchanged. No server code or data in `server/plugins` names these locs
(by id or by gameval name), so they may do nothing offline and a route through them will not work.
Doors and gates are left out of the check: `Doors.plugin.js` opens them from the cache.

- **Agility shortcuts:** Climb Rope 31849, Climb Wall 39541 and 39542, Jump-over Inconspicuous rocks
  29044, Cross Bridge 57715-57718, open Door 255277.
- **Boats:** the Iceberg and Weiss boats (21176), the Fremennik boat (29917), and the rowboats
  58634-58643.
- **Spirit trees:** spirit tree 37329.
- **Portals:** the Clan Cup portal (27094), Portal 6550, Enter Portal 43841.
- **Other transports:** Floor 18124, 18129-18136 and the Trapdoor tunnel 18083, Tunnel entrance
  23609, Statue 22355, Trapdoor 12762, Ice chunks 29869, Strange passage 28918, Passage 26250,
  Ladder 23586, Climb Wall 39541.

v1.23.1 also adds rows for locs this world's cache doesn't have (ids 63570-63885: the Jump Gaps,
Cross Mast, Dead Fremennik, Cave entrance and exit and Prow crossings around 2720-2805, 3994-4018
and 2719-2723, 10482-10490), so a route through them will not work.
Rows new in v1.23.1 whose locs no server code names: Teleport Return Orb 29712, the Mystical
barriers 34642-34646, Enter Entry 44596, Use Puddle 49478, Enter Passage 49526-49528, Enter Cave
entrance 61191, Enter Portal 61223.

Teleport spells, items and minigame teleports have no loc to check; whether a teleport works
offline is up to the server's own spell and item handling.
