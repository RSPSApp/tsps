# Addin formats and file types

Reference for the [`tsps-addins`](../SKILL.md) skill.

## File types

What each level means per file type. A dash means the level doesn't apply.

| File type | Where | Add | Extend | Replace | Turn off |
|---|---|---|---|---|---|
| **Code** (`.js`, `.ts`, `.tsx`) | Server and client | New file | Change methods or values | Your file runs instead | Not loaded |
| **JSON data** (shops, drops, spawns) | Server, a few on the client | New file | Add, change or remove rows | Your file instead | Treated as empty |
| **Bot scripts** (`.script.js`) | Server | New script | Change methods or values | Your script instead | Script is gone |
| **Bot plans** (`.json`) | Server | New plan | Change fields | Your plan instead | Plan is gone |
| **Cache rows** (items, NPCs, objects) | Cache | New ID, optionally copied from an existing row | Change fields of an existing ID | – (use extend with `copyFrom`) | Hidden everywhere |
| **Models, animations, graphics, sprites** | Cache, `cache/<kind>` | New file | – | – (add one and point the row to it) | – |
| **Maps** (`.pack`) | Cache, `cache/maps` | New region | – (add objects with spawns) | Whole region | – |
| **Images** (`.png`, `.jpg`, `.svg`, `.ico`) | Server and client | New file | – | Your file instead | – |
| **Fonts** (`.ttf`, `.woff2`) | Mostly client | New file | – | Your file instead | – |
| **Styles** (`.css`) | Mostly client | New file | Your rules load after main's | Your file instead | No styles |
| **Shaders** (`.glsl`) | Client | New file | – | Your file instead | – |
| **Text lists** (`.txt`) | Server | New file | Add or remove lines | Your file instead | Treated as empty |
| **Web pages** (`.html`) | Client and admin panel | New file | – | Your file instead | – |
| **Other files** | Anywhere | New file | – | Your file instead | Not loaded |

- **A file with separate parts** (methods, rows, lines, style rules) can be extended. **A file that is one whole** (image, model, font, shader) can only be replaced.
- **Don't want an image or model?** Turn off whatever uses it.
- **Data tables inside `.js` files** count as code: extend the value.
- **Turning off a client code file** only works when nothing imports a name from it, or when you replace those files too. Otherwise the build stops with an error.
- **Custom sounds and music** aren't supported by main yet.

## Structure

Copy main's folder structure inside the addin. The path is the place in main, the name is the level.

```
<name>/
  addin.json
  addin.lock.json                  written by the tool, don't edit
  README.md
  server/plugins/...               plugins, helpers, own JSON
  server/plugins/bots/bot-scripts/ bot scripts
  server/plugins/bots/plans/       bot plans
  server/data/definitions/...      changes to main's data
  server/src/...                   engine changes
  client/...                       client changes
  cache/                           items.json, npcs.json, objects.json, models/, animations/, sprites/, maps/
  tests/
```

| Level | File name |
|---|---|
| Add | `Name.js`, at a path main doesn't have |
| Extend | `Name.extend.js`, same path as in main |
| Replace | `Name.replace.js`, same path as in main |
| Turn off | path in `turnOff` in `addin.json` |

This works for every extension: `shops.extend.json`, `skills.extend.ts`, `logo.replace.png`. For `Barrows.plugin.js` it is `Barrows.plugin.extend.js`.

## Formats

### `addin.json`

```json
{
  "name": "summoning",
  "version": "1.0.0",
  "description": "The Summoning skill with familiars.",
  "tsps": "",
  "client": "none",
  "needs": { "another-addin": "^1.2.0" },
  "turnOff": ["server/plugins/world/Example.plugin.js"],
  "stacks": ["server/plugins/minigames/Barrows.plugin.js#rollRewards"],
  "ids": { "summoning:skill": "skill" }
}
```

| Field | Meaning |
|---|---|
| `name` | The folder name: lower case letters, digits and `-` |
| `version` | Three numbers |
| `tsps` | The commit of main you started from, for people; `addin.lock.json` is what is checked |
| `client` | `none` (no client files), `optional` (fine without them) or `required` |
| `needs` | Other addins it can't work without, with a version: `1.x`, `^1.2.0`, `>=1.2.0`, `1.2.0` or `*` |
| `turnOff` | Files of main that aren't used |
| `stacks` | Parts that may be extended together with another addin that lists them too |
| `ids` | Names that no file of the addin adds, with their kind: `item`, `npc`, `loc`, `model`, `animation`, `graphic`, `sprite`, `interface`, `skill` or `row` |

Only `name` and `version` are needed.

### Extend code

`Name.extend.js` (or `.ts`, `.tsx`) exports a function that gives the parts you change. The key is the name of the part in main's file, written out:

| Key | Changes |
|---|---|
| `rollRewards` | The function or value with that name in the file, exported or not |
| `"Barrows.open"` | The method or static value `open` of the class `Barrows` |
| `"exports.name"` | A property of `module.exports` (server only) |

```js
module.exports = (main) => ({
  // main.super is main's version; main.X reads anything in main's file.
  rollRewards(run, runeBonus, boost) {
    const rewards = main.super.rollRewards(run, runeBonus, boost);
    rewards.push(new main.Item(995, 1000));
    return rewards;
  },
  // A value that is worked out from main's needs a getter.
  get REWARD_IDS() {
    return [...main.super.REWARD_IDS, 995];
  },
  // A method: call main's version with `this`.
  "Barrows.open"(player) {
    return main.super["Barrows.open"].call(this, player);
  },
});
```

In TypeScript: `export default (main: any) => ({ … })`.

### Replace code

`Name.replace.js` has to export what other files use of main's file. `require("./Name.original")` in it gives main's version.

### IDs in code

```js
const { id, has } = require("tsps-addins");   // client: import { id, has } from "tsps-addins"
const TOKEN = id("barrows-tokens:token");      // the number on this server
if (has("another-addin")) { … }
```

### Extend JSON

```json
{
  "add": [{ "id": "my-addin:shop", "name": "My shop" }],
  "change": { "12": { "name": "Other name", "originalStock": { "add": [{ "id": 385, "amount": 10 }] } } },
  "remove": [13]
}
```

- `add` has the form of main's file: a list, or an object with keys. The key in `change` and `remove` is the row's `id`, `name` or `key`; say `"key": "<field>"` for another field.
- A field you don't name stays. `add`, `change` and `remove` also work inside a field.
- A list without an ID per row: `"change": [{ "where": { "id": 3106, "x": 3222 }, "set": { "face": 2 } }]` and `"remove": [{ "where": { … } }]`. It has to match exactly one row.
- `"<addin>:<thing>"` becomes its number, in every JSON file of an addin.

**Text lists** (`Name.extend.txt`): `+ line` adds a line, `- line` removes one.

### Cache rows: `cache/items.json`, `cache/npcs.json`, `cache/objects.json`

```json
[
  { "add": "summoning:magic_door", "copyFrom": 3, "fields": { "name": "Magic door" } },
  { "extend": 4151, "fields": { "name": "Cursed whip" }, "stats": { "value": 100000 } },
  { "turnOff": 10583 }
]
```

- **`add`** gets a new ID that main's code doesn't know. Link behaviour and drops yourself.
- **`extend`** changes that ID everywhere in the game.
- **`turnOff`** (items and NPCs: never handed out, sold, spawned, used or worn; objects: not there).
- **`copyFrom`** takes another row's data, or the look of another row when you extend; `null` starts from a blank row. **`stats`** (items) are the server's own values, as `itemDef` in [custom content](../../../../docs/custom-content.md).
- **Options** are fields: `actions` for objects and NPCs, `inventoryActions` and `groundActions` for items, five places each. They only decide what players see; what an option does is code.
- **A door is two objects:** a closed one with "Open" and an open one with "Close".
- **Room for new objects is small:** 1,135 for all addins together. Reuse objects where you can.

### Cache assets

| Folder | File | Name in rows and code |
|---|---|---|
| `cache/models/` | `<x>.dat` | `<addin>:models/<x>` |
| `cache/animations/<x>/` | The files of a cache editor export, or those files in one `<x>.json`: `{ "seq.dat": "<base64>", "frames/1-2.dat": "<base64>" }` | `<addin>:animations/<x>` |
| `cache/graphics/<x>/` | The same, and `graphic.json` with `model` and `animation` (a name or an ID) | `<addin>:graphics/<x>` |
| `cache/sprites/` | `<x>.png` | `<addin>:sprites/<x>` |
| `cache/maps/` | `<region>.pack`, or `<region>.replace.pack` for a region that main has | – |

You make the files with the [cache editor](../../../../server/docs/agents/cache-editor.md) and the map editor; copy them out of `server/data` into the addin.

### Numbers

The engine gives each name a fixed number in `addins/installed/ids.json`. Another server has other numbers, so never write one in an addin, never edit that file and never put it in an addin.

### Not possible

An addin can't contain saves, `.env` files, `node_modules`, build output or the server's own settings, and can't change `Server.ts`, `craco.config.js` or a `package.json`. Text in a file of main can't be overwritten while the server runs when an addin changed that file; the write is refused.

## Animations

An animation is a folder `cache/animations/<name>/`, or one file `cache/animations/<name>.json` with the same files as base64: `{ "seq.dat": "…", … }`. Point a row at it by name: `"walkSeqId": "my-addin:animations/walk"`.

| Kind | Files | Moves |
|---|---|---|
| **Frames** (most of OSRS) | `seq.dat`, `frames/<group>-<file>.dat`, `framemap-<id>.dat` | Groups of points: the model's labels |
| **Skeletal** (newer bosses) | `seq.dat`, `keyframes.dat`, `framemap-<id>.dat` with bones | Bones: the model needs weights for them (its skeletal weights) |

- The files are in the cache's own format. `server/data/models/README.md` says how to extract both kinds from the cache.
- A skeletal `seq.dat` needs opcode 13 (any keyframe id; the server gives it one of its own) and opcode 15 (the first and last client cycle, 20 ms each).
- A skeleton of your own is a frame map with an id from 30000 to 65535. Animations that share an id must have the same bytes for it, also in other addins.
- Every file is checked as the client reads it when the server starts, and the error says what is wrong. `tests/custom-skeletal-animations.test.cjs` and its helper show the smallest skeletal animation.
