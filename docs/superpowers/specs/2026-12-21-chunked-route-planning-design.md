# Chunked route planning (player SDK travel)

## Why

Bots walk long routes with `walkTo`, which plans the whole way in one A* search over every
floor (`TravelRoutes.AgentMcp.js` `searchTravel`, bound 600k tiles). Cross-map routes
(Rimmington to Doric's house, Doric's house to Lumbridge Castle's first floor) come close to
that bound: one took 5.5 s spread over ticks. Live on 2026-12-21, 50 quest bots failed 2,160 of
2,669 Sheep Shearer steps with "No route" while the routes existed. The search cost grows with
the area it floods, not with the length of the route, and every bot pays it again.

Goal: plan a long route as a chain of small searches, so a route's cost grows with its length,
never hits the bound when a way exists, and is shared by every bot.

## Goals

- A route anywhere on the main map that a player can take is found, whatever its length.
- Each planning step is a small search (one or two map areas), so no single search stalls a tick.
- The coarse knowledge of the map is built once and shared by every bot.
- Same answers as today for what callers read: `planTravel` / `actions.planRoute` return
  `{ result: "planned", legs, cost }`, `needs-requirements` or `no-route`; `walkTo` unchanged for scripts.
- Requirements per player (skills, items, quests, varbits) still decide which transports a route may take.

## Non-goals

- No change to what a script may call or see (no new `sdk` read; this is how existing calls work inside).
- Not the shortest possible route: a route within a few percent of the best is fine.
- Instances and private areas (minigames, POH) keep the existing single search.
- No precomputed file in the repo: the coarse map is built from the server's own collision and
  transports at runtime, so it is never out of date with the map.

## Anti-goals

- A route that exists but the coarse map misses (worse than today).
- Startup cost the user notices, or memory that grows without bound.
- A second copy of the collision rules: the coarse map uses the same step rules as `searchTravel`.

## Approaches considered

1. **Plan the next part, walk it, plan again** (partial A* to the explored tile nearest the goal).
   Small change; walks into dead ends (fenced fields, walls with the gate behind) and back again.
2. **Coarse map, then detail (chosen).** Areas of 32×32 tiles per floor, linked where a player can
   cross from one to the next and by transports. Plan the area-to-area route, then the tile route one
   area hop at a time. The standard game pathing design (hierarchical A*); every search is small and
   it does not wander.
3. **Cache routes between hubs** (banks, towns). Fast for repeated trips; only helps where hubs exist.

Chosen by the user: 2. Separate small fix already made (branch `fix/sdk-route-search-limit`): a
search stopped by the planner's own bound is no longer remembered as a no-route for every bot on the tile.

## Design

### The coarse map

- **Area**: a 32×32 tile square on one floor, keyed `(z, x >> 5, y >> 5)`. Built lazily the first
  time a route touches it, cached for the server's life, shared by all players.
- **Entrances** between two neighbouring areas: along their shared edge, each run of tiles a player
  can step across (same straight-step and wall rules as `searchTravel`) becomes one entrance, at the
  run's middle tile; runs longer than 8 tiles get an entrance every 8. A closed door on the edge is an
  entrance with door cost (doors are treated as openable, as `doorAt` does today).
- **Transports** (stairs, ladders, shortcuts, boats, from `transports.json` and the map's doors) are
  edges between the entrance-like nodes at their two ends, carrying the transport, so requirements
  are checked per player when the coarse route is searched.
- **Inside an area**: the walking cost between every pair of its nodes (entrances and transport ends),
  from small searches confined to the area (bound: the area's tiles). Pairs that cannot reach each
  other inside the area have no edge; the coarse search finds the way round through other areas.
- **Underground**: areas on the underground rows are ordinary areas; the heuristic keeps today's fold.

### Planning a route

1. From the player's tile, a small search to the nodes of its own area; the same for the goal into the
   goal's area (with `reach` / `exact` as today).
2. A* over the coarse map from start to goal, using only transports this player may use (with
   `ignoreRequirements` first, as today, to tell `no-route` from `needs-requirements`).
3. Detail: for each coarse hop, a small tile search between its two nodes (confined to the one or two
   areas involved); the hops' tiles and transports are joined into today's `legs`.
4. Start and goal in the same area or adjacent areas: the existing single search, unchanged (it is small).

`planTravel` returns the whole detailed route, as now, so the MCP's `travel_to` and every caller keep
working. `walkTo` does not wait for it: **a walking bot never stands still to plan** (user, 2026-12-21). It
takes the coarse route, plans the first hop, starts walking, and plans each next hop while it walks the one
before (hop searches are box-limited and small, so they run at once, not in the shared planning queue behind
long searches). A hop it reaches before its detail is ready is walked toward its end tile meanwhile.

### Keeping it correct

- A door's state is not in the coarse map (doors count as openable); the detail search and the walk
  open doors as today.
- A collision change in an area (a dynamic loc spawn changing walls) marks that area and its neighbours
  stale; they are rebuilt on next use. If the server has no hook for it, areas are rebuilt after a fixed
  age (to be measured).
- If the coarse search says no-route, the existing full search runs once (with its bound) before
  answering, until tests and a live run show the coarse map never misses; then that fallback goes.
- `no-route` memory as fixed on `fix/sdk-route-search-limit`.

### Where it lives

- `server/plugins/player-sdk/TravelAreas.PlayerSdk.js` (new): the coarse map, pure, given `getFlag`,
  `transportsAt`, `doorAt` (testable on a fake map like `searchTravel`).
- `searchTravel` gains an optional box limit, so area and hop searches stay inside their areas.
- `Travel.PlayerSdk.js` `planning` uses the coarse map for routes beyond one area apart; generator form
  kept, yielding between hops so `actions.planRoute` still spreads work over ticks.

## Testing

- Fake-map unit tests: a fenced field with one gate, a river with one bridge, two floors joined by
  stairs, a transport with an unmet requirement, a goal on a blocked tile with reach.
- Real-map tests through the existing scenario harness, the routes that failed live:
  Rimmington (2969,3239) to Doric (2952,3451); Fred's sheep pen (3197,3273) to the Lumbridge Castle
  wheel (3209,3213,1); Doric's house (2951,3450) to the Duke (3212,3220,1). Each planned, with expansions
  per search far below today's, and cost within 5% of the full search's.
- A comparison script over a few hundred random reachable pairs: coarse vs full search, reporting misses
  (must be 0), cost ratio and time.
- Live: the 50-bot quest run on the dedi; "No route" failures counted from the quest report before and after.

## Left to the builder

- Area size (32) and entrance spacing (8) are starting values; tune from the comparison script.
- Whether area builds run on the travel worker threads (on branches that have them) or the game thread
  spread over ticks.
- How stale areas are detected (a collision change hook if one exists, else an age).
