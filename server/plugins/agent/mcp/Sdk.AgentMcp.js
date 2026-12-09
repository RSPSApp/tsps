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
    if (event.error) throw new Error(event.error);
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
      then: z.enum(["script", "hold"]).default("script")
        .describe("On a bot: what it does when the code ends. script = carry on with its script (held meanwhile); hold = stand still until release_bot"),
      sandboxed: z.boolean().default(false)
        .describe("Run it as an AI mind's code runs: in an isolate with only sdk/bot/log/params/state, no server access"),
    },
    async ({ player: username, code, params, waitSeconds, timeoutSeconds, then, sandboxed }) =>
      outcome(run(username, { code, params, name: "execute_code", kind: "code", origin: "mcp", then, sandbox: sandboxed, timeoutMs: timeoutSeconds * 1000 }), waitSeconds),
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
    "The bot scripts plugins register (plugins/scriptbots/scripts): id, name, description and parameters with their types and defaults. Run one with run_script; combine several with the combo script.",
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
      then: z.enum(["script", "hold"]).default("script"),
    },
    async ({ player: username, script, params, waitSeconds, then }) => {
      find(username);
      const event = { username, id: script, params, origin: "mcp", then };
      emit("sdk:run-script", event);
      if (event.error) throw new Error(event.error);
      if (!event.execution) throw new Error("The PlayerSdk plugin is not loaded");
      return outcome(event.execution, waitSeconds);
    },
  );

  // Every ScriptBots bot, however it was deployed (startup, ::sbot, here, Living World), through
  // the ScriptBots plugin's one control surface (plugins/scriptbots/Control.ScriptBots.js).
  const control = (action, args = {}) => {
    const event = { action, ...args };
    emit("script-bots:control", event);
    if (event.error) throw new Error(event.error);
    if (event.result === undefined) throw new Error("The ScriptBots plugin is not loaded");
    return event.result;
  };

  tool(
    "list_bots",
    "Every ScriptBots bot in the world: its script and parameters, what is running on it (a takeover by execute_code/run_script, a mind's code), whether an LLM mind drives it. filter matches any text in a row.",
    { filter: z.string().optional() },
    async ({ filter }) => control("list", { filter }),
  );

  tool(
    "list_bot_scripts",
    "The bot scripts a bot can run, with their parameters (deploy_bots, set_bot_routine, run_script).",
    {},
    async () => control("scripts"),
  );

  const ACCOUNT_SETUP = `Account setup: {"skills":{"woodcutting":30,"attack":{"xp":1000000}}, "inventory":["Bronze axe",["Logs",5],{"item":995,"amount":1000,"slot":27}], "equipment":["Rune scimitar"], "bank":[["Coins",100000]], "quests":{"Cook's Assistant":"complete","Dragon Slayer I":3,"all":"complete"}, "spellbook":"ancient", "hitpoints":50, "prayer":43, "runEnergy":100, "varps":{"281":1000}, "varbits":{"4596":1}, "location":[3222,3218,0], "replace":["inventory","equipment","bank"]}. Items by name or id; quests complete, started, reset or a stage; replace empties a section first (default adds). Checked whole: an invalid setup changes nothing.`;
  const accountSetup = z.record(z.any());

  tool(
    "deploy_bots",
    "Log in new ScriptBots bots running a bot script with parameters, as ::sbot does. location {x,y,z} is where they start.",
    {
      script: z.string(), params: z.record(z.any()).default({}),
      count: z.number().int().min(1).max(50).default(1),
      location: z.object({ x: z.number().int(), y: z.number().int(), z: z.number().int().default(0) }),
      names: z.array(z.string()).optional().describe("Usernames for the bots, in order; generated when left out"),
      setup: accountSetup.optional().describe(`The account each bot starts with, after the script's own setup. ${ACCOUNT_SETUP}`),
    },
    async (args) => control("deploy", { ...args, source: "mcp" }),
  );

  tool(
    "set_bot_routine",
    "Give a bot another bot script, with parameters, from now on. Ends a takeover.",
    { player, script: z.string(), params: z.record(z.any()).default({}) },
    async ({ player: username, ...args }) => control("assign", { username, ...args }),
  );

  tool(
    "set_bot_params",
    "Change the parameters of the script a bot is running; it starts again with them at once. Merges with the current ones unless replace=true.",
    { player, params: z.record(z.any()), replace: z.boolean().default(false) },
    async ({ player: username, params, replace }) => control("params", { username, params, replace }),
  );

  tool(
    "set_bot_setup",
    `Change a bot's account where it stands: skills, inventory, worn items, bank, quests, spellbook, hitpoints, prayer, run energy, varps and varbits; location moves it. Its script starts again with the new account. ${ACCOUNT_SETUP}`,
    { player, setup: accountSetup },
    async ({ player: username, setup }) => control("setup", { username, setup }),
  );

  tool(
    "release_bot",
    "End a takeover (code or a script run on the bot from here or by its mind) or a hold: the bot carries on with its script.",
    { player },
    async ({ player: username }) => control("release", { username }),
  );

  tool(
    "hold_bot",
    "Stop whatever a bot is doing and keep it standing still until release_bot.",
    { player },
    async ({ player: username }) => control("hold", { username }),
  );

  tool(
    "remove_bot",
    "Log a ScriptBots bot out.",
    { player },
    async ({ player: username }) => control("remove", { username }),
  );

  tool(
    "bot_mind",
    "Give a bot an LLM mind (attach=true) or take it away. With a mind the bot chats with players, chooses its scripts and writes its own code (sandboxed). Needs a mind provider configured.",
    { player, attach: z.boolean().default(true), persona: z.string().optional() },
    async ({ player: username, attach, persona }) => control("mind", { username, attach, persona }),
  );

  tool(
    "list_bot_services",
    "The services built on ScriptBots, such as the Living World (id living): managers that decide which bots log in, where and on which script. Each with whether it is on and a one-line summary.",
    {},
    async () => control("services"),
  );

  tool(
    "bot_service",
    "Turn a ScriptBots service on or off, change its parameters, read its status, or ask it something with its own command words (Living World: [\"who\", \"<name>\"], [\"live\"], [\"feed\"]). A service has parameters like a bot script (list_bot_services shows them with their values): give them with op=start or op=params; a running service takes new ones at once. Turning the Living World off logs its accounts out; they carry on on paper.",
    {
      service: z.string().describe("The service id from list_bot_services, e.g. living"),
      op: z.enum(["start", "stop", "status", "params", "command"]).default("status"),
      params: z.record(z.any()).optional().describe("For op=start or op=params: parameter values, e.g. { population: 500, near: false }"),
      words: z.array(z.string()).default([]).describe("For op=command: the command's words"),
    },
    async ({ service, op, params, words }) => control("service", { id: service, op, params, words }),
  );

  tool(
    "list_bot_plans",
    "ScriptBots deployment plans: named sets of bot deployments (script, count, params, location) and services (the Living World) that start and stop together. Each with its rows, where it comes from (default, plugin, saved, edited) and what it has deployed now.",
    {},
    async () => control("plans"),
  );

  tool(
    "bot_plan",
    "Deploy, stop, save or delete a ScriptBots deployment plan. deploy: rows without a location log in at `location`. stop: logs the plan's bots out and turns off the services it turned on that no other deployed plan uses (a service already on at deploy, or turned on or off by hand since, is left alone). save: `plan` is { id, name, description?, rows: [{ script, count, params?, location?: { x, y, z } } | { service, params? }] } with 1-12 rows; it adds or replaces the plan.",
    {
      op: z.enum(["deploy", "stop", "save", "delete"]),
      id: z.string().optional().describe("The plan id (deploy, stop, delete)"),
      location: z.object({ x: z.number().int(), y: z.number().int(), z: z.number().int().default(0) }).optional().describe("For deploy: where rows without a location log in"),
      plan: z.record(z.any()).optional().describe("For save: the plan"),
    },
    async ({ op, id, location, plan }) => (op === "save" ? control("plan-save", { plan }) : control(`plan-${op}`, { id, location, source: "mcp" })),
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
