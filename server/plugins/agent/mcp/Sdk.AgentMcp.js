// Code against the player SDK (docs/player-sdk.md). execute_code runs an async function body that
// sees `sdk` (state reads, single clicks, tick waits), `actions` (whole actions), `log`, `params` and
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
    "Run JavaScript against the player SDK as an async function body; `return` a value to see it. In scope: sdk (reads: getState, getPlayer, getInventory, findNearbyNpc/Loc, getGroundItems, getDialog, getChat, ...; clicks: send, sendWalk, sendInteractNpc/Loc, sendUseItem, ...; waits: waitForTicks, waitForCondition, waitForSettle), actions (walkTo, interactNpc/Loc, talkTo, navigateDialog, openBank, withdrawItem, depositItem, buyFromShop, attack, eatFood, chopTree, mineRock, fish, placeGEOffer, trade, ...), sdk.server (server facts and account changes on this player: setup(handle, accountSetup), provide, teleport, ...; plugins/player-sdk/API.md), log(...), params, state (kept between runs). A new run for the same player stops the running one. Waits for the end up to waitSeconds; a longer run keeps going (see execution_status).",
    {
      player, code: z.string().min(1), params: z.record(z.any()).default({}),
      waitSeconds: z.number().min(0).max(MAX_WAIT_SECONDS).default(DEFAULT_WAIT_SECONDS),
      timeoutSeconds: z.number().min(1).max(3600).default(600),
      then: z.enum(["script", "hold"]).default("script")
        .describe("On a bot: what it does when the code ends. script = carry on with its script (held meanwhile); hold = stand still until release_bot"),
      sandboxed: z.boolean().default(false)
        .describe("Run it untrusted: in an isolate with only sdk/actions/log/params/state, no sdk.server and no server access"),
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
      outcome(run(username, { code, name: "interject", kind: "interject", origin: "mcp", interject: true, pause, timeoutMs: 5 * 60_000 }), waitSeconds),
  );

  tool(
    "list_scripts",
    "The bot scripts plugins register (plugins/bots/bot-scripts): id, name, description and parameters with their types and defaults. Run one with run_script; combine several with the combo script. Helper scripts marked hidden are left out unless includeHidden is set (they still run by id).",
    { includeHidden: z.boolean().default(false) },
    async ({ includeHidden }) => {
      const event = { all: includeHidden };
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

  // Every BotScripts bot, however it was deployed (startup, ::bot, here, Living World), through
  // the BotScripts plugin's one control surface (plugins/bots/Control.Bots.js).
  const control = (action, args = {}) => {
    const event = { action, ...args };
    emit("bots:control", event);
    if (event.error) throw new Error(event.error);
    if (event.result === undefined) throw new Error("The BotScripts plugin is not loaded");
    return event.result;
  };

  tool(
    "list_bots",
    "Every BotScripts bot in the world: its script and parameters, what is running on it (a takeover by execute_code/run_script). filter matches any text in a row.",
    { filter: z.string().optional() },
    async ({ filter }) => control("list", { filter }),
  );

  tool(
    "list_bot_scripts",
    "The bot scripts a bot can run, with their parameters (bot_script, set_bot_routine, run_script).",
    {},
    async () => control("scripts"),
  );

  const ACCOUNT_SETUP = `Account setup: {"location":[3222,3218,0], "skills":{"woodcutting":30,"attack":{"xp":1000000}}, "boosts":{"strength":118}, "inventory":["Bronze axe",["Logs",5],{"item":995,"amount":1000,"slot":27},{"item":"Lobster","amount":50,"noted":true}], "equipment":["Rune scimitar"], "bank":[["Coins",100000]], "quests":{"Cook's Assistant":"complete","Dragon Slayer I":3,"all":"complete"}, "spellbook":"ancient", "hitpoints":50, "prayer":43, "runEnergy":100, "specialEnergy":100, "running":true, "autoRetaliate":false, "skull":"white", "heal":true, "cure":true, "poison":6, "venom":false, "disease":false, "poisonImmunity":360, "godmode":{"health":true,"prayer":true,"run":true,"runes":true,"special":true,"noclip":false,"invisible":false}, "varps":{"281":1000}, "varbits":{"soul_wars_finished_tutorial":1}, "attributes":{"warriors-guild:basement-unlocked":true}, "replace":["inventory","equipment","bank"] or "all"}. Items by name or id; quests complete, started, reset or a stage; varps/varbits by id or cache name; skull white, red or false; heal restores every level, energy and cures; cure ends poison, venom, disease, freeze and stun; poison/disease take a first hit or false, venom true or false, poisonImmunity seconds; godmode turns the session testing modes (infinite hitpoints, prayer, run, runes, special attack; noclip; invisible) on or off until logout; attributes are plugin state (null clears); replace empties a section first (default adds). Checked whole: an invalid setup changes nothing. The format's reference is the comment atop plugins/accounts/setup/Setup.AccountSetup.js; applying it calls the shared account actions (Actions.AccountSetup.js), as ::commands and sdk.server.setup do.`;
  const accountSetup = z.record(z.any());

  const tile = z.object({ x: z.number().int(), y: z.number().int(), z: z.number().int().default(0) });

  tool(
    "bot_script",
    `One bot script on its own, run now or waiting for a trigger, always through a plan (every deployment is a plan's): it makes an automatic plan, which shows in list_bot_plans and the ::bots Running tab (bot_plan op stop ends a run). op run: now, or with a trigger (below). New bots: count and location (where they log in). Online players: players, by name: bots, players logged in with login, real players and your own player alike; each runs the script on itself (one script = one player's brain), several names being one solo run each. setup changes the account first: on new bots as they log in, on players where they stand (a bot's script starts again with the new account). setup without a script only sets the players up: the default way to set up a test. run with a trigger (e.g. castle-wars-waiting: a real player waiting): the run waits and its bots log in when the trigger fires, taking their place, count and parameters from the plan that uses that trigger, a row for each of its landers or modes (params, count and location over them; ask: ask the waiting player first). Runs of one script side by side are fine. op triggers: the triggers the script can run with. A plan of several rows, variables or a trigger of your own: bot_plan. ${ACCOUNT_SETUP}`,
    {
      op: z.enum(["run", "triggers"]).default("run"),
      script: z.string().optional().describe("The bot script; for run leave out to only apply setup to players"),
      params: z.record(z.any()).default({}),
      count: z.number().int().min(1).max(100).optional().describe("run: new bots to log in (with location); with a trigger: how many players it fills to"),
      location: tile.optional().describe("run: where new bots log in; with a trigger: where, if the trigger's plan gives no place"),
      players: z.array(z.string()).max(100).optional().describe("run: online players who run it (or are set up) instead of new bots"),
      names: z.array(z.string()).optional().describe("run: usernames for new bots, in order; generated when left out"),
      setup: z.union([accountSetup, z.literal("default"), z.array(z.union([accountSetup, z.literal("default")]))]).optional()
        .describe("run: the account setup applied first. New bots always get the script's default plan (default-<script>) before it; players only when you say \"default\" (or [\"default\", {...}])"),
      trigger: z.string().optional().describe("run: wait for this trigger (op triggers lists them) instead of logging bots in now"),
      ask: z.boolean().optional().describe("run with a trigger: ask the waiting player \"Fill the game with bots?\" first"),
    },
    async ({ op, script, params, count, location, players, names, setup, trigger, ask }) => {
      switch (op) {
        case "triggers": return control("script-triggers", { script });
        default:
          if (!players?.length && !location && !trigger) throw new Error("Give players, or count and location for new bots");
          return control("script-run", { script, params, names, setup, players, trigger, ask, count: players?.length ? undefined : trigger ? count : count ?? 1, location, source: "mcp" });
      }
    },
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
    "release_bot",
    "End a takeover (code or a script run on the bot from here) or a hold: the bot carries on with its script.",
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
    "Log a BotScripts bot out.",
    { player },
    async ({ player: username }) => control("remove", { username }),
  );

  tool(
    "list_bot_plans",
    "Bot plans: named sets of bot deployments (script, count, params, location) that start and stop together (living-world logs sixty Living World accounts in). Each with its rows, where it comes from (default: shipped in plans/data/plans.json; saved; edited), its running copies (`instances`: castle-wars_1... with their bots and the `trigger` each waits for, null when it ran now) and its default `trigger` if it has one. Triggers (the minigames': a real player waiting) are what a run waits for; bot_plan op triggers lists them.",
    {},
    async () => control("plans"),
  );

  tool(
    "bot_plan",
    "Everything with bot plans (sdk.plan; every deployment is a plan's): get, save (new or replace), update (change part of one), delete, preview, parameters, deploy (run it: on new bots, or with `players` on one online player when the plan is solo, a plan of exactly one bot), stop, stop_all, and triggers (one script on its own: bot_script). get: one plan's full definition (rows, variables, trigger), what runs of it, and `parameters`: every row's script parameters with their values (set on the row, from a plan variable \"$name\", or the script's default) next to the row's count and place. parameters: the same with `variables` and `rows` as a deploy would take them. update: `changes` over the current plan: name, description, rows (the whole list), variables (merged; a variable set to null is removed), trigger ({ id, ask?, question? } or null to remove it); running copies are not changed. Every script has a solo plan named <script>_solo (one bot on it: deploy it on new bots or on one player; a plan of several bots takes no `players` and always logs new bots in). Plans have a `category` (skilling, combat, quests, minigames, world, tools), the only thing that has one: scripts have none. Every run is a copy of the plan named plan_1, plan_2 (any number run side by side). deploy: a plan with a trigger (e.g. castle-wars: a real player waiting alone) runs as a copy that waits for it and logs bots in as it fires, with `variables`; `trigger` picks another trigger, or \"now\" to log the bots in at once (a plan with no trigger always does); `ask` asks the waiting player first. Triggers live with plans, never in a bot script or a content plugin. preview: what a deploy would do without starting anything; give the same `location`, `variables` and `trigger` as deploy. Rows without a location log in at `location`; `rows` replaces the rows for this deploy only. stop: stops a copy (id plan_1) or every copy of a plan (its bots log out; an automatic plan from bot_script too). stop_all: stops everything that runs. save: `plan` is { id, name, description?, rows: [{ script, count, params?, location?: { x, y, z }, setup? } or { script?, players: [names], params?, setup? } to set up and/or run a script on players already online] } with 1-12 rows, and optionally `trigger: { id, ask? }` and `category`; it adds or replaces the plan.",
    {
      op: z.enum(["get", "save", "update", "delete", "preview", "parameters", "deploy", "stop", "stop_all", "triggers"]),
      id: z.string().optional().describe("The plan id (every op but save and triggers)"),
      changes: z.record(z.any()).optional().describe("For update: { name?, description?, rows?, variables?, trigger?, category? } over the current plan"),
      players: z.array(z.string()).max(100).optional().describe("For preview and deploy of a solo plan (exactly one bot): run it on this one online player instead of a new bot (a real player too, your own included); a plan of several bots refuses it"),
      location: z.object({ x: z.number().int(), y: z.number().int(), z: z.number().int().default(0) }).optional().describe("For preview and deploy: where rows without a location log in"),
      plan: z.record(z.any()).optional().describe("For save: the plan. It may declare `variables` ({ name: { type: number|string|boolean|choice, label?, default, choices?, min?, max? } }); a row's count or a param value can then be \"$name\"."),
      trigger: z.string().optional().describe("For preview and deploy: a trigger's id to wait for (default: the plan's own), or \"now\" to log the bots in at once"),
      ask: z.boolean().optional().describe("For deploy with a trigger: ask the waiting player \"Fill the game with bots?\" first (default: the trigger's own setting)"),
      variables: z.record(z.any()).optional().describe("For preview, parameters and deploy: values for the plan's variables (bot_plans lists them), e.g. { skillers: 20, where: \"here\" }; the rest keep their defaults"),
      rows: z.array(z.record(z.any())).max(12).optional().describe("For preview, parameters and deploy: the plan's rows as this deploy runs them (script parameters changed, say); the plan itself is unchanged"),
    },
    async ({ op, id, location, plan, variables, ask, trigger, changes, players, rows }) => {
      const current = () => {
        const found = control("plans").find((entry) => entry.id === String(id ?? "").toLowerCase());
        if (!found) throw new Error(`No plan '${id}'`);
        return found;
      };
      switch (op) {
        case "save": return control("plan-save", { plan });
        case "get": return { ...current(), parameters: control("plan-parameters", { id }) };
        case "update": return control("plan-update", { id, changes: changes ?? {} });
        case "triggers": return control("triggers");
        case "stop_all": return control("plan-stop-all", {});
        case "parameters": return control("plan-parameters", { id, variables, rows });
        case "preview": return control("plan-preview", { id, location, variables, rows, trigger, ask, players: players?.length ? players : undefined });
        case "deploy": return control("plan-deploy", { id, location, variables, rows, trigger, ask, players: players?.length ? players : undefined, source: "mcp" });
        default: return control(`plan-${op}`, { id, location, variables, source: "mcp" });
      }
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

// A plan with `changes` over it, as bot_plan update saves it (sdk.plan.update).
module.exports.updatedPlan = require("../../player-sdk/plan/Plan.PlayerSdk").updatedPlan;
