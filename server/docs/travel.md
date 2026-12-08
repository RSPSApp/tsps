# Travel service

`plugins/world/Travel.plugin.js` takes a driven player anywhere on the main map the way a
player would go: walking, and through doors, stairs, shortcuts and boats, one ordinary click per
obstacle. The agent MCP's `travel_to` uses it, and so can any plugin that drives a player.

## Going somewhere

```js
const request = {
  player,
  goal: { x, y, z },
  send: (player, packet) => api.core.dispatchClientMessages(player, [packet]),
};
api.emitCustomEvent("travel:go", request);
if (!request.done) return;               // the Travel plugin is disabled
const report = await request.done;       // { result, x, y, z, legs, ... }
```

- `send` receives every click of the trip (`move`, `object_option`, `npc_option`) and injects
  it. The caller injects, so it can tell the trip's clicks from the player's own: the packet
  object given to `send` is the one `player:world-input` later carries.
- `request.cancelled = true` ends the trip at its next tick with result `cancelled`.
- Options: `exact` (stand on the tile, not beside it), `run`, `budgetTicks`, `retryFailed`,
  `avoid(x, y, z)` (tiles the route keeps off, such as the Wilderness) and `allow(transport)`
  (false leaves a door, boat or shortcut out; `transport.menu` is its menu text).
- Results: `arrived`, `cancelled`, `offline`, `no-route`, `needs-requirements` (with what is
  missing), `blocked` (with the reason), `dialogue` / `interface` (something opened on the way),
  `in-progress` (the tick budget ran out; call again to carry on).
- `request.host` overrides how the trip sees the player (`waitingOn`, `nearby`, `activity`,
  `sleepTicks`, ...); the agent MCP passes its own so game messages and animations it tracks
  count.

## Asking how far

```js
const request = { player, from: { x, y, z }, to: { x, y, z } };
api.emitCustomEvent("travel:estimate", request);
const route = await request.done;        // { cost, transports } | null when there is no way
```

`request.cutOff` is set when there is no way there at all (an island whose boat the player can't
use): that answer comes at once, without a route search. `maxTiles` gives up after that many
tiles. A `travel:go` made right after from the same tile follows the estimated route.

```js
const request = { tiles: [{ x, y, z }] };
api.emitCustomEvent("travel:cut-off", request);
const answers = await request.done;      // per tile: true when nobody can walk there (a zoo cage)
```

Both use `travel/Pockets.Travel.js`: closed-off parts of the map, flooded once and kept. The first
question after a start floods the mainland, about a second of planning budget; a plugin
that will ask emits `travel:prepare` `{ at, avoid }` at startup.

## Cost

Route planning is spread over ticks. All travelling players share `Travel:planBudgetMs`
(default 8) of planning per game tick; a plan that needs more carries on next tick. A trip plans
once and replans only when the player is off the planned route.

The route data (`plugins/world/data/transports.json`) is imported by
`scripts/import-shortest-path.cjs`.
