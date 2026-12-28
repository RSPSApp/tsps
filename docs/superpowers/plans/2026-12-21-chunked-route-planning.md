# Chunked Route Planning Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Plan long routes over a shared coarse map of 32×32 areas, then the tiles one area hop at a time, so a route that exists is always found and quickly.

**Architecture:** A pure module (`TravelAreas.PlayerSdk.js`) builds, lazily and once per area, each area's nodes (border entrances, transport ends) and the walking costs between them, from the static map collision; an A* over those nodes finds the area-to-area route; `Travel.planning` then runs one small box-limited `searchTravel` per hop with the player's own collision and joins the hops into today's `legs`. Short trips keep today's single search.

**Tech Stack:** Node.js (CommonJS), `node:test`; TSPS player SDK (`server/plugins/player-sdk`), agent MCP travel (`server/plugins/agent/mcp/TravelRoutes.AgentMcp.js`).

**Spec:** `docs/superpowers/specs/2026-12-21-chunked-route-planning-design.md`

## Global Constraints

- Area: 32×32 tiles on one floor, key `(z, x >> 5, y >> 5)`; entrance every 8 tiles along a run longer than 8, else one at the run's middle.
- Step rules, door cost (`DOOR_COST = 4`), transport cost and the underground fold (`UNDERGROUND_DY = 6400`) are `TravelRoutes.AgentMcp.js`'s, reused, never copied.
- Callers' contract unchanged: `planTravel` / `actions.planRoute` return `{ result: "planned", legs, cost }`, `{ result: "needs-requirements", needs }` or `{ result: "no-route" }` (+ `reason: "search-limit"` from `fix/sdk-route-search-limit`).
- Coarse route cost within 5% of the full search's on the test routes.
- No new `sdk` read, no file of precomputed data in the repo; the coarse map is built from `RegionManager.getMapClipping` at runtime.
- Instances / private areas (`p.getPrivateArea() != null`, palette scenes) use today's single search.
- Tests one file at a time (`node --test tests/<file>`), never the whole suite.

## Review Focus

- A goal on a tile no one can stand on (a banker, a booth) with `reach`: the goal flood must accept any tile within reach. Test in Task 2 (`goal within reach`).
- An area where two parts are cut off from each other inside it (a fenced field whose gate is on another area's border): no intra-area edge between them, route goes round. Test in Task 1 (`split area`).
- A transport whose two ends are in the same area (a stile, a door row from `transports.json`): an intra-area edge, not lost. Test in Task 1 (`transport inside one area`).
- A long walk standing still while it plans (user requirement): Task 4's `starts moving` test.
- The player's own collision differs from the static map (a door shut, a loc the client was sent): a hop's detail search fails → full search from where it is. Test in Task 3 (`hop fails, full search`).
- Start or goal on a floor/underground with no area nodes reachable (a closed room): coarse search finds nothing → full search once before answering. Test in Task 3 (`coarse none, full search`).

---

### Task 1: The coarse area map

**Files:**
- Create: `server/plugins/player-sdk/TravelAreas.PlayerSdk.js`
- Modify: `server/plugins/agent/mcp/TravelRoutes.AgentMcp.js` (export the step rules as `stepsFrom`)
- Test: `server/tests/travel-areas.test.cjs`

**Interfaces:**
- Produces, in `TravelRoutes.AgentMcp.js`: `stepsFrom(x, y, z, { getFlag, transportsAt, doorAt, usable }) -> Array<{ x, y, z, cost, via? }>`, the neighbours `searchTravel` relaxes today (straight, diagonal, closed doors, transports); `searchTravel` calls it, behaviour unchanged.
- Produces, in `TravelAreas.PlayerSdk.js`:
  - `AREA = 32`, `ENTRANCE_SPACING = 8`
  - `areaKey(x, y, z) -> string` (`"z:ax:ay"`)
  - `createAreas({ getFlag, transportsAt, doorAt }) -> areas` with
    - `areas.area(key) -> { key, nodes: Map<tileKey, { x, y, z }>, edges: Map<tileKey, Array<{ to: tileKey, cost, via? }>> }` (built on first call, cached)
    - `areas.flood(from, z, { box, reach?, goal? }) -> Map<tileKey, cost>`: walking costs from a tile to every tile of its area box (and, with `goal`/`reach`, to tiles within reach of it)
    - `areas.size() -> number` (areas built), `areas.clear()`
  - Edges: within an area, node to node by the flood cost (absent when unreachable inside the area); across a border, entrance to its neighbour tile in the next area, cost 1 (or `DOOR_COST` through a closed door); a transport, origin to destination with `via: transport` and `searchTravel`'s cost.

- [ ] **Step 1: Write the failing tests** (`server/tests/travel-areas.test.cjs`, fake maps as in `tests/import-shortest-path.test.cjs`)

```js
test("searchTravel keeps its answers once its steps come from stepsFrom", () => { /* the diagonal-door corridor of import-shortest-path: same steps and cost */ });
test("open ground: one entrance per 8 tiles on each shared border", () => {
  const areas = createAreas({ getFlag: () => 0, transportsAt: () => [], doorAt: () => null });
  const a = areas.area(areaKey(3200, 3200, 0));
  assert.equal([...a.nodes.values()].filter((n) => n.x === 3231).length, 4); // east border, 32 / 8
});
test("split area: a fence across the middle with its gate in another area leaves the two halves unconnected inside", () => { /* no edge between a north and a south node */ });
test("transport inside one area: a stile is an edge between its ends", () => { /* edge with via.menu "Climb-over Stile" */ });
test("stairs join two floors' areas", () => { /* transport from z 0 to z 1: edge across areas */ });
test("an area is built once and shared", () => { areas.area(k); areas.area(k); assert.equal(areas.size(), 1); /* getFlag call count unchanged on the second */ });
```

- [ ] **Step 2: Run to verify they fail**

Run: `cd server && node --test tests/travel-areas.test.cjs`
Expected: FAIL, `Cannot find module '../plugins/player-sdk/TravelAreas.PlayerSdk'` (and `stepsFrom` not exported)

- [ ] **Step 3: Extract `stepsFrom` from `searchTravel`'s loop; implement `TravelAreas.PlayerSdk.js`**

Flood: Dijkstra over `stepsFrom` without transports (`transportsAt: () => []`), confined to the area's box. Entrances: walk each border tile pair (this area's tile, the neighbour's across) with the straight-step rule; group consecutive crossable pairs into runs; nodes at the run middle, or every `ENTRANCE_SPACING` along runs longer than 8. Each area computes its own four borders (a node on each side of a crossing), so building one area never needs another built.

- [ ] **Step 4: Run to verify they pass**

Run: `cd server && node --test tests/travel-areas.test.cjs` then `node --test tests/import-shortest-path.test.cjs`
Expected: PASS both

- [ ] **Step 5: Commit**

```bash
git add server/plugins/player-sdk/TravelAreas.PlayerSdk.js server/plugins/agent/mcp/TravelRoutes.AgentMcp.js server/tests/travel-areas.test.cjs
git commit -m "feat(player-sdk): a coarse map of 32x32 travel areas, built once per area"
```

### Task 2: The coarse route and its detail

**Files:**
- Modify: `server/plugins/player-sdk/TravelAreas.PlayerSdk.js`
- Modify: `server/plugins/agent/mcp/TravelRoutes.AgentMcp.js` (`searchTravel` option `box`)
- Test: `server/tests/travel-areas.test.cjs`

**Interfaces:**
- Consumes: Task 1's `createAreas`, `stepsFrom`.
- Produces:
  - `searchTravel({ ..., box: { minX, minY, maxX, maxY } | undefined })`: steps leaving the box are not taken (transports whose destination leaves it neither).
  - `areas.route(from, to, { goalReach, usable, slice }) -> generator returning { hops: Array<{ from: {x,y,z}, to: {x,y,z}, via? }>, cost } | null`: A* over nodes (start and goal joined by `flood`), heuristic as `searchTravel`'s (with the fold), transports only when `usable(transport)`; yields every `slice` node expansions.

- [ ] **Step 1: Write the failing tests**

```js
test("river with one bridge: the coarse route crosses at the bridge, 3 areas away", () => { /* hops pass the bridge tile; cost within 5% of planTravel's */ });
test("goal within reach: a goal tile no one can stand on is reached from beside it", () => { /* reach 1, goal BLOCKED */ });
test("a transport this player cannot use is not taken; with every transport usable it is", () => { /* usable false → null; true → hops with via */ });
test("searchTravel with a box stays inside it", () => { /* goal outside box → null; inside → found, every step inside */ });
test("maze: the coarse route finds every pair the full search finds", () => {
  // seeded 256x256 maze, 200 random pairs: misses 0, cost ratio <= 1.05
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `cd server && node --test tests/travel-areas.test.cjs`
Expected: FAIL, `areas.route is not a function`

- [ ] **Step 3: Implement `box` in `searchTravel` and `areas.route`**

- [ ] **Step 4: Run to verify they pass**

Run: `cd server && node --test tests/travel-areas.test.cjs` then `node --test tests/import-shortest-path.test.cjs`
Expected: PASS both

- [ ] **Step 5: Commit**

```bash
git add server/plugins/player-sdk/TravelAreas.PlayerSdk.js server/plugins/agent/mcp/TravelRoutes.AgentMcp.js server/tests/travel-areas.test.cjs
git commit -m "feat(player-sdk): coarse route over travel areas, and box-limited searches"
```

### Task 3: Travel.planning uses the areas for long routes

**Files:**
- Modify: `server/plugins/player-sdk/Travel.PlayerSdk.js` (`createTravel`: one shared `createAreas` over `RegionManager.getMapClipping`, the static transport index and a player-independent `doorAt` from base object definitions; `planning` uses it)
- Test: `server/tests/travel-areas.test.cjs` (fake core), `server/tests/player-sdk-plan-route.test.cjs` (real map)

**Interfaces:**
- Consumes: Task 2's `areas.route`, `searchTravel({ box })`.
- Produces: `planning(p, goal, options)` unchanged signature and results. Rule: start and goal more than one area apart (Chebyshev in areas, or different floors) and no private area → `areas.route` with `usable` (first `ignoreRequirements`, as today), then per hop `searchTravel` with the player's `getFlag`, `at`, `doorAt` and `box` = the hop's one or two areas plus 1 tile; joined steps → `toLegs`. A hop that finds nothing, or a coarse route of null → today's full search once from the player's tile.

- [ ] **Step 1: Write the failing tests**

```js
// travel-areas.test.cjs, fake core
test("hop fails, full search: a hop blocked in the player's collision falls back to the full search", () => {});
test("coarse none, full search: start in a closed room the areas cannot leave asks the full search once", () => {});
// player-sdk-plan-route.test.cjs, real map (scenario harness)
test("long routes that failed live plan through the areas, fast", async (t) => {
  // from Rimmington (2969,3239,0) to Doric (2952,3451,0); Fred's pen (3197,3273,0) to the wheel (3209,3213,1);
  // north of Falador (2957,3425,0) to Sedridor (3103,9571,0): each "planned", each under 1000 ms, legs end within reach
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `cd server && node --test tests/travel-areas.test.cjs` then `node --test --test-force-exit tests/player-sdk-plan-route.test.cjs`
Expected: FAIL (fallback tests: full search not called / called twice; real-map: over 1000 ms)

- [ ] **Step 3: Implement in `Travel.PlayerSdk.js`**

- [ ] **Step 4: Run to verify they pass, one file at a time**

Run: `node --test tests/travel-areas.test.cjs`, `node --test --test-force-exit tests/player-sdk-plan-route.test.cjs`, `node --test tests/import-shortest-path.test.cjs`, `node --test tests/travel-skip-plan.test.cjs`, `node --test tests/bot-scripts-sdk-only.test.cjs`, `node scripts/player-sdk-api.cjs` then `node --test tests/player-sdk-api.test.cjs`
Expected: PASS each

- [ ] **Step 5: Commit**

```bash
git add server/plugins/player-sdk/Travel.PlayerSdk.js server/tests/travel-areas.test.cjs server/tests/player-sdk-plan-route.test.cjs server/plugins/player-sdk/API.md server/plugins/player-sdk/llm-tools.json
git commit -m "feat(player-sdk): long routes planned over travel areas, then one small search per hop"
```

### Task 4: walkTo moves while it plans

**Files:**
- Modify: `server/plugins/player-sdk/PlayerActions.PlayerSdk.js` (`#travel`)
- Modify: `server/plugins/player-sdk/Travel.PlayerSdk.js` (expose `hopsFor(p, goal, options) -> generator returning { hops, cost } | null` and `hopLegs(p, hop) -> legs | null`)
- Test: `server/tests/player-sdk-plan-route.test.cjs` (real map)

**Interfaces:**
- Consumes: Task 3's planning pieces.
- Produces: `#travel` for a route more than one area long: coarse hops first; hop 1's legs walked at once; the next hop's legs planned while the current one is walked; at a hop end with the next not ready, a plain walk click toward that hop's end tile meanwhile; a hop with no legs falls back to today's full plan from where the bot stands. Hop searches skip the shared planning queue (`runPlanning`).

- [ ] **Step 1: Write the failing test**

```js
test("a long walk starts moving within 2 ticks and never stands 3 ticks still before it arrives", async (t) => {
  // north of Falador (2957,3425,0) to Sedridor (3103,9571,0): the bot's tile every tick; first move by tick 2;
  // no 3 ticks on one tile except while a transport (door, stile, ladder) animates; arrives.
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd server && node --test --test-force-exit --test-name-pattern="starts moving" tests/player-sdk-plan-route.test.cjs`
Expected: FAIL (first move only after the whole route is planned)

- [ ] **Step 3: Implement in `#travel` and `Travel.PlayerSdk.js`**

- [ ] **Step 4: Run, one file at a time**

Run: `node --test --test-force-exit tests/player-sdk-plan-route.test.cjs`, `node --test tests/travel-areas.test.cjs`, `node --test tests/bot-scripts-sdk-only.test.cjs`
Expected: PASS each

- [ ] **Step 5: Commit**

```bash
git add server/plugins/player-sdk/PlayerActions.PlayerSdk.js server/plugins/player-sdk/Travel.PlayerSdk.js server/tests/player-sdk-plan-route.test.cjs
git commit -m "feat(player-sdk): walkTo moves while it plans the next hop of a long route"
```

### Task 5: Live check on the dedi

**Files:** none in TSPS (test bed `Z:/tsps-workspace/tsps-test-living-player-0a`, private repo scripts).

- [ ] **Step 1:** Cherry-pick the three commits into the test bed (`living-player/test-bed`); run `tests/travel-areas.test.cjs` and `tests/player-sdk-plan-route.test.cjs` there, one at a time. Expected: PASS.
- [ ] **Step 2:** Redeploy (`scripts/dedi-test.sh pack`, `up`, `stop`, `start quest-stress`) and log the 50 bots in 10 s apart (one plan per bot). Expected: 50 × `"problems":[]`.
- [ ] **Step 3:** After 30 minutes, the quest report for failures since the deploy (`node scripts/living-quests.cjs out/dedi/saves/quest-stress/players.sqlite` plus the since-deploy count). Expected: no `No route` failure on a route that exists; Rune Mysteries completions rising.
