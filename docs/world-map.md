# World map

The world map is interface 595, opened as an overlay from the minimap's world map orb (`orbs:worldmap`, 160:55). The client draws the map itself; the server tells it where the player is through clientscript `worldmap_transmitdata` (1749), which takes three coordinates, -1 for none:

1. the player (varc 188, `worldmap_youarehere`);
2. a clue (varc 1078, `worldmap_clue`): no live capture sends one, and neither does the server;
3. the player's grave (varc 401, `worldmap_gravestone`). See [The grave](#the-grave).

## The player's position

Facts from a live OSRS capture (rsprox) of a player opening the map and running around Lumbridge with it open:

- **On opening**, the server runs 1749 with the player's coordinate, then opens 595 (`if_opensub` on `toplevel_pre_eoc:floater`, 164:18) and sets the events on `worldmap:toggles` (595:21, slots 0-4, OP1).
- **While the map is open**, the server runs 1749 again **every 3 ticks**, counted from the tick the map opened on, **only if the position changed** since the last time it was sent. Opening at tick 15787, the player started running at 15790: nothing was sent at 15790, then 15793, 15796 and 15799 each sent a new position.
- **The position sent** is the player's tile at the start of that tick, one step behind where the same tick's player update moves them.
- **On closing** (`if_closesub` of 595), the updates stop.

## The grave

The map's own clientscripts draw the gravestone marker from the third argument. In the live captures of the map opened with a grave standing ([rsprox.net](https://rsprox.net/database) recordings 1084 and 1104):

- **It is sent every time 1749 is**, on opening and in each position update, and is -1 without a grave. (Both recordings show the opening; the updates are from a capture that is not on rsprox.net.)
- **It is the grave's own tile**, which is not always `gravestone_creation_death_coord`. In 1084 the death was at 3630,9817 and the map got 3658,9815. In 1104 the death was at 1485,9631 on plane 0, and the map got 1440,9626 on plane 1, where the grave NPC is then added.

Not captured: the grave appearing, moving or going while the map is open and the player stands still. The server sends 1749 again at the next 3-tick update.

## Aboard a boat

From a second capture of a player opening the map, boarding a boat, and sailing with the map open. A player aboard stands on the boat's deck, in an instance region, so their own tile would put the marker nowhere on the map:
- **The position sent** is the boat's own tile, its world entity's coordinate (`0_48_46_3_43` for a boat at that tile; the player's deck tile was `1_60_100_36_52`). This applies both when opening the map aboard and in the updates.
- **The same 3-tick rule** holds, counted from when the map opened, and it carries over boarding. A map opened on land at 19961 sent the player's tile at 19964, then the boat's tile at 19967, after boarding.
- **Unlike on land,** the tile sent is the boat's new tile from that same tick. At 20001 the boat moved from `14_54` to `16_55`, and `16_55` was sent.

## Implementation

- `PacketSender.toggleWorldMap` opens and closes the map. Opening sends the position from `worldMapLocation()` (the player's tile, or the boat's `Boat.worldTile()` aboard) through `sendWorldMapPosition`, which remembers the last position sent (`getWorldMapPosition`).
- `sendWorldMapPosition` gets the grave from the `world-map:markers` event, which the Gravestones plugin answers, and remembers it too (`getSentWorldMapGrave`).
- `server/plugins/interface/WorldMapPosition.plugin.js` sends the updates. On each player tick it counts the ticks since the map opened, and every 3 ticks it sends the position if it, or the grave, differs from the last one sent:
  - **On land:** the start-of-tick position.
  - **Aboard:** boats move after the players, so the player is queued and a `BoatManager.onAfterTick` listener sends the boat's tile once it has moved.
- `server/tests/world-map-position.test.cjs` replays both captures' ticks and checks the same sends, and the grave argument.

## Chunk regions

From cache revision 241 a map area that is drawn from chunks (`WorldMapData1`) keeps one
headerless geography file per destination region. Its chunks are written in the composite
map's entry order, which is **not** the chunks' x/y order: the Stronghold of Security's four
floors are listed that way, and reading the file in x/y order puts every chunk's tiles under
the wrong chunk and scrambles the layout. Read the file in the order the area's composite map
lists its chunks.

## Tile loading and recovery

The minimap keeps its last rendered image and icon list when a streamed map update omits the
corresponding minimap data. An explicit empty icon list still clears old icons. The world map
requests visible archive tiles asynchronously, displays `Loading map...` while requests are in
flight, and retries failed or malformed tiles after a short delay. It accepts only RGBA buffers
large enough for their declared dimensions, so incomplete decoded data cannot reach the texture
renderer. Existing cached tiles remain usable while a new tile request fails.
