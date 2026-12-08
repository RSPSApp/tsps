// Code against the player SDK (docs/player-sdk.md). execute_code runs an async function body that
// sees `sdk` (state reads, single clicks, tick waits), `bot` (whole actions), `log`, `params` and
// `state`; a new run for a player replaces the running one. interject runs beside it.

const DEFAULT_WAIT_SECONDS = 120;
const MAX_WAIT_SECONDS = 600;

module.exports = function registerSdkTools(ctx, { emit }) {
  const { tool, z, player, find } = ctx;

  const run = (username, options) => {
    find(username);
    const event = { username, ...options };
    emit("sdk:run", event);
    if (!event.execution) throw new Error("The PlayerSdk plugin is not loaded");
    return event.execution;
  };

  // Wait for the end, or return early with the run still going.
  const outcome = async (execution, waitSeconds) => {
    let timer;
    const early = new Promise((resolve) => { timer = setTimeout(() => resolve(null), waitSeconds * 1000); });
    const done = await Promise.race([execution.done, early]);
    clearTimeout(timer);
    const summary = done ?? { ...execution.summary(), note: `Still running after ${waitSeconds} s; see execution_status` };
    const sdkEvent = { username: execution.username };
    emit("sdk:create", sdkEvent);
    let world = null;
    try {
      const p = sdkEvent.sdk.getPlayer();
      world = { x: p.x, y: p.y, z: p.z, hitpoints: p.hitpoints, busy: p.busy, open: p.open, dialog: sdkEvent.sdk.getDialog(), messages: sdkEvent.sdk.takeMessages() };
    } catch { /* logged out */ }
    return { ...summary, world };
  };

  tool(
    "execute_code",
    "Run JavaScript against the player SDK as an async function body; `return` a value to see it. In scope: sdk (reads: getState, getPlayer, getInventory, findNearbyNpc/Loc, getGroundItems, getDialog, getChat, ...; clicks: send, sendWalk, sendInteractNpc/Loc, sendUseItem, ...; waits: waitForTicks, waitForCondition, waitForSettle), bot (walkTo, interactNpc/Loc, talkTo, navigateDialog, openBank, withdrawItem, depositItem, buyFromShop, attack, eatFood, chopTree, mineRock, fish, placeGEOffer, trade, ...), log(...), params, state (kept between runs). A new run for the same player stops the running one. Waits for the end up to waitSeconds; a longer run keeps going (see execution_status).",
    {
      player, code: z.string().min(1), params: z.record(z.any()).default({}),
      waitSeconds: z.number().min(0).max(MAX_WAIT_SECONDS).default(DEFAULT_WAIT_SECONDS),
      timeoutSeconds: z.number().min(1).max(3600).default(600),
    },
    async ({ player: username, code, params, waitSeconds, timeoutSeconds }) =>
      outcome(run(username, { code, params, name: "execute_code", kind: "code", timeoutMs: timeoutSeconds * 1000 }), waitSeconds),
  );

  tool(
    "interject",
    "Run code beside the player's running execution without stopping it (eat, answer a trade, say something). pause=true holds the running code at its next wait until this ends.",
    {
      player, code: z.string().min(1), pause: z.boolean().default(false),
      waitSeconds: z.number().min(0).max(MAX_WAIT_SECONDS).default(30),
    },
    async ({ player: username, code, pause, waitSeconds }) =>
      outcome(run(username, { code, name: "interject", kind: "interject", interject: true, pause, timeoutMs: 5 * 60_000 }), waitSeconds),
  );

  tool(
    "list_scripts",
    "The bot scripts plugins register (plugins/bots/scripts): id, name, description and parameters with their types and defaults. Run one with run_script; combine several with the combo script.",
    {},
    async () => {
      const event = {};
      emit("sdk:scripts", event);
      return event.scripts ?? [];
    },
  );

  tool(
    "run_script",
    "Run a registered bot script on a player with parameters (see list_scripts); it replaces the player's running execution. Waits up to waitSeconds; a longer script keeps going (see execution_status, stop_execution).",
    {
      player, script: z.string().min(1), params: z.record(z.any()).default({}),
      waitSeconds: z.number().min(0).max(MAX_WAIT_SECONDS).default(30),
    },
    async ({ player: username, script, params, waitSeconds }) => {
      find(username);
      const event = { username, id: script, params };
      emit("sdk:run-script", event);
      if (event.error) throw new Error(event.error);
      if (!event.execution) throw new Error("The PlayerSdk plugin is not loaded");
      return outcome(event.execution, waitSeconds);
    },
  );

  tool(
    "execution_status",
    "The player's running execution and interjections: status, result or error, and recent log lines.",
    { player },
    async ({ player: username }) => {
      const event = { username };
      emit("sdk:status", event);
      return event.status;
    },
  );

  tool(
    "stop_execution",
    "Stop the player's running execution and interjections at their next wait.",
    { player },
    async ({ player: username }) => {
      emit("sdk:stop", { username });
      return { stopped: true };
    },
  );
};
