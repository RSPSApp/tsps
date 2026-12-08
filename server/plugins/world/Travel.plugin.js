// Travel: takes a player anywhere on the main map the way a player would, for any plugin that
// drives one (the agent MCP's travel_to, an automation). See travel/Trip.Travel.js.
//
//   const request = { player, goal: { x, y, z }, send: (player, packet) => ... };
//   api.emitCustomEvent("travel:go", request);
//   const report = await request.done;      // { result: "arrived" | "blocked" | ..., legs, ... }
//   request.cancelled = true;               // ends the trip at its next tick
//
//   const request = { player, from, to };
//   api.emitCustomEvent("travel:estimate", request);
//   const route = await request.done;       // { cost, transports } | null
//
//   const request = { tiles };
//   api.emitCustomEvent("travel:cut-off", request);
//   const answers = await request.done;     // per tile: true when nobody can walk there (a cage)
//
// `send` receives every click of the trip (move, object_option, npc_option) and injects it,
// normally with api.core.dispatchClientMessages, so the caller can tell the trip's clicks from
// the player's own.
const { createScene } = require("./travel/Scene.Travel");
const { createTravel } = require("./travel/Trip.Travel");

const PLAN_BUDGET_CONFIG = "Travel:planBudgetMs";
const DEFAULT_PLAN_BUDGET_MS = 8;

let travel = null;
let clock = null;
// Waits of every trip, each resolved on the tick it asked for.
const sleepers = [];

function wake(core) {
  const cycle = core.World.getProcessCycle();
  for (let i = sleepers.length - 1; i >= 0; i--) {
    if (sleepers[i].at > cycle) continue;
    const [{ resolve }] = sleepers.splice(i, 1);
    resolve();
  }
  if (!sleepers.length) clock.stop();
}

// One task ticks for all trips, and only while one of them waits.
function startClock(core) {
  if (clock?.isRunning()) return;
  class TravelClock extends core.Task {
    execute() { wake(core); }
  }
  clock = new TravelClock(1);
  core.TaskManager.submit(clock);
}

function sleepTicks(core, ticks) {
  return new Promise((resolve) => {
    sleepers.push({ at: core.World.getProcessCycle() + Math.max(1, ticks), resolve });
    startClock(core);
  });
}

function service(api) {
  return travel ??= createTravel(api.core, {
    scene: createScene(api.core),
    sleepTicks: (ticks) => sleepTicks(api.core, ticks),
    planBudgetMs: () => Number(api.getPluginConfig(PLAN_BUDGET_CONFIG, DEFAULT_PLAN_BUDGET_MS)) || DEFAULT_PLAN_BUDGET_MS,
  });
}

function go(api, request) {
  request.done = service(api).go(request);
}

function estimate(api, request) {
  request.done = service(api).estimate(request);
}

function cutOff(api, request) {
  request.done = service(api).cutOff(request);
}

module.exports = {
  name: "Travel",
  description: "Routes a driven player across the map through doors, stairs, shortcuts and boats (travel:go, travel:estimate, travel:cut-off).",
  config: {
    [PLAN_BUDGET_CONFIG]: {
      type: "number", label: "Route planning budget (ms per tick)", default: DEFAULT_PLAN_BUDGET_MS,
      help: "Milliseconds of route planning all travelling players share each game tick. Lower keeps ticks shorter; higher starts long trips sooner.",
    },
  },
  register(api) {
    api.onCustomEvent("travel:go", (request) => go(api, request));
    api.onCustomEvent("travel:estimate", (request) => estimate(api, request));
    // "travel:prepare" { at, avoid }: reads the part of the map around `at` ahead of the first estimate,
    // at once (the mainland takes about a second): for a server that is starting.
    api.onCustomEvent("travel:prepare", (request) => service(api).prepare(request));
    api.onCustomEvent("travel:cut-off", (request) => cutOff(api, request));
  },
};
