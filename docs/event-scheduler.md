# Holiday event scheduler

The reusable scheduler is the foundation of the Holiday & seasonal events tracker section.
It does not implement an annual activity. Each activity's window is configured in
`plugins/world/data/events.json`, and the seven holiday events grant their once-per-account
rewards through the shared helper below: Christmas Din-Dins (`christmas-2025`), A Change of
Claus (`christmas-2026`, plus `christmas-2026-tradeables` for accounts that finish it with under
24 hours of play), Easter 2026
(`easter-2026`), the 25th Anniversary (`anniversary-2026`), Halloween 2025
(`halloween-2025`, plus `halloween-2025-tradeables` for Fred's later tradeables) and All Trick,
No Treats (`halloween-2026`, plus `halloween-2026-tradeables` in the same way), and Pumpkin by
Numbers (`halloween-2024`, plus `halloween-2024-tradeables`), which ships with `"enabled": false`: the
calendar never opens it, and `::forceevent halloween-2024 on` still does.

Each event keeps its own saved progress as the first gate, and its own capacity precheck so
its refusal messages are unchanged. The helper then re-plans and commits the grant and
records the completion. Saves claimed before the helper existed are imported on login: each
event sends `events:record-completion` when its own progress already shows the claim
(Christmas phase `complete`, the Easter `complete` bit, Birthday `rewarded`, Halloween stage
`COMPLETE` and `tradeableClaimed`). A rolled-back progress save therefore still cannot claim
twice, and nobody loses a claim. A window that repeats an event reuses its key, as the events
themselves never reset per year. The 2025 Christmas and Halloween events are not repeated in 2026:
live runs only that year's own ([Christmas](https://github.com/RSPSApp/tsps/blob/main/server/docs/christmas-2026-source.md),
[Halloween](https://github.com/RSPSApp/tsps/blob/main/server/docs/halloween-2026-source.md)).

## Configuration and contract

Each entry has `key` (unique lowercase name, hyphens allowed; `reset` is reserved), `enabled`
(boolean), and a nonempty `windows` array. Each window has `start` and `end` as UTC ISO
instants, e.g. `2026-12-24T00:00:00.000Z`. These example dates illustrate syntax only.
Start is inclusive; end is exclusive. Entries are validated together before startup, so an
invalid/duplicate key or malformed/reversed date leaves the scheduler stopped, logs the
reason, and activates no content. Dates are not extrapolated into future years.

- `events:active` sends `{ key, active }` once per transition. State changes before notification.
  The closes sent while the server shuts down add `shutdown: true`, so a consumer can keep
  progress for the save without depending on shutdown-hook (plugin load) order.
  Notifications are immutable and serialized: a consumer's nested override or shutdown waits
  until every subscriber has received the current transition. Later consumers therefore
  cannot receive an obsolete start after cleanup. Queries during a notification agree with it.
  Consumers attach their named handlers during plugin registration, spawn temporary content
  on start, and clean up their owned NPCs/objects/tasks on stop. They must also check status
  before rewarding or progressing a player. Do not register new interaction hooks each time
  a window opens. One consumer failing is not an atomic world rollback; consumers must be
  independently idempotent and tested through their own failure/cleanup paths.
- `seasonal/Change.SeasonalEvents.js` holds what every scene shares:
  - The scheduler runs each transition through `keepPlayersFree`: a player whom new scenery closes in is moved to the
    nearest tile they could have walked to before it. Someone who logs in on such a tile, or is put back on it from
    elsewhere, is moved the same way: `seasonal/data/closed-in-tiles.json` lists the tiles, and the test below prints the
    new list when an event changes it. Only the ground floor is looked at.
  - The end of a random event asks for that tile first (`events:free-tile`), so that a reward without room in the
    inventory lands beside the scenery with the player. On about half of the listed tiles the scenery stands on the tile
    itself; from there a random event sends the player to Lumbridge, as from any blocked tile.
  - `change` opens or closes a scene, and tries again every 10 ticks while it can't be done yet. Each reason is logged once.
  - `layOut`, `replay` and `takeAway` place a scene's rows, put them back after `onRegionLoaded`, and take them away. Nothing
    a player put down holds a scene up: a fire on one of its tiles burns out for it (`firemaking:burn-out`), and a cannon, a
    trap or anything else keeps its tile until it is gone, while the rest is placed. The same goes for the map objects that
    come back when the event closes.
  - After a reload a scene stands in for whatever the loaded map has, as another event may have given the square its own.
- `tests/event-window-restores-world.test.cjs` opens and closes every event in `events.json`, alone, twice, by its dates and
  in pairs, and compares the collision, the objects and the NPCs with the world before. A new event is covered as soon as
  it has its entry. `tests/event-scene-taken-tiles.test.cjs` does so with a player's fire, cannon and trap on a tile.
- `events:status` uses a request `{ key, active: false }`; the scheduler writes its answer to
  `active`. Unknown keys and a stopped scheduler are inactive. No internal Set/Map escapes.
- `events:free-tile` uses a request `{ location, tile: null }`, for whoever puts a player back where they were: when a seasonal
  event has closed that tile in meanwhile, the scheduler writes the tile to use instead to `tile`.
- `events:grant-reward` is the shared once-per-account reward helper. Content sends
  `{ player, eventKey, completion?, rewards: [{ itemId, amount }], take?: [{ itemId, amount }],
  unlock?: [cache obj names], announce? }`. `take` lists items the event consumes in the same commit
  (the serving platter, the runaway egg): they leave the planning copy first, so their slots
  are free for the rewards, and an item that is not held refuses with `missing-items`.
  `completion` defaults to `eventKey`; give each annual run its own key (e.g. `christmas-2025`)
  so a later year is independent. The helper writes `granted` and `reason` back:
  `inactive` (window closed or scheduler stopped), `already-complete`, `missing-items`, `no-space`,
  `unlock-refused` (an `unlock` name is not in Diango's catalogue), `busy` (a grant for the
  same player is already running, e.g. from inside an unlock listener) or `invalid` (a
  malformed request, an id outside the active cache, or an amount above the stack cap).
  It plans every item on a copy of the inventory with the container's own `getAddableAmount`
  and `add` rules before changing anything, so a grant is all or nothing and a refusal never
  records the completion. `unlock` names (cache symbols such as `win05_hat1`) are passed to
  `holiday-rewards:unlock` for Diango's retrieval; an unknown name refuses the whole grant.
  `announce(unlocked)`, when given, runs once the items are in the inventory and before
  `events:completion-recorded`: chat lines sent there come before the music track that event
  unlocks, as on live. `unlocked` is the `unlock` names that were still locked.
  The helper does not check that the player is still online: a delayed caller must.
  Item ids come from the content plugin, never from the scheduler, and the content plugin
  chooses the player-facing message for each `reason`.
- `events:completed` answers `{ player, completion }` with `completed`. Completions persist
  in the `events:completions` player attribute as an array of keys.
- `events:record-completion` takes `{ player, completion }` and records that key without granting
  anything, idempotently and whether or not the window is open (it answers `recorded`). It is for
  importing claims older saves already show, and for rewards settled another way (the 25th
  Anniversary's post-window Diango settlement).
- Owner-only `::forceevent <key> [on|off|auto]` overrides a window for testing (default on).
  `::forceevent reset` restores all configured windows. Overrides are local to this process
  and disappear on shutdown; no player saves or rights are changed. Invalid commands do
  not claim success or mutate state. The existing central command dispatcher enforces rank.
- On startup, the scheduler snapshots validated configuration, evaluates immediately and
  submits one repeating Task. A duplicate startup does nothing. It checks wall-clock UTC
  every 60 seconds, converted to ticks with the configured engine cycle length. This is a
  local infrastructure cadence, not an OSRS action timing; transitions can be observed up
  to one check interval after a window boundary.
- Shutdown makes every query inactive, stops the retained task, cancels the matching owned
  task key, clears overrides/configuration state and emits stop for each active key exactly
  once. Consumers use these notifications to tear down their temporary world changes.

## Production path and evidence

CommandPacketListener.execute sanitizes the native command and includes its base in
`parts[0]`; PluginManager.emitCommand checks registered Owner rights before invoking
forceEvent. The handler reads `parts[1]`, updates private overrides, evaluates the calendar
and emits the custom event. Server lifecycle hooks invoke start/stop through the normal
register API; TaskManager owns the pending/active task lists and cancellation. No new core
initialization hook, generated data, permanent spawn, dependency or persistence changes.

The content consumer's entity references, not NPC names or IDs alone, identify what it owns.
The regression uses api.spawnNpc/removeNpc and the real NPC registry to verify closing a
window leaves another NPC alive. Each later activity must separately prove cancellation,
death/respawn behaviour, pending additions and native client rendering.

- Local RSProx index searches `*xmas*`, `*halloween*`, `*easter*` returned no mentions. There
  is no cited recording of this internal server calendar. No recorded timing is claimed.
- The pinned revision-241 dump contains annual symbols (e.g. npc `easter_egg_rolling_bunny`
  and varp `easter_2005`) and holiday interfaces, but cannot establish calendar mechanics.
  No gameplay ID or UI is added here. Tests resolve the synthetic consumer's MAN identifier
  against the shipped active cache, not a guessed number or claimed holiday NPC.
- The [tracker](https://rsps.app/progress) specifies a reusable calendar/custom-event
  foundation and temporary-content cleanup. Start/end semantics, 60-second cadence and the
  Owner override syntax are implementation choices for this private server.
- No annual quest, exact holiday date, transcript, reward, RNG or OSRS parity is established
  by this PR. Those require their own Wiki/capture/cache evidence and native game checks.

## Verification

`node --test tests/event-scheduler.test.cjs` runs on the built server and shipped cache with
real PluginManager, Player, CommandPacketListener, NPC and TaskManager. Only player network
output and wall-clock time are controlled. The cached JSON configuration array is seeded
with explicit synthetic windows and restored after each test; the shipped file remains empty.
The suite exercises the scheduler's registered hooks, not a fake plugin API. This targeted
suite does not load/start all content plugins or verify rendering; registry/server startup
integration and independent review are recorded separately in the PR's testing evidence.
