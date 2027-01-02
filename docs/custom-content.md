# Custom content

[Build a plugin](https://github.com/RSPSApp/tsps-plugins#readme) covers setup, local previews and publishing.

The server can add items, models, NPCs and interfaces that aren't in the OSRS cache. The client
loads plugin visuals from the Hub and receives definitions and runtime IDs at login.
Client code belongs in the plugin’s optional client component. [Architecture](ARCHITECTURE.md#custom-content) explains
the pipeline; this page covers custom items and pets, and [what a plugin can add beyond the
cache](#skills-quests-and-other-content): skills, quests, crops, orbs and views. What needs its own code in the browser is in a [client plugin](#client-hooks).

Other custom definitions:

- Custom locs, NPCs and items made in the cache editor:
  [server/docs/agents/cache-editor.md](https://github.com/RSPSApp/tsps/blob/main/server/docs/agents/cache-editor.md)
- Interfaces that don't exist in the cache:
  [server/docs/agents/interfaces.md](https://github.com/RSPSApp/tsps/blob/main/server/docs/agents/interfaces.md)

## Bundling a plugin's cache assets

Use a single optional root `cache/` alongside `server/` and `client/`. A cache-only plugin needs neither code directory. The Hub generates its registration entry. This layout and the animation support adapt
[JP-oss23's cache work in #10236](https://github.com/RSPSApp/tsps/pull/10236).

```text
plugins/frost-king/
  plugin.json
  server/FrostKing.plugin.js
  cache/
    items/sword.json
    items/key.json
    npcs/boss.json
    objects/chest.json
    models/sword.dat
    sprites/icon.png
    animations/attack/seq.dat
    animations/attack/frames/...
    graphics/trail/spotanim.dat
    graphics/trail/graphic.json
```

In `plugin.json`, give each asset a local name and a path relative to `cache/`. An animation
or graphic uses a directory. The server prefixes each name with the plugin ID, so two
plugins can both declare a sword. Include only the groups you use.

```json
{
  "id": "frost-king",
  "name": "Frost King",
  "author": "Sasha",
  "category": "Community",
  "version": "1.0.0",
  "description": "Adds the Frost King encounter.",
  "server": { "name": "FrostKing" },
  "cache": {
    "items": { "sword": "items/sword.json", "key": "items/key.json" },
    "npcs": { "boss": "npcs/boss.json" },
    "objects": { "chest": "objects/chest.json" },
    "models": { "sword": "models/sword.dat" },
    "sprites": { "icon": "sprites/icon.png" },
    "animations": { "attack": "animations/attack" },
    "graphics": { "trail": "graphics/trail" }
  }
}
```

For example, `cache/items/sword.json` copies a base item and gives it a new name and model.

```json
{
  "copyFrom": 4151,
  "fields": { "name": "Frost sword", "model": "models:sword" }
}
```

- NPC and object files have the same shape. Optional `copyFrom` is a base cache ID.
  The [cache editor field table](https://github.com/RSPSApp/tsps/blob/main/server/plugins/tools/cache-editor/Fields.CacheEditor.js)
  lists supported fields. Only additions are allowed.
- A reference can use a number, a local group reference like `models:sword` or a qualified
  name like `frost-king:sword` from the same bundle. The field selects the asset kind.
- Use cache-format models and PNGs up to 512 × 512. For animations use the
  [editor export format](https://github.com/RSPSApp/tsps/blob/main/server/docs/agents/cache-editor.md), including any custom
  `framemap-<id>.dat`. Skeletal sequences use `keyframes.dat` in place of `frames/`.
  A graphic can link its own model and animation through `graphic.json`, e.g.
  `{"model":"models:sword","animation":"animations:attack"}`.

An item file can also have `stats`: the server's own numbers for the item (value, weight, bonuses,
equipment slot), in the shape of the server's item definitions. `fields` is what the client is sent.

For skills, quests, shops and interfaces, declare local names in the optional `server.resources` map in
`plugin.json`. A resource-only package can omit both `cache` and the cache directory.

```json
"resources": {
  "frostcraft": "skill",
  "winter-story": "quest",
  "outfitter": "shop",
  "guide": "interface"
}
```

An enabled plugin contributes its directory through the existing hooks. Resolve resource IDs in
`cache:ready` just like asset IDs. For example, use `idOf("frost-king:guide", "interface")` as
the group ID passed to `api.registerCustomInterface`. Numbers can change on restart. Persist stable
keys and resolve the current numbers when the plugin starts.

```js
let bossId;
function collect({ bundles }) {
  bundles.push({ namespace: "frost-king", directory: __dirname });
}
function ready({ idOf }) {
  bossId = idOf("frost-king:boss");
}

module.exports = {
  name: "FrostKing",
  dependsOn: ["PluginCache"],
  register(api) {
    api.onCustomEvent("cache:collect", collect);
    api.onCustomEvent("cache:ready", ready);
  },
};
```

Use qualified names in gameplay handlers after startup. When two kinds share an alias,
pass the kind to a direct lookup, e.g. `idOf("frost-king:sword", "model")`.
An unknown or ambiguous lookup throws.

```js
player.getInventory().addItem("frost-king:sword", 1);
if (player.getInventory().contains("frost-king:key")) {
  player.getInventory().deleteItem("frost-king:key", 1);
  player.performAnimation("frost-king:attack");
  player.performGraphic("frost-king:trail");
}
```

### Keeping saved items stable

**Keep the plugin ID and item alias stable once a player may own the item.** The save
stores `"frost-king:sword"`. You can move the file by updating its path. Reusing the
alias for a different item would change what returning players receive.

At startup the server processes bundles in namespace order and names in alphabetical
order within each kind. It skips numbers used by the base cache, editor, custom items
and previously loaded assets. A rejected bundle publishes nothing and consumes no numbers.
Runtime numbers may change on restart. Use aliases for references in your own saved data.

Ordinary items keep their numeric IDs. Inventory, equipment and bank items from an absent
plugin stay in the player save until the plugin returns. The server tries the original slot
first. If occupied, a bank item goes back into its tab and carried or worn items use a free
inventory slot. If the inventory is full, they stay saved until a later login. Group storage that needs
a missing plugin stays closed until it returns.

### Plugin map patches

Request `content:services` after `cache:ready` and pass the plugin API and one map document.
Keep the JSON beside the server source so the bundler includes it.

```js
const request = {};
api.emitCustomEvent("content:services", request);
request.services.applyMapPatch(api, require("./map.json"));
```

```json
{
  "regions": {
    "12850": {
      "floor": [[3200, 3201, 0, null, null, null, null, 0, null]],
      "remove": [[123, 3200, 3201, 0, 10, 0]],
      "add": [["frost-king:gate", 3200, 3201, 0, 10, 1]]
    }
  },
  "objects": [{ "id": "frost-king:gate", "position": { "x": 3265, "y": 3201, "z": 0 }, "type": 10, "face": 1 }]
}
```

Both sections are optional. Use world coordinates. Each region key is
`(x >> 6) * 256 + (y >> 6)`. Floor rows contain x, y, plane, height, overlay, shape,
rotation, flags and underlay. A null keeps the current value. Object rows contain ID
or alias, x, y, plane, shape and rotation. Set `"new": true` only for absent regions.
Region replacements require revision 209 or later. Saved world packs take precedence.
New squares and whole-region replacements stay exclusive. The loader warns and skips
those occupied squares or incompatible cache bases.

Multiple plugins can patch the same existing square. For example, two plugins can
each include region `12700` in their own map document and call `applyMapPatch` once
after `cache:ready`. Give each plugin only its own changes relative to the original
map. Leave untouched floor values null. Do not call `replaceMapRegionData` for that
square. Restoring a plugin's region with `api.restoreMapRegion(12700)` keeps the
other plugins' edits. The last restore returns the original map.

On each tile and plane, plugins can edit different floor fields or different object
slots (wall, wall decoration, game object, ground decoration). Overlay, shape and
rotation share one field. If two plugins claim the same field or slot, the later
call fails before installing any of its regions. Assign that edit to just one plugin.
A single plugin can remove and replace an object in the same slot.
Use `objects` for scattered additions. They load before world edits so saved removals
still apply. Ordinary object providers keep their usual position after world edits.
Keep NPCs in their own `npc_spawns` definition source. The editor reads that source independently.

Start the local world before opening `?edit`. In `/host`, start the world once after
loading it or changing plugins. The editor uses that session's last startup snapshot.
Search by name and place as usual. Plugin placements keep their alias in the saved
spawn files. Edit terrain in plugin-owned squares in the plugin's map document.

### Upgrading older visual plugins

Before upgrading a world, check installed plugin manifests for `models`, `sprites`,
`animations` or `graphics` inside `cache`. Move the original assets to the plugin's
root `cache/` and declare them in the root manifest as above. Keep IDs and aliases
unchanged. Build a new version with the unified Hub, publish its pack, then replace
the old installation on the updated server before players log in. Restart the world
and use the updated client. Older installers discard pack metadata. Definition-only
ZIPs still work unchanged.

Rebuild and reinstall the ZIP after changes. The Hub publishes a binary pack keyed
by SHA-256. The Hub validates visuals at build time. Only definitions and pack metadata accompany the server code in the ZIP. The selected world's
`/api/login-screen` advertises pack hashes. The browser downloads missing packs from
the Hub in the background, verifies cached and downloaded bytes, and shows progress
if login has to wait. The world supplies authoritative definitions, remapped sequences
and graphic definitions, and byte ranges for models, sprites, frames and frame maps.
No client code is required for an asset-only component. Use `yarn plugin:dev frost-king`
alongside `yarn start` to preview unpublished assets on localhost. Production clients
require a published pack. Cache editor assets and custom-items.json use their existing paths.

Both the ZIP and its combined expanded files must fit within 64 MiB. Missing files,
undeclared files in `cache/`, links and unsafe paths are rejected. Plugins without assets
can omit both the `cache` property and directory and keep their existing two-file ZIP.

## Custom items

Custom items are rows in `server/data/definitions/custom-items.json`, loaded at startup by
`server/plugins/items/ItemDefinitionLoader.plugin.js`. Their ids start at **50000** so they never
collide with cache items.

```json
{
  "id": 50000,
  "baseItemId": 4587,
  "objType": { "name": "Dragonic katana", "examine": "...", "model": 1000000, "maleModel": 1000001 },
  "itemDef": { "tradeable": true },
  "models": { "1000000": "dragonic-katana/drop.dat", "1000001": "dragonic-katana/equip.dat" }
}
```

- `baseItemId` (optional): a cache item the new item copies everything from, on the server and in
  the client.
- `objType`: client-side fields that override the base (name, examine, actions, models, 2D
  sprite zoom and angles, recolours).
- `itemDef`: server-side fields that override the base: `equipmentType`, `weaponInterface`,
  `bonuses`, `requirements`, the flags `doubleHanded`, `stackable`, `tradeable`, `dropable`,
  `sellable`, and numbers such as `value` and the animations.
- `models` (optional): model ids (1000000+) mapped to `.dat` files under `server/data/models/`.
  Every `objType` model field of 1000000 or more must name one of them.
- `specialAttack` (optional): see below.
- `retainWornModelForAnimations` (optional): animation IDs whose poses keep this item's worn
  model instead of the sequence's replacement item. Empty-hand cues still hide the item.
  Creator exports populate this list for authored movements and special attacks. Re-export
  existing gear to add the policy; native weapons and unrelated tool animations are unchanged.
- `visuals` (optional): version 1 item visuals, with compiled surface bindings, particle
  geometry and motion tracks for each custom model. Creator's Visuals tab authors these on
  any gear slot. The client samples them before the player's pose in WebGL and WebGPU.
  Exported packages require `CacheDefinitions.ITEM_VISUALS_VERSION === 1`.

The loader validates each item at registration. Multiple item rows may arrive in batches at
login. Each item must fit in a single 64 KiB game message after compression. The registration
error names an oversized item so you can reduce its imported surface image size or frame count.
On the client,
`CustomItemRegistry` (`client/custom/items/`) holds the rows and `CustomObjTypeLoader` wraps the
cache's `ObjTypeLoader`, so custom items show in inventories, shops and tooltips like any other.

### Special attacks

A custom weapon in `server/data/definitions/custom-items.json` gets a special attack bar in Combat
Options with a `specialAttack` entry on its row (next to `objType` and `itemDef`). Give at least one
of its two fields:

- `from` (optional): another item whose special attack the weapon uses, such as 29000 for the
  Eclipse atlatl's.
- `energy` (optional): the cost in percent, 1 to 100. Without it the weapon costs what its special
  costs (for `from`).

To borrow a special, name it in `from`:

```json
{
  "id": 50002,
  "baseItemId": 29000,
  "objType": { "name": "Sanguine atlatl" },
  "itemDef": { "equipmentType": "WEAPON" },
  "specialAttack": { "from": 29000, "energy": 50 }
}
```

To give the weapon a special of its own, leave out `from` and register the special for the weapon's
id in a plugin, as the files in `server/plugins/combat/specials/` do:

```json
"specialAttack": { "energy": 50 }
```

```js
api.registerCombatSpecial({ id: "sanguine_atlatl", itemIds: [50002], drainAmount: 50, ... });
```

A special registered for the weapon's own id is always the one it uses, even with `from` set. The
`energy` in `custom-items.json` is its cost either way, so the bar and the drain agree.

The client shows the bar because the entry gives the weapon a place in the cache's special weapons
list (enum 906), which the combat tab checks. Without `energy`, `from` must be a cache special
weapon for the bar to show. A borrowed special whose own code checks which weapon is worn, or what
else is worn (the Eclipse atlatl's needs the Eclipse moon set), keeps those checks. The server logs a
warning at startup for a weapon whose bar has no special behind it.

## Adding pets from a plugin

A plugin can add pets of its own to the Pets plugin (the Plugin Hub's Custom Pets does). As the
Pets plugin registers, it emits `pets:extensions` `{ pets, services }`. A listener pushes rows
onto `pets`, each `{ petId, itemId, ... }`: `petId` is the follower's NPC id and `itemId` the item
it's summoned from (Drop). Summoning, Pick-up, banking, following, relogging and ownership then
work as for real pets. Any other fields stay on the row, and the plugin's `pets:interact`
handler gets that row back as `pet`. `services` lends `getOwnedPetItems(player)`,
`holdsPetItem(player, itemId)`, `getPetForItemId(itemId)` and `getPetByNpcId(npcId)`.

Plugin Hub plugins in `plugins/imported/` normally register before Pets, and custom items are
loaded by then. The listener must be registered before Pets emits the event. A dependency that
delays the plugin until after Pets registers will miss it. A follower NPC of a plugin's own is a
custom definition registered under its own source,
`CacheDefinitions.registerCustomDefinitions(rows, "my-plugin")`, which the cache editor's
document doesn't replace. The cache editor rejects saves that claim an id owned by another source.
If a saved row conflicts at startup, the editor logs the conflict, skips that row, and keeps it on disk.
The client receives editor definitions first, then one packet per plugin source. Registration refuses
a source whose compressed definitions exceed the packet limit, leaving the previously registered rows intact.

## Skills, quests and other content

An installed plugin can't `require` server files. These are the ways in, each for any plugin.

| To add | Use |
| --- | --- |
| Map objects and terrain | `api.replaceMapRegionData(region, terrain, objects)`, with object ids from `idOf` |
| What an object does | `api.onObjectInteraction`, `api.onItemOnObject`; `api.onBeforeObjectInteraction` runs before the server's own ladders and doors |
| NPCs, and what they do | `api.spawnNpc`, `api.onNpcInteraction`, `api.onItemOnNpc` |
| A shop | `api.registerDefinitionSource`, then `core.ShopManager.open(player, shopId)` |
| An interface | `api.registerCustomInterface`, [interfaces.md](https://github.com/RSPSApp/tsps/blob/main/server/docs/agents/interfaces.md) |
| A skill | `core.Skill.register(definition)` in `cache:ready` |
| A quest in the quest list | `registerQuest({ ..., list: { rowId, members, difficulty, length } })` of the service `quests`. Resolve `rowId` with `idOf("frost-king:winter-story", "quest")`. The name is new too, and `varpId` has the progress. Free for plugins are 7956 to 7989: the game's own end far below, and TSPS uses 7900 to 7955 and 7990 to 7999 |
| Herbs and potions, crops, box trap creatures, pets | [Services](#services) |
| Something in the client | [Client content](#client-content) |

`Skill.register({ key, name, clientId, ... })` returns the skill, which is `Skill[key]` from then on.
Resolve `clientId` with `idOf("frost-king:frostcraft", "skill")`. Keep the manifest alias stable. Saves use `frost-king:frostcraft` even when the numeric ID changes or the plugin is absent.
Legacy bare keys are preserved without assigning XP to an unknown owner. After verifying ownership, move each old entry under `skills:plugin-skills` to its qualified alias before login, keeping a backup and checking for existing progress. With an `icon` it's in the skills tab, the total level and the Character Summary.
The other fields are optional: `regenerates`, `combat`, `music`, `unlocks`, `cape` and `guide`
([Skill.ts](https://github.com/RSPSApp/tsps/blob/main/server/src/main/typescript/elvarg/game/model/Skill.ts)).

### Services

Register content through the owning plugin’s events in `cache:ready`. Disabled plugins do not
handle their events. A plugin that needs a provider to run should list it in `dependsOn`.

```js
api.emitCustomEvent("pets:register", { pets });
api.emitCustomEvent("hunter:register-creature", { npc, level, xp, loot });
api.emitCustomEvent("herblore:register", { herbs, recipes });
api.emitCustomEvent("farming:register-crop", crop);
```

Use `api.core.DialogueExpression` for dialogue faces. Request specific operations through
`content:services` when a return value is needed.

```js
const request = {};
api.emitCustomEvent("content:services", request);
const tree = request.services.tree(object.getId(), object.getDefinition()?.getName());
```

[ContentServices.plugin.js](https://github.com/RSPSApp/tsps/blob/main/server/plugins/world/ContentServices.plugin.js) lists them all.

### Events that change a rule

A listener sets the answer on the event.

| Event | Answer |
| --- | --- |
| `world:ground-location` `{ mobile, location }` | The tile below a mobile that isn't on the ground. The Wilderness and multicombat areas use it |
| `combat:attack-owned` `{ player, npc, allow, message }` | Whether others may attack an NPC that has an owner, or why they may not |
| `combat:clear-line` `{ attacker, target, clear }` | Nothing stands between these two |
| `skills:roll-boost` `{ player, skill, boost }` | Add hidden levels to a success roll, never to a requirement |
| `player:input` `{ player, packet, handled }` | A click that has been dealt with, such as one on the ground while flying |

Two more calls change how somebody looks: `core.setSeatedPose(player, animation)` for a rider, and
`npc.setTypeCustomisation({ size, like })` for an NPC at another size or with another one's models.

### Client content

The client has the code for a few kinds of additions and shows a plugin's rows of them:

```js
api.onCustomEvent("client-content:collect", ({ rows }) => {
  rows.push({ kind: "sideTab", slot: 8, groups: [guideId], icon: guideSprite });
});
```

| `kind` | What it shows |
| --- | --- |
| `skill`, `combatSkill`, `quest` | Sent for you by `Skill.register` and `registerQuest` |
| `orb` | Each row adds a clickable skill orb beside the minimap. Orbs wrap into a new column at the bottom of the window. |
| `sideTab` | Override the icon at `slot` (0–13) while a listed group is mounted there. The other tabs keep their positions. |

[PluginContent.ts](https://github.com/RSPSApp/tsps/blob/main/client/content/PluginContent.ts) has the fields.
Give every orb a stable namespaced `name` such as `frost-king:energy`. This also keys its saved position.
Use `::` commands for clicks and pairs of label and command for options. Both ends validate the rows.
Invalid rows and duplicate orb names are skipped individually. Draw content-specific item labels with a client plugin overlay.

Widgets of `registerCustomInterface` have three more fields for the client: `hint`, lines in a box at the
mouse, `needs`, what a product takes, and `aimedSprite`, the picture while its button waits for a target.

### Client hooks

Implement custom rendering and controls in a [client plugin](https://github.com/RSPSApp/tsps-plugins).
RuneLite attaches active plugins to [ClientPluginManager](https://github.com/RSPSApp/tsps/blob/main/client/game/plugins/ClientPluginManager.ts).
Declare the optional hooks directly on the plugin. The manager stops calling them when the plugin stops.

```ts
class LookoutPlugin extends Plugin {
    cameraFollowTarget() {
        return this.lookout;
    }

    private lookout?: { x: number; y: number; level: number };
}
```

| Hook | What it provides |
| --- | --- |
| `raisedDecks` | World entities above the ground and their heights |
| `actorTransform` | An actor's model and foot transforms on a deck |
| `seatedPoses` | Seated animations and actions that move the whole body |
| `changeProjectile` | Changes to a projectile before launch |
| `cameraFollowTarget` | A target for the normal camera to follow |
| `remoteView` | The scene and minimap to display |
| `screenButton` | A clickable overlay region |
| `screenButtons()` | The current click targets for overlays that appear or disappear while the plugin is active |
| `widgetHint` | Tooltip lines for a widget |

Return `undefined` to let the next plugin supply a camera target, view or transform.
Projectile changes run in plugin order. Each receives the previous result.

A server plugin talks to its client plugin with `network:plugin-message` and `core.encodePluginMessage`.
When a plugin includes both server and client code, the Hub requires its own client
component by default. The wizard records this as `client.mode` set to `"required"`.
The packager adds the plugin ID to the server ZIP automatically.

For a dependency on a different client plugin, use `server.requiredClientPlugins`
in the root `plugin.json`. For example, a plugin that needs Bank Tags includes
this server section alongside its other manifest fields.

```json
{
  "server": {
    "name": "FrostKing",
    "requiredClientPlugins": ["bank-tags"]
  }
}
```

At startup the server combines requirements from successfully registered plugins with
`clientProfile.required` in `world.json`. Each ID appears once. Disabling the server plugin and
restarting removes its requirements unless another plugin or the world still requests them.
The server leaves `world.json` unchanged. Use Hub IDs only. URLs and file paths are rejected.

The client downloads required plugins after login. Downloads can fail. If gameplay depends on a client plugin, let
it say when it is ready, and refuse with a clear message until then.

A shot says who fires it with `projectile.withSource(npc)`. A player is only named while they sit in a seat
of `core.setSeatedPose`.

### Views

`core.RemoteView` lets a player see a place without being there. Use `api.onCustomEvent("world:collect-lookouts", collectLookouts)` and append active tiles to `event.places` each tick to keep those areas awake. `look(player, at, eyes)` sends the player what is near
`eyes`, with the camera at `at`, until `stopLooking(player)`. A client plugin moves the camera there with the
`cameraFollowTarget` and `remoteView` hooks.

## Ranks and custom crown sprites

`server/data/definitions/ranks.json` defines rank identity, display name, a numeric permission
level, and an optional crown. Restart the server after changing ranks or uploaded sprites.
Keep built-in ranks 0–4; their permission levels remain 0 (player), 1 (moderator),
2 (administrator), 3 (owner), and 4 (developer), with the existing command and gameplay rules.
Other rank IDs are independent of permissions and display order. For example, append:

```json
{ "id": 50, "name": "Supporter", "permissionLevel": 0,
  "crown": { "kind": "sprite", "id": 2000000 } }
```

The rank ID `50` grants ordinary player access. Missing `permissionLevel` means 0;
values outside integer 0–4 are rejected. Removing a custom rank makes affected saves resolve
to Player rather than retaining their previously saved privileges. Existing staff saves without
a rank ID keep their matching built-in rank. Rank definitions are server-controlled configuration;
clients cannot grant themselves ranks or permissions.

To create a crown, enable local cache authoring with `CACHE_EDITOR_ENABLED=1`, open the cache
editor, choose **Sprites**, and upload a PNG. Use the returned sprite ID in the rank's crown.
PNG files are stored once by content hash under `server/data/assets/sprite/`, with metadata in
the existing cache overlay document. Replacement keeps the sprite ID and name. Sprites can be
up to 512×512 pixels and 1 MiB; crowns must be at most 32×32 pixels. A crown can also reference
an existing chat icon using `{ "kind": "mod-icon", "id": 0 }` (silver) or ID 1 (gold).

The local `/host` Players tab lists these ranks, shows each permission level and crown, and
assigns the chosen rank to online or offline characters. The browser game client uses the same
PNG for custom widget sprites through `/api/sprites/<id>` and receives crown pixels at login.
Chat crown frames 128–255 are reserved for up to 128 distinct custom crown assets. The combined
compressed crown dataset must fit one content packet (65,535 bytes); invalid/missing crowns
are reported at plugin registration. A rank crown takes precedence over an Ironman icon.
The hosted rsps.app website has separate UI source; this change updates the local `/host` panel.
