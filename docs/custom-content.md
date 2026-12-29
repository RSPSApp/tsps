# Custom content

The server can add items, models, NPCs and interfaces that aren't in the OSRS cache. The client
receives them at login in the `GAMEMODE_DATA` packet and resolves them alongside cache data, so
no client changes are needed. [Architecture](ARCHITECTURE.md#custom-content) explains the
pipeline; this page covers custom items and plugin pets.

Other custom definitions:

- Custom locs, NPCs and items made in the cache editor:
  [server/docs/agents/cache-editor.md](https://github.com/RSPSApp/tsps/blob/main/server/docs/agents/cache-editor.md)
- Interfaces that don't exist in the cache:
  [server/docs/agents/interfaces.md](https://github.com/RSPSApp/tsps/blob/main/server/docs/agents/interfaces.md)

## Bundling a plugin's cache assets

Keep the files beside the plugin. This layout and the animation support adapt
[JP-oss23's cache work in #10236](https://github.com/RSPSApp/tsps/pull/10236).

```text
server/plugins/bosses/frost-king/
  FrostKing.plugin.js
  plugin.json
  cache/
    items.json
    npcs.json
    objects.json
    models/key.dat
    sprites/icon.png
    animations/attack/seq.dat
    animations/attack/frames/...
    graphics/trail/spotanim.dat
    graphics/trail/graphic.json
```

Put the IDs of models, sprites, animations and graphics in the plugin's main `plugin.json`.
Use paths relative to `cache/`, without file extensions. An animation or graphic folder has one
ID for the whole folder. Include only the assets you ship.

```json
{
  "format": 1,
  "id": "frost-king",
  "name": "FrostKing",
  "version": "1.0.0",
  "description": "Adds the Frost King encounter.",
  "cacheIds": {
    "models/key": 5000000,
    "sprites/icon": 2500000,
    "animations/attack": 60000,
    "graphics/trail": 60000
  }
}
```

The server reads this directory at startup. The current Plugin Hub ZIP accepts only the
manifest and JavaScript entry, so install the full directory when shipping asset files.
An enabled plugin opts in through the existing event hooks.

```js
let keyId;
function collect({ bundles }) {
  bundles.push({ namespace: "frost-king", directory: __dirname });
}
function ready({ idOf }) {
  keyId = idOf("frost-king:key");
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

Use the ID in gameplay handlers after startup. Leave handlers inactive when their IDs are
unavailable. The server logs a rejected bundle and continues with the others. The ready event
exposes only successfully registered names and an unknown lookup throws.

For example, `cache/items.json` can add an item with its own model.

```json
[
  {
    "id": 55000,
    "add": "frost-king:key",
    "copyFrom": 983,
    "fields": { "name": "Frost key", "model": "frost-king:models/key" }
  }
]
```

- Use the same array format for NPCs and objects. Optional `copyFrom` is a base cache ID.
  The [cache editor field table](https://github.com/RSPSApp/tsps/blob/main/server/plugins/tools/cache-editor/Fields.CacheEditor.js)
  lists supported fields. Only additions are allowed.
- Use a unique lowercase namespace with letters, digits and hyphens. File names become
  `namespace:folder/name` without the extension. Reference fields accept numbers or names
  from the same bundle. Use `idOf("frost-king:sprites/icon")` for the icon.
- Use cache-format models and PNGs up to 512 × 512. For animations use the
  [editor export format](https://github.com/RSPSApp/tsps/blob/main/server/docs/agents/cache-editor.md), including any custom
  `framemap-<id>.dat`. Skeletal sequences use `keyframes.dat` in place of `frames/`.
  A graphic can link its own model and animation through `graphic.json`, e.g.
  `{"model":"frost-king:models/key","animation":"frost-king:animations/attack"}`.
- Restart the server after changes. The browser receives definitions, models, animations and
  graphics at login. It requests sprites when first displayed. No plugin code is sent.

### Choosing fixed IDs

Every row in `items.json`, `npcs.json` and `objects.json` requires an integer `id`. The server
uses your declared numbers exactly. **Never change or reuse an item ID once players may have
the item.** Player saves store the number, so reusing it can turn an existing item into a different one.

| Kind | Inclusive ID range |
| --- | --- |
| Item | 55000–65022 |
| NPC | 55000–65534 |
| Object | 64400–65534 |
| Model | 5000000–5999999 |
| Sprite | 2500000–2599999 |
| Animation | 60000–65534 |
| Graphic | 60000–65534 |

IDs are unique within each kind. An animation and a graphic can both use 60000. The base
cache, editor content and existing custom items take priority. The server checks bundles in
ascending namespace order. The first valid bundle keeps the ID. A clash rejects the entire
later bundle and logs both owners, the kind and the number. Other plugins continue loading.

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
