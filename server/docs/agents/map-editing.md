# Map editing over MCP

The agent MCP can read the object/NPC cache, place and remove things in the live world, and
repaint or re-level terrain — all from tool calls, all persisted, all visible in the `?edit`
map editor. This is how an agent builds a structure (or a city) without a human clicking tiles.

Start with `map_guide` for the map workflow and `map_list_layers` to inspect retained saves.
Everything here is development-only: the tools register on the agent MCP server
(`AGENT_MCP=1`), which already only listens on `127.0.0.1`.

## The mental model

Three separate stores, and it matters which one you are touching:

| What | Where it lives | Who sees it |
| --- | --- | --- |
| Live objects/NPCs | the running world (`ObjectManager`, `World`) | players connected now |
| Persisted spawns | Base files in `data/definitions` plus editor layers | everyone, after a server restart |
| Terrain | Base packs in `data/regions` plus editor layers | players on scene rebuild; editor after sync |

A placement tool does the first two together: it registers the object immediately *and*
writes the updated spawn list in a new map layer. Terrain tools register a region replacement and save the pack in a layer.
World settings, custom ground items, and rollbacks require a restart. Saved region packs can also be loaded by the existing owner reload command.

## Tools

### Objects

| Tool | Purpose |
| --- | --- |
| `search_objects` | Find cache locs by name fragment or id prefix |
| `describe_object` | Footprint, solid, blocks projectiles, options |
| `place_object` | Place one object (live + persisted) |
| `place_objects` | Place a batch in one call, one file write |
| `remove_object` | Remove object(s) on a tile, persisted |
| `clear_area` | Clear a rectangle on all planes: spawn-file objects (+ NPCs); `includeCache` razes cache scenery too, `dryRun` only reports |
| `restore_area` | Undo cache-object removals in a rectangle: drop the markers, put the objects back live |
| `list_placed_objects` | What the spawn file holds, filterable by `source` |

### Building at a higher level

Element-by-element placement is fine for a door and wrong for a city. These tools take a
*shape* or a *preset* and expand it internally:

| Tool | Purpose |
| --- | --- |
| `build_shape` | One material, one shape: `line`, `ring`, `box`, `tower`, `repeated`, `avenue`, `column` |
| `build_preset` | A named structure from `client/game/plugins/editmode/generation/buildings/data/edit-presets.json` |
| `plan_build` | Dry run: counts, bounds, object mix — changes nothing |
| `list_presets` | Presets, their parameters, and the material names |

Shape semantics, so the coordinates are never a guess:

- `line`, `avenue`, `repeated` — `(x, y)` is the start, `(x2, y2)` the end.
- `ring` — `(x, y)` is the centre, plus `radius`, `thickness`, `gapDegrees`, `gapAngle`
  (`gapAngle` 0 = east, 90 = north).
- `box` — `(x, y)` is the low corner plus `width`, `height`, `doorSide`, `doorWidth`.
- `tower` — `(x, y)` low corner plus `width`, `height`; filled footprint.

Presets ship with `house`, `tower`, `gatehouse`, `plaza` and `tiered_city` (the ringed hill
city: four concentric walls, each with an east gate and towers on its east and west sides). Example:

```jsonc
// one call: a 7x7 house shell with a south door
build_preset { "preset": "house", "x": 3090, "y": 3485, "params": { "width": 7, "height": 7 } }

// a whole ringed city, then check it before spending time
plan_build   { "preset": "tiered_city", "x": 3090, "y": 3485 }
build_preset { "preset": "tiered_city", "x": 3090, "y": 3485 }
```

#### Adding a preset or a material

Presets and materials are data, not code — edit `client/game/plugins/editmode/generation/buildings/data/edit-presets.json`. A
material is `{ "name": { "id": <cache id>, "about": "..." } }`; a preset is a list of parts:

```json
"gatehouse": {
  "about": "Gate flanked by battlement piers",
  "params": { "wall": "battlement", "gate": "gate" },
  "parts": [
    { "shape": "column", "material": "$wall", "dx": 0, "dy": -2 },
    { "shape": "column", "material": "$gate", "dx": 0, "dy": 0, "face": 1 }
  ]
}
```

`"$name"` reads a call parameter, `"-$name"` reads it negated. A preset with
`"repeat": { "radius": "$radii" }` runs its parts once per value of that parameter —
that is how `tiered_city` builds four rings. Keep material ids verified (`search_objects` /
`yarn dump:loc`); never hard-code ids in tool code.

### Templates: copying real buildings

The game's own buildings already get corners, door frames, roofs and floors right. Copy one
and paste it anywhere instead of designing from scratch:

| Tool | Purpose |
| --- | --- |
| `find_buildings` | Roofed buildings in an area (up to 256×256), each with a capture rectangle |
| `capture_template` | Save every loc (all planes) and the terrain in a rectangle as a template |
| `list_templates` | Runtime captures in `server/plugins/agent/data/templates/`, merged over bundled editor templates |
| `paste_template` | Place one at a tile, rotated 0/90/180/270; `dryRun` reports first |

```jsonc
find_buildings   { "x1": 3180, "y1": 3380, "x2": 3290, "y2": 3480 }   // Varrock
capture_template { "name": "varrock-house-west", "x1": 3190, "y1": 3400, "x2": 3200, "y2": 3408 }
paste_template   { "name": "varrock-house-west", "x": 3416, "y": 2956, "rotation": 180 }
```

- Capture with the one-tile margin `find_buildings` suggests: walls often sit on the tile
  just outside the roof. A building that shares a wall (with a neighbour, or a city wall)
  loses it in a tight capture and gains that neighbour's piece in a wide one; check the
  paste with a screenshot.
- Rotation turns every loc's position, footprint and facing, and floor overlays with them.
- Interactive locs (doors, ladders, stairs, furniture with options) are skipped by default
  (`interactive: "keep"` keeps them): their handlers belong to the place they came from.
- Terrain: `floors` (default) copies floor overlays and indoor/roof tile flags; `all` also
  underlays and heights, shifted so the template's corner sits at `baseHeight`; `none` skips
  it. The blocked and bridge flags are never copied.
- Templates are one file each, one loc per line. Commit the good ones: they are the catalog.

### Styles and walls in a style

A style is the set of wall pieces one real building uses, by role, so new structures can be
drawn in its look:

| Tool | Purpose |
| --- | --- |
| `capture_style` | Read a building's pieces into `client/game/plugins/editmode/generation/buildings/data/edit-styles.json`: wall, corner, post, diagonal, door, gate, floor (most common wins; `roles` overrides) |
| `list_styles` | Captured styles, with the variants (windows, decorated walls) left to assign by hand |
| `build_wall` | A wall in a style along a path of tile corners: city walls, palisades, enclosures |

```jsonc
// A Falador-stone fort: closed square, a gateway on the south side, 3x3 towers every 6 tiles.
build_wall { "style": "falador-white", "closed": true, "facing": "out",
             "points": [[3400,2992],[3412,2992],[3412,3004],[3400,3004]],
             "gates": [[3406,2992]], "towerEvery": 6, "towerSize": 3 }
```

- Points are tile **corners**: (x, y) is the south-west corner of tile x, y. Straight runs
  become wall pieces on tile edges, 45-degree runs diagonal pieces.
- Many walls have a finished face on one side only. `facing` (`out`/`in`) picks it for a
  closed wall, `side` (`left`/`right` of the walking direction) for an open one. A wall that
  renders black in a screenshot is showing its back: flip it.
- `gates` are corners whose next edge stays open; the style's gate or door hangs there unless
  `gateDoors: false`.

`list_styles` includes regional houses, guild masonry, field fences, arena sandstone and broken
stone. For palettes with compatible straight wall variants, `build_wall` accepts a `seed`
to distribute them along the run.

### Generators

The editor and MCP use the same planners. `list_structure_recipes` lists dimensions, style roles,
entrances and decoration profiles. New recipes use cache locs in `edit-structure-sets.json`;
the original house, farm and graveyard use `edit-sets.json`.

| Tool | Builds |
| --- | --- |
| `build_structure` | Seeded houses, taverns, shops, smithies, banks, chapels, guilds, ruins and towns. Defaults to preview. Set `includePlan: true` to get the locs and terrain edits. |
| `build_house` | Walls on the ring round the inside, a door, window frames, floors and a hip roof; 1-2 storeys |
| `build_graveyard` | A fenced or walled yard with a gate, a path up the middle, rows of gravestones, a tombstone, dead trees |
| `build_farm` | A fenced field of crops (wheat, cabbage, potato) in rows with walkways, a scarecrow and hay |

```jsonc
build_structure { "name": "crossroads-village", "x": 3440, "y": 2978, "seed": 42, "entrance": "east", "flatten": false }
build_house     { "style": "varrock-house", "x": 3440, "y": 2978, "width": 7, "height": 6, "door": "south" }
build_graveyard { "style": "lumbridge-fence", "x": 3440, "y": 2988, "width": 9, "height": 8 }
build_farm      { "style": "lumbridge-fence", "x": 3440, "y": 2999, "width": 9, "height": 6, "crop": "wheat" }
```

- Set `interior` and `exterior` to override the profile or choose `empty` and `bare` for a shell.
  Reuse the same seed and options with `dryRun: false` to apply the previewed layout. `flatten`
  levels the footprint before placing buildings. Use `flatten: false` to plan a layout without an
  existing terrain square.
- `build_house` needs a style with `roof` (capture it round a real roofed building); its (x, y)
  is the footprint's low corner, walls included. The roof is Varrock's hip roof rule: eaves,
  then a ring of slopes per plane, flat tops where it runs out. Floors get the indoor flag, so
  the roof hides when a player walks in. The door is the style's own and opens.
  Storeys and roof rings get their plane gaps from the wall's and roof's sizes, so storeys stand
  on the walls and the roof sits on them; outside corners get the style's shape-1 corner piece.
- **Furnished, with a ladder that climbs.** `furnish` (default on) keeps a corridor from the door
  straight across, puts a ladder at its far end (two storeys: `ladderUp` below, `ladderDown`
  above on the same tile; the generic climb handler pairs them), and sets `house.ground`,
  `house.upstairs` or `house.single` from `edit-sets.json` along the walls (turned away from
  them, footprint turning too), in corners and in the middle. What does not fit is reported in
  `furnitureSkipped`.
- **Neighbours.** Levelling never blends into tiles on or next to an indoor floor (flag 4), so a
  house built beside another does not tilt its walls.
- The graveyard and farm take (x, y) as the low corner *inside* the fence.
- **Uneven ground.** A wall stands on the ground height at its two end corners, so on small
  hills a building's walls come out at different heights. `build_house` and `paste_template`
  level the footprint first by default (`flatten`): the median height over the footprint and
  the corners its north and east walls stand on, with two rings round it blended back into the
  ground. The result reports the level, the tiles changed and the spread; a spread over 16 adds
  a "steep ground" note (that is a terrace cut into a hillside). Graveyards and farms leave the
  ground alone unless `flatten: true`: fences follow the land in the game too.

### Loc sizes

`plugins/agent/data/loc-sizes.json` holds every loc's model size per shape: width, depth,
height and top (how high it reaches), in model units, 128 to a tile, after the loc's resize.
It is generated from the cache; regenerate it after a cache update:

```bash
cd client && npx tsx scripts/cache/dump-loc-sizes.ts
```

| Tool | Purpose |
| --- | --- |
| `find_similar_locs` | Locs of the same shape within `tolerance` of a loc's size in every dimension, closest first: stand-ins that keep a building's proportions |
| `describe_object` | Now also reports `sizes` per shape |
| `capture_style` | Returns `wallSize` and `sizeWarnings` when a corner, post, diagonal, door or gate is far taller or shorter than the wall |

Size narrows the candidates; it says nothing about colour or material. Screenshot the pick.

### Clearing a site

`clear_area` removes what the spawn file placed and leaves the cache map's own scenery
(fences, ground decoration, unnamed walls `observe` does not list) standing. Pass
`includeCache: true` to raze those too; that persists a removal marker per object, which
`restore_area` undoes for a rectangle. Run it with `dryRun: true` first to see the counts.
It also drops spawn-file placements in the rectangle that no longer stand live.

A tile holds one object per type, so a placement replaces whatever stood in that slot. The
build tools collapse parts that land on the same tile and type (the later one wins, as it does
live) and report `overlapped`; a placement that replaces an earlier one drops its entry and
reports `replaced`, so the file only holds what stands.

### NPCs

`search_npcs`, `describe_npc`, `spawn_npc`, `remove_npc`, `list_spawned_npcs` — same pattern
as objects, persisted to `npc-spawns.json` with `level` (plane) and `wanderRadius`.
`remove_npc` takes the spawn tile from `list_spawned_npcs` and finds the NPC wherever it has
wandered.

### Terrain

| Tool | Purpose |
| --- | --- |
| `describe_tile` | Overlay, underlay, height and flag for one tile |
| `paint_ground` | Overlay (paths/floors) and/or underlay over a rectangle |
| `set_height` | Raise/lower/flatten heights, one plane or all |
| `clear_terrain` | Restore a rectangle to the cache's own terrain |
| `list_region_packs` | Regions with active replacements; `matchesCache` marks one cleared back to the cache |

Terrain painting, height, clearing and walkability accept `dryRun: true` to report
affected squares and candidate terrain sizes. Applying the edit saves all affected
squares in one layer. If a region has newer saved bytes, load that saved map or
restart before editing it. An overlay or underlay of 0 erases it on the selected plane.

A region cleared back to the cache's own bytes (and holding no replaced objects) has its file
deleted, so it no longer loads as a replacement after a restart. It stays registered for the
rest of the session, so clients still holding the edited terrain get the cache's on their next
scene rebuild.

Ground paint and sculpting change the rendered terrain. To change walkability, use
`set_walkability` to set or clear the blocking flag, then `reload_saved_region` to rebuild
server clipping from that pack. Walls and other objects still contribute their own clipping.

## The 65 KB packet budget

This is the constraint that shapes larger builds, so it is worth understanding.

A region replacement is not a delta — the server sends the whole encoded 64×64×4-plane
terrain blob in one `REGION_REPLACEMENT` packet, and the client stores it wholesale. Short
packets are limited to `MapRegionReplacementManager.MAX_PACKET_PAYLOAD = 0xfffd` (65,533
bytes).

A payload that does not fit raw is deflated: the server sends `REGION_REPLACEMENT_COMPRESSED`
(region id, the reload flag, the raw terrain and object lengths, then the deflated sections)
and the client inflates it back into the same terrain blob and object archive. That is not an
edge case, it is the normal path for dense regions: Falador's 12084 is 69,253 bytes of terrain
plus 12,989 of objects (82,249 raw, about 13,400 deflated), and Lumbridge (12850) is 60,239 +
11,157 (about 13,400 deflated). Every terrain result reports `terrainBytes` per region; read it
after the first small edit, but the compression is what makes city-sized edits possible at all.

Cost per edited tile, on top of the cache's own encoding:

| Edit | Approx. cost |
| --- | --- |
| height | 3 bytes |
| overlay | 4 bytes |
| underlay | 4 bytes |

What still matters:

1. **Persist like the editor.** The server applies packs from `data/map-edits/<save>/regions`
   over the base packs. One terrain tool call saves all touched regions in one layer.
   A pack contains the header, object archive, and terrain archive. `/regions/<id>.pack` serves
   the active replacement.
2. **Stream terrain-only when the cache objects are the problem.** If the compressed
   packet still exceeds the limit, clients can keep their own cache objects only when
   those objects match the saved pack. A non-cache object archive must fit alongside
   the terrain. The result's `streamed` value is `pack` or `terrain`.
3. **Clear first** — `clear_terrain` restores the cache encoding, the smallest form, freeing
   everything the previous edits added.
4. **Use more regions** — each region has its own packet. Spreading a city across regions
   keeps each one small.

When the deflated payload cannot fit 65,533 bytes either, the tool fails with
`Region replacement <id> is too large to stream: <n> bytes, <m> compressed, max 65533`; nothing
is half-applied. That needs roughly 65 KB of uncompressible terrain and objects, so normal map
data never reaches it. Removing the cap entirely would need a chunked replacement protocol
(split the terrain stream, reassemble client-side) — not implemented here.

A `.pack` here does **not** bake in objects placed with `place_object`/`build_preset`: those
stay as entries in `object-spawns.json` and are applied on top of the region at runtime. Baking
them would need the client's loc-stream encoder on the server, and would turn mergeable spawn
entries into binary data — deliberately out of scope.

## Persistence format rules

`object-spawns.json` and `npc-spawns.json` are large, hand-maintained files. Writes preserve
them: one compact entry per line, the file's own line endings, untouched entries byte-identical.
Adding one spawn shows a one-line diff, not a 30,000-line reformat. Do not "tidy" these files
from a tool.

MCP object edits write the tracked `data/definitions/object-spawns.json` by default. If a world
already has a layer for that definition, MCP saves a new layer over it. Automatically generated
layers are removed once newer automatic saves cover every entry. Editor saves, ZIP layers and
editor backups remain available.

Object entry: `{ id, position: { x, y, z }, type?, face?, remove?, source? }`.
`remove: true` means "this cache object is gone" and is applied before placements on load.

## Generating landscapes

`list_landscapes` lists the six landforms, five cache-sampled biomes and size
presets. In `generate_landscape`, `x` and `y` are the south-west tile.
Use `squares` for a connected nonrectangular footprint. The generator can infer the bounds.
`extend: true` blends from adjacent terrain. Use `edgeBlend` to set the distance in
tiles, `foliage` for density as a percentage, and `lakes` for extra inland lakes.
Omit both to find empty space automatically.
Give a size preset or dimensions from 6 to 512 tiles per side. Relief defaults
to 100%, native scenery is on, and the seed fixes the shape and scenery layout.

```text
generate_landscape { "x": 4736, "y": 5056, "landform": "island", "biome": "tropical", "size": "massive", "seed": 236 }
```

The default dry run returns a shaded elevation overview, scenery count, region
IDs and occupied squares. Use `previewFormat: "image"` for an inline north-up PNG;
the default JSON pixel format remains available. `find_landscape_site` finds empty
contiguous squares without generating terrain, and `inspect_map_squares` checks the
occupancy of selected squares. Reuse the preview's coordinates or square IDs and
options with `dryRun: false` to write and load the new region packs. Creation requires empty map squares for the entire footprint.
Align the origin to a multiple of 64 to use the fewest squares for large maps.
Open an example at `/?edit=1&at=x,y,plane` or enter its coordinates in the editor.

The editor, MCP, and `::genterrain` use the same terrain planner for the built-in
biomes. The planner uses compatible materials and models from existing
`::dumpterrain` captures. The staff command streams one square of rolling
hills. Use the editor or MCP for shaped shores and saved multi-square maps.
`::genterrain` also supports custom captures by name.

## Save history and editor validation

Connect the server's data folder in Map Files. The layer list shows the files saved
or removed by each layer. Roll back a layer to append a new save with the previous
retained versions of its files, after confirmation. An exact browser backup takes
precedence when available. Automatic layers may have compacted earlier versions.
If newer layers touched the same file or map square, choose a later layer or restore
a backup. Restart
the server and reopen the editor after restoring a layer.

The connected editor checks loaded object and NPC spawns against the selected
folder before writing. A stale file stops the whole save. On FreeToPlay worlds,
zone changes must retain a zone tagged `f2p` covering the existing spawn. Failed
region reloads restore the previous replacement and rebuild its clipping before
reporting the failure.

## Editor integration

Open `/?edit=1`. The editor has one layout: a menu bar, icon tool rail,
resizable right-hand inspector and swatch tabs. Select picks tiles, objects and NPCs;
the selection filter also supports ground-only and whole buildings.

- Select an area and choose **Build here** to prefill its dimensions. **Place on
  area** generates and stamps the design directly into that selection; **Place on
  map** arms a stamp for pointer placement. Structure and landscape generation run
  locally from the editor cache, using the same canonical planners as the MCP tools.
  Templates, imported areas and browser presets use the stamp inspector. Committed
  JSON templates in `client/game/plugins/editmode/generation/templates` are discovered
  automatically when the client builds. In development, the catalog also refreshes
  server captures from `capture_template` whenever the stamp library opens.
  Runtime captures live under `server/plugins/agent/data/templates`; styles captured
  by MCP use `server/plugins/agent/data/edit-styles.json`. These writable overrides
  are separate from bundled defaults and survive server builds. Explicit MCP data
  directory environment overrides keep their existing replacement behavior.
- **Settings → Brush settings** groups Paint, Sculpt and Flags. Flags chooses which
  tile bits **Set flags** or **Clear flags** paints, preserving every unchecked bit.
  The flag icon opens these controls directly. **View** independently toggles
  unwalkable, bridge, roof-removal, lower-level and disabled-render highlights.
  Terrain controls can paint underlays and overlays, sculpt heights and grade ramps.
  Region-edge controls appear after selecting a map square; **Align** edits its edge.
- Switch the **Objects** palette from Single to Scatter to brush scenery onto the
  map. Scatter arms as soon as you choose it. Pick one of the biome sets or a
  search result, adjust radius and density, and click or drag. Escape stops the
  brush and Undo removes a whole stroke.
- To make your own scatter set, use **New set** in the Scatter controls. Name the
  set, click the objects in search results, and save it to your browser profile.
  Search renders model thumbnails as the rows come into view.
- **Settings → Editor settings** controls visible floors and editor render distance.
  **File → Jump to location** accepts coordinates or a region ID, or opens the world
  map to choose a location. Roofs also hide automatically while hovering inside or
  along a building's walls. Spawn configuration belongs to `/host`, not this editor.
- Select an object to move, duplicate, rotate or delete it through the inspector.
  Move and Duplicate preview the new position before a click places it. Ctrl+V
  pastes exported map areas. Objects can be added to reusable object swatches.
- **Tools → Pick source object** shows that object's actions and available game or
  custom destinations. Ordinary ladders use the game's map-derived climb resolver;
  the landing can vary with the approach. **Change destination** keeps the action's
  menu slot; **Add travel action** uses an empty slot. Nearby links hide while editing.
  Choose an arrival tile or object, optionally add a return action, then stage the
  link for the next Save. Object arrivals resolve a clear tile beside the object.
  Multiple destinations open an in-game choice; game requirements remain in force.
  Public travel inspection uses the HTTP/WebRTC content API, including browser hosts,
  and only inspects already-loaded map squares. Unloaded destinations remain unavailable
  until ordinary game activity loads them; editor requests never load server regions.
- **MCP:** `list_map_warps` returns saved links, and `set_map_warp` adds or updates one.
  Use `actionLabel` to name a menu action, `destinations[].beside: { id, at: [x,y,z] }`
  for object arrivals, and `returnFrom: { id, op, from, actionLabel }` to set a return.
  Omit `returnFrom` to keep the existing pair or pass `null` to make the route
  one-way. `remove_map_warp` deletes a link and its paired return.
- Choose a result in **Ground items** to place a stack with a quantity and respawn
  interval. The editor and `set_map_ground_item`, `remove_map_ground_item` and
  `list_map_ground_items` share `data/definitions/ground-items-custom.json`.
- **File → Create new map** opens the world map. Drag across empty map
  squares or use **Add or remove squares** for shapes such as an L. Choose the landform
  and biome, then adjust height variation, foliage and lakes. The camera moves to the
  selected squares for a 3D preview. Reroll in place or choose **Keep this terrain** to
  add the result to the draft. Rivers follow the selected footprint through its shared edges.
- **Expand map portion** uses the same picker, with at least one edge against existing
  terrain. **Match nearby terrain** borrows ground and natural objects along that edge.
  **Edge blend** sets how far the ground and height transition reaches into the new squares.
- **Reroll map draft** reopens the active generated map before saving. Undo can restore
  the previous generated layout or remove the draft. **File → Create map square**
  also offers a single surface, cave or copied square.
- Building stamps level their foundation before placing the building. The
  foundation includes the outer north and east vertices and blends into nearby
  land. The stamp inspector can turn leveling off. **Objects and all terrain**
  keeps the stamp's own height profile.

**Review changes → Save to server** works for edited tiles and new territory.
Choose the server folder or its `data` folder when prompted. Each save adds a
folder under `data/map-edits`. The server uses the latest entry for each map
file, over the existing files and cache. **Export ZIP** packages a layer you
can extract into the same world's `data` folder. Restart that server to apply it.

Use **Load in game** for up to 12 saved map squares while signed in as owner.
The same action can copy the owner command for use in a separate game tab.
Larger saves and definition changes apply on restart. MCP can reload an individual
pack with `reload_saved_region`. You can keep editing after a save. Use **Server
folder & backups** to add a rollback layer, then restart the server and reopen the editor.

The standalone editor (`/?edit`, `/?editor`) is a logged-out scene preview. It pulls server
state on open and on **Refresh world data**:

- `GET /regions` → active replacement ids
- `GET /regions/<id>.pack` or `/regions/<id>.terrain` → terrain bytes
- `GET /api/world/object-spawns` → persisted placements (rendered as spawn edits)
- `GET /api/world/npc-spawns` → persisted NPC spawns (selectable, movable, editable)
- `GET /api/world/npc-spawns-custom` → the editor's existing spawn patch (empty when none)

So an agent build appears in the editor without a login, and the same edits appear in-game to
logged-in players on scene rebuild (walk, teleport, relog).

Save checks the packet the server will actually stream: if a region's terrain and objects cannot
fit 65,533 bytes even deflated, nothing is saved and the regions are named. A normal dense region
(Falador, Lumbridge) compresses far below that limit, so it saves like any other.

## What looks right

Read [map-building-notes.md](map-building-notes.md) before building anything bigger than a test
piece: which objects render well and which don't, how to place walls so they join, how terrain
height reads in game, screenshot workflow, sites and their budgets. Before you report a build
done, add anything it taught you to that file: a build isn't finished until its findings are
written down.

## A worked build

```js
// 1. Site: flatten, then pave a plateau that fits the budget.
clear_area      { x1, y1, x2, y2, dryRun: true }   // see what would go first
clear_area      { x1, y1, x2, y2, includeCache: true } // raze cache scenery too; keeps terrain
clear_terrain   { x1, y1, x2, y2 }                 // back to cache encoding (frees bytes)
paint_ground    { x1, y1, x2, y2, overlay: 1 }     // dirt
set_height      { x1, y1, x2, y2, height: 57 }     // outer terrace
set_height      { x1, y1, x2, y2, height: 59 }     // inner terrace (nested)

// 2. Structure: presets and shapes, not single tiles.
build_preset    { preset: "tiered_city", x: 3090, y: 3485 }
build_shape     { shape: "avenue", material: "brazier", x: 3100, y: 3485, x2: 3120, y2: 3485, offset: 3 }
build_preset    { preset: "house", x: 3104, y: 3498, params: { width: 5, height: 5 } }

// 3. Life.
spawn_npc       { id: 3254, x: 3092, y: 3485, wanderRadius: 3 }
```

## Testing

```bash
node --test server/tests/edit-mcp.test.cjs          # objects
node --test server/tests/edit-world-mcp.test.cjs    # NPCs + terrain
node --test server/tests/edit-build-mcp.test.cjs    # geometry + presets + batches
```

The tests use fake cores and temp files, so they need no server. For a live check, start the
server with `AGENT_MCP=1` and drive the tools over HTTP; `observe` on a logged-in player
confirms a placement reached the world, and `describe_tile` confirms terrain.

## Conventions for new tools

- One file per area (`Edit*.AgentMcp.js`), registered in `AgentMcp.plugin.js`, helpers in
  `EditGeometry`/`EditSpawnStore` rather than copy-pasted.
- Validate in the handler, not only in the zod schema: the schema is not applied when a
  handler is called directly.
- Read paths from `process.env.AGENT_MCP_*` with the server's real path as the default, so
  tests never touch repo data.
- Never write a definition file per item; batch, then write once.
- Report counts and bounds, not thousands of entries.
