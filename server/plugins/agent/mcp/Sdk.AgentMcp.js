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
      then: z.enum(["routine", "hold"]).default("routine")
        .describe("On a bot: what it does when the code ends. routine = carry on with its routine (held meanwhile); hold = stand still until release_bot"),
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
      then: z.enum(["routine", "hold"]).default("routine"),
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

  // Every bot, however it was deployed (startup, panel, ::bots, here, an AI presence), through
  // the bots runtime's one control surface (plugins/bots/runtime/BotControl.PlayerBots.js).
  const control = (action, args = {}) => {
    const event = { action, ...args };
    emit("bots:control", event);
    if (event.error) throw new Error(event.error);
    if (event.result === undefined) throw new Error("The PlayerBots plugin is not loaded");
    return event.result;
  };

  tool(
    "list_bots",
    "Every bot in the world: routine, script and its parameters, what is running on it (a takeover by execute_code/run_script, a mind's code), whether an LLM mind drives it. filter matches any text in a row.",
    { filter: z.string().optional() },
    async ({ filter }) => control("list", { filter }),
  );

  const ACCOUNT_SETUP = `Account setup: {"skills":{"woodcutting":30,"attack":{"xp":1000000}}, "inventory":["Bronze axe",["Logs",5],{"item":995,"amount":1000,"slot":27}], "equipment":["Rune scimitar"], "bank":[["Coins",100000]], "quests":{"Cook's Assistant":"complete","Dragon Slayer I":3,"all":"complete"}, "spellbook":"ancient", "hitpoints":50, "prayer":43, "runEnergy":100, "varps":{"281":1000}, "varbits":{"4596":1}, "location":[3222,3218,0], "replace":["inventory","equipment","bank"]}. Items by name or id; quests complete, started, reset or a stage; replace empties a section first (default adds). Checked whole: an invalid setup changes nothing.`;
  const accountSetup = z.record(z.any());

  tool(
    "deploy_bots",
    "Deploy new bots running a bot script (with parameters) or a routine, as ::bots and the panel do. location {x,y,z} is where they start.",
    {
      script: z.string().optional(), routine: z.string().optional(), params: z.record(z.any()).default({}),
      count: z.number().int().min(1).max(50).default(1),
      location: z.object({ x: z.number().int(), y: z.number().int(), z: z.number().int().default(0) }).optional(),
      skills: z.record(z.number().int().min(1).max(99)).optional().describe("Skill name to level, e.g. {\"woodcutting\": 30}"),
      inventory: z.array(z.object({ id: z.number().int(), amount: z.number().int().min(1).default(1), slot: z.number().int().min(0).max(27).optional() })).optional(),
      equipment: z.array(z.object({ slot: z.number().int().min(0).max(13), id: z.number().int(), amount: z.number().int().min(1).default(1) })).optional()
        .describe("Worn items by equipment slot (3 = weapon)"),
      setup: accountSetup.optional().describe(`The account each bot starts with, after the script's own setup. ${ACCOUNT_SETUP}`),
    },
    async (args) => control("deploy", { ...args, source: "mcp" }),
  );

  tool(
    "set_bot_routine",
    "Give any bot a new routine from now on: a bot script with parameters, or a routine id. Ends a takeover.",
    { player, script: z.string().optional(), routine: z.string().optional(), params: z.record(z.any()).default({}) },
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
    `Change any bot's account where it stands: skills, inventory, worn items, bank, quests, spellbook, hitpoints, prayer, run energy, varps and varbits; location moves it. A running script starts again with the new account. ${ACCOUNT_SETUP}`,
    { player, setup: accountSetup },
    async ({ player: username, setup }) => control("setup", { username, setup }),
  );

  tool(
    "release_bot",
    "End a takeover (code or a script run on the bot from here or by its mind) or a hold: the bot carries on with its routine.",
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
    "bot_mind",
    "Give a bot an LLM mind (attach=true) or take it away. With a mind the bot chats with players and chooses its routines and writes its own code (sandboxed). Needs PlayerBots:ai enabled and a provider key.",
    { player, attach: z.boolean().default(true), persona: z.string().optional() },
    async ({ player: username, attach, persona }) => control("mind", { username, attach, persona }),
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
