// travel_to: walks a player anywhere on the main map the way a player would, through every door,
// staircase, shortcut and boat on the way. The trip itself is the Travel plugin's
// (plugins/world/travel/Trip.Travel.js), asked for with the travel:go event; this tool gives it
// the agent's view of the player (game messages, animations) and reports the outcome.
//
// skipWalks (unwatched runs): the walking between transports is moved over in hops along the
// planned path instead of walked, except a few tiles either side of every Area change and every
// wilderness tile. Transports are still clicked. Every hop is listed in the result's legs.
const DEFAULT_BUDGET_TICKS = 100;
const MAX_BUDGET_TICKS = 300;

module.exports = function registerTravelTools(ctx, { areas }) {
  const { core, tool, z, player, find, takeMessages, takeClient, area, nearby, npcClick, items, activity, waitingOn, movementBlocked } = ctx;

  tool(
    "travel_to",
    "Travel to a tile like a player: plans over the map's collision plus the live game's doors, stairs, ladders, shortcuts, boats and other transports (requirements checked: skills, items, quests, varbits), then walks it with normal clicks, opening and climbing on the way. Returns after arriving, when a dialogue or interface needs answering (answer it with the dialogue tools, then call again), when a leg fails (blocked: what was clicked, the reason and game messages; the next call routes around it), or when the tick budget runs out (call again to continue). Never teleports, unless skipWalks is set. Main world only.",
    {
      player, x: z.number().int().min(0).max(16383), y: z.number().int().min(0).max(16383), z: z.number().int().min(0).max(3).default(0),
      exact: z.boolean().default(false).describe("Require the exact tile, not one next to it"),
      run: z.boolean().default(false).describe("Force running (otherwise the player's run setting)"),
      budgetTicks: z.number().int().min(10).max(MAX_BUDGET_TICKS).default(DEFAULT_BUDGET_TICKS)
        .describe("Game ticks to spend this call before returning progress"),
      retryFailed: z.boolean().default(false).describe("Forget transports that failed on this trip and try them again"),
      skipWalks: z.boolean().default(false).describe(
        "Unwatched runs only: move over the walking between transports in hops along the planned path instead of walking it. "
        + "Tiles near an Area change and wilderness tiles are still walked, and transports still clicked. Each hop is listed in legs; "
        + "record the travel as walks skipped."),
    },
    async ({ player: username, x, y, z: level, exact, run, budgetTicks, retryFailed, skipWalks }) => {
      const request = {
        player: find(username), goal: { x, y, z: level }, exact, run, budgetTicks, retryFailed,
        ...(skipWalks ? { skip: { areaAt: (location) => areas.get(location) } } : {}),
        // Read off ctx at call time: a test steps the world through its own send and sleepTicks.
        send: (target, packet) => ctx.send(target, packet),
        host: {
          resolve: () => ctx.find(username), sleepTicks: (ticks) => ctx.sleepTicks(ticks),
          takeMessages, nearby, npcClick, items, activity, waitingOn, movementBlocked,
        },
      };
      core.PluginManager.emitCustomEvent("travel:go", request);
      if (!request.done) throw new Error("travel_to needs the Travel plugin, which is off on this world.");
      const report = await request.done;
      const now = ctx.find(username);
      const { result, x: atX, y: atY, z: atZ, ...rest } = report;
      return { result, x: atX, y: atY, z: atZ, area: area(now), ...rest, client: takeClient(now) };
    }
  );
};
